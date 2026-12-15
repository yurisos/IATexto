from __future__ import annotations
from typing import Literal
from fastapi import (
    APIRouter,
    Depends,
    Form,
    Header,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from fastapi import File as FastApiFile
from iatexto.api._deps import (
    _http_errors,
    _require_session,
    _require_stage,
    get_store,
)
from iatexto.api.internal import project_log
from iatexto.api.internal.coherence import (
    clear_coherence,
    delete_external,
    get_external,
    import_external,
    list_external,
    preview_external,
    read_coherence,
    run_coherence,
    source_name,
)
from iatexto.api.internal.coherence_curve import (
    clear_curve,
    read_curve,
    remove_curve_source,
    run_curve_point,
)
from iatexto.api.internal.exports import _safe_export_name
from iatexto.api.internal.external_sets import fonte_do_id
from iatexto.api.internal.store import InMemoryJobStore
from iatexto.api.internal.vocabulary_export import vocabularios_zip
from iatexto.api.schemas import (
    CoherenceCurveRequest,
    CoherenceCurveState,
    CoherenceRunRequest,
    CoherenceState,
    ExternalSetDeleted,
    ExternalSetPreview,
    ExternalTopicSetSummary,
)
from iatexto.i18n import coded_message

# Router da avaliação de coerência dos tópicos.
#
# ``scope`` escolhe qual das duas matrizes a chamada endereça:
# ``initial`` é a da Etapa 06 (o modelo que a modelagem produziu) e
# ``final`` a da Etapa 08 (o modelo depois do refinamento). Mesmas
# rotas, mesmos schemas, snapshots separados.
#
# Síncrono de propósito, como os demais cálculos sob demanda do app
# (``/refine/*``, ``/results/*``): uma rodada avalia uma fonte sob uma
# métrica e custa segundos. Como o resultado é gravado em disco antes de
# a resposta sair, sair da tela no meio não perde a rodada.
#
# ``/coherence/external`` cuida dos conjuntos de tópicos externos: um
# registro por projeto, comum aos dois escopos. Arquivo que não se deixa
# ler é 400, conjunto inexistente 404, falta de modelo ou de
# pré-processador para projetar 409.


router = APIRouter(prefix="/api")

# Teto do arquivo de tópicos externos. Um ``chisqtable.csv`` real tem
# dezenas de KB; o teto só barra o arquivo errado.
_MAX_BYTES_EXTERNO = 10 * 1024 * 1024


# Matriz acumulada fonte x metrica e a leitura do modelo atual. Devolve estado vazio quando nada foi avaliado ainda.
@router.get("/jobs/{job_id}/coherence", response_model=CoherenceState)
def get_coherence(
    job_id: str,
    scope: Literal["initial", "final"] = Query("initial"),
    store: InMemoryJobStore = Depends(get_store),
) -> CoherenceState:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(runtime=status.HTTP_409_CONFLICT):
        return read_coherence(session, scope)


# Avalia uma célula da matriz. 409 quando a modelagem não rodou ou
# quando a fonte pedida não tem tópicos avaliáveis; 404 quando a fonte é
# um conjunto externo que não existe mais.
@router.post("/jobs/{job_id}/coherence", response_model=CoherenceState)
def post_coherence(
    job_id: str,
    body: CoherenceRunRequest,
    store: InMemoryJobStore = Depends(get_store),
) -> CoherenceState:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with (
        project_log.acao_do_projeto(session),
        _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            value_error=status.HTTP_409_CONFLICT,
            key_error=status.HTTP_404_NOT_FOUND,
        ),
    ):
        estado = run_coherence(
            session, body.fonte, body.metrica, body.top_n, body.janela, body.scope
        )
        project_log.registrar_evento(
            "coherence.run",
            "ok",
            etapa="model",
            source=source_name(session, body.fonte),
            metric=body.metrica,
            scope=body.scope,
        )
        return estado


# Descarta a matriz acumulada.
@router.delete("/jobs/{job_id}/coherence", response_model=CoherenceState)
def delete_coherence(
    job_id: str,
    scope: Literal["initial", "final"] = Query("initial"),
    store: InMemoryJobStore = Depends(get_store),
) -> CoherenceState:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with project_log.acao_do_projeto(session), _http_errors(runtime=status.HTTP_409_CONFLICT):
        estado = clear_coherence(session, scope)
        project_log.registrar_evento("coherence.cleared", etapa="model", scope=scope)
        return estado


# Bytes do arquivo enviado, dentro do teto.
def _ler_arquivo(file: UploadFile) -> bytes:
    bruto = file.file.read(_MAX_BYTES_EXTERNO + 1)
    if len(bruto) > _MAX_BYTES_EXTERNO:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=coded_message("externalFileTooLarge", mb=_MAX_BYTES_EXTERNO // (1024 * 1024)),
        )
    return bruto


# Erros das rotas de conjuntos externos.
def _erros_externos():
    return _http_errors(
        runtime=status.HTTP_409_CONFLICT,
        value_error=status.HTTP_400_BAD_REQUEST,
        key_error=status.HTTP_404_NOT_FOUND,
    )


