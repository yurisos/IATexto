from __future__ import annotations
from typing import Any
import numpy as np
import pandas as pd
from bertopic.backend import BaseEmbedder
from bertopic.cluster import BaseCluster
from bertopic.dimensionality import BaseDimensionalityReduction
from bertopic.vectorizers import ClassTfidfTransformer
from sklearn.preprocessing import LabelEncoder
from iatexto._logging import get_logger
from iatexto.exceptions import InvalidManualTopicsError
from iatexto.steps.model.utils import geometria
from iatexto.steps.model.utils.bertopic_custom import CustomBERTopic

# Substep 5b — Fita CustomBERTopic e atualiza embeddings dos tópicos.
#
# Plug do BERTopic com componentes neutralizados:
#   - embedding_model = BaseEmbedder()  → embeddings já pré-computados
#     pelo pacote ``embed``; sem reencoding.
#   - umap_model = BaseDimensionalityReduction()  → redução já feita.
#   - hdbscan_model = BaseCluster()  → labels já vêm de ``topicos_y``
#     (HDBSCAN fitado pelo step5a, ou manual).
#   - ctfidf_model = ClassTfidfTransformer() sempre no padrão: o
#     C-TF-IDF sai na exportação dos vocabulários como o do BERTopic e
#     precisa ser o dele. A ponderação pela raridade entre tópicos vale
#     só para o N-TF-IDF (step5e).
#
# ``topicos_y`` é resolvido de 3 fontes:
#   1. ``topico_manual_series`` (série extraída antes do filtro de
#      partição); fallback para coluna de ``metadados_df`` em projetos
#      sem wizard (``topicos_manuais`` é nome de coluna)
#   2. lista fornecida se ``topicos_manuais`` é lista
#   3. ``clusterizador.labels_`` (default — output do step5a)
#
# Depois de todo ajuste (inicial, fusão, exclusão, outliers,
# restauração), ``att_bertopic_embeddings`` substitui os topic embeddings
# que o BERTopic calculou no UMAP pelos centroides V3
# (``utils/geometria.py``): uma matriz só para dendrograma, fusão, redes,
# N-Simi, texto × tópico e outliers.


log = get_logger(__name__)


def fit_bertopic(modelo):
    label_encoder_mapper = None

    if modelo.topicos_manuais is not None and type(modelo.topicos_manuais) is not list:
        try:
            modelo.topicos_y, label_encoder_mapper = _codificar_rotulos_manuais(
                _rotulos_manuais_por_documento(modelo)
            )
            if label_encoder_mapper is None:
                modelo.topicos_manuais = modelo.topicos_y
        except (KeyError, IndexError, AttributeError) as exc:
            log.warning(
                "Manual topics column %r not found in metadata; skipping BERTopic fit.",
                modelo.topicos_manuais,
            )
            raise InvalidManualTopicsError(
                f"Manual topics column {modelo.topicos_manuais!r} not found in metadata."
            ) from exc
    elif modelo.topicos_manuais is not None and type(modelo.topicos_manuais) is list:
        modelo.topicos_y = modelo.topicos_manuais
    else:
        modelo.topicos_y = modelo.clusterizador.labels_

    modelo.embedding_model = BaseEmbedder()
    modelo.empty_umap = BaseDimensionalityReduction()
    modelo.hdbscan_model = BaseCluster()
    ctfidf_model = ClassTfidfTransformer()

    modelo.bertopic = CustomBERTopic(
        iatexto=modelo.iatexto,
        language="multilingual",
        embedding_model=modelo.embedding_model,
        umap_model=modelo.empty_umap,
        hdbscan_model=modelo.hdbscan_model,
        vectorizer_model=modelo.count_vectorizer_bertopic,
        ctfidf_model=ctfidf_model,
        top_n_words=modelo.top_n_words,
        nr_topics=None,
        calculate_probabilities=False,
        verbose=False,
    )

    modelo.topicos_lista, modelo.probabilidades = modelo.bertopic.fit_transform(
        modelo.iatexto.corpus.processado,
        embeddings=modelo.embeddings,
        y=modelo.topicos_y,
    )

    modelo.vocabulario = modelo.count_vectorizer_bertopic.get_feature_names_out()

    rotulos_longos = modelo.bertopic.generate_topic_labels(
        nr_words=10, topic_prefix=False, word_length=8, separator=" - "
    )
    modelo.rotulos_longos = rotulos_longos
    modelo.topicos_info = modelo.bertopic.get_topic_info()

    if label_encoder_mapper is not None:
        modelo.rotulo_mapper = {
            topico: f"{topico} - {label_encoder_mapper[int(codigo)]}"
            for topico, codigo in zip(modelo.topicos_lista, modelo.topicos_y, strict=True)
            if codigo != -1 and topico != -1
        }


