from __future__ import annotations
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, UploadFile, status
from fastapi import File as FastApiFile
from iatexto.api._deps import (
    _http_errors,
    _require_session,
    _require_stage,
    get_store,
)
from iatexto.api.internal import masks, project_log, refine_journal
from iatexto.api.internal.coherence import discard_coherence
from iatexto.api.internal.planilha import MEDIA_XLSX, linhas_da_planilha, planilha_de_abas
from iatexto.api.internal.results import (
    aplicar_mascara_ativa,
    apply_label_source,
    apply_refine_exclude,
    apply_refine_fusion,
    apply_refine_fusion_manual,
    apply_refine_fusion_restore,
    apply_refine_labels,
    apply_refine_labels_pre_fusion,
    apply_refine_outliers,
    apply_refine_outliers_restore,
    apply_refine_restore_excluded,
    apply_refine_topic_label,
    exigir_topico_rotulavel,
    extract_outliers_preview,
    extract_topics,
    get_refine_state,
)
from iatexto.api.internal.store import InMemoryJobStore, JobSession
from iatexto.api.internal.tasks import atualizar_resumo_do_projeto, persistir_modelo
from iatexto.api.schemas import (
    LabelSourceRequest,
    LabelSourceResponse,
    MaskActivateRequest,
    MaskActivateResponse,
    MaskCreateRequest,
    MaskPatchRequest,
    MaskScopeResult,
    MaskSheetRequest,
    MaskSheetRows,
    MasksResult,
    MaskSummary,
    OutliersPreviewResult,
    RefineExcludeRequest,
    RefineFusionManualRequest,
    RefineFusionRequest,
    RefineLabelsRequest,
    RefineOutliersRequest,
    RefineResponse,
    RefineTopicLabelRequest,
)
from iatexto.i18n import coded, coded_message
from iatexto.steps.model.utils.coherence import ROTULOS_FONTES

# Router de refinamento - operacoes one-shot sobre o modelo fitado.
#
# As quatro operacoes que mexem na composicao dos topicos (outliers,
# fusao, exclusao e sua restauracao) descartam a matriz de coerencia do
# escopo ``final``: ela e o retrato do modelo definitivo, e o modelo
# definitivo acabou de mudar. A matriz da Etapa 06 (escopo ``initial``)
# NAO e tocada — ela descreve o modelo que saiu da modelagem, e continua
# valendo para ele. Renomear topicos (``/refine/labels``) nao entra na
# lista: troca rotulo, nao vocabulario, e a coerencia nao se altera.


router = APIRouter(prefix="/api")


# Ação que muta o modelo vivo: dentro do registro do projeto e sob a
# trava do modelo, que a serializa contra outras ações e contra a
# gravação do modelo. Duas ações seguidas, como renomear vários tópicos no
# trilho da Etapa 08, não se cruzam mais no meio de um refit nem de um dump.
@contextmanager
def _acao_no_modelo(session: JobSession) -> Iterator[None]:
    with session.modelo_lock, project_log.acao_do_projeto(session):
        yield


# Grava o modelo mutado antes de responder (ver ``persistir_modelo``: o
# app fechado logo depois de um refino perdia o dump em segundo plano). Só
# o resumo e o tamanho da pasta, informativos, ficam para depois.
def _gravar_modelo(session: JobSession, background_tasks: BackgroundTasks) -> None:
    persistir_modelo(session)
    background_tasks.add_task(atualizar_resumo_do_projeto, session)


# Cauda comum para cada endpoint de refine: sumário fresco de
# tópicos + flags de refine-state para que o wizard possa
# re-renderizar em um único round trip.
def _build_refine_response(session: JobSession) -> RefineResponse:
    return RefineResponse(
        refine_state=get_refine_state(session),
        topics=extract_topics(session),
    )


# Resposta do refino já registrada no projeto: evento verde ``code`` com
# os parâmetros da operação e o número de tópicos que resultou. Antes, a
# camada da máscara ativa volta ao modelo com as chaves que a operação
# acabou de remapear (ou mover, ou restaurar) em disco.
def _concluir(session: JobSession, code: str, **params) -> RefineResponse:
    aplicar_mascara_ativa(session)
    resposta = _build_refine_response(session)
    project_log.registrar_evento(
        code, "ok", etapa="model", topics=resposta.topics.n_topics, **params
    )
    return resposta


