from __future__ import annotations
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

# Grupos de configuração no eixo de workflow.
#
# As classes por componente espelham as bibliotecas: uma classe Pydantic por biblioteca de
# terceiros envolvida pelo codebase (``CountVectorizerConfig`` espelha
# o ``CountVectorizer`` do sklearn, ``UMAPConfig`` espelha ``umap.UMAP``,
# ``HDBSCANConfig`` espelha ``hdbscan.HDBSCAN``, ...). O wizard do
# frontend, por outro lado, organiza o estado em torno do fluxo de
# pesquisa do usuário (``state.preproc``, ``state.topics``,
# ``state.results``).
#
# Esse módulo faz a ponte compondo as classes por componente em
# **stage configs** por etapa do workflow:
#
# - :class:`LoadStageConfig`     ↔ ``state.metadata`` do wizard
# - :class:`PreprocStageConfig`  ↔ ``state.preproc`` do wizard
# - :class:`TopicsStageConfig`   ↔ ``state.topics`` do wizard
# - :class:`ResultsStageConfig`  ↔ ``state.results`` do wizard
#
# As etapas puramente de exibição do wizard (``unit``, ``lexical``,
# ``refine``) não têm stage config no backend porque não introduzem
# parâmetros novos — flags de segmentação vivem em
# ``PreprocStageConfig`` (herdadas de ``PreprocessConfig``); as outras
# são read-only no backend (lexical lê output do vectorize; refine
# dispara operações one-shot no modelo; results apenas visualiza).


#
# Acesso por componente
# ---------------------
#
# Caminhos como ``cfg.umap`` / ``cfg.svd`` / ``cfg.modelo`` funcionam via
# aliases ``@property`` em :class:`~iatexto.config.IATextoConfig`. Os
# grupos de workflow são o caminho de acesso **primário**.


# --------------------------------------------------------------------- #
# Etapa de carregamento do wizard                                       #
# --------------------------------------------------------------------- #


# Grupo de workflow para a Etapa 01 do wizard.
#
# Quais colunas da planilha carregam o corpus. Vêm das variáveis marcadas
# com o tipo ``"texto"`` em ``state.metadata.variables``. ``coluna_texto``
# é a primeira delas, e ``None`` (o default) deixa a detecção automática de
# ``normalize`` decidir. ``colunas_texto`` lista todas: com duas ou
# mais, cada célula vira um texto (empilhamento).
class LoadStageConfig(IATextoBaseModel):
    coluna_texto: str | None = Field(
        default=None,
        description="Coluna da planilha a usar como corpus; None = detecção automática.",
    )
    colunas_texto: list[str] = Field(
        default_factory=list,
        description="Todas as colunas de texto marcadas; com 2 ou mais, os textos são empilhados.",
    )
    codigos_excluidos: list[str] = Field(
        default_factory=list,
        description="Códigos -* do IRaMuTeQ cujos blocos não viram texto.",
    )
    nome_sem_codigo: str | None = Field(
        default=None,
        description="Nome da fonte dos blocos sem -*; None usa o padrão.",
    )


# --------------------------------------------------------------------- #
# Etapa preproc do wizard                                               #
# --------------------------------------------------------------------- #


