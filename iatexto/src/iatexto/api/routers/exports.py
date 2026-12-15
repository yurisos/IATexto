from __future__ import annotations
import json
from typing import Literal
from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Response, status
from iatexto.api._deps import (
    _http_errors,
    _require_session,
    _require_stage,
    get_store,
)
from iatexto.api.internal import project_log
from iatexto.api.internal.exports import _safe_export_name
from iatexto.api.internal.package import vistas_exportaveis
from iatexto.api.internal.package_zip import build_export_zip
from iatexto.api.internal.project_zip import ProjectPackageError, build_project_zip
from iatexto.api.internal.report import render_report_html
from iatexto.api.internal.store import InMemoryJobStore, JobSession
from iatexto.api.mapping import frontend_state_to_config
from iatexto.api.schemas import exportable_state
from iatexto.i18n import error_detail, tr

# Router de exports - relatório metodológico, pacote de resultados e config.


router = APIRouter(prefix="/api")


# Retorna o estado do wizard e o IATextoConfig efetivo resultante.
#
# Envolto em um envelope de metadados que distingue o que o usuário
# escolheu explicitamente no wizard dos defaults que o backend
# preencheu: a maioria dos campos são defaults pydantic sobre os quais o
# wizard não pergunta.
#
# Formato da resposta::
#
#     {
#       "_metadata": {
#         "format_version": 2,
#         "note": "...",
#         "iatexto_version": "...",
#       },
#       "wizard_state": <dict FrontendState — o que você escolheu>,
#       "effective_config": <IATextoConfig completo — o que roda>,
#     }
@router.get("/jobs/{job_id}/export/config")
def export_config(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> dict:
    from iatexto import __version__ as iatexto_version

    session = _require_session(job_id, store)
    cfg = frontend_state_to_config(session.state)
    return {
        "_metadata": {
            "format_version": 2,
            "iatexto_version": iatexto_version,
        },
        "wizard_state": exportable_state(session.state),
        "effective_config": cfg.model_dump(),
    }


# Relatório metodológico (HTML autocontido, sem viz) — descreve os
# procedimentos adotados em cada etapa para fins de replicação e de
# seção de método, e fecha com uma síntese por tópico (vocabulário,
# variáveis associadas e os ``texts_limit`` textos mais característicos;
# ``0`` omite os textos). Guardado por "model" porque a seção de modelagem
# lê a solução de tópicos (via ``extract_topics``); todas as etapas
# anteriores já completaram nesse ponto.
@router.get(
    "/jobs/{job_id}/export/report.html",
    response_class=Response,
    responses={200: {"content": {"text/html": {}}}},
)
def export_report_html(
    job_id: str,
    texts_limit: int = Query(20, ge=0, le=100),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with project_log.acao_do_projeto(session), _http_errors(runtime=status.HTTP_409_CONFLICT):
        html = render_report_html(session, texts_limit=texts_limit, lang=accept_language)
        project_log.registrar_evento("export.report", "ok", texts_limit=texts_limit)
    return Response(
        content=html.encode("utf-8"),
        media_type="text/html; charset=utf-8",
        headers=_anexo(session, accept_language, "report", "html"),
    )


# Uma lista de formatos da querystring sem o marcador ``none`` (lista vazia
# não chega pela querystring).
def _sem_none(valores: list[str]) -> tuple[str, ...]:
    return tuple(v for v in valores if v != "none")


# Pacote de resultados (.zip) — viewer standalone autocontido (JS/CSS/
# dados embutidos, sem servidor) + relatório metodológico + tabelas CSV.
# Ver ``api/internal/package_zip.py`` para o formato do pacote.
#
# ``topics`` repetido na querystring (``?topics=0&topics=3``) seleciona um
# subconjunto — omitido, inclui todos os tópicos classificados. O relatório
# metodológico não é mais opcional: entra sempre (é barato de gerar, não
# depende de viz). Cada item tem a sua lista de formatos, repetida na
# querystring (``table_formats=xlsx&table_formats=csv``); a lista com o
# único valor ``none`` tira o item do pacote.
#
# O POST leva no corpo os filtros de visualização das redes
# (``network_filters``), que moram no ``localStorage`` do app e não na
# pasta do projeto: sem eles, o viewer mostraria as redes sem o recorte
# que estava na tela. O GET segue valendo, sem filtros.
@router.get(
    "/jobs/{job_id}/export/package.zip",
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}}},
)
@router.post(
    "/jobs/{job_id}/export/package.zip",
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}}},
)
def export_package_zip(
    job_id: str,
    include_texts: bool = Query(False),
    texts_limit: int = Query(100, ge=1, le=1000),
    report_texts_limit: int = Query(20, ge=0, le=100),
    iramuteq_texts: list[Literal["bruto", "processado", "none"]] = Query(["bruto"]),
    table_formats: list[Literal["xlsx", "csv", "none"]] = Query(["xlsx", "csv"]),
    include_viewer: bool = Query(True),
    view_data_formats: list[Literal["json", "csv", "none"]] = Query(["none"]),
    document_formats: list[Literal["html", "iramuteq", "iramuteqProcessado", "none"]] = Query(
        ["none"]
    ),
    topics: list[int] | None = Query(None),
    views: list[str] | None = Query(None),
    network_filters: dict[str, str] | None = Body(None, embed=True),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with (
        project_log.acao_do_projeto(session),
        _http_errors(runtime=status.HTTP_503_SERVICE_UNAVAILABLE),
    ):
        zip_bytes = build_export_zip(
            session,
            include_texts=include_texts,
            texts_limit=texts_limit,
            report_texts_limit=report_texts_limit,
            iramuteq_textos=_sem_none(iramuteq_texts),
            table_formats=_sem_none(table_formats),
            include_viewer=include_viewer,
            view_data_formats=_sem_none(view_data_formats),
            document_formats=_sem_none(document_formats),
            topics=topics,
            lang=accept_language,
            filtros_das_redes=network_filters,
            vistas=[v for v in views if v != "none"] if views is not None else None,
        )
        project_log.registrar_evento(
            "export.package",
            "ok",
            topics=len(topics) if topics else None,
            include_texts=include_texts,
            size_bytes=len(zip_bytes),
        )
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers=_anexo(session, accept_language, "results", "zip"),
    )


