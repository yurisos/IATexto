from __future__ import annotations
from dataclasses import dataclass, field
import numpy as np
from iatexto.steps.model.utils.chd import ResultadoCHD

# Árvore da CHD sobre os tópicos atuais, no formato de linkage do scipy, para
# o dendrograma.
#
# A árvore é "depurada": só as divisões entre classes retidas ficam;
# um lado sem classe (descartado pelo mínimo ou excluído na Etapa 07)
# colapsa, como o ``drop.tip`` do IRaMuTeQ. Depois de uma fusão, um nó cujas
# folhas foram todas para o mesmo tópico vira folha desse tópico. Se algum
# tópico reúne classes que não formam um ramo inteiro, a árvore da CHD não
# representa mais os tópicos e não há linkage.
#
# Altura de cada nó = ordem da sua divisão entre as retidas, contada de
# baixo: com m divisões retidas, a 1ª fica em m e a última em 1; folhas em
# 0. Um corte entre os degraus k e k+1 dá as classes que existiam depois de
# k divisões.


# Nó da árvore depurada: folha (``topico``) ou divisão (``classe`` mãe,
# ``filhos``).
@dataclass
class _No:
    topico: int | None = None
    classe: int | None = None
    filhos: list[_No] = field(default_factory=list)

    def topicos(self) -> set[int]:
        if self.topico is not None:
            return {self.topico}
        return set().union(*(f.topicos() for f in self.filhos))


# Divisão retida no desenho: altura (degrau), ordem original na sequência
# de partições (1-based) e o resumo dela.
@dataclass
class DivisaoDesenhada:
    altura: int
    ordem: int
    classe: int
    inercia: float
    tamanhos: tuple[int, int]
    n_linhas: int
    n_colunas: int


# Linkage pronto: matriz ``Z`` (folha i = tópico i) e as divisões, uma por
# linha de ``Z``.
@dataclass
class ArvoreCHD:
    Z: np.ndarray
    divisoes: list[DivisaoDesenhada]


# Tópico atual de cada classe final retida (1..k); None se a classe ficou
# toda sem tópico (excluída). ``False`` se alguma classe está repartida
# entre tópicos, caso em que a árvore não vale.
def topico_por_terminal(res: ResultadoCHD, topicos: np.ndarray) -> dict[int, int | None] | bool:
    mapa: dict[int, int | None] = {}
    for i, terminal in enumerate(res.terminais, start=1):
        destino = set(np.asarray(topicos)[res.classes == i].tolist())
        if len(destino) > 1:
            return False
        valor = destino.pop() if destino else -1
        mapa[terminal] = None if valor == -1 else int(valor)
    return mapa


# Árvore depurada a partir da raiz: folhas = terminais com tópico; um nó com
# um só lado ativo colapsa nesse lado.
def _depurar(classe: int, filhas: dict, mapa: dict[int, int | None]) -> _No | None:
    if classe in mapa:
        return _No(topico=mapa[classe]) if mapa[classe] is not None else None
    filhos = [n for f in filhas.get(classe, ()) if (n := _depurar(f, filhas, mapa)) is not None]
    if not filhos:
        return None
    return filhos[0] if len(filhos) == 1 else _No(classe=classe, filhos=filhos)


# Colapsa os nós cujas folhas foram todas para o mesmo tópico (fusão).
def _colapsar(no: _No) -> _No:
    if no.topico is not None:
        return no
    filhos = [_colapsar(f) for f in no.filhos]
    alvo = set().union(*(f.topicos() for f in filhos))
    if len(alvo) == 1:
        return _No(topico=alvo.pop())
    return _No(classe=no.classe, filhos=filhos)


# Folhas e divisões da árvore, em pré-ordem.
def _percorrer(no: _No, folhas: list[int], divisoes: list[_No]) -> None:
    if no.topico is not None:
        folhas.append(no.topico)
        return
    divisoes.append(no)
    for f in no.filhos:
        _percorrer(f, folhas, divisoes)


# Árvore da CHD como linkage sobre os tópicos 0..n_topicos−1, ou None se
# ela não representa os tópicos atuais (tópico fora de um ramo inteiro,
# tópico sem classe, ou menos de dois tópicos).
def arvore_chd(res: ResultadoCHD, topicos: np.ndarray, n_topicos: int) -> ArvoreCHD | None:
    mapa = topico_por_terminal(res, topicos)
    if mapa is False or n_topicos < 2:
        return None
    raiz = _depurar(1, res.filhas, mapa)
    if raiz is None:
        return None
    raiz = _colapsar(raiz)
    folhas: list[int] = []
    nos: list[_No] = []
    _percorrer(raiz, folhas, nos)
    if sorted(folhas) != list(range(n_topicos)):
        return None
    return _linkage(res, nos, n_topicos)


# Monta ``Z``: divisões da mais recente para a mais antiga (alturas
# crescentes), filhos referenciados pelo id da folha ou da linha anterior.
def _linkage(res: ResultadoCHD, nos: list[_No], n_topicos: int) -> ArvoreCHD:
    ordem = {p.mae: i for i, p in enumerate(res.particoes, start=1)}
    nos = sorted(nos, key=lambda n: ordem[n.classe], reverse=True)
    ids: dict[int, int] = {}
    tamanhos: dict[int, int] = {}
    linhas, divisoes = [], []
    for altura, no in enumerate(nos, start=1):
        a, b = (_id_do_filho(f, ids) for f in no.filhos)
        tamanho = sum(tamanhos.get(x, 1) for x in (a, b))
        ids[id(no)] = n_topicos + len(linhas)
        tamanhos[ids[id(no)]] = tamanho
        linhas.append([a, b, float(altura), tamanho])
        divisoes.append(_divisao(res, ordem[no.classe], altura))
    return ArvoreCHD(np.array(linhas, dtype=float), divisoes)


# Id de um filho no linkage: o tópico, se folha; senão a linha da divisão.
def _id_do_filho(no: _No, ids: dict[int, int]) -> int:
    return no.topico if no.topico is not None else ids[id(no)]


# Resumo da divisão de ordem ``ordem`` desenhada na altura ``altura``.
def _divisao(res: ResultadoCHD, ordem: int, altura: int) -> DivisaoDesenhada:
    p = res.particoes[ordem - 1]
    return DivisaoDesenhada(
        altura=altura,
        ordem=ordem,
        classe=p.mae,
        inercia=float(p.inercia),
        tamanhos=tuple(p.tamanhos),
        n_linhas=p.n_linhas,
        n_colunas=p.n_colunas,
    )


__all__ = ["ArvoreCHD", "DivisaoDesenhada", "arvore_chd", "topico_por_terminal"]
