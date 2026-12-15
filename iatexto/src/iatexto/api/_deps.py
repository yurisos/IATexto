from __future__ import annotations
from collections.abc import Iterator
from contextlib import contextmanager
from fastapi import HTTPException, status
from iatexto.api.internal.store import InMemoryJobStore, JobSession, get_default_store
from iatexto.api.internal.tasks import _try_lazy_load
from iatexto.i18n import coded_message, error_detail

# Dependencias e helpers compartilhados pelos routers da API.
#
# Centraliza a resolucao do JobStore, o lookup de sessao, o guard de
# stage e a traducao de excecoes de dominio em HTTPException. Extraido
# de ``routes.py`` na divisao em ``iatexto.api.routers.*``.


# Dependência padrão do store. Testes sobrescrevem isso com sua
# própria instância de TTL curto via ``app.dependency_overrides``.
def get_store() -> InMemoryJobStore:
    return get_default_store()


def _require_session(job_id: str, store: InMemoryJobStore) -> JobSession:
    session = store.get(job_id)
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=coded_message("projectNotFound", id=job_id),
        )
    return session


# Reidrata do disco o pipeline da sessão quando ele não está na memória
# (backend reiniciado, sessão descartada por inatividade). Rotas que
# leem o contexto sem passar por ``_require_iatexto`` viam ``None`` e
# respondiam "corpus não carregado" com o corpus e os artefatos
# intactos em disco. Restaurar é barato (só lê manifestos; os valores
# saem do disco sob demanda) e acontece uma vez por sessão.
def _com_pipeline(session: JobSession) -> JobSession:
    if session.orchestrator is None:
        _try_lazy_load(session)
    return session


# Garante que ``stage`` já completou na sessão; senão 409. Centraliza o
# guard que todo endpoint de resultado repetia. A mensagem vem de
# ``errors.json`` (código ``stageNotRun``, com o id do stage). Quem exige
# uma etapa vai ler o que ela produziu, então o pipeline é reidratado.
def _require_stage(session: JobSession, stage: str) -> None:
    if stage not in session.completed_stages:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=coded_message("stageNotRun", stage=stage),
        )
    _com_pipeline(session)


# Traduz as exceções de domínio dos extratores em ``HTTPException``.
#
# Os extratores sinalizam "não dá pra produzir o resultado" via
# ``RuntimeError`` (→ 400 por padrão; 409 quando é conflito de estado),
# "recurso inexistente" via ``KeyError`` (→ 404) e entrada inválida via
# ``ValueError``. Cada endpoint opta apenas pelos códigos que sempre
# mapeou — exceções de tipo não habilitado sobem intactas (viram 500),
# preservando o comportamento anterior de cada rota.
@contextmanager
def _http_errors(
    *,
    runtime: int = status.HTTP_400_BAD_REQUEST,
    key_error: int | None = None,
    value_error: int | None = None,
) -> Iterator[None]:
    try:
        yield
    except KeyError as exc:
        if key_error is None:
            raise
        raise HTTPException(status_code=key_error, detail=error_detail(exc)) from exc
    except ValueError as exc:
        if value_error is None:
            raise
        raise HTTPException(status_code=value_error, detail=error_detail(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=runtime, detail=error_detail(exc)) from exc


__all__ = ["_com_pipeline", "_http_errors", "_require_session", "_require_stage", "get_store"]