# Vistas da Etapa 08 que o pacote consegue exportar agora (ids das abas do
# front): a lista do popover do pacote sai do mesmo critério que a montagem
# dele (``vistas_exportaveis``).
@router.get("/jobs/{job_id}/export/views")
def export_views(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> dict:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(runtime=status.HTTP_503_SERVICE_UNAVAILABLE):
        return {"views": vistas_exportaveis(session)}


# Pacote de projeto (.zip) — o formato para levar a análise a outra
# máquina e continuar trabalhando nela. Ver
# ``api/internal/project_zip.py`` para o conteúdo.
#
# Não é guardado por stage nenhum, ao contrário do pacote de resultados:
# exportar um projeto ainda em configuração é caso de uso legítimo (é
# como se leva um corpus já preparado para outro computador). O único
# requisito é haver corpus enviado, e a ausência dele vira 409.
@router.get(
    "/jobs/{job_id}/export/project.zip",
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}}},
)
def export_project_zip(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    session = _require_session(job_id, store)
    with project_log.acao_do_projeto(session):
        try:
            zip_bytes = build_project_zip(session)
        except ProjectPackageError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail=error_detail(exc)
            ) from exc
        project_log.registrar_evento("export.project", "ok", size_bytes=len(zip_bytes))
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers=_anexo(session, accept_language, "project", "zip"),
    )


# Cabeçalho de download com o nome de arquivo no idioma do usuário
# (``tipo`` é a chave de ``exports:files``).
def _anexo(session: JobSession, lang: str | None, tipo: str, extensao: str) -> dict[str, str]:
    nome = _safe_export_name(session.name, tr(lang, f"exports:files.{tipo}"), extensao)
    return {"Content-Disposition": f'attachment; filename="{nome}"'}


# Reexporta sob um nome mais específico para testes que querem
# evitar o encoding json em assertions.
def serialize_config_payload(session: JobSession) -> str:
    return json.dumps(
        frontend_state_to_config(session.state).model_dump(),
        default=str,
        ensure_ascii=False,
        indent=2,
    )
