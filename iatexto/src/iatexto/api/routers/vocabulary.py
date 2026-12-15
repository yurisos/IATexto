from __future__ import annotations
from typing import Literal
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status
from iatexto.api._deps import (
    _com_pipeline,
    _http_errors,
    _require_session,
    _require_stage,
    get_store,
)
from iatexto.api.internal.arquivo_de_tabelas import MEDIA_CSV
from iatexto.api.internal.custom_words import (
    motivos_das_stopwords,
    resolver_linhas_do_vocabulario,
)
from iatexto.api.internal.export_de_tabelas import palavras_vazias_ordenadas, vocabulario_ordenado
from iatexto.api.internal.exports import _safe_export_name
from iatexto.api.internal.planilha import MEDIA_XLSX
from iatexto.api.internal.store import InMemoryJobStore
from iatexto.api.internal.tasks import etapas_executadas
from iatexto.api.internal.texts import normalizacao_da_propria
from iatexto.api.schemas import (
    ExcludedPassagesPage,
    FormaAssociada,
    PreprocPreviewRequest,
    PreprocPreviewResult,
    SegmentPreviewRequest,
    SegmentPreviewResult,
    SegmentStatsResult,
    StopCandidatesRequest,
    StopCandidatesResult,
    StopwordRow,
    StopwordsPage,
    VocabularyStatsPage,
    VocabularyStatsRow,
)
from iatexto.documentos import documentos_por_texto
from iatexto.i18n import coded_message, tr
from iatexto.termos import nome_do_emoji

# Router de vocabulario - tabelas da Etapa 04, stats de segmentacao e preview.


router = APIRouter(prefix="/api")


# Índices [start, end) de uma página, tolerando ``page``/``page_size``
# negativos ou zero (clamp para 0/1). Compartilhado pelas tabelas
# paginadas da Etapa 04.
def _page_bounds(page: int, page_size: int) -> tuple[int, int]:
    start = max(0, page) * max(1, page_size)
    return start, start + max(1, page_size)


# Tabelas paginadas da Etapa 04.
# ``stats_vocabulario_df`` é construído em ``BowStage`` (pacote ``vectorize``); colunas:
# index=palavra, "Contingência (N)", "Frequência (F)", "TF-IDF médio (0-1)".
# Tabela ordenada por F desc.
@router.get(
    "/jobs/{job_id}/results/vocabulary/stats",
    response_model=VocabularyStatsPage,
)
def results_vocabulary_stats(
    job_id: str,
    page: int = 0,
    page_size: int = 20,
    q: str = "",
    sort_by: str = "frequencia",
    sort_dir: str = "desc",
    store: InMemoryJobStore = Depends(get_store),
) -> VocabularyStatsPage:
    session = _require_session(job_id, store)
    _require_stage(session, "vectorize")
    sorted_stats = vocabulario_ordenado(session, q, sort_by, sort_dir)
    if sorted_stats.empty:
        return VocabularyStatsPage(rows=[], page=page, page_size=page_size, total=0)
    total = len(sorted_stats)
    start, end = _page_bounds(page, page_size)
    slice_ = sorted_stats.iloc[start:end]

    # L1: ``dict_formas_associadas`` mapa palavra_processada →
    # {palavra_original: contagem}. Quando lemma/stem inativos, o dict
    # pode ainda existir mas com 1 entry por chave (caso degenerado).
    formas_dict = session.dict_formas_associadas or {}
    # Idiomas de origem de cada token; vazio fora do modo multilíngue.
    linguas_dict = session.linguas_por_token or {}
    # O que a normalização faz com a própria palavra desta linha, quando ela
    # também ocorre como forma no texto — ver ``_normalizacao_da_propria``.
    mapper = session.tokens_mapper or {}
    # Cap em 6 formas pra não inflar payload — front mostra "+N" quando
    # há mais formas distintas que isso (N = n_formas - len(enviadas)).
    MAX_FORMAS = 6

    rows = []
    for idx, row in slice_.iterrows():
        palavra = str(idx)
        formas = formas_dict.get(palavra, {}) or {}
        # Ordena por contagem desc; envia as top-N formas COM sua
        # contagem de ocorrências (é o que a coluna "Formas originais"
        # exibe — "forma (contagem)").
        formas_ordenadas = sorted(
            formas.items(),
            key=lambda x: int(x[1]) if x[1] is not None else 0,
            reverse=True,
        )
        formas_top = [
            FormaAssociada(
                forma=str(f),
                contagem=int(c) if c is not None else 0,
                nome_emoji=nome_do_emoji(str(f)),
            )
            for f, c in formas_ordenadas[:MAX_FORMAS]
        ]
        rows.append(
            VocabularyStatsRow(
                palavra=palavra,
                nome_emoji=nome_do_emoji(palavra),
                contingencia=int(row.get("Contingência (N)", 0) or 0),
                frequencia=int(row.get("Frequência (F)", 0) or 0),
                tfidf_medio=float(row.get("TF-IDF médio (0-1)", 0.0) or 0.0),
                n_formas=len(formas),
                formas_associadas=formas_top,
                linguas=list(linguas_dict.get(palavra, []) or []),
                **normalizacao_da_propria(palavra, mapper),
            )
        )
    return VocabularyStatsPage(rows=rows, page=page, page_size=page_size, total=total)


