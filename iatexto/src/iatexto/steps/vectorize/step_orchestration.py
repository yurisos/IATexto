from __future__ import annotations
from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any
import pandas as pd
from iatexto.config import IATextoConfig
from iatexto.documentos import (
    COLUNA_INDICE,
    COLUNA_PROCESSADO,
    COLUNA_SEGMENTO,
    COLUNA_TEXTO,
    verificar_alinhamento,
)
from iatexto.orchestrator import Stage
from iatexto.steps.vectorize.count import compute_count_vectorization
from iatexto.steps.vectorize.ohe import compute_ohe
from iatexto.steps.vectorize.report import build_lexical_report
from iatexto.steps.vectorize.stats import compute_lexical_stats
from iatexto.steps.vectorize.tfidf import compute_tfidf

if TYPE_CHECKING:
    import numpy as np
    from scipy.sparse import csr_matrix

# ``VectorizeStage`` — orquestrador único do pacote ``vectorize``.
#
# A função pura :func:`vectorize_corpus` chama os 5 substeps em ordem
# e monta o :class:`VectorizeOutput` tipado.
#
# Ordem fixa:
#     count  — vetorização count two-pass + stats brutas
#     ohe    — binarização one-hot
#     tfidf  — TF-IDF transform (com auto-cura)
#     stats  — DataFrame de estatísticas léxicas + xlsx
#     report — string de relatório legível
#
# Cada substep é uma função pura, testável em isolamento. ``vectorize`` não
# importa nada dos outros steps — o orchestrator é a única peça que
# sabe a topologia entre steps.


# --------------------------------------------------------------------- #
# Contratos de I/O do step                                              #
# --------------------------------------------------------------------- #


# Inputs que o vectorize stage precisa do upstream.
#
# O contrato carrega primitivos puros. O orchestrator extrai os
# primitivos do ``PreprocessOutput`` e preenche o ``VectorizeInput`` aqui.
@dataclass(frozen=True)
class VectorizeInput:
    config: IATextoConfig
    output_folder: str
    processado: pd.Series
    foi_segmentado: bool
    textos_df_original_processado: Any
    dict_formas_associadas: dict
    kwargs_processar_texto: dict
    n_textos: int
    n_segmentos: int
    # Fonte de ``Índice``/``Texto`` de ``df_documentos``. Sem ele (testes
    # da função pura), ``df_documentos`` sai só com as colunas derivadas
    # de ``processado``.
    df_segmentado: pd.DataFrame | None = None
    lingua_por_segmento: list[str] | None = None


# Outputs que o vectorize stage produz.
#
# Tudo que é por linha aqui é por DOCUMENTO — o segmento que sobreviveu
# à retenção (ver count). ``df_documentos`` é a tabela dessas
# linhas: ``Índice`` (texto de origem), ``Texto``, ``Texto Processado`` e
# ``Segmento`` (posição em ``df_segmentado``). Daqui em diante nenhum
# stage lê ``df_segmentado``/``bruto``/``processado``: esses seguem
# descrevendo segmentos, para as Etapas 02 e 03.
@dataclass(frozen=True)
class VectorizeOutput:
    df_documentos: pd.DataFrame
    lingua_por_documento: list[str]
    n_segmentos_excluidos: int
    count_vectors: csr_matrix
    ohe_vectors: csr_matrix
    tfidf_vectors: csr_matrix
    vocabulary: np.ndarray
    stats_vocabulario_df: pd.DataFrame
    count_tokens_processado: Any  # int | np.matrix
    tamanho_vocabulario_original: int
    ocorrencias_vocabulario_original: int
    bow_relatorio: str
    # Primitivos expostos para downstream (embed, model)
    # consumirem sem precisar de uma instância container.
    count_vectorizer: Any  # sklearn CountVectorizer fitado
    tfidf_vectorizer: Any  # sklearn TfidfTransformer fitado
    tfidf_medio_tokens: Any
    count_tokens_textos_df_original: Any
    dict_tokens_counts: dict


# --------------------------------------------------------------------- #
# Função pura — o trabalho real                                         #
# --------------------------------------------------------------------- #


