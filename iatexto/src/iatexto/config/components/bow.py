from __future__ import annotations
from pydantic import Field
from iatexto.config.base import IATextoBaseModel

# Configuração de Bag-of-Words e TF-IDF.
#
# A semântica dos campos espelha o
# ``CountVectorizer`` / ``TfidfTransformer`` do scikit-learn porque é
# isso que os consome downstream — ver a classe BoW para a chamada real.


# Encaminhado direto para ``sklearn.feature_extraction.text.CountVectorizer``.
class CountVectorizerConfig(IATextoBaseModel):
    lowercase: bool = Field(default=True, description="Lowercase tokens during vectorization.")
    ngram_range: tuple[int, int] = Field(
        default=(1, 1),
        description="(min_n, max_n) bounds for n-gram extraction. ``(1, 1)`` keeps only unigrams.",
    )
    max_df: int | float = Field(
        default=1.0,
        description=(
            "Document frequency upper bound. Float in (0, 1] is a fraction of documents; "
            "int is an absolute count. ``1.0`` keeps everything."
        ),
    )
    min_df: int | float = Field(
        default=3,
        description=(
            "Document frequency lower bound. Float is a fraction; int is an absolute count. "
            "Default ``3`` filters out rare terms that hurt LSA stability."
        ),
    )
    max_features: int | None = Field(
        default=10000,
        description="Cap on vocabulary size. Top-N most frequent terms survive. ``None`` for no cap.",
    )
    binary: bool = Field(
        default=False, description="If True, produces one-hot vectors instead of counts."
    )
    # O vetorizador lê o texto JÁ processado, em que os termos vêm separados
    # por espaço: cada trecho sem espaço é um termo, qualquer que seja a regra
    # de termo da execução (``iatexto.termos``).
    token_pattern: str = Field(
        default=r"\S+",
        description="Regex used to extract tokens from the processed text (terms separated by spaces).",
    )
    encoding: str = Field(
        default="utf-8", description="Source encoding hint passed to scikit-learn."
    )


# Encaminhado para ``sklearn.feature_extraction.text.TfidfTransformer``.
class TfidfVectorizerConfig(IATextoBaseModel):
    norm: str | None = Field(
        default="l2", description="Per-document vector norm: ``'l1'``, ``'l2'`` or ``None``."
    )
    use_idf: bool = Field(default=True, description="Apply inverse document frequency weighting.")
    smooth_idf: bool = Field(
        default=True,
        description=(
            "Smooth the IDF formula by adding 1 to df (avoids division by zero). "
            "BoW.vetorizar_tfidf flips this to True at runtime if it gets a divide-by-zero."
        ),
    )
    sublinear_tf: bool = Field(
        default=False,
        description="Replace TF with ``1 + log(TF)``; useful when a few terms dominate the document.",
    )
