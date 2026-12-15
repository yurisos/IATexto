from __future__ import annotations
import os
import threading
import time
from typing import Any
import numpy as np
from umap import UMAP
from iatexto._logging import get_logger
from iatexto.config.components.embeddings import UMAPConfig

# Aquecimento do UMAP ao subir o backend.
#
# UMAP e pynndescent são numba: cada função é compilada na primeira
# chamada do processo, e o cache em disco quase não ajuda. Sem
# aquecimento, o primeiro UMAP real (Etapa 05 ou mapa 2D/3D) paga ~1 min
# de compilação além do próprio cálculo. Aqui um UMAP minúsculo roda
# numa thread daemon logo que o servidor sobe e deixa tudo compilado.
#
# A receita passa do limiar de 4096 pontos (acima dele o UMAP usa o
# pynndescent) e faz ``transform`` para compilar também a projeção de
# pontos novos. A métrica e a vizinhança seguem o ``UMAPConfig``
# porque o numba compila por métrica. O UMAP converte toda entrada para
# ``float32``, então o tipo dos vetores de cada backend não importa.
# Não muda a reprodutibilidade: cada ``UMAP`` tem gerador próprio.
#
# Liga e desliga pela env ``IATEXTO_AQUECER_UMAP`` (padrão ligado), que
# o Electron preenche a partir das Configurações.

N_PONTOS = 4200
N_DIMENSOES = 8
N_TRANSFORM = 200

log = get_logger("iatexto.umap")

_lock = threading.Lock()
_iniciado = False
_estado: dict[str, Any] = {"status": None, "seconds": None}
_estado_relatado = False


# Lê a env; só ``0``, ``false``, ``no`` e ``off`` desligam.
def aquecimento_ligado() -> bool:
    valor = os.environ.get("IATEXTO_AQUECER_UMAP", "1").strip().lower()
    return valor not in {"0", "false", "no", "off"}


# Dispara o aquecimento numa thread daemon, uma vez por processo, e marca
# o estado (desligado também, para o registro do projeto dizer por que a
# primeira redução demorou). Devolve a thread criada, ou ``None`` se
# desligado ou já disparado.
def aquecer_umap_em_segundo_plano() -> threading.Thread | None:
    global _iniciado
    with _lock:
        if _iniciado:
            return None
        _iniciado = True
        _estado["status"] = "running" if aquecimento_ligado() else "off"
        if _estado["status"] == "off":
            return None
    thread = threading.Thread(target=_aquecer_com_log, name="aquecer-umap", daemon=True)
    thread.start()
    return thread


# Roda o aquecimento e registra o tempo; uma falha só vai para o log,
# nunca derruba o servidor (o UMAP real compila do mesmo jeito).
def _aquecer_com_log() -> None:
    inicio = time.time()
    try:
        _aquecer()
    except Exception as exc:
        _estado["status"] = "failed"
        print(f"[umap] aquecimento falhou: {exc!r}", flush=True)
        log.warning("aquecimento do UMAP falhou", exc_info=True)
        return
    segundos = round(time.time() - inicio, 1)
    _estado.update(status="ready", seconds=segundos)
    print(f"[umap] aquecido em {segundos:.1f}s", flush=True)


# Estado do aquecimento para o registro do projeto, só na primeira
# consulta do processo: é a primeira redução que ganha ou perde com ele;
# depois disso o UMAP já está compilado de qualquer jeito. ``None`` quando
# já relatado ou quando o servidor não subiu (uso do pacote fora da API).
def estado_para_o_registro() -> dict[str, Any] | None:
    global _estado_relatado
    with _lock:
        if _estado_relatado:
            return None
        _estado_relatado = True
        if _estado["status"] is None:
            return None
        return dict(_estado)


# UMAP pequeno com poucas épocas: compila fit, busca de vizinhos e
# transform sem gastar tempo no layout.
def _aquecer() -> None:
    padrao = UMAPConfig()
    dados = np.random.default_rng(0).random((N_PONTOS, N_DIMENSOES), dtype=np.float32)
    modelo = UMAP(
        metric=padrao.metric,
        n_neighbors=padrao.n_neighbors,
        min_dist=padrao.min_dist,
        random_state=padrao.random_state,
        n_components=5,
        n_epochs=5,
    )
    modelo.fit_transform(dados)
    modelo.transform(dados[:N_TRANSFORM])


__all__ = ["aquecer_umap_em_segundo_plano", "aquecimento_ligado", "estado_para_o_registro"]