# Lista de stopwords RECONHECIDAS (que apareceram no corpus e foram
# removidas) com contagem. Vem do preprocess; ordenada por contagem desc.
@router.get(
    "/jobs/{job_id}/results/vocabulary/stopwords",
    response_model=StopwordsPage,
)
def results_vocabulary_stopwords(
    job_id: str,
    page: int = 0,
    page_size: int = 20,
    q: str = "",
    sort_by: str = "contagem",
    sort_dir: str = "desc",
    store: InMemoryJobStore = Depends(get_store),
) -> StopwordsPage:
    session = _require_session(job_id, store)
    _require_stage(session, "preprocess")
    reconhecidas = palavras_vazias_ordenadas(session, q, sort_by, sort_dir)
    total = len(reconhecidas)
    start, end = _page_bounds(page, page_size)
    slice_ = reconhecidas[start:end]

    # O motivo é calculado só para a página: a Etapa 04 o mostra ao passar o
    # cursor e o usa ao aplicar as marcações. Se o cálculo falhar, a tabela
    # sai sem ele em vez de sair vazia.
    formas = [str(sw) for sw, _ in slice_]
    try:
        motivos = motivos_das_stopwords(session, formas)
    except Exception:
        motivos = {}
    rows = [
        StopwordRow(stopword=str(sw), contagem=int(c), **motivos.get(str(sw), {}))
        for sw, c in slice_
    ]
    return StopwordsPage(rows=rows, page=page, page_size=page_size, total=total)


# Linhas do vocabulário que o usuário marcou como stopword, traduzidas para
# o que de fato vai para a lista. Ver ``api.internal.custom_words``.
@router.post(
    "/jobs/{job_id}/results/vocabulary/stop-candidates",
    response_model=StopCandidatesResult,
)
def results_vocabulary_stop_candidates(
    job_id: str,
    body: StopCandidatesRequest,
    store: InMemoryJobStore = Depends(get_store),
) -> StopCandidatesResult:
    session = _require_session(job_id, store)
    _require_stage(session, "vectorize")
    with _http_errors():
        linhas = resolver_linhas_do_vocabulario(session, body.palavras)
    return StopCandidatesResult(linhas=linhas)


# Após executar segment, a Etapa 02 chama este endpoint para mostrar
# ``n_textos`` (do load) vs ``n_paragrafos`` (após o split de parágrafos)
# vs ``n_segmentos`` (após os dois critérios) + ``foi_segmentado``
# (parágrafos / janela mudaram row count?) + ``linguas_utilizadas``
# (sentencizers que rodaram).
#
# 409 se segment nunca rodou; outros campos vêm direto da session. A
# etapa DEFASADA responde: os artefatos ficam até o próximo ``/run``, e o
# histograma da Etapa 02 continua de pé enquanto o usuário arrasta mín e
# máx (cada arrasto defasa a etapa).
@router.get(
    "/jobs/{job_id}/results/segment/stats",
    response_model=SegmentStatsResult,
)
def results_segment_stats(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
) -> SegmentStatsResult:
    session = _com_pipeline(_require_session(job_id, store))
    if "segment" not in etapas_executadas(session):
        _require_stage(session, "segment")
    textos = session.textos_df
    df_segmentado = session.df_segmentado
    n_textos = len(textos) if textos is not None else 0
    n_segmentos = len(df_segmentado) if df_segmentado is not None else 0
    kw = session.kwargs_processar_texto or {}
    return SegmentStatsResult(
        n_textos=n_textos,
        n_segmentos=n_segmentos,
        foi_segmentado=bool(session.foi_segmentado or False),
        linguas_utilizadas=list(session.linguas_utilizadas or []),
        n_paragrafos=int(session.n_paragrafos or 0),
        contagem_sentencas=dict(session.contagem_sentencas or {}),
        distribuicao=dict(session.distribuicao_segmentacao or {}),
        quebra_de_linha=_quebra_de_linha(kw) if kw else None,
        janela=bool(kw.get("aplicar_janela_deslizante")),
        n_segmentos_excluidos=int(session.n_segmentos_excluidos or 0),
        documentos_por_texto=documentos_por_texto(df_segmentado, n_textos),
        contagem_limpeza=dict(session.contagem_limpeza or {}),
    )


