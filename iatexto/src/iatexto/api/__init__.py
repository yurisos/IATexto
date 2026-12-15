from __future__ import annotations
from iatexto.api.app import create_app
from iatexto.api.internal.store import JobSession, JobStatus, JobStore, get_default_store
from iatexto.api.mapping import frontend_state_to_config

# Camada HTTP do IATexto.
#
# Subpacote opcional. Instale com::
#
#     pip install "iatexto[api]"
#
# Rode o servidor de desenvolvimento::
#
#     iatexto-api  # entry point declarado em pyproject.toml
#
# Ou programaticamente::
#
#     from iatexto.api import create_app
#     import uvicorn
#     uvicorn.run(create_app(), host="0.0.0.0", port=8000)
#
# A API expõe uma superfície orientada a job que embrulha o DAG do
# pipeline: um cliente cria um job, faz upload de um corpus, dispara o
# pipeline assincronamente e faz polling pelos resultados.


__all__ = [
    "JobSession",
    "JobStatus",
    "JobStore",
    "create_app",
    "frontend_state_to_config",
    "get_default_store",
]
