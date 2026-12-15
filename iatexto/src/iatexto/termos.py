from __future__ import annotations
import re
import unicodedata
from functools import lru_cache
from typing import Any
import regex

# A regra de termo do IATexto, num lugar só.
#
# Todo ponto que separa palavras usa ``padrao_termo``: o pré-processador da
# Etapa 03, o vetorizador, a marcação nos textos, as redes, a nuvem. Antes
# cada um guardava a sua cópia do padrão, e mudar a regra num lugar só
# fazia a contagem e a marcação divergirem em silêncio.
#
# Um termo é, na ordem em que o padrão tenta:
#   - um emoji (só com "Emojis como conteúdo" ligada);
#   - uma palavra com símbolo entre letras (``pol#tica``, ``tod@s``,
#     ``P&G``), só com "Termos com símbolo" inteiros;
#   - um ou mais caracteres de palavra, desde que não sejam só sublinhados.
#
# O mínimo é de um caractere: letras e números soltos (``x``, ``5``,
# vitamina ``A``) contam, como no IRaMuTeQ. As palavras funcionais de uma
# letra (``a``, ``o``, ``e``) e os fragmentos de apóstrofo (``d`` de
# ``d'água``, ``s`` de ``John's``) ficam a cargo das listas de palavras
# vazias.
#
# Os padrões são do módulo ``re`` e saem também como TEXTO, para o
# ``token_pattern`` do scikit-learn. O módulo ``regex`` só é usado para
# montar a classe de caracteres de emoji a partir da propriedade Unicode
# ``Extended_Pictographic``, que o ``re`` não conhece. Usar o ``regex`` no
# padrão inteiro mudaria o ``\w`` (no ``regex`` ele inclui as marcas
# combinantes) e o mesmo texto seria cortado de outro jeito conforme a opção.



# As marcas combinantes (categorias Mn e Mc) como conteúdo de classe de
# caracteres, sem os colchetes. O ``\w`` do ``re`` não as inclui, e em várias
# escritas elas são parte da palavra: os sinais vocálicos do devanágari, do
# tâmil e do bengali, os do árabe e do hebraico vocalizados. Sem elas o termo
# era cortado em cada sinal ("भारत" virava "रत"). Ficam de fora os seletores
# de variação (FE00–FE0F), que acompanham emojis, e as marcas que envolvem
# (Me), como a do keycap (1️⃣): nenhuma das duas é parte de palavra. Em texto
# latino em NFC (a Etapa 01 normaliza) quase não há marca solta, e o corte
# não muda.
@lru_cache(maxsize=1)
def _classe_marcas() -> str:
    faixas: list[list[int]] = []
    for codigo in range(0x0300, 0x20000):
        if 0xFE00 <= codigo <= 0xFE0F or unicodedata.category(chr(codigo)) not in ("Mn", "Mc"):
            continue
        if faixas and faixas[-1][1] == codigo - 1:
            faixas[-1][1] = codigo
        else:
            faixas.append([codigo, codigo])
    return "".join(_faixa(a, b) for a, b in faixas)


def _faixa(inicio: int, fim: int) -> str:
    if inicio == fim:
        return re.escape(chr(inicio))
    return f"{re.escape(chr(inicio))}-{re.escape(chr(fim))}"


# Caractere de palavra da regra de termo: o ``\w`` mais as marcas
# combinantes. Os padrões de fora deste módulo que separam palavras usam
# estas classes, não o ``\w`` puro.
MARCAS = _classe_marcas()
CARACTERE_DE_PALAVRA = rf"[\w{MARCAS}]"
NAO_PALAVRA_NEM_ESPACO = rf"[^\w\s{MARCAS}]"

