from __future__ import annotations
from typing import Any

# Substep 3b — One-hot encoding sobre count_vectors.
#
# Binariza count_vectors: 1 onde o token aparece num segmento, 0 caso
# contrário. Usado downstream para a estatística de contingência (em
# quantos segmentos cada token aparece) e para embeddings LSA_BIN.


def compute_ohe(count_vectors) -> Any:
    return (count_vectors != 0).astype(int)
