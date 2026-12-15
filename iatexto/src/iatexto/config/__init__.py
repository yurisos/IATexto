from __future__ import annotations
import json
from importlib.resources import files
from pydantic import Field
from iatexto.config.base import IATextoBaseModel
from iatexto.config.components.afc import AFCConfig
from iatexto.config.components.bow import CountVectorizerConfig, TfidfVectorizerConfig
from iatexto.config.components.clustering import HDBSCANConfig
from iatexto.config.components.embeddings import (
    Doc2VecConfig,
    NMFConfig,
    SentenceTransformerConfig,
    SVDConfig,
    UMAPConfig,
)
from iatexto.config.components.model import ModeloConfig
from iatexto.config.components.networks import (
    RedePalavrasCoocorrenciaConfig,
    RedePalavrasNpmiConfig,
    RedePalavrasSemanticaConfig,
    RedeTopicosConfig,
)
from iatexto.config.components.preprocess import PreprocessConfig
from iatexto.config.workflow import (
    LoadStageConfig,
    PreprocStageConfig,
    ResultsStageConfig,
    TopicsStageConfig,
)

# Configuração tipada para o IATexto.
#
# Cada grupo de kwargs é um modelo Pydantic separado,
# validado em construção e em atribuição de atributos.
#
# O :class:`IATextoConfig` de nível-topo tem um layout
# **eixo-por-workflow** (um campo por etapa do wizard), composto pelos
# stage configs declarados em :mod:`iatexto.config.workflow`. Cada um reúne
# as classes **por componente** (uma por biblioteca de terceiros envolvida
# pelo IATexto).
#
# Acesso por componente
# ---------------------
#
# Caminhos como ``cfg.umap.n_neighbors`` / ``cfg.svd.n_components`` /
# ``cfg.modelo.min_cluster_size`` funcionam através de aliases
# ``@property`` que delegam para os grupos de workflow.
#
# Superfície pública (``from iatexto.config import ...``):
#
# - ``IATextoConfig``                 — topo (eixo workflow)
# - Stage configs de workflow: ``PreprocStageConfig``,
#   ``TopicsStageConfig``, ``ResultsStageConfig``
# - Classes por componente (mantidas como primitivos subjacentes):
#   ``PreprocessConfig``, ``CountVectorizerConfig``,
#   ``TfidfVectorizerConfig``, ``Doc2VecConfig``, ``UMAPConfig``,
#   ``SVDConfig``, ``NMFConfig``, ``HDBSCANConfig``, ``ModeloConfig``,
#   ``AFCConfig``, ``RedeTopicosConfig``,
#   ``RedePalavras{Semantica,Coocorrencia,Npmi}Config``
# - ``CORES_CLASSES``                 — paleta de cores fixa usada nos plots


# Paleta hex usada para cores de classes em todo o HTML do relatório e
# plots. A ordem importa (clusters são color-mapped por índice) — não
# reembaralhar.
#
# FONTE ÚNICA: ``config/topic_palette.json``, lido também pelo frontend
# (``iatexto-frontend/src/orchestration/wizard_ui.jsx`` importa o mesmo
# arquivo, que o Vite inlina no build). Editar o JSON muda as duas
# pontas de uma vez — não duplicar a lista aqui.
#
# Resolvido via ``importlib.resources`` para funcionar de qualquer CWD e
# após ``pip install`` (mesmo padrão de ``steps/preprocess/utils/
# resources.py``).
CORES_CLASSES: list[str] = json.loads(
    (files("iatexto.config") / "topic_palette.json").read_text(encoding="utf-8")
)


