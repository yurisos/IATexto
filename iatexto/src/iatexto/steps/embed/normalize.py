from __future__ import annotations
from typing import Any
import numpy as np
from sklearn.preprocessing import normalize

# Substep 4b — Normalização L2 dos vetores de documento e de termo.
#
# Cada linha vira um vetor unitário, de modo que o produto interno entre
# duas linhas é o cosseno. É a base da geometria semântica da Etapa 06
# (``steps/model/utils/geometria.py``): o cosseno no espaço
# original centralizado parte destes vetores. A L2 é fixa.
#
# O ``normalize`` é o do sklearn: o UMAP que
# vem depois é sensível a diferenças de arredondamento, e trocar a conta
# mudaria a partição de projetos já calculados. Linha nula continua nula;
# float32 continua float32 (promover dobraria a memória dos vetores).


# Normaliza cada linha de uma matriz densa pela norma L2.
def normalizar_l2(vetores: Any) -> np.ndarray:
    return normalize(np.asarray(vetores), norm="l2", axis=1)


# Normaliza documentos e termos, cada linha pela própria norma L2.
def normalize_doc_and_word_vectors(doc_vectors: Any, word_vectors: Any) -> tuple[Any, Any]:
    return normalizar_l2(doc_vectors), normalizar_l2(word_vectors)
