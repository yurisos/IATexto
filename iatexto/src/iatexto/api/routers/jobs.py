from __future__ import annotations
import time
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Header,
    HTTPException,
    UploadFile,
    status,
)
from fastapi import File as FastApiFile
from iatexto._logging import get_logger
from iatexto.api._deps import _require_session, get_store
from iatexto.api.internal import project_log, refine_journal
from iatexto.api.internal.defasagem import compute_invalidation_anchor
from iatexto.api.internal.metadata_labels import rotulos_do_wizard
from iatexto.api.internal.project_zip import ProjectPackageError, import_project_zip
from iatexto.api.internal.store import InMemoryJobStore, JobSession
from iatexto.api.internal.tasks import (
    PIPELINE_STAGE_ORDER,
    _invalidate_from,
    completar_retratos,
    discard_cached_report,
    discard_persisted_pipeline,
    etapas_executadas,
    execute_load,
    execute_load_registrado,
    execute_run,
    reavaliar_defasagem,
)
from iatexto.api.schemas import (
    CorpusUploadResponse,
    CreateJobRequest,
    FrontendState,
    JobInfo,
    ProjectDetailsRequest,
    ProjectImportResponse,
    RunProgress,
    RunStageRequest,
    RunStageResponse,
    RunStatusResponse,
    TopicStatsSummary,
    UpdateStateRequest,
)
from iatexto.datas import detectar_formato
from iatexto.exceptions import IATextoError
from iatexto.i18n import coded_message, error_detail, tr

# Router de jobs - CRUD, estado do wizard, upload de corpus e execucao.


log = get_logger(__name__)
router = APIRouter(prefix="/api")


# Extensões de upload aceitas — manter alinhado com iatexto.dados.loaders.
ACCEPTED_EXTENSIONS = {".txt", ".csv", ".xlsx", ".xls", ".json", ".docx"}


# Aloca uma nova sessão. O frontend chama isso quando o usuário
# clica em ``+ Novo projeto`` no wizard.
@router.post("/jobs", response_model=JobInfo, status_code=status.HTTP_201_CREATED)
def create_job(body: CreateJobRequest, store: InMemoryJobStore = Depends(get_store)) -> JobInfo:
    session = store.create(name=_nome_valido(body.name, store), state=body.state)
    return _job_to_info(session, store)


# Nome digitado pela pessoa, sem espaços nas pontas. Vazio é 422; em uso
# por outro projeto (arquivados inclusive) é 409. O diálogo do front já
# confere os dois, mas a palavra final é daqui.
def _nome_valido(nome: str, store: InMemoryJobStore, exceto: str | None = None) -> str:
    nome = nome.strip()
    if not nome:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=coded_message("projectNameEmpty"),
        )
    if store.workspace.name_taken(nome, exceto=exceto):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=coded_message("projectNameTaken", name=nome),
        )
    return nome


# Lista cada sessão ativa, mais nova primeiro.
@router.get("/jobs", response_model=list[JobInfo])
def list_jobs(store: InMemoryJobStore = Depends(get_store)) -> list[JobInfo]:
    return [_job_to_info(s, store) for s in store.list()]


