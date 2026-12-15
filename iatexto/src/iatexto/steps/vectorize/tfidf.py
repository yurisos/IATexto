from __future__ import annotations
from dataclasses import dataclass
from typing import Any
import numpy as np
from sklearn.feature_extraction.text import TfidfTransformer
from iatexto._logging import get_logger

# Substep 3c — Transformação TF-IDF sobre count_vectors.
#
# Aplica sklearn.TfidfTransformer e calcula a média de TF-IDF por
# token. Tem auto-cura: se as configs causarem divisão por zero (token
# que aparece em literalmente todo segmento com smooth_idf=False),
# reexecuta com smooth_idf=True e atualiza o dict de kwargs.


log = get_logger(__name__)


@dataclass
class TfidfResult:
    tfidf_vectorizer: TfidfTransformer
    tfidf_vectors: Any  # scipy.sparse.csr_matrix
    tfidf_medio_tokens: Any  # matrix
    kwargs_used: dict  # snapshot do dict efetivamente usado (pode ter
    # smooth_idf=True forçado pelo auto-cura)


def compute_tfidf(count_vectors, kwargs_tfidf_vectorizer: dict) -> TfidfResult:
    kwargs = kwargs_tfidf_vectorizer
    tfidf_vectorizer = TfidfTransformer(**kwargs)
    try:
        tfidf_vectors = tfidf_vectorizer.fit_transform(count_vectors)
    except (ValueError, ZeroDivisionError) as exc:
        # Caminho auto-curativo: corpus degenerado em que algum token
        # aparece em cada segmento pode levar o IDF a zero. Reexecuta
        # com smooth_idf=True em vez de levantar.
        log.warning(
            "TF-IDF transform failed (%s); retrying with smooth_idf=True.",
            exc,
        )
        kwargs["smooth_idf"] = True
        tfidf_vectorizer = TfidfTransformer(**kwargs)
        tfidf_vectors = tfidf_vectorizer.fit_transform(count_vectors)

    tfidf_medio_tokens = np.mean(tfidf_vectors, axis=0)
    return TfidfResult(
        tfidf_vectorizer=tfidf_vectorizer,
        tfidf_vectors=tfidf_vectors,
        tfidf_medio_tokens=tfidf_medio_tokens,
        kwargs_used=kwargs,
    )