# Tabela dos documentos retidos, com índice posicional 0..n-1. Copia só
# ``Índice``/``Texto`` de ``df_segmentado``: as demais colunas que já
# circularam por ele (``Texto Processado`` do step2d, ``Tópico`` do
# modelo) não são dele, e o recorte não pode herdá-las.
def _montar_df_documentos(df_segmentado, processado, idx) -> pd.DataFrame:
    if df_segmentado is None:
        documentos = pd.DataFrame(index=range(len(idx)))
    else:
        colunas = [c for c in (COLUNA_INDICE, COLUNA_TEXTO) if c in df_segmentado.columns]
        documentos = df_segmentado[colunas].iloc[idx].reset_index(drop=True)
    documentos[COLUNA_PROCESSADO] = pd.Series(processado).iloc[idx].to_numpy()
    documentos[COLUNA_SEGMENTO] = idx
    return documentos


# Roda BoW + TF-IDF sobre os primitivos do step de preprocess.
#
# Argumentos:
#     input: dataclass com os primitivos (config, output_folder,
#         processado, foi_segmentado, textos_df_original_processado,
#         dict_formas_associadas, kwargs_processar_texto, n_textos,
#         n_segmentos). Nenhum desses é uma instância de classe de
#         outro step.
#
# Retorna:
#     :class:`VectorizeOutput` com as três variantes da matriz BoW
#     (count / ohe / tfidf), o array de vocabulário, estatísticas
#     de vocabulário, o relatório legível e os sklearn vectorizers
#     fitados.
def vectorize_corpus(input: VectorizeInput) -> VectorizeOutput:
    if input.processado is None:
        raise RuntimeError(
            "vectorize_corpus chamado sem ``processado`` populado — "
            "preprocess precisa rodar primeiro."
        )

    kwargs_count_vectorizer = input.config.count_vectorizer.model_dump()
    kwargs_tfidf_vectorizer = input.config.tfidf_vectorizer.model_dump()

    # Substep 3a: vetorização count + stats brutas de vocab.
    count_result = compute_count_vectorization(
        corpus_processado=input.processado,
        foi_segmentado=input.foi_segmentado,
        textos_df_original_processado=input.textos_df_original_processado,
        kwargs_count_vectorizer=kwargs_count_vectorizer,
        reter_so_com_vocabulario=input.config.preprocess.apenas_documentos_com_vocabulario,
    )

    # Substep 3b: binarização (depende de count).
    ohe_vectors = compute_ohe(count_result.count_vectors)

    # Substep 3c: TF-IDF (depende de count; pode mutar kwargs via
    # auto-cura se smooth_idf=False produzir divisão por zero).
    tfidf_result = compute_tfidf(count_result.count_vectors, kwargs_tfidf_vectorizer)

    # Substep 3d: DataFrame de estatísticas léxicas.
    stats_vocabulario_df = compute_lexical_stats(
        vocabulario=count_result.vocabulario,
        ohe_vectors=ohe_vectors,
        count_tokens_processado=count_result.count_tokens_processado,
        tfidf_medio_tokens=tfidf_result.tfidf_medio_tokens,
        kwargs_processar_texto=input.kwargs_processar_texto,
        dict_formas_associadas=input.dict_formas_associadas,
    )

    # Substep 3e: relatório legível.
    relatorio = build_lexical_report(
        tamanho_vocabulario_original=count_result.tamanho_vocabulario_original,
        ocorrencias_vocabulario_original=count_result.ocorrencias_vocabulario_original,
        vocabulario=count_result.vocabulario,
        n_textos=input.n_textos,
        foi_segmentado=input.foi_segmentado,
        count_tokens_processado=count_result.count_tokens_processado,
        n_segmentos=input.n_segmentos,
        count_tokens_textos_df_original=count_result.count_tokens_textos_df_original,
        n_documentos=len(count_result.idx_segmentos_validos),
    )

    idx = count_result.idx_segmentos_validos
    df_documentos = _montar_df_documentos(input.df_segmentado, input.processado, idx)
    lingua_por_documento = (
        [input.lingua_por_segmento[i] for i in idx] if input.lingua_por_segmento else []
    )
    verificar_alinhamento(
        "vectorize",
        df_documentos=df_documentos,
        lingua_por_documento=lingua_por_documento,
        count_vectors=count_result.count_vectors,
        ohe_vectors=ohe_vectors,
        tfidf_vectors=tfidf_result.tfidf_vectors,
    )
    return VectorizeOutput(
        df_documentos=df_documentos,
        lingua_por_documento=lingua_por_documento,
        n_segmentos_excluidos=len(input.processado) - len(idx),
        count_vectors=count_result.count_vectors,
        ohe_vectors=ohe_vectors,
        tfidf_vectors=tfidf_result.tfidf_vectors,
        vocabulary=count_result.vocabulario,
        stats_vocabulario_df=stats_vocabulario_df,
        count_tokens_processado=count_result.count_tokens_processado,
        tamanho_vocabulario_original=count_result.tamanho_vocabulario_original,
        ocorrencias_vocabulario_original=count_result.ocorrencias_vocabulario_original,
        bow_relatorio=relatorio,
        count_vectorizer=count_result.count_vectorizer,
        tfidf_vectorizer=tfidf_result.tfidf_vectorizer,
        tfidf_medio_tokens=tfidf_result.tfidf_medio_tokens,
        count_tokens_textos_df_original=count_result.count_tokens_textos_df_original,
        dict_tokens_counts=count_result.dict_tokens_counts or {},
    )


