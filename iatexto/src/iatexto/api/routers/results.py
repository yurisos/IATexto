from __future__ import annotations
import json
from typing import Annotated, Literal
from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Response, status
from iatexto.api._deps import (
    _http_errors,
    _require_session,
    _require_stage,
    get_store,
)
from iatexto.api.internal import project_log
from iatexto.api.internal.arquivo_de_tabelas import TabelaForaDoExcel
from iatexto.api.internal.corpus_texts import extract_corpus_facets, extract_corpus_texts
from iatexto.api.internal.export_de_vistas import rotulos_do_sobre, sobre_da_vista
from iatexto.api.internal.exports import _safe_export_name
from iatexto.api.internal.mapa_semantico import extract_semantic_map_data
from iatexto.api.internal.metadata_inventory import (
    com_rotulos_da_etapa01,
    extract_metadata_labels,
)
from iatexto.api.internal.network_exports import (
    _no_de_palavra,
    _no_enriquecido,
    arquivo_da_rede,
)
from iatexto.api.internal.results import (
    extract_afc_figure_data,
    extract_chi2_stats,
    extract_date_columns,
    extract_dendrogram,
    extract_dendrogram_figure_data,
    extract_dendrogram_pre_fusion_figure_data,
    extract_document_text,
    extract_edge_texts,
    extract_edge_texts_global,
    extract_embed_summary,
    extract_enriched_topics_network,
    extract_global_word_network,
    extract_highlighted_texts,
    extract_initial_topics,
    extract_lexical,
    extract_metadata_specificities,
    extract_metadata_texts,
    extract_metadata_texts_global,
    extract_metadata_topics,
    extract_pre_fusion_texts,
    extract_profile_cards,
    extract_time_series_data,
    extract_time_series_terms,
    extract_time_series_texts,
    extract_topic_detail,
    extract_topic_metadata,
    extract_topic_node_clouds,
    extract_topic_underrepresented_items,
    extract_topic_vocabulary,
    extract_topic_word_network,
    extract_topic_wordcloud,
    extract_topic_wordcloud_svg,
    extract_topics,
    extract_umap,
    extract_word_map_data,
    extract_word_neighbors,
    extract_word_specificities,
    extract_word_texts,
    extract_word_texts_global,
    extract_word_topics,
)
from iatexto.api.internal.store import InMemoryJobStore
from iatexto.api.internal.vocabulary_inventory import auditar_mascara, extract_vocabulary_core
from iatexto.api.schemas import (
    AfcFigureResult,
    Chi2StatsPage,
    CorpusFacetsResult,
    CorpusTextsResult,
    DateColumnsResult,
    DendrogramFigureResult,
    DendrogramResult,
    EmbedSummaryResult,
    EnrichedTopicsNetworkResult,
    GlobalWordNetworkResult,
    HighlightedTextsResult,
    LexicalResult,
    MetadataLabelsResult,
    ProfileCardsResult,
    SelecaoDeVariaveis,
    SemanticMapConfig,
    SemanticMapResult,
    SpecificitiesResult,
    TargetTopicsResult,
    TimeSeriesResult,
    TopicDetailResult,
    TopicMetadataResult,
    TopicNodeCloudsRequest,
    TopicNodeCloudsResult,
    TopicsResult,
    TopicUnderrepresentedResult,
    TopicVocabularyResult,
    TopicWordcloudResult,
    UmapResult,
    VocabularyCoreResult,
    VocabularyMaskAudit,
    WordMapResult,
    WordNeighborsResult,
)
from iatexto.i18n import error_detail, tr
from iatexto.topic_display import numero_de_exibicao

# Router de resultados - endpoints GET de leitura/visualizacao da Etapa 08 (Resultados).


router = APIRouter(prefix="/api")

# Formatos e modos de exportação de rede: GraphML, nós e ligações em
# ``.xlsx`` ou ``.csv`` e JSON
# node-link, como na tela ou completos. O ``Literal`` das rotas barra o
# formato inválido ANTES de a rede ser remontada.
FormatoDeRede = Literal["graphml", "xlsx", "csv", "json"]
ModoDeRede = Literal["tela", "completo"]

# Parâmetros das três redes, com as faixas dos menus ⚙ da Etapa 08. Tetos
# que dependem do modelo ficam sem ``le`` e são rebaixados na execução.
MetodoComunidades = Literal["louvain", "greedy_modularity", "leiden"]
_Percentil = Annotated[int | None, Query(ge=0, le=100)]
_ContagemMinima = Annotated[int | None, Query(ge=1)]
_Resolucao = Annotated[float | None, Query(ge=0.1, le=5)]
_Comunidades = Annotated[MetodoComunidades | None, Query()]
_JanelaDaRede = Annotated[int, Query(ge=0, le=20)]
# O coletor que o construtor da rede preenche: as ligações consideradas
# (as do desenho e as cortadas) e, no modo completo, os nós do escopo e
# todos os pares de peso > 0.
def _coletor_para(modo: str) -> dict:
    return {"completo": modo == "completo"}


# Arquivo de rede para download. As rotas de exportação repetem os
# parâmetros da rota de desenho porque o arquivo tem de descrever a mesma
# rede que está na tela — a montagem roda de novo, e é o preço de não
# manter grafos vivos em memória entre requisições. ``vista`` é a chave de
# ``exports:view.names`` (e do código em ``exports:files``); ``recorte``, o
# card (``r2``) e o tópico (``t03``); ``parametros``, os pares do "Sobre".
def _arquivo_de_rede(
    session,
    resultado,
    coletor,
    *,
    formato: str,
    modo: str,
    vista: str,
    recorte: list[str],
    atributos_do_no,
    parametros: dict,
    rotulos_comunidade: str | None = None,
    lang: str | None = None,
):
    parametros = {k: v for k, v in parametros.items() if v is not None}
    sobre = sobre_da_vista(
        session, lang, etapa="s8", vista=vista, modo=modo, parametros=list(parametros.items())
    )
    if modo == "completo" and parametros.get("centralidade_pos_mst"):
        sobre.append((tr(lang, "exports:view.about.measures"), tr(lang, "exports:view.about.measuresOnDrawing")))
    try:
        arquivo = arquivo_da_rede(
            resultado,
            coletor,
            formato=formato,
            modo=modo,
            atributos_do_no=atributos_do_no,
            tipo_padrao=getattr(resultado, "kind", "") or "",
            rotulos=_rotulos_de_comunidade(rotulos_comunidade),
            lang=lang,
            sobre=sobre,
            rotulos_sobre=rotulos_do_sobre(lang),
        )
    except TabelaForaDoExcel as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=error_detail(exc)) from exc
    recorte = [*recorte, "completo"] if modo == "completo" else recorte
    nome = _safe_export_name(
        session.name, tr(lang, f"exports:files.{vista}"), arquivo.extensao, recorte=recorte
    )
    return Response(
        content=arquivo.conteudo,
        media_type=arquivo.media,
        headers={"Content-Disposition": f'attachment; filename="{nome}"'},
    )


