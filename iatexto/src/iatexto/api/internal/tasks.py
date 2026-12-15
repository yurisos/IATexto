from __future__ import annotations
import shutil
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.api.internal import project_log
from iatexto.api.internal.defasagem import etapas_validas, retrato
from iatexto.api.internal.metadata_labels import (
    LIMITE_ROTULO,
    binarias_das_fontes,
    encurtar_metadados,
    fontes_de_texto,
)
from iatexto.api.mapping import derive_nome_modelo, frontend_state_to_config
from iatexto.exceptions import IATextoError
from iatexto.i18n import coded, error_detail
from iatexto.orchestrator import STAGE_ORDER, Orchestrator, OrchestratorError
from iatexto.progresso import ExecucaoInterrompida, relatando
from iatexto.steps.load.normalize import coluna_normalizada

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Runner do pipeline em background para a API do IATexto.
#
# A camada HTTP nunca bloqueia no trabalho pesado — todo endpoint que
# dispara um stage enfileira aqui um callable via ``BackgroundTasks``
# do FastAPI e retorna imediatamente com status ``"running"``. O cliente
# faz polling em ``GET /jobs/{id}/run/status`` para progresso.
#
# Por que isso fica em seu próprio módulo
# ---------------------------------------
#
# Manter o runner separado das routes permite que os testes dirijam o
# pipeline sincronamente chamando ``execute_run`` diretamente com uma
# ``JobSession`` — sem app FastAPI, sem event loop, sem thread de
# background real. É assim que a suite de testes da API evita timing
# flaky em runners de CI compartilhados.
#
# O runner é responsável por três coisas:
#
# 1. Traduzir o ``FrontendState`` do frontend para ``IATextoConfig`` via
#    :mod:`iatexto.api.mapping` e passá-lo ao ``Orchestrator``.
# 2. Atualizar status / erros de :class:`JobSession` atomicamente pelo
#    ``RLock`` da sessão.
# 3. Capturar :class:`IATextoError` (e subclasses) e guardar a falha
#    estruturada na sessão em vez de deixá-la escapar para o thread
#    pool do FastAPI.


log = get_logger(__name__)

# Stages reportados de volta ao frontend para progress bars. O frontend
# usa esses como âncoras percentuais (load=14% / preprocess=28% / ...).
# É a mesma ordem do orquestrador, e não uma cópia dela: uma lista
# mantida à parte podia ganhar ou perder uma etapa sem que a outra
# acompanhasse.
PIPELINE_STAGE_ORDER: tuple[str, ...] = STAGE_ORDER


# --------------------------------------------------------------------- #
# Stage runners                                                         #
# --------------------------------------------------------------------- #


# Config do wizard mais os caminhos que só o servidor conhece.
#
# Hoje é só o dicionário de lemas do usuário — o overlay de correções da
# Etapa 03 —, que vive na pasta do projeto. O wizard nunca manda caminho de
# arquivo, então a resolução acontece aqui, do mesmo jeito que ``corpus_path``.
# É incondicional: o overlay vale sobre qualquer fonte escolhida.
def _config_do_session(session: JobSession):
    cfg = frontend_state_to_config(session.state)
    caminho = session.lemma_dict_path
    if caminho is not None:
        cfg.preprocess.lematizacao_dict_usuario = str(caminho)
    return cfg


# Materializa o ``Orchestrator`` a partir do arquivo enviado.
#
# Síncrono, rápido (~1s) — chamado inline pelo endpoint de upload de
# corpus para que a resposta possa incluir as colunas de metadados
# detectadas. Stages subsequentes (preprocess, vectorize, embed,
# model) são adiados para :func:`execute_run`.
def execute_load(session: JobSession) -> None:
    with session.lock:
        if session.corpus_path is None:
            raise coded(IATextoError, "corpusNotLoaded")

        cfg = _config_do_session(session)
        nome_modelo = derive_nome_modelo(session.state.embed)

        log.info("job %s: loading corpus from %s", session.job_id, session.corpus_path)
        # O orchestrator é o único state container.
        orch = Orchestrator.from_path(
            input_path=str(session.corpus_path),
            config=cfg,
            nome_modelo=nome_modelo,
            output_folder=str(session.folder.cache_dir),
        )
        orch.run(target="load")  # popula context com df/textos/output_folder
        # Aplica o filtro de variáveis selecionadas no wizard antes de
        # qualquer stage downstream consumir ``ctx["metadados"]``: uma
        # variável retirada no wizard não entra em ``metadados_df``.
        _apply_metadata_variable_filter(orch, session.state)
        # Depois do filtro: o encurtamento tem de ver as colunas já
        # selecionadas e renomeadas pelo wizard.
        _apply_metadata_label_shortening(orch, session.state)

        session.orchestrator = orch
        # Reseta completed_stages para espelhar o orquestrador fresco. Sem
        # isso, uma lista stale do meta.json (ex.: ["load",...,"embed"]) faz
        # o loop de execute_run pular o embed no check da session, mas o
        # orchestrator.run() re-executa tudo porque seu _completed só tem
        # "load" — causando re-encoding e re-UMAP desnecessários.
        session.completed_stages = list(orch.completed_stages)
        session.estado_executado = {"load": retrato(session.state)}
        session.status = "complete" if session.has_results() else "created"
        session.error = None
        session.touch()
    # Persiste o estado pós-load fora do lock — IO pode bloquear e
    # já marcamos completed_stages atomicamente acima.
    _persist_pipeline(session)
    _carimbar_versao(session, "load")
    registrar_analise(session)


# Load disparado pelo upload do corpus, registrado no projeto como uma
# execução da Etapa 01: início, conclusão com textos e colunas, ou erro.
def execute_load_registrado(session: JobSession) -> None:
    with project_log.registrando_em(session.folder.root):
        project_log.registrar_evento("stage.start", etapa="load")
        inicio = time.perf_counter()
        try:
            with project_log.na_etapa("load"):
                execute_load(session)
        except Exception as exc:
            project_log.registrar_evento(
                "stage.error",
                "error",
                etapa="load",
                detalhe=project_log.formatar_traceback(exc),
                error=_erro_de_etapa(exc, "load"),
            )
            raise
        _registrar_conclusao(session, "load", time.perf_counter() - inicio)


# Registro de falha de etapa para o status do job. ``code``/``params``
# existem quando a exceção veio de ``coded`` · o frontend traduz por eles.
def _erro_de_etapa(exc: BaseException, stage_id: str) -> dict:
    erro = {"type": type(exc).__name__, "message": str(exc), "stage": stage_id}
    detalhe = error_detail(exc)
    if isinstance(detalhe, dict):
        erro.update(code=detalhe["code"], params=detalhe["params"])
    return erro


# Marca a sessão como falha na etapa e grava o erro no registro do
# projeto, com o traceback. O evento leva o mesmo ``code``/``params`` do
# status, para o front traduzir igual à mensagem da etapa.
def _registrar_falha_de_etapa(session: JobSession, exc: BaseException, stage_id: str) -> None:
    erro = _erro_de_etapa(exc, stage_id)
    project_log.registrar_evento(
        "stage.error",
        "error",
        etapa=stage_id,
        detalhe=project_log.formatar_traceback(exc),
        error=erro,
    )
    with session.lock:
        session.status = "error"
        session.error = erro
        session.current_stage = None
        session.progresso = None
        session.parada.clear()
        session.touch()


