from __future__ import annotations
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from iatexto.api._deps import _require_session, get_store
from iatexto.api.internal.network_layouts import (
    apagar_vistas_da_rede,
    escopo_valido,
    gravar_vista,
    ler_vista,
    prefixo_de_rede_valido,
)
from iatexto.api.internal.results import apagar_resultados_da_rede
from iatexto.api.internal.store import InMemoryJobStore
from iatexto.i18n import coded_message

# Vista das redes da Etapa 08 (Resultados) (disposição, nomes de comunidade, física) —
# ver ``internal/network_layouts.py`` para o formato e o porquê.
#
# A leitura é por rede, sob demanda: um projeto com muitos tópicos tem uma
# rede por tópico, e ler todas ao abrir o projeto pagaria por redes que o
# usuário nem vai abrir. A escrita junta várias redes num PATCH só, porque
# o front acumula as mudanças e grava em lote a cada ~10 s.

router = APIRouter(prefix="/api")

# Teto de redes por PATCH. O lote normal tem uma ou duas; o teto só barra
# um corpo absurdo.
_MAX_ESCOPOS_POR_LOTE = 64


# Lote de vistas: para cada rede alterada, a vista inteira dela.
class NetworkViewsPatch(BaseModel):
    escopos: dict[str, dict[str, Any]] = Field(default_factory=dict)


# Recusa escopo que não pode virar nome de arquivo.
def _exigir_escopo(escopo: str) -> None:
    if not escopo_valido(escopo):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=coded_message("networkLayoutInvalidScope", scope=escopo),
        )


# Vista salva de uma rede: ``layouts``, ``rotulos``, ``fisica`` e ``config``.
@router.get("/jobs/{job_id}/network-views/{escopo}")
def get_network_view(
    job_id: str, escopo: str, store: InMemoryJobStore = Depends(get_store)
) -> dict[str, object]:
    session = _require_session(job_id, store)
    _exigir_escopo(escopo)
    return ler_vista(session.folder.root, escopo)


# Substitui a vista das redes do lote. Não invalida nada: é vista, não
# análise.
@router.patch("/jobs/{job_id}/network-views", status_code=status.HTTP_204_NO_CONTENT)
def patch_network_views(
    job_id: str, body: NetworkViewsPatch, store: InMemoryJobStore = Depends(get_store)
) -> Response:
    session = _require_session(job_id, store)
    if len(body.escopos) > _MAX_ESCOPOS_POR_LOTE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=coded_message("networkLayoutBatchTooLarge", max=_MAX_ESCOPOS_POR_LOTE),
        )
    for escopo in body.escopos:
        _exigir_escopo(escopo)
    for escopo, vista in body.escopos.items():
        gravar_vista(session.folder.root, escopo, vista)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# Exclusão de uma rede de palavras (o "Excluir rede" do popover): apaga as
# vistas e a física dela e os resultados gravados. ``prefixo`` é
# ``corpus.r<id>`` ou ``topico.r<id>``.
@router.delete("/jobs/{job_id}/word-networks/{prefixo}", status_code=status.HTTP_204_NO_CONTENT)
def delete_word_network(
    job_id: str, prefixo: str, store: InMemoryJobStore = Depends(get_store)
) -> Response:
    session = _require_session(job_id, store)
    if not prefixo_de_rede_valido(prefixo):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=coded_message("networkLayoutInvalidScope", scope=prefixo),
        )
    apagar_vistas_da_rede(session.folder.root, prefixo)
    apagar_resultados_da_rede(session, prefixo)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