# Aplica ``modelo.reduzir_outliers_similaridade(min_similaridade)``.
#
# One-shot: retorna 409 se outliers já foram reduzidos. Retorna o
# sumário atualizado de tópicos para que o wizard possa atualizar o
# Etapa 07 sem uma chamada subsequente a ``/results/topics``.
@router.post("/jobs/{job_id}/refine/outliers", response_model=RefineResponse)
def refine_outliers(
    job_id: str,
    body: RefineOutliersRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(runtime=status.HTTP_409_CONFLICT):
            apply_refine_outliers(session, body.min_similaridade)
        refine_journal.record(session, "outliers", min_similaridade=body.min_similaridade)
        discard_coherence(session, "final")
        resposta = _concluir(session, "refine.outliers", min_similarity=body.min_similaridade)
    _gravar_modelo(session, background_tasks)
    return resposta


# Desfaz a redução de outliers: os documentos realocados voltam a não
# classificados. 409 se não houve redução, ou se uma fusão ou exclusão
# rodou depois dela.
@router.post("/jobs/{job_id}/refine/outliers/restore", response_model=RefineResponse)
def refine_outliers_restore(
    job_id: str,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(runtime=status.HTTP_409_CONFLICT):
            apply_refine_outliers_restore(session)
        refine_journal.record(session, "restore_outliers")
        discard_coherence(session, "final")
        resposta = _concluir(session, "refine.outliers_restore")
    _gravar_modelo(session, background_tasks)
    return resposta


# Aplica ``modelo.fundir_topicos`` para fundir tópicos similares.
#
# O body deve incluir ``distancia_corte`` ou ``n_topicos``
# (mutuamente exclusivos — se ambos forem enviados, vale
# ``n_topicos``). One-shot: retorna 409 se a fusão já foi
# aplicada.
@router.post("/jobs/{job_id}/refine/fusion", response_model=RefineResponse)
def refine_fusion(
    job_id: str,
    body: RefineFusionRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(runtime=status.HTTP_409_CONFLICT):
            apply_refine_fusion(
                session,
                body.distancia_corte,
                body.n_topicos,
                labels_pre_fusao=body.labels_pre_fusao,
            )
        refine_journal.record(
            session,
            "fusion",
            distancia_corte=body.distancia_corte,
            n_topicos=body.n_topicos,
            labels_pre_fusao=body.labels_pre_fusao,
        )
        discard_coherence(session, "final")
        resposta = _concluir(
            session, "refine.fusion", distance=body.distancia_corte, requested=body.n_topicos
        )
    _gravar_modelo(session, background_tasks)
    return resposta


# Funde grupos de tópicos escolhidos à mão, num refit só. Mesma trava da
# fusão CHA: 409 se já houve fusão, em qualquer modo; 422 para grupo
# pequeno, sobreposto, inexistente ou que deixaria menos de 2 tópicos.
@router.post("/jobs/{job_id}/refine/fusion/manual", response_model=RefineResponse)
def refine_fusion_manual(
    job_id: str,
    body: RefineFusionManualRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    grupos = [(list(g.topics), g.label) for g in body.groups]
    with _acao_no_modelo(session):
        with _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            value_error=status.HTTP_422_UNPROCESSABLE_ENTITY,
        ):
            apply_refine_fusion_manual(session, grupos, labels_pre_fusao=body.labels_pre_fusao)
        refine_journal.record(
            session,
            "fusion_manual",
            groups=[{"topics": t, "label": r} for t, r in grupos],
            labels_pre_fusao=body.labels_pre_fusao,
        )
        discard_coherence(session, "final")
        resposta = _concluir(session, "refine.fusion_manual", groups=len(grupos))
    _gravar_modelo(session, background_tasks)
    return resposta


# Desfaz a fusão, em qualquer modo, refitando a partir da atribuição
# pré-fusão; redução de outliers e exclusões posteriores são desfeitas
# junto. 409 se não há fusão, ou se ela veio de uma versão que não
# guardava o estado pré-fusão.
@router.post("/jobs/{job_id}/refine/fusion/restore", response_model=RefineResponse)
def refine_fusion_restore(
    job_id: str,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(runtime=status.HTTP_409_CONFLICT):
            apply_refine_fusion_restore(session)
        refine_journal.record(session, "restore_fusion")
        discard_coherence(session, "final")
        resposta = _concluir(session, "refine.fusion_restore")
    _gravar_modelo(session, background_tasks)
    return resposta


# Aplica ``modelo.set_novos_rotulos`` — renomeia tópicos com os
# rótulos fornecidos pelo usuário. Idempotente: pode ser chamado
# quantas vezes for. Dict vazio reverte aos rótulos auto-gerados do
# BERTopic.
@router.post("/jobs/{job_id}/refine/labels", response_model=RefineResponse)
def refine_labels(
    job_id: str,
    body: RefineLabelsRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(runtime=status.HTTP_409_CONFLICT):
            apply_refine_labels(session, body.labels)
        refine_journal.record(session, "labels", labels=body.labels)
        resposta = _concluir(session, "refine.labels", renamed=len(body.labels))
    _gravar_modelo(session, background_tasks)
    return resposta


# Troca o vocabulário dos rótulos automáticos ("Rótulos por", Etapa 06).
# Não é refino: vale antes e depois de refinar, não entra no diário e não
# toca a coerência (o rótulo não muda nenhuma lista medida). A escolha vai
# para o state, para o próximo run e o relatório a lerem.
@router.put("/jobs/{job_id}/topics/label-source", response_model=LabelSourceResponse)
def topics_label_source(
    job_id: str,
    body: LabelSourceRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> LabelSourceResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(runtime=status.HTTP_409_CONFLICT):
            anterior, recuo = apply_label_source(session, body.fonte)
        topics = session.state.topics.model_copy(update={"fonte_rotulos": body.fonte})
        store.write_state(session, session.state.model_copy(update={"topics": topics}))
        aplicar_mascara_ativa(session)
        project_log.registrar_evento(
            "model.labelSource",
            "ok",
            etapa="model",
            source=ROTULOS_FONTES[body.fonte],
            previous=ROTULOS_FONTES.get(anterior, anterior),
        )
    _gravar_modelo(session, background_tasks)
    return LabelSourceResponse(fonte=body.fonte, recuo=recuo, topics=extract_topics(session))


# Aplica ``modelo.excluir_topicos`` — os documentos dos tópicos
# escolhidos voltam para o tópico -1 e o modelo é refitado a partir
# dessa atribuição. Acumulativo: pode ser chamado várias vezes, cada
# uma excluindo mais tópicos sobre o estado atual. 409 quando a
# exclusão deixaria o modelo sem nenhum tópico classificado; 422
# quando algum tópico do body não existe no modelo.
@router.post("/jobs/{job_id}/refine/exclude", response_model=RefineResponse)
def refine_exclude(
    job_id: str,
    body: RefineExcludeRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            value_error=status.HTTP_422_UNPROCESSABLE_ENTITY,
        ):
            apply_refine_exclude(session, body.topics)
        refine_journal.record(session, "exclude", topics=list(body.topics))
        discard_coherence(session, "final")
        resposta = _concluir(session, "refine.exclude", excluded=list(body.topics))
    _gravar_modelo(session, background_tasks)
    return resposta


# Desfaz todas as exclusões, refitando a partir do snapshot anterior à
# primeira delas. 409 se nada foi excluído, ou se uma fusão / redução de
# outliers rodou depois da exclusão (o snapshot não bate mais).
@router.post("/jobs/{job_id}/refine/exclude/restore", response_model=RefineResponse)
def refine_exclude_restore(
    job_id: str,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(runtime=status.HTTP_409_CONFLICT):
            apply_refine_restore_excluded(session)
        refine_journal.record(session, "restore_excluded")
        discard_coherence(session, "final")
        resposta = _concluir(session, "refine.restore")
    _gravar_modelo(session, background_tasks)
    return resposta


# Renomeia tópicos do modelo *pré-fusão* — os que existiam antes de
# ``/refine/fusion`` rodar. Não altera o modelo vivo: o efeito aparece
# no dendrograma pré-fusão da Etapa 08. Idempotente e incremental (só
# os tópicos do body mudam); dict vazio volta todos aos rótulos que
# valiam no momento da fusão. 409 se nunca houve fusão.
@router.post("/jobs/{job_id}/refine/labels/pre-fusion", response_model=RefineResponse)
def refine_labels_pre_fusion(
    job_id: str,
    body: RefineLabelsRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(runtime=status.HTTP_409_CONFLICT):
            apply_refine_labels_pre_fusion(session, body.labels)
        refine_journal.record(session, "labels_pre_fusion", labels=body.labels)
        resposta = _concluir(session, "refine.labels_pre_fusion", renamed=len(body.labels))
    _gravar_modelo(session, background_tasks)
    return resposta


# Snapshot read-only — sumário atual de tópicos mais as flags
# one-shot. Usado pela Etapa 07 ao montar, para saber se deve esmaecer
# os botões de outlier/fusão.
@router.get("/jobs/{job_id}/refine/state", response_model=RefineResponse)
def refine_state(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
) -> RefineResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    return _build_refine_response(session)


# Similaridade ao centroide mais próximo por outlier, sem mutar
# o modelo. O wizard usa a resposta para desenhar o histograma de
# seleção de threshold no card de outlier da Etapa 07; a redução de
# fato ainda passa por ``POST /refine/outliers``.
@router.get(
    "/jobs/{job_id}/refine/outliers/preview",
    response_model=OutliersPreviewResult,
)
def refine_outliers_preview(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
) -> OutliersPreviewResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    return extract_outliers_preview(session)


# --------------------------------------------------------------------- #
# Máscaras de rótulos                                                   #
# --------------------------------------------------------------------- #
#
# Uma máscara é um conjunto nomeado de rótulos alternativos para a mesma
# análise — dois idiomas, dois sistemas de categorização. Ela vive em
# disco (``internal/masks.py``), não no modelo; trocar de máscara é
# reaplicar ``set_novos_rotulos`` com outro dicionário, o que é reversível
# por construção.
#
# ``POST /refine/labels`` continua existindo e continua sendo o caminho
# que escreve rótulos no modelo: é ele que o replay do diário reexecuta
# depois de um import. Quem grava na *máscara* é o ``PATCH`` daqui, que
# aplica em seguida. ``Original`` não é gravável — é a ausência de
# máscara —, então a tela pede o nome antes de deixar o usuário digitar.


# Raiz da pasta do projeto. Sessão sem pasta (teste em memória) não tem
# onde guardar máscara.
def _raiz_do_projeto(session: JobSession) -> Path:
    folder = getattr(session, "folder", None)
    if folder is None:
        raise coded(RuntimeError, "projectNoFolder")
    return folder.root


# Conjunto de máscaras na forma que a tela consome.
def _listar(raiz: Path) -> MasksResult:
    doc = masks.ler(raiz)
    return MasksResult(
        active=doc["active"],
        masks=[
            MaskSummary(
                name=nome,
                created_at=str(mascara.get("created_at") or ""),
                stale=bool(mascara.get("stale")),
                coverage=masks.cobertura(mascara),
            )
            for nome, mascara in doc["masks"].items()
        ],
    )


# Aplica a máscara ativa e devolve conjunto + resposta de refino. O
# modelo só é regravado em disco quando a camada da máscara mudou (ver
# ``results.aplicar_mascara_ativa``, que também explica a máscara
# defasada).
#
# Nada disso entra no diário de refino. O diário é um log ordenado de
# operações que mutam o modelo, e a máscara é dado autônomo que viaja no
# pacote por conta própria — gravar ali faria cada troca de máscara
# empilhar uma entrada a ser reexecutada depois. Quem reaplica a máscara
# sobre um modelo reconstruído é ``tasks._aplicar_mascara_ativa``.
def _aplicar_e_responder(
    session: JobSession, raiz: Path, background_tasks: BackgroundTasks
) -> MaskActivateResponse:
    if aplicar_mascara_ativa(session):
        _gravar_modelo(session, background_tasks)
    return MaskActivateResponse(masks=_listar(raiz), refine=_build_refine_response(session))


# Conjunto de máscaras do projeto, com a cobertura de cada uma.
@router.get("/jobs/{job_id}/masks", response_model=MasksResult)
def list_masks(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
) -> MasksResult:
    session = _require_session(job_id, store)
    with _http_errors(runtime=status.HTTP_409_CONFLICT):
        return _listar(_raiz_do_projeto(session))


# Rótulos de um escopo de uma máscara — o que o editor da Etapa 07 abre.
@router.get("/jobs/{job_id}/masks/{name}/{scope}", response_model=MaskScopeResult)
def read_mask_scope(
    job_id: str,
    name: str,
    scope: str,
    store: InMemoryJobStore = Depends(get_store),
) -> MaskScopeResult:
    session = _require_session(job_id, store)
    with _http_errors(
        runtime=status.HTTP_409_CONFLICT,
        value_error=status.HTTP_404_NOT_FOUND,
    ):
        raiz = _raiz_do_projeto(session)
        return MaskScopeResult(name=name, scope=scope, labels=masks.rotulos(raiz, scope, name))


# Cria uma máscara — vazia, ou duplicando ``source``.
#
# Nasce ativa salvo ``activate`` falso; ativa, a resposta já traz o modelo
# com os rótulos dela.
@router.post(
    "/jobs/{job_id}/masks",
    response_model=MaskActivateResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_mask(
    job_id: str,
    body: MaskCreateRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> MaskActivateResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            value_error=status.HTTP_422_UNPROCESSABLE_ENTITY,
        ):
            raiz = _raiz_do_projeto(session)
            masks.criar(raiz, body.name, origem=body.source, ativar=body.activate)
            resposta = _aplicar_e_responder(session, raiz, background_tasks)
        project_log.registrar_evento(
            "mask.created", "ok", etapa="model", name=body.name, source=body.source or ""
        )
    return resposta


# Renomeia a máscara, grava os rótulos de um ou mais escopos, ou as duas
# coisas. Vários escopos vão num pedido só (``scopes``): salvar a máscara
# inteira era um pedido por escopo, e cada um refazia os rótulos do
# modelo e o regravava em disco.
#
# Gravar rótulos substitui o escopo inteiro — campo vazio no formulário
# significa "herda o canônico", e é assim que o usuário tira um rótulo.
@router.patch("/jobs/{job_id}/masks/{name}", response_model=MaskActivateResponse)
def patch_mask(
    job_id: str,
    name: str,
    body: MaskPatchRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> MaskActivateResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with (
        _acao_no_modelo(session),
        _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            value_error=status.HTTP_422_UNPROCESSABLE_ENTITY,
        ),
    ):
        raiz = _raiz_do_projeto(session)
        escopos = dict(body.scopes or {})
        if body.scope is not None and body.labels is not None:
            escopos[body.scope] = body.labels
        for escopo, rotulos in escopos.items():
            masks.gravar_escopo(raiz, name, escopo, rotulos)
            project_log.registrar_evento(
                "mask.labels",
                "ok",
                etapa="model",
                name=name,
                scope=escopo,
                renamed=len(rotulos),
            )
        if body.name is not None and body.name != name:
            masks.renomear(raiz, name, body.name)
            project_log.registrar_evento(
                "mask.renamed", "ok", etapa="model", name=name, new_name=body.name
            )
        resposta = _aplicar_e_responder(session, raiz, background_tasks)
    return resposta


# Exclui a máscara. Excluir a ativa devolve o projeto a ``Original``.
@router.delete("/jobs/{job_id}/masks/{name}", response_model=MaskActivateResponse)
def delete_mask(
    job_id: str,
    name: str,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> MaskActivateResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            value_error=status.HTTP_404_NOT_FOUND,
        ):
            raiz = _raiz_do_projeto(session)
            masks.excluir(raiz, name)
            resposta = _aplicar_e_responder(session, raiz, background_tasks)
        project_log.registrar_evento("mask.deleted", "warn", etapa="model", name=name)
    return resposta


# Planilha que leva a máscara para fora do app, para quem traduz. As linhas vêm
# do navegador, que já tem os rótulos em edição.
@router.post(
    "/jobs/{job_id}/masks/sheet/export",
    response_class=Response,
    responses={200: {"content": {MEDIA_XLSX: {}}}},
)
def export_mask_sheet(
    job_id: str,
    body: MaskSheetRequest,
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    _require_session(job_id, store)
    linhas = [[lin.escopo, lin.chave, lin.canonico, lin.rotulo] for lin in body.linhas]
    corpo = planilha_de_abas([("mascara", ["escopo", "chave", "canonico", "rotulo"], linhas)])
    return Response(content=corpo, media_type=MEDIA_XLSX)


# Lê a planilha preenchida e devolve as linhas, que o navegador interpreta como
# faz com um CSV. Nada é gravado aqui.
@router.post("/jobs/{job_id}/masks/sheet/read", response_model=MaskSheetRows)
def read_mask_sheet(
    job_id: str,
    file: UploadFile = FastApiFile(...),
    store: InMemoryJobStore = Depends(get_store),
) -> MaskSheetRows:
    _require_session(job_id, store)
    try:
        return MaskSheetRows(linhas=linhas_da_planilha(file.file.read()))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=coded_message("maskSheetUnreadable")
        ) from exc


# Troca a máscara ativa. ``name`` nulo volta aos rótulos canônicos.
@router.post("/jobs/{job_id}/masks/active", response_model=MaskActivateResponse)
def activate_mask(
    job_id: str,
    body: MaskActivateRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> MaskActivateResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _acao_no_modelo(session):
        with _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            value_error=status.HTTP_404_NOT_FOUND,
        ):
            raiz = _raiz_do_projeto(session)
            masks.definir_ativa(raiz, body.name)
            resposta = _aplicar_e_responder(session, raiz, background_tasks)
        project_log.registrar_evento(
            "mask.activated", "ok", etapa="model", name=body.name or masks.ORIGINAL
        )
    return resposta


# Renomeia UM tópico onde a Etapa 08 o mostra: na máscara exibida, se
# houver, senão no Original. Rótulo vazio tira o tópico da máscara (ele
# volta ao rótulo do Original) ou, no Original, devolve o automático.
#
# A tela diz onde acha que está escrevendo (``mask``). Se a máscara
# exibida mudou desde então, o pedido é recusado: gravar no lugar errado
# seria pior do que pedir para repetir. Os dois caminhos terminam como os
# de sempre, com a camada da máscara reaplicada e os caches derivados do
# modelo descartados (``apply_refine_labels`` e ``aplicar_mascara_ativa``),
# e é isso que faz toda figura e tabela buscadas depois saírem com o rótulo
# novo. Só o Original entra no diário de refino; a máscara nunca entra.
@router.post("/jobs/{job_id}/refine/labels/topic", response_model=MaskActivateResponse)
def refine_topic_label(
    job_id: str,
    body: RefineTopicLabelRequest,
    background_tasks: BackgroundTasks,
    store: InMemoryJobStore = Depends(get_store),
) -> MaskActivateResponse:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with (
        _acao_no_modelo(session),
        _http_errors(
            runtime=status.HTTP_409_CONFLICT,
            key_error=status.HTTP_404_NOT_FOUND,
            value_error=status.HTTP_404_NOT_FOUND,
        ),
    ):
        folder = getattr(session, "folder", None)
        raiz = folder.root if folder is not None else None
        ativa = masks.nome_ativo(raiz) if raiz is not None else None
        if (body.mask or None) != ativa:
            raise coded(RuntimeError, "labelTargetChanged")
        if ativa is None:
            _renomear_no_original(session, body, background_tasks)
        else:
            _renomear_na_mascara(session, raiz, ativa, body, background_tasks)
        listagem = _listar(raiz) if raiz is not None else MasksResult(active=None, masks=[])
    return MaskActivateResponse(masks=listagem, refine=_build_refine_response(session))


# Caminho do Original: o conjunto inteiro vai ao diário, que junta as
# renomeações seguidas numa entrada só.
def _renomear_no_original(
    session: JobSession, body: RefineTopicLabelRequest, background_tasks: BackgroundTasks
) -> None:
    conjunto = apply_refine_topic_label(session, body.topic, body.label)
    refine_journal.record(session, "labels", labels=conjunto)
    _concluir(session, "refine.labels", renamed=len(conjunto))
    _gravar_modelo(session, background_tasks)


# Caminho da máscara: grava só a chave do tópico. Máscara defasada recusa
# (ver ``masks.gravar_rotulo``).
def _renomear_na_mascara(
    session: JobSession,
    raiz: Path,
    ativa: str,
    body: RefineTopicLabelRequest,
    background_tasks: BackgroundTasks,
) -> None:
    exigir_topico_rotulavel(session, body.topic)
    doc = masks.gravar_rotulo(raiz, ativa, "topics", str(body.topic), body.label)
    project_log.registrar_evento(
        "mask.labels",
        "ok",
        etapa="model",
        name=ativa,
        scope="topics",
        renamed=len(doc["masks"][ativa]["topics"]),
    )
    if aplicar_mascara_ativa(session):
        _gravar_modelo(session, background_tasks)
