from __future__ import annotations
import base64
import html
import io
import json
import re
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any
from iatexto import __version__ as iatexto_version
from iatexto._logging import get_logger
from iatexto.api.internal.package import ARQUIVO_DO_CORPUS, collect_export_payload
from iatexto.api.internal.package_extras import (
    dados_das_vistas,
    documentos_dos_topicos,
    lista_de_topicos,
)
from iatexto.api.internal.report import render_report_html
from iatexto.api.internal.results import extract_topics
from iatexto.fontes import recortar_fonte
from iatexto.i18n import HTML_LANG, normalize_lang, tr

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

log = get_logger(__name__)

# Monta o pacote de resultados exportável (.zip) — o viewer standalone
# recebe seus dados embutidos direto no HTML, sem arquivo nenhum para
# buscar em tempo de execução (``fetch()`` não funciona sobre ``file://``
# no Chromium).
#
# Formato do pacote:
#   index.html            viewer standalone com os dados embutidos
#   relatorio.html        relatório metodológico
#   manifest.json         versão do formato + do IATexto + data + projeto
#   config.json           wizard_state + effective_config (Q2: sempre junto)
#   corpus-iramuteq.txt   corpus no formato do IRaMuTeQ (opcional, Q1)
#   tabelas/xlsx/*.xlsx   base classificada, vocabulário, χ², contingência
#   tabelas/csv/*.csv     as mesmas tabelas, para scripts
#   dados/json, dados/csv dados dos gráficos (opcional)

FORMAT_VERSION = 1

# Assets do build ``vite build --config vite.standalone.config.js`` do
# frontend, copiados para cá antes do empacotamento.
_STATIC_DIR = Path(__file__).parent.parent / "static" / "standalone"


class StandaloneAssetsMissingError(RuntimeError):
    pass


# Lê o JS/CSS do viewer standalone já buildado. Falha cedo e com uma
# mensagem acionável — sem isso, o pacote sairia com um ``index.html``
# de tela branca, e o motivo (assets não copiados/build não rodado)
# não seria óbvio a partir do resultado.
def _read_standalone_assets() -> tuple[str, str]:
    js_path = _STATIC_DIR / "standalone.js"
    css_path = _STATIC_DIR / "standalone.css"
    if not js_path.exists() or not css_path.exists():
        raise StandaloneAssetsMissingError(
            f"Assets do viewer standalone ausentes em {_STATIC_DIR}. "
            "Rode 'npm run build:standalone' em iatexto-frontend/ e "
            "'scripts/build_standalone_viewer.ps1' antes de exportar um pacote "
            "(ou empacotar a release)."
        )
    return js_path.read_text(encoding="utf-8"), css_path.read_text(encoding="utf-8")


# ``<link>`` do favicon do viewer: o mesmo ícone do app (``build/icon.png``
# do frontend, copiado junto com o build do viewer) como
# data URI, porque o HTML é aberto sozinho. Sem o arquivo, sai vazio: o
# ícone é estético e não deve impedir a exportação.
def _favicon_link() -> str:
    icone = _STATIC_DIR / "favicon.png"
    if not icone.exists():
        return ""
    dados = base64.b64encode(icone.read_bytes()).decode("ascii")
    return f'<link rel="icon" type="image/png" href="data:image/png;base64,{dados}" />\n'


# O tokenizer de HTML fecha um elemento <script>/<style> na primeira
# ocorrência LITERAL de "</script"/"</style" no texto — mesmo dentro de
# uma string JS ou de uma regra CSS. Sem isso, um valor do corpus (com
# ``include_texts=True``) contendo esse texto quebraria o parsing da
# página. ``<\/script`` preserva o valor da string em runtime (``\/``
# é ``/`` em JS) e não é reconhecido pelo parser HTML como fechamento.
def _escapar_fechamento_de_tag(texto: str, tag: str) -> str:
    return re.sub(f"(?i)</{tag}", f"<\\/{tag}", texto)