# Recorte do nome do arquivo de uma rede: o card e, na rede do tópico, o
# tópico pelo número de exibição.
def _recorte_da_rede(rede: int | None, topic_n: int | None = None) -> list[str]:
    partes = [] if rede is None else [f"r{int(rede)}"]
    if topic_n is not None:
        partes.append(f"t{numero_de_exibicao(topic_n):02d}")
    return partes


# Os rótulos das comunidades são batizados no navegador — automáticos a
# partir dos nós, ou digitados pelo usuário —, e chegam aqui como um mapa
# JSON de id para nome. O backend não os recalcula: repetir a regra em
# Python daria dois rótulos possíveis para a mesma comunidade, e o do
# arquivo não seria o que está na tela. Mapa malformado é ignorado — um
# rótulo inválido não é motivo para negar o download da rede.
def _rotulos_de_comunidade(bruto: str | None) -> dict[int, str]:
    if not bruto:
        return {}
    try:
        cru = json.loads(bruto)
    except (TypeError, ValueError):
        return {}
    if not isinstance(cru, dict):
        return {}
    rotulos: dict[int, str] = {}
    for chave, valor in cru.items():
        try:
            rotulos[int(chave)] = str(valor)
        except (TypeError, ValueError):
            continue
    return rotulos




@router.get("/jobs/{job_id}/results/lexical", response_model=LexicalResult)
def results_lexical(
    job_id: str,
    metric: str = "tfidf",
    top_n: int = 40,
    store: InMemoryJobStore = Depends(get_store),
) -> LexicalResult:
    session = _require_session(job_id, store)
    _require_stage(session, "vectorize")
    with _http_errors(value_error=status.HTTP_400_BAD_REQUEST):
        return extract_lexical(session, metric=metric, top_n=top_n)


@router.get("/jobs/{job_id}/results/topics", response_model=TopicsResult)
def results_topics(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> TopicsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        return extract_topics(session)


# Sumário congelado no fim da modelagem: os tópicos iniciais, com os
# rótulos automáticos do vocabulário. É o que a prévia da Etapa 06
# mostra — fusão, exclusão e rótulos personalizados são decisões da
# Etapa 07 e aparecem só nas telas seguintes, via ``/results/topics``.
@router.get("/jobs/{job_id}/results/topics/initial", response_model=TopicsResult)
def results_topics_initial(
    job_id: str, store: InMemoryJobStore = Depends(get_store)
) -> TopicsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        return extract_initial_topics(session)


@router.get("/jobs/{job_id}/results/topic/{topic_n}", response_model=TopicDetailResult)
def results_topic_detail(
    job_id: str, topic_n: int, store: InMemoryJobStore = Depends(get_store)
) -> TopicDetailResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_topic_detail(session, topic_n)


# Tabela de vocabulário do tópico — palavras significativas
# (filtradas por marcador de significância do χ²) com chi², contingência,
# freq global e tfidf médio. Espelha a tabela "Vocabulário do tópico"
# do relatório.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/vocabulary",
    response_model=TopicVocabularyResult,
)
def results_topic_vocabulary(
    job_id: str, topic_n: int, store: InMemoryJobStore = Depends(get_store)
) -> TopicVocabularyResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_topic_vocabulary(session, topic_n)


# Variáveis associadas ao tópico — categorias de metadado que o χ² aponta
# como sobrerrepresentadas nele, com contingência e significância. Aba
# irmã do vocabulário, servida à parte para não trafegar as duas juntas.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/metadata-associations",
    response_model=TopicMetadataResult,
)
def results_topic_metadata(
    job_id: str, topic_n: int, store: InMemoryJobStore = Depends(get_store)
) -> TopicMetadataResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_topic_metadata(session, topic_n)


# Termos e categorias sub-representados no tópico — a aba
# "Sub-representados" do Perfil.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/underrepresented",
    response_model=TopicUnderrepresentedResult,
)
def results_topic_underrepresented(
    job_id: str, topic_n: int, store: InMemoryJobStore = Depends(get_store)
) -> TopicUnderrepresentedResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_topic_underrepresented_items(session, topic_n)


# Os cards do Perfil de todos os tópicos: quantas linhas as abas Variáveis
# associadas e Sub-representados terão em cada um.
@router.get(
    "/jobs/{job_id}/results/profile-cards",
    response_model=ProfileCardsResult,
)
def results_profile_cards(
    job_id: str, store: InMemoryJobStore = Depends(get_store)
) -> ProfileCardsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        return extract_profile_cards(session)


# Tabela de Associações estatísticas (χ²) — escores e contingência lado a
# lado por linha, paginada e com busca server-side. O front lê o par que
# quiser sem outro request: ver ``extract_chi2_stats``.
@router.get(
    "/jobs/{job_id}/results/chi2-stats",
    response_model=Chi2StatsPage,
)
def results_chi2_stats(
    job_id: str,
    page: int = 0,
    page_size: int = 50,
    q: str = "",
    sort_by: str = "max_abs",
    sort_dir: str = "desc",
    store: InMemoryJobStore = Depends(get_store),
) -> Chi2StatsPage:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_chi2_stats(session, page, page_size, q, sort_by, sort_dir)


# Parâmetros de desenho da nuvem, os mesmos no PNG e no SVG: com valores
# diferentes o arranjo muda, e o arquivo baixado não seria a figura da tela.
def _parametros_da_nuvem(
    width: int = Query(1200, ge=200, le=2400),
    height: int = Query(450, ge=200, le=2400),
    max_words: int = Query(50, ge=5, le=200),
    forma: Literal["retangulo", "circulo"] = Query("retangulo"),
    relative_scaling: float = Query(0.4, ge=0, le=1),
    prefer_horizontal: float = Query(0.8, ge=0, le=1),
    min_font_size: int = Query(10, ge=4, le=120),
) -> dict[str, object]:
    return {
        "width": width,
        "height": height,
        "max_words": max_words,
        "forma": forma,
        "relative_scaling": relative_scaling,
        "prefer_horizontal": prefer_horizontal,
        "min_font_size": min_font_size,
    }


# Nuvem de palavras por tópico — gerada em memória (o grau de
# convergência N-TF-IDF/N-Simi/χ² mapeia intensidade
# da cor do tópico). Retorna PNG em base64.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/wordcloud",
    response_model=TopicWordcloudResult,
)
def results_topic_wordcloud(
    job_id: str,
    topic_n: int,
    parametros: dict[str, object] = Depends(_parametros_da_nuvem),
    store: InMemoryJobStore = Depends(get_store),
) -> TopicWordcloudResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_topic_wordcloud(session, topic_n, **parametros)


