from __future__ import annotations
from dataclasses import dataclass, field
from typing import Literal
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import svds

# Classificação Hierárquica Descendente (método Reinert), terceira fonte de
# tópicos da Etapa 06, ao lado do HDBSCAN e da variável supervisionada.
#
# Reproduz a CHD simples do IRaMuTeQ 0.8 alpha 7 (© Pierre Ratinaud, GNU GPL
# v2 ou posterior): as partições de ``Rscripts/CHD.R`` e o pós-processamento
# de ``chdtxt.R`` (``find.terminales``, ``make.classes``). Validado contra o
# próprio R do IRaMuTeQ: mesma matriz, mesmas partições.
# O critério "heterogeneidade" é a proposta de Ratinaud
# (JADT 2018, p. 616-625), implementada pelo IATexto a partir da descrição
# publicada; não tem correspondente ativo na 0.8 alpha 7.
#
# Entrada: matriz binária documentos × termos. Cada partição corta ao longo
# do 1º fator da AFC no ponto de maior χ² da tabela 2 × termos, reclassifica
# os documentos um a um enquanto o χ² sobe e marca os termos
# sub-representados em cada filha, que saem quando ela (ou uma descendente)
# for dividida. O χ² da tabela é atualizado de forma incremental,
# T·(A1/r1 + A2/r2) − T com A_g = Σ x_gj²/c_j; o R recalcula a tabela
# inteira, com o mesmo valor salvo arredondamento.
#
# Onde o R pararia com erro (troca que esvaziaria um grupo, classe com menos
# de 3 linhas ou 2 colunas para dividir), aqui a troca é recusada e a classe
# fica indivisível. A numeração das classes pode diferir da do IRaMuTeQ: o
# sinal do vetor singular é arbitrário e decide qual filha recebe o número
# par. As partições não mudam, salvo com submatriz desconexa (mais de uma
# componente conexa no grafo documento–termo; tabela em blocos diagonais):
# aí o 1º fator não é único (o valor singular 1 se repete), isolar qualquer
# bloco dá χ²/T = 1, e qual deles é isolado depende do método numérico (irlba no IRaMuTeQ, ARPACK
# aqui). O IATexto mantém o procedimento do IRaMuTeQ nesse caso.

Criterio = Literal["tamanho", "heterogeneidade"]


# Resumo de uma partição: mãe, filhas, dimensões da submatriz, tamanhos das
# filhas, χ²/T final (inércia entre as filhas), passagens de reclassificação
# e nº de termos excluídos por filha.
@dataclass
class Particao:
    mae: int
    filhas: tuple[int, int]
    n_linhas: int
    n_colunas: int
    tamanhos: tuple[int, int]
    inercia: float
    iteracoes: int
    excluidas: dict[int, int]


# Resultado da CHD. ``n1`` tem o rótulo de cada documento depois de cada
# partição (0 = sem classe); ``classes`` são as finais, 1..k na ordem de
# ``terminais`` (0 = sem classe). ``sem_termos`` marca os documentos que
# perderam todos os termos nos cortes; os demais com classe 0 ficaram em
# classes abaixo do mínimo.
@dataclass
class ResultadoCHD:
    n1: np.ndarray
    mae: dict[int, int]
    filhas: dict[int, tuple[int, int]]
    particoes: list[Particao]
    criterio: str = "tamanho"
    n_classes: int = 10
    mincl: int = 0
    mincl_automatico: bool = True
    n_total: int = 0
    terminais: list[int] = field(default_factory=list)
    classes: np.ndarray | None = None
    sem_termos: np.ndarray | None = None


# Estado corrente das partições: rótulos por partição, árvore, termos
# excluídos por classe e o índice de heterogeneidade das classes terminais.
@dataclass
class _Estado:
    x: sparse.csr_matrix
    colunas_n1: list[np.ndarray] = field(default_factory=list)
    mae: dict[int, int] = field(default_factory=dict)
    filhas: dict[int, tuple[int, int]] = field(default_factory=dict)
    excluidas: dict[int, list[int]] = field(default_factory=dict)
    particoes: list[Particao] = field(default_factory=list)
    heterogeneidade: dict[int, float] = field(default_factory=dict)