# Fecha o run interrompido a pedido do usuário: evento no registro, a
# fase em que parou para a tela, e o status de volta ao de um run que
# terminou antes do fim. O stage interrompido não chegou ao merge do
# contexto, então o orchestrator segue com os stages anteriores íntegros.
def _registrar_interrupcao(session: JobSession, stage_id: str) -> None:
    with session.lock:
        atual = session.progresso or {}
    fase = atual.get("phase") if atual.get("stage") == stage_id else None
    log.info("job %s: execução interrompida em %s (%s)", session.job_id, stage_id, fase)
    project_log.registrar_evento("stage.cancelled", "warning", etapa=stage_id)
    with session.lock:
        session.interrompido = {"stage": stage_id, "phase": fase}
        session.progresso = None
        session.current_stage = None
        session.parada.clear()
        session.status = "complete" if session.has_results() else "created"
        session.touch()


# Relator dos stages para a sessão: guarda a fase em curso para o status
# e, antes disso, é o ponto de parada do run. ``inicio`` é o instante
# (``time.monotonic``) em que o run começou.
def _relator_da_sessao(session: JobSession, stage_id: str, inicio: float):
    def relatar(fase: str, feito: int | None, total: int | None) -> None:
        if session.parada.is_set():
            raise ExecucaoInterrompida
        agora = time.monotonic()
        with session.lock:
            atual = session.progresso or {}
            mesmo_stage = atual.get("stage") == stage_id
            mesma_fase = mesmo_stage and atual.get("phase") == fase
            session.progresso = {
                "stage": stage_id,
                "phase": fase,
                "done": feito,
                "total": total,
                "run_started": inicio,
                "phase_started": atual["phase_started"] if mesma_fase else agora,
                "facts": atual.get("facts", {}) if mesmo_stage else {},
            }

    return relatar


# Anunciador dos stages para a sessão: guarda o fato junto do progresso
# do stage em curso, que o status devolve enquanto o stage roda.
def _anunciador_da_sessao(session: JobSession, stage_id: str):
    def anunciar(chave: str, valor) -> None:
        with session.lock:
            atual = session.progresso
            if atual and atual.get("stage") == stage_id:
                atual["facts"] = {**atual.get("facts", {}), chave: valor}

    return anunciar


# Um evento cinza só para as etapas já válidas que o ``/run`` pulou, em
# vez de uma linha por etapa. Esvazia a lista.
def _registrar_puladas(puladas: list[str]) -> None:
    if puladas:
        project_log.registrar_evento("stages.skipped", stages=list(puladas))
        puladas.clear()


# Evento verde de conclusão da etapa, com os números baratos de obter
# (o contexto ainda está em memória) e, antes dele, o aviso de unidades
# descartadas quando houve.
def _registrar_conclusao(session: JobSession, stage_id: str, segundos: float) -> None:
    resumo = _resumo_da_etapa(session, stage_id)
    descartados = resumo.pop("dropped", 0)
    if descartados:
        project_log.registrar_evento(
            f"{stage_id}.dropped", "warning", etapa=stage_id, count=descartados
        )
    project_log.registrar_evento(
        "stage.done", "ok", etapa=stage_id, seconds=round(segundos, 1), **resumo
    )


# Números de resumo de cada etapa. Falha em ler qualquer um deles só
# deixa o resumo vazio: o evento de conclusão não pode derrubar a etapa.
def _resumo_da_etapa(session: JobSession, stage_id: str) -> dict:
    try:
        if stage_id == "load":
            return {
                "file": session.input_filename,
                "texts": session.n_textos,
                "columns": len(session.colunas_metadados or []),
                "dropped": session.n_textos_descartados or 0,
            }
        if stage_id == "segment":
            return {"documents": len(session.df_segmentado)}
        if stage_id == "vectorize":
            return {
                "documents": len(session.df_documentos),
                "vocabulary": len(session.vocabulary),
                "dropped": session.n_segmentos_excluidos or 0,
            }
        if stage_id == "model" and session.topic_stats:
            return {
                "topics": session.topic_stats["n_topics"],
                "classified_pct": session.topic_stats["classified_pct"],
            }
    except Exception:
        log.debug("resumo da etapa %s indisponível", stage_id, exc_info=True)
    return {}


# Roda o pipeline até e incluindo ``target``.
#
# Args:
#     session: sessão alvo. Já precisa ter um ``LoadStage`` rodado
#         via :func:`execute_load` (ou seja, ``orchestrator is not None``).
#     target: ``"load"``, ``"segment"``, ``"preprocess"``, ``"vectorize"``,
#         ``"embed"``, ``"model"`` ou ``"all"``. Stages já em
#         ``completed_stages`` são pulados — re-executar com ``"all"``
#         depois de corrigir uma config ruim retoma de onde a falha
#         aconteceu.
#     force: se True e ``target`` já está em ``completed_stages``, invalida
#         o target + todos os stages downstream (pop de
#         ``completed_stages`` + descarte dos artifacts em disco) ANTES
#         de rodar. Usado pelo botão "Re-executar" do wizard.
#
# Tudo roda marcado no registro do projeto (``project_log``): eventos de
# etapa e os avisos do pipeline vão para ``<projeto>/logs/eventos.jsonl``.
# Uma falha fora do laço de etapas (bootstrap do orchestrator) também é
# registrada antes de subir.
def execute_run(session: JobSession, target: str = "all", force: bool = False) -> None:
    folder = getattr(session, "folder", None)
    with project_log.registrando_em(folder.root if folder is not None else None):
        try:
            _execute_run(session, target, force)
        except Exception as exc:
            project_log.registrar_evento(
                "run.failed", "error", message=str(exc), detalhe=project_log.formatar_traceback(exc)
            )
            raise


