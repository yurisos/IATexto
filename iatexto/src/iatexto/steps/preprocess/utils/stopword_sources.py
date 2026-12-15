from __future__ import annotations
import json
from functools import lru_cache
from importlib import import_module
from importlib.resources import files
from nltk.stem import SnowballStemmer
from iatexto.steps.preprocess.utils.lemma_sources import (
    fontes_lema_da_lingua,
    linguas_com_lematizacao,
)

# Registry das fontes de stopwords e matriz de capacidade por idioma.
#
# Quatro fontes, todas offline — nenhuma baixa dados em runtime, requisito
# do empacotamento Electron/PyInstaller:
#
# - ``iatexto``  — ``<lang>_stopwords.json``, derivadas das treebanks
#                  Universal Dependencies
#                  (critério em ``stopwords/README.md``): só classes gramaticais
#                  fechadas, o que não a torna a menor das fontes.
# - ``iramuteq`` — ``<lang>_iramuteq.json``, as formas suplementares dos
#                  léxicos do IRaMuTeQ.
# - ``iso``      — ``stopwords_iso.json``, vendorizado do pacote
#                 ``stopwordsiso`` 0.7.1 (MIT), 58 idiomas.
# - ``spacy``   — ``spacy.lang.<lang>.stop_words.STOP_WORDS``, do spaCy
#                 3.8.14 que já é dependência do projeto.
#
# ``nltk`` ficou de fora de propósito: seu corpus ``stopwords`` exige um
# ``nltk.download`` em runtime e quebraria o modo offline (o nltk entra no
# projeto só pelo ``SnowballStemmer``, que não usa dados baixados).
# ``smart`` ficou de fora por cobrir só inglês.
#
# Só entram códigos ISO 639-1 (duas letras), que é o que
# ``_resolver_linguas`` aceita na coluna linguística. Isso descarta cinco
# listas do spaCy em 639-3 (``dsb``, ``grc``, ``hsb``, ``kmr``, ``lij``).
#
# A união é entre FONTES, para o mesmo idioma. União entre IDIOMAS é outra
# coisa e não acontece aqui — cada idioma resolve o seu conjunto
# separadamente (ver ``_resolver_stopwords_e_processador``).

_UTILS_RESOURCES = files("iatexto.steps.preprocess.utils")
_STOPWORDS_RESOURCES = _UTILS_RESOURCES / "stopwords"

# Ordem canônica das fontes (usada na UI e nos relatórios).
FONTES: tuple[str, ...] = ("iatexto", "iramuteq", "iso", "spacy")

# Default do app: ``iatexto``, por remover só
# classes gramaticais fechadas (a ``iso`` apaga palavras de conteúdo como
# "sistema" em pt); idiomas sem a lista ficam sem stopwords, e a Etapa 03
# avisa. Trocar de fonte é escolha explícita do usuário no seletor.
FONTE_PADRAO: str = "iatexto"

# Idiomas com lista no spaCy 3.8.14, filtrados para ISO 639-1. Congelado
# em constante em vez de varrer ``spacy/lang/`` em disco: mantém o
# resultado reprodutível e não depende do layout do bundle PyInstaller.
_LINGUAS_SPACY: frozenset[str] = frozenset(
    {
        "af",
        "am",
        "ar",
        "az",
        "bg",
        "bn",
        "bo",
        "ca",
        "cs",
        "da",
        "de",
        "el",
        "en",
        "es",
        "et",
        "eu",
        "fa",
        "fi",
        "fr",
        "ga",
        "gd",
        "gu",
        "he",
        "hi",
        "hr",
        "ht",
        "hu",
        "hy",
        "id",
        "is",
        "it",
        "ja",
        "kn",
        "ko",
        "ky",
        "la",
        "lb",
        "lg",
        "lt",
        "lv",
        "mk",
        "ml",
        "mr",
        "ms",
        "nb",
        "ne",
        "nl",
        "pl",
        "pt",
        "ro",
        "ru",
        "sa",
        "si",
        "sk",
        "sl",
        "sq",
        "sr",
        "sv",
        "ta",
        "te",
        "th",
        "ti",
        "tl",
        "tn",
        "tr",
        "tt",
        "uk",
        "ur",
        "vi",
        "yo",
        "zh",
    }
)