# Coordenadas das linhas no 1º fator não trivial da AFC (``boostana``, em
# ``anacor.R``): SVD de D_r^-½ X D_c^-½, 2º vetor singular, escalado como no
# R. O sinal é arbitrário.
def coordenadas_primeiro_fator(x: sparse.csr_matrix) -> np.ndarray:
    r = np.asarray(x.sum(axis=1)).ravel().astype(float)
    c = np.asarray(x.sum(axis=0)).ravel().astype(float)
    z = sparse.diags(1 / np.sqrt(r)) @ x @ sparse.diags(1 / np.sqrt(c))
    v0 = np.ones(min(z.shape)) / np.sqrt(min(z.shape))
    u, s, _ = svds(z.astype(float), k=2, tol=0, v0=v0)
    segundo = np.argsort(s)[::-1][1]
    return u[:, segundo] / np.sqrt(r) * np.sqrt(r.sum()) * s[segundo]


# χ² da tabela 2 × p a partir das somas A_g = Σ x_gj²/c_j (``MyChiSq``).
def _qui2(a1: float, a2: float, r1: float, r2: float, total: float) -> float:
    return total * (a1 / r1 + a2 / r2) - total


# Variação de A do grupo de saída e do de entrada ao mover uma linha com 1
# nas colunas dadas.
def _delta(x_sai: np.ndarray, x_entra: np.ndarray, inv_c: np.ndarray) -> tuple[float, float]:
    return float(np.dot(1 - 2 * x_sai, inv_c)), float(np.dot(2 * x_entra + 1, inv_c))


# ``find.max``: com as linhas ordenadas pela coordenada, testa os n−1 cortes
# e devolve quantas ficam no 1º grupo no corte de maior χ². Empate fica com
# o primeiro corte, como o ``>`` estrito do R.
def corte_maximo(x_ord: sparse.csr_matrix, c: np.ndarray, total: float) -> int:
    inv_c = 1 / c
    ip, ind = x_ord.indptr, x_ord.indices
    x1 = np.zeros(len(c))
    x1[ind[ip[0] : ip[1]]] = 1
    x2 = c - x1
    a1, a2 = float(np.dot(x1 * x1, inv_c)), float(np.dot(x2 * x2, inv_c))
    r1 = float(ip[1] - ip[0])
    melhor, rmax = 0.0, 1
    for k in range(1, x_ord.shape[0]):
        qui = _qui2(a1, a2, r1, total - r1, total)
        if qui > melhor:
            melhor, rmax = qui, k
        cols = ind[ip[k] : ip[k + 1]]
        d2, d1 = _delta(x2[cols], x1[cols], inv_c[cols])
        a1, a2 = a1 + d1, a2 + d2
        x1[cols] += 1
        x2[cols] -= 1
        r1 += len(cols)
    return rmax


# Igualdade elemento a elemento com a reciclagem de vetores do R: é assim
# que o ``CHD.R`` detecta que a passagem repetiu as trocas da anterior.
def _iguais_r(a: list[int], b: list[int]) -> bool:
    n = max(len(a), len(b))
    return all(a[i % len(a)] == b[i % len(b)] for i in range(n))


