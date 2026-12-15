from __future__ import annotations
from iatexto.api._deps import get_store
from iatexto.api.internal.exports import (
    _build_classified_dataframe,
    _build_iramuteq_corpus,
)
from iatexto.api.routers import router
from iatexto.api.routers.exports import serialize_config_payload

# Shim de compatibilidade - a superficie de rotas foi dividida em
# ``iatexto.api.routers.*`` (um APIRouter por dominio), os helpers de
# dependencia em ``iatexto.api._deps`` e os builders de export em
# ``iatexto.api.internal.exports``. Este modulo re-exporta os nomes
# publicos historicos para que ``app.py`` e a suite de testes continuem
# importando de ``iatexto.api.routes`` sem alteracao.


__all__ = [
    "_build_classified_dataframe",
    "_build_iramuteq_corpus",
    "get_store",
    "router",
    "serialize_config_payload",
]