# Nome Snowball → ISO 639-1. Deriva de ``SnowballStemmer.languages`` menos
# ``porter`` (que é um algoritmo para inglês, não um idioma).
_SNOWBALL_POR_LINGUA: dict[str, str] = {
    "ar": "arabic",
    "da": "danish",
    "de": "german",
    "en": "english",
    "es": "spanish",
    "fi": "finnish",
    "fr": "french",
    "hu": "hungarian",
    "it": "italian",
    "nl": "dutch",
    "no": "norwegian",
    "pt": "portuguese",
    "ro": "romanian",
    "ru": "russian",
    "sv": "swedish",
}


# Idiomas com arquivo ``<lang><sufixo>`` presente no pacote.
def _linguas_com_arquivo(sufixo: str) -> frozenset[str]:
    return frozenset(
        recurso.name[: -len(sufixo)]
        for recurso in _STOPWORDS_RESOURCES.iterdir()
        if recurso.name.endswith(sufixo)
    )


# Idiomas com lista derivada do UD.
@lru_cache(maxsize=1)
def _linguas_iatexto() -> frozenset[str]:
    return _linguas_com_arquivo("_stopwords.json")


# Idiomas com formas suplementares do IRaMuTeQ.
@lru_cache(maxsize=1)
def _linguas_iramuteq() -> frozenset[str]:
    return _linguas_com_arquivo("_iramuteq.json")


# JSON vendorizado do stopwords-iso, carregado uma vez (~224 KB).
@lru_cache(maxsize=1)
def _dados_iso() -> dict[str, list[str]]:
    recurso = _STOPWORDS_RESOURCES / "stopwords_iso.json"
    if not recurso.is_file():
        return {}
    return json.loads(recurso.read_text(encoding="utf-8"))  # type: ignore[no-any-return]


# Idiomas cobertos pelo stopwords-iso, restritos a ISO 639-1.
@lru_cache(maxsize=1)
def _linguas_iso() -> frozenset[str]:
    return frozenset(lg for lg in _dados_iso() if len(lg) == 2)


# Lista de palavras do arquivo ``<lang><sufixo>``, ou ``None`` se não existir.
def _lista_do_arquivo(lingua: str, sufixo: str) -> set[str] | None:
    recurso = _STOPWORDS_RESOURCES / f"{lingua}{sufixo}"
    if not recurso.is_file():
        return None
    return {str(p).lower() for p in json.loads(recurso.read_text(encoding="utf-8"))}


# Lista derivada do UD.
def _stopwords_iatexto(lingua: str) -> set[str] | None:
    return _lista_do_arquivo(lingua, "_stopwords.json")


# Formas suplementares do IRaMuTeQ.
def _stopwords_iramuteq(lingua: str) -> set[str] | None:
    return _lista_do_arquivo(lingua, "_iramuteq.json")


def _stopwords_iso(lingua: str) -> set[str] | None:
    palavras = _dados_iso().get(lingua)
    return {p.lower() for p in palavras} if palavras else None


# Importa o módulo de idioma do spaCy sob demanda. ``import_module`` aceita
# códigos que são palavras reservadas do Python (``is``), o que um
# ``import spacy.lang.is`` não conseguiria expressar.
def _stopwords_spacy(lingua: str) -> set[str] | None:
    if lingua not in _LINGUAS_SPACY:
        return None
    try:
        modulo = import_module(f"spacy.lang.{lingua}.stop_words")
    except Exception:
        return None
    palavras = getattr(modulo, "STOP_WORDS", None)
    return {str(p).lower() for p in palavras} if palavras else None