# Valor da variável de tópico em cada documento: a série de papel
# "tópico" extraída antes do filtro de partição, alinhada por posição com
# ``raw_df``, ou a coluna de ``metadados_df`` em projeto sem wizard.
def _rotulos_manuais_por_documento(modelo) -> np.ndarray:
    idx = modelo.iatexto.df_documentos["Índice"]
    topico_series = modelo.iatexto.topico_manual_series
    if topico_series is not None:
        return topico_series.iloc[idx].values
    return modelo.iatexto.metadados_df.iloc[idx][modelo.topicos_manuais].values


# Documentos sem categoria na variável de tópico: célula vazia (NaN, como
# o carregador lê a célula em branco e a star-variable ausente de um
# cabeçalho do IRaMuTeQ) ou texto só de espaços. "NA" escrito não entra:
# a Etapa 01 o lê literalmente, como categoria.
def _sem_categoria(valores) -> np.ndarray:
    serie = pd.Series(valores, dtype=object)
    vazios = serie.map(lambda v: isinstance(v, str) and not v.strip())
    return (serie.isna() | vazios).to_numpy(dtype=bool)


# Rótulos manuais como o BERTopic os recebe, e o mapa código → categoria
# (None quando a variável já é numérica e vale como número do tópico).
# Documento sem categoria vai para -1, os não classificados: antes o
# ``LabelEncoder`` fazia do NaN mais uma classe, e esses documentos
# formavam um tópico "nan" que entrava no χ², na AFC e nas redes.
def _codificar_rotulos_manuais(valores) -> tuple[Any, dict[int, Any] | None]:
    valores = np.asarray(valores)
    ausentes = _sem_categoria(valores)
    if pd.api.types.is_numeric_dtype(valores):
        return _rotulos_numericos(valores, ausentes), None
    codigos = np.full(len(valores), -1, dtype=int)
    if ausentes.all():
        return codigos, {}
    le = LabelEncoder()
    codigos[~ausentes] = le.fit_transform(valores[~ausentes])
    return codigos, dict(enumerate(le.classes_))


# Variável numérica: o próprio valor é o tópico, e o ausente vira -1. Com
# todos os presentes inteiros, sai em inteiros (o NaN tinha promovido a
# coluna a float).
def _rotulos_numericos(valores: np.ndarray, ausentes: np.ndarray) -> list:
    if not ausentes.any():
        return valores.tolist()
    preenchidos = np.where(ausentes, -1, valores)
    if np.all(np.mod(preenchidos, 1) == 0):
        preenchidos = preenchidos.astype(int)
    return preenchidos.tolist()


# Centroides V3 de todos os tópicos (a linha dos outliers na frente,
# quando houver, como o BERTopic ordena): a média simples dos documentos
# do tópico, centralizada pela média dos documentos retidos e em L2. Vale
# igual para HDBSCAN, CHD e supervisionado, e um documento realocado de
# outlier passa a contar no tópico que o recebeu (o
# ``weighted_cluster_centroid`` do HDBSCAN o deixava de fora, com
# probabilidade 0).
def att_bertopic_embeddings(modelo):
    topicos_lista = np.asarray(modelo.topicos_lista)
    if modelo.clusterizador:
        modelo.clusterizador.labels_ = topicos_lista
    documentos = modelo.vetores_originais("doc_vectors")
    if documentos is None:
        raise ValueError("Vetores originais dos documentos indisponíveis.")
    modelo.media_documentos = geometria.media(documentos)
    topicos = sorted(set(topicos_lista.tolist()))
    modelo.bertopic.topic_embeddings_ = geometria.centroides(
        documentos, topicos_lista, topicos, modelo.media_documentos
    )
