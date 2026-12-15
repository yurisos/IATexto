from iatexto.steps.embed.step_orchestration import Embeddings, EmbedStage, embed_corpus

# Representação vetorial densa de documentos e palavras.
#
# Posição no pipeline: roda depois de vectorize. Três backends
# (LSA / Doc2Vec / SentenceTransformer) compartilham o orquestrador
# único deste step (a função pura ``embed_corpus``):
#
# - **SentenceTransformer** quando ``nome_modelo`` tem mais de 12
#   chars (ex. ``"paraphrase-multilingual-MiniLM-L12-v2"``).
# - **Doc2Vec** quando ``nome_modelo == "Doc2Vec"``.
# - **LSA** para todo o resto; o sufixo depois de ``LSA_`` escolhe a
#   matriz a decompor (``LSA_COUNT`` / ``LSA_BIN`` / ``LSA_TFIDF``).
#
# Após o backend produzir ``doc_vectors`` e ``word_vectors``, o
# substep 4b os põe em L2 e o 4c roda UMAP sobre os documentos para
# produzir ``doc_vectors_reduzido``, que só o HDBSCAN e os mapas usam: as
# medidas semânticas do modelo de tópicos partem dos vetores originais.
#
# ``Embeddings`` (container pós-fit) vive em ``step_orchestration.py``, e os
# 3 backends, em ``encode.py``.
#
# Superfície pública:
#
#     >>> from iatexto.steps.embed import EmbedStage, embed_corpus, Embeddings


__all__ = ["EmbedStage", "Embeddings", "embed_corpus"]
