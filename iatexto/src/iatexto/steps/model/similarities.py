from __future__ import annotations
import numpy as np
from scipy.spatial.distance import squareform
from iatexto.steps.model.utils import geometria

# Substep 5d — Matrizes de similaridade (tópicos × tópicos, textos × tópicos,
# palavras × tópicos) na geometria V3 (``utils/geometria.py``).
#
# Todas são o cosseno no espaço original centralizado, de −1 a 1 (0 =
# neutro), contra os centroides de ``compute_centroides_topicos`` (step5c).
# ``distancias_topicos_x_topicos`` é a distância de cosseno 1 − cos, em
# forma condensada: o UPGMA do dendrograma e da fusão roda sobre ela, e
# desenho e fusão leem a mesma matriz.
#
# As matrizes que crescem com os dados (n_docs × K e V × K) ficam em
# float32: a precisão dupla seria falsa, os vetores do encoder já são
# float32, e em float64 a de documentos custava 36,7 MB num corpus de
# 44.962 documentos, residentes enquanto o projeto estiver aberto.


def compute_similaridades_topicos_x_topicos(modelo):
    similaridades = geometria.cosseno_entre(modelo.centroides_topicos)
    np.fill_diagonal(similaridades, 1)
    modelo.similaridades_topicos_x_topicos = similaridades
    modelo.distancias_topicos_x_topicos = squareform(
        geometria.distancia_de_cosseno(similaridades), checks=False
    )


def compute_similaridades_textos_x_topicos(modelo):
    modelo.similaridades_textos_x_topicos = geometria.cossenos(
        modelo.vetores_originais("doc_vectors"),
        modelo.media_documentos,
        modelo.centroides_topicos,
    )


# Termos centralizados pela média do vocabulário, não pela dos
# documentos: cada grupo pela própria média. As linhas
# seguem as de ``word_vectors`` (no Doc2Vec, o ``vocabulario_modelo``).
def compute_similaridades_palavras_x_topicos(modelo):
    palavras = modelo.vetores_originais("word_vectors")
    modelo.media_palavras = geometria.media(palavras)
    modelo.similaridades_palavras_x_topicos = geometria.cossenos(
        palavras, modelo.media_palavras, modelo.centroides_topicos
    )
