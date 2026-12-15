from __future__ import annotations
import base64
import io
import re
from functools import lru_cache
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

# Fontes do app no backend. A fonte única são os arquivos gerados em
# ``iatexto-frontend/src/assets/fonts/iatexto/``: o ``fontes.css`` com as
# ``@font-face``, os woff2 e a TTF da nuvem (o Pillow não lê woff2). O
# executável empacotado leva a pasta como ``iatexto/fontes_app`` (ver
# ``packaging/iatexto-api.spec``).
#
# O relatório e os HTMLs exportados embutem as faces de que precisam
# (``css_das_fontes``), em data URI e recortadas aos caracteres que o
# arquivo usa (``recortar_fonte``; ler woff2 pede o ``brotli``):
# abrem com o desenho do app em qualquer máquina, sem rede e sem fonte
# instalada, com poucas dezenas de KB por face.

_FACE = re.compile(r"@font-face\s*\{(?P<corpo>[^}]*)\}")
_URL = re.compile(r'url\("\./(?P<arquivo>[^"]+)"\)')

# Pilhas das famílias do app, as mesmas de ``styles.css``.
PILHAS = {
    "sans": '"IATexto Sans", sans-serif',
    "serif": '"IATexto Leitura", sans-serif',
    "titulo": '"IATexto Sans", sans-serif',
    "marca": '"IATexto Marca", serif',
    "mono": '"IATexto Mono", monospace',
}

# Família de cada pilha, para escolher as faces a embutir.
_FAMILIAS = {
    "sans": "IATexto Sans",
    "serif": "IATexto Leitura",
    "titulo": "IATexto Sans",
    "marca": "IATexto Marca",
    "mono": "IATexto Mono",
}


# Primeiro candidato existente: a cópia empacotada ao lado do módulo, e
# depois a pasta do frontend no monorepo.
def pasta_das_fontes() -> Path:
    aqui = Path(__file__).resolve()
    candidatos = (
        aqui.with_name("fontes_app"),
        aqui.parents[3] / "iatexto-frontend" / "src" / "assets" / "fonts" / "iatexto",
    )
    for candidato in candidatos:
        if (candidato / "fontes.css").is_file():
            return candidato
    raise FileNotFoundError(
        "Fontes do app não encontradas em: " + ", ".join(str(c) for c in candidatos)
    )


# A TTF da nuvem de palavras (``IATexto Nuvem``), com que o arranjo é medido.
# O nome leva o peso (``nuvem-600.ttf``), que vem de ``fontes.toml``.
def fonte_da_nuvem() -> Path:
    return next(pasta_das_fontes().glob("nuvem-*.ttf"))


# Features mantidas no recorte: as de texto corrido que o ``fontTools``
# mantém por padrão (kerning, ligaduras, acentos, formas do árabe) e os
# algarismos tabulares do ``tabular-nums``. Manter todas (``*``)
# quadruplicava o tempo sem nada que um arquivo exportado use.
_FEATURES = [*subset.Options().layout_features, "tnum"]


# Pontos Unicode que a fonte ``dados`` cobre. Só lê o ``cmap``: a fonte
# que não serve ao texto (persa, hebraico, armênio) nem é decodificada.
@lru_cache(maxsize=64)
def _cobertura(dados: bytes) -> frozenset[int]:
    return frozenset(TTFont(io.BytesIO(dados)).getBestCmap())


# A fonte ``dados`` (woff2) como TTF, decodificada uma vez por sessão: o
# ``fontTools`` reconstrói o ``glyf`` do woff2 em Python puro, e isso
# custava mais da metade de cada recorte.
@lru_cache(maxsize=64)
def _ttf(dados: bytes) -> bytes:
    fonte = TTFont(io.BytesIO(dados))
    fonte.flavor = None
    saida = io.BytesIO()
    fonte.save(saida)
    return saida.getvalue()