@router.get("/jobs/{job_id}", response_model=JobInfo)
def get_job(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> JobInfo:
    session = _require_session(job_id, store)
    return _job_to_info(session, store)


# Renomeia o projeto.
#
# Escreve só ``meta.json``: o nome não alimenta
# ``frontend_state_to_config``, então nada de invalidar stage nenhum
# aqui. É o caminho que o ``PATCH /state`` não podia ser — aquele existe
# para mudanças de configuração e pesa reavaliação do pipeline.
@router.patch("/jobs/{job_id}", response_model=JobInfo)
def update_details(
    job_id: str,
    body: ProjectDetailsRequest,
    store: InMemoryJobStore = Depends(get_store),
) -> JobInfo:
    session = _require_session(job_id, store)
    nome = _nome_valido(body.name, store, exceto=job_id)
    with session.lock:
        session.name = nome
    store.write_meta(session, name=nome)
    return _job_to_info(session, store)


# Duplica um projeto na mesma máquina — cópia completa da pasta (corpus,
# configuração, artefatos do pipeline, modelo, diário de refino) sob um
# job_id novo.
#
# Ao contrário do pacote de projeto (``export/project.zip`` +
# ``/jobs/import``), que é leve de propósito para atravessar máquinas, a
# duplicação é local e completa: o ponto é testar outra fusão de tópicos
# ou outro threshold de outliers sem perder o resultado atual, então o
# modelo treinado precisa vir junto — reprocessar do zero aqui derrotaria
# o propósito.
@router.post(
    "/jobs/{job_id}/duplicate", response_model=JobInfo, status_code=status.HTTP_201_CREATED
)
def duplicate_job(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> JobInfo:
    session = _require_session(job_id, store)
    duplicado = store.duplicate(session, lang=accept_language)
    return _job_to_info(duplicado, store)


# Põe o projeto de lado — some da grade padrão da tela de projetos, mas
# continua em disco e totalmente funcional. Puro bookkeeping de UI,
# gravado só em ``meta.json``: nenhum stage é tocado.
@router.post("/jobs/{job_id}/archive", response_model=JobInfo)
def archive_job(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> JobInfo:
    session = _require_session(job_id, store)
    with session.lock:
        session.archived = True
    store.write_meta(session, archived=True)
    project_log.registrar_no_projeto(session, "project.archived")
    return _job_to_info(session, store)


# Marca a entrada do usuário no projeto · a data "Aberto" da tela de
# projetos. Rota própria porque toda outra requisição (renomear,
# exportar, arquivar) também passa por ``store.get``, e ``last_accessed``
# não distingue abrir de mexer pela lista.
@router.post("/jobs/{job_id}/opened", response_model=JobInfo)
def mark_opened(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> JobInfo:
    session = _require_session(job_id, store)
    agora = datetime.now(UTC)
    with session.lock:
        session.opened_at = agora
    store.write_meta(session, opened_at=agora.isoformat())
    return _job_to_info(session, store)


@router.post("/jobs/{job_id}/unarchive", response_model=JobInfo)
def unarchive_job(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> JobInfo:
    session = _require_session(job_id, store)
    with session.lock:
        session.archived = False
    store.write_meta(session, archived=False)
    project_log.registrar_no_projeto(session, "project.unarchived")
    return _job_to_info(session, store)


# Libera espaço em disco: apaga os artefatos do pipeline (segmentação,
# pré-processamento, vetorização, embeddings, modelo) mas preserva o
# corpus enviado e a configuração do wizard, então o projeto continua
# reprocessável a partir do zero. Reusa a mesma invalidação de
# ``_invalidate_from`` que já roda em todo PATCH /state relevante e no
# "Re-executar" — aqui só varre da primeira stage em diante.
@router.post("/jobs/{job_id}/free-space", response_model=JobInfo)
def free_space(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> JobInfo:
    session = _require_session(job_id, store)
    antes = getattr(session, "size_bytes", None)
    _invalidate_from(session, PIPELINE_STAGE_ORDER[0])
    depois = getattr(session, "size_bytes", None)
    liberados = antes - depois if antes is not None and depois is not None else None
    project_log.registrar_no_projeto(session, "project.space_freed", "ok", size_bytes=liberados)
    return _job_to_info(session, store)


# Devolve o estado do wizard como está em ``state.json``.
#
# O backend sempre foi a fonte da verdade da configuração, mas não tinha
# como entregá-la: o ``JobInfo`` não carrega ``state``, então o frontend
# dependia do ``localStorage`` e um projeto sem cache local (outra
# máquina, outro navegador, dados limpos) abria com os defaults. O
# estrago vinha no primeiro PATCH, que gravava esses defaults por cima
# da configuração boa e invalidava o pipeline inteiro.
#
# Fora do ``JobInfo`` de propósito: a lista de projetos não precisa do
# state completo de cada um, e embuti-lo lá encareceria ``GET /jobs``
# para todo mundo.
@router.get("/jobs/{job_id}/state", response_model=FrontendState)
def get_job_state(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> FrontendState:
    session = _require_session(job_id, store)
    return session.state


# Cria um projeto a partir de um pacote leve (.zip) exportado em outra
# máquina. Ver ``api/internal/project_zip.py`` para o formato.
#
# O projeto nasce com job_id próprio e ``completed_stages`` vazio — o
# pacote não traz artefatos, e é o ``/run`` seguinte que os reconstrói.
@router.post(
    "/jobs/import", response_model=ProjectImportResponse, status_code=status.HTTP_201_CREATED
)
def import_project(
    file: UploadFile = FastApiFile(...),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> ProjectImportResponse:
    if not (file.filename or "").lower().endswith(".zip"):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=coded_message("importNeedsProjectZip"),
        )
    try:
        resultado = import_project_zip(store.workspace, file.file.read(), lang=accept_language)
    except ProjectPackageError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=error_detail(exc)
        ) from exc
    with project_log.registrando_em(store.workspace.project_path(resultado["job_id"])):
        project_log.registrar_evento(
            "project.imported",
            "ok",
            file=file.filename,
            version=resultado.get("iatexto_version"),
            refine_entries=resultado.get("n_refine_entries"),
        )
    return ProjectImportResponse(**resultado)


# Remove um projeto. Por padrão também apaga a pasta em disco;
# passar ``?delete_files=false`` mantém os dados e apenas descarta
# o cache em memória (útil ao migrar workspaces ou em debug). Pasta que
# não sai do disco (arquivo em uso) é 409, não 404: o front trata 404
# como "já removido" e tirava da lista um projeto que seguia existindo.
@router.delete("/jobs/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_job(
    job_id: str,
    delete_files: bool = True,
    store: InMemoryJobStore = Depends(get_store),
) -> None:
    try:
        apagado = store.delete(job_id, delete_files=delete_files)
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=coded_message("projectDeleteFailed", error=str(exc)),
        ) from exc
    if not apagado:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=coded_message("projectNotFound", id=job_id)
        )


# Substitui o estado do wizard em um job existente.
#
# Chamado pelo workbench React sempre que a config de um step muda
# (com debounce). O novo estado entra em vigor no próximo ``/run`` —
# descartamos o ``IATexto`` cacheado e a lista ``completed`` por
# stage para que a próxima execução do pipeline reconstrua do zero
# com a config fresca (o arquivo de corpus em disco é preservado).
#
# O corpus *não* é re-enviado, então é rápido — apenas estado de
# modelo em memória obsoleto é invalidado.
#
# Detecção de mudança em três camadas:
#
# 1. **No-op** — estado de entrada bate com o disco byte a byte (o
#    frontend remove ``refine``, então re-serializar o mesmo
#    formulário é um no-op real). Curto-circuito: nada escrito,
#    nada invalidado.
#
# 2. **Mudança somente de exibição** — apenas campos que não
#    alimentam :func:`frontend_state_to_config` divergem (atualmente
#    ``lexical`` — seu ``metric``/``topN`` são query parameters de
#    ``GET /results/lexical``, nunca entradas de vectorize/embed/model).
#    O novo estado é persistido (para que a escolha do usuário
#    sobreviva a um reload) mas ``completed_stages`` e o pickle
#    treinado são preservados. Sem esta camada, arrastar o slider
#    de Top-N na Etapa 04 invalidaria o modelo e forçaria um rebuild
#    completo do pipeline — exatamente a surpresa que o usuário
#    reportou.
#
# 3. **Mudança relevante ao pipeline** — qualquer coisa em ``unit`` /
#    ``preproc`` / ``topics`` (os campos que o módulo de mapping lê)
#    diverge. O IATexto cacheado e seu pickle são descartados para
#    que o próximo ``/run`` reconstrua do zero com a config fresca.
@router.patch("/jobs/{job_id}/state", response_model=JobInfo)
def update_state(
    job_id: str,
    body: UpdateStateRequest,
    store: InMemoryJobStore = Depends(get_store),
) -> JobInfo:
    session = _require_session(job_id, store)
    name_changed = body.name is not None and body.name.strip() and body.name.strip() != session.name

    # ``refine`` é estado de UI local do wizard e intencionalmente não
    # persistido; um state.json que ainda carregue um bloco ``refine``
    # não-default marcaria falsamente uma mudança no primeiro PATCH após
    # reabrir o projeto.
    full_state_changed = body.state.model_dump(exclude={"refine"}) != session.state.model_dump(
        exclude={"refine"}
    )

    # Invalidação cirúrgica por seção de state.
    # ``_invalidate_from_changed_sections`` retorna o stage a partir do
    # qual o pipeline ficou stale; ``None`` quando só campos display-only
    # mudaram (refine/lexical/results) e o pipeline permanece válido. Assim
    # um slider da Etapa 05 não apaga load/segment/preprocess/vectorize.
    invalidate_from = compute_invalidation_anchor(body.state, session.state)

    # ``results`` é display-only para o PIPELINE, mas alimenta o
    # relatório HTML cacheado (reportTopN, AFC, rede de tópicos). O mesmo
    # vale para os rótulos das variáveis da Etapa 01, que o relatório
    # escreve. Mudou → descarta o cache para a próxima exportação regenerar.
    # Detectar ANTES do write_state (que sobrescreve session.state).
    results_changed = body.state.model_dump().get("results") != session.state.model_dump().get(
        "results"
    ) or rotulos_do_wizard(body.state) != rotulos_do_wizard(session.state)

    if not full_state_changed and not name_changed:
        return _job_to_info(session, store)
    if name_changed:
        _nome_valido(body.name, store, exceto=job_id)

    # Backstop da corrida PATCH × execute_run: o loop de stages lê
    # ``completed_stages`` fora do lock (segura-lo por minutos durante
    # um fit bloquearia a API inteira). Invalidar por baixo de um run
    # em andamento deixaria artifacts órfãos e ``current_stage``
    # inconsistente. A UI já congela as configs durante o processamento
    # (``.panel--processing``); aqui é a garantia do lado servidor.
    # Mudanças display-only (refine/lexical/results) seguem permitidas.
    if invalidate_from is not None and session.status == "running":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=coded_message("pipelineRunning"),
        )

    with session.lock:
        if name_changed:
            session.name = body.name.strip()
    # O retrato das etapas sem retrato sai do state ANTIGO, que é o que as
    # produziu; por isso vem antes do ``write_state``.
    if invalidate_from is not None:
        completar_retratos(session)
    if full_state_changed:
        store.write_state(session, body.state)
    if invalidate_from == PIPELINE_STAGE_ORDER[0]:
        # Mudança de corpus ou de metadados segue invalidando na hora: o
        # load é refeito inline (~1 s) para que ``textos_df`` continue
        # disponível às prévias das Etapas 02 e 03.
        with session.lock:
            _invalidate_from(session, invalidate_from)
            session.current_stage = None
            session.error = None
            session.status = "complete" if session.has_results() else "created"
        _gravar_etapas(store, session)
        if session.corpus_path is not None:
            try:
                execute_load(session)
            except IATextoError as exc:
                log.warning(
                    "PATCH /state: re-running load after invalidation failed (job %s): %s",
                    session.job_id,
                    exc,
                )
            _gravar_etapas(store, session)
    elif invalidate_from is not None:
        # Das outras seções em diante, só marca: as etapas defasadas saem
        # de ``completed_stages`` mas os artefatos ficam até o próximo
        # ``/run``. Voltar ao valor da última execução as traz de volta.
        reavaliar_defasagem(session)
        _gravar_etapas(store, session)
    elif name_changed:
        store.write_meta(session, name=session.name)
    # Quando houve invalidação de pipeline, ``_invalidate_from`` já
    # descartou o relatório cacheado; aqui cobrimos o caso "só a seção
    # results mudou" (ex.: reportTopN na Etapa 08).
    if results_changed and invalidate_from is None:
        discard_cached_report(session)
    return _job_to_info(session, store)


# Grava em ``meta.json`` as etapas válidas, os retratos e o nome.
def _gravar_etapas(store: InMemoryJobStore, session: JobSession) -> None:
    store.write_meta(
        session,
        completed_stages=list(session.completed_stages),
        estado_executado=dict(session.estado_executado),
        name=session.name,
    )


# Recebe o arquivo de corpus, persiste-o sob o diretório scratch
# do job e roda :func:`execute_load` sincronamente. O carregamento é
# rápido (~1s) e a resposta carrega os metadados de coluna que o
# wizard precisa para popular a Etapa 01 — então bloquear é a
# decisão certa aqui.
@router.post("/jobs/{job_id}/corpus", response_model=CorpusUploadResponse)
def upload_corpus(
    job_id: str,
    file: UploadFile = FastApiFile(...),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> CorpusUploadResponse:
    session = _require_session(job_id, store)

    suffix = _validate_extension(file.filename or "uploaded")

    # Faz stream dos chunks pelo helper de workspace para que os bytes
    # nunca passem por memória inteira e o arquivo de corpus anterior
    # (se houver) seja substituído atomicamente dentro de ``corpus/``.
    def _chunks() -> Iterable[bytes]:
        while chunk := file.file.read(1024 * 1024):
            yield chunk

    store.workspace.save_uploaded_corpus(session.folder, _chunks(), suffix)
    _zerar_pipeline(store, session)
    session.state.corpus.no_code_name = tr(accept_language, "preparation:corpus.noCode")

    try:
        execute_load_registrado(session)
    except IATextoError as exc:
        log.warning("job %s: load failed: %s", job_id, exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=error_detail(exc),
        ) from exc

    with project_log.acao_do_projeto(session):
        return _resposta_do_upload(session)


# Resumo do corpus recém-carregado para o wizard. Roda dentro do registro
# do projeto: uma falha aqui, depois da etapa concluída, também aparece
# no registro, e não só no console do servidor.
def _resposta_do_upload(session: JobSession) -> CorpusUploadResponse:
    assert session.orchestrator is not None  # execute_load garante

    df = session.df
    textos = session.textos_df
    columns = list(df.columns) if df is not None else []
    metadata_columns = list(session.colunas_metadados or [])
    # Contado aqui porque ``df`` já está em memória logo após o load;
    # num projeto reaberto ele viria de parquet, e o wizard usa a cópia
    # que guardou em ``spreadsheetMeta``.
    metadata_modalities = (
        {c: int(df[c].nunique()) for c in metadata_columns} if df is not None else {}
    )
    metadata_date_formats = (
        {c: detectar_formato(df[c]) for c in metadata_columns} if df is not None else {}
    )
    sample = ""
    if textos is not None and len(textos) > 0:
        sample = str(textos.iloc[0])[:280]

    return CorpusUploadResponse(
        n_textos=int(len(textos) if textos is not None else 0),
        columns=columns,
        text_column="Texto" if "Texto" in columns else None,
        metadata_columns=metadata_columns,
        metadata_modalities=metadata_modalities,
        metadata_date_formats=metadata_date_formats,
        sample_first_text=sample,
        input_filename=session.input_filename or "input",
        text_column_source=session.coluna_texto_origem,
        text_column_reason=session.coluna_texto_motivo,
        n_textos_descartados=int(session.n_textos_descartados or 0),
        text_columns_source=list(session.colunas_texto_origem or []),
        n_discarded_by_source=dict(session.descartados_por_fonte or {}),
        text_codes=list(session.codigos_texto or []),
        no_code_name=session.state.corpus.no_code_name,
    )


# Tira o corpus do projeto: apaga o arquivo enviado e todo o pipeline
# derivado dele, como um projeto recém-criado. A configuração do wizard
# fica; quem limpa as variáveis do arquivo antigo é o front, no PATCH
# seguinte. Recusa durante uma execução, pelo mesmo motivo do PATCH.
@router.delete("/jobs/{job_id}/corpus", response_model=JobInfo)
def delete_corpus(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> JobInfo:
    session = _require_session(job_id, store)
    if session.status == "running":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=coded_message("pipelineRunning"),
        )
    arquivo = session.input_filename
    store.workspace.delete_uploaded_corpus(session.folder)
    _zerar_pipeline(store, session)
    with session.lock:
        session.status = "created"
        session.current_stage = None
    project_log.registrar_no_projeto(session, "project.corpus_removed", file=arquivo or "")
    return _job_to_info(session, store)


# Descarta tudo o que foi derivado do corpus: etapas executadas, retratos,
# pipeline em memória e em disco, resumo de tópicos. Comum ao reenvio e à
# remoção do corpus. ``refresh_size`` já deixa o card com o tamanho certo
# enquanto o pipeline não volta a rodar.
def _zerar_pipeline(store: InMemoryJobStore, session: JobSession) -> None:
    with session.lock:
        session.completed_stages = []
        session.estado_executado = {}
        session.orchestrator = None
        session.error = None
        session.topic_stats = None
    store.write_meta(session, completed_stages=[], estado_executado={}, topic_stats=None)
    discard_persisted_pipeline(session)
    with session.lock:
        session.size_bytes = store.workspace.refresh_size(session.folder)


# Enfileira o trabalho pesado do pipeline no worker pool do FastAPI.
#
# O endpoint retorna imediatamente com status ``"queued"``. O cliente
# faz polling em ``/run/status`` para acompanhar o progresso. Falhas
# pousam estruturalmente na sessão via :func:`execute_run` (nenhuma
# exceção vaza de volta para a camada HTTP).
@router.post("/jobs/{job_id}/run", response_model=RunStageResponse)
def run_pipeline(
    job_id: str,
    body: RunStageRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RunStageResponse:
    session = _require_session(job_id, store)
    # Gate no corpus em disco, NÃO no orchestrator em memória: a sessão
    # fica sem ele depois de um reinício do backend ou da eviction, e
    # ``execute_run`` o reconstrói internamente desde que ``corpus_path``
    # esteja presente.
    if session.corpus_path is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=coded_message("corpusNotLoaded"),
        )

    # Marca como running sincronamente para que o próximo polling em
    # /run/status nunca retorne o estado obsoleto da execução anterior.
    # O pedido de parada é zerado aqui, e não na thread: uma interrupção
    # pedida antes de a thread começar não pode se perder.
    with session.lock:
        if session.status != "running":
            session.parada.clear()
        session.status = "running"
        session.error = None
        session.interrompido = None

    background_tasks.add_task(execute_run, session, body.target, body.force)
    return RunStageResponse(status="queued", target=body.target)


# Pede a interrupção do run em curso. O pipeline para no próximo ponto
# de parada (entre stages, ou num relato de progresso dentro do stage) e
# o status sai de ``running`` sozinho; até lá ``cancel_requested`` fica
# ligado. Sem run em curso, não faz nada.
@router.post("/jobs/{job_id}/run/cancel", response_model=JobInfo)
def cancel_run(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> JobInfo:
    session = _require_session(job_id, store)
    with session.lock:
        if session.status == "running":
            session.parada.set()
    return _job_to_info(session, store)


# Endpoint de progresso amigável a polling.
@router.get("/jobs/{job_id}/run/status", response_model=RunStatusResponse)
def run_status(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> RunStatusResponse:
    session = _require_session(job_id, store)
    with session.lock:
        completed = list(session.completed_stages)
        return RunStatusResponse(
            status=session.status,
            current_stage=session.current_stage,
            completed_stages=completed,
            progress_pct=_progress_pct(completed),
            error=session.error,
        )


# Registro de eventos do projeto (``logs/eventos.jsonl``), em ordem
# cronológica · os ``limit`` mais recentes. O front inverte para exibir.
@router.get("/jobs/{job_id}/logs")
def project_logs(
    job_id: str, limit: int = 1000, store: InMemoryJobStore = Depends(get_store)
) -> dict[str, list[dict]]:
    session = _require_session(job_id, store)
    limite = max(1, min(limit, project_log.MAX_EVENTOS))
    return {"events": project_log.ler_eventos(session.folder.root, limite)}


def _validate_extension(filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    if suffix not in ACCEPTED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=coded_message(
                "unsupportedExtension", extension=suffix, accepted=sorted(ACCEPTED_EXTENSIONS)
            ),
        )
    return suffix


def _progress_pct(completed: Iterable[str]) -> int:
    completed_set = set(completed)
    done = sum(1 for stage in PIPELINE_STAGE_ORDER if stage in completed_set)
    return int(done / len(PIPELINE_STAGE_ORDER) * 100)


# Progresso guardado pelo relator do run, com os tempos já calculados.
# O tempo restante extrapola o ritmo da fase até aqui, e só existe nas
# fases com medida.
def _progresso(bruto: dict | None) -> RunProgress | None:
    if not bruto:
        return None
    agora = time.monotonic()
    fase_s = agora - bruto["phase_started"]
    feito, total = bruto.get("done"), bruto.get("total")
    restante = None
    if feito and total and feito < total:
        restante = round(fase_s * (total - feito) / feito, 1)
    return RunProgress(
        stage=bruto["stage"],
        phase=bruto["phase"],
        done=feito,
        total=total,
        elapsed_s=round(agora - bruto["run_started"], 1),
        phase_elapsed_s=round(fase_s, 1),
        remaining_s=restante,
        device=bruto.get("facts", {}).get("dispositivo"),
    )


# Abordagem com que a Etapa 05 rodou, segundo o retrato gravado ao fim
# dela. O perfil Qwen3-Embedding é SBERT no state, mas sai à parte: é o
# que distingue os dois projetos na tela de projetos. ``None`` com a etapa
# não rodada ou defasada (fora de ``completed_stages``).
def _abordagem_executada(session: JobSession) -> str | None:
    if "embed" not in session.completed_stages:
        return None
    embed = _secao_executada(session, "embed", "embed")
    abordagem = embed.get("approach")
    if abordagem != "sbert":
        return abordagem
    nome = embed.get("sbertModel") or ""
    if nome == "custom":
        nome = embed.get("sbertCustom") or ""
    return "qwen" if "qwen3-embedding" in nome.lower() else "sbert"


# Método de agrupamento com que a Etapa 06 rodou. Mesma leitura e mesma
# regra de defasagem de ``_abordagem_executada``.
def _metodo_executado(session: JobSession) -> str | None:
    if "model" not in session.completed_stages:
        return None
    return _secao_executada(session, "model", "topics").get("metodoAgrupamento")


# Seção do state com que ``etapa`` rodou. Como em ``etapas_defasadas``,
# o retrato passa pelo schema (campo criado depois dele assume o default) e
# projeto anterior ao registro de retratos cai no state atual: etapa sem
# retrato conta como em dia.
def _secao_executada(session: JobSession, etapa: str, secao: str) -> dict[str, Any]:
    state = session.state
    retrato = session.estado_executado.get(etapa)
    if retrato is not None:
        try:
            state = FrontendState.model_validate(retrato)
        except ValueError:
            return {}
    return state.model_dump(mode="json", by_alias=True, include={secao}).get(secao) or {}


def _job_to_info(session: JobSession, store: InMemoryJobStore) -> JobInfo:
    folder_path: str | None = None
    folder = getattr(session, "folder", None)
    if folder is not None:
        try:
            folder_path = str(folder.root)
        except AttributeError:
            folder_path = None
    imported = getattr(session, "imported_at", None) is not None
    ultimo_replay = refine_journal.read(session).get("last_replay") if imported else None
    # O resumo em ``meta.json`` sobrevive à defasagem do model (desfazer a
    # mudança o traz de volta), mas só é exibido enquanto o model vale.
    topic_stats = None
    bruto = getattr(session, "topic_stats", None) if session.has_results() else None
    if bruto:
        try:
            topic_stats = TopicStatsSummary(**bruto)
        except (TypeError, ValueError):
            # meta.json de um formato anterior — trata como "sem stats"
            # em vez de derrubar a resposta inteira.
            topic_stats = None
    with session.lock:
        return JobInfo(
            job_id=session.job_id,
            name=session.name,
            status=session.status,
            completed_stages=list(session.completed_stages),
            stale_stages=[
                s
                for s in PIPELINE_STAGE_ORDER
                if s in etapas_executadas(session) and s not in session.completed_stages
            ],
            current_stage=session.current_stage,
            error=session.error,
            progress=_progresso(session.progresso) if session.status == "running" else None,
            cancel_requested=session.status == "running" and session.parada.is_set(),
            interrupted=session.interrompido,
            created_at=session.created_at,
            analyzed_at=session.analyzed_at,
            opened_at=session.opened_at,
            last_accessed=session.last_accessed,
            expires_at=session.expires_at(store.ttl),
            has_corpus=session.corpus_path is not None,
            has_results=session.has_results(),
            folder_path=folder_path,
            n_docs=session.n_docs,
            n_segments=session.n_segmentos,
            text_column=session.coluna_texto_origem,
            text_column_reason=session.coluna_texto_motivo,
            n_textos=session.n_textos,
            n_textos_descartados=session.n_textos_descartados,
            text_columns=session.colunas_texto_origem,
            n_discarded_by_source=session.descartados_por_fonte,
            text_codes=session.codigos_texto,
            metadata_columns=session.colunas_metadados,
            imported=imported,
            needs_rebuild=imported and "model" not in session.completed_stages,
            refine_replay=ultimo_replay,
            size_bytes=getattr(session, "size_bytes", None),
            topic_stats=topic_stats,
            embed_approach=_abordagem_executada(session),
            clustering_method=_metodo_executado(session),
            archived=bool(getattr(session, "archived", False)),
            pending_error=project_log.erro_pendente(folder.root) if folder is not None else None,
        )
