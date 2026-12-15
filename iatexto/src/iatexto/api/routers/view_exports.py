from __future__ import annotations
import base64
import binascii
import io
import zipfile
from typing import Literal
from urllib.parse import unquote
from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from iatexto.api._deps import _http_errors, _require_session, _require_stage, get_store
from iatexto.api.internal import project_log
from iatexto.api.internal.arquivo_de_tabelas import Tabela, TabelaForaDoExcel, arquivo_de_tabelas
from iatexto.api.internal.coherence_export import tabelas_da_curva, tabelas_da_matriz
from iatexto.api.internal.conjunto_de_documentos import (
    arquivo_do_conjunto,
    conjunto_do_corpus,
    conjunto_do_topico,
    conjunto_pre_fusao,
    parametros_do_conjunto,
)
from iatexto.api.internal.export_de_tabelas import (
    tabelas_da_nuvem,
    tabelas_do_chi2,
    tabelas_do_vocabulario,
    tabelas_do_vocabulario_removido,
)
from iatexto.api.internal.export_de_vistas import (
    parametros_do_mapa_dos_resultados,
    rotulos_do_sobre,
    sobre_da_vista,
    tabelas_da_afc,
    tabelas_da_serie_temporal,
    tabelas_do_dendrograma,
    tabelas_do_mapa_dos_resultados,
    tabelas_do_mapa_semantico,
)
from iatexto.api.internal.exports import _safe_export_name
from iatexto.api.internal.store import InMemoryJobStore, JobSession
from iatexto.api.routers.results import _parametros_da_nuvem
from iatexto.api.schemas import SelecaoDeVariaveis, SemanticMapConfig
from iatexto.i18n import error_detail, tr
from iatexto.topic_display import numero_de_exibicao

# Dados das vistas e tabelas em arquivo. Cada rota repete os parâmetros do
# desenho da vista e acrescenta ``formato`` (xlsx, csv, json). O modo
# tela/completo só existe nas redes: nas demais sai sempre tudo, e o que a
# tela recorta vira coluna de marca ("No mapa", "Na figura", "Na nuvem") ou
# filtro que se refaz na planilha. O nome segue o padrão único, com o código
# da vista de ``exports:files``.

router = APIRouter(prefix="/api")

Formato = Literal["xlsx", "csv", "json"]


# Resposta de download: grava o evento, monta o arquivo e o nome. Tabela
# acima do limite do Excel vira 409.
def _responder(
    session: JobSession,
    lang: str | None,
    tabelas: list[Tabela],
    sobre: list[tuple[str, str]],
    *,
    formato: str,
    vista_arquivo: str,
    recorte_da_vista: list[str] = (),
) -> Response:
    try:
        arquivo = arquivo_de_tabelas(tabelas, sobre, formato, rotulos_do_sobre(lang))
    except TabelaForaDoExcel as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=error_detail(exc)) from exc
    recorte = list(recorte_da_vista) or None
    nome = _safe_export_name(session.name, vista_arquivo, arquivo.extensao, recorte=recorte)
    project_log.registrar_evento("export.view", "ok", vista=vista_arquivo, formato=formato)
    return Response(
        content=arquivo.conteudo,
        media_type=arquivo.media,
        headers={"Content-Disposition": f'attachment; filename="{nome}"'},
    )


# Série temporal: todos os tópicos; a seleção da tela se refaz pela
# coluna do tópico.
@router.get("/jobs/{job_id}/results/topics/time-series/export")
def export_time_series(
    job_id: str,
    date_column: str = Query(...),
    n_bins: int | None = Query(None, ge=0, le=200),
    date_format: str | None = Query(None),
    divisao: str | None = Query(None),
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    parametros = {
        "date_column": date_column,
        "n_bins": n_bins,
        "date_format": date_format,
        "divisao": divisao,
    }
    with project_log.acao_do_projeto(session), _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        tabelas = tabelas_da_serie_temporal(session, accept_language, parametros)
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s8",
            vista="timeSeries",
            modo=None,
            parametros=list(parametros.items()),
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, "exports:files.timeSeriesImage"),
        )


