from __future__ import annotations
import warnings
import igraph as ig
import networkx as nx
import numpy as np
from iatexto._logging import get_logger

# centralidades.py — as seis medidas de centralidade das redes da Etapa 08 (Resultados).
#
# As redes de tópicos e de palavras nascem de matrizes de similaridade, que
# são grafos completos. Só os pares > 0 viram ligação, e por padrão as
# medidas leem todos eles (o grafo do percentil 0, ``pontes.py``): o grau
# conta com quantos o nó tem similaridade positiva. No modo "sobre a rede
# desenhada", o corte e a árvore entram, e o grau conta o que sobreviveu.
#
# É por isso que a força entra ao lado do grau, e não no lugar dele. Grau
# responde "com quantas palavras anda", força responde "com que
# intensidade" (Barrat et al., PNAS 2004), e a combinação de Opsahl,
# Agneessens & Skvoretz (Social Networks, 2010) interpola as duas com um
# expoente. Subir o corte derruba o grau de todo mundo, mas quase não mexe
# na força, porque o que sai são justamente as arestas de peso baixo.
#
# Proximidade, intermediação e vetor próprio rodam no igraph (C): no grafo
# de todas as positivas, com 500 termos (62 mil ligações), o networkx
# levava 30 s na proximidade e na intermediação e o igraph leva 0,5 s,
# com os mesmos valores (diferença ≤ 2e-16, conferida também em grafo
# partido).
#
# Grau, força e vetor próprio são medidas de similaridade — quanto maior o
# peso, mais forte o laço. Proximidade e intermediação são medidas de
# custo e precisam do grafo de distâncias, com custo = 1/peso (Newman,
# 2001; Brandes, 2001; Opsahl et al., 2010): a ligação de peso menor é a
# de custo maior, e todo custo é finito, porque só há ligação com peso
# positivo.
#
# A versão escalada (fração do mais central, de 0 a 1) de cada medida é
# só para leitura dentro da rede;
# no networkx, ``normalized=True`` já é outra coisa (divisão pelo máximo
# teórico), por isso o nome "escalada" e não "normalizada".

log = get_logger(__name__)

# Expoente da combinação de Opsahl: 0 é grau puro, 1 é força pura.
ALFA_OPSAHL = 0.5
# Nome de exibição e chave de cada medida, na ordem em que os cartões e
# os tooltips as apresentam.
ROTULOS_CENTRALIDADE = (
    ("Grau (<em>Degree</em>)", "degree_centrality"),
    ("Força (<em>Strength</em>)", "strength_centrality"),
    ("Grau-força (<em>Opsahl</em>)", "opsahl_centrality"),
    ("Proximidade (<em>Closeness</em>)", "closeness_centrality"),
    ("Intermediação (<em>Betweenness</em>)", "betweenness_centrality"),
    ("Vetor próprio (<em>Eigenvector</em>)", "eigenvector_centrality"),
)


# Fração do mais central da rede (medida ÷ maior), preservando as chaves.
# As seis medidas são ≥ 0 e o 0 tem sentido (intermediação 0 = nunca está
# num caminho mínimo): "0,5" é metade do mais central, o que o MinMax de
# antes não dizia (o menos central ia sempre ao piso). Rede em que todos
# empatam fica toda em 1; medida toda nula, toda em 0.
def _escalar(medidas: dict) -> dict:
    if not medidas:
        return {}
    valores = np.clip(np.array(list(medidas.values()), dtype=float), 0.0, None)
    maximo = float(valores.max())
    if maximo <= 0.0:
        return dict.fromkeys(medidas, 0.0)
    return {chave: float(v) for chave, v in zip(medidas, valores / maximo, strict=True)}


# Vetor próprio pelo igraph (ARPACK), na escala do networkx: vetor de
# norma L2 = 1. Com 300 termos leva 2 ms contra 0,13–0,20 s do
# ``nx.eigenvector_centrality`` (iteração de potência em Python), com os
# mesmos valores (diferença ≤ 1e-5 após a divisão pelo maior). Em grafo
# partido os dois concentram a medida num componente e zeram os outros;
# o aviso do igraph sobre isso é silenciado, e o −0 de arredondamento
# vira 0. Grafo sem ligação devolve zeros.
def _eigenvector(grafo) -> dict:
    nos = list(grafo.nodes())
    if grafo.number_of_edges() == 0:
        return dict.fromkeys(nos, 0.0)
    indice = {no: i for i, no in enumerate(nos)}
    arestas = list(grafo.edges(data="weight", default=1.0))
    g = ig.Graph(n=len(nos), edges=[(indice[u], indice[v]) for u, v, _ in arestas])
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        valores = np.array(
            g.eigenvector_centrality(weights=[float(p) for *_, p in arestas], scale=False)
        )
    valores = np.clip(np.nan_to_num(valores), 0.0, None)
    norma = float(np.linalg.norm(valores))
    if norma > 0:
        valores = valores / norma
    return {no: float(valores[i]) for i, no in enumerate(nos)}