# Corpo de :func:`execute_run`, já dentro do registro do projeto.
def _execute_run(session: JobSession, target: str, force: bool) -> None:
    if target not in {*PIPELINE_STAGE_ORDER, "all"}:
        raise ValueError(f"Unknown target stage: {target!r}")

    target_index = (
        len(PIPELINE_STAGE_ORDER) - 1 if target == "all" else PIPELINE_STAGE_ORDER.index(target)
    )

    log.info(
        "job %s: execute_run(target=%r, force=%s) — orchestrator=%s, completed=%s",
        session.job_id,
        target,
        force,
        "present" if session.orchestrator is not None else "None",
        list(session.completed_stages),
    )

    # As etapas defasadas pelo PATCH /state guardaram artefatos até aqui;
    # rodar é o momento de apagá-los, antes de o orchestrator ser
    # restaurado do disco e voltar a contar com eles. O cache da
    # representação fica: se só o UMAP mudou, a Etapa 05 o reaproveita.
    pendente = _primeira_etapa_defasada(session)
    if pendente is not None:
        _invalidate_from(session, pendente, manter_representacao=True)

    # Reconstrói o orchestrator se PATCH /state o invalidou, se a
    # session é fresca de disco após restart de backend (orch só vive
    # em RAM), ou se /run é chamado em uma session só com corpus
    # uploaded mas sem load executado.
    if session.orchestrator is None:
        if session.corpus_path is None:
            raise coded(IATextoError, "corpusNotLoaded")
        # Primeiro tenta lazy-load do pickle do Context. Sobrevive a
        # restart de backend sem reexecutar load/preprocess/...
        if not _try_lazy_load(session):
            execute_load(session)
        else:
            # Lazy load bem-sucedido: persiste completed_stages em meta.json
            # agora, pois o for-loop abaixo vai pular todos os stages (já
            # completos) e _persist_meta nunca seria chamada — deixando
            # meta.json com completed_stages=[] para sempre.
            _persist_meta(session)

    # ``force=True`` invalida target + downstream para que o loop abaixo
    # NÃO pule eles via o ``if stage_id in session.completed_stages``.
    # Aplicado depois do bootstrap do orchestrator porque precisamos do
    # ``folder`` para limpar os artifacts em disco.
    if force and target != "all":
        _invalidate_from(session, target)

    # Sincroniza config/nome_modelo no contexto do orquestrador com o
    # session.state atual. PATCH /state atualiza session.state mas não
    # propaga para o ctx interno — sem isso, re-rodar model após mudar
    # parâmetros de tópicos usaria a config da primeira execução.
    if session.orchestrator is not None:
        cfg = _config_do_session(session)
        nome_modelo = derive_nome_modelo(session.state.embed)
        session.orchestrator.update_config(cfg, nome_modelo)

    with session.lock:
        session.status = "running"
        session.error = None
        session.progresso = None
        session.interrompido = None

    inicio_run = time.monotonic()
    puladas: list[str] = []
    for stage_index, stage_id in enumerate(PIPELINE_STAGE_ORDER):
        if stage_index > target_index:
            break
        if stage_id in session.completed_stages:
            log.info("job %s: stage %r → pulando (já completo)", session.job_id, stage_id)
            puladas.append(stage_id)
            continue
        _registrar_puladas(puladas)
        if session.parada.is_set():
            _registrar_interrupcao(session, stage_id)
            return

        log.info("job %s: stage %r → executando", session.job_id, stage_id)
        with session.lock:
            session.current_stage = stage_id

        project_log.registrar_evento("stage.start", etapa=stage_id)
        inicio = time.perf_counter()
        try:
            with (
                project_log.na_etapa(stage_id),
                relatando(
                    _relator_da_sessao(session, stage_id, inicio_run),
                    _anunciador_da_sessao(session, stage_id),
                ),
            ):
                _run_one_stage(session, stage_id)
        except ExecucaoInterrompida:
            _registrar_interrupcao(session, stage_id)
            return
        except IATextoError as exc:
            log.warning(
                "job %s: stage %s raised %s: %s",
                session.job_id,
                stage_id,
                type(exc).__name__,
                exc,
                extra={"fora_do_log_do_projeto": True},
            )
            _registrar_falha_de_etapa(session, exc, stage_id)
            return
        except Exception as exc:
            log.exception(
                "job %s: stage %s failed with non-IATexto error",
                session.job_id,
                stage_id,
                extra={"fora_do_log_do_projeto": True},
            )
            _registrar_falha_de_etapa(session, exc, stage_id)
            return

        duracao_execucao = time.perf_counter() - inicio
        with session.lock:
            if stage_id not in session.completed_stages:
                session.completed_stages.append(stage_id)
            session.estado_executado[stage_id] = retrato(session.state)
            session.touch()
        # Persiste a nova lista de completed-stage para que um restart
        # de backend não perca a posição da progress bar.
        _persist_meta(session)
        _carimbar_versao(session, stage_id)
        registrar_analise(session)
        # Grava apenas o stage que acabou de rodar — evita re-serializar
        # arrays de embed (potencialmente centenas de MB) ao persistir
        # stages downstream como model. Stages anteriores já estão em
        # disco da rodada que os gerou.
        _persist_one_stage(session, stage_id)
        log.info(
            "job %s: stage %r executado em %.1f s (gravado em %.1f s)",
            session.job_id,
            stage_id,
            duracao_execucao,
            time.perf_counter() - inicio - duracao_execucao,
        )
        # Congela o sumário de tópicos recém-produzido: é ele que a
        # prévia da Etapa 06 mostra, e o refinamento da Etapa 07 (fusão,
        # exclusão, rótulos) não pode reescrevê-lo depois.
        if stage_id == "model":
            from iatexto.api.internal.results import snapshot_initial_topics

            snapshot_initial_topics(session)
            _persist_topic_stats(session)
        _registrar_conclusao(session, stage_id, duracao_execucao)

    _registrar_puladas(puladas)
    _finalizar_importacao(session)

    with session.lock:
        session.current_stage = None
        session.progresso = None
        # Um pedido que chegou depois do último ponto de parada não
        # interrompeu nada; não pode valer para o run seguinte.
        session.parada.clear()
        # ``complete`` é reservado para "modelo finalizado"; runs
        # parciais reportam ``running`` → voltam a ``created`` para
        # que o wizard saiba que há mais a fazer.
        session.status = "complete" if session.has_results() else "created"
        session.touch()


# Rabo do run para projetos importados: devolve os snapshots de
# coerência ao ``output_folder`` (que só passou a existir agora) e
# reaplica o diário de refino sobre o modelo recém-reconstruído.
#
# Só age quando o diário está marcado ``pending_replay`` — flag que
# apenas o import de projeto liga. Um re-run comum nunca reaplica: mudar
# parâmetros de tópicos renumera os tópicos, e ver o refino antigo
# voltar por cima seria surpresa, além de apontar para números que não
# existem mais.
def _finalizar_importacao(session: JobSession) -> None:
    from iatexto.api.internal import project_zip, refine_journal

    if "model" not in session.completed_stages:
        return
    if not refine_journal.read(session).get("pending_replay"):
        return
    project_zip.restore_staged_coherence(session)
    resultado = refine_journal.replay(session)
    if resultado:
        completo = resultado.get("applied") == resultado.get("total")
        project_log.registrar_evento(
            "refine.replayed",
            "ok" if completo else "warning",
            etapa="model",
            applied=resultado.get("applied"),
            total=resultado.get("total"),
            error=resultado.get("error"),
        )
    _aplicar_mascara_ativa(session)
    _persist_model_stage(session)


# Reaplica a máscara ativa sobre o modelo recém-reconstruído.
#
# A máscara viaja no pacote como dado autônomo, fora do diário, então
# nada a reaplicaria sozinha: sem isto o projeto importado voltaria com
# a máscara marcada como ativa na tela e os rótulos canônicos no modelo.
#
# Só no caminho do import, junto do replay. Um re-run comum renumera os
# tópicos — lá a máscara é marcada como defasada (ver
# ``_invalidate_from``) e espera revisão em vez de se aplicar por cima.
def _aplicar_mascara_ativa(session: JobSession) -> None:
    from iatexto.api.internal import masks, results

    folder = getattr(session, "folder", None)
    if folder is None or masks.nome_ativo(folder.root) is None:
        return
    results.aplicar_mascara_ativa(session)