# Dendrograma (final ou pré-fusão; árvore de similaridade ou da CHD):
# folhas e fusões como desenhadas. Com top-N, a árvore inteira e a do
# top-N, que é outra árvore (ver ``tabelas_do_dendrograma``).
@router.get("/jobs/{job_id}/results/dendrogram/export")
def export_dendrogram(
    job_id: str,
    top_n: int | None = Query(None, ge=2),
    arvore: Literal["similaridade", "chd"] = Query("similaridade"),
    pre_fusao: bool = Query(False),
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with project_log.acao_do_projeto(session), _http_errors():
        tabelas = tabelas_do_dendrograma(
            session,
            accept_language,
            top_n=top_n,
            arvore=arvore,
            pre_fusao=pre_fusao,
        )
        vista = "dendrogramPreFusion" if pre_fusao else "dendrogram"
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s8",
            vista=vista,
            modo=None,
            parametros=[("top_n", top_n), ("arvore", arvore)],
        )
        chave = "dendrogramPreFusionImage" if pre_fusao else "dendrogramImage"
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, f"exports:files.{chave}"),
        )


# Mapa semântico dos resultados: uma tabela por camada ligada, cada uma com
# tudo e a coluna "No mapa" (ver ``tabelas_do_mapa_dos_resultados``). Com a
# redução de extremos, também as coordenadas desenhadas. ``numero`` é o do
# card e entra no nome do arquivo.
@router.post("/jobs/{job_id}/results/semantic-map/export")
def export_semantic_map(
    job_id: str,
    config: SemanticMapConfig | None = Body(None),
    numero: int = Query(1, ge=1),
    reduzir_extremos: bool = Query(False),
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    parametros = (config or SemanticMapConfig()).model_dump()
    with project_log.acao_do_projeto(session), _http_errors():
        tabelas = tabelas_do_mapa_dos_resultados(
            session, accept_language, parametros, reduzir_extremos=reduzir_extremos
        )
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s8",
            vista="resultsMap",
            modo=None,
            parametros=parametros_do_mapa_dos_resultados(parametros, reduzir_extremos),
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(
                accept_language,
                "exports:files.resultsMapImage",
                n=numero,
                dims=parametros["n_dim"],
            ),
        )


# Mapa semântico (Etapa 05): todos os termos com vetor; a coluna "No mapa"
# marca os que passam pelos filtros de N da tela.
@router.get("/jobs/{job_id}/results/embed/word-map/export")
def export_word_map(
    job_id: str,
    dims: int = Query(2, ge=2, le=3),
    min_n: int = Query(3, ge=1),
    max_n: int | None = Query(None, ge=1),
    top_n: int | None = Query(None, ge=1),
    reduzir_extremos: bool = Query(False),
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "embed")
    with project_log.acao_do_projeto(session), _http_errors():
        tabelas = tabelas_do_mapa_semantico(
            session,
            accept_language,
            dims=dims,
            min_n=min_n,
            max_n=max_n,
            top_n=top_n,
            reduzir_extremos=reduzir_extremos,
        )
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s5",
            vista="semanticMap",
            modo=None,
            parametros=[
                ("min_n", min_n),
                ("max_n", max_n),
                ("top_n", top_n),
                ("reduzir_extremos", reduzir_extremos),
            ],
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, "exports:files.semanticMapImage", dims=dims),
        )


