from __future__ import annotations
from collections.abc import Callable
from typing import TYPE_CHECKING
from iatexto._logging import get_logger
from iatexto.api.internal.arquivo_de_tabelas import _csv, _nomes_no_zip, arquivo_de_tabelas
from iatexto.api.internal.conjunto_de_documentos import (
    arquivo_do_conjunto,
    base_com_chaves,
    conjunto_do_topico,
    parametros_do_conjunto,
)
from iatexto.api.internal.export_de_tabelas import tabelas_da_lista_de_topicos
from iatexto.api.internal.export_de_vistas import (
    parametros_do_mapa_dos_resultados,
    rotulos_do_sobre,
    sobre_da_vista,
    tabelas_da_afc,
    tabelas_da_serie_temporal,
    tabelas_do_dendrograma,
    tabelas_do_mapa_dos_resultados,
)
from iatexto.api.internal.package import analises_ac, mapas_semanticos
from iatexto.api.schemas import SemanticMapConfig
from iatexto.i18n import tr
from iatexto.topic_display import numero_de_exibicao

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Itens complementares do pacote de resultados:
# a lista de tópicos completa, que entra com as tabelas, e
# dois itens ligáveis no avançado, desligados por padrão: os dados dos
# gráficos que o pacote leva (JSON e CSV) e os documentos característicos
# de cada tópico (HTML e TXT IRaMuTeQ, todos).
#
# Tudo segue a regra do pacote (0107ee2): só entra a vista que foi
# gerada, como foi gerada. Os dados de um gráfico saem só quando o
# pacote já leva o gráfico, com a config que a tela gravou. Cada função
# devolve ``{caminho no zip: bytes}``; quem monta o zip só escreve.

log = get_logger(__name__)

# Defaults da rota da AC, completados com a config gravada pela tela.
_AFC_PADRAO = {
    "exibir_topicos": True,
    "exibir_palavras": True,
    "exibir_metadados": False,
    "metadados_selecionados": None,
    "categorias_excluidas": None,
    "reduzir_extremos": False,
    "n_dim": 2,
    "min_presenca_palavra": None,
    "top_n_cont_topicos": 0,
    "top_n_cont_palavras": 0,
    "top_n_cont_metadados": 0,
}


# Tradutor das chaves de ``exports:files``.
def _arquivo(lang: str | None, chave: str, **kw) -> str:
    return tr(lang, f"exports:files.{chave}", **kw)


# Lista de tópicos, só no pacote: a planilha completa (atuais,
# similaridade, vocabulário, antes da fusão e excluídos, com a "Sobre") e
# um CSV por aba (``lista-de-topicos-<aba>.csv``), nas pastas das demais
# tabelas. Os nomes são os internos do payload; ``_nome_no_zip`` traduz o
# prefixo.
def lista_de_topicos(session: JobSession, lang: str | None) -> dict[str, bytes]:
    tabelas = tabelas_da_lista_de_topicos(session, lang)
    sobre = sobre_da_vista(session, lang, etapa="s8", vista="topicList", modo=None)
    planilha = arquivo_de_tabelas(tabelas, sobre, "xlsx", rotulos_do_sobre(lang))
    saida = {"tabelas/lista-de-topicos.xlsx": planilha.conteudo}
    for sufixo, tabela in zip(_nomes_no_zip(tabelas), tabelas, strict=True):
        saida[f"tabelas/csv/lista-de-topicos-{sufixo}.csv"] = _csv(tabela.colunas, tabela.linhas)
    return saida


# Dados dos gráficos que o pacote leva: um JSON por vista (tabelas e
# "Sobre") e um CSV por tabela, em ``<dados>/json/`` e ``<dados>/csv/``. A
# vista que falha é pulada, como os itens opcionais do viewer.
def dados_das_vistas(
    session: JobSession,
    lang: str | None,
    payload: dict[str, bytes],
    formatos: tuple[str, ...] = ("json", "csv"),
) -> dict[str, bytes]:
    pasta = _arquivo(lang, "dataDir")
    saida: dict[str, bytes] = {}
    for nome, gerar in _vistas_do_pacote(session, lang, payload):
        try:
            tabelas, sobre = gerar()
        except Exception as exc:
            log.warning("Package view data %r skipped: %s", nome, exc)
            continue
        if "json" in formatos:
            corpo = arquivo_de_tabelas(tabelas, sobre, "json", rotulos_do_sobre(lang))
            saida[f"{pasta}/json/{nome}.json"] = corpo.conteudo
        if "csv" not in formatos:
            continue
        for sufixo, tabela in zip(_nomes_no_zip(tabelas), tabelas, strict=True):
            saida[f"{pasta}/csv/{nome}-{sufixo}.csv"] = _csv(tabela.colunas, tabela.linhas)
    return saida


# As vistas do pacote com dados: ``(nome do arquivo, gerador)``, só as que
# o payload do viewer já leva.
def _vistas_do_pacote(
    session: JobSession, lang: str | None, payload: dict[str, bytes]
) -> list[tuple[str, Callable]]:
    configs = session.state.viz_configs or {}
    vistas: list[tuple[str, Callable]] = []
    if "data/dendrogram.json" in payload:
        vistas.append(
            (_arquivo(lang, "dendrogramImage"), lambda: _dendrograma(session, lang, configs, False))
        )
    if "data/dendrogram-pre-fusion.json" in payload:
        vistas.append(
            (
                _arquivo(lang, "dendrogramPreFusionImage"),
                lambda: _dendrograma(session, lang, configs, True),
            )
        )
    for n, config in mapas_semanticos(configs):
        if f"data/semantic-maps/r{n}.json" in payload:
            dims = int(config.get("n_dim") or 2)
            vistas.append(
                (
                    _arquivo(lang, "resultsMapImage", n=n, dims=dims),
                    lambda config=config: _mapa_dos_resultados(session, lang, config),
                )
            )
    for n, config in analises_ac(configs):
        if f"data/afc/r{n}.json" in payload:
            dims = int(config.get("n_dim") or 2)
            vistas.append(
                (
                    _arquivo(lang, "afcImage", n=n, dims=dims),
                    lambda config=config: _afc(session, lang, config),
                )
            )
    if "data/time-series.json" in payload:
        vistas.append((_arquivo(lang, "timeSeriesImage"), lambda: _serie(session, lang)))
    return vistas