# Carimba em ``meta.json["versao_por_etapa"]`` a versão do IATexto que
# calculou cada etapa, para se saber com que versão cada resultado foi
# produzido. Entradas de etapas
# defasadas ou zeradas ficam até a etapa rodar de novo: só valem as que
# estão em ``completed_stages``. Best-effort, como ``_persist_meta``.
def _carimbar_versao(session: JobSession, *stage_ids: str) -> None:
    from iatexto import __version__
    from iatexto.api.internal.workspace import Workspace

    folder = getattr(session, "folder", None)
    if folder is None:
        return
    ws = Workspace(root=folder.root.parent)
    try:
        versoes = dict(ws.read_meta(folder).get("versao_por_etapa") or {})
        versoes.update(dict.fromkeys(stage_ids, __version__))
        ws.write_meta(folder, versao_por_etapa=versoes)
    except OSError as exc:
        log.warning("Failed to stamp version for %s: %s", session.job_id, exc)


# Flush best-effort de ``completed_stages`` para ``meta.json``, junto
# com o tamanho da pasta — cada stage grava artefatos novos, então é um
# bom ponto natural para reavaliar o tamanho sem precisar de um choque
# dedicado. O card na tela de projetos lê o valor cacheado; nada recalcula
# isso a partir de um GET.
#
# Importa o workspace lazy para que o módulo ``_tasks`` permaneça
# desacoplado da camada de disco em testes unitários que exercitam
# :func:`execute_run` contra uma session feita à mão.
def _persist_meta(session: JobSession) -> None:
    from iatexto.api.internal.workspace import Workspace

    folder = getattr(session, "folder", None)
    if folder is None:
        return  # sessão só em memória
    ws = Workspace(root=folder.root.parent)
    try:
        ws.write_meta(
            folder,
            completed_stages=list(session.completed_stages),
            estado_executado=dict(getattr(session, "estado_executado", None) or {}),
        )
    except OSError as exc:
        log.warning("Failed to persist completed_stages for %s: %s", session.job_id, exc)
        return
    try:
        with session.lock:
            session.size_bytes = ws.refresh_size(folder)
    except OSError as exc:
        log.warning("Failed to refresh folder size for %s: %s", session.job_id, exc)


# Marca agora como a última análise do projeto (data "Analisado" da tela
# de projetos), em memória e no ``meta.json``. Chamada ao fim de cada
# stage e por ``refine_journal.record``; lazy-load, invalidação e liberar
# espaço não passam por aqui, porque não produzem análise nova.
def registrar_analise(session: JobSession) -> None:
    agora = datetime.now(UTC)
    with session.lock:
        session.analyzed_at = agora
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    from iatexto.api.internal.workspace import Workspace

    try:
        Workspace(root=folder.root.parent).write_meta(folder, analyzed_at=agora.isoformat())
    except OSError as exc:
        log.warning("Failed to persist analyzed_at for %s: %s", session.job_id, exc)


