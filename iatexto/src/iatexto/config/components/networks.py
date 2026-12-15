from __future__ import annotations
from typing import Literal
from pydantic import Field
from iatexto.config.base import IATextoBaseModel

# Configurações de builder de rede (redes de tópicos e redes de palavras).
#
# As três variantes de rede de palavras (``semantica``, ``coocorrencia``
# e ``npmi``) compartilham a maioria dos
# campos; fatoramos em uma base comum e deixamos cada subclasse
# sobrescrever os defaults que importam para aquele sabor.
# ``RedeTopicosConfig`` é estruturalmente similar mas pega um conjunto
# diferente de campos, então fica isolado.


# A árvore máxima é sempre a do Kruskal, e os métodos de comunidade vivem
# em ``networks/comunidades.py`` (todos com pesos, semente 42 e resolução).
#
# Padrões iguais em todas as redes: corte de base no p0 dos pares com peso
# positivo (com a árvore máxima ligada, o p50 desconectava a rede de
# tópicos na geometria V3) e complementares no p80.
LayoutName = Literal["force_atlas_2based", "barnes_hut", "repulsion"]
CommunityMethod = Literal["louvain", "greedy_modularity", "leiden"]
NodeShape = Literal["ellipse", "box", "circle", "text"]


# Knobs para a rede tópico-vs-palavras/metadados (``RedeTopicos``).
class RedeTopicosConfig(IATextoBaseModel):
    arvore_maxima: int = Field(default=0, ge=0, le=1)
    ligacoes_complementares: int = Field(default=0, ge=0, le=1)
    identificar_comunidades: int = Field(default=1, ge=0, le=1)
    eliminar_palavras_repetidas: int = Field(default=0, ge=0, le=1)
    min_count_topicos: int = Field(default=3, ge=1)
    min_count_palavras: int = Field(default=3, ge=1)
    min_count_metadados: int = Field(default=3, ge=1)
    max_palavras_por_topico: int = Field(default=0, ge=0, le=50)
    max_metadados_por_topico: int = Field(default=5, ge=0, le=50)
    percentil_min_ligacoes: int = Field(default=0, ge=0, le=100)
    percentil_min_complementares: int = Field(default=80, ge=0, le=100)
    rotulo_do_topico: int = Field(default=0, ge=0, le=1)
    metodo_comunidades: CommunityMethod = Field(default="louvain")
    resolucao: float = Field(default=1.0, ge=0.1, le=5.0)
    min_scale: int = Field(default=10, ge=1)
    max_scale: int = Field(default=20, ge=1)
    layout: LayoutName = Field(default="force_atlas_2based")


# Campos compartilhados para cada sabor de rede de palavras.
class _RedePalavrasBase(IATextoBaseModel):
    arvore_maxima: int = Field(default=1, ge=0, le=1)
    ligacoes_complementares: int = Field(default=0, ge=0, le=1)
    identificar_comunidades: int = Field(default=1, ge=0, le=1)
    min_count: int = Field(default=3, ge=1)
    max_count: int = Field(default=0, ge=0)
    percentil_min_ligacoes: int = Field(default=0, ge=0, le=100)
    percentil_min_complementares: int = Field(default=80, ge=0, le=100)
    indices_ligacoes: int = Field(default=0, ge=0, le=1)
    metodo_comunidades: CommunityMethod = Field(default="louvain")
    resolucao: float = Field(default=1.0, ge=0.1, le=5.0)
    min_scale: int = Field(default=10, ge=1)
    max_scale: int = Field(default=20, ge=1)
    layout: LayoutName = Field(default="force_atlas_2based")
    formato_nodes: NodeShape = Field(default="text")
    # Janela de contexto (em tokens) usada por
    # ``carregar_rede_palavras`` para construir as matrizes
    # subjacentes de coocorrência / NPMI para ESTE tipo de rede.
    # ``0`` significa "usa documento inteiro".
    janela_contexto: int = Field(default=5, ge=0, le=20)
    tipo_rede: Literal["semantica", "coocorrencia", "npmi"]


# Rede de palavras derivada de similaridades semânticas (baseadas em embeddings).
class RedePalavrasSemanticaConfig(_RedePalavrasBase):
    tipo_rede: Literal["semantica"] = "semantica"


# Rede de palavras derivada de contagens crus de coocorrência.
class RedePalavrasCoocorrenciaConfig(_RedePalavrasBase):
    tipo_rede: Literal["coocorrencia"] = "coocorrencia"


# Rede de palavras derivada de Normalized Pointwise Mutual Information.
class RedePalavrasNpmiConfig(_RedePalavrasBase):
    tipo_rede: Literal["npmi"] = "npmi"
