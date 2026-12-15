from __future__ import annotations
import numpy as np
from scipy import sparse
from iatexto.exceptions import ModelingError
from iatexto.i18n import coded
from iatexto.steps.model.utils.chd import chd_simples

# Substep 5a — Agrupamento inicial: HDBSCAN, CHD ou rótulos manuais.
#
#   - ``topicos_manuais`` setado (supervisionado) → usa os rótulos dados
#   - ``metodo_agrupamento == "chd"`` → CHD de Reinert sobre a matriz
#     binária da Etapa 03; as classes viram uma lista de rótulos e seguem
#     pelo mesmo caminho dos manuais (classe 0 → −1)
#   - default → fita HDBSCAN sobre ``doc_vectors_reduzido``
#
# O predicado dos rótulos manuais é ``not in (None, "")``: um
# ``is not (None or "")`` cairia sempre no branch errado.

# Piso de ocorrências de um termo no corpus para entrar na CHD, o mesmo do
# IRaMuTeQ (formas ativas com frequência ≥ 3).
PISO_OCORRENCIAS_CHD = 3


# Escolhe o caminho do agrupamento e deixa ``clusterizador`` (HDBSCAN),
# ``topicos_manuais`` (lista ou coluna) e ``chd`` prontos para o fit.
def clusterize(modelo):
    modelo.chd = None
    if modelo.topicos_manuais not in (None, ""):
        modelo.clusterizador = None
    elif modelo.kwargs_modelo.get("metodo_agrupamento") == "chd":
        modelo.clusterizador = None
        modelo.chd = rodar_chd(modelo)
        modelo.topicos_manuais = (modelo.chd.classes - 1).tolist()
    else:
        modelo.topicos_manuais = None
        modelo.clusterizador = modelo.clusterizacao.pre_clusterizar_hdbscan()


# Matriz da CHD: células binárias de ``ohe_vectors``, só os termos com ao
# menos ``PISO_OCORRENCIAS_CHD`` ocorrências (soma de ``count_vectors``).
def matriz_chd(count_vectors, ohe_vectors) -> sparse.csr_matrix:
    ocorrencias = np.asarray(count_vectors.sum(axis=0)).ravel()
    return sparse.csr_matrix(ohe_vectors)[:, ocorrencias >= PISO_OCORRENCIAS_CHD]


# Roda a CHD simples com os parâmetros da Etapa 06. Os documentos que a
# Etapa 03 excluiu por falta de vocabulário entram só no N do mínimo
# automático, como as UCEs sem forma ativa no IRaMuTeQ. Com menos de duas
# classes retidas não há modelo de tópicos: erro codificado, e a etapa não
# conclui: uma classe só não distingue nada.
def rodar_chd(modelo):
    kwargs = modelo.kwargs_modelo
    resultado = chd_simples(
        matriz_chd(modelo.bow.count_vectors, modelo.bow.ohe_vectors),
        n_classes=int(kwargs.get("chd_n_classes", 10)),
        mincl=int(kwargs.get("chd_mincl", 0)),
        criterio=kwargs.get("chd_criterio", "tamanho"),
        n_extra=int(getattr(modelo, "n_documentos_sem_vocabulario", 0) or 0),
    )
    if len(resultado.terminais) < 2:
        raise coded(
            ModelingError, "chdTooFewClasses", count=len(resultado.terminais), min=resultado.mincl
        )
    return resultado