# A mesma nuvem em SVG, para download em vetor: cada palavra é um
# ``<text>``, com a fonte embutida, então imprime em qualquer resolução e
# abre editável no Illustrator/Inkscape. Rota separada da de PNG porque o
# corpo não é JSON e porque o SVG só é montado quando alguém baixa.
@router.get("/jobs/{job_id}/results/topic/{topic_n}/wordcloud.svg")
def results_topic_wordcloud_svg(
    job_id: str,
    topic_n: int,
    parametros: dict[str, object] = Depends(_parametros_da_nuvem),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        svg = extract_topic_wordcloud_svg(session, topic_n, **parametros)
    return Response(content=svg, media_type="image/svg+xml")


# Arranjos das nuvens dos nós da rede de tópicos, todos os tópicos pedidos
# numa chamada. POST porque a lista de tópicos vai no corpo.
@router.post(
    "/jobs/{job_id}/results/topic-node-clouds",
    response_model=TopicNodeCloudsResult,
)
def results_topic_node_clouds(
    job_id: str,
    pedido: TopicNodeCloudsRequest,
    store: InMemoryJobStore = Depends(get_store),
) -> TopicNodeCloudsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        return extract_topic_node_clouds(session, **pedido.model_dump())




# Matriz de linkage (UPGMA, scipy) sobre a matriz de distâncias
# de tópicos + metadados por folha. O frontend renderiza o
# dendrograma horizontal a partir das linhas de linkage.
# ``arvore=chd`` devolve a árvore das divisões da CHD, quando ela ainda
# representa os tópicos; senão, a de similaridade.
@router.get("/jobs/{job_id}/results/dendrogram", response_model=DendrogramResult)
def results_dendrogram(
    job_id: str,
    arvore: Literal["similaridade", "chd"] = Query("similaridade"),
    store: InMemoryJobStore = Depends(get_store),
) -> DendrogramResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        return extract_dendrogram(session, arvore=arvore)


# Dados da figura do dendrograma final — a figura é montada no frontend
# (src/charts/dendrogram.js); largura e demais estilos são client-side,
# só ``top_n`` recorta o cálculo. ``arvore=chd`` desenha a árvore das
# divisões da CHD, quando ela ainda representa os tópicos.
@router.get("/jobs/{job_id}/results/dendrogram/figure", response_model=DendrogramFigureResult)
def results_dendrogram_figure(
    job_id: str,
    top_n: int | None = Query(None, ge=2),
    arvore: Literal["similaridade", "chd"] = Query("similaridade"),
    store: InMemoryJobStore = Depends(get_store),
) -> DendrogramFigureResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        data = extract_dendrogram_figure_data(session, top_n=top_n, arvore=arvore)
    return DendrogramFigureResult(**data)


# Variante PRÉ-fusão dos dados do dendrograma — só existe quando o
# usuário já disparou ``/refine/fusion`` ao menos uma vez. Os rótulos
# pré-fusão são reaplicados a cada chamada, então editá-los em
# ``/refine/labels/pre-fusion`` reflete aqui na hora.
#
# 404 se nunca houve fusão (nada pra mostrar). 409 se o model stage
# nem rodou ainda.
@router.get(
    "/jobs/{job_id}/results/dendrogram/pre-fusion/figure",
    response_model=DendrogramFigureResult,
)
def results_dendrogram_pre_fusion_figure(
    job_id: str,
    arvore: Literal["similaridade", "chd"] = Query("similaridade"),
    store: InMemoryJobStore = Depends(get_store),
) -> DendrogramFigureResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    try:
        data = extract_dendrogram_pre_fusion_figure_data(session, arvore=arvore)
    except RuntimeError as exc:
        # "No pre-fusion snapshot" é um 404 (recurso não existe), não
        # um 400 (request mal-formado).
        message = str(exc)
        if (
            "pre-fusion snapshot" in message.lower()
            or "topic fusion has not run" in message.lower()
        ):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=message,
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=error_detail(exc)
        ) from exc
    return DendrogramFigureResult(**data)


# Colunas de metadados que contêm datas reconhecíveis — o seletor da
# série temporal lista só estas (evita o usuário escolher uma coluna
# não-temporal que só erraria ao clicar). 409 se o
# model stage ainda não rodou (a aba só existe nos Resultados).
@router.get(
    "/jobs/{job_id}/results/date-columns",
    response_model=DateColumnsResult,
)
def results_date_columns(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
) -> DateColumnsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    return DateColumnsResult(columns=extract_date_columns(session))


# Dados da série temporal de tópicos (contagem absoluta e relativa por
# bin) — a figura é montada no frontend (src/charts/time_series.js), que
# também recorta tópicos, top-N e absoluto/relativo sem nova requisição.
#
# Query params:
#     date_column   — nome da coluna em metadados_df (obrigatório).
#     n_bins        — qtde de bins do pd.cut (default 10).
#     date_format   — id de um formato do catálogo (``iatexto.datas``) ou
#                     ``ordinal``; ``None`` (default) usa o detectado. Um
#                     valor fora do catálogo é lido como strftime estrito
#                     (configurações antigas). No ``ordinal``, sem
#                     ``n_bins`` (ou 0) cada número vira um ponto; com
#                     ele, os números se juntam em intervalos.
#     divisao       — ``documentos``: intervalos com quantidades parecidas
#                     de documentos; ausente, de mesma largura.
#
# 404 se ``date_column`` não encontrada (key error). 400 se a coluna não
# contém datas reconhecíveis. 409 se model stage ainda não rodou.
@router.get("/jobs/{job_id}/results/topics/time-series", response_model=TimeSeriesResult)
def results_time_series(
    job_id: str,
    date_column: str = Query(...),
    n_bins: int | None = Query(None, ge=0, le=200),
    date_format: str | None = Query(None),
    divisao: str | None = Query(None),
    store: InMemoryJobStore = Depends(get_store),
) -> TimeSeriesResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with (
        project_log.acao_do_projeto(session),
        _http_errors(key_error=status.HTTP_404_NOT_FOUND),
    ):
        data = extract_time_series_data(
            session,
            date_column=date_column,
            n_bins=n_bins,
            date_format=date_format,
            divisao=divisao,
        )
    return TimeSeriesResult(**data)


# Documentos de um tópico num período da série temporal — o clique num
# ponto da linha. Repete os parâmetros de cálculo da série para contar os
# mesmos documentos que o ponto contou; ``period`` é o ``x`` do ponto.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/time-series-texts",
    response_model=HighlightedTextsResult,
)
def results_time_series_texts(
    job_id: str,
    topic_n: int,
    period: str = Query(...),
    date_column: str = Query(...),
    n_bins: int | None = Query(None, ge=0, le=200),
    date_format: str | None = Query(None),
    divisao: str | None = Query(None),
    term: str | None = Query(None),
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with (
        project_log.acao_do_projeto(session),
        _http_errors(key_error=status.HTTP_404_NOT_FOUND),
    ):
        return extract_time_series_texts(
            session,
            topic_n,
            period,
            date_column=date_column,
            n_bins=n_bins,
            date_format=date_format,
            divisao=divisao,
            term=term,
            search=search,
            offset=offset,
            limit=limit,
        )


# Os termos específicos de um ponto da série temporal (χ² do período
# diante do tópico) — os chips do modal do ponto. Mesmos parâmetros de
# cálculo da série.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/time-series-terms",
    response_model=SpecificitiesResult,
)
def results_time_series_terms(
    job_id: str,
    topic_n: int,
    period: str = Query(...),
    date_column: str = Query(...),
    n_bins: int | None = Query(None, ge=0, le=200),
    date_format: str | None = Query(None),
    divisao: str | None = Query(None),
    store: InMemoryJobStore = Depends(get_store),
) -> SpecificitiesResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with (
        project_log.acao_do_projeto(session),
        _http_errors(key_error=status.HTTP_404_NOT_FOUND),
    ):
        data = extract_time_series_terms(
            session,
            topic_n,
            period,
            date_column=date_column,
            n_bins=n_bins,
            date_format=date_format,
            divisao=divisao,
        )
    return SpecificitiesResult(**data)


