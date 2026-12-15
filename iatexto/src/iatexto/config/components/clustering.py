from __future__ import annotations
from pydantic import Field
from iatexto.config.base import IATextoBaseModel

# Configuração do HDBSCAN (clusterer do topic model).


# Encaminhado para ``hdbscan.HDBSCAN``.
#
# Alguns desses (``min_cluster_size``, ``min_samples``,
# ``cluster_selection_method``, ``leaf_size``, ``allow_single_cluster``)
# também são sobrescritos em runtime a partir de ``ModeloConfig`` para
# que os callers só precisem pensar em uma única superfície de
# configuração — ver ``ModelagemTopicos.__init__``.
#
# A árvore geradora mínima é exata (``approx_min_span_tree=False``): na
# aproximada, ``leaf_size`` mudava a partição (ARI entre 0,35 e 0,41 contra a
# exata em corpus de 75 mil documentos). Na exata, toda árvore sai com o
# mesmo peso total, e ``leaf_size`` só decide o desempate entre arestas de
# mesmo peso (~12% delas empatam, por construção da distância de
# alcançabilidade mútua). O efeito medido em 20 mil documentos foi nulo
# entre 5, 15 e 40 e de até 0,4% dos documentos com 100 e 700 tópicos.
# Também pesa no tempo: em 75 mil documentos e 20 dimensões, 48 s com 5
# contra 14 s com 15. O wizard o expõe; o default é 15.
class HDBSCANConfig(IATextoBaseModel):
    min_cluster_size: int = Field(
        default=15, ge=3, description="Minimum size for a cluster to survive."
    )
    min_samples: int = Field(
        default=3, ge=2, le=100, description="Sample threshold for a point to be considered core."
    )
    metric: str = Field(
        default="euclidean", description="Distance metric over the (UMAP-reduced) embeddings."
    )
    prediction_data: bool = Field(
        default=False, description="Store data needed by ``approximate_predict``."
    )
    cluster_selection_method: str = Field(
        default="eom",
        description="Cluster extraction method: ``'eom'`` (excess of mass) or ``'leaf'``.",
    )
    leaf_size: int = Field(default=15, ge=1, le=100)
    cluster_selection_epsilon: float = Field(default=0.0, ge=0.0)
    allow_single_cluster: bool = Field(default=False)
    gen_min_span_tree: bool = Field(default=False)
    approx_min_span_tree: bool = Field(default=False)
    algorithm: str = Field(default="best")
    core_dist_n_jobs: int = Field(default=-1, ge=-1)