# Container de configuração de nível topo — eixo workflow.
#
# Quatro campos de nível topo, cada um casando com uma etapa do
# wizard que introduz parâmetros configuráveis:
#
# - ``load``: escolha da coluna de corpus (``state.metadata`` do
#   wizard, via a variável marcada como tipo ``"texto"``).
# - ``preprocess``: processamento nível-token + BoW + TF-IDF
#   (``state.preproc`` do wizard).
# - ``topics``: backends de embedding + UMAP + HDBSCAN + knobs de
#   modelagem + redes de palavras (``state.topics`` do wizard).
# - ``results``: AFC + config de exibição da rede de tópicos
#   (``state.results`` do wizard; etapas read-only como ``unit``,
#   ``lexical``, ``refine`` não introduzem campos novos e portanto
#   não têm stage config).
#
# O acesso pelo eixo de componente funciona por aliases::
#
#     cfg = IATextoConfig()
#     cfg.umap.n_components = 30           # alias para cfg.topics.umap
#     cfg.preprocess.lowercase = True      # funciona porque
#                                          # PreprocStageConfig herda
#                                          # PreprocessConfig
#
# Os caminhos workflow são agora a superfície **primária**; a
# camada de mapping (``iatexto.api.mapping``) escreve neles
# diretamente, de forma que os eixos back↔front estão alinhados.
class IATextoConfig(IATextoBaseModel):
    # Campos do eixo workflow (primários).
    load: LoadStageConfig = Field(default_factory=LoadStageConfig)
    preprocess: PreprocStageConfig = Field(default_factory=PreprocStageConfig)
    topics: TopicsStageConfig = Field(default_factory=TopicsStageConfig)
    results: ResultsStageConfig = Field(default_factory=ResultsStageConfig)

    # ------------------------------------------------------------------ #
    # Aliases do eixo de componente                                      #
    # ------------------------------------------------------------------ #
    # Cada propriedade retorna O MESMO objeto guardado no grupo workflow,
    # de modo que mutações por qualquer caminho são visíveis pelo outro.
    #
    # O alias ``preprocess`` é o caso fácil: ele aponta para
    # si mesmo (``PreprocStageConfig`` É-UM ``PreprocessConfig`` via
    # herança, então ``cfg.preprocess.lowercase`` funciona sem uma
    # propriedade extra). As 13 abaixo cobrem as outras classes por
    # componente.

    # Alias → ``cfg.preprocess.count_vectorizer``.
    @property
    def count_vectorizer(self) -> CountVectorizerConfig:
        return self.preprocess.count_vectorizer

    # Alias → ``cfg.preprocess.tfidf_vectorizer``.
    @property
    def tfidf_vectorizer(self) -> TfidfVectorizerConfig:
        return self.preprocess.tfidf_vectorizer

    # Alias → ``cfg.topics.doc2vec``.
    @property
    def doc2vec(self) -> Doc2VecConfig:
        return self.topics.doc2vec

    # Alias → ``cfg.topics.umap``.
    @property
    def umap(self) -> UMAPConfig:
        return self.topics.umap

    # Alias → ``cfg.topics.svd``.
    @property
    def svd(self) -> SVDConfig:
        return self.topics.svd

    # Alias → ``cfg.topics.nmf``.
    @property
    def nmf(self) -> NMFConfig:
        return self.topics.nmf

    # Alias → ``cfg.topics.hdbscan``.
    @property
    def hdbscan(self) -> HDBSCANConfig:
        return self.topics.hdbscan

    # Alias → ``cfg.topics.modelo``.
    @property
    def modelo(self) -> ModeloConfig:
        return self.topics.modelo

    # Alias → ``cfg.results.afc``.
    @property
    def afc(self) -> AFCConfig:
        return self.results.afc

    # Alias → ``cfg.results.rede_topicos``.
    @property
    def rede_topicos(self) -> RedeTopicosConfig:
        return self.results.rede_topicos

    # Alias → ``cfg.topics.rede_palavras_semantica``.
    @property
    def rede_palavras_semantica(self) -> RedePalavrasSemanticaConfig:
        return self.topics.rede_palavras_semantica

    # Alias → ``cfg.topics.rede_palavras_coocorrencia``.
    @property
    def rede_palavras_coocorrencia(self) -> RedePalavrasCoocorrenciaConfig:
        return self.topics.rede_palavras_coocorrencia

    # Alias → ``cfg.topics.rede_palavras_npmi``.
    @property
    def rede_palavras_npmi(self) -> RedePalavrasNpmiConfig:
        return self.topics.rede_palavras_npmi


__all__ = [
    "CORES_CLASSES",
    "AFCConfig",
    "CountVectorizerConfig",
    "Doc2VecConfig",
    "HDBSCANConfig",
    "IATextoBaseModel",
    "IATextoConfig",
    "LoadStageConfig",
    "ModeloConfig",
    "NMFConfig",
    "PreprocStageConfig",
    "PreprocessConfig",
    "RedePalavrasCoocorrenciaConfig",
    "RedePalavrasNpmiConfig",
    "RedePalavrasSemanticaConfig",
    "RedeTopicosConfig",
    "ResultsStageConfig",
    "SVDConfig",
    "SentenceTransformerConfig",
    "TfidfVectorizerConfig",
    "TopicsStageConfig",
    "UMAPConfig",
]
