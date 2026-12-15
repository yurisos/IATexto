import base64
import io
import math
import re
import threading
from functools import lru_cache
from pathlib import Path
from xml.sax import saxutils
import numpy as np
import wordcloud.wordcloud as _modulo_wordcloud
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from wordcloud import WordCloud
from iatexto.fontes import fonte_da_nuvem
from iatexto.steps.model.utils.cores import clarear_cor
from iatexto.termos import e_emoji

# Semente do arranjo das palavras na nuvem.
#
# Sem ela o ``WordCloud`` sorteia posições a cada chamada, e duas
# requisições da mesma nuvem devolvem layouts diferentes. Isso passava
# despercebido enquanto só existia o PNG (a tela mostrava o que tinha
# acabado de chegar), mas o download em SVG é uma SEGUNDA chamada: sem
# semente fixa, o arquivo baixado não seria a figura que está na tela.
SEMENTE_NUVEM = 42

# Formas da nuvem. No círculo, as palavras ficam dentro do círculo inscrito
# na caixa ``width × height``; a config do projeto manda os dois iguais.
FORMAS_NUVEM = ("retangulo", "circulo")

# Caixa de geração da nuvem desenhada como nó da rede de tópicos. O front
# escala o arranjo desta caixa para a do nó, então ela só fixa a proporção
# (o retângulo do nó é 4:3) e a resolução do arranjo.
CAIXAS_DO_NO = {"circulo": (400, 400), "retangulo": (480, 360)}


# Emojis na nuvem.
#
# O ``WordCloud`` mede as palavras com a fonte da nuvem do app
# (``IATexto Nuvem``, ver ``iatexto.fontes``), que não tem emoji. Cada
# emoji entra no arranjo como um MARCADOR de dois caracteres de uso
# privado, que a fonte também não tem: os dois saem no glifo de reserva
# (``.notdef``), então todo marcador tem a mesma largura, e a caixa sai
# quase quadrada. A ocupação (por onde o algoritmo
# sabe o que já está ocupado) é feita dos pixels desenhados: na hora de
# desenhar o marcador, ``_DesenhoComEmoji`` pinta a SILHUETA do emoji
# (alfa, engordada pelo ``MaxFilter``), e as palavras seguintes encostam no
# desenho, não numa caixa. O emoji ocupa a caixa inteira do marcador, como
# a palavra ocupa a dela: o tamanho acompanha o peso. Reduzi-lo fazia os
# emojis mais característicos parecerem menos importantes que palavras de
# peso menor.
#
# A troca do ``ImageDraw`` do módulo da biblioteca vale só durante o
# ``generate_from_frequencies`` e é feita sob ``_TRAVA`` (a rede de tópicos
# calcula nuvens em paralelo). Depende do funcionamento interno do
# ``wordcloud`` 1.9 (versão fixada no ``pyproject.toml``); o teste de
# sobreposição prende o comportamento.
#
# A silhueta vem da Noto Color Emoji em bitmap (CBDT), a única versão que o
# Pillow desenha; o app desenha a mesma arte em vetor (COLRv1). Sem o
# ``raqm`` o Pillow parte as sequências (ZWJ, bandeiras), então a silhueta
# usa o primeiro elemento delas.
FONTE_EMOJI = Path(__file__).with_name("fontes") / "NotoColorEmoji.ttf"
_TAMANHO_CBDT = 109
_TRAVA = threading.Lock()
_MARCADOR = "\ue000"
_REGIONAL = re.compile("[\U0001f1e6-\U0001f1ff]")


# Os pesos com cada emoji trocado por um marcador, e o mapa marcador → emoji.
def _com_marcadores(pesos: dict) -> tuple[dict, dict]:
    com_marcador, mapa = {}, {}
    for termo, peso in pesos.items():
        if e_emoji(termo):
            marcador = _MARCADOR + chr(0xE001 + len(mapa))
            mapa[marcador] = termo
            termo = marcador
        com_marcador[termo] = peso
    return com_marcador, mapa


# O pedaço do emoji que o Pillow desenha como um glifo só: a bandeira
# inteira não sai sem o ``raqm``, e a primeira letra regional tem a mesma
# caixa; da sequência ZWJ, o primeiro pictograma.
def _primeiro_elemento(emoji: str) -> str:
    if _REGIONAL.match(emoji):
        return emoji[0]
    return emoji.split("\u200d")[0].replace("\ufe0f", "")[:2]