# A fonte de emoji (Noto Color Emoji, ~5 MB) vem embutida no CSS do viewer
# como data URI. ``(prefixo)(base64)(fim do bloco)``.
_FONTE_DE_EMOJI = re.compile(
    r'(@font-face\{font-family:"?IATexto Emoji"?;[^}]*?url\(data:font/ttf;base64,)'
    r"([A-Za-z0-9+/=]+)([^}]*\})"
)


# Recorta a fonte de emoji do CSS para os caracteres que ``texto`` (os
# dados do pacote e o JS da interface) usa: o viewer não troca de corpus,
# então o resto da fonte nunca aparece. As sequências (ZWJ, bandeiras,
# tons de pele) sobrevivem pelo fecho das ligaduras do ``fontTools``. Sem
# emoji nenhum, o bloco sai inteiro; falha no recorte mantém a fonte
# inteira, porque emoji em branco é pior que um HTML maior.
def _recortar_fonte_de_emoji(css: str, texto: str) -> str:
    achado = _FONTE_DE_EMOJI.search(css)
    if achado is None:
        return css
    try:
        recortada = _subconjunto_da_fonte(base64.b64decode(achado.group(2)), set(texto))
    except Exception as exc:
        log.warning("Emoji font subsetting failed, keeping the full font: %s", exc)
        return css
    if recortada is None:
        return css[: achado.start()] + css[achado.end() :]
    dados = base64.b64encode(recortada).decode("ascii")
    return f"{css[: achado.start()]}{achado.group(1)}{dados}{achado.group(3)}{css[achado.end() :]}"


# As fontes de texto do app (woff2) embutidas no CSS do viewer, uma regra
# ``@font-face`` por face. ``(prefixo)(base64)(fim do bloco)``.
_FONTE_DE_TEXTO = re.compile(
    r"(@font-face\{[^}]*?url\(\"?data:font/woff2;base64,)([A-Za-z0-9+/=]+)([^}]*\})"
)

# Latim básico e Latin-1 ficam sempre: cobrem o que o usuário digitar nas
# buscas do viewer, que não está nos dados nem na interface.
_SEMPRE = frozenset(chr(c) for c in range(0x20, 0x100))


# Recorta as fontes de texto do CSS para os caracteres que ``texto`` (os
# dados do pacote e o JS da interface) usa, como a de emoji: sem isso elas
# iam inteiras (~3 MB a mais no HTML). Face sem nenhum caractere usado sai
# do CSS. Falha no recorte de uma face a mantém inteira. O mesmo arquivo
# aparece em várias regras (as Noto servem a várias famílias): recorta uma
# vez só. Custa cerca de 20 s na primeira exportação da sessão (o
# ``fontTools`` leva perto de um segundo por face); repetir o mesmo pacote
# sai do cache de ``recortar_fonte``.
def _recortar_fontes_de_texto(css: str, texto: str) -> str:
    caracteres = frozenset(texto) | _SEMPRE
    recortes: dict[str, str | None] = {}

    def trocar(achado: re.Match) -> str:
        original = achado.group(2)
        if original not in recortes:
            recortes[original] = _recorte_em_base64(original, caracteres)
        novo = recortes[original]
        if novo is None:
            return ""
        if novo == original:
            return achado.group(0)
        inicio = achado.group(1).replace("font/woff2", "font/woff")
        fim = achado.group(3).replace('format("woff2")', 'format("woff")')
        return f"{inicio}{novo}{fim}"

    return _FONTE_DE_TEXTO.sub(trocar, css)


# O recorte (WOFF, em base64) da fonte ``original`` (woff2 em base64), ou
# ``None`` se ela não cobre nenhum caractere; falhando, a própria original.
def _recorte_em_base64(original: str, caracteres: frozenset[str]) -> str | None:
    try:
        dados = recortar_fonte(base64.b64decode(original), caracteres)
    except Exception as exc:
        log.warning("Text font subsetting failed, keeping the full font: %s", exc)
        return original
    return base64.b64encode(dados).decode("ascii") if dados else None


