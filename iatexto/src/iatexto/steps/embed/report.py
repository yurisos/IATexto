from __future__ import annotations
from typing import Any

# Substep 4d — Constrói a string de relatório legível dos embeddings.
#
# Pura formatação de texto a partir dos primitivos calculados pelos
# substeps anteriores. Branch por backend (LSA / Doc2Vec /
# SentenceTransformer) pra mostrar os parâmetros relevantes.


def build_embeddings_report(
    *,
    nome_modelo: str,
    abordagem: str,
    doc_vectors: Any,
    word_vectors: Any,
    doc_vectors_reduzido: Any,
    modelo: Any,
    vetores_normalizados: bool,
    redutor_umap: Any,
) -> str:
    relatorio = "Relatório de representação de textos e palavras em vetores densos (embeddings)\n\n"
    relatorio += (
        f"Textos: N={doc_vectors.shape[0]} documentos representados em vetores com "
        f"{doc_vectors.shape[1]} dimensões "
        f"({doc_vectors_reduzido.shape[1]} após redução)\n"
    )
    relatorio += (
        f"Vocabulário: N={word_vectors.shape[0]} palavras incorporadas em vetores com "
        f"{word_vectors.shape[1]} dimensões\n"
    )
    relatorio += f"\nModelo: {nome_modelo}\n"

    if abordagem == "Doc2Vec":
        relatorio += "\nParâmetros Doc2Vec:\n"
        relatorio += (
            f"\tTamanho dos vetores: {modelo.vector_size} dimensões\n"
            f"\tJanela de contexto: {modelo.window} palavras\n"
            f"\tFrequência mínima: {modelo.min_count}\n"
            f"\tÉpocas: {modelo.epochs}\n"
            f"\tAbordagem: {'Paragraph Vector-Distributed Memory (PV-DM)' if modelo.dm == 1 else 'Paragraph Vector-Distributed Bag of Words (PV-DBOW)'}\n"
            f"\tSoftmax hierárquico: {modelo.hs} (amostragem negativa: {modelo.negative})\n"
            f"\tTamanho máximo do vocabulário: {modelo.max_vocab_size or 'sem teto'}\n"
            f"\tTreinamento dos vetores de palavras com PV-DBOW: {'Sim' if modelo.dbow_words == 1 else 'Não'}\n"
            f"\tJanela de contexto assimétrica: {'Sim' if modelo.shrink_windows == 1 else 'Não'}\n"
        )
    elif abordagem == "LSA":
        relatorio += "\nParâmetros LSA com TruncatedSVD:\n"
        relatorio += (
            f"\tNúmero de componentes: {modelo.n_components}\n"
            f"\tNúmero de iterações: {modelo.n_iter}\n"
            f"\tAlgoritmo de Singular Value Decomposition (SVD): {modelo.algorithm}\n"
        )
    elif abordagem == "SentenceTransformer":
        relatorio += (
            "\nInformações sobre o modelo Sentence-Transformers utilizado: "
            f"https://huggingface.co/sentence-transformers/{nome_modelo}\n"
        )

    relatorio += (
        f"\nVetores normalizados após carregamento: {'Sim' if vetores_normalizados else 'Não'}\n"
    )
    relatorio += (
        f"\nParâmetros UMAP:\n"
        f"\tNúmero de componentes: {redutor_umap.n_components}\n"
        f"\tMétrica: {redutor_umap.metric}\n"
        f"\tNúmero de vizinhos: {redutor_umap.n_neighbors}\n"
        f"\tDistância mínima: {redutor_umap.min_dist}"
    )
    return relatorio