# O emoji desenhado no tamanho nativo da fonte, recortado na tinta.
@lru_cache(maxsize=512)
def _emoji_nativo(emoji: str) -> Image.Image:
    fonte = ImageFont.truetype(str(FONTE_EMOJI), _TAMANHO_CBDT)
    imagem = Image.new("RGBA", (_TAMANHO_CBDT * 3, _TAMANHO_CBDT * 2), (0, 0, 0, 0))
    ImageDraw.Draw(imagem).text((0, 0), _primeiro_elemento(emoji), font=fonte, embedded_color=True)
    caixa = imagem.getchannel("A").getbbox()
    return imagem.crop(caixa) if caixa else imagem


# Largura e altura do emoji desenhado numa caixa ``largura × altura``.
def _tamanho_na_caixa(emoji: str, largura: float, altura: float) -> tuple[int, int]:
    nativo = _emoji_nativo(emoji)
    fator = min(largura / nativo.width, altura / nativo.height)
    return max(1, round(nativo.width * fator)), max(1, round(nativo.height * fator))


# O emoji centrado numa imagem RGBA do tamanho da caixa.
def _emoji_na_caixa(emoji: str, largura: int, altura: int) -> Image.Image:
    w, h = _tamanho_na_caixa(emoji, largura, altura)
    desenho = _emoji_nativo(emoji).resize((w, h), Image.LANCZOS)
    imagem = Image.new("RGBA", (max(1, largura), max(1, altura)), (0, 0, 0, 0))
    imagem.alpha_composite(desenho, ((largura - w) // 2, (altura - h) // 2))
    return imagem


# A caixa (x, y, largura, altura) que o ``WordCloud`` reservou para o
# marcador desenhado em ``(x, y)``: a do ``textbbox`` ancorado no topo.
def _caixa_do_marcador(desenho, marcador, fonte) -> tuple[int, int]:
    _, _, largura, altura = desenho.textbbox((0, 0), marcador, font=fonte, anchor="lt")
    return int(largura), int(altura)


# ``ImageDraw.Draw`` de mentira para a imagem de ocupação: as palavras
# passam direto; o marcador vira a silhueta do seu emoji.
class _DesenhoComEmoji:
    def __init__(self, imagem, mapa):
        self._desenho = ImageDraw.ImageDraw(imagem)
        self._imagem = imagem
        self._mapa = mapa

    def __getattr__(self, nome):
        return getattr(self._desenho, nome)

    def text(self, xy, texto, fill=None, font=None, **kwargs):
        if texto not in self._mapa:
            return self._desenho.text(xy, texto, fill=fill, font=font, **kwargs)
        largura, altura = _caixa_do_marcador(self._desenho, texto, font)
        alfa = _emoji_na_caixa(self._mapa[texto], largura, altura).getchannel("A")
        alfa = alfa.point(lambda a: 255 if a > 0 else 0).filter(ImageFilter.MaxFilter(5))
        self._imagem.paste(fill, (int(xy[0]), int(xy[1])), alfa)
        return None


# Gera o arranjo com os marcadores, trocando o ``ImageDraw`` da biblioteca
# só durante a chamada.
def _gerar_com_emojis(nuvem: WordCloud, pesos: dict, mapa: dict) -> WordCloud:
    if not mapa:
        return nuvem.generate_from_frequencies(pesos)
    falso = type("ImageDrawComEmoji", (), {"Draw": staticmethod(lambda img: _DesenhoComEmoji(img, mapa))})
    with _TRAVA:
        original = _modulo_wordcloud.ImageDraw
        _modulo_wordcloud.ImageDraw = falso
        try:
            nuvem.generate_from_frequencies(pesos)
        finally:
            _modulo_wordcloud.ImageDraw = original
    nuvem.emojis_ = mapa
    return nuvem


# Máscara do círculo inscrito: 255 é área proibida para o ``WordCloud``.
# A folga de 2 px evita que a palavra encoste na borda da imagem.
def _mascara_circular(width, height):
    yy, xx = np.ogrid[:height, :width]
    raio = min(width, height) / 2 - 2
    fora = (xx - width / 2) ** 2 + (yy - height / 2) ** 2 > raio**2
    return (fora * 255).astype(np.uint8)


# Monta a nuvem já ajustada. Um só lugar com os parâmetros de layout, para
# PNG e SVG saírem idênticos — é o que torna o download em vetor fiel ao
# que está na tela.
#
# Dimensões, teto de palavras, forma, contraste de tamanho
# (``relative_scaling``: 0 ordena só pelo posto, 1 é proporcional ao
# peso, o N-TF-IDF do termo no tópico) e fração de palavras na horizontal
# são parâmetros: o card de
# nó da rede pede um formato quase quadrado e com menos palavras, e as
# nuvens dos resultados seguem a config do projeto.
def _montar_nuvem(
    cor_topico,
    palavras_pesos_topico,
    dict_palavra_grau_convergencia,
    width=1200,
    height=450,
    max_words=100,
    forma="retangulo",
    relative_scaling=0.4,
    prefer_horizontal=0.8,
    min_font_size=10,
    font_step=3,
):
    cores_por_grupo = {
        1: clarear_cor(cor_topico, fator=0.35),
        2: clarear_cor(cor_topico, fator=0.25),
        3: cor_topico,
    }

    pesos, mapa = _com_marcadores(palavras_pesos_topico)

    # O emoji mantém as próprias cores; o marcador some no fundo branco.
    def color_func(token, **kwargs):
        if token in mapa:
            return "white"
        grau = dict_palavra_grau_convergencia.get(token, 0)
        return cores_por_grupo[grau] if grau > 0 else "black"

    nuvem = WordCloud(
        font_path=str(fonte_da_nuvem()),
        width=width,
        height=height,
        background_color="white",
        color_func=color_func,
        max_words=max_words,
        mask=_mascara_circular(width, height) if forma == "circulo" else None,
        prefer_horizontal=prefer_horizontal,
        min_font_size=min_font_size,
        font_step=font_step,
        relative_scaling=relative_scaling,
        random_state=SEMENTE_NUVEM,
    )
    nuvem.emojis_ = {}
    return _gerar_com_emojis(nuvem, pesos, mapa)


# Cada emoji do arranjo: (emoji, x, y, largura, altura) da caixa reservada.
def _caixas_dos_emojis(nuvem):
    mapa = getattr(nuvem, "emojis_", {})
    if not mapa:
        return []
    desenho = ImageDraw.Draw(Image.new("L", (1, 1)))
    caixas = []
    for (termo, _), tamanho, (y, x), orientacao, _ in nuvem.layout_:
        if termo not in mapa:
            continue
        fonte = ImageFont.TransposedFont(ImageFont.truetype(nuvem.font_path, int(tamanho)), orientation=orientacao)
        largura, altura = _caixa_do_marcador(desenho, termo, fonte)
        caixas.append((mapa[termo], int(x), int(y), largura, altura))
    return caixas


# Nuvem em PNG base64 e o arranjo dela, para a API de resultados: o app
# desenha do arranjo, e o PNG serve a quem não desenha. ``opcoes`` são os
# parâmetros de ``_montar_nuvem``, por nome.
def gerar_nuvem_topico(cor_topico, palavras_pesos_topico, dict_palavra_grau_convergencia, **opcoes):
    nuvem = _montar_nuvem(
        cor_topico, palavras_pesos_topico, dict_palavra_grau_convergencia, **opcoes
    )
    arranjo = {
        "width": nuvem.width,
        "height": nuvem.height,
        "forma": opcoes.get("forma", "retangulo"),
        "terms": _arranjo(nuvem),
    }
    return _png_b64(nuvem), arranjo


# A figura em PNG base64, com os emojis compostos sobre as caixas.
def _png_b64(nuvem) -> str:
    imagem = nuvem.to_image().convert("RGBA")
    for emoji, x, y, largura, altura in _caixas_dos_emojis(nuvem):
        imagem.alpha_composite(_emoji_na_caixa(emoji, largura, altura), (x, y))
    buf = io.BytesIO()
    imagem.convert("RGB").save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("utf-8")


# Nuvem em SVG, para download em vetor.
#
# Ao contrário do PNG, aqui cada palavra é um ``<text>`` de verdade: abre
# no Illustrator/Inkscape com texto editável e imprime em qualquer
# resolução. ``embed_font`` carrega a fonte para dentro do arquivo (só os
# glifos usados, com ``optimize_embedded_font``) — sem isso o SVG depende
# da fonte da nuvem estar instalada em quem abrir, e o layout quebra
# porque as posições foram calculadas com as métricas dela.
#
# O emoji sai como ``<text>`` centrado na caixa reservada, com uma família
# de emoji: quem abre o arquivo fora do app depende da fonte de emoji que
# tem instalada.
def gerar_nuvem_topico_svg(
    cor_topico, palavras_pesos_topico, dict_palavra_grau_convergencia, **opcoes
):
    nuvem = _montar_nuvem(
        cor_topico, palavras_pesos_topico, dict_palavra_grau_convergencia, **opcoes
    )
    svg = nuvem.to_svg(embed_font=True, optimize_embedded_font=True)
    return _emojis_no_svg(svg, nuvem)


# Termos que a nuvem desenhou, do maior para o menor (os que não couberam
# ficam de fora). Mesmo arranjo da tela: semente fixa e as mesmas opções.
def termos_desenhados(
    cor_topico, palavras_pesos_topico, dict_palavra_grau_convergencia, **opcoes
) -> list[str]:
    nuvem = _montar_nuvem(
        cor_topico, palavras_pesos_topico, dict_palavra_grau_convergencia, **opcoes
    )
    mapa = getattr(nuvem, "emojis_", {})
    return [mapa.get(termo, termo) for (termo, _), *_ in nuvem.layout_]


_FAMILIA_EMOJI_SVG ="'Noto Color Emoji','Segoe UI Emoji','Apple Color Emoji',sans-serif"


# Troca o ``<text>`` de cada marcador pelo emoji, centrado na caixa.
def _emojis_no_svg(svg: str, nuvem) -> str:
    mapa = getattr(nuvem, "emojis_", {})
    if not mapa:
        return svg
    por_emoji = {}
    for emoji, x, y, largura, altura in _caixas_dos_emojis(nuvem):
        w, _ = _tamanho_na_caixa(emoji, largura, altura)
        por_emoji[emoji] = (
            f'<text x="{x + largura / 2:.1f}" y="{y + altura / 2:.1f}" font-size="{w:.1f}" '
            f'text-anchor="middle" dominant-baseline="central" '
            f'style="font-family:{_FAMILIA_EMOJI_SVG}">{saxutils.escape(emoji)}</text>'
        )
    for marcador, emoji in mapa.items():
        if emoji in por_emoji:
            svg = re.sub(rf"<text[^>]*>{re.escape(marcador)}</text>", lambda _m, e=emoji: por_emoji[e], svg)
    return svg


# Origem do texto de cada termo, pelas mesmas contas do ``to_svg`` da
# biblioteca: a posição do ``layout_`` é o canto da caixa do termo, e o
# canvas desenha a partir da linha de base. Cada item é
# ``[termo, tamanho, x, y, girado, cor]``; girado é 90° no sentido
# anti-horário.
#
# O emoji sai como ``[emoji, lado, cx, cy, 0, None, 1]``: o centro da caixa
# reservada e a largura que o desenho deve ter, sempre na horizontal e nas
# cores dele.
def _arranjo(nuvem):
    itens = []
    for emoji, x, y, largura, altura in _caixas_dos_emojis(nuvem):
        w, _ = _tamanho_na_caixa(emoji, largura, altura)
        itens.append([emoji, w, round(x + largura / 2, 1), round(y + altura / 2, 1), 0, None, 1])
    mapa = getattr(nuvem, "emojis_", {})
    for (termo, _), tamanho, (y, x), orientacao, cor in nuvem.layout_:
        if termo in mapa:
            continue
        fonte = ImageFont.truetype(nuvem.font_path, int(tamanho))
        (largura, _), (desvio_x, desvio_y) = fonte.font.getsize(termo)
        ascendente, _ = fonte.getmetrics()
        min_x, max_x, max_y = -desvio_x, largura - desvio_x, ascendente - desvio_y
        girado = orientacao == Image.ROTATE_90
        tx, ty = (x + max_y, y + max_x - min_x) if girado else (x + min_x, y + max_y)
        itens.append([termo, int(tamanho), round(float(tx), 1), round(float(ty), 1), int(girado), cor])
    return itens


# Fonte mínima, em px da caixa ``largura_da_caixa``, que vira ``px_na_tela``
# quando a caixa é encolhida até ``largura_na_tela``. Sem a largura na tela,
# fica a mínima da biblioteca.
def fonte_minima_na_caixa(largura_da_caixa, largura_na_tela, px_na_tela):
    if not largura_na_tela or largura_na_tela <= 0:
        return 4
    return max(4, math.ceil(px_na_tela * largura_da_caixa / largura_na_tela))


# Arranjo da nuvem de um tópico para o nó da rede, que o front desenha
# termo a termo no canvas (nítido em qualquer fator de exportação). As
# cores saem de ``_montar_nuvem``, como na nuvem dos resultados. Passo de
# 1 px: a caixa é pequena, e o passo de 3 da nuvem grande pularia tamanhos
# que ainda cabem. ``min_font_size`` está em px da caixa de geração.
def gerar_arranjo_no_topico(
    cor_topico,
    palavras_pesos_topico,
    dict_palavra_grau_convergencia,
    forma,
    max_words,
    relative_scaling=0.2,
    min_font_size=6,
):
    width, height = CAIXAS_DO_NO[forma]
    nuvem = _montar_nuvem(
        cor_topico,
        palavras_pesos_topico,
        dict_palavra_grau_convergencia,
        width=width,
        height=height,
        max_words=max_words,
        forma=forma,
        relative_scaling=relative_scaling,
        min_font_size=min_font_size,
        font_step=1,
    )
    return {"width": width, "height": height, "terms": _arranjo(nuvem)}