_CARREGADORES = {
    "iatexto": _stopwords_iatexto,
    "iramuteq": _stopwords_iramuteq,
    "iso": _stopwords_iso,
    "spacy": _stopwords_spacy,
}


# Idiomas cobertos por cada fonte, sem tocar em disco por idioma.
@lru_cache(maxsize=1)
def _cobertura() -> dict[str, frozenset[str]]:
    return {
        "iatexto": _linguas_iatexto(),
        "iramuteq": _linguas_iramuteq(),
        "iso": _linguas_iso(),
        "spacy": _LINGUAS_SPACY,
    }


# Fontes que têm lista para este idioma, em ordem canônica.
def fontes_da_lingua(lingua: str) -> list[str]:
    cobertura = _cobertura()
    return [fonte for fonte in FONTES if lingua in cobertura[fonte]]


# Todos os idiomas que o app reconhece: stopwords em alguma fonte OU
# lematizador em alguma fonte. Alguns idiomas do simplemma (``cy``, ``gv``,
# ``ka``, ``nn``, ``se``) não têm lista de stopwords em fonte nenhuma —
# ainda assim aparecem, porque lematizar com stopwords só personalizadas é
# um uso legítimo, e a interface mostra a lacuna em vez de escondê-la.
#
# Ficam de fora os idiomas escritos sem espaço entre as palavras: a regra
# de termo separa por espaço e pontuação, e neles cada frase inteira virava
# um termo só. Oferecê-los exigiria um segmentador de palavras próprio.
@lru_cache(maxsize=1)
def linguas_suportadas() -> tuple[str, ...]:
    todas: set[str] = set(linguas_com_lematizacao())
    for linguas in _cobertura().values():
        todas |= linguas
    return tuple(sorted(todas - _SEM_ESPACO_ENTRE_PALAVRAS))


# Chinês, japonês, tailandês e tibetano.
_SEM_ESPACO_ENTRE_PALAVRAS = frozenset({"zh", "ja", "th", "bo"})


# Nome do idioma no SnowballStemmer, ou ``None`` se não houver stemmer.
def codigo_snowball(lingua: str) -> str | None:
    nome = _SNOWBALL_POR_LINGUA.get(lingua)
    return nome if nome in SnowballStemmer.languages else None


# União das listas das ``fontes`` pedidas para UM idioma. Fontes sem
# cobertura são ignoradas em silêncio — a UI já avisa antes de chegar aqui,
# via ``matriz_linguas``, e uma exceção aqui abortaria o pipeline por uma
# combinação que o usuário pode ter escolhido de propósito.
#
# ``None`` (não informado) cai no ``FONTE_PADRAO``; ``[]`` é escolha
# explícita de nenhuma fonte — só as stopwords personalizadas valem.
def carregar_stopwords(lingua: str, fontes: list[str] | None = None) -> set[str]:
    if not lingua:
        return set()
    pedidas = [FONTE_PADRAO] if fontes is None else fontes
    escolhidas = [f for f in pedidas if f in _CARREGADORES]
    palavras: set[str] = set()
    for fonte in escolhidas:
        lista = _CARREGADORES[fonte](lingua)
        if lista:
            palavras |= lista
    return palavras


# Matriz de idiomas por capacidade que a Etapa 02/03 consome para desabilitar
# opções com o motivo à mostra, em vez de falhar em silêncio como antes.
def matriz_linguas() -> list[dict[str, object]]:
    return [
        {
            "code": lingua,
            "sources": fontes_da_lingua(lingua),
            "lemmaSources": fontes_lema_da_lingua(lingua),
            "lemmatize": bool(fontes_lema_da_lingua(lingua)),
            "stem": codigo_snowball(lingua) is not None,
        }
        for lingua in linguas_suportadas()
    ]


__all__ = [
    "FONTES",
    "FONTE_PADRAO",
    "carregar_stopwords",
    "codigo_snowball",
    "fontes_da_lingua",
    "linguas_com_lematizacao",
    "linguas_suportadas",
    "matriz_linguas",
]
