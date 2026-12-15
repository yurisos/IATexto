from __future__ import annotations
from typing import Literal
from pydantic import Field
from iatexto.config.base import IATextoBaseModel

# Configurações de backend de embedding e redução de dimensionalidade.
#
# Cobre SentenceTransformer, Doc2Vec, UMAP, TruncatedSVD (LSA) e NMF.


# Opções do backend SentenceTransformer (SBERT e família Qwen3-Embedding).
#
# O modelo em si vem de ``nome_modelo``; aqui ficam só os ajustes. A
# instrução e a dimensão só têm efeito nos modelos Qwen3-Embedding (ver
# ``perfil_do_modelo`` em step4a); o SBERT clássico as ignora.
class SentenceTransformerConfig(IATextoBaseModel):
    instrucao: str = Field(
        default="",
        description=(
            "Tarefa do prefixo ``Instruct: <tarefa>`` aplicado aos documentos. "
            "Vazio = nenhum prefixo."
        ),
    )
    truncate_dim: int | None = Field(
        default=None,
        ge=32,
        description="Dimensão Matryoshka dos vetores. ``None`` = dimensão completa do modelo.",
    )
    vetores_palavra: Literal["isolados", "contextuais"] = Field(
        default="contextuais",
        description=(
            "``isolados`` codifica cada termo do vocabulário sozinho; ``contextuais`` faz a "
            "média dos vetores de documento ponderada pelo TF-IDF do termo."
        ),
    )


# Encaminhado para ``gensim.models.Doc2Vec``.
#
# Usado apenas quando ``IATexto.nome_modelo == 'Doc2Vec'``. Ver a
# doc do gensim para a semântica completa; os defaults abaixo
# favorecem corpora pequenos (a carga de trabalho típica de
# pesquisa do IATexto).
class Doc2VecConfig(IATextoBaseModel):
    vector_size: int = Field(
        default=100, ge=1, description="Dimensionalidade dos doc e word vectors resultantes."
    )
    window: int = Field(
        default=3, ge=1, description="Tamanho da janela de contexto durante o treino."
    )
    min_count: int = Field(
        default=5,
        ge=1,
        description="Descarta palavras que aparecem menos vezes que isto no corpus.",
    )
    # 1 = treino idêntico entre execuções (medido no gensim 4.4, mesmo com
    # hash de strings diferente). Mais threads aceleram, mas mudam os vetores.
    workers: int = Field(default=1, ge=1, description="Número de threads de treino.")
    epochs: int = Field(default=40, ge=1, description="Épocas de treino.")
    dm: int = Field(
        default=0, ge=0, le=1, description="``1`` seleciona PV-DM, ``0`` seleciona PV-DBOW."
    )
    seed: int = Field(default=42, description="Seed aleatório para reprodutibilidade.")
    hs: int = Field(
        default=0,
        ge=0,
        le=1,
        description=(
            "``1`` ativa softmax hierárquico (``negative=0``); ``0`` usa amostragem "
            "negativa com ``negative=5`` (ver ``kwargs_doc2vec_efetivos``)."
        ),
    )
    max_vocab_size: int | None = Field(
        default=None,
        ge=1,
        description=(
            "Cap de vocabulário durante o treino. ``None`` = sem teto: toda palavra "
            "do vocabulário da análise que passa do ``min_count`` ganha vetor."
        ),
    )
    dbow_words: int = Field(
        default=1, ge=0, le=1, description="Se 1, treina word vectors junto com doc vectors DBOW."
    )
    shrink_windows: int = Field(
        default=0, ge=0, le=1, description="Se 1, janelas de contexto assimétricas (one-sided)."
    )


# Encaminhado para ``umap.UMAP``. Usado tanto para a redução
# principal quanto para projeções de plot 2D/3D.
class UMAPConfig(IATextoBaseModel):
    n_neighbors: int = Field(
        default=15,
        ge=2,
        description="Tamanho da vizinhança local para a aproximação do manifold.",
    )
    n_components: int = Field(default=20, ge=2, description="Dimensionalidade alvo.")
    metric: str = Field(
        default="cosine", description="Métrica de distância: ``'cosine'``, ``'euclidean'``, ..."
    )
    random_state: int = Field(default=42, description="Seed aleatório para reprodutibilidade.")
    min_dist: float = Field(
        default=0.0, ge=0.0, le=1.0, description="Distância mínima mantida entre pontos low-dim."
    )
    n_jobs: int = Field(
        default=1, description="Paralelismo; rebaixado aos núcleos da máquina na execução."
    )


# Encaminhado para ``sklearn.decomposition.TruncatedSVD`` para os backends LSA,
# exceto ``peso_valores_singulares``, que o backend retira antes e aplica
# sobre a saída (ver ``_carregar_lsa`` em step4a).
class SVDConfig(IATextoBaseModel):
    n_components: int = Field(
        default=100, ge=1, description="Número de dimensões latentes."
    )
    random_state: int = Field(default=42, description="Seed aleatório para reprodutibilidade.")
    n_iter: int = Field(default=20, ge=1, description="Iterações para o solver randomized.")
    algorithm: str = Field(
        default="randomized",
        description="``'randomized'`` (rápido) ou ``'arpack'`` (mais acurado).",
    )
    peso_valores_singulares: float = Field(
        default=1.0,
        ge=0.0,
        le=1.0,
        description=(
            "Expoente p dos valores singulares nos vetores de documento (U·Σ^p). "
            "``1`` = ponderação integral (LSA clássico), ``0.5`` = atenuada, "
            "``0`` = nenhuma (Caron, 2001; Levy, Goldberg e Dagan, 2015)."
        ),
    )


# Encaminhado para ``sklearn.decomposition.NMF``.
#
# Não é usado em runtime: nenhuma representação oferecida recorre à NMF.
class NMFConfig(IATextoBaseModel):
    n_components: int = Field(default=10, ge=1)
    init: str = Field(default="nndsvd")
    solver: str = Field(default="cd")
    beta_loss: str = Field(default="frobenius")
    tol: float = Field(default=1e-4, gt=0.0)
    max_iter: int = Field(default=200, ge=1)
    alpha: float = Field(default=0.0, ge=0.0)
    l1_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    random_state: int = Field(default=42)