# Os bytes da fonte só com os glifos dos ``caracteres`` que ela cobre, ou
# ``None`` quando não cobre nenhum.
def _subconjunto_da_fonte(fonte: bytes, caracteres: set[str]) -> bytes | None:
    from fontTools import subset
    from fontTools.ttLib import TTFont

    ttf = TTFont(io.BytesIO(fonte))
    cobertos = set(ttf.getBestCmap())
    unicodes = sorted(ord(c) for c in caracteres if ord(c) in cobertos and ord(c) > 0x7F)
    if not unicodes:
        return None
    opcoes = subset.Options()
    opcoes.layout_features = ["*"]
    opcoes.notdef_outline = True
    recorte = subset.Subsetter(opcoes)
    recorte.populate(unicodes=unicodes)
    recorte.subset(ttf)
    saida = io.BytesIO()
    ttf.save(saida)
    return saida.getvalue()


# Converte o payload plano de ``collect_export_payload`` (caminho →
# bytes) na estrutura que ``staticApi.js`` espera: entradas ``.json``
# viram objetos Python (o front os recebe já parseados, sem precisar de
# ``JSON.parse``), as demais (``.svg``) viram string. Tabelas/corpus não
# entram aqui — só interessam a quem vai abrir noutra ferramenta (R,
# SPSS, IRaMuTeQ), não ao viewer.
#
# ``config.json`` ENTRA: ``standalone/main.jsx`` lê
# ``pkg.files["config.json"].wizard_state`` para montar o ``state`` que
# ``ResultsCanvas`` recebe — é dali que vem ``state.metadata.variables``
# (decide se a aba "Variáveis associadas" aparece) e ``state.metadata``
# em geral (variável temporal, corpus multilíngue). Excluí-lo do zip
# daqui deixaria o viewer com ``state = {}`` sempre, e essas abas não
# apareceriam nem com os dados no projeto.
#
# Os JSONs vão no formato colunar (``colunar``): é o que mais encolhe o
# ``index.html``, e o viewer desfaz ao ler.
def _payload_para_arquivos_do_viewer(payload: dict[str, bytes]) -> dict:
    arquivos: dict = {}
    for caminho, bruto in payload.items():
        if caminho.startswith("tabelas/") or caminho == "corpus-iramuteq.txt":
            continue
        if caminho.endswith(".json"):
            arquivos[caminho] = colunar(json.loads(bruto))
        else:
            arquivos[caminho] = bruto.decode("utf-8")
    return arquivos


# Marca do formato colunar no ``index.html``.
COLUNAS = "__colunas__"


# Formato colunar: toda lista de dois
# ou mais objetos com as mesmas chaves, na mesma ordem, vira
# ``{"__colunas__": [chaves], "valores": [[valores da 1ª chave], ...]}``.
# Os nomes de campo, repetidos em cada nó e ligação, pesavam mais que os
# números. Cada coluna passa pela mesma regra: uma coluna de objetos
# iguais (as contagens por tópico de cada linha do χ², com as chaves
# "Tópico N" repetidas em 8 mil linhas) também vira colunar. É sem perda:
# lista heterogênea fica como está, e ``deColunar`` em
# ``standalone/staticApi.js`` desfaz exatamente, em qualquer profundidade.
def colunar(valor: Any) -> Any:
    if isinstance(valor, dict):
        return {chave: colunar(item) for chave, item in valor.items()}
    if not isinstance(valor, list):
        return valor
    if len(valor) < 2 or not all(isinstance(item, dict) for item in valor):
        return [colunar(item) for item in valor]
    chaves = list(valor[0])
    if COLUNAS in chaves or any(list(item) != chaves for item in valor[1:]):
        return [colunar(item) for item in valor]
    return {COLUNAS: chaves, "valores": [colunar([item[chave] for item in valor]) for chave in chaves]}