# Lista de seleção de uma rota de AC ou de rede: a do corpo do POST
# (``SelecaoDeVariaveis``) quando vier, senão a da query string; vazia
# vira ``None`` (todas / nenhuma exclusão).
def _lista(selecao, campo: str, da_query: list[str]) -> list[str] | None:
    do_corpo = getattr(selecao, campo, None) if selecao is not None else None
    return (do_corpo or da_query) or None


# Dados da figura AFC — a figura é montada no frontend (src/charts/afc.js).
# ``min_presenca_palavra`` é o único parâmetro que refaz o ajuste da CA
# (entra na chave do cache de fit); ``n_dim`` e os ``top_n_*`` só recortam
# coordenadas já calculadas; os tetos dos ``top_n_*`` dependem do modelo
# e ficam sem ``le``.
@router.api_route(
    "/jobs/{job_id}/results/afc/figure",
    methods=["GET", "POST"],
    response_model=AfcFigureResult,
)
def results_afc_figure(
    job_id: str,
    exibir_topicos: bool = Query(True),
    exibir_palavras: bool = Query(True),
    exibir_metadados: bool = Query(False),
    metadados_selecionados: list[str] = Query(default=[]),
    categorias_excluidas: list[str] = Query(default=[]),
    selecao: SelecaoDeVariaveis | None = Body(None),
    reduzir_extremos: bool = Query(False),
    n_dim: int = Query(2, ge=2, le=3),
    min_presenca_palavra: int | None = Query(None, ge=1, le=100),
    top_n_cont_topicos: int = Query(0, ge=0),
    top_n_cont_palavras: int = Query(0, ge=0),
    top_n_cont_metadados: int = Query(0, ge=0),
    store: InMemoryJobStore = Depends(get_store),
) -> AfcFigureResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        data = extract_afc_figure_data(
            session,
            exibir_topicos=exibir_topicos,
            exibir_palavras=exibir_palavras,
            exibir_metadados=exibir_metadados,
            metadados_selecionados=_lista(selecao, "metadados_selecionados", metadados_selecionados),
            categorias_excluidas=_lista(selecao, "categorias_excluidas", categorias_excluidas),
            reduzir_extremos=reduzir_extremos,
            n_dim=n_dim,
            min_presenca_palavra=min_presenca_palavra,
            top_n_cont_topicos=top_n_cont_topicos,
            top_n_cont_palavras=top_n_cont_palavras,
            top_n_cont_metadados=top_n_cont_metadados,
        )
    return AfcFigureResult(**data)