_W = CARACTERE_DE_PALAVRA
_LETRA = rf"(?:[^\W\d_]|[{MARCAS}])"
_SIMBOLOS = r"[*#@&]"
_JUNCAO = rf"(?:(?<={_LETRA}){_SIMBOLOS}+(?={_W})|(?<={_W}){_SIMBOLOS}+(?={_LETRA}))"
_FINAL = rf"(?<={_LETRA})@"
TERMO_COM_SIMBOLO = (
    rf"(?<!{_W}){_W}+(?:(?:{_JUNCAO}{_W}+)+(?:{_FINAL})?|{_FINAL})(?!{_W})(?![\w{MARCAS}-]*\.{_W})"
)
TERMO_SIMPLES = rf"(?!_+(?!{_W})){_W}+"

# Número solto, o que "Remover números" tira. Algarismo colado em letra
# fica no termo (``covid19``, ``mp3``). Roda sobre o texto já sem pontuação
# avulsa, onde um símbolo ao lado de algarismo só sobra dentro de um termo
# com símbolo (``m3#da``): a trava dos dois lados o protege.
PADRAO_NUMERO_SOLTO = re.compile(rf"(?<![\w{MARCAS}*#@&])\d+[ºª°]?(?![\w{MARCAS}*#@&])")


# Caixa baixa da regra de termo. O ``lower`` do Python leva o İ turco a
# "i" + ponto combinante (U+0307), e o ponto solto partia ou duplicava a
# palavra ("İstanbul" virava "stanbul", ao lado do "istanbul" escrito em
# minúscula). Aqui o ponto sai e as duas grafias dão o mesmo termo.
def minusculas(texto: str) -> str:
    return texto.lower().replace("i\u0307", "i")

# Seletores de variação (FE0F pede o desenho colorido, FE0E o de texto):
# invisíveis, saem sempre da forma, senão ❤️ e ❤ seriam duas formas iguais
# na tela.
_SELETORES = "︎️"
_TONS_DE_PELE = re.compile("[\U0001f3fb-\U0001f3ff]")
_NAO_EMOJI = "©®™"


# A classe de caracteres dos pictogramas, montada uma vez a partir da
# propriedade Unicode. © ® ™ são ``Extended_Pictographic`` mas são sinais de
# texto. As faixas varridas cobrem todos os pictogramas do Unicode.
@lru_cache(maxsize=1)
def _classe_pictograma() -> str:
    teste = regex.compile(r"\p{Extended_Pictographic}")
    faixas: list[list[int]] = []
    for inicio, fim in ((0x00A0, 0x3300), (0x1F000, 0x1FB00)):
        for codigo in range(inicio, fim):
            caractere = chr(codigo)
            if caractere in _NAO_EMOJI or not teste.match(caractere):
                continue
            if faixas and faixas[-1][1] == codigo - 1:
                faixas[-1][1] = codigo
            else:
                faixas.append([codigo, codigo])
    return "[" + "".join(_faixa(a, b) for a, b in faixas) + "]"


# Um emoji: um pictograma com seus modificadores (tom de pele, seletor,
# etiquetas das bandeiras regionais 🏴), as sequências unidas por ZWJ
# (👨‍👩‍👧, 🤦‍♀) e as bandeiras de país (par de indicadores regionais). É o
# grafema de emoji do Unicode escrito com o ``re``. Keycaps (1️⃣) ficam de
# fora: começam por algarismo.
@lru_cache(maxsize=1)
def padrao_emoji_texto() -> str:
    elemento = (
        rf"{_classe_pictograma()}"
        r"[\U0001f3fb-\U0001f3ff︎️]*"
        r"[\U000e0020-\U000e007f]*"
    )
    regional = r"[\U0001f1e6-\U0001f1ff]"
    return rf"(?:{elemento}(?:‍{elemento})*|{regional}{{1,2}})"


# A configuração de termo de uma execução: (termos com símbolo, emojis).
def opcoes_de_termo(kwargs: dict[str, Any] | None) -> tuple[bool, bool]:
    kwargs = kwargs or {}
    return (
        bool(kwargs.get("manter_simbolos_internos", True)),
        bool(kwargs.get("emojis_como_conteudo", False)),
    )


