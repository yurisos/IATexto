from __future__ import annotations
import random
import igraph as ig
import networkx as nx
from networkx.algorithms.community import greedy_modularity_communities

# Comunidades das três redes (tópicos, palavras do tópico, palavras do
# corpus), num ponto só. Os três métodos otimizam a modularidade com os
# pesos das ligações, a mesma semente e a resolução (gama): acima de 1 favorece
# mais comunidades, menores; abaixo, menos e maiores.
#
# - ``louvain`` (padrão): igraph (``community_multilevel``), semente 42.
#   Com 300 termos, 0,02 s contra 0,13 s do networkx; a partição muda
#   (outro gerador aleatório), com a mesma modularidade.
# - ``greedy_modularity``: networkx, determinístico. Fica no networkx
#   porque o ``community_fastgreedy`` do igraph não aceita resolução.
# - ``leiden``: igraph. Garante comunidades conexas, o que o Louvain não.
#
# Louvain e Leiden convertem o grafo para o igraph só nesta chamada; o
# resto da rede segue em networkx.
#
# O Label Propagation saiu: ignora os pesos e, em grafo denso, tende a uma
# comunidade só.

METODOS_COMUNIDADES = ("louvain", "greedy_modularity", "leiden")
METODO_COMUNIDADES_PADRAO = "louvain"
RESOLUCAO_PADRAO = 1.0
SEMENTE_COMUNIDADES = 42


# Partição de ``grafo`` em comunidades (lista de conjuntos de nós). Método
# desconhecido (projeto salvo com o Label Propagation) cai no padrão. Grafo
# sem ligações devolve um nó por comunidade.
def detectar_comunidades(
    grafo: nx.Graph, metodo: str | None = None, resolucao: float | None = None
) -> list[set]:
    gama = float(resolucao) if resolucao else RESOLUCAO_PADRAO
    if grafo.number_of_edges() == 0:
        return [{no} for no in grafo.nodes]
    if metodo == "greedy_modularity":
        return [
            set(c) for c in greedy_modularity_communities(grafo, weight="weight", resolution=gama)
        ]
    return _no_igraph(grafo, metodo, gama)


# Modularidade Q da partição (Newman e Girvan, 2004; Newman, 2006): fração
# do peso das ligações dentro das comunidades menos a esperada num grafo
# aleatório com a mesma força em cada nó. Medida sempre com gama = 1, a
# definição de Newman, para o valor ser comparável entre redes mesmo
# quando a partição foi buscada com outra resolução. ``None`` sem ligação
# (Q não é definida) ou sem partição.
def modularidade(grafo: nx.Graph, comunidades: list[set]) -> float | None:
    if not comunidades or grafo.number_of_edges() == 0:
        return None
    return float(nx.community.modularity(grafo, comunidades, weight="weight", resolution=1.0))


# Louvain ou Leiden do igraph sobre uma cópia do grafo, com o gerador de
# números aleatórios do igraph semeado só durante a chamada.
def _no_igraph(grafo: nx.Graph, metodo: str | None, gama: float) -> list[set]:
    nos = list(grafo.nodes)
    indice = {no: i for i, no in enumerate(nos)}
    arestas = list(grafo.edges(data="weight", default=1.0))
    g = ig.Graph(n=len(nos), edges=[(indice[a], indice[b]) for a, b, _ in arestas])
    pesos = [float(p) for _, _, p in arestas]
    ig.set_random_number_generator(random.Random(SEMENTE_COMUNIDADES))
    try:
        if metodo == "leiden":
            particao = g.community_leiden(
                objective_function="modularity",
                weights=pesos,
                resolution=gama,
                n_iterations=-1,
            )
        else:
            particao = g.community_multilevel(weights=pesos, resolution=gama)
    finally:
        ig.set_random_number_generator(random)
    return [{nos[i] for i in membros} for membros in particao]
