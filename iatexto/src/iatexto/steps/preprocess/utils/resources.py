from __future__ import annotations
from iatexto.steps.preprocess.utils.lemma_sources import carregar_lematizador
from iatexto.steps.preprocess.utils.stopword_sources import carregar_stopwords

# Fachada fina sobre os dois registries de recursos linguísticos.
#
# Stopwords e dicionários de lemas são resolvidos por fonte, escolhida pelo
# usuário:
#
# - ``stopword_sources`` — une as listas das fontes marcadas (iatexto/iso/spacy)
# - ``lemma_sources``    — usa a ÚNICA fonte escolhida (iatexto/simplemma/outro)
#
# Estas duas funções atendem a chamadas sem escolha de fonte; quem precisa escolher fontes deve falar com os registries diretamente.


# Dicionário de lemas do idioma pelas ``fontes`` pedidas. Retorna ``None``
# quando nenhuma cobre o idioma.
#
# Os dicionários mapeiam formas flexionadas (chave) → lema (valor). Os do
# IRaMuTeQ (ver NOTICE.md; GPL) vivem em ``utils/lemma_dicts``; os demais vêm
# do ``simplemma``. Ambos expõem ``get(chave, default)``, que é tudo que o
# ``PreProcessadorTexto`` consome.
def _load_lemma_dict(lingua: str, fonte: str | None = None, caminho_usuario: str | None = None):
    return carregar_lematizador(lingua, fonte, caminho_usuario)


# Stopwords do idioma pelas ``fontes`` pedidas (default: ``FONTE_PADRAO``).
# Retorna ``None`` quando nenhuma fonte cobre o idioma, preservando o
# contrato antigo de "ausente" que os callers testam com ``if lista``.
def _load_stopwords(lingua: str, fontes: list[str] | None = None) -> list[str] | None:
    palavras = carregar_stopwords(lingua, fontes)
    if not palavras:
        return None
    return sorted(palavras)


__all__ = ["_load_lemma_dict", "_load_stopwords"]