# O padrão de termo como texto, para quem o entrega a outra biblioteca.
@lru_cache(maxsize=4)
def _padrao_texto(simbolos: bool, emojis: bool) -> str:
    partes = []
    if emojis:
        partes.append(padrao_emoji_texto())
    if simbolos:
        partes.append(TERMO_COM_SIMBOLO)
    partes.append(TERMO_SIMPLES)
    return "|".join(partes)


@lru_cache(maxsize=4)
def _padrao_compilado(simbolos: bool, emojis: bool) -> re.Pattern:
    return re.compile(_padrao_texto(simbolos, emojis))


# O padrão de termo da configuração. ``kwargs`` é o
# ``kwargs_processar_texto`` da execução, ou qualquer dict com as duas
# chaves; ausentes, valem os padrões (símbolo inteiro, sem emoji).
def padrao_termo(kwargs: dict[str, Any] | None = None) -> re.Pattern:
    return _padrao_compilado(*opcoes_de_termo(kwargs))


def padrao_termo_texto(kwargs: dict[str, Any] | None = None) -> str:
    return _padrao_texto(*opcoes_de_termo(kwargs))


# Padrão dos termos no texto JÁ PROCESSADO (``corpus.processado``): ali os
# termos já vêm separados por espaço e nada mais sobra, então cada trecho
# sem espaço é um termo, qualquer que seja a configuração. É o
# ``token_pattern`` do vetorizador e o separador das redes.
PADRAO_TERMO_PROCESSADO_TEXTO = r"\S+"
PADRAO_TERMO_PROCESSADO = re.compile(PADRAO_TERMO_PROCESSADO_TEXTO)


# Uma forma de emoji como o vocabulário a grava: sem seletor de variação.
# Em palavra é identidade.
def canonizar_forma(forma: str) -> str:
    if forma.isascii():
        return forma
    for seletor in _SELETORES:
        forma = forma.replace(seletor, "")
    return forma


@lru_cache(maxsize=1)
def _padrao_emoji() -> re.Pattern:
    return re.compile(padrao_emoji_texto())


# Tira o tom de pele: 👍🏽 é forma do termo 👍, como "ação" é forma de
# "acao" com a remoção de acentos. O gênero (🤦‍♀ / 🤦‍♂) fica.
def sem_tom_de_pele(texto: str) -> str:
    return _TONS_DE_PELE.sub("", texto)


# Uma palavra escrita pelo usuário (dicionário, palavras vazias e
# preservadas) no espaço em que é comparada: sem seletor e sem tom de pele,
# como o texto chega a essas comparações. O seletor do Windows (Win + .)
# cola o emoji com FE0F.
def palavra_do_usuario(palavra: str) -> str:
    return sem_tom_de_pele(canonizar_forma(palavra))


# Se ``texto`` contém algum emoji.
def tem_emoji(texto: str) -> bool:
    return _padrao_emoji().search(texto) is not None


# Os emojis de ``texto``, na ordem, cada um como grafema completo.
def emojis_do_texto(texto: str) -> list[str]:
    return _padrao_emoji().findall(texto)


# O nome Unicode de um emoji, para o balão da interface: 🤦‍♀ e 🤦‍♂
# quase não se distinguem a 12 px. Em inglês, como o Unicode o publica; a
# bandeira sai pelo código do país. ``None`` para palavra.
def nome_do_emoji(termo: str) -> str | None:
    if not e_emoji(termo):
        return None
    regionais = [c for c in termo if 0x1F1E6 <= ord(c) <= 0x1F1FF]
    if regionais and len(regionais) == len(termo):
        return "flag " + "".join(chr(ord(c) - 0x1F1E6 + ord("A")) for c in regionais)
    nomes = [
        unicodedata.name(c, "").lower()
        for c in termo
        if c not in "\u200d\ufe0e\ufe0f" and not 0xE0020 <= ord(c) <= 0xE007F
    ]
    return " + ".join(n for n in nomes if n) or None


# Se ``termo`` é um emoji inteiro (e não uma palavra).
def e_emoji(termo: str) -> bool:
    return bool(termo) and _padrao_emoji().fullmatch(termo) is not None