# Grau (fração dos vizinhos possíveis), força (soma dos pesos) e a
# combinação de Opsahl entre as duas: grau elevado a (1 - alfa) vezes
# força elevada a alfa.
def _grau_e_forca(grafo) -> dict:
    graus = dict(grafo.degree())
    forcas = dict(grafo.degree(weight="weight"))
    opsahl = {
        no: float(graus[no] ** (1 - ALFA_OPSAHL) * max(forcas[no], 0.0) ** ALFA_OPSAHL)
        for no in graus
    }
    return {
        "degree_centrality": nx.degree_centrality(grafo),
        "strength_centrality": {no: float(v) for no, v in forcas.items()},
        "opsahl_centrality": opsahl,
    }


# As seis medidas em bruto e escaladas, sob as chaves que os consumidores
# esperam (``<nome>_centrality`` e ``<nome>_centrality_escalado``).
# ``grafo`` carrega similaridades; ``grafo_dist``, as distâncias.
def calcular_centralidades(grafo, grafo_dist) -> dict:
    brutas = _grau_e_forca(grafo)
    brutas["eigenvector_centrality"] = _eigenvector(grafo)
    proximidade, intermediacao = _custos_no_igraph(grafo_dist)
    brutas["closeness_centrality"] = proximidade
    brutas["betweenness_centrality"] = intermediacao
    escaladas = {f"{chave}_escalado": _escalar(medidas) for chave, medidas in brutas.items()}
    return {**brutas, **escaladas}


# Proximidade e intermediação pelo igraph, nas mesmas convenções do
# networkx: proximidade com a correção de Wasserman e Faust
# (``wf_improved``: dentro do pedaço, vezes a fração da rede que o nó
# alcança; nó solto vale 0) e intermediação normalizada por
# 2/((n − 1)(n − 2)).
def _custos_no_igraph(grafo_dist):
    nos = list(grafo_dist.nodes())
    n = len(nos)
    if n == 0:
        return {}, {}
    indice = {no: i for i, no in enumerate(nos)}
    grafo = ig.Graph(n=n, edges=[(indice[u], indice[v]) for u, v in grafo_dist.edges()])
    custos = [float(dados["weight"]) for _, _, dados in grafo_dist.edges(data=True)] or None
    inter = grafo.betweenness(weights=custos, directed=False)
    escala = 2.0 / ((n - 1) * (n - 2)) if n > 2 else 1.0
    proximas = grafo.closeness(weights=custos, normalized=True)
    tamanho = {i: len(pedaco) for pedaco in grafo.connected_components() for i in pedaco}
    proximidade = {}
    for i, no in enumerate(nos):
        valor = proximas[i]
        alcance = tamanho[i] - 1
        valido = alcance > 0 and valor is not None and valor == valor
        proximidade[no] = float(valor) * alcance / (n - 1) if valido else 0.0
    return proximidade, {no: float(inter[i]) * escala for i, no in enumerate(nos)}


# Grafo de distâncias para proximidade e intermediação: custo = 1/peso,
# de modo que similaridade alta vira caminho curto. Vale igual para
# cosseno, coocorrência e NPMI. O ``1 − similaridade`` de antes dava custo
# zero à similaridade 1 (era preciso cortar em 0), e na coocorrência o
# ``1 − MinMax`` por coluna deixava o custo de a→b diferente do de b→a.
def grafo_de_distancias(grafo):
    grafo_dist = grafo.copy()
    for _, _, dados in grafo_dist.edges(data=True):
        dados["weight"] = 1.0 / float(dados["weight"])
    return grafo_dist


# Cópia do grafo com ``weight`` = ``peso_bruto`` (a similaridade sem a
# reescala da espessura), para as centralidades da rede de tópicos.
def grafo_com_peso_bruto(grafo):
    medido = grafo.copy()
    for _, _, dados in medido.edges(data=True):
        dados["weight"] = float(dados.get("peso_bruto", dados["weight"]))
    return medido
