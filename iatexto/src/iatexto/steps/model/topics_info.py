from __future__ import annotations
import itertools
import numpy as np
import pandas as pd

# Substep 5c — Extrai topics_info + centroides + bookkeeping.
#
# Roda depois de ``fit_bertopic``:
#   - regenera rótulos curtos (top-5 words) e atribui ao bertopic
#   - extrai DataFrame ``topics_info`` (count + label + words)
#   - calcula contagens de classificação e cores por tópico
#   - copia ``topicos_lista`` para ``df_documentos["Tópico"]``
#   - separa os centroides V3 dos tópicos (substep auxiliar)


def build_topics_info(modelo):
    modelo.rotulos = modelo.bertopic.generate_topic_labels(
        nr_words=5, topic_prefix=True, word_length=10, separator=" - "
    )
    modelo.bertopic.set_topic_labels(modelo.rotulos)
    modelo.topicos_info = modelo.bertopic.get_topic_info()
    topicos_bertopic = modelo.bertopic.get_topics()
    modelo.topicos_bertopic = topicos_bertopic
    modelo.docs_classificados_count = modelo.topicos_info.loc[
        modelo.topicos_info["Topic"] != -1, "Count"
    ].sum()
    modelo.docs_total_count = modelo.topicos_info["Count"].sum()
    modelo.docs_classificados_porcentagem = round(
        (modelo.docs_classificados_count / modelo.docs_total_count) * 100, 2
    )
    modelo.topicos_lista = modelo.bertopic.topics_
    modelo.iatexto.df_documentos["Tópico"] = modelo.topicos_lista
    modelo.iatexto.df_documentos.drop(
        columns=["N-TF-IDF", "N-Simi", "Chi2", "Escore"], errors="ignore", inplace=True
    )
    cores = itertools.cycle(modelo.iatexto.cores_classes)
    modelo.topico_cor_mapper = {
        topico: next(cores) for topico in modelo.topicos_info["Topic"].values if topico != -1
    }


# Centroides V3 dos tópicos, sem a linha dos outliers: a mesma matriz que
# ``att_bertopic_embeddings`` pôs em ``topic_embeddings_`` (já centralizada
# e em L2).
def compute_centroides_topicos(modelo):
    modelo.centroides_topicos = np.asarray(
        modelo.bertopic.topic_embeddings_[modelo.bertopic._outliers :]
    )


# Snapshot dos args para a rede de tópicos ANTES de fusões/relabels.
#
# ``fundir_topicos`` chama isso uma vez, no início, para preservar a
# rede pré-fusão como referência. Retorna o DataFrame de similaridades
# tópico-vs-tópico e a lista de counts (ambos filtrados por outliers).
def get_args_rede_topicos_originais(modelo) -> tuple[pd.DataFrame, list[int]]:
    outliers = modelo.bertopic._outliers
    lista_topicos = modelo.rotulos[outliers:]
    counts_topicos = modelo.topicos_info["N"][outliers:].to_list()
    simi_topicos_df = pd.DataFrame(
        modelo.similaridades_topicos_x_topicos,
        columns=lista_topicos,
        index=lista_topicos,
    )
    return simi_topicos_df, counts_topicos