# Dendrograma final (a árvore inteira e, com o top-N da tela, também a do
# top-N) ou pré-fusão, na árvore escolhida.
def _dendrograma(session: JobSession, lang, configs: dict, pre_fusao: bool):
    top_n = None if pre_fusao else (configs.get("dendrogram") or {}).get("topN")
    arvore = "chd" if configs.get("dendrogramTree", "chd") == "chd" else "similaridade"
    tabelas = tabelas_do_dendrograma(session, lang, top_n=top_n, arvore=arvore, pre_fusao=pre_fusao)
    vista = "dendrogramPreFusion" if pre_fusao else "dendrogram"
    sobre = sobre_da_vista(
        session,
        lang,
        etapa="s8",
        vista=vista,
        modo=None,
        parametros=[("top_n", top_n), ("arvore", arvore)],
    )
    return tabelas, sobre


# Um mapa semântico dos resultados: as camadas ligadas, com as coordenadas
# desenhadas quando a tela reduz os extremos.
def _mapa_dos_resultados(session: JobSession, lang, config: dict):
    reduzir = bool(config.get("reduzir_extremos"))
    campos = {k: v for k, v in config.items() if k in SemanticMapConfig.model_fields and v is not None}
    parametros = SemanticMapConfig(**campos).model_dump()
    tabelas = tabelas_do_mapa_dos_resultados(session, lang, parametros, reduzir_extremos=reduzir)
    sobre = sobre_da_vista(
        session,
        lang,
        etapa="s8",
        vista="resultsMap",
        modo=None,
        parametros=parametros_do_mapa_dos_resultados(parametros, reduzir),
    )
    return tabelas, sobre


# AC com os parâmetros gravados pela tela (que marcam os pontos da figura).
def _afc(session: JobSession, lang, config: dict):
    parametros = {**_AFC_PADRAO, **{k: v for k, v in config.items() if k in _AFC_PADRAO}}
    tabelas, extras = tabelas_da_afc(session, lang, parametros)
    visiveis = [
        (k, v)
        for k, v in parametros.items()
        if k not in ("metadados_selecionados", "categorias_excluidas")
    ]
    sobre = sobre_da_vista(
        session, lang, etapa="s8", vista="afc", modo=None, parametros=extras + visiveis
    )
    return tabelas, sobre


# Série temporal com o cálculo que o pacote usou, de todos os tópicos (a
# seleção de tópicos é um corte de exibição).
def _serie(session: JobSession, lang):
    configs = session.state.viz_configs or {}
    config = configs.get("timeSeries") or {}
    temporal = next(v for v in session.state.metadata.variables if v.type == "temporal")
    parametros = {
        "date_column": temporal.column or temporal.name,
        "n_bins": config.get("n_bins"),
        "date_format": config.get("date_format") or None,
        "divisao": config.get("divisao"),
    }
    tabelas = tabelas_da_serie_temporal(session, lang, parametros)
    sobre = sobre_da_vista(
        session,
        lang,
        etapa="s8",
        vista="timeSeries",
        modo=None,
        parametros=list(parametros.items()),
    )
    return tabelas, sobre


# O sufixo do arquivo de cada formato dos documentos: os dois TXT
# Alceste/IRaMuTeQ têm a mesma extensão.
_SUFIXO_DOS_DOCUMENTOS = {"html": "", "iramuteq": "", "iramuteqProcessado": "-processado"}


# Documentos característicos de cada tópico exportado, todos, nos
# ``formatos`` pedidos: ``html``, ``iramuteq`` (TXT Alceste/IRaMuTeQ com o
# texto bruto) e ``iramuteqProcessado``. A base classificada é montada uma
# vez para todos os tópicos.
def documentos_dos_topicos(
    session: JobSession,
    lang: str | None,
    topic_ids: list[int],
    formatos: tuple[str, ...] = ("html", "iramuteq"),
) -> dict[str, bytes]:
    pasta = _arquivo(lang, "documentsDir")
    base = base_com_chaves(session, lang)
    saida: dict[str, bytes] = {}
    for topic_n in topic_ids:
        numero = numero_de_exibicao(topic_n)
        if numero is None:
            continue
        try:
            conjunto = conjunto_do_topico(session, lang, topic_n, None, None)
        except Exception as exc:
            log.warning("Package documents of topic %s skipped: %s", topic_n, exc)
            continue
        sobre = sobre_da_vista(
            session,
            lang,
            etapa="s8",
            vista="documentsTopic",
            modo=None,
            parametros=parametros_do_conjunto(lang, "topic", conjunto, None, {}, com_titulo=False),
            enxuto=True,
        )
        for formato in formatos:
            arquivo = arquivo_do_conjunto(session, lang, conjunto, sobre, formato, base=base)
            sufixo = _SUFIXO_DOS_DOCUMENTOS.get(formato, "")
            saida[f"{pasta}/t{numero:02d}{sufixo}.{arquivo.extensao}"] = arquivo.conteudo
    return saida


__all__ = ["dados_das_vistas", "documentos_dos_topicos", "lista_de_topicos"]