# Os trechos que ficaram fora da análise, em ``.xlsx`` ou CSV: o que a segmentação da
# última execução excluiu e, com a Etapa 03 executada, os documentos sem
# vocabulário válido. Com a etapa defasada, vale a execução anterior, como
# o histograma.
@router.get(
    "/jobs/{job_id}/results/segment/excluded",
    response_class=Response,
    responses={200: {"content": {MEDIA_XLSX: {}, MEDIA_CSV: {}}}},
)
def results_segment_excluded(
    job_id: str,
    formato: Literal["xlsx", "csv"] = Query("xlsx"),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    from iatexto.api.internal.package import arquivo_de_trechos_excluidos

    session = _require_session(job_id, store)
    if "segment" not in etapas_executadas(session):
        _require_stage(session, "segment")
    with _http_errors():
        corpo = arquivo_de_trechos_excluidos(session, accept_language, formato)
    if corpo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=coded_message("noExcludedPassages"))
    nome = _safe_export_name(session.name, tr(accept_language, "exports:files.excludedPassages"), formato)
    return Response(
        content=corpo,
        media_type=MEDIA_CSV if formato == "csv" else MEDIA_XLSX,
        headers={"Content-Disposition": f'attachment; filename="{nome}"'},
    )


# Página dos trechos que a segmentação da última execução excluiu, para o
# modal da Etapa 02, com filtro opcional por motivo.
@router.get(
    "/jobs/{job_id}/results/segment/excluded/list",
    response_model=ExcludedPassagesPage,
)
def results_segment_excluded_list(
    job_id: str,
    page: int = Query(default=0, ge=0),
    page_size: int = Query(default=15, ge=1, le=200),
    reason: Literal["short", "long", "noContent"] | None = None,
    store: InMemoryJobStore = Depends(get_store),
) -> ExcludedPassagesPage:
    from iatexto.api.internal.trechos_excluidos import pagina_da_segmentacao

    session = _require_session(job_id, store)
    if "segment" not in etapas_executadas(session):
        _require_stage(session, "segment")
    with _http_errors():
        return ExcludedPassagesPage(**pagina_da_segmentacao(session, reason, page, page_size))


# Quebra de linha com que a segmentação rodou, no vocabulário do front.
def _quebra_de_linha(kw: dict) -> str:
    if kw.get("segmentar_paragrafos"):
        return "paragraph"
    return "sentence" if kw.get("quebra_linha_como_sentenca") else "ignore"


# Dispara o pipeline de pré-processamento sobre os 300 primeiros
# caracteres do 1º documento do corpus e devolve original + processado.
# Chamado on-change (com debounce) pela coluna lateral da Etapa 03 —
# o usuário vê o efeito de cada toggle sem rodar o pipeline inteiro.
#
# 409 se o corpus ainda não foi carregado. 400 se a preview falha
# (lemma dict ausente, etc. — log no servidor).
@router.post(
    "/jobs/{job_id}/preview/preproc",
    response_model=PreprocPreviewResult,
)
def preview_preprocess_route(
    job_id: str,
    body: PreprocPreviewRequest,
    store: InMemoryJobStore = Depends(get_store),
) -> PreprocPreviewResult:
    from iatexto.api.internal.preview import preview_preprocess

    session = _com_pipeline(_require_session(job_id, store))
    if session.textos_df is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=coded_message("corpusNotLoaded"),
        )
    with _http_errors():
        result = preview_preprocess(
            session,
            body.preproc,
            max_chars=body.max_chars,
            doc_index=body.doc_index,
            cleaning=body.cleaning,
        )
    return PreprocPreviewResult(**result)


# Live preview da segmentação para a Etapa 02. Replica a lógica de
# ``segment.py`` num único documento sem rodar o pipeline.
@router.post(
    "/jobs/{job_id}/preview/segment",
    response_model=SegmentPreviewResult,
)
def preview_segment_route(
    job_id: str,
    body: SegmentPreviewRequest,
    store: InMemoryJobStore = Depends(get_store),
) -> SegmentPreviewResult:
    from iatexto.api.internal.preview import preview_segment

    session = _com_pipeline(_require_session(job_id, store))
    if session.textos_df is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=coded_message("corpusNotLoaded"),
        )
    with _http_errors():
        result = preview_segment(
            session, body.unit, max_chars=body.max_chars, doc_index=body.doc_index, lang=body.lang
        )
    return SegmentPreviewResult(**result)


# Quanto dos emojis do corpus o tokenizador do encoder escolhido na Etapa 05
# reconhece. ``null`` sem emojis no vocabulário, com a opção
# "Emojis como conteúdo" desligada, sem a Etapa 03 executada ou com o modelo
# ainda não baixado: nesses casos a tela não mostra aviso.
@router.get("/jobs/{job_id}/embed/emoji-coverage")
def emoji_coverage_route(
    job_id: str,
    model: str = Query(..., min_length=1),
    store: InMemoryJobStore = Depends(get_store),
) -> dict | None:
    from iatexto.api.internal.emoji_coverage import cobertura_de_emojis

    session = _require_session(job_id, store)
    cleaning = getattr(getattr(session.state, "unit", None), "cleaning", None)
    if not getattr(cleaning, "emojis_as_content", False):
        return None
    if "preprocess" not in session.completed_stages:
        return None
    return cobertura_de_emojis(model, session.dict_formas_associadas)