# Recomputa e cacheia o resumo do modelo vivo (documentos, classificados,
# tópicos) em ``meta.json``. Chamada ao fim do stage ``model`` e sempre
# que ``_persist_model_stage`` roda — ou seja, depois de toda operação de
# refino que muda a composição de tópicos (outliers, fusão, exclusão,
# restauração; ``labels``/``labels_pre_fusion`` não mudam composição, mas
# recalcular de novo é barato e evita uma exceção por caso especial).
#
# Existe porque calcular isso por projeto na lista exigiria materializar
# cada modelo — o pickle sozinho passa de 100 MB em alguns projetos deste
# workspace. Cachear em disco é o que permite ``GET /jobs`` continuar
# barato.
def _persist_topic_stats(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    from iatexto.api.internal.results import extract_topics

    try:
        resultado = extract_topics(session)
    except Exception as exc:
        log.warning("Failed to compute topic stats for %s: %s", session.job_id, exc)
        return
    stats = {
        "n_documents": resultado.n_documents,
        "n_classified": resultado.n_classified,
        "classified_pct": resultado.classified_pct,
        "n_topics": resultado.n_topics,
    }
    with session.lock:
        session.topic_stats = stats
    from iatexto.api.internal.workspace import Workspace

    try:
        Workspace(root=folder.root.parent).write_meta(folder, topic_stats=stats)
    except OSError as exc:
        log.warning("Failed to persist topic stats for %s: %s", session.job_id, exc)


# Filtra ``ctx["metadados"]`` (e ``ctx["raw_df"]``) preservando
# apenas as colunas que o wizard declarou em ``state.metadata.variables``.
#
# Sem este filtro, eliminar uma variável de contexto pela UI era
# puramente cosmético — o backend continuava com a coluna em
# ``metadados_df`` e tudo downstream (χ², AFC, painel de tópicos)
# operava sobre ela.
#
# Regras:
#
# - Se o usuário ainda não populou ``state.metadata.variables``
#   (lista vazia — caso típico antes de a Etapa 01 ser configurada),
#   não filtra nada. Sinaliza "todas as colunas valem".
# - Lista preenchida sem nenhuma categórica nem papel (o usuário excluiu
#   TODAS as variáveis de contexto) esvazia ``metadados``. Um retorno
#   antecipado nesse caso deixava as colunas excluídas no χ² e na AC.
# - Para outros estados, mantém só colunas cujos nomes batem com
#   pelo menos uma entrada de ``state.metadata.variables`` (matching
#   por ``column``, o nome original). A coluna NÃO é renomeada para o
#   rótulo do wizard: o rótulo é camada de exibição
#   (``metadata_labels.rotulos_do_wizard``), e renomear aqui obrigaria a
#   refazer o projeto a cada rótulo editado.
# - ``raw_df`` recebe o mesmo filtro mais ``"Texto"`` (preservado
#   para que o pipeline de texto continue funcionando).
def _apply_metadata_variable_filter(orch: Any, state: Any) -> None:
    try:
        wizard_vars = state.metadata.variables or []
    except AttributeError:
        return
    if not wizard_vars:
        return  # nada para filtrar — o user não curou a lista ainda

    # Particionar variáveis do wizard por papel:
    #   - categórica → fica em ``metadados_df`` (alimenta chi² / AFC /
    #     etc.)
    #   - descritiva → fica em ``metadados_df`` TAMBÉM, e por isso herda
    #     de graça o encurtamento de rótulo, o export da base e a linha
    #     de metadados do documento. O que a separa da categórica é a
    #     lista de nomes em ``metadados_descritivas``, que χ² e AFC usam
    #     para descartá-la: ela descreve o documento, não é hipótese a
    #     testar. Frame separado custaria refazer encurtamento e export.
    #   - temporal   → vira ``temporal_series`` (consumida pelo extrator
    #     de série temporal de tópicos; NÃO entra nas análises de
    #     contexto)
    #   - linguística → vira ``linguistica_series`` (alinha língua por
    #     linha pro pré-processamento multilíngue; ISO 639-1 validado
    #     em preprocess.step_orchestration)
    #   - tópico → vira ``topico_manual_series`` (rótulos pra
    #     modelagem supervisionada; consumida por step5b via
    #     ModelagemTopicos.topico_manual_series)
    #   - texto → IGNORADA aqui: ela já saiu de ``metadados`` no
    #     próprio LoadStage, que a promoveu a coluna ``Texto``. Sem o
    #     skip explícito ela cairia no ramo ``categórica`` e seria
    #     contada como variável de contexto que ninguém encontra.
    #
    # Variáveis SEM entrada no wizard são dropadas de ``metadados_df``.
    # ``raw_df`` mantém TODAS as colunas: alguns consumidores leem por nome
    # diretamente (ex.: state.df[coluna_lingua] no preprocess).
    categorica_cols, descritivas, role_columns = _particionar_variaveis_do_wizard(wizard_vars)

    ctx = orch.context
    overrides: dict[str, Any] = {}

    metadados = ctx.get("metadados")
    if metadados is not None:
        # Extrair séries paralelas ANTES de filtrar metadados, pra que
        # ``role_columns`` valores sumam em ``metadados`` sem perda.
        for csv_col, ctx_key in role_columns.items():
            if csv_col in metadados.columns:
                # Reset index pra que a série fique posicionalmente
                # alinhada com ``raw_df`` (consumidores indexam via
                # ``metadados_ids`` numa próxima etapa — posições
                # importam, labels não).
                overrides[ctx_key] = metadados[csv_col].reset_index(drop=True)

        cols_to_keep = {c for c in categorica_cols if c in metadados.columns}
        cols_to_drop = [c for c in metadados.columns if c not in cols_to_keep]
        if cols_to_drop:
            overrides["metadados"] = metadados.drop(columns=cols_to_drop)
            log.info(
                "partitioned metadados_df: kept %d column(s) of which %d descritiva, "
                "extracted %d role series, dropped %d column(s) not in wizard",
                len(cols_to_keep),
                len(descritivas),
                len(role_columns),
                len([c for c in cols_to_drop if c not in role_columns]),
            )
        # Sempre gravado, inclusive vazio: um /run depois de o usuário
        # retipar a variável de volta para categórica precisa limpar a
        # lista antiga, senão ela seguiria fora do χ².
        overrides["metadados_descritivas"] = descritivas

    # ``raw_df`` intencionalmente NÃO é filtrado — preserva a
    # superfície de leitura por nome (preprocess.coluna_lingua etc.).
    # Os papéis (temporal/linguística/tópico) ficam disponíveis em
    # DUAS formas: a série paralela no Context (canônico) e a coluna
    # original em raw_df.

    if overrides:
        orch._ctx = ctx.merged_with(overrides)


# Separa as variáveis do wizard em três grupos, sempre pela coluna
# ORIGINAL (``column``; ``name`` só em projeto antigo sem ela): colunas que
# ficam em ``metadados`` (categóricas e descritivas), as descritivas entre
# elas, e colunas de papel (coluna → chave do contexto). A variável de
# texto não entra como coluna: o LoadStage já a promoveu. Com duas ou mais
# fontes de texto, a binária de cada uma fica em ``metadados`` como
# categórica, porque é ela que diz de que fonte veio cada texto. Uma coluna
# ``Texto`` que não é fonte foi renomeada no carregamento e entra pelo nome
# novo (``coluna_normalizada``); pelo nome do arquivo ela sumia sem aviso.
# A coluna de papel (temporal, idioma, tópico manual) vira a série dela E
# fica em ``metadados`` como descritiva:
# descreve o documento na linha de variáveis, no filtro do leitor e na
# planilha exportada, sem entrar no χ² nem na AC.
def _particionar_variaveis_do_wizard(
    wizard_vars: list[Any],
) -> tuple[list[str], list[str], dict[str, str]]:
    categorica_cols: list[str] = binarias_das_fontes(wizard_vars)
    fontes = fontes_de_texto(wizard_vars)
    descritivas: list[str] = []
    role_columns: dict[str, str] = {}
    for v in wizard_vars:
        name = getattr(v, "name", None)
        vtype = str(getattr(v, "type", None))
        if not name or vtype in ("texto", "excluído"):
            continue
        csv_col = coluna_normalizada(str(getattr(v, "column", None) or name), fontes)
        ctx_key = _CHAVE_DO_PAPEL.get(vtype)
        if ctx_key is not None:
            role_columns[csv_col] = ctx_key
        categorica_cols.append(csv_col)
        if vtype == "descritiva" or ctx_key is not None:
            descritivas.append(csv_col)
    return categorica_cols, descritivas, role_columns


_CHAVE_DO_PAPEL = {
    "temporal": "temporal_series",
    "linguística": "linguistica_series",
    "tópico": "topico_manual_series",
}


# Projeto reaberto: recria as chaves que o filtro do wizard deriva e que
# o LoadStage não persiste. Sem isso a Etapa 06 supervisionada falhava
# com "Manual topics column ... not found", porque a coluna de tópico
# sai de ``metadados`` de propósito. As séries de papel viram loaders
# sob demanda sobre ``raw_df`` (todas as colunas, mesmo índice
# posicional de ``metadados``); as descritivas passam pelo mapa de
# rótulos persistido, como no ``_apply_metadata_label_shortening``.
def _restaurar_derivados_do_wizard(orch: Any, state: Any) -> None:
    try:
        wizard_vars = state.metadata.variables or []
    except AttributeError:
        return
    if not wizard_vars:
        return
    _, descritivas, role_columns = _particionar_variaveis_do_wizard(wizard_vars)
    ctx = orch.context
    for csv_col, ctx_key in role_columns.items():
        if ctx_key not in ctx and hasattr(ctx, "add_loader"):
            ctx.add_loader(ctx_key, _loader_de_serie_de_papel(orch, csv_col))
    if "metadados_descritivas" not in ctx:
        rotulos = ctx.get("metadados_rotulos") or {}
        orch._ctx = ctx.merged_with(
            {"metadados_descritivas": _renomear_descritivas(descritivas, rotulos)}
        )


# Loader de uma série de papel lida de ``raw_df``; ``None`` quando a
# coluna sumiu do corpus, que é o mesmo sinal de "sem série" do filtro.
def _loader_de_serie_de_papel(orch: Any, csv_col: str) -> Any:
    def carregar() -> Any:
        raw_df = orch.context.get("raw_df")
        if raw_df is None or csv_col not in raw_df.columns:
            return None
        return raw_df[csv_col].reset_index(drop=True)

    return carregar


# Encurta os rótulos de metadado — valores categóricos e nomes de coluna
# — dentro do teto configurado na Etapa 02.
#
# Roda uma vez só, aqui, porque o rótulo composto ``"{coluna}: {valor}"``
# que ``chi2.dummies_esparsas`` produz é o mesmo string que alimenta χ², AC, rede
# tripartite, textos característicos e hover do UMAP: encurtar na fonte
# faz todas essas superfícies herdarem o rótulo curto sem nenhuma delas
# saber do assunto. Cortar em cada superfície, além de repetitivo,
# arriscaria fundir duas modalidades numa dummy só.
#
# O mapa curto → original vai para ``ctx["metadados_rotulos"]``, de onde
# o export da base classificada reconstrói os valores íntegros.
def _apply_metadata_label_shortening(orch: Any, state: Any) -> None:
    ctx = orch.context
    metadados = ctx.get("metadados")
    if metadados is None or getattr(metadados, "columns", None) is None:
        return
    if len(metadados.columns) == 0:
        return

    limite = _limite_de_rotulo(state)
    encurtado, rotulos = encurtar_metadados(metadados, limite)
    overrides: dict[str, Any] = {"metadados": encurtado, "metadados_rotulos": rotulos}
    descritivas = ctx.get("metadados_descritivas")
    if descritivas:
        overrides["metadados_descritivas"] = _renomear_descritivas(descritivas, rotulos)
    orch._ctx = ctx.merged_with(overrides)


# A lista de descritivas guarda NOMES DE COLUNA, e o encurtamento acabou
# de renomear parte delas — sem esta tradução, uma descritiva de nome
# longo voltaria a entrar no χ², porque a coluna encurtada não casaria
# com nenhum item da lista.
def _renomear_descritivas(descritivas: list[str], rotulos: dict) -> list[str]:
    curto_de = {original: curto for curto, original in (rotulos.get("colunas") or {}).items()}
    return [curto_de.get(nome, nome) for nome in descritivas]


# Teto de caracteres do rótulo, vindo do wizard. Estado antigo (sem o
# campo) e valor inválido caem no default do módulo.
def _limite_de_rotulo(state: Any) -> int:
    try:
        limite = int(getattr(state.metadata, "max_chars_rotulo", LIMITE_ROTULO))
    except (AttributeError, TypeError, ValueError):
        return LIMITE_ROTULO
    return limite if limite >= 12 else LIMITE_ROTULO


# Persiste os outputs de cada stage completed em
# ``<projeto>/artifacts/<stage_id>/``. Cada stage dona sua serialização via ``Stage.persist``.
def _persist_pipeline(session: JobSession) -> None:
    if session.orchestrator is None:
        return
    folder = getattr(session, "folder", None)
    if folder is None:
        return  # sessões de teste só em memória
    try:
        with session.modelo_lock:
            session.orchestrator.persist_completed(_artifacts_root(folder))
    except Exception as exc:
        log.warning("Pipeline persist failed for %s: %s", session.job_id, exc)


# Persiste um único stage pelo id. Usada pelo loop de ``execute_run``
# para gravar apenas o stage que acabou de rodar — evitar re-dumpar
# arrays de embed/vectorize ao persistir stages downstream (model).
def _persist_one_stage(session: JobSession, stage_id: str) -> None:
    if session.orchestrator is None:
        return
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    try:
        with session.modelo_lock:
            session.orchestrator.persist_stage(stage_id, _artifacts_root(folder))
    except Exception as exc:
        log.warning("Stage %s persist failed for %s: %s", stage_id, session.job_id, exc)


# Persiste apenas o stage ``model`` — o modelo vivo depois de uma operação
# de refino (fusão, outliers, rótulos) que o mutou in-place, mais o resumo
# e o tamanho da pasta. Reescrever só o model é muito mais rápido do que
# ``_persist_pipeline`` (evita re-dump dos arrays de embed).
def _persist_model_stage(session: JobSession) -> None:
    persistir_modelo(session)
    atualizar_resumo_do_projeto(session)


# Grava o modelo vivo. Os endpoints de refino chamam DENTRO da requisição,
# e não em segundo plano: o Electron mata o backend na hora ao fechar, e
# um dump pendente se perdia. A reabertura juntava então o modelo de antes
# do refino com máscaras, diário e arquivos de ``cache/`` que já
# descreviam o de depois. Custa 0,12 s em 9 mil documentos e ~0,4 s em 75
# mil (sem compressão), e a gravação é atômica (``.tmp`` + ``os.replace``).
def persistir_modelo(session: JobSession) -> None:
    if session.orchestrator is None:
        return
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    try:
        with session.modelo_lock:
            session.orchestrator.persist_stage("model", _artifacts_root(folder))
    except Exception as exc:
        log.warning("Model stage persist failed for %s: %s", session.job_id, exc)


# Resumo de tópicos e tamanho em disco, que toda mutação do modelo vivo
# deixa obsoletos. Só informativos: podem rodar em segundo plano.
def atualizar_resumo_do_projeto(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    _persist_topic_stats(session)
    from iatexto.api.internal.workspace import Workspace

    try:
        with session.lock:
            session.size_bytes = Workspace(root=folder.root.parent).refresh_size(folder)
    except OSError as exc:
        log.warning("Failed to refresh folder size for %s: %s", session.job_id, exc)


# Reconstrói o orchestrator a partir dos arquivos de artifact em
# ``<projeto>/artifacts/``. Source of truth dos completed_stages = a
# existência dos manifest.json em cada subpasta.
#
# Retorna True se ao menos um stage foi restaurado. False = arrancar
# do zero via :func:`execute_load`.
def _try_lazy_load(session: JobSession) -> bool:
    folder = getattr(session, "folder", None)
    if folder is None:
        return False
    artifacts_root = _artifacts_root(folder)
    if not artifacts_root.exists():
        return False

    cfg = _config_do_session(session)
    nome_modelo = derive_nome_modelo(session.state.embed)
    orch = Orchestrator(config=cfg, nome_modelo=nome_modelo)
    # ``input_path`` mantém o caminho do corpus
    # acessível para stages re-executados (load pode ter sido
    # invalidado, ou um stage downstream precisar relocate-ar o original).
    input_path = str(session.corpus_path) if session.corpus_path else None
    # ``restore_from`` lê os manifests + popula LazyContext com loaders
    # — os artefatos não são lidos do disco até alguém ler a chave.
    # ``config`` + ``nome_modelo`` são semeados internamente a partir do
    # construtor do Orchestrator.
    orch.restore_from(
        artifacts_root,
        lazy=True,
        input_path=input_path,
        output_folder=str(folder.cache_dir),
    )
    if not orch.completed_stages:
        log.info(
            "job %s: lazy-load falhou — nenhum stage encontrado em %s; caindo para execute_load",
            session.job_id,
            artifacts_root,
        )
        return False

    _restaurar_derivados_do_wizard(orch, session.state)

    with session.lock:
        session.orchestrator = orch
        session.completed_stages = etapas_validas(
            orch.completed_stages, session.state, session.estado_executado
        )
    log.info(
        "job %s: lazy-load bem-sucedido; stages restaurados: %s",
        session.job_id,
        session.completed_stages,
    )
    return True


# Raiz dos artifacts dentro da pasta do projeto.
def _artifacts_root(folder) -> Path:
    return folder.artifacts_dir


# Etapas com artefatos: as válidas mais as defasadas que aguardam o
# próximo ``/run``.
def etapas_executadas(session: JobSession) -> set[str]:
    return set(session.completed_stages) | set(session.estado_executado)


# Primeira etapa (na ordem do pipeline) que tem artefatos mas está
# defasada, ou None.
def _primeira_etapa_defasada(session: JobSession) -> str | None:
    executadas = etapas_executadas(session)
    for stage_id in PIPELINE_STAGE_ORDER:
        if stage_id in executadas and stage_id not in session.completed_stages:
            return stage_id
    return None


# Dá retrato às etapas válidas que ainda não têm um, com o state
# vigente. Projetos anteriores a este registro chegam sem retrato; antes
# dele, toda mudança de parâmetro invalidava na hora, então uma etapa
# válida foi produzida exatamente pelo state em vigor. Chamar ANTES de
# gravar o state novo.
def completar_retratos(session: JobSession) -> None:
    with session.lock:
        for stage_id in session.completed_stages:
            session.estado_executado.setdefault(stage_id, retrato(session.state))


# Recalcula ``completed_stages`` para o state atual: sai o que ele
# defasou, volta o que ele deixou de defasar (parâmetro devolvido ao
# valor da última execução). Não apaga nada em disco.
def reavaliar_defasagem(session: JobSession) -> None:
    with session.lock:
        session.completed_stages = etapas_validas(
            etapas_executadas(session), session.state, session.estado_executado
        )
        session.current_stage = None
        session.error = None
        session.status = "complete" if session.has_results() else "created"


# Destino dos vetores do encoder quando o ``embed`` é invalidado, ANTES de
# apagar ``artifacts/embed/``. Com ``manter``, eles são movidos (sem
# cópia) para a vaga do cache da representação, que a Etapa 05 consome ao
# rodar: a chave gravada com eles decide se servem. Sem ``manter`` a vaga
# sai: "Re-executar" pede codificar de novo, e uma mudança a montante já a
# tornou inútil. Uma vaga deixada por uma execução interrompida também sai
# aqui, substituída ou descartada.
def _destino_da_representacao(output_folder, artifacts_root: Path, *, manter: bool) -> None:
    from iatexto.steps.embed.representation_cache import (
        descartar_representacao,
        pasta_cache_representacao,
        preservar_representacao,
    )

    pasta = pasta_cache_representacao(output_folder)
    if manter:
        preservar_representacao(artifacts_root / "embed", pasta)
    else:
        descartar_representacao(pasta)


# Apaga ``retratos/`` inteira: tudo ali descreve o modelo que acabou de
# ser invalidado. Uma pasta inteira, e não uma lista de nomes, para que
# um retrato novo não precise lembrar de se inscrever no descarte.
def _apagar_retratos(session: JobSession, folder) -> None:
    try:
        shutil.rmtree(folder.retratos_dir)
    except FileNotFoundError:
        return
    except OSError as exc:
        log.warning("Failed to discard model snapshots in %s: %s", session.job_id, exc)


# Invalida ``target`` + todos os stages downstream. Pop deles em
# ``completed_stages`` (na session E no orchestrator) e descarte dos
# artifacts em disco. Usado por ``execute_run(force=True)`` para que o
# botão "Re-executar" do wizard funcione mesmo quando a config não
# mudou (PATCH /state já invalida via ``defasagem.STATE_SECTION_INVALIDATES_FROM``;
# force cobre o caso "quero rodar de novo sem mudar nada").
#
# ``output_folder`` é lido ANTES de purgar o contexto: ele é artefato do
# ``load``, e numa invalidação que começa no load a purga o apaga. Lido
# depois, vinha ``None`` e toda a limpeza de ``cache/`` era pulada em
# silêncio — os escores do modelo anterior sobreviviam e voltavam como
# NaN nos documentos que mudaram de tópico.
#
# ``manter_representacao`` preserva os vetores do encoder quando a
# invalidação começa no próprio ``embed``: é o ``/run`` de uma Etapa 05
# defasada, e se só o UMAP mudou a reexecução os reaproveita (ver
# ``_destino_da_representacao``).
def _invalidate_from(
    session: JobSession, stage_id: str, *, manter_representacao: bool = False
) -> None:
    if stage_id not in PIPELINE_STAGE_ORDER:
        return
    idx = PIPELINE_STAGE_ORDER.index(stage_id)
    invalidated = set(PIPELINE_STAGE_ORDER[idx:])
    output_folder = getattr(session, "output_folder", None)

    with session.lock:
        session.completed_stages = [s for s in session.completed_stages if s not in invalidated]
        retratos = getattr(session, "estado_executado", None) or {}
        for s in invalidated:
            retratos.pop(s, None)
        if session.orchestrator is not None:
            # Espelha a invalidação no orchestrator: remove de
            # ``_completed`` E purga do contexto as chaves dos stages
            # invalidados (data eager + loaders lazy). Sem o purge, um
            # LazyContext restaurado do disco mantinha loaders apontando
            # para artifacts que acabamos de apagar abaixo, e o próximo
            # run estourava FileNotFoundError em ``merged_with``.
            session.orchestrator.invalidate_stages(invalidated)
    # Apaga só as subpastas dos stages invalidados — preserva os artifacts
    # de stages anteriores no disco.
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    artifacts_root = _artifacts_root(folder)
    if "embed" in invalidated:
        _destino_da_representacao(
            output_folder, artifacts_root, manter=manter_representacao and stage_id == "embed"
        )
    for s in invalidated:
        stage_dir = artifacts_root / s
        if stage_dir.exists():
            try:
                shutil.rmtree(stage_dir)
            except OSError as exc:
                log.warning(
                    "Failed to discard artifacts for stage %s in %s: %s",
                    s,
                    session.job_id,
                    exc,
                )
    # ``embed`` invalidado → as projeções UMAP 2D/3D cacheadas em
    # session.output_folder (umap{2,3}d_{doc,word}.npy) ficaram obsoletas.
    # Esses arquivos vivem em ``cache/``, fora de artifacts/<stage>/,
    # então o rmtree acima não os alcança — sem isso, resultados
    # apontariam para vetores reduzidos com o UMAP/backend antigo mesmo
    # após reexecutar a Etapa 05 com configs novas.
    if "embed" in invalidated and output_folder:
        # A árvore do HDBSCAN em cache é chaveada pelo hash dos vetores,
        # então nunca seria lida de novo — apagar só libera o disco.
        from iatexto.steps.model.utils.cluster import pasta_cache_hdbscan

        shutil.rmtree(pasta_cache_hdbscan(output_folder), ignore_errors=True)
        for dims in (2, 3):
            for kind in ("doc", "word"):
                npy_path = Path(output_folder) / f"umap{dims}d_{kind}.npy"
                if npy_path.exists():
                    try:
                        npy_path.unlink()
                    except OSError as exc:
                        log.warning(
                            "Failed to discard UMAP cache %s in %s: %s",
                            npy_path,
                            session.job_id,
                            exc,
                        )
    # ``vectorize`` invalidado → o conjunto de documentos pode mudar (a
    # retenção decide quais segmentos viram documento), e o cache de
    # textos ``corpus_bruto.*`` descreve o conjunto antigo. A impressão
    # digital já impede que ele seja servido; apagar só libera o disco.
    # Falhar aqui é esperado no Windows se um leitor ainda o mapeia.
    if "vectorize" in invalidated and output_folder:
        for sufixo in ("jsonl", "offsets", "hash"):
            try:
                (Path(output_folder) / f"corpus_bruto.{sufixo}").unlink(missing_ok=True)
            except OSError as exc:
                log.warning("Failed to discard corpus cache in %s: %s", session.job_id, exc)
    # A invalidação sempre alcança ``model`` (anchor + downstream, e
    # model é o último stage) — o relatório cacheado e os artefatos que
    # descrevem o modelo anterior (o sumário congelado da prévia da
    # Etapa 06, a figura pré-fusão da Etapa 08 e a matriz de coerência
    # medida sobre eles) ficaram obsoletos. Todos vivem em ``retratos/``,
    # que sai inteira mais abaixo; sem isso o wizard mostraria tópicos de
    # um modelo que não existe mais.
    discard_cached_report(session)
    # O diário de refino descreve operações sobre o modelo que acabou de
    # ser invalidado, e seus números de tópico não valem para o que vier
    # a seguir. Mantê-lo faria um replay futuro renomear tópicos alheios.
    from iatexto.api.internal import masks, refine_journal

    refine_journal.clear_entries(session)
    # As máscaras de rótulos sofrem da mesma renumeração, mas NÃO são
    # apagadas junto: traduzir ou recategorizar dezenas de tópicos é
    # trabalho humano caro, e o diário é recuperável de graça enquanto a
    # máscara não é. Ficam marcadas como defasadas, e a Etapa 07 pede a
    # revisão em vez de o app decidir sozinho pela perda.
    #
    # Mesma exceção do diário: um projeto recém-importado ainda não
    # descreve modelo nenhum desta máquina, e a reconstrução usa a mesma
    # semente — os números de tópico vão bater. Marcar aqui poria um
    # aviso de defasagem em toda máscara que chega pelo pacote.
    if not refine_journal.read(session).get("pending_replay"):
        masks.marcar_defasadas(folder.root)
    # Os snapshots de exclusão e de fusão descrevem uma numeração que o
    # modelo novo não alcança mais — o próprio modelo perde os dele junto
    # com o refit.
    masks.descartar_snapshot_de_exclusao(folder.root)
    masks.descartar_snapshot_de_fusao(folder.root)
    # O resumo cacheado (documentos/classificados/tópicos) descreve o
    # mesmo modelo que acabou de sumir — mantê-lo mostraria números de um
    # modelo que não existe mais na tela de projetos.
    with session.lock:
        session.topic_stats = None
    from iatexto.api.internal.workspace import Workspace

    try:
        ws = Workspace(root=folder.root.parent)
        ws.write_meta(folder, topic_stats=None)
        with session.lock:
            session.size_bytes = ws.refresh_size(folder)
    except OSError as exc:
        log.warning("Failed to clear cached stats for %s: %s", session.job_id, exc)
    _apagar_retratos(session, folder)
    if output_folder:
        # O cache de escores por segmento (N-TF-IDF/N-Simi/Chi2/Escore,
        # ``df_scores_v2.parquet``) também descreve a atribuição de
        # tópicos do modelo anterior. Os endpoints de refine já o
        # invalidam via ``_invalidate_scores``, mas um re-run forçado do
        # stage ``model`` (botão "Re-executar", ou PATCH /state que muda
        # parâmetros de tópicos) passava batido por esse ponto — se o
        # novo modelo produzisse o mesmo número de segmentos,
        # ``_try_restore_scores`` reaproveitava silenciosamente o
        # parquet da rodada anterior sob os tópicos novos.
        from iatexto.api.internal.results import (
            _apagar_caches_do_modelo_em_disco,
            _apagar_escores_em_disco,
        )

        try:
            _apagar_escores_em_disco(Path(output_folder))
        except OSError as exc:
            log.warning("Failed to discard stale scores cache in %s: %s", session.job_id, exc)
        # Fit da AFC e hover do UMAP. Os dois se validam pelo fingerprint
        # do modelo, então um resíduo nunca serve dado errado — mas fica
        # ocupando disco à toa até a próxima abertura do painel.
        try:
            _apagar_caches_do_modelo_em_disco(Path(output_folder))
        except OSError as exc:
            log.warning("Failed to discard stale AFC/UMAP caches in %s: %s", session.job_id, exc)
    _persist_meta(session)


# Apaga o relatório HTML cacheado (se houver). O ``/export/report``
# gera o "Relatório Final IATexto - <nome>.html" uma vez e serve o
# arquivo do disco nas chamadas seguintes — então QUALQUER mutação que
# afete o conteúdo do relatório precisa descartá-lo, senão o usuário
# exporta um relatório obsoleto sem aviso. Pontos de invalidação:
#   - ``_invalidate_from`` (re-run de model por PATCH /state ou force)
#   - operações de refinamento (fusão / outliers / labels)
#   - PATCH /state na seção ``results`` (reportTopN, AFC, rede)
# Localiza por rglob a partir do root do projeto — não materializa o
# orchestrator (o ``output_folder`` exato vive no Context, que pode
# nem estar carregado).
def discard_cached_report(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    try:
        candidates = list(folder.root.rglob("Relat*Final*IATexto*.html"))
    except OSError:
        return
    for path in candidates:
        try:
            path.unlink()
            log.info("Discarded cached report %s for job %s", path.name, session.job_id)
        except OSError as exc:
            log.warning(
                "Failed to discard cached report %s for job %s: %s",
                path,
                session.job_id,
                exc,
            )


# Apaga TODOS os artifacts persistidos. Chamado quando o usuário muda
# config (PATCH /state) ou re-uploada o corpus — qualquer pipeline
# fitada anteriormente fica obsoleta.
def discard_persisted_pipeline(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    try:
        Orchestrator.discard_artifacts(_artifacts_root(folder))
    except Exception as exc:
        log.warning("Failed to discard artifacts for %s: %s", session.job_id, exc)


# --------------------------------------------------------------------- #
# Internals por stage                                                   #
# --------------------------------------------------------------------- #


# Dirige um stage através do :class:`Orchestrator`.
#
# O orquestrador é o dono da cadeia canônica de stages e do
# threading do ``Context``; esse helper só pede para o
# orquestrador da session rodar até ``stage_id``. Consumers
# downstream (``api/internal/results.py``, ``api/internal/pdf.py``,
# endpoints de refine) leem o estado via properties em
# ``JobSession`` (``session.bow``, ``session.modelo``, etc.) que
# delegam para ``session.orchestrator.context``.
#
# Stages já em ``session.completed_stages`` não rodam de novo —
# o orquestrador pula eles baseado na própria lista
# ``_completed``, que semeamos a partir da session para
# continuidade entre requests.
def _run_one_stage(session: JobSession, stage_id: str) -> None:
    # O orchestrator é o state container. Já foi construído por
    # execute_load (ou por execute_run se foi invalidado). Aqui só
    # invoca o stage.
    assert session.orchestrator is not None  # checado em execute_run

    try:
        session.orchestrator.run(target=stage_id)
    except OrchestratorError as exc:
        raise IATextoError(str(exc)) from exc

    # Re-rodar ``load`` (botão "Re-executar") republica ``metadados``
    # cru no contexto. Sem reaplicar as duas passadas do wizard aqui, o
    # projeto voltaria a rodar com as colunas não curadas e com rótulos
    # longos — e o mapa de rótulos ficaria descrevendo valores que não
    # existem mais.
    if stage_id == "load":
        _apply_metadata_variable_filter(session.orchestrator, session.state)
        _apply_metadata_label_shortening(session.orchestrator, session.state)

    # Espelha a visão do orquestrador de volta na session para os
    # endpoints de progress-bar / status. O orquestrador pode ter
    # marcado stages como completos que a session não sabia (e.g.
    # ``load`` é auto-flageado na construção).
    for name in session.orchestrator.completed_stages:
        if name not in session.completed_stages:
            session.completed_stages.append(name)


__all__ = ["PIPELINE_STAGE_ORDER", "execute_load", "execute_load_registrado", "execute_run"]