# Lê e projeta um arquivo sem gravar nada: a prévia do modal. ``formato``
# corrige a detecção automática.
@router.post("/jobs/{job_id}/coherence/external/preview", response_model=ExternalSetPreview)
def post_external_preview(
    job_id: str,
    file: UploadFile = FastApiFile(...),
    formato: str | None = Form(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> ExternalSetPreview:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    conteudo = _ler_arquivo(file)
    with _erros_externos():
        previa = preview_external(session, conteudo, file.filename or "", formato or None)
    return ExternalSetPreview.model_validate(previa)


# Importa um arquivo como conjunto externo. Não dispara avaliação.
@router.post("/jobs/{job_id}/coherence/external", response_model=ExternalTopicSetSummary)
def post_external(
    job_id: str,
    file: UploadFile = FastApiFile(...),
    nome: str | None = Form(default=None),
    formato: str | None = Form(default=None),
    aproveitamento: float | None = Form(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> ExternalTopicSetSummary:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    conteudo = _ler_arquivo(file)
    with project_log.acao_do_projeto(session), _erros_externos():
        resumo = import_external(
            session,
            conteudo,
            file.filename or "",
            nome=nome,
            formato=formato or None,
            aproveitamento=aproveitamento,
        )
        project_log.registrar_evento(
            "coherence.external.imported",
            "ok",
            etapa="model",
            name=resumo["nome"],
            format=resumo["formato"],
            topics=resumo["n_topicos"],
        )
    return ExternalTopicSetSummary.model_validate(resumo)


# Conjuntos externos do projeto, com a cobertura da projeção de agora.
@router.get("/jobs/{job_id}/coherence/external", response_model=list[ExternalTopicSetSummary])
def get_external_sets(
    job_id: str, store: InMemoryJobStore = Depends(get_store)
) -> list[ExternalTopicSetSummary]:
    session = _require_session(job_id, store)
    with _erros_externos():
        return [ExternalTopicSetSummary.model_validate(r) for r in list_external(session)]


# Prévia de um conjunto salvo, com a projeção recalculada.
@router.get("/jobs/{job_id}/coherence/external/{ext_id}", response_model=ExternalSetPreview)
def get_external_set(
    job_id: str, ext_id: str, store: InMemoryJobStore = Depends(get_store)
) -> ExternalSetPreview:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _erros_externos():
        return ExternalSetPreview.model_validate(get_external(session, ext_id))


# Apaga um conjunto e as rodadas e os pontos dele nas duas matrizes e
# nas duas curvas.
@router.delete("/jobs/{job_id}/coherence/external/{ext_id}", response_model=ExternalSetDeleted)
def delete_external_set(
    job_id: str, ext_id: str, store: InMemoryJobStore = Depends(get_store)
) -> ExternalSetDeleted:
    session = _require_session(job_id, store)
    with project_log.acao_do_projeto(session), _erros_externos():
        dados = delete_external(session, ext_id)
        remove_curve_source(session, fonte_do_id(ext_id))
        project_log.registrar_evento(
            "coherence.external.deleted", "ok", etapa="model", name=dados["nome"]
        )
        return ExternalSetDeleted(
            conjuntos=[ExternalTopicSetSummary.model_validate(r) for r in list_external(session)],
            initial=read_coherence(session, "initial"),
            final=read_coherence(session, "final"),
            curva_initial=read_curve(session, "initial"),
            curva_final=read_curve(session, "final"),
        )


# Curva por N de um escopo.
@router.get("/jobs/{job_id}/coherence/curve", response_model=CoherenceCurveState)
def get_curve(
    job_id: str,
    scope: Literal["initial", "final"] = Query("initial"),
    store: InMemoryJobStore = Depends(get_store),
) -> CoherenceCurveState:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(runtime=status.HTTP_409_CONFLICT):
        return read_curve(session, scope)


# Mede um ponto da curva: uma fonte, uma métrica, um N.
@router.post("/jobs/{job_id}/coherence/curve", response_model=CoherenceCurveState)
def post_curve(
    job_id: str, body: CoherenceCurveRequest, store: InMemoryJobStore = Depends(get_store)
) -> CoherenceCurveState:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with (
        project_log.acao_do_projeto(session),
        _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            value_error=status.HTTP_409_CONFLICT,
            key_error=status.HTTP_404_NOT_FOUND,
        ),
    ):
        estado = run_curve_point(
            session, body.fonte, body.metrica, body.top_n, body.janela, body.scope
        )
        if estado.aviso is None:
            project_log.registrar_evento(
                "coherence.curve",
                "ok",
                etapa="model",
                source=source_name(session, body.fonte),
                metric=body.metrica,
                n=body.top_n,
                scope=body.scope,
            )
        return estado


# Limpa a curva de uma janela (todas, sem ``janela``), ou só a coluna de um
# N efetivo (``n``).
@router.delete("/jobs/{job_id}/coherence/curve", response_model=CoherenceCurveState)
def delete_curve(
    job_id: str,
    scope: Literal["initial", "final"] = Query("initial"),
    n: int | None = Query(default=None, ge=2, le=30),
    janela: int | None = Query(default=None, ge=0, le=200),
    store: InMemoryJobStore = Depends(get_store),
) -> CoherenceCurveState:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with project_log.acao_do_projeto(session), _http_errors(runtime=status.HTTP_409_CONFLICT):
        estado = clear_curve(session, scope, n, janela)
        if n is None:
            project_log.registrar_evento("coherence.curveCleared", etapa="model", scope=scope)
        return estado


# Listas de termos dos tópicos, um CSV por vocabulário (inclusive o
# C-TF-IDF do BERTopic) num .zip, no formato que a importação de tópicos
# externos lê.
@router.get(
    "/jobs/{job_id}/coherence/vocabularies.zip",
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}}},
)
def export_vocabularies(
    job_id: str,
    scope: Literal["initial", "final"] = Query("initial"),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(runtime=status.HTTP_409_CONFLICT):
        tipo, conteudo = vocabularios_zip(session, scope, accept_language)
    nome = _safe_export_name(session.name, tipo, "zip")
    return Response(
        content=conteudo,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{nome}"'},
    )
