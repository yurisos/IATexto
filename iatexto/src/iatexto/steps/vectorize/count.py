from __future__ import annotations
from dataclasses import dataclass
from typing import Any
import numpy as np
from sklearn.feature_extraction.text import CountVectorizer
from iatexto.termos import PADRAO_TERMO_PROCESSADO_TEXTO

# Substep 3a — Vetorização count two-pass.
#
# Passe 1: vetorizador permissivo (min_df=1, sem max_features) sobre o
# corpus processado (segmentado ou não) para medir o vocabulário
# completo antes dos filtros do usuário.
#
# Passe 2: vetorizador real com kwargs do usuário sobre o corpus
# processado (possivelmente segmentado). Esse é o output que
# downstream consome.
#
# A separação two-pass permite o relatório apresentar "vocabulário
# completo" vs "vocabulário selecionado" (e o % retido). Por isso o passe
# 1 só afrouxa os FILTROS: ``lowercase`` acompanha o do usuário, senão os
# dois vocabulários deixam de ser comparáveis (o permissivo colapsaria
# ``Estado``/``estado`` que o real mantém separados) e o % retido mente.
#
# Retenção: o segmento cuja linha do passe 2 soma zero (só stopwords, ou
# todo token cortado por min_df/max_df/max_features) sai da análise.
# ``count_vectors`` já volta recortado, com uma linha por DOCUMENTO; o
# vetorizador é fitado uma vez só, sobre todos os segmentos. Refitar
# depois do corte não mudaria o vocabulário (linha zerada não conta na
# frequência de coluna alguma), exceto pelo ``max_df`` proporcional, que
# assim fica medido sobre os segmentos iniciais — e é isso que impede o
# corte de alimentar a si mesmo. Com ``reter_so_com_vocabulario=False``
# (só no SBERT) todo segmento vira documento, inclusive os de linha vazia.


@dataclass
class CountResult:
    count_vectorizer: CountVectorizer
    count_vectors: Any  # scipy.sparse.csr_matrix, só documentos retidos
    # Posição, em ``corpus_processado``, de cada documento retido.
    idx_segmentos_validos: np.ndarray
    vocabulario: np.ndarray
    count_tokens_processado: Any  # matrix
    count_tokens_textos_df_original: Any | None  # matrix se segmentado, senão None
    tamanho_vocabulario_original: int
    ocorrencias_vocabulario_original: int
    dict_tokens_counts: dict[str, int]


def compute_count_vectorization(
    *,
    corpus_processado,
    foi_segmentado: bool,
    textos_df_original_processado,
    kwargs_count_vectorizer: dict,
    reter_so_com_vocabulario: bool = True,
) -> CountResult:
    # --- Passe 1: tamanho do vocabulário completo (sem filtros do usuário) ---
    ngram_range = kwargs_count_vectorizer["ngram_range"]
    count_vectorizer_permissivo = CountVectorizer(
        lowercase=kwargs_count_vectorizer.get("lowercase", True),
        ngram_range=ngram_range,
        max_df=1.0,
        min_df=1,
        max_features=None,
        binary=False,
        token_pattern=kwargs_count_vectorizer.get("token_pattern", PADRAO_TERMO_PROCESSADO_TEXTO),
        encoding="utf-8",
    )
    vectors_permissivo = count_vectorizer_permissivo.fit_transform(corpus_processado)
    tamanho_vocabulario_original = len(count_vectorizer_permissivo.get_feature_names_out())
    ocorrencias_vocabulario_original = int(vectors_permissivo.sum())

    # --- Passe 2: vetorização real consumida downstream ---
    count_vectorizer = CountVectorizer(**kwargs_count_vectorizer)
    count_vectors = count_vectorizer.fit_transform(corpus_processado)
    if reter_so_com_vocabulario:
        idx_segmentos_validos = np.flatnonzero(count_vectors.getnnz(axis=1) > 0)
        count_vectors = count_vectors[idx_segmentos_validos]
    else:
        idx_segmentos_validos = np.arange(count_vectors.shape[0])
    count_tokens_processado = count_vectors.sum(axis=0)
    vocabulario = count_vectorizer.get_feature_names_out()

    dict_tokens_counts: dict[str, int] = {}
    for i, token in enumerate(vocabulario):
        dict_tokens_counts[token] = int(count_tokens_processado[:, i].sum())

    count_tokens_textos_df_original = None
    if foi_segmentado:
        vectors_original = count_vectorizer.transform(textos_df_original_processado)
        count_tokens_textos_df_original = vectors_original.sum(axis=0)

    return CountResult(
        count_vectorizer=count_vectorizer,
        count_vectors=count_vectors,
        idx_segmentos_validos=idx_segmentos_validos,
        vocabulario=vocabulario,
        count_tokens_processado=count_tokens_processado,
        count_tokens_textos_df_original=count_tokens_textos_df_original,
        tamanho_vocabulario_original=tamanho_vocabulario_original,
        ocorrencias_vocabulario_original=ocorrencias_vocabulario_original,
        dict_tokens_counts=dict_tokens_counts,
    )