# Uma passagem da reclassificação: cada linha, na ordem original, troca de
# grupo se isso aumenta o χ²/T, e a troca vale na hora. Uma troca que
# esvaziaria um grupo é recusada. Devolve as linhas trocadas.
def _passagem(x: sparse.csr_matrix, grupo: np.ndarray, c: np.ndarray, total: float) -> list[int]:
    inv_c = 1 / c
    ip, ind = x.indptr, x.indices
    x1 = np.asarray(x[grupo == 1].sum(axis=0)).ravel().astype(float)
    x2 = c - x1
    a1, a2 = float(np.dot(x1 * x1, inv_c)), float(np.dot(x2 * x2, inv_c))
    r1 = x1.sum()
    r2 = total - r1
    inter = _qui2(a1, a2, r1, r2, total) / total
    trocadas = []
    for k in range(x.shape[0]):
        cols = ind[ip[k] : ip[k + 1]]
        m = len(cols)
        if grupo[k] == 1:
            d1, d2 = _delta(x1[cols], x2[cols], inv_c[cols])
            n1, n2 = r1 - m, r2 + m
        else:
            d2, d1 = _delta(x2[cols], x1[cols], inv_c[cols])
            n1, n2 = r1 + m, r2 - m
        if n1 <= 0 or n2 <= 0:
            continue
        novo = _qui2(a1 + d1, a2 + d2, n1, n2, total) / total
        if inter - novo < 0:
            sinal = -1 if grupo[k] == 1 else 1
            x1[cols] += sinal
            x2[cols] -= sinal
            a1, a2, r1, r2, inter = a1 + d1, a2 + d2, n1, n2, novo
            grupo[k] = 3 - grupo[k]
            trocadas.append(k)
    return trocadas


# Reclassificação do ``CHD.R``: passagens até nenhuma troca, até repetir as
# trocas da anterior ou até um grupo ter menos de 5 linhas (contadas no
# início da passagem, como no R). Devolve o nº de passagens.
def reclassificar(x: sparse.csr_matrix, grupo: np.ndarray, c: np.ndarray, total: float) -> int:
    n1, n2 = np.sum(grupo == 1), np.sum(grupo == 2)
    anterior: list[int] = []
    mudou, it = 1, 0
    while mudou != 0 and n1 >= 5 and n2 >= 5:
        it += 1
        n1, n2 = np.sum(grupo == 1), np.sum(grupo == 2)
        trocadas = _passagem(x, grupo, c, total)
        mudou = len(trocadas)
        if it > 1 and trocadas and anterior and _iguais_r(trocadas, anterior):
            mudou = 0
        anterior = trocadas
    return it