# AC: Eixos, Pontos e Tabela do ajuste inteiro (ver ``tabelas_da_afc``); a
# coluna "Na figura" marca os pontos que a figura mostra com estes
# parâmetros.
@router.post("/jobs/{job_id}/results/afc/export")
def export_afc(
    job_id: str,
    selecao: SelecaoDeVariaveis | None = Body(None),
    exibir_topicos: bool = Query(True),
    exibir_palavras: bool = Query(True),
    exibir_metadados: bool = Query(False),
    reduzir_extremos: bool = Query(False),
    n_dim: int = Query(2, ge=2, le=3),
    min_presenca_palavra: int | None = Query(None, ge=1, le=100),
    top_n_cont_topicos: int = Query(0, ge=0),
    top_n_cont_palavras: int = Query(0, ge=0),
    top_n_cont_metadados: int = Query(0, ge=0),
    numero: int = Query(1, ge=1),
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    parametros = {
        "exibir_topicos": exibir_topicos,
        "exibir_palavras": exibir_palavras,
        "exibir_metadados": exibir_metadados,
        "metadados_selecionados": (selecao.metadados_selecionados if selecao else None) or None,
        "categorias_excluidas": (selecao.categorias_excluidas if selecao else None) or None,
        "reduzir_extremos": reduzir_extremos,
        "n_dim": n_dim,
        "min_presenca_palavra": min_presenca_palavra,
        "top_n_cont_topicos": top_n_cont_topicos,
        "top_n_cont_palavras": top_n_cont_palavras,
        "top_n_cont_metadados": top_n_cont_metadados,
    }
    with project_log.acao_do_projeto(session), _http_errors():
        tabelas, extras = tabelas_da_afc(session, accept_language, parametros)
        visiveis = [
            (k, v)
            for k, v in parametros.items()
            if k not in ("metadados_selecionados", "categorias_excluidas")
        ]
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s8",
            vista="afc",
            modo=None,
            parametros=extras + visiveis,
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, "exports:files.afcImage", n=numero, dims=n_dim),
        )


# --------------------------------------------------------------------- #
# Tabelas                                                               #
# --------------------------------------------------------------------- #

Celula = str | int | float | bool | None

# Vistas cujas tabelas o front já tem inteiras e manda prontas: a chave é o
# nome em ``exports:view.names``; o valor, a etapa e o código do arquivo
# em ``exports:files``.
VISTAS_DO_FRONT = {
    "neighbors": ("s5", "neighbors"),
    "topicsPreview": ("s6", "topicsPreview"),
    "profileVocabulary": ("s8", "profileVocabulary"),
    "profileVariables": ("s8", "profileVariables"),
    "profileUnder": ("s8", "profileUnder"),
    "associatedVocabulary": ("s8", "associatedVocabulary"),
    "segmentationHistogram": ("s2", "segmentationHistogram"),
    "outliersHistogram": ("s7", "outliersHistogram"),
    "cutDendrogram": ("s7", "cutDendrogram"),
}
VistaDoFront = Literal[
    "neighbors",
    "topicsPreview",
    "profileVocabulary",
    "profileVariables",
    "profileUnder",
    "associatedVocabulary",
    "segmentationHistogram",
    "outliersHistogram",
    "cutDendrogram",
]


# Uma tabela montada no front: nome (aba), colunas e linhas.
class TabelaDoFront(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    colunas: list[str]
    linhas: list[list[Celula]]


# Pedido da rota genérica: a vista, o recorte do nome (tópico ``t03``,
# termo), os parâmetros que vão para o "Sobre" e as tabelas.
class PedidoDeTabelas(BaseModel):
    vista: VistaDoFront
    recorte: list[str] = Field(default_factory=list, max_length=4)
    parametros: list[tuple[str, Celula]] = Field(default_factory=list)
    tabelas: list[TabelaDoFront] = Field(min_length=1, max_length=8)


# Tabelas que o front já tem (vizinhos, tópicos da Etapa 06, Perfil,
# vocabulário associado, histogramas das Etapas 02 e 07, dendrograma de
# corte): o backend só escreve o arquivo, com o "Sobre" e
# o nome no padrão único.
@router.post("/jobs/{job_id}/export/tables")
def export_front_tables(
    job_id: str,
    pedido: PedidoDeTabelas,
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    etapa, arquivo = VISTAS_DO_FRONT[pedido.vista]
    with project_log.acao_do_projeto(session), _http_errors():
        tabelas = [Tabela(t.nome, t.colunas, t.linhas) for t in pedido.tabelas]
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa=etapa,
            vista=pedido.vista,
            modo=None,
            parametros=pedido.parametros,
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, f"exports:files.{arquivo}"),
            recorte_da_vista=pedido.recorte,
        )


