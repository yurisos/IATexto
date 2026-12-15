from __future__ import annotations
import networkx as nx
import numpy as np

# pontes.py — "Manter a rede conectada" e o grafo das medidas das três
# redes da Etapa 08.
#
# A rede liga só os pares acima do corte por percentil, e só os pares > 0
# entram no percentil. Quando o grafo de base sai em pedaços, a caixa
# "Manter a rede conectada" acrescenta ao DESENHO a ligação mais forte
# entre cada par de pedaços, procurada entre os pares fora da base: um
# Kruskal sobre todos os pares, com os da base unidos antes. Entram
# exatamente "pedaços − 1" pontes quando há par elegível entre todos os
# pedaços; na NPMI e na coocorrência, só pares que coocorrem são
# elegíveis, e o grupo sem coocorrência com os outros fica separado.
#
# A ponte não entra no grafo de base: não muda percentil, árvore máxima
# nem complementares.
#
# As medidas (centralidades e comunidades) têm duas leituras. No padrão,
# o grafo de TODOS os pares positivos (o do percentil 0): a estrutura das
# similaridades, sem depender de nenhum controle de desenho (percentil,
# árvore, complementares, pontes); toda ponte positiva já está nele. No
# modo "sobre a rede desenhada", o desenho, menos as pontes ≤ 0. Peso ≤ 0
# nunca entra: custo 1/peso, vetor próprio e modularidade exigem peso > 0,
# e qualquer transformação para positivo faria a oposição virar afinidade
# fraca.


# União de conjuntos com compressão de caminho, para o Kruskal das pontes.
class _Conjuntos:
    # Cada nó começa no próprio conjunto.
    def __init__(self, nos):
        self.pai = {no: no for no in nos}

    # Representante do conjunto de ``no``.
    def raiz(self, no):
        while self.pai[no] != no:
            self.pai[no] = self.pai[self.pai[no]]
            no = self.pai[no]
        return no

    # Junta os conjuntos de ``a`` e ``b``; False se já eram o mesmo.
    def unir(self, a, b) -> bool:
        ra, rb = self.raiz(a), self.raiz(b)
        if ra == rb:
            return False
        self.pai[ra] = rb
        return True

    # Quantos conjuntos distintos há.
    def quantos(self) -> int:
        return len({self.raiz(no) for no in self.pai})


# Índices dos pares candidatos, do mais forte ao mais fraco: peso finito
# e, se dado, marcado em ``elegiveis``.
def _candidatos(pesos, elegiveis):
    validos = np.isfinite(pesos)
    if elegiveis is not None:
        validos &= np.asarray(elegiveis, dtype=bool)
    indices = np.flatnonzero(validos)
    return indices[np.argsort(-pesos[indices], kind="stable")]


# Pontes (i, j, peso) que ligam os pedaços de ``grafo_base``, da mais
# forte à mais fraca. ``pares_i``, ``pares_j`` e ``pesos`` cobrem todos os
# pares de nós da rede; ``elegiveis`` restringe quem pode virar ponte.
def buscar_pontes(grafo_base, pares_i, pares_j, pesos, elegiveis=None) -> list[tuple]:
    conjuntos = _Conjuntos(grafo_base.nodes)
    for a, b in grafo_base.edges():
        conjuntos.unir(a, b)
    faltam = conjuntos.quantos() - 1
    pontes: list[tuple] = []
    pesos = np.asarray(pesos, dtype=float)
    for k in _candidatos(pesos, elegiveis) if faltam > 0 else ():
        a, b = int(pares_i[k]), int(pares_j[k])
        if a in conjuntos.pai and b in conjuntos.pai and conjuntos.unir(a, b):
            pontes.append((a, b, float(pesos[k])))
            if len(pontes) == faltam:
                break
    return pontes


# Grafo de todos os pares com peso > 0 entre os nós (o do percentil 0),
# com ``weight`` = o peso do par.
def grafo_das_positivas(nos, pares_i, pares_j, pesos):
    grafo = nx.Graph()
    grafo.add_nodes_from(nos)
    pesos = np.asarray(pesos, dtype=float)
    selecionados = pesos > 0
    grafo.add_weighted_edges_from(
        zip(
            np.asarray(pares_i)[selecionados].tolist(),
            np.asarray(pares_j)[selecionados].tolist(),
            pesos[selecionados].tolist(),
            strict=True,
        )
    )
    return grafo


# O grafo sobre o qual centralidades e comunidades são medidas: no modo
# "sobre a rede desenhada" (o padrão), uma cópia do desenho sem as pontes
# ≤ 0; fora dele, o das positivas.
def grafo_para_medidas(grafo_positivo, grafo_desenhado, sobre_desenho: bool):
    if not sobre_desenho:
        return grafo_positivo
    medido = grafo_desenhado.copy()
    medido.remove_edges_from(
        [
            (u, v)
            for u, v, dados in medido.edges(data=True)
            if dados.get("ponte") and float(dados.get("weight", 0.0)) <= 0
        ]
    )
    return medido


# Quantos pedaços tem o desenho (nó solto conta como pedaço).
def contar_componentes(grafo) -> int:
    return nx.number_connected_components(grafo) if grafo.number_of_nodes() else 0