# χ² 2 × 2 de cada termo (ausência/presença × grupo) com as regras do
# ``CHD.R``: presença zerada num grupo força significância, ausência zerada
# força não significância, Yates se alguma célula < 10, NaN vira 0. Devolve
# também onde a presença ficou abaixo da esperada.
def qui2_formas(
    um: np.ndarray, tamanhos: tuple[int, int], limiar: float
) -> tuple[np.ndarray, np.ndarray]:
    um = np.asarray(um, dtype=float)
    cols = np.asarray(tamanhos, dtype=float)
    zero = cols - um
    n = cols.sum()
    e_um = um.sum(axis=1, keepdims=True) * cols / n
    e_zero = zero.sum(axis=1, keepdims=True) * cols / n
    obs = np.stack([zero, um], axis=1)
    esp = np.stack([e_zero, e_um], axis=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        yates = (((np.abs(obs - esp) - 0.5) ** 2) / esp).sum(axis=(1, 2))
        pearson = (((obs - esp) ** 2) / esp).sum(axis=(1, 2))
    pres_zero, aus_zero = um.min(axis=1) == 0, zero.min(axis=1) == 0
    qui = np.where((obs < 10).any(axis=(1, 2)), yates, pearson)
    qui = np.where(~pres_zero & aus_zero, limiar - 1, qui)
    qui = np.where(pres_zero & ~aus_zero, limiar + 1, qui)
    return np.where(np.isnan(qui), 0.0, qui), um < e_um


# Termos significativamente sub-representados em cada filha. Limiar =
# 1,9·(maior/menor) + 1,9, arredondado a 6 casas como no R. Filha vazia
# (corte num empate de coordenadas): no R o limiar vira Inf e nenhum termo
# sai.
def formas_excluidas(
    x: sparse.csr_matrix, grupo: np.ndarray, colunas: np.ndarray
) -> tuple[list[int], list[int]]:
    t1, t2 = int(np.sum(grupo == 1)), int(np.sum(grupo == 2))
    if min(t1, t2) == 0:
        return [], []
    limiar = round(1.9 * (max(t1, t2) / min(t1, t2)) + 1.9, 6)
    um = np.column_stack([np.asarray(x[grupo == g].sum(axis=0)).ravel() for g in (1, 2)])
    qui, abaixo = qui2_formas(um, (t1, t2), limiar)
    sig = qui > limiar
    em1 = sig & abaixo[:, 0]
    em2 = sig & ~abaixo[:, 0] & abaixo[:, 1]
    return colunas[em1].tolist(), colunas[em2].tolist()


# χ²/T da tabela 2 × termos de uma partição já feita (0 com uma filha vazia).
def _inercia(x: sparse.csr_matrix, grupo: np.ndarray, c: np.ndarray, total: float) -> float:
    um = np.asarray(x[grupo == 1].sum(axis=0)).ravel().astype(float)
    r1 = um.sum()
    if r1 == 0 or r1 == total:
        return 0.0
    a1, a2 = float(np.dot(um * um, 1 / c)), float(np.dot((c - um) ** 2, 1 / c))
    return _qui2(a1, a2, r1, total - r1, total) / total


# Uma partição da submatriz: corte, reclassificação e termos excluídos.
# ``grupo`` sai em 1/2 na ordem original das linhas.
def particionar(
    x: sparse.csr_matrix, colunas: np.ndarray
) -> tuple[np.ndarray, int, tuple[list[int], list[int]], float]:
    coord = coordenadas_primeiro_fator(x)
    ordem = np.argsort(coord, kind="stable")
    c = np.asarray(x.sum(axis=0)).ravel().astype(float)
    total = c.sum()
    rmax = corte_maximo(x[ordem], c, total)
    grupo = np.where(coord <= coord[ordem][rmax - 1], 1, 2)
    it = reclassificar(x, grupo, c, total)
    return grupo, it, formas_excluidas(x, grupo, colunas), _inercia(x, grupo, c, total)


# A maior classe; no empate, a primeira na ordem alfabética dos rótulos
# ("10" antes de "9"), como ``which.max`` sobre ``summary(as.factor(...))``.
def maior_classe(rotulos: np.ndarray) -> int:
    valores, contagens = np.unique(rotulos[rotulos != 0], return_counts=True)
    maximo = contagens.max()
    return int(min(str(v) for v, n in zip(valores, contagens, strict=True) if n == maximo))


# A classe terminal de maior heterogeneidade entre as divisíveis; no
# empate, a mesma regra alfabética do critério de tamanho. None se nenhuma
# for divisível.
def mais_heterogenea(rotulos: np.ndarray, heterogeneidade: dict[int, float]) -> int | None:
    presentes = {int(v) for v in np.unique(rotulos) if v != 0}
    candidatas = {k: v for k, v in heterogeneidade.items() if k in presentes}
    if not candidatas:
        return None
    maximo = max(candidatas.values())
    return int(min(str(k) for k, v in candidatas.items() if v == maximo))


# Índice de heterogeneidade de Ratinaud (2018): c = χ² · N / (linhas ·
# colunas), com N = nº de células com 1. Para matriz binária o χ² sai das
# somas marginais, sem AFC: χ² = N · (Σ_{células com 1} 1/(rᵢ·cⱼ) − 1).
def heterogeneidade(x: sparse.csr_matrix) -> float:
    coo = x.tocoo()
    r = np.asarray(x.sum(axis=1)).ravel()
    c = np.asarray(x.sum(axis=0)).ravel()
    n = float(coo.nnz)
    qui = n * (float(np.sum(1.0 / (r[coo.row] * c[coo.col]))) - 1)
    return qui * n / (x.shape[0] * x.shape[1])


# Termos a retirar ao dividir ``classe``: os excluídos nela e nas ancestrais.
def colunas_eliminadas(classe: int, mae: dict[int, int], excluidas: dict[int, list[int]]) -> set[int]:
    elim = list(excluidas.get(classe, []))
    m = mae.get(classe, 1)
    while m != 1:
        elim += excluidas.get(m, [])
        m = mae[m]
    return set(elim)


# Submatriz das linhas dadas, sem os termos eliminados, sem colunas de soma
# ≤ 3 e sem linhas vazias. Devolve também as linhas que ficaram vazias.
def submatriz(
    x_total: sparse.csr_matrix, linhas: np.ndarray, elim: set[int]
) -> tuple[sparse.csr_matrix, np.ndarray, np.ndarray, np.ndarray]:
    colunas = np.array([j for j in range(x_total.shape[1]) if j not in elim], dtype=int)
    sub = x_total[linhas][:, colunas]
    somas = np.asarray(sub.sum(axis=0)).ravel()
    sub, colunas = sub[:, somas > 3], colunas[somas > 3]
    cheias = np.asarray(sub.sum(axis=1)).ravel() > 0
    return sub[cheias].tocsr(), linhas[cheias], colunas, linhas[~cheias]


# Matriz inicial: sem colunas e linhas vazias, como no início do ``CHD.R``.
def matriz_inicial(
    x_total: sparse.csr_matrix,
) -> tuple[sparse.csr_matrix, np.ndarray, np.ndarray, np.ndarray]:
    colunas = np.flatnonzero(np.asarray(x_total.sum(axis=0)).ravel() > 0)
    somas_l = np.asarray(x_total[:, colunas].sum(axis=1)).ravel()
    linhas = np.flatnonzero(somas_l > 0)
    vazias = np.flatnonzero(somas_l == 0)
    return x_total[linhas][:, colunas].tocsr(), linhas, colunas, vazias


# Coluna de ``n1`` depois de uma partição: as linhas da submatriz com o
# rótulo novo, as demais com o anterior, as eliminadas com 0.
def coluna_n1(
    n_total: int,
    linhas: np.ndarray,
    rotulo: np.ndarray,
    anterior: np.ndarray | None,
    eliminadas: np.ndarray,
) -> np.ndarray:
    nova = np.zeros(n_total, dtype=int)
    nova[linhas] = rotulo
    if anterior is not None:
        nova[nova == 0] = anterior[nova == 0]
    nova[eliminadas] = 0
    return nova


# Matriz binária CSR, sem zeros explícitos.
def binarizar(x) -> sparse.csr_matrix:
    x = sparse.csr_matrix(x, dtype=float)
    x.eliminate_zeros()
    x.data[:] = 1.0
    return x


# Submatriz que ``classe`` entregaria à sua divisão, no estado corrente.
def _submatriz_da_classe(
    estado: _Estado, classe: int
) -> tuple[sparse.csr_matrix, np.ndarray, np.ndarray, np.ndarray]:
    linhas = np.flatnonzero(estado.colunas_n1[-1] == classe)
    return submatriz(estado.x, linhas, colunas_eliminadas(classe, estado.mae, estado.excluidas))


# Divisível = ao menos 3 linhas e 2 colunas; abaixo disso o R para com erro.
def _divisivel(sub: sparse.csr_matrix) -> bool:
    return sub.shape[0] >= 3 and sub.shape[1] >= 2


# Divide ``classe`` (a i-ésima partição, filhas 2i e 2i+1) e registra
# rótulos, árvore e resumo no estado.
def _dividir(estado: _Estado, i: int, classe: int, sub, linhas, colunas, eliminadas) -> None:
    f1, f2 = 2 * i, 2 * i + 1
    estado.mae[f1] = estado.mae[f2] = classe
    estado.filhas[classe] = (f1, f2)
    grupo, it, (exc1, exc2), inercia = particionar(sub, colunas)
    estado.excluidas[f1], estado.excluidas[f2] = exc1, exc2
    anterior = estado.colunas_n1[-1] if estado.colunas_n1 else None
    rotulo = np.where(grupo == 1, f1, f2)
    estado.colunas_n1.append(coluna_n1(estado.x.shape[0], linhas, rotulo, anterior, eliminadas))
    tamanhos = (int(np.sum(grupo == 1)), int(np.sum(grupo == 2)))
    estado.particoes.append(
        Particao(classe, (f1, f2), sub.shape[0], sub.shape[1], tamanhos, inercia, it,
                 {f1: len(exc1), f2: len(exc2)})
    )


# Calcula a heterogeneidade das duas filhas recém-criadas; uma filha
# indivisível fica fora da escolha.
def _medir_filhas(estado: _Estado, filhas: tuple[int, int]) -> None:
    for filha in filhas:
        sub = _submatriz_da_classe(estado, filha)[0]
        if _divisivel(sub):
            estado.heterogeneidade[filha] = heterogeneidade(sub)


# Próxima classe a dividir, pelo critério escolhido.
def _proxima(estado: _Estado, criterio: Criterio) -> int | None:
    rotulos = estado.colunas_n1[-1]
    if criterio == "heterogeneidade":
        return mais_heterogenea(rotulos, estado.heterogeneidade)
    return maior_classe(rotulos) if np.any(rotulos != 0) else None


# As ``nbt`` partições do ``CHD.R``. Com o critério de tamanho, para quando
# a maior classe é indivisível, como o R; com o de heterogeneidade, escolhe
# só entre as divisíveis. ``eliminadas`` segue a semântica do R: as linhas
# que ficaram vazias na última submatriz montada viram 0 nas colunas de
# ``n1`` seguintes.
def chd(x_total, nbt: int = 9, criterio: Criterio = "tamanho") -> ResultadoCHD:
    estado = _Estado(binarizar(x_total))
    sub, linhas, colunas, eliminadas = matriz_inicial(estado.x)
    classe: int | None = 1
    for i in range(1, nbt + 1):
        if classe is None or not _divisivel(sub):
            break
        _dividir(estado, i, classe, sub, linhas, colunas, eliminadas)
        estado.heterogeneidade.pop(classe, None)
        if criterio == "heterogeneidade":
            _medir_filhas(estado, estado.filhas[classe])
        classe = _proxima(estado, criterio)
        if classe is None:
            break
        sub, linhas, colunas, vazias = _submatriz_da_classe(estado, classe)
        if len(vazias):
            eliminadas = vazias
    n1 = np.column_stack(estado.colunas_n1) if estado.colunas_n1 else np.zeros((estado.x.shape[0], 0), dtype=int)
    return ResultadoCHD(n1, estado.mae, estado.filhas, estado.particoes, criterio=criterio)


# Todas as descendentes de ``classe``, em pré-ordem (``getfille``).
def descendentes(filhas: dict[int, tuple[int, int]], classe: int) -> list[int]:
    saida: list[int] = []
    for f in filhas.get(classe, ()):
        saida.append(f)
        saida += descendentes(filhas, f)
    return saida


# ``find.terminales``: terminais com ≥ mincl linhas ficam; uma terminal
# pequena sobe para a mãe se a mãe tem ≥ mincl e nenhuma outra descendente
# foi retida; senão suas linhas ficam sem classe. O laço percorre uma cópia
# da lista a cada volta, como o ``for (val in tocheck)`` do R.
def terminais(n1: np.ndarray, mae: dict, filhas: dict, mincl: int) -> list[int]:
    valores, contagens = np.unique(n1[:, -1], return_counts=True)
    pares = [(int(v), int(n)) for v, n in zip(valores, contagens, strict=True) if v != 0]
    term = [v for v, n in pares if n >= mincl]
    pendentes = [v for v, n in pares if n < mincl]
    if not term:
        return []
    while pendentes:
        for val in list(pendentes):
            pendentes, term = _examinar(val, pendentes, term, n1, mae, filhas, mincl)
    return term


# Um passo de ``find.terminales`` para a classe pequena ``val``.
def _examinar(val, pendentes, term, n1, mae, filhas, mincl):
    m = mae[val]
    if m == 1:
        return [p for p in pendentes if p != val], term
    tamanho_mae = int(np.sum(n1[:, m // 2 - 1] == m))
    irmas = [f for f in descendentes(filhas, m) if f != val]
    pend_irmas = set(irmas) & set(pendentes)
    term_irmas = set(irmas) & set(term)
    if tamanho_mae >= mincl and not pend_irmas and not term_irmas:
        fora = set(irmas) | {val, m}
        return [p for p in pendentes if p not in fora], [*term, m]
    if tamanho_mae >= mincl and not term_irmas and pend_irmas:
        return [m] + [p for p in pendentes if p != val], term
    return [p for p in pendentes if p != val], term


# ``make.classes``: numera as terminais retidas de 1 a k, na ordem da lista;
# uma mãe retida absorve as folhas que descendem dela. 0 = sem classe.
def classes_finais(term: list[int], n1: np.ndarray, filhas: dict) -> np.ndarray:
    folhas = n1[:, -1]
    presentes = set(np.unique(folhas).tolist())
    classes = np.zeros(len(folhas), dtype=int)
    for i, t in enumerate(term, start=1):
        alvo = [t] if t in presentes else [f for f in descendentes(filhas, t) if f in presentes]
        for f in alvo:
            classes[folhas == f] = i
    return classes


# Mínimo automático do IRaMuTeQ: nº de documentos / (nbt + 1), arredondado
# (o ``round`` do R e o do Python levam o meio ao par).
def mincl_automatico(n_documentos: int, nbt: int) -> int:
    return round(n_documentos / (nbt + 1))


# CHD simples completa. ``n_extra`` são documentos fora da matriz (sem
# vocabulário na Etapa 03) que o IRaMuTeQ teria contado no N do mínimo
# automático; entram só nessa conta. ``mincl = 0`` = automático.
def chd_simples(
    x_total,
    n_classes: int = 10,
    mincl: int = 0,
    criterio: Criterio = "tamanho",
    n_extra: int = 0,
) -> ResultadoCHD:
    nbt = n_classes - 1
    res = chd(x_total, nbt, criterio)
    res.n_classes = n_classes
    res.n_total = res.n1.shape[0] + n_extra
    res.mincl_automatico = mincl <= 0
    res.mincl = mincl_automatico(res.n_total, nbt) if res.mincl_automatico else mincl
    if res.n1.shape[1] == 0:
        res.classes = np.zeros(res.n1.shape[0], dtype=int)
        res.sem_termos = np.ones(res.n1.shape[0], dtype=bool)
        return res
    res.terminais = terminais(res.n1, res.mae, res.filhas, res.mincl)
    res.classes = classes_finais(res.terminais, res.n1, res.filhas)
    res.sem_termos = res.n1[:, -1] == 0
    return res


# Folhas da última partição cujos documentos ficaram todos sem classe
# (abaixo do mínimo), com o nº de documentos de cada uma.
def folhas_descartadas(res: ResultadoCHD) -> dict[int, int]:
    if res.n1.shape[1] == 0:
        return {}
    folhas = res.n1[:, -1]
    descartadas = {}
    for folha in np.unique(folhas[folhas != 0]):
        docs = folhas == folha
        if not np.any(res.classes[docs] > 0):
            descartadas[int(folha)] = int(docs.sum())
    return descartadas


# Resumo para a tela e o relatório: parâmetros, retenção e as partições.
def resumo(res: ResultadoCHD) -> dict:
    descartadas = folhas_descartadas(res)
    return {
        "n_classes": res.n_classes,
        "criterio": res.criterio,
        "mincl": res.mincl,
        "mincl_automatico": res.mincl_automatico,
        "n_total": res.n_total,
        "classes_retidas": len(res.terminais),
        "abaixo_minimo_classes": len(descartadas),
        "abaixo_minimo_documentos": sum(descartadas.values()),
        "sem_termos_documentos": int(np.sum(res.sem_termos)) if res.sem_termos is not None else 0,
        "sem_vocabulario_documentos": res.n_total - res.n1.shape[0],
        "particoes": [
            {
                "mae": p.mae,
                "filhas": list(p.filhas),
                "tamanhos": list(p.tamanhos),
                "n_linhas": p.n_linhas,
                "n_colunas": p.n_colunas,
                "inercia": p.inercia,
                "iteracoes": p.iteracoes,
            }
            for p in res.particoes
        ],
    }


__all__ = ["Particao", "ResultadoCHD", "chd", "chd_simples", "heterogeneidade", "resumo"]