# Vocabulário da Etapa 04, inteiro, na ordem da tabela (a busca se refaz
# na planilha).
@router.get("/jobs/{job_id}/results/vocabulary/stats/export")
def export_vocabulary(
    job_id: str,
    sort_by: str = "frequencia",
    sort_dir: str = "desc",
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "vectorize")
    with project_log.acao_do_projeto(session), _http_errors():
        tabelas = tabelas_do_vocabulario(session, accept_language, "", sort_by, sort_dir)
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s4",
            vista="vocabulary",
            modo=None,
            parametros=[("sort_by", sort_by), ("sort_dir", sort_dir)],
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, "exports:files.vocabulary"),
        )


# Vocabulário removido da Etapa 04, com a mesma regra.
@router.get("/jobs/{job_id}/results/vocabulary/stopwords/export")
def export_removed_vocabulary(
    job_id: str,
    sort_by: str = "contagem",
    sort_dir: str = "desc",
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "preprocess")
    with project_log.acao_do_projeto(session), _http_errors():
        tabelas = tabelas_do_vocabulario_removido(
            session, accept_language, "", sort_by, sort_dir
        )
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s4",
            vista="removedVocabulary",
            modo=None,
            parametros=[("sort_by", sort_by), ("sort_dir", sort_dir)],
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, "exports:files.removedVocabulary"),
        )


# Associações (χ²): escores e contingência, uma aba cada, todas as linhas
# na ordem da tabela.
@router.get("/jobs/{job_id}/results/chi2-stats/export")
def export_chi2(
    job_id: str,
    sort_by: str = "max_abs",
    sort_dir: str = "desc",
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with project_log.acao_do_projeto(session), _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        tabelas = tabelas_do_chi2(session, accept_language, "", sort_by, sort_dir)
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s8",
            vista="chi2",
            modo=None,
            parametros=[("sort_by", sort_by), ("sort_dir", sort_dir)],
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, "exports:files.chi2"),
        )


# Termos da nuvem de um tópico: todos os termos com peso, com a coluna "Na
# nuvem" para os desenhados com os parâmetros da figura.
@router.get("/jobs/{job_id}/results/topic/{topic_n}/wordcloud/export")
def export_wordcloud(
    job_id: str,
    topic_n: int,
    parametros: dict[str, object] = Depends(_parametros_da_nuvem),
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with project_log.acao_do_projeto(session), _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        tabelas = tabelas_da_nuvem(session, accept_language, topic_n, parametros)
        numero = numero_de_exibicao(topic_n)
        sobre = sobre_da_vista(
            session,
            accept_language,
            etapa="s8",
            vista="wordcloud",
            modo=None,
            parametros=[("topico", numero), *parametros.items()],
        )
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=tr(accept_language, "exports:files.wordcloudData"),
            recorte_da_vista=[f"t{numero:02d}"],
        )


Escopo = Literal["initial", "final"]


# Tabelas e "Sobre" da coerência (matriz ou curva) de um escopo. A ficha de
# reprodutibilidade entra no "Sobre" como parâmetros da vista.
def _tabelas_da_coerencia(
    session: JobSession,
    lang: str | None,
    *,
    scope: str,
    view: str,
) -> tuple[list[Tabela], list[tuple[str, str]]]:
    if view == "curve":
        tabelas, ficha = tabelas_da_curva(session, scope, lang)
    else:
        tabelas, ficha = tabelas_da_matriz(session, scope, lang)
    sobre = sobre_da_vista(
        session,
        lang,
        etapa="s6" if scope == "initial" else "s8",
        vista="coherenceCurve" if view == "curve" else "coherenceMatrix",
        modo=None,
        parametros=ficha,
    )
    return tabelas, sobre


