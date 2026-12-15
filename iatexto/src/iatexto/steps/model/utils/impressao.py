from __future__ import annotations
import contextlib
import hashlib
from typing import Any
import numpy as np
import pandas as pd

# Impressões digitais do modelo, que validam os caches gravados em
# ``cache/`` (escores, tabelas do χ², fit da AFC, redes de palavras).
#
# Um cache em disco validado só por existir, ou pelo número de linhas,
# serve em silêncio o resultado de outro modelo sempre que a limpeza falha:
# foi assim que escores de uma execução anterior voltaram como NaN. Com a
# impressão gravada junto, o arquivo errado é recusado na leitura e
# recalculado, qualquer que tenha sido o caminho que o deixou ali.
#
# A parte dos dados (BOW, vocabulário, metadados) é memoizada no modelo:
# nenhum refino a altera, e é a única que custa varrer matrizes. A
# atribuição de tópicos, que todo refino muda, é refeita a cada chamada.


# Atribuição de tópicos por documento mais os dados de que ela foi
# tirada. Muda a cada refino e a cada execução.
def impressao_do_modelo(modelo: Any) -> str:
    h = hashlib.sha1()
    topicos = np.asarray(list(getattr(modelo, "topicos_lista", None) or []), dtype=np.int64)
    h.update(topicos.tobytes())
    h.update(_impressao_dos_dados(modelo).encode())
    return h.hexdigest()


# Impressão dos escores de representatividade: o modelo mais as três listas
# de vocabulário que os ponderam. As listas são derivadas do modelo, mas
# entram por inteiro para que nenhuma mudança nelas escape.
def impressao_dos_escores(modelo: Any) -> str:
    from iatexto.steps.model.utils.topic_model.mixins.topics import FONTES_DE_ESCORE

    h = hashlib.sha1(impressao_do_modelo(modelo).encode())
    for _, atributo, _ in FONTES_DE_ESCORE:
        lista = getattr(modelo, atributo, None) or {}
        for topico in sorted(lista, key=int):
            termos = "|".join(f"{p}:{v}" for p, v in lista[topico])
            h.update(f"{atributo}/{topico}/{termos}".encode())
    return h.hexdigest()


# BOW, vocabulário e metadados, memoizados no modelo.
def _impressao_dos_dados(modelo: Any) -> str:
    memo = getattr(modelo, "_impressao_dos_dados_cache", None)
    if memo is not None:
        return memo
    h = hashlib.sha1()
    bow = getattr(modelo, "bow", None)
    _atualizar_com_matriz(h, getattr(bow, "ohe_vectors", None))
    vocabulario = getattr(bow, "vocabulario", None)
    if vocabulario is not None:
        h.update("\x1f".join(map(str, vocabulario)).encode())
    _atualizar_com_tabela(h, getattr(modelo, "metadados_df", None))
    modelo._impressao_dos_dados_cache = h.hexdigest()
    return modelo._impressao_dos_dados_cache


# Estrutura de uma matriz esparsa (onde há termo), sem os valores.
def _atualizar_com_matriz(h, matriz) -> None:
    if matriz is None:
        h.update(b"sem-matriz")
        return
    h.update(str(getattr(matriz, "shape", None)).encode())
    for parte in ("indptr", "indices"):
        valor = getattr(matriz, parte, None)
        if valor is not None:
            h.update(np.ascontiguousarray(valor).tobytes())


# Conteúdo da tabela de metadados; recua para a forma se algum valor não
# se deixa hashear.
def _atualizar_com_tabela(h, tabela) -> None:
    if tabela is None:
        h.update(b"sem-tabela")
        return
    h.update(str(getattr(tabela, "shape", None)).encode())
    h.update("\x1f".join(map(str, getattr(tabela, "columns", []))).encode())
    with contextlib.suppress(TypeError, ValueError):
        h.update(pd.util.hash_pandas_object(tabela, index=True).to_numpy().tobytes())