# Monta o ``index.html`` autocontido: JS + CSS + dados, todos inline —
# nenhuma referência a arquivo externo, nem rede. As fontes de marca
# (Inter Tight / Source Serif 4 / JetBrains Mono) já vêm dentro do CSS
# como data URI (``assetsInlineLimit`` em ``vite.standalone.config.js``),
# as mesmas do app.
#
# ``data`` (a data e a hora da geração) viaja junto no pacote
# embutido (não só no nome do arquivo) para que o cabeçalho do viewer
# monte o mesmo identificador "Visualizador - <Projeto> - <data>" sem
# depender do nome do arquivo que o usuário pode ter renomeado ao extrair.
#
# ``lang`` viaja embutido: o viewer abre no idioma em que o pacote foi
# exportado, não no do navegador de quem o recebe.
def render_standalone_html(
    projeto: str, payload: dict[str, bytes], *, data: str, lang: str | None = None
) -> str:
    js, css = _read_standalone_assets()
    arquivos = _payload_para_arquivos_do_viewer(payload)
    idioma = normalize_lang(lang)
    pacote_json = json.dumps(
        {"projeto": projeto, "data": data, "lang": idioma, "files": arquivos},
        ensure_ascii=False,
    )
    css = _recortar_fonte_de_emoji(css, pacote_json + js)
    css = _recortar_fontes_de_texto(css, pacote_json + js)

    pacote_json = _escapar_fechamento_de_tag(pacote_json, "script")
    js = _escapar_fechamento_de_tag(js, "script")
    css = _escapar_fechamento_de_tag(css, "style")

    titulo = html.escape(
        tr(idioma, "exports:viewer.htmlTitle", project=projeto or tr(idioma, "exports:files.resultsFallback"))
    )
    return (
        "<!doctype html>\n"
        f'<html lang="{HTML_LANG[idioma]}">\n'
        "<head>\n"
        '<meta charset="utf-8" />\n'
        f"<title>{titulo}</title>\n"
        f"{_favicon_link()}"
        f"<style>{css}</style>\n"
        "</head>\n"
        "<body>\n"
        '<div id="root"></div>\n'
        f"<script>window.__IATEXTO_PACKAGE__ = {pacote_json};</script>\n"
        f"<script>{js}</script>\n"
        "</body>\n"
        "</html>\n"
    )


def _build_manifest(
    session: JobSession,
    *,
    gerado_em: str,
    include_texts: bool,
    texts_limit: int,
    report_texts_limit: int,
    iramuteq_textos: tuple[str, ...],
    table_formats: tuple[str, ...],
    include_viewer: bool,
    arquivo_viewer: str | None,
    view_data_formats: tuple[str, ...] = (),
    document_formats: tuple[str, ...] = (),
) -> str:
    return json.dumps(
        {
            "format_version": FORMAT_VERSION,
            "iatexto_version": iatexto_version,
            "projeto": session.name,
            "gerado_em": gerado_em,
            "inclui_textos": include_texts,
            "textos_por_topico": texts_limit if include_texts else None,
            "textos_por_topico_relatorio": report_texts_limit or None,
            "inclui_relatorio": True,
            "inclui_corpus_iramuteq": bool(iramuteq_textos),
            "corpus_iramuteq_textos": list(iramuteq_textos),
            "inclui_tabelas": bool(table_formats),
            "formatos_das_tabelas": list(table_formats),
            "inclui_viewer": include_viewer,
            "arquivo_viewer": arquivo_viewer,
            "inclui_dados_das_vistas": bool(view_data_formats),
            "formatos_dos_dados_das_vistas": list(view_data_formats),
            "inclui_documentos_caracteristicos": bool(document_formats),
            "formatos_dos_documentos": list(document_formats),
        },
        ensure_ascii=False,
        indent=2,
    )


# Caracteres inválidos em nomes de arquivo no Windows — o resto
# (espaços, acentos) é preservado, ao contrário de ``_safe_export_name``
# (usada nos downloads HTTP diretos), porque este nome vive DENTRO do
# zip e é isso que o usuário vê ao extrair, não um cabeçalho HTTP.
_CARACTERES_INVALIDOS_ARQUIVO = re.compile(r'[<>:"/\\|?*]')

# Nome interno do arquivo no payload, sem extensão → chave de ``exports:files``.
_ARQUIVOS_TRADUZIDOS = {
    "relatorio": "report",
    "corpus-iramuteq": "iramuteq",
    "corpus-iramuteq-processado": "iramuteqProcessed",
    "base-classificada": "classifiedBase",
    "vocabulario": "vocabulary",
    "chi2": "chi2",
    "contingencia": "contingency",
    "trechos-excluidos": "excludedPassages",
    "lista-de-topicos": "topicList",
}


