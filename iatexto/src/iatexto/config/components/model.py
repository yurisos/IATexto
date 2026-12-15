from __future__ import annotations
from typing import Any, Literal
from pydantic import Field
from iatexto.config.base import IATextoBaseModel

# Configuração de topic modelling (consumida por ``ModelagemTopicos``).


# Knobs de alto nível para ``ModelagemTopicos``.
#
# Alguns parâmetros do HDBSCAN são expostos aqui diretamente
# (``min_cluster_size``, ``min_samples``, ``cluster_selection_method``,
# ``leaf_size``) e propagam para ``HDBSCANConfig`` em runtime para que
# os usuários vejam apenas um knob por conceito. Ver
# ``ModelagemTopicos.__init__`` para a lógica de propagação.
class ModeloConfig(IATextoBaseModel):
    # Proxies do HDBSCAN (espelham os mesmos campos em HDBSCANConfig).
    min_cluster_size: int = Field(default=15, ge=3)
    min_samples: int = Field(default=3, ge=2, le=100)
    cluster_selection_method: str = Field(default="eom")
    leaf_size: int = Field(default=15, ge=1, le=100)

    # Representação de tópicos.
    top_n_words: int = Field(default=10, ge=1, description="Words per topic in the report.")
    max_palavras_chi2: int = Field(
        default=100, ge=1, description="Cap on the χ² vocabulary of each topic."
    )

    # Rotulagem manual opcional.
    topicos_manuais: list[Any] | str | None = Field(
        default=None,
        description=(
            "If set to a metadata column name, that column drives topic assignment "
            "(supervised mode). If set to a list of labels, the labels are used directly. "
            "``None`` means HDBSCAN clustering."
        ),
    )

    # Método de agrupamento: ``hdbscan`` sobre os vetores reduzidos, ``chd``
    # (Reinert, sobre a matriz binária da Etapa 03) ou ``supervisionado``
    # (variável de tópico, via ``topicos_manuais``).
    metodo_agrupamento: Literal["hdbscan", "chd", "supervisionado"] = "hdbscan"
    # CHD: nº de classes terminais da primeira etapa (partições + 1), tamanho mínimo
    # de classe (0 = automático, N / nº de classes) e critério da próxima
    # divisão (``tamanho`` = IRaMuTeQ 0.8a7; ``heterogeneidade`` = Ratinaud,
    # 2018).
    chd_n_classes: int = Field(default=10, ge=2, le=100)
    chd_mincl: int = Field(default=0, ge=0)
    chd_criterio: Literal["tamanho", "heterogeneidade"] = "tamanho"

    # Chaves liga/desliga.
    # Vocabulário de onde saem os rótulos automáticos: ``ntfidf``,
    # ``nsimi`` ou ``chi2``. Não muda nenhuma lista.
    fonte_rotulos: Literal["ntfidf", "nsimi", "chi2"] = "ntfidf"
    # Multiplica o N-TF-IDF pelo IDF entre tópicos (ponderação pela
    # raridade entre os vocabulários dos tópicos). Não afeta N-Simi, χ² nem
    # C-TF-IDF.
    ponderar_idf: int = Field(default=0, ge=0, le=1)