# Grupo de workflow para a etapa preproc do wizard.
#
# Herda todo campo de :class:`PreprocessConfig` (knobs de nível
# token e de segmentação), para que ``cfg.preprocess.lowercase`` funcione.
# Por cima disso, essa classe compõe os subconfigs de
# BoW + TF-IDF que a mesma etapa do wizard toca.
#
# O bloco "Configurações avançadas" → "TF-IDF" do wizard escreve
# em ``count_vectorizer`` / ``tfidf_vectorizer`` aqui; o corpo
# principal escreve nos campos token herdados. Um único container
# Pydantic, um único caminho de mapeamento.
class PreprocStageConfig(PreprocessConfig):
    count_vectorizer: CountVectorizerConfig = Field(
        default_factory=CountVectorizerConfig,
        description="Configurações do vetorizador BoW (sklearn CountVectorizer).",
    )
    tfidf_vectorizer: TfidfVectorizerConfig = Field(
        default_factory=TfidfVectorizerConfig,
        description="Configurações do transformador TF-IDF (sklearn TfidfTransformer).",
    )
    # Retenção do vectorize (count): segmento sem termo do
    # vocabulário da análise sai. ``False`` só é aceito na abordagem
    # SBERT (ver ``mapping.filtro_de_vocabulario_ativo``).
    apenas_documentos_com_vocabulario: bool = Field(
        default=True,
        description="Exclui da análise os segmentos sem termo do vocabulário da análise.",
    )

    # Dump apenas dos campos herdados de :class:`PreprocessConfig`.
    #
    # Usado pelo ``_EngineAdapter`` para construir o dict
    # ``kwargs_processar_texto``, que é ``**spread`` como kwargs para
    # ``PreProcessadorTexto.__init__``. Ele não aceita os subconfigs de BoW
    # (nem a retenção, que é do vectorize): excluí-los no boundary do dump
    # evita um ``TypeError: unexpected keyword argument``.
    def model_dump_preprocess_only(self) -> dict:
        return self.model_dump(
            exclude={"count_vectorizer", "tfidf_vectorizer", "apenas_documentos_com_vocabulario"}
        )


# --------------------------------------------------------------------- #
# Etapa topics do wizard                                                #
# --------------------------------------------------------------------- #


# Grupo de workflow para a etapa topics do wizard.
#
# Compõe todo subconfig que a etapa de modelagem toca: os três
# backends de embedding (Doc2Vec / SVD / NMF — a seleção de
# sentence-transformer acontece via
# ``state.topics.embeddingModel``, que pousa em ``nome_modelo`` no
# orquestrador em vez de aqui), UMAP, HDBSCAN, e os knobs de
# tempo-de-modelagem / tempo-de-rede.
#
# Os três subconfigs ``rede_palavras_*`` compartilham os campos e os
# padrões; só o tipo muda. A Etapa 08 manda os valores por rota.
class TopicsStageConfig(IATextoBaseModel):
    sbert: SentenceTransformerConfig = Field(default_factory=SentenceTransformerConfig)
    doc2vec: Doc2VecConfig = Field(default_factory=Doc2VecConfig)
    umap: UMAPConfig = Field(default_factory=UMAPConfig)
    svd: SVDConfig = Field(default_factory=SVDConfig)
    nmf: NMFConfig = Field(default_factory=NMFConfig)
    hdbscan: HDBSCANConfig = Field(default_factory=HDBSCANConfig)
    modelo: ModeloConfig = Field(default_factory=ModeloConfig)
    rede_palavras_semantica: RedePalavrasSemanticaConfig = Field(
        default_factory=RedePalavrasSemanticaConfig
    )
    rede_palavras_coocorrencia: RedePalavrasCoocorrenciaConfig = Field(
        default_factory=RedePalavrasCoocorrenciaConfig
    )
    rede_palavras_npmi: RedePalavrasNpmiConfig = Field(default_factory=RedePalavrasNpmiConfig)


# --------------------------------------------------------------------- #
# Etapa results do wizard                                               #
# --------------------------------------------------------------------- #


# Grupo de workflow para a etapa results do wizard.
#
# Compõe a config do plot AFC e a config de exibição da rede de
# tópicos, ambas usadas como defaults para os endpoints JSON
# correspondentes (overridáveis por query param em cada chamada).
class ResultsStageConfig(IATextoBaseModel):
    afc: AFCConfig = Field(default_factory=AFCConfig)
    rede_topicos: RedeTopicosConfig = Field(default_factory=RedeTopicosConfig)


__all__ = [
    "LoadStageConfig",
    "PreprocStageConfig",
    "ResultsStageConfig",
    "TopicsStageConfig",
]