# "Visualizador - <Projeto> - <data>.html": a data e a hora da
# geração, legíveis, distinguem duas exportações do mesmo projeto (antes e
# depois de um refino) na mesma pasta. A hora vai até o minuto, como no
# nome dos demais arquivos, com "h" no lugar dos dois-pontos, que o
# Windows não aceita.
def _nome_arquivo_viewer(session: JobSession, data: str, lang: str | None = None) -> str:
    reserva = tr(lang, "exports:files.resultsFallback")
    nome = _CARACTERES_INVALIDOS_ARQUIVO.sub("", session.name or reserva).strip() or reserva
    base = tr(lang, "exports:files.viewer", project=nome, date=data)
    return f"{_CARACTERES_INVALIDOS_ARQUIVO.sub('', base)}.html"


# Nome, dentro do zip, de cada arquivo que o usuário abre (tabelas,
# relatório, corpus), no idioma do export. As planilhas vão para
# ``tabelas/xlsx/``, ao lado de ``tabelas/csv/``. Um nome com sufixo
# (``lista-de-topicos-atuais``) traduz o prefixo e mantém o sufixo, que já
# vem no idioma do export. As chaves internas do payload
# (``tabelas/chi2.xlsx``...) não mudam: o viewer e os testes dependem delas.
def _nome_no_zip(caminho: str, lang: str | None) -> str:
    pasta, _, arquivo = caminho.rpartition("/")
    base, _, extensao = arquivo.rpartition(".")
    chave = _ARQUIVOS_TRADUZIDOS.get(base)
    resto = ""
    if chave is None:
        prefixo = next((p for p in _ARQUIVOS_TRADUZIDOS if base.startswith(f"{p}-")), None)
        if prefixo is None:
            return caminho
        chave, resto = _ARQUIVOS_TRADUZIDOS[prefixo], base[len(prefixo):]
    nome = f"{tr(lang, f'exports:files.{chave}')}{resto}.{extensao}"
    if not pasta:
        return nome
    if pasta == "tabelas" and extensao == "xlsx":
        pasta = "tabelas/xlsx"
    return f"{pasta.replace('tabelas', tr(lang, 'exports:files.tablesDir'), 1)}/{nome}"