# --------------------------------------------------------------------- #
# Adapter do DAG                                                        #
# --------------------------------------------------------------------- #


# Shim fino que cabea o ctx do DAG para :func:`vectorize_corpus`.
class VectorizeStage(Stage):
    inputs = {
        "config",
        "output_folder",
        "processado",
        "foi_segmentado",
        "textos_df_original_processado",
        "dict_formas_associadas",
        "kwargs_processar_texto",
        "textos",
        # Fonte de ``df_documentos``/``lingua_por_documento`` — as últimas
        # leituras por segmento do pipeline.
        "df_segmentado",
        "lingua_por_segmento",
    }
    outputs = {
        "df_documentos",
        "lingua_por_documento",
        "n_segmentos_excluidos",
        "count_vectors",
        "ohe_vectors",
        "tfidf_vectors",
        "vocabulary",
        "stats_vocabulario_df",
        "count_tokens_processado",
        "tamanho_vocabulario_original",
        "ocorrencias_vocabulario_original",
        "bow_relatorio",
        "count_vectorizer",
        "tfidf_vectorizer",
        "tfidf_medio_tokens",
        "count_tokens_textos_df_original",
        "dict_tokens_counts",
    }

    def run(self, ctx) -> Mapping[str, Any]:
        result = vectorize_corpus(
            VectorizeInput(
                config=ctx["config"],
                output_folder=ctx["output_folder"],
                processado=ctx["processado"],
                foi_segmentado=ctx["foi_segmentado"],
                textos_df_original_processado=ctx["textos_df_original_processado"],
                dict_formas_associadas=ctx["dict_formas_associadas"],
                kwargs_processar_texto=ctx["kwargs_processar_texto"],
                n_textos=len(ctx["textos"]),
                n_segmentos=len(ctx["df_segmentado"]),
                df_segmentado=ctx["df_segmentado"],
                lingua_por_segmento=ctx.get("lingua_por_segmento"),
            )
        )
        return {
            "df_documentos": result.df_documentos,
            "lingua_por_documento": result.lingua_por_documento,
            "n_segmentos_excluidos": result.n_segmentos_excluidos,
            "count_vectors": result.count_vectors,
            "ohe_vectors": result.ohe_vectors,
            "tfidf_vectors": result.tfidf_vectors,
            "vocabulary": result.vocabulary,
            "stats_vocabulario_df": result.stats_vocabulario_df,
            "count_tokens_processado": result.count_tokens_processado,
            "tamanho_vocabulario_original": result.tamanho_vocabulario_original,
            "ocorrencias_vocabulario_original": result.ocorrencias_vocabulario_original,
            "bow_relatorio": result.bow_relatorio,
            "count_vectorizer": result.count_vectorizer,
            "tfidf_vectorizer": result.tfidf_vectorizer,
            "tfidf_medio_tokens": result.tfidf_medio_tokens,
            "count_tokens_textos_df_original": result.count_tokens_textos_df_original,
            "dict_tokens_counts": result.dict_tokens_counts,
        }


__all__ = [
    "VectorizeInput",
    "VectorizeOutput",
    "VectorizeStage",
    "vectorize_corpus",
]