# Código da vista e o recorte de escopo no nome do arquivo.
def _nome_da_coerencia(lang: str | None, view: str, scope: str) -> tuple[str, str]:
    chave = "fileCurve" if view == "curve" else "fileMatrix"
    escopo = "scopeFileInitial" if scope == "initial" else "scopeFileFinal"
    return (
        tr(lang, f"exports:coherenceCsv.{chave}"),
        tr(lang, f"exports:coherenceCsv.{escopo}"),
    )


# Coerência: a matriz (com o escore por tópico de cada rodada) ou a curva
# por N, com todas as janelas, fontes e métricas guardadas (a janela e o que
# a tela mostra se refazem pelas colunas).
@router.get("/jobs/{job_id}/coherence/export")
def export_coherence(
    job_id: str,
    scope: Escopo = Query("initial"),
    view: Literal["matrix", "curve"] = Query("matrix"),
    formato: Formato = Query("xlsx"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    with project_log.acao_do_projeto(session), _http_errors(runtime=status.HTTP_409_CONFLICT):
        tabelas, sobre = _tabelas_da_coerencia(
            session,
            accept_language,
            scope=scope,
            view=view,
        )
        vista, escopo = _nome_da_coerencia(accept_language, view, scope)
        return _responder(
            session,
            accept_language,
            tabelas,
            sobre,
            formato=formato,
            vista_arquivo=vista,
            recorte_da_vista=[escopo],
        )


# Uma imagem de gráfico feita no front: nome no zip, formato e a data URL
# que o Plotly devolve (PNG em base64, SVG em texto escapado).
class ImagemDoGrafico(BaseModel):
    nome: str = Field(pattern=r"^[a-z0-9-]{1,60}$")
    formato: Literal["png", "svg"]
    dados: str = Field(max_length=100_000_000)


# Corpo do "Tudo (.zip)" da curva: o escopo e as imagens.
class PedidoDeTudoDaCurva(BaseModel):
    scope: Escopo = "initial"
    imagens: list[ImagemDoGrafico] = Field(default_factory=list, max_length=8)


# Bytes de uma data URL do Plotly.
def _bytes_da_imagem(dados: str) -> bytes:
    cabecalho, _, corpo = dados.partition(",")
    if ";base64" in cabecalho:
        return base64.b64decode(corpo, validate=True)
    return unquote(corpo).encode("utf-8")


# "Tudo (.zip)" da curva: as imagens dos gráficos, como a tela os
# desenha, e a planilha da curva com o "Sobre".
@router.post("/jobs/{job_id}/coherence/curve/export/all")
def export_coherence_curve_all(
    job_id: str,
    pedido: PedidoDeTudoDaCurva,
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    try:
        imagens = [(f"{i.nome}.{i.formato}", _bytes_da_imagem(i.dados)) for i in pedido.imagens]
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    with project_log.acao_do_projeto(session), _http_errors(runtime=status.HTTP_409_CONFLICT):
        tabelas, sobre = _tabelas_da_coerencia(
            session,
            accept_language,
            scope=pedido.scope,
            view="curve",
        )
        planilha = arquivo_de_tabelas(tabelas, sobre, "xlsx", rotulos_do_sobre(accept_language))
        vista, escopo = _nome_da_coerencia(accept_language, "curve", pedido.scope)
        saida = io.BytesIO()
        with zipfile.ZipFile(saida, "w", zipfile.ZIP_DEFLATED) as zf:
            for nome, conteudo in imagens:
                zf.writestr(nome, conteudo)
            zf.writestr(f"{vista}.{planilha.extensao}", planilha.conteudo)
        tudo = tr(accept_language, "exports:coherenceCsv.fileAll")
        nome = _safe_export_name(session.name, vista, "zip", recorte=[escopo, tudo])
        project_log.registrar_evento("export.view", "ok", vista=vista, formato="zip")
        return Response(
            content=saida.getvalue(),
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{nome}"'},
        )


TipoDeConjunto = Literal["topic", "preFusion", "corpus"]
FormatoDeConjunto = Literal["html", "iramuteq", "iramuteqProcessado", "csv", "json"]
# Vista de cada tipo de conjunto (``exports:view.names`` e ``exports:files``).
_VISTA_DO_CONJUNTO = {
    "topic": "documentsTopic",
    "preFusion": "documentsPreFusion",
    "corpus": "documentsCorpus",
}


# Conjunto de documentos: os característicos de um tópico
# (``topic_n`` e ``quantidade``, sem ela todos), os de um tópico anterior à
# fusão, ou o recorte da aba Corpus (busca e filtro de 4 eixos, os mesmos
# parâmetros da tela). Sempre como na tela: a ordem e as marcas são as da
# aba.
@router.get("/jobs/{job_id}/documents/export")
def export_document_set(
    job_id: str,
    conjunto: TipoDeConjunto = Query(...),
    topic_n: int | None = Query(None),
    search: str | None = Query(None),
    quantidade: int | None = Query(None, ge=1),
    topics: list[int] | None = Query(None),
    meta: list[str] | None = Query(None),
    min_docs: int | None = Query(None, ge=0),
    max_docs: int | None = Query(None, ge=0),
    diversity: Literal["single", "multi"] | None = Query(None),
    formato: FormatoDeConjunto = Query("html"),
    accept_language: str | None = Header(default=None),
    store: InMemoryJobStore = Depends(get_store),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "model")
    if conjunto != "corpus" and topic_n is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail="topic_n is required")
    busca = search.strip() if search and search.strip() else None
    filtro = {
        "topics": topics,
        "meta": meta,
        "min_docs": min_docs,
        "max_docs": max_docs,
        "diversity": diversity,
    }
    lang = accept_language
    with project_log.acao_do_projeto(session), _http_errors(key_error=status.HTTP_404_NOT_FOUND):
        if conjunto == "corpus":
            dados = conjunto_do_corpus(session, lang, busca, filtro)
        elif conjunto == "topic":
            dados = conjunto_do_topico(session, lang, topic_n, busca, quantidade)
        else:
            dados = conjunto_pre_fusao(session, lang, topic_n, busca, quantidade)
        vista = _VISTA_DO_CONJUNTO[conjunto]
        leitura = formato == "html"
        sobre = sobre_da_vista(
            session,
            lang,
            etapa="s8",
            vista=vista,
            modo=None,
            parametros=parametros_do_conjunto(
                lang, conjunto, dados, busca, filtro, com_titulo=not leitura
            ),
            enxuto=leitura,
        )
        arquivo = arquivo_do_conjunto(session, lang, dados, sobre, formato)
        recorte = _recorte_do_conjunto(conjunto, topic_n, busca, filtro, formato)
        nome = _safe_export_name(
            session.name, tr(lang, f"exports:files.{vista}"), arquivo.extensao, recorte=recorte
        )
        project_log.registrar_evento("export.view", "ok", vista=vista, formato=formato)
        return Response(
            content=arquivo.conteudo,
            media_type=arquivo.media,
            headers={"Content-Disposition": f'attachment; filename="{nome}"'},
        )


# Recorte do nome do arquivo: o tópico (``t03``, ``inicial-t03``), "filtro"
# no Corpus recortado e "processado" no IRaMuTeQ com o texto processado.
def _recorte_do_conjunto(
    conjunto: str, topic_n: int | None, busca: str | None, filtro: dict, formato: str
) -> list[str]:
    recorte: list[str] = []
    if conjunto != "corpus":
        numero = numero_de_exibicao(topic_n)
        recorte.append(f"t{numero:02d}" if numero is not None else "nc")
    elif busca or any(v not in (None, []) for v in filtro.values()):
        recorte.append("filtro")
    if formato == "iramuteqProcessado":
        recorte.append("processado")
    return recorte


__all__ = ["router"]