# Monta o pacote completo como bytes de um .zip pronto para download.
#
# ``topics=None`` inclui todos os tópicos classificados; um preset da UI
# de seleção passa um subconjunto. ``include_texts`` é o opt-in de dado
# sensível: textos representativos por tópico só entram quando
# explicitamente pedido. O relatório metodológico entra sempre: é barato de
# gerar (não depende de viz) e documenta o que foi feito.
#
# ``texts_limit`` e ``report_texts_limit`` são independentes de
# propósito: o viewer pagina em memória sobre uma captura grande (100),
# o relatório é para ler em sequência e cabe num recorte curto (20).
# Cada item tem a sua lista de formatos (e/ou): ``iramuteq_textos``
# (``bruto``, ``processado``), ``table_formats`` (``xlsx``, ``csv``),
# ``view_data_formats`` (``json``, ``csv``, só com o viewer) e
# ``document_formats`` (``html``, ``iramuteq``, ``iramuteqProcessado``).
# Lista vazia tira o item do pacote. ``vistas`` são as vistas do viewer
# escolhidas no popover (``vistas_exportaveis``); ``None`` leva todas.
def build_export_zip(
    session: JobSession,
    *,
    include_texts: bool = False,
    texts_limit: int = 100,
    report_texts_limit: int = 20,
    iramuteq_textos: tuple[str, ...] = ("bruto",),
    table_formats: tuple[str, ...] = ("xlsx", "csv"),
    include_viewer: bool = True,
    topics: list[int] | None = None,
    lang: str | None = None,
    view_data_formats: tuple[str, ...] = (),
    document_formats: tuple[str, ...] = (),
    filtros_das_redes: dict[str, str] | None = None,
    vistas: list[str] | None = None,
) -> bytes:
    iramuteq_textos = tuple(dict.fromkeys(iramuteq_textos))
    view_data_formats = tuple(view_data_formats) if include_viewer else ()
    # ``include_viewer=False`` (preset "Só tabelas") evita coletar as
    # visualizações inteiramente — não só pula o viewer, poupa o custo
    # de gerá-las (ver ``collect_export_payload``).
    payload = collect_export_payload(
        session,
        include_texts=include_texts,
        texts_limit=texts_limit,
        include_viz=include_viewer,
        topics=topics,
        lang=lang,
        iramuteq_textos=iramuteq_textos,
        filtros_das_redes=filtros_das_redes,
        vistas=vistas,
    )
    gerado_em = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    data = datetime.now().strftime("%Y-%m-%d %Hh%M")
    arquivo_viewer = _nome_arquivo_viewer(session, data, lang) if include_viewer else None
    extras = _itens_novos(
        session,
        payload,
        lang,
        topics=topics,
        tabelas=bool(table_formats),
        dados=view_data_formats,
        documentos=tuple(document_formats),
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        if include_viewer:
            zf.writestr(
                arquivo_viewer,
                render_standalone_html(session.name, payload, data=data, lang=lang),
            )
            zf.writestr(
                f"{tr(lang, 'exports:files.license')}.txt",
                tr(lang, "exports:licenseNotice"),
            )
        zf.writestr(
            _nome_no_zip("relatorio.html", lang),
            render_report_html(
                session,
                texts_limit=report_texts_limit,
                lang=lang,
                pacote={"tabelas": bool(table_formats), "visualizador": include_viewer},
            ),
        )
        zf.writestr("config.json", payload["config.json"])
        for texto in iramuteq_textos:
            arquivo = ARQUIVO_DO_CORPUS[texto]
            zf.writestr(_nome_no_zip(arquivo, lang), payload[arquivo])
        for caminho, bruto in payload.items():
            if caminho.startswith("tabelas/") and _tabela_no_pacote(caminho, table_formats, payload):
                zf.writestr(_nome_no_zip(caminho, lang), bruto)
        for caminho, bruto in extras.items():
            if not caminho.startswith("tabelas/") or caminho.rpartition(".")[2] in table_formats:
                zf.writestr(_nome_no_zip(caminho, lang), bruto)
        zf.writestr(
            "manifest.json",
            _build_manifest(
                session,
                gerado_em=gerado_em,
                include_texts=include_texts,
                texts_limit=texts_limit,
                report_texts_limit=report_texts_limit,
                iramuteq_textos=iramuteq_textos,
                table_formats=tuple(table_formats),
                include_viewer=include_viewer,
                arquivo_viewer=arquivo_viewer,
                view_data_formats=view_data_formats,
                document_formats=tuple(document_formats),
            ),
        )
    return buf.getvalue()


# Uma tabela entra no pacote quando o formato dela foi pedido. O CSV de uma
# tabela que passou dos limites do .xlsx entra mesmo sem ser pedido: é a
# única forma dela.
def _tabela_no_pacote(caminho: str, formatos, fonte: dict) -> bool:
    if caminho.endswith(".xlsx"):
        return "xlsx" in formatos
    if "csv" in formatos:
        return True
    if not formatos:
        return False
    nome = caminho.rsplit("/", 1)[-1].removesuffix(".csv")
    return f"tabelas/{nome}.xlsx" not in fonte


# Itens de dados do pacote: a lista de tópicos, com as
# tabelas, e os ligáveis do avançado (dados dos gráficos, que só existem
# para as vistas que o viewer leva, e documentos característicos).
def _itens_novos(
    session: JobSession,
    payload: dict[str, bytes],
    lang: str | None,
    *,
    topics: list[int] | None,
    tabelas: bool,
    dados: tuple[str, ...],
    documentos: tuple[str, ...],
) -> dict[str, bytes]:
    itens: dict[str, bytes] = {}
    if tabelas:
        itens.update(lista_de_topicos(session, lang))
    if dados:
        itens.update(dados_das_vistas(session, lang, payload, dados))
    if documentos:
        ids = topics if topics is not None else [t.n for t in extract_topics(session).topics]
        itens.update(documentos_dos_topicos(session, lang, ids, documentos))
    return itens


__all__ = ["StandaloneAssetsMissingError", "build_export_zip", "colunar", "render_standalone_html"]
