from __future__ import annotations
from collections.abc import Iterable
from typing import Any
import numpy as np
import scipy.sparse as sp

# Geometria semântica da Etapa 06: o cosseno no espaço original
# centralizado ("V3").
#
# Os vetores do encoder chegam em L2 (step4b). Cada grupo é centralizado
# pela própria média, por dimensão: documentos pela média dos documentos
# retidos, termos pela média simples dos vetores do vocabulário. O
# cosseno entre os vetores centralizados vai de −1 a 1, com 0 como ponto
# neutro ("nem mais perto nem mais longe do que o típico do corpus").
# Retirar a média remove a componente comum que todo vetor do encoder
# carrega (anisotropia; Mu e Viswanath, 2018; Li et al., 2020) e que
# empurra todo cosseno para perto de 1.
#
# A cópia centralizada nunca é materializada: com x em L2,
# cos(x − μ, c) = (x·c − μ·c) / ‖x − μ‖, com
# ‖x − μ‖² = ‖x‖² − 2x·μ + ‖μ‖². Tudo sai de produtos com os vetores
# originais, lidos em blocos (podem estar mapeados do disco), e em
# float32. Linha nula (termo sem vetor) não tem direção: o cosseno dela
# é 0 e ela não entra na média.
#
# A distância de cosseno é 1 − cos, de 0 a 2: é a do dendrograma e da
# fusão (UPGMA), em que cada junção vale 1 − similaridade média.

BLOCO = 8192
TIPO = np.float32


# Blocos de linhas de uma matriz densa (ou mapeada do disco), em float32.
def _blocos(vetores: Any) -> Iterable[tuple[int, np.ndarray]]:
    for inicio in range(0, len(vetores), BLOCO):
        yield inicio, np.asarray(vetores[inicio : inicio + BLOCO], dtype=TIPO)


# Norma ao quadrado de cada linha de um bloco.
def _normas2(bloco: np.ndarray) -> np.ndarray:
    return np.einsum("ij,ij->i", bloco, bloco)


# Média por dimensão das linhas não nulas (ou de ``linhas``, quando dado).
def media(vetores: Any, linhas: Any = None) -> np.ndarray:
    if linhas is not None:
        vetores = np.asarray(vetores)[np.asarray(linhas, dtype=int)]
    soma = np.zeros(np.shape(vetores)[1], dtype=np.float64)
    n = 0
    for _, bloco in _blocos(vetores):
        validas = _normas2(bloco) > 0
        soma += bloco[validas].sum(axis=0, dtype=np.float64)
        n += int(validas.sum())
    return (soma / max(n, 1)).astype(TIPO)


# Normaliza cada linha pela norma L2; linha nula continua nula.
def unitarios(matriz: np.ndarray) -> np.ndarray:
    matriz = np.asarray(matriz, dtype=TIPO)
    normas = np.linalg.norm(matriz, axis=1, keepdims=True)
    return matriz / np.where(normas > 0, normas, 1).astype(TIPO)


# Vetores centralizados e em L2 de um subconjunto pequeno de linhas (a
# rede de palavras, os vizinhos de um termo). Linha nula na origem
# continua nula, em vez de virar −μ.
def centralizados(vetores: Any, mu: np.ndarray, linhas: Any = None) -> np.ndarray:
    sub = np.asarray(
        vetores if linhas is None else vetores[np.asarray(linhas, dtype=int)], dtype=TIPO
    )
    nulas = _normas2(sub) == 0
    saida = unitarios(sub - mu)
    saida[nulas] = 0
    return saida


# Cosseno V3 de cada linha de ``vetores`` (centralizada por ``mu``) com
# cada alvo de ``alvos`` (já centralizados e em L2). n × K, float32.
def cossenos(vetores: Any, mu: np.ndarray, alvos: np.ndarray) -> np.ndarray:
    alvos = np.asarray(alvos, dtype=TIPO)
    mu = np.asarray(mu, dtype=TIPO)
    mu_alvos = mu @ alvos.T
    mu2 = float(mu @ mu)
    saida = np.zeros((len(vetores), len(alvos)), dtype=TIPO)
    for inicio, bloco in _blocos(vetores):
        n2 = _normas2(bloco)
        normas = np.sqrt(np.maximum(n2 - 2 * (bloco @ mu) + mu2, 0))
        validas = (n2 > 0) & (normas > 0)
        parcial = (bloco @ alvos.T - mu_alvos) / np.where(validas, normas, 1)[:, None]
        parcial[~validas] = 0
        saida[inicio : inicio + len(bloco)] = parcial
    return np.clip(saida, -1, 1)


# Centroide de cada rótulo de ``topicos``: a média simples dos vetores
# dos seus documentos, menos ``mu``, em L2 (Top2Vec; ``topic_embeddings_``
# do BERTopic). Uma passada só sobre ``vetores``, por uma matriz
# indicadora esparsa. Rótulo sem documento fica com a linha nula.
def centroides(vetores: Any, rotulos: Any, topicos: Iterable[int], mu: np.ndarray) -> np.ndarray:
    rotulos = np.asarray(rotulos)
    topicos = list(topicos)
    posicao = {t: i for i, t in enumerate(topicos)}
    linhas = np.array([posicao.get(r, -1) for r in rotulos.tolist()])
    validas = np.where(linhas >= 0)[0]
    indicadora = sp.csc_matrix(
        (np.ones(len(validas), dtype=TIPO), (linhas[validas], validas)),
        shape=(len(topicos), len(rotulos)),
    )
    somas = np.zeros((len(topicos), np.shape(vetores)[1]), dtype=np.float64)
    for inicio, bloco in _blocos(vetores):
        somas += indicadora[:, inicio : inicio + len(bloco)] @ bloco
    contagens = np.asarray(indicadora.sum(axis=1)).ravel()
    medias = (somas / np.where(contagens > 0, contagens, 1)[:, None]).astype(TIPO)
    saida = unitarios(medias - mu)
    saida[contagens == 0] = 0
    return saida


# Cosseno entre linhas de matrizes já centralizadas e em L2.
def cosseno_entre(a: np.ndarray, b: np.ndarray | None = None) -> np.ndarray:
    a = np.asarray(a, dtype=TIPO)
    b = a if b is None else np.asarray(b, dtype=TIPO)
    return np.clip(a @ b.T, -1, 1)


# Distância de cosseno, 1 − cos, de 0 a 2, em float64 (o linkage do
# scipy trabalha em precisão dupla).
def distancia_de_cosseno(cos: np.ndarray) -> np.ndarray:
    return np.clip(1 - np.asarray(cos, dtype=np.float64), 0, 2)


__all__ = [
    "centralizados",
    "centroides",
    "cosseno_entre",
    "cossenos",
    "distancia_de_cosseno",
    "media",
    "unitarios",
]