# Uma fonte (woff2) recortada aos ``caracteres`` que ela cobre (mais o que
# as features alcançam a partir deles), em WOFF, ou ``None`` se não cobre
# nenhum. Sai em WOFF (zlib) e sem hinting: o WOFF2 recomprime com brotli
# no nível máximo, o que custava mais que o próprio recorte. Guardado por
# fonte e conjunto de caracteres: exportar o mesmo projeto de novo não
# recorta outra vez.
@lru_cache(maxsize=256)
def recortar_fonte(dados: bytes, caracteres: frozenset[str]) -> bytes | None:
    unicodes = sorted({ord(c) for c in caracteres} & _cobertura(dados))
    if not unicodes:
        return None
    fonte = TTFont(io.BytesIO(_ttf(dados)))
    opcoes = subset.Options()
    opcoes.layout_features = _FEATURES
    opcoes.name_IDs = ["*"]
    opcoes.hinting = False
    opcoes.notdef_outline = True
    recorte = subset.Subsetter(opcoes)
    recorte.populate(unicodes=unicodes)
    recorte.subset(fonte)
    saida = io.BytesIO()
    fonte.flavor = "woff"
    fonte.save(saida)
    return saida.getvalue()


# Propriedades de uma regra ``@font-face`` do CSS gerado.
def _propriedades(corpo: str) -> dict[str, str]:
    props = {}
    for linha in corpo.split(";"):
        nome, _, valor = linha.partition(":")
        if valor:
            props[nome.strip()] = valor.strip()
    return props


# Faces do CSS gerado: (família, propriedades, corpo da regra, bytes).
@lru_cache(maxsize=1)
def _faces() -> tuple[tuple[str, dict[str, str], str, bytes], ...]:
    pasta = pasta_das_fontes()
    faces = []
    for achado in _FACE.finditer((pasta / "fontes.css").read_text(encoding="utf-8")):
        corpo = achado.group("corpo")
        props = _propriedades(corpo)
        dados = (pasta / _URL.search(corpo).group("arquivo")).read_bytes()
        faces.append((props["font-family"].strip('"'), props, corpo, dados))
    return tuple(faces)


# Chave ``família:peso`` (``i`` no fim para itálico) de uma face.
def _chave(familia: str, props: dict[str, str]) -> str:
    italico = "i" if props.get("font-style") == "italic" else ""
    return f"{familia}:{props.get('font-weight')}{italico}"


# A face pedida (``"serif:400i"``) na chave da família que a pilha usa:
# vários papéis podem apontar para a mesma família.
def _chave_pedida(face: str) -> str:
    pilha, _, peso = face.partition(":")
    return f"{_FAMILIAS[pilha]}:{peso}"


# A regra ``@font-face`` com o arquivo (WOFF recortado) em data URI.
def _regra(corpo: str, dados: bytes) -> str:
    uri = "data:font/woff;base64," + base64.b64encode(dados).decode("ascii")
    corpo = corpo.replace('format("woff2")', 'format("woff")')
    return "@font-face{" + _URL.sub(f'url("{uri}")', corpo) + "}"


# As ``@font-face`` das ``faces`` pedidas (``"sans:400"``, ``"serif:400i"``;
# a pilha é uma chave de ``PILHAS``), em data URI, cada uma recortada aos
# caracteres de ``texto``. Face que não cobre nenhum (as de persa, hebraico
# e armênio, num documento sem essas escritas) fica de fora.
def css_das_fontes(faces: tuple[str, ...], texto: str) -> str:
    pedidas = {_chave_pedida(f) for f in faces}
    caracteres = frozenset(texto)
    regras = []
    for familia, props, corpo, dados in _faces():
        if _chave(familia, props) not in pedidas:
            continue
        recortada = recortar_fonte(dados, caracteres)
        if recortada is not None:
            regras.append(_regra(corpo, recortada))
    return "\n".join(regras)