# Textos representativos do tópico com marcação inline em spans
# estruturados (não HTML). Cada span carrega ``marks`` ⊆ {tfidf,
# simi, chi2} — vazio para texto puro. Front estiliza por combinação
# de marks (cor, intensidade derivada de ``len(marks)``).
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/highlighted-texts",
    response_model=HighlightedTextsResult,
)
def results_topic_highlighted_texts(
    job_id: str,
    topic_n: int,
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_highlighted_texts(
            session, topic_n, search=search, offset=offset, limit=limit
        )


# Documentos de um tópico do modelo anterior à fusão — clique numa folha
# do dendrograma pré-fusão. Cada item leva o tópico atual do documento
# (``doc_topic_n``). 404 sem fusão.
@router.get(
    "/jobs/{job_id}/results/pre-fusion-topic/{topic_n}/texts",
    response_model=HighlightedTextsResult,
)
def results_pre_fusion_texts(
    job_id: str,
    topic_n: int,
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_pre_fusion_texts(
            session, topic_n, search=search, offset=offset, limit=limit
        )


# Um documento do corpus pelo índice — clique num ponto do mapa UMAP. O
# balão do mapa identifica o ponto (preview e metadados); o texto marcado
# inteiro vem daqui, em vez de viajar no payload da figura para todos os
# pontos de uma vez.
@router.get(
    "/jobs/{job_id}/results/document/{doc_index}",
    response_model=HighlightedTextsResult,
)
def results_document_text(
    job_id: str,
    doc_index: int,
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_document_text(session, doc_index)


# Textos do tópico que contêm determinada palavra, com marca "target"
# nas ocorrências da palavra. Demais marcas (chi2/simi/tfidf) mantidas.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/word-texts",
    response_model=HighlightedTextsResult,
)
def results_topic_word_texts(
    job_id: str,
    topic_n: int,
    word: str = Query(...),
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    term: str | None = Query(None),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_word_texts(
            session, topic_n, word=word, search=search, offset=offset, limit=limit, term=term
        )


# Termos específicos dos documentos do tópico que têm o termo, diante do
# resto do tópico (χ²) — os chips da aba de tópico do modal de termo.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/word-specificities",
    response_model=SpecificitiesResult,
)
def results_topic_word_specificities(
    job_id: str,
    topic_n: int,
    word: str = Query(...),
    store: InMemoryJobStore = Depends(get_store),
) -> SpecificitiesResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return SpecificitiesResult(**extract_word_specificities(session, topic_n, word))


# Textos do tópico com coocorrência de dois termos (duplo-clique numa
# aresta da rede de palavras). Ambos recebem a marca "target".
# Com ``janela``, a lista fica com os documentos em que o par aparece a
# até ``janela`` termos (o N da ligação na rede), e ``todos`` acrescenta
# os demais depois, marcados.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/edge-texts",
    response_model=HighlightedTextsResult,
)
def results_topic_edge_texts(
    job_id: str,
    topic_n: int,
    word_a: str = Query(...),
    word_b: str = Query(...),
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    janela: int | None = Query(None, ge=1, le=50),
    todos: bool = Query(False),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_edge_texts(
            session, topic_n, word_a=word_a, word_b=word_b,
            search=search, offset=offset, limit=limit, janela=janela, todos=todos,
        )


# Textos do tópico que carregam um valor de metadado — duplo-clique num nó
# de metadado da rede enriquecida, ou na aresta tópico↔metadado. O filtro é
# sobre os metadados do documento, não sobre o texto.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/metadata-texts",
    response_model=HighlightedTextsResult,
)
def results_topic_metadata_texts(
    job_id: str,
    topic_n: int,
    value: str = Query(...),
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    term: str | None = Query(None),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_metadata_texts(
            session, topic_n, value=value, search=search, offset=offset, limit=limit, term=term
        )


# Termos específicos dos documentos do tópico com a categoria, diante do
# resto do tópico (χ²) — os chips da aba de tópico do modal de variável.
@router.get(
    "/jobs/{job_id}/results/topic/{topic_n}/metadata-specificities",
    response_model=SpecificitiesResult,
)
def results_topic_metadata_specificities(
    job_id: str,
    topic_n: int,
    value: str = Query(...),
    store: InMemoryJobStore = Depends(get_store),
) -> SpecificitiesResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return SpecificitiesResult(**extract_metadata_specificities(session, topic_n, value))


# Textos do corpus inteiro que contêm a palavra alvo, sem recorte de
# tópico — aba "Corpus geral" do modal de textos na rede geral de
# palavras (duplo-clique em nó quando a palavra não pertence a nenhum
# tópico, ou como visão complementar às abas por tópico).
@router.get(
    "/jobs/{job_id}/results/words/word-texts",
    response_model=HighlightedTextsResult,
)
def results_global_word_texts(
    job_id: str,
    word: str = Query(...),
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    term: str | None = Query(None),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_word_texts_global(
            session, word=word, search=search, offset=offset, limit=limit, term=term
        )


# Termos específicos dos documentos com o termo, diante do resto do corpus
# inteiro, não classificados incluídos (χ²) — os chips da aba Corpus geral
# do modal de termo.
@router.get(
    "/jobs/{job_id}/results/words/word-specificities",
    response_model=SpecificitiesResult,
)
def results_global_word_specificities(
    job_id: str,
    word: str = Query(...),
    store: InMemoryJobStore = Depends(get_store),
) -> SpecificitiesResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return SpecificitiesResult(**extract_word_specificities(session, None, word))


# O corpus inteiro na ordem natural, paginado por TEXTO — a aba "Corpus".
# Cada texto se abre nos seus documentos, formatados pelo tópico em que
# caíram, e nos segmentos que a retenção excluiu, sem cor.
#
# O teto de ``limit`` é bem menor que o dos demais leitores: aqui o item é
# um texto inteiro, não um documento, e cada um pode custar dezenas de
# blocos marcados.
@router.get(
    "/jobs/{job_id}/results/corpus/texts",
    response_model=CorpusTextsResult,
)
def results_corpus_texts(
    job_id: str,
    search: str | None = Query(None),
    topics: list[int] | None = Query(None),
    min_docs: int | None = Query(None, ge=0),
    max_docs: int | None = Query(None, ge=0),
    diversity: Literal["single", "multi"] | None = Query(None),
    meta: list[str] | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=50),
    store: InMemoryJobStore = Depends(get_store),
) -> CorpusTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_corpus_texts(
            session,
            search=search,
            offset=offset,
            limit=limit,
            topics=topics,
            min_docs=min_docs,
            max_docs=max_docs,
            diversity=diversity,
            meta=meta,
        )


# O que o modal de filtro da aba "Corpus" precisa antes de abrir: as
# variáveis de contexto com seus valores e o maior número de documentos
# que um texto tem. Não depende de página nem de busca, então o front pede
# uma vez por projeto.
@router.get(
    "/jobs/{job_id}/results/corpus/facets",
    response_model=CorpusFacetsResult,
)
def results_corpus_facets(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
) -> CorpusFacetsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_corpus_facets(session)


# O inventário de rótulos de metadado: o editor de máscara da Etapa 07 o usa
# como lista, e a Etapa 08 o usa como tabela de tradução na renderização.
# Não depende de tópico nem de refino, então o front pede uma vez por
# projeto — mesma economia das facetas acima.
@router.get(
    "/jobs/{job_id}/metadata/labels",
    response_model=MetadataLabelsResult,
)
def metadata_labels(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
) -> MetadataLabelsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return com_rotulos_da_etapa01(extract_metadata_labels(session), session.state)


# O núcleo do vocabulário para o editor de máscara da Etapa 07 — a união
# dos termos característicos dos tópicos, que é o recorte por onde se
# começa a traduzir. O que está fora dele entra pela busca do vocabulário
# (``/results/vocabulary/stats``) ou pelo import de CSV.
@router.get(
    "/jobs/{job_id}/vocabulary/core",
    response_model=VocabularyCoreResult,
)
def vocabulary_core(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
) -> VocabularyCoreResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_vocabulary_core(session)


# Quantos rótulos da máscara ainda casam com o vocabulário atual, e quais
# não casam mais. A máscara nunca é podada sozinha; esta rota é o relato
# que põe a decisão na mão do usuário.
@router.get(
    "/jobs/{job_id}/vocabulary/audit/{name}",
    response_model=VocabularyMaskAudit,
)
def vocabulary_mask_audit(
    job_id: str,
    name: str,
    store: InMemoryJobStore = Depends(get_store),
) -> VocabularyMaskAudit:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return auditar_mascara(session, name)


# Fila de abas do modal de textos para uma palavra: em que tópicos ela
# CARACTERIZA, quantos documentos de cada tópico a carregam, e o total do
# corpus — a mesma pergunta para os sete pontos de entrada que abrem o
# modal de textos de palavra.
@router.get(
    "/jobs/{job_id}/results/words/topics",
    response_model=TargetTopicsResult,
)
def results_word_topics(
    job_id: str,
    word: str = Query(...),
    store: InMemoryJobStore = Depends(get_store),
) -> TargetTopicsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_word_topics(session, word=word)


# Mesma fila de abas de ``results_word_topics``, para uma categoria de
# metadado — ``value`` é o rótulo dummy "Coluna_Valor" sem o "*".
@router.get(
    "/jobs/{job_id}/results/metadata/topics",
    response_model=TargetTopicsResult,
)
def results_metadata_topics(
    job_id: str,
    value: str = Query(...),
    store: InMemoryJobStore = Depends(get_store),
) -> TargetTopicsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_metadata_topics(session, value=value)


# Textos do corpus inteiro que carregam um valor de metadado, sem recorte
# de tópico — aba "Corpus geral" do modal de textos de variável.
@router.get(
    "/jobs/{job_id}/results/metadata/metadata-texts",
    response_model=HighlightedTextsResult,
)
def results_global_metadata_texts(
    job_id: str,
    value: str = Query(...),
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    term: str | None = Query(None),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_metadata_texts_global(
            session, value=value, search=search, offset=offset, limit=limit, term=term
        )


# Termos específicos dos documentos com a categoria, diante do resto do
# corpus inteiro, não classificados incluídos (χ²) — a análise de
# especificidades clássica, os chips da aba Corpus geral do modal de
# variável.
@router.get(
    "/jobs/{job_id}/results/metadata/metadata-specificities",
    response_model=SpecificitiesResult,
)
def results_global_metadata_specificities(
    job_id: str,
    value: str = Query(...),
    store: InMemoryJobStore = Depends(get_store),
) -> SpecificitiesResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return SpecificitiesResult(**extract_metadata_specificities(session, None, value))


# Textos do corpus inteiro com coocorrência de dois termos, sem recorte
# de tópico — aba "Corpus geral" do modal de coocorrência na rede geral
# de palavras (duplo-clique numa aresta).
# Com ``janela``, a lista fica com os documentos em que o par aparece a
# até ``janela`` termos (o N da ligação na rede), e ``todos`` acrescenta
# os demais depois, marcados.
@router.get(
    "/jobs/{job_id}/results/words/edge-texts",
    response_model=HighlightedTextsResult,
)
def results_global_edge_texts(
    job_id: str,
    word_a: str = Query(...),
    word_b: str = Query(...),
    search: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(10, ge=1, le=100),
    janela: int | None = Query(None, ge=1, le=50),
    todos: bool = Query(False),
    store: InMemoryJobStore = Depends(get_store),
) -> HighlightedTextsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        return extract_edge_texts_global(
            session, word_a=word_a, word_b=word_b,
            search=search, offset=offset, limit=limit, janela=janela, todos=todos,
        )


# Rede de tópicos enriquecida — o "carro chefe". Mesma rede que o
# relatório HTML embute como iframe pyvis, mas devolvida em JSON puro
# (nodes/edges + posições 2D de semente). Três tipos de nó:
# tópicos, palavras características (filtro χ²) e metadados
# significativos (filtro χ²). Renderizado no front via vis.js.
#
# Query params (todos opcionais — None = usa default do config):
#     max_palavras_por_topico, max_metadados_por_topico
#     arvore_maxima, ligacoes_complementares
#     percentil_min_ligacoes, percentil_min_complementares
#     identificar_comunidades, metodo_comunidades
#     metadados_selecionados — lista de nomes de variáveis de metadados a
#     incluir na rede; vazio/ausente = todas as variáveis significativas.
@router.api_route(
    "/jobs/{job_id}/results/topics/network/enriched",
    methods=["GET", "POST"],
    response_model=EnrichedTopicsNetworkResult,
)
def results_enriched_topics_network(
    job_id: str,
    max_palavras_por_topico: Annotated[int | None, Query(ge=0, le=50)] = None,
    max_metadados_por_topico: Annotated[int | None, Query(ge=0, le=50)] = None,
    arvore_maxima: bool | None = None,
    ligacoes_complementares: bool | None = None,
    percentil_min_ligacoes: _Percentil = None,
    percentil_min_complementares: _Percentil = None,
    identificar_comunidades: bool | None = None,
    metodo_comunidades: _Comunidades = None,
    resolucao: _Resolucao = None,
    eliminar_palavras_repetidas: bool | None = None,
    min_count_topicos: _ContagemMinima = None,
    min_count_palavras: _ContagemMinima = None,
    min_count_metadados: _ContagemMinima = None,
    rotulo_do_topico: bool | None = None,
    centralidade_pos_mst: bool = True,
    manter_conectada: bool = True,
    metadados_selecionados: list[str] = Query(default=[]),
    categorias_excluidas: list[str] = Query(default=[]),
    selecao: SelecaoDeVariaveis | None = Body(None),
    exibir_metadados: bool | None = Query(None),
    store: InMemoryJobStore = Depends(get_store),
) -> EnrichedTopicsNetworkResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        return extract_enriched_topics_network(
            session,
            max_palavras_por_topico=max_palavras_por_topico,
            max_metadados_por_topico=max_metadados_por_topico,
            arvore_maxima=arvore_maxima,
            ligacoes_complementares=ligacoes_complementares,
            percentil_min_ligacoes=percentil_min_ligacoes,
            percentil_min_complementares=percentil_min_complementares,
            identificar_comunidades=identificar_comunidades,
            metodo_comunidades=metodo_comunidades,
            resolucao=resolucao,
            eliminar_palavras_repetidas=eliminar_palavras_repetidas,
            min_count_topicos=min_count_topicos,
            min_count_palavras=min_count_palavras,
            min_count_metadados=min_count_metadados,
            rotulo_do_topico=rotulo_do_topico,
            metadados_selecionados=_lista(selecao, "metadados_selecionados", metadados_selecionados),
            categorias_excluidas=_lista(selecao, "categorias_excluidas", categorias_excluidas),
            exibir_metadados=exibir_metadados,
            centralidade_pos_mst=centralidade_pos_mst,
            manter_conectada=manter_conectada,
        )


# A mesma rede enriquecida em arquivo: ``formato=graphml`` leva o grafo
# desenhado com os atributos dos nós, ``formato=csv`` leva as ligações,
# inclusive as que a árvore máxima cortou.
@router.api_route(
    "/jobs/{job_id}/results/topics/network/enriched/export",
    methods=["GET", "POST"],
    response_class=Response,
    responses={200: {"content": {"application/xml": {}, "text/csv": {}}}},
)
def results_enriched_topics_network_export(
    job_id: str,
    formato: FormatoDeRede = Query("graphml"),
    modo: ModoDeRede = Query("tela"),
    rede: Annotated[int | None, Query(ge=1)] = None,
    rotulos_comunidade: str | None = Query(None),
    max_palavras_por_topico: Annotated[int | None, Query(ge=0, le=50)] = None,
    max_metadados_por_topico: Annotated[int | None, Query(ge=0, le=50)] = None,
    arvore_maxima: bool | None = None,
    ligacoes_complementares: bool | None = None,
    percentil_min_ligacoes: _Percentil = None,
    percentil_min_complementares: _Percentil = None,
    identificar_comunidades: bool | None = None,
    metodo_comunidades: _Comunidades = None,
    resolucao: _Resolucao = None,
    eliminar_palavras_repetidas: bool | None = None,
    min_count_topicos: _ContagemMinima = None,
    min_count_palavras: _ContagemMinima = None,
    min_count_metadados: _ContagemMinima = None,
    rotulo_do_topico: bool | None = None,
    centralidade_pos_mst: bool = True,
    manter_conectada: bool = True,
    metadados_selecionados: list[str] = Query(default=[]),
    categorias_excluidas: list[str] = Query(default=[]),
    selecao: SelecaoDeVariaveis | None = Body(None),
    exibir_metadados: bool | None = Query(None),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    coletor = _coletor_para(modo)
    parametros = {
        "max_palavras_por_topico": max_palavras_por_topico,
        "max_metadados_por_topico": max_metadados_por_topico,
        "arvore_maxima": arvore_maxima,
        "ligacoes_complementares": ligacoes_complementares,
        "percentil_min_ligacoes": percentil_min_ligacoes,
        "percentil_min_complementares": percentil_min_complementares,
        "identificar_comunidades": identificar_comunidades,
        "metodo_comunidades": metodo_comunidades,
        "resolucao": resolucao,
        "eliminar_palavras_repetidas": eliminar_palavras_repetidas,
        "min_count_topicos": min_count_topicos,
        "min_count_palavras": min_count_palavras,
        "min_count_metadados": min_count_metadados,
        "rotulo_do_topico": rotulo_do_topico,
        "exibir_metadados": exibir_metadados,
        "centralidade_pos_mst": centralidade_pos_mst,
        "manter_conectada": manter_conectada,
    }
    with project_log.acao_do_projeto(session), _http_errors():
        resultado = extract_enriched_topics_network(
            session,
            **parametros,
            metadados_selecionados=_lista(selecao, "metadados_selecionados", metadados_selecionados),
            categorias_excluidas=_lista(selecao, "categorias_excluidas", categorias_excluidas),
            coletor=coletor,
        )
        return _arquivo_de_rede(
            session,
            resultado,
            coletor,
            formato=formato,
            modo=modo,
            vista="topicNetwork",
            recorte=_recorte_da_rede(rede),
            atributos_do_no=_no_enriquecido,
            parametros=parametros,
            rotulos_comunidade=rotulos_comunidade,
            lang=accept_language,
        )


# Id da rede de palavras criada pelo "+" (``1 · NPMI``): com ele, o
# resultado vai para o disco e volta sem recalcular (``_rede_em_disco``).
_IdDaRede = Annotated[int | None, Query(ge=1, le=100_000)]


# Rede global de palavras — todos os nós num único layout 2D
# (sem palavra central). ``kind`` escolhe a matriz de pesos:
# ``npmi`` (default), ``coocorrencia``,
# ``semantica`` ou ``jaccard``. Reusa o pipeline de RedePalavras (mesmo
# filtro min_count + MST + comunidades que o relatório HTML usa),
# mas pula o pyvis e retorna nodes/edges em JSON puro pro front
# renderizar como SVG.
@router.get(
    "/jobs/{job_id}/results/words/network",
    response_model=GlobalWordNetworkResult,
)
def results_global_word_network(
    job_id: str,
    kind: str = "npmi",
    janela_contexto: Annotated[int | None, Query(ge=0, le=20)] = None,
    arvore_maxima: int | None = Query(None),
    ligacoes_complementares: int | None = Query(None),
    min_count: _ContagemMinima = None,
    max_count: Annotated[int | None, Query(ge=0)] = None,
    percentil_min_ligacoes: _Percentil = None,
    percentil_min_complementares: _Percentil = None,
    identificar_comunidades: int | None = Query(None),
    metodo_comunidades: _Comunidades = None,
    resolucao: _Resolucao = None,
    top_n_palavras: Annotated[int | None, Query(ge=0, le=1000)] = None,
    metodo_cor: str = Query("comunidade"),
    centralidade_pos_mst: bool = Query(True),
    manter_conectada: bool = Query(True),
    rede: _IdDaRede = None,
    store: InMemoryJobStore = Depends(get_store),
) -> GlobalWordNetworkResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(value_error=status.HTTP_400_BAD_REQUEST):
        return extract_global_word_network(
            session,
            rede=rede,
            kind=kind,
            janela_contexto=janela_contexto,
            arvore_maxima=arvore_maxima,
            ligacoes_complementares=ligacoes_complementares,
            min_count=min_count,
            max_count=max_count,
            percentil_min_ligacoes=percentil_min_ligacoes,
            percentil_min_complementares=percentil_min_complementares,
            centralidade_pos_mst=centralidade_pos_mst,
            manter_conectada=manter_conectada,
            identificar_comunidades=identificar_comunidades,
            metodo_comunidades=metodo_comunidades,
            resolucao=resolucao,
            top_n_palavras=top_n_palavras,
            metodo_cor=metodo_cor,
        )


# A mesma rede de palavras do corpus em arquivo.
@router.get(
    "/jobs/{job_id}/results/words/network/export",
    response_class=Response,
    responses={200: {"content": {"application/xml": {}, "text/csv": {}}}},
)
def results_global_word_network_export(
    job_id: str,
    formato: FormatoDeRede = Query("graphml"),
    modo: ModoDeRede = Query("tela"),
    rede: _IdDaRede = None,
    rotulos_comunidade: str | None = Query(None),
    kind: str = "npmi",
    janela_contexto: Annotated[int | None, Query(ge=0, le=20)] = None,
    arvore_maxima: int | None = Query(None),
    ligacoes_complementares: int | None = Query(None),
    min_count: _ContagemMinima = None,
    max_count: Annotated[int | None, Query(ge=0)] = None,
    percentil_min_ligacoes: _Percentil = None,
    percentil_min_complementares: _Percentil = None,
    identificar_comunidades: int | None = Query(None),
    metodo_comunidades: _Comunidades = None,
    resolucao: _Resolucao = None,
    top_n_palavras: Annotated[int | None, Query(ge=0, le=1000)] = None,
    metodo_cor: str = Query("comunidade"),
    centralidade_pos_mst: bool = Query(True),
    manter_conectada: bool = Query(True),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    coletor = _coletor_para(modo)
    parametros = {
        "kind": kind,
        "janela_contexto": janela_contexto,
        "top_n_palavras": top_n_palavras,
        "min_count": min_count,
        "max_count": max_count,
        "arvore_maxima": arvore_maxima,
        "ligacoes_complementares": ligacoes_complementares,
        "percentil_min_ligacoes": percentil_min_ligacoes,
        "percentil_min_complementares": percentil_min_complementares,
        "identificar_comunidades": identificar_comunidades,
        "metodo_comunidades": metodo_comunidades,
        "resolucao": resolucao,
        "metodo_cor": metodo_cor,
        "centralidade_pos_mst": centralidade_pos_mst,
        "manter_conectada": manter_conectada,
    }
    with (
        project_log.acao_do_projeto(session),
        _http_errors(value_error=status.HTTP_400_BAD_REQUEST),
    ):
        resultado = extract_global_word_network(session, **parametros, coletor=coletor)
        return _arquivo_de_rede(
            session,
            resultado,
            coletor,
            formato=formato,
            modo=modo,
            vista="wordNetwork",
            recorte=[*_recorte_da_rede(rede), kind],
            atributos_do_no=_no_de_palavra,
            parametros=parametros,
            rotulos_comunidade=rotulos_comunidade,
            lang=accept_language,
        )


# Rede de palavras restrita a um tópico — vocabulário + corpus do
# tópico. ``kind`` escolhe a matriz de pesos (npmi/coocorrencia/semantica/jaccard).
# Parâmetros fixos: arvore_maxima=1, sem comunidades.
@router.get(
    "/jobs/{job_id}/results/words/network/topic/{topic_n}",
    response_model=GlobalWordNetworkResult,
)
def results_topic_word_network(
    job_id: str,
    topic_n: int,
    kind: str = "npmi",
    janela_contexto_rede: _JanelaDaRede = 5,
    arvore_maxima: int = Query(1),
    ligacoes_complementares: int = Query(0),
    min_count: int = Query(3, ge=1),
    max_count: int = Query(0, ge=0),
    percentil_min_ligacoes: int = Query(0, ge=0, le=100),
    percentil_min_complementares: int = Query(80, ge=0, le=100),
    identificar_comunidades: int = Query(1),
    metodo_comunidades: MetodoComunidades = Query("louvain"),
    resolucao: float = Query(1.0, ge=0.1, le=5),
    top_n_palavras: int = Query(50, ge=0, le=500),
    centralidade_pos_mst: bool = Query(True),
    manter_conectada: bool = Query(True),
    rede: _IdDaRede = None,
    store: InMemoryJobStore = Depends(get_store),
) -> GlobalWordNetworkResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors(
        value_error=status.HTTP_400_BAD_REQUEST,
        key_error=status.HTTP_404_NOT_FOUND,
    ):
        return extract_topic_word_network(
            session,
            topic_n,
            rede=rede,
            kind=kind,
            janela_contexto_rede=janela_contexto_rede,
            arvore_maxima=arvore_maxima,
            ligacoes_complementares=ligacoes_complementares,
            min_count=min_count,
            max_count=max_count,
            percentil_min_ligacoes=percentil_min_ligacoes,
            percentil_min_complementares=percentil_min_complementares,
            identificar_comunidades=identificar_comunidades,
            metodo_comunidades=metodo_comunidades,
            resolucao=resolucao,
            centralidade_pos_mst=centralidade_pos_mst,
            manter_conectada=manter_conectada,
            top_n_palavras=top_n_palavras,
        )


# A mesma rede de palavras do tópico em arquivo.
@router.get(
    "/jobs/{job_id}/results/words/network/topic/{topic_n}/export",
    response_class=Response,
    responses={200: {"content": {"application/xml": {}, "text/csv": {}}}},
)
def results_topic_word_network_export(
    job_id: str,
    topic_n: int,
    formato: FormatoDeRede = Query("graphml"),
    modo: ModoDeRede = Query("tela"),
    rede: _IdDaRede = None,
    rotulos_comunidade: str | None = Query(None),
    kind: str = "npmi",
    janela_contexto_rede: _JanelaDaRede = 5,
    arvore_maxima: int = Query(1),
    ligacoes_complementares: int = Query(0),
    min_count: int = Query(3, ge=1),
    max_count: int = Query(0, ge=0),
    percentil_min_ligacoes: int = Query(0, ge=0, le=100),
    percentil_min_complementares: int = Query(80, ge=0, le=100),
    identificar_comunidades: int = Query(1),
    metodo_comunidades: MetodoComunidades = Query("louvain"),
    resolucao: float = Query(1.0, ge=0.1, le=5),
    top_n_palavras: int = Query(50, ge=0, le=500),
    centralidade_pos_mst: bool = Query(True),
    manter_conectada: bool = Query(True),
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    coletor = _coletor_para(modo)
    parametros = {
        "kind": kind,
        "janela_contexto_rede": janela_contexto_rede,
        "top_n_palavras": top_n_palavras,
        "min_count": min_count,
        "max_count": max_count,
        "arvore_maxima": arvore_maxima,
        "ligacoes_complementares": ligacoes_complementares,
        "percentil_min_ligacoes": percentil_min_ligacoes,
        "percentil_min_complementares": percentil_min_complementares,
        "identificar_comunidades": identificar_comunidades,
        "metodo_comunidades": metodo_comunidades,
        "resolucao": resolucao,
        "centralidade_pos_mst": centralidade_pos_mst,
        "manter_conectada": manter_conectada,
    }
    with (
        project_log.acao_do_projeto(session),
        _http_errors(value_error=status.HTTP_400_BAD_REQUEST, key_error=status.HTTP_404_NOT_FOUND),
    ):
        resultado = extract_topic_word_network(session, topic_n, **parametros, coletor=coletor)
        return _arquivo_de_rede(
            session,
            resultado,
            coletor,
            formato=formato,
            modo=modo,
            vista="topicWordNetwork",
            recorte=[*_recorte_da_rede(rede, topic_n), kind],
            atributos_do_no=_no_de_palavra,
            parametros=parametros,
            rotulos_comunidade=rotulos_comunidade,
            lang=accept_language,
        )


# Resumo do espaço de origem da Etapa 05: variância retida (LSA) e
# documentos em pedaços (SBERT/Qwen). Requer o stage ``embed`` concluído.
@router.get("/jobs/{job_id}/results/embed/summary", response_model=EmbedSummaryResult)
def results_embed_summary(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> EmbedSummaryResult:
    session = _require_session(job_id, store)
    _require_stage(session, "embed")
    with _http_errors():
        return EmbedSummaryResult(**extract_embed_summary(session))


# Dados do mapa semântico de palavras — a figura é montada no frontend
# (src/charts/word_map.js). Requer stage
# "embed". Só parâmetros de CÁLCULO entram aqui (seleção do vocabulário
# e projeção); fonte, cores e dimensões da figura são client-side.
@router.get("/jobs/{job_id}/results/embed/word-map", response_model=WordMapResult)
def results_word_map(
    job_id: str,
    dims: int = Query(2, ge=2, le=3),
    min_n: int = Query(3, ge=1),
    max_n: int | None = Query(None),
    top_n: int | None = Query(None, ge=1),
    reduzir_extremos: bool = Query(False),
    store: InMemoryJobStore = Depends(get_store),
) -> WordMapResult:
    session = _require_session(job_id, store)
    _require_stage(session, "embed")
    with _http_errors(value_error=status.HTTP_400_BAD_REQUEST):
        data = extract_word_map_data(
            session,
            dims=dims,
            min_n=min_n,
            max_n=max_n,
            top_n=top_n,
            reduzir_extremos=reduzir_extremos,
        )
    return WordMapResult(**data)


# Termos mais próximos de um termo do mapa semântico, pelo cosseno V3 nos
# vetores originais (o critério do N-Simi). Os filtros do mapa entram para
# definir quem está "no mapa": ``scope=mapa`` procura só entre eles.
@router.get("/jobs/{job_id}/results/embed/word-neighbors", response_model=WordNeighborsResult)
def results_word_neighbors(
    job_id: str,
    word: str = Query(..., min_length=1),
    k: int = Query(20, ge=1, le=200),
    scope: str = Query("mapa", pattern="^(mapa|vocabulario)$"),
    min_n: int = Query(3, ge=1),
    max_n: int | None = Query(None),
    top_n: int | None = Query(None, ge=1),
    store: InMemoryJobStore = Depends(get_store),
) -> WordNeighborsResult:
    session = _require_session(job_id, store)
    _require_stage(session, "embed")
    with _http_errors(
        value_error=status.HTTP_400_BAD_REQUEST,
        key_error=status.HTTP_404_NOT_FOUND,
    ):
        data = extract_word_neighbors(
            session,
            word,
            k=k,
            escopo=scope,
            min_n=min_n,
            max_n=max_n,
            top_n=top_n,
        )
    return WordNeighborsResult(**data)


# Dados de um mapa semântico dos resultados (documentos, tópicos, termos e
# variáveis no mesmo plano): a figura é montada no frontend
# (src/charts/semantic_map.js). O corpo só leva parâmetros de CÁLCULO; a
# aparência é do cliente.
@router.post("/jobs/{job_id}/results/semantic-map", response_model=SemanticMapResult)
def results_semantic_map(
    job_id: str,
    config: SemanticMapConfig | None = Body(None),
    store: InMemoryJobStore = Depends(get_store),
) -> SemanticMapResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        data = extract_semantic_map_data(session, **(config or SemanticMapConfig()).model_dump())
    return SemanticMapResult(**data)


# Projeção UMAP 2D — pontos (sub-amostrados em ``sample``) +
# centroides de tópico. Usado para renderizar o SVG 'UMAP 2D' do
# Etapa 08. A primeira chamada materializa
# ``embeddings.doc_vectors_reduzido_2d`` se ainda não existe
# (~5-10s para corpora típicos); chamadas subsequentes são
# instantâneas.
@router.get("/jobs/{job_id}/results/umap", response_model=UmapResult)
def results_umap(
    job_id: str,
    sample: int | None = 800,
    store: InMemoryJobStore = Depends(get_store),
) -> UmapResult:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with _http_errors():
        return extract_umap(session, sample=sample)
