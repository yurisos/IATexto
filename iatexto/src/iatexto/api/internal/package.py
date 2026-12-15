from __future__ import annotations
import json
import re
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.api.arredondamento import json_arredondado
from iatexto.api.internal import masks
from iatexto.api.internal.coherence import read_coherence
from iatexto.api.internal.coherence_curve import read_curve
from iatexto.api.internal.exports import (
    _build_classified_dataframe,
    _build_iramuteq_corpus,
)
from iatexto.api.internal.mapa_semantico import extract_semantic_map_data
from iatexto.api.internal.metadata_inventory import extract_metadata_labels
from iatexto.api.internal.metadata_labels import rotulos_do_wizard
from iatexto.api.internal.network_layouts import arquivos_de_layout, ler_vista
from iatexto.api.internal.planilha import cabe_na_planilha, planilha_de_tabela
from iatexto.api.internal.results import (
    afc_em_cache,
    config_de_nuvem,
    extract_afc_figure_data,
    extract_chi2_stats,
    extract_dendrogram_figure_data,
    extract_dendrogram_pre_fusion_figure_data,
    extract_enriched_topics_network,
    extract_global_word_network,
    extract_highlighted_texts,
    extract_profile_cards,
    extract_time_series_data,
    extract_topic_metadata,
    extract_topic_node_clouds,
    extract_topic_underrepresented_items,
    extract_topic_vocabulary,
    extract_topic_word_network,
    extract_topic_wordcloud,
    extract_topic_wordcloud_svg,
    extract_topics,
    has_pre_fusion_data,
    umap_em_cache,
)
from iatexto.api.internal.trechos_excluidos import tabela_de_trechos_excluidos
from iatexto.api.mapping import frontend_state_to_config
from iatexto.api.schemas import (
    SemanticMapConfig,
    SemanticMapResult,
    exportable_state,
)
from iatexto.i18n import tr
from iatexto.topic_display import numero_de_exibicao, renomear_colunas_de_topico

if TYPE_CHECKING:
    from pathlib import Path
    from iatexto.api.internal.store import JobSession

log = get_logger(__name__)

# Nomes de campo aceitos por cada extrator de rede — o resto de um config
# persistido (escala de nó, tamanho de fonte, formato do nó...) é estilo
# puro, consumido só no cliente, e cai fora aqui sem precisar de uma
# lista de exclusão. Espelham exatamente os kwargs de
# ``_construir_enriched_topics_network``/``_construir_global_word_network``/
# ``_construir_topic_word_network`` em ``results.py`` — e as mesmas
# chaves que ``enrichedTopicsNetworkQuery``/``globalWordNetworkQuery``/
# ``topicWordNetworkQuery`` usam no front, porque os configs persistidos
# em ``vizConfigs`` já chegam nesse formato (snake_case).
_CAMPOS_REDE_TOPICOS = (
    "max_palavras_por_topico", "max_metadados_por_topico", "arvore_maxima",
    "ligacoes_complementares", "percentil_min_ligacoes", "percentil_min_complementares",
    "identificar_comunidades", "metodo_comunidades", "resolucao",
    "eliminar_palavras_repetidas", "min_count_topicos", "min_count_palavras",
    "min_count_metadados", "rotulo_do_topico", "metadados_selecionados",
    "centralidade_pos_mst", "manter_conectada", "exibir_metadados", "categorias_excluidas",
)
_CAMPOS_REDE_PALAVRAS_GLOBAL = (
    "kind", "janela_contexto", "arvore_maxima", "ligacoes_complementares",
    "min_count", "max_count", "percentil_min_ligacoes", "percentil_min_complementares",
    "identificar_comunidades", "metodo_comunidades", "resolucao", "top_n_palavras",
    "metodo_cor", "centralidade_pos_mst", "manter_conectada",
)
_CAMPOS_REDE_PALAVRAS_TOPICO = (
    "kind", "janela_contexto_rede", "arvore_maxima", "ligacoes_complementares",
    "min_count", "max_count", "percentil_min_ligacoes", "percentil_min_complementares",
    "identificar_comunidades", "metodo_comunidades", "resolucao", "top_n_palavras",
    "centralidade_pos_mst", "manter_conectada",
)
# Espelham ``AfcConfig`` em ``step8_results.jsx`` — os mesmos nomes que
# ``onApply`` já monta em snake_case, porque a config de cada card em
# ``vizConfigs.analisesAc`` chega nesse formato. ``min_presenca_palavra`` é o campo crítico da AFC: ele entra
# no fingerprint do cache (ver ``_get_afc`` em ``results.py``), então
# exportar sem ele reproduz o fit ERRADO quando o usuário afastou o
# valor do default — ``only_if_cached=True`` não acha o cache daquele
# fingerprint e a AFC some do pacote, mesmo já tendo sido calculada ao
# vivo.
_CAMPOS_AFC = (
    "exibir_topicos", "exibir_palavras", "exibir_metadados", "metadados_selecionados",
    "n_dim", "min_presenca_palavra", "top_n_cont_topicos",
    "top_n_cont_palavras", "top_n_cont_metadados", "reduzir_extremos",
    "categorias_excluidas",
)
# Os parâmetros de ``extract_semantic_map_data``, com os mesmos nomes da
# config de cada mapa em ``vizConfigs.mapasSemanticos``.
_CAMPOS_MAPA_SEMANTICO = tuple(SemanticMapConfig.model_fields)

# Coluna interna das tabelas exportadas → chave de ``exports:columns``.
_COLUNAS = {
    "Índice": "index",
    "Texto": "text",
    "Texto Processado": "processedText",
    "Tópico": "topic",
    "Nome Tópico": "topicName",
    "Tópico (nº)": "topicNumber",
    "Texto (nº)": "textNumber",
    "Escore": "score",
    "Posto": "rank",
    "ID": "id",
    "Palavra": "word",
    "Ocorrências": "occurrences",
    "Frequência (F)": "frequency",
    "Contingência (N)": "contingency",
    "TF-IDF médio (0-1)": "tfidf",
    "Característica": "feature",
    "Total": "total",
    "Etapa": "step",
    "Motivo": "reason",
    "Trecho": "passage",
}


# Filtra um config persistido em ``session.state.viz_configs`` (dict
# snake_case, mesmo formato que os extratores aceitam) para os campos
# que UM extrator específico entende. Sem isso, a exportação roda a
# função com todos os defaults — não a configuração que o usuário
# efetivamente aplicou na tela ao vivo (filtros de contagem, MST,
# comunidades, presença mínima da AFC...), o que fazia a viz exportada
# divergir (ou até sumir, no caso da AFC) da vista na Etapa 08.
def _kwargs_persistidos(config: dict | None, campos: tuple[str, ...]) -> dict[str, Any]:
    if not config:
        return {}
    return {campo: config[campo] for campo in campos if config.get(campo) is not None}


# As redes de palavras criadas pelo "+", como
# ``{"corpus": [(id, config)], "topico": [(id, config)]}``. Mesma leitura de
# ``redesDoProjeto`` em ``network/redes_estado.js``: projeto salvo sem cards
# tem as configs convertidas com os MESMOS ids que o front dá a elas, para o
# viewer achar os arquivos.
def _redes_de_palavras(viz_configs: dict) -> dict[str, list[tuple[int, dict]]]:
    salvas = viz_configs.get("redesPalavras")
    if isinstance(salvas, dict):
        return {lado: _redes_do_lado(salvas.get(lado)) for lado in ("corpus", "topico")}
    por_tipo = viz_configs.get("totalNetByKind")
    if not isinstance(por_tipo, dict):
        antiga = viz_configs.get("totalNet")
        por_tipo = {antiga.get("kind", "npmi"): antiga} if isinstance(antiga, dict) else {}
    corpus = [
        {**por_tipo[kind], "kind": kind}
        for kind in ("npmi", "coocorrencia", "semantica")
        if isinstance(por_tipo.get(kind), dict)
    ]
    topico = _config_aplicada(viz_configs, "networkConfig", "wordNetworkApplied")
    return {
        "corpus": list(enumerate(corpus, start=1)),
        "topico": [(1, {"kind": "npmi", **topico})] if topico else [],
    }


# As redes válidas de um lado salvo: ``[(id, config)]``.
def _redes_do_lado(lado: Any) -> list[tuple[int, dict]]:
    redes = lado.get("redes") if isinstance(lado, dict) else None
    return [
        (rede["id"], rede["config"])
        for rede in redes or []
        if isinstance(rede, dict)
        and isinstance(rede.get("id"), int)
        and isinstance(rede.get("config"), dict)
    ]


# Os mapas semânticos dos resultados, um por card: ``[(id, config)]``. Mesma
# leitura de ``mapasDoProjeto`` em ``planos_estado.js``: projeto de
# antes dos cards tem uma config de UMAP, que é o mapa 1, com documentos e
# tópicos.
def mapas_semanticos(viz_configs: dict) -> list[tuple[int, dict]]:
    salvos = viz_configs.get("mapasSemanticos")
    if isinstance(salvos, dict):
        return _redes_do_lado(salvos)
    antiga = _config_aplicada(viz_configs, "umap")
    if antiga is None:
        return []
    config = {k: v for k, v in antiga.items() if k != "sample"}
    return [(1, {**config, "termos": False, "amostra": antiga.get("sample") or 1.0})]


# As análises de correspondências, uma por card: ``[(id, config)]``. Mesma
# leitura de ``acsDoProjeto`` em ``planos_estado.js``: projeto de antes dos
# cards tem uma config só, que é a AC 1.
def analises_ac(viz_configs: dict) -> list[tuple[int, dict]]:
    salvas = viz_configs.get("analisesAc")
    if isinstance(salvas, dict):
        return _redes_do_lado(salvas)
    antiga = _config_aplicada(viz_configs, "afc")
    return [] if antiga is None else [(1, antiga)]


# Config de uma vista que o usuário GEROU, ou ``None``. O pacote reproduz o
# que está na tela: vista que nunca foi gerada não entra, nem com os
# defaults, porque o viewer a ofereceria como se o autor a tivesse visto.
# ``bandeira`` é a marca de "aplicada" quando o front a guarda à parte da
# config (a rede por tópico guarda as duas).
def _config_aplicada(viz_configs: dict, chave: str, bandeira: str | None = None) -> dict | None:
    config = viz_configs.get(chave)
    if not isinstance(config, dict):
        return None
    if bandeira is not None and viz_configs.get(bandeira) is not True:
        return None
    return config


# Vistas da Etapa 08 que o pacote consegue exportar agora, pelo id da aba
# no front. Uma função só decide, para
# a montagem do pacote e para a lista do popover, e as duas não divergem.
# Dendrograma, χ² e nuvem saem do modelo e entram sempre; o mapa semântico
# (id ``umap``) pede um card com a projeção pronta e a AC, um card com o
# ajuste pronto (montar o pacote não dispara fit); a
# série, config e variável temporal; as redes, um card na lista; a
# avaliação, medições do modelo definitivo. Perfil e Documentos não estão
# aqui: vão sempre.
def vistas_exportaveis(session: JobSession) -> list[str]:
    viz_configs = session.state.viz_configs or {}
    vistas = ["dendrogram", "chi2", "wordcloud"]
    if any(umap_em_cache(session, c.get("n_dim") or 2) for _, c in mapas_semanticos(viz_configs)):
        vistas.append("umap")
    acs = analises_ac(viz_configs)
    if any(afc_em_cache(session, c.get("min_presenca_palavra")) for _, c in acs):
        vistas.append("ac")
    if _config_aplicada(viz_configs, "timeSeries") is not None and _variavel_temporal(session):
        vistas.append("time-series")
    redes = _redes_de_palavras(viz_configs)
    for vista, tem in (
        ("topic-network", _redes_de_topicos(viz_configs)),
        ("words-global", redes["corpus"]),
        ("words-topic", redes["topico"]),
        ("coherence", read_coherence(session, "final").runs or read_curve(session, "final").pontos),
    ):
        if tem:
            vistas.append(vista)
    return vistas


# A variável marcada como temporal no wizard, ou ``None``.
def _variavel_temporal(session: JobSession):
    return next((v for v in session.state.metadata.variables if v.type == "temporal"), None)


# Coletor dos payloads de resultado — junta tudo que o pacote de
# exportação (.zip) e o viewer standalone vão consumir.
#
# Retorna um dict {caminho relativo dentro do pacote: bytes}. Pura —
# nenhuma escrita em disco aqui; quem monta o .zip decide onde
# persistir. Assume que o stage "model" já completou (guardado pelo
# endpoint antes de chamar isto).
#
# ``topics`` seleciona um subconjunto de tópicos (``None`` = todos os
# tópicos classificados). ``include_texts``
# é o opt-in de dado sensível: sem ele, nenhum segmento de texto
# entra no pacote. ``texts_limit`` é quantos textos representativos por
# tópico entram quando ``include_texts=True`` (configurável no popover
# da aba "Textos representativos" da Etapa 08). ``iramuteq_textos`` diz
# quais corpus Alceste/IRaMuTeQ montar: ``bruto`` (o texto segmentado, em
# ``corpus-iramuteq.txt``) e/ou ``processado`` (em
# ``corpus-iramuteq-processado.txt``). ``filtros_das_redes`` são os filtros
# de visualização das redes que o front mandou (``_add_filtros_das_redes``).
# ``vistas`` são as vistas escolhidas no popover do pacote (ids de
# ``vistas_exportaveis``); ``None`` leva todas as exportáveis.


# O arquivo do corpus Alceste/IRaMuTeQ no payload, por texto.
ARQUIVO_DO_CORPUS = {
    "bruto": "corpus-iramuteq.txt",
    "processado": "corpus-iramuteq-processado.txt",
}


def collect_export_payload(
    session: JobSession,
    *,
    include_texts: bool = False,
    texts_limit: int = 100,
    include_viz: bool = True,
    topics: list[int] | None = None,
    lang: str | None = None,
    iramuteq_textos: tuple[str, ...] = ("bruto",),
    filtros_das_redes: dict[str, str] | None = None,
    vistas: list[str] | None = None,
) -> dict[str, bytes]:
    payload: dict[str, bytes] = {}
    escolhidas = set(vistas_exportaveis(session)) if include_viz else set()
    if vistas is not None:
        escolhidas &= set(vistas)

    resultado_topicos = extract_topics(session)
    topic_ids = topics if topics is not None else [t.n for t in resultado_topicos.topics]

    # ``include_viz=False`` (preset "Só tabelas") pula todo o trabalho
    # caro daqui — dendrograma, redes, UMAP/AFC, painel e rede por
    # tópico — que só serve para alimentar o viewer embutido no
    # ``index.html``. Quem só quer as tabelas não paga esse custo.
    if include_viz:
        _add_json(payload, "data/topics.json", resultado_topicos.model_dump())
        # Os chips do Perfil saem daqui, sem abrir as tabelas de cada tópico.
        _try_add(
            payload, "data/profile-cards.json", lambda: extract_profile_cards(session).model_dump()
        )
        _add_global_visualizations(session, payload, escolhidas)
        # Cada rede de palavras do tópico vale para todos os tópicos
        # exportados: a config guarda um
        # algoritmo (MST, filtros de contagem...), não um valor por tópico.
        # Sem rede criada na tela, nenhum tópico leva rede.
        redes_do_topico = [
            (rede, _kwargs_persistidos(config, _CAMPOS_REDE_PALAVRAS_TOPICO))
            for rede, config in _redes_de_palavras(session.state.viz_configs or {})["topico"]
            if "words-topic" in escolhidas
        ]
        folder = getattr(session, "folder", None)
        nuvem = config_de_nuvem(folder.root if folder is not None else None)
        contagens = {t.n: t.n_documents or 0 for t in resultado_topicos.topics}
        _add_node_clouds(session, payload, topic_ids, contagens)
        _add_network_views(folder.root if folder is not None else None, payload)
        _add_filtros_das_redes(payload, filtros_das_redes)
        for topic_n in topic_ids:
            _add_per_topic_visualizations(
                session,
                payload,
                topic_n,
                include_texts=include_texts,
                texts_limit=texts_limit,
                redes=redes_do_topico,
                nuvem=nuvem,
                com_nuvem="wordcloud" in escolhidas,
            )

    _add_tables(session, payload, topic_ids, lang)

    payload["config.json"] = _build_config_json(session, lang).encode("utf-8")
    if iramuteq_textos:
        df_classificado, meta_cols = _build_classified_dataframe(session, lang)
        for texto in iramuteq_textos:
            payload[ARQUIVO_DO_CORPUS[texto]] = _build_iramuteq_corpus(
                df_classificado, meta_cols, lang, texto_processado=texto == "processado"
            ).encode("utf-8")
    return payload


# Serializa um pydantic model (ou dict já serializável) como JSON UTF-8
# em ``payload[caminho]``, com os floats a 6 algarismos significativos
# (``arredondamento.py``). Silencioso sobre o tipo — os extratores
# devolvem ora ``str`` (figuras Plotly, já JSON), ora modelos pydantic.
def _add_json(payload: dict[str, bytes], caminho: str, dado: Any) -> None:
    if isinstance(dado, str):
        payload[caminho] = dado.encode("utf-8")
    else:
        payload[caminho] = json_arredondado(dado).encode("utf-8")


# Roda ``fn`` e grava o resultado; loga e pula em caso de falha. Reservado
# a itens OPCIONAIS do pacote (uma rede ou gráfico que não fecha para um
# corpus pequeno não pode derrubar a exportação inteira).
def _try_add(payload: dict[str, bytes], caminho: str, fn) -> None:
    try:
        _add_json(payload, caminho, fn())
    except Exception as exc:
        log.warning("Export item %r skipped: %s", caminho, exc)


# Árvores da CHD (final e pré-fusão), quando o método foi a CHD e elas
# existem: o seletor de árvore do viewer as lê destes arquivos. O extrator
# cai na de similaridade quando a da CHD não vale, e aí nada é gravado.
def _add_arvores_chd(session: JobSession, payload: dict[str, bytes]) -> None:
    modelo = getattr(session, "modelo", None)
    if getattr(modelo, "chd", None) is None:
        return
    extratores = {
        "data/dendrogram-chd.json": lambda: extract_dendrogram_figure_data(session, arvore="chd"),
        "data/dendrogram-pre-fusion-chd.json": (
            lambda: extract_dendrogram_pre_fusion_figure_data(session, arvore="chd")
        ),
    }
    for caminho, extrair in extratores.items():
        if caminho.endswith("pre-fusion-chd.json") and not has_pre_fusion_data(session):
            continue
        try:
            dados = extrair()
        except Exception as exc:
            log.warning("Export item %r skipped: %s", caminho, exc)
            continue
        if dados.get("arvore") == "chd":
            _add_json(payload, caminho, dados)


# As vistas globais em ``escolhidas`` (ids de ``vistas_exportaveis``). A
# avaliação da Etapa 06 não é vista da Etapa 08 e segue como antes. O mapa
# semântico da Etapa 05, exploratório, não entra: o do modelo é o daqui.
def _add_global_visualizations(
    session: JobSession, payload: dict[str, bytes], escolhidas: set[str]
) -> None:
    viz_configs = session.state.viz_configs or {}
    if "dendrogram" in escolhidas:
        _add_dendrogramas(session, viz_configs, payload)
    _add_mapas_e_afc(session, viz_configs, payload, escolhidas)
    if "topic-network" in escolhidas:
        _add_redes_de_topicos(session, viz_configs, payload)
    if "words-global" in escolhidas:
        _add_redes_do_corpus(session, viz_configs, payload)
    if "time-series" in escolhidas:
        _add_serie_temporal(session, viz_configs, payload)
    _add_mask_data(session, payload)
    _add_coerencia(session, payload, final="coherence" in escolhidas)
    # Tabela completa de χ² (sem paginação) — o viewer standalone pagina,
    # ordena e busca em memória sobre ela; ``tabelas/chi2.csv`` (em
    # ``_add_tables``) é a mesma informação para quem vai abrir noutra
    # ferramenta, não para o viewer.
    if "chi2" in escolhidas:
        _try_add(
            payload,
            "data/chi2-full.json",
            lambda: extract_chi2_stats(
                session, page=0, page_size=1_000_000, q="", sort_by="", sort_dir="desc"
            ).model_dump(),
        )


# Dendrograma final (com o recorte top-N da tela), pré-fusão e árvores da CHD.
def _add_dendrogramas(session: JobSession, viz_configs: dict, payload: dict[str, bytes]) -> None:
    top_n_dendrograma = (viz_configs.get("dendrogram") or {}).get("topN")
    _try_add(
        payload,
        "data/dendrogram.json",
        lambda: extract_dendrogram_figure_data(session, top_n=top_n_dendrograma),
    )
    # Sem fusão de tópicos não existem dados pré-fusão, e isso não é
    # falha de exportação — o viewer trata a ausência do arquivo com o
    # mesmo aviso calmo que a Etapa 08 mostra ao vivo. Perguntar antes
    # evita o WARNING de item pulado em todo projeto que não fundiu.
    if has_pre_fusion_data(session):
        _try_add(
            payload,
            "data/dendrogram-pre-fusion.json",
            lambda: extract_dendrogram_pre_fusion_figure_data(session),
        )
    _add_arvores_chd(session, payload)


# Mapas semânticos e AFC escolhidos, com os filtros que o usuário aplicou por último na
# tela ao vivo (persistidos em ``viz_configs`` quando o popover de config é
# submetido). Vista sem config salva nunca foi gerada e fica fora do pacote
# (ver ``_config_aplicada``). ``only_if_cached=True`` evita que montar o
# pacote dispare um fit novo. Um cache sem config não basta: o mapa
# semântico da Etapa 05 deixa o fit do UMAP pronto sem que a vista da Etapa
# 08 tenha sido gerada. Os kwargs persistidos importam também para achar o
# cache: ``min_presenca_palavra`` entra no fingerprint da AFC (``_get_afc``
# em results.py).
def _add_mapas_e_afc(
    session: JobSession, viz_configs: dict, payload: dict[str, bytes], escolhidas: set[str]
) -> None:
    for mapa, config in mapas_semanticos(viz_configs) if "umap" in escolhidas else []:
        kwargs = _kwargs_persistidos(config, _CAMPOS_MAPA_SEMANTICO)
        _try_add(
            payload,
            f"data/semantic-maps/r{mapa}.json",
            lambda kwargs=kwargs: SemanticMapResult(
                **extract_semantic_map_data(session, only_if_cached=True, **kwargs)
            ).model_dump(),
        )
    for ac, config in analises_ac(viz_configs) if "ac" in escolhidas else []:
        kwargs = _kwargs_persistidos(config, _CAMPOS_AFC)
        _try_add(
            payload,
            f"data/afc/r{ac}.json",
            lambda kwargs=kwargs: extract_afc_figure_data(session, only_if_cached=True, **kwargs),
        )


# Medições de coerência gravadas: as da Etapa 06 (``initial``) sempre, as do
# modelo definitivo só com a avaliação escolhida.
def _add_coerencia(session: JobSession, payload: dict[str, bytes], *, final: bool) -> None:
    for scope in ("initial", "final") if final else ("initial",):
        estado = read_coherence(session, scope)
        if estado.runs:
            _add_json(payload, f"data/coherence-{scope}.json", estado.model_dump())
        curva = read_curve(session, scope)
        if curva.pontos:
            _add_json(
                payload, f"data/coherence-curve-{scope}.json", curva.model_dump(exclude={"aviso"})
            )


# Série temporal como foi gerada na tela: a coluna é a variável marcada como
# "temporal" no wizard (a mesma que ``ResultsCanvas`` usa), e o cálculo leva
# o agrupamento, o formato de data e o modo categórico salvos. A seleção de
# tópicos e o Top N são recortes do cliente e viajam no ``vizConfigs``.
def _add_serie_temporal(session: JobSession, viz_configs: dict, payload: dict[str, bytes]) -> None:
    config = _config_aplicada(viz_configs, "timeSeries")
    temporal = _variavel_temporal(session)
    if config is None or temporal is None:
        return
    _try_add(
        payload,
        "data/time-series.json",
        lambda: extract_time_series_data(
            session,
            date_column=temporal.column or temporal.name,
            n_bins=config.get("n_bins"),
            date_format=config.get("date_format") or None,
            divisao=config.get("divisao"),
        ),
    )


# Máscaras de metadado e de vocabulário para o viewer exportado.
#
# Os rótulos de tópico já chegam mascarados: o backend os aplica no modelo
# antes de extrair qualquer payload. Os outros dois, não: a máscara é
# resolvida na ponta que EXIBE, e no viewer essa ponta são os mesmos
# componentes React da Etapa 08. Por isso o pacote leva o dicionário, e não
# rótulos já resolvidos: o viewer usa o caminho do app, e não uma segunda
# implementação.
#
# O metadado leva junto o inventário porque a chave da máscara dele é o par
# ``(coluna, valor original)``, que não viaja em payload nenhum. O
# vocabulário não precisa: a chave é o próprio termo canônico.
#
# Os rótulos da Etapa 01 viajam no state embutido (``config.json``), e o
# viewer os junta como base da máscara, como o app. Por isso o inventário
# vai também quando só eles existem. Sem máscara ativa e sem rótulo nada é
# gravado, e o viewer cai na identidade.
def _add_mask_data(session: JobSession, payload: dict[str, bytes]) -> None:
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    ativa = masks.ler(folder.root)["active"]
    if not ativa and not rotulos_do_wizard(getattr(session, "state", None)):
        return
    _try_add(payload, "data/metadata-labels.json", lambda: extract_metadata_labels(session).model_dump())
    if not ativa:
        return
    _add_json(
        payload,
        "data/metadata-mask.json",
        {"name": ativa, "labels": masks.rotulos(folder.root, "metadata", ativa)},
    )
    _add_json(
        payload,
        "data/vocabulary-mask.json",
        {"name": ativa, "labels": masks.rotulos(folder.root, "vocabulary", ativa)},
    )


# Largura de cada nó em nuvem na tela, pela mesma conta do front
# (``caixaDaNuvem`` em ``network/node_cloud.js``, com ``fracaoDoMaior`` de
# ``network/scale.js``): o par de tamanho da nuvem (padrão 8 a 12, como em
# ``network/topics.jsx``), com a raiz da fração do maior N, vezes 10 px e
# presa entre 80 e 400.
def _larguras_dos_nos(config: dict, topic_ids: list[int], contagens: dict[int, int]) -> list[float]:
    def numero(chave, padrao):
        valor = config.get(chave)
        return valor if isinstance(valor, (int, float)) and not isinstance(valor, bool) else padrao

    minimo, maximo = numero("min_scale_topico_nuvem", 8), numero("max_scale_topico_nuvem", 12)
    valores = [contagens.get(t, 0) for t in topic_ids]
    maior = max(valores, default=0)
    larguras = []
    for valor in valores:
        fracao = valor / maior if maior > 0 else 0
        escala = minimo + fracao**0.5 * (maximo - minimo)
        larguras.append(min(400.0, max(80.0, escala * 10)))
    return larguras


# Contraste salvo da nuvem do nó, de 0 a 1. O campo do front aceita
# vírgula e pode chegar como texto; fora disso, o padrão 0,2.
def _contraste_da_nuvem(valor: Any) -> float:
    try:
        numero = float(str(valor).replace(",", "."))
    except ValueError:
        return 0.2
    return numero if 0 <= numero <= 1 else 0.2


# Vista salva das redes (``layouts/<escopo>.json``), uma entrada por
# escopo. Sem ela o viewer sorteia um desenho novo a cada abertura e perde
# os nomes de comunidade. São poucos KB por projeto.
def _add_network_views(raiz: Path | None, payload: dict[str, bytes]) -> None:
    if raiz is None:
        return
    for arquivo in arquivos_de_layout(raiz):
        _add_json(payload, f"data/views/{arquivo.stem}.json", ler_vista(raiz, arquivo.stem))


# Filtros de visualização das redes como estavam na tela. Eles moram no
# ``localStorage`` do app, não na pasta do projeto, e por isso chegam no
# pedido de exportação, com as chaves sem o id do projeto. Só entram as
# chaves dos filtros (``iatexto.netfiltros.*`` e ``iatexto.netcompartilhar.*``),
# dentro dos tetos: o viewer as lê no lugar do ``localStorage``.
_CHAVE_DE_FILTRO = re.compile(r"^iatexto\.(netfiltros|netcompartilhar)\.[A-Za-z0-9_.-]{1,120}$")
_MAX_FILTROS = 2000
_MAX_BYTES_FILTRO = 50_000


def _add_filtros_das_redes(payload: dict[str, bytes], filtros: dict[str, str] | None) -> None:
    validos = {
        chave: valor
        for chave, valor in (filtros or {}).items()
        if isinstance(chave, str)
        and isinstance(valor, str)
        and _CHAVE_DE_FILTRO.match(chave)
        and len(valor) <= _MAX_BYTES_FILTRO
    }
    if validos:
        _add_json(payload, "data/network-filters.json", dict(list(validos.items())[:_MAX_FILTROS]))


# Nuvens dos nós de cada rede de tópicos que desenha o tópico como nuvem,
# em ``data/topic-networks/r<id>.clouds.json``: os arranjos de todos os
# tópicos, com a forma, o teto e o contraste da config daquela rede. A
# fonte em que foram medidos (``IATexto Nuvem``) já vem no CSS do viewer.
def _add_node_clouds(
    session: JobSession, payload: dict[str, bytes], topic_ids: list[int], contagens: dict[int, int]
) -> None:
    em_nuvem = [
        (rede, config)
        for rede, config in _redes_de_topicos(session.state.viz_configs or {})
        if config.get("formato_topico") == "nuvem"
    ]
    for rede, config in em_nuvem:
        _add_nuvens_da_rede(session, payload, rede, config, topic_ids, contagens)


# Os arranjos das nuvens dos nós de uma rede de tópicos.
def _add_nuvens_da_rede(
    session: JobSession,
    payload: dict[str, bytes],
    rede: int,
    config: dict,
    topic_ids: list[int],
    contagens: dict[int, int],
) -> None:
    forma = config.get("forma_nuvem_topico")
    teto = config.get("max_termos_nuvem_topico")
    _try_add(
        payload,
        f"data/topic-networks/r{rede}.clouds.json",
        lambda: extract_topic_node_clouds(
            session,
            topic_ids,
            forma=forma if forma in ("retangulo", "circulo") else "circulo",
            max_words=teto if isinstance(teto, int) and 5 <= teto <= 50 else 20,
            relative_scaling=_contraste_da_nuvem(config.get("contraste_nuvem_topico")),
            widths=_larguras_dos_nos(config, topic_ids, contagens),
        ).model_dump(),
    )


# As redes de tópicos criadas pelo "+", como ``[(id, config)]``. A config de
# projeto salvo sem cards não é convertida.
def _redes_de_topicos(viz_configs: dict) -> list[tuple[int, dict]]:
    return _redes_do_lado(viz_configs.get("redesTopicos"))


# Todas as redes de tópicos, uma por card, em
# ``data/topic-networks/r<id>.json``.
def _add_redes_de_topicos(session: JobSession, viz_configs: dict, payload: dict[str, bytes]) -> None:
    for rede, config in _redes_de_topicos(viz_configs):
        kwargs = _kwargs_persistidos(config, _CAMPOS_REDE_TOPICOS)
        _try_add(
            payload,
            f"data/topic-networks/r{rede}.json",
            lambda kwargs=kwargs: extract_enriched_topics_network(session, **kwargs).model_dump(),
        )


# Todas as redes de palavras do corpus, uma por card, em
# ``data/word-networks/corpus.r<id>.json``. O id vai ao extrator, que lê o
# resultado gravado em disco e só calcula o que falta.
def _add_redes_do_corpus(session: JobSession, viz_configs: dict, payload: dict[str, bytes]) -> None:
    for rede, config in _redes_de_palavras(viz_configs)["corpus"]:
        kwargs = _kwargs_persistidos(config, _CAMPOS_REDE_PALAVRAS_GLOBAL)
        _try_add(
            payload,
            f"data/word-networks/corpus.r{rede}.json",
            lambda rede=rede, kwargs=kwargs: extract_global_word_network(
                session, rede=rede, **kwargs
            ).model_dump(),
        )


# As redes de palavras do tópico, uma por card, em
# ``<pasta do tópico>/word-networks/r<id>.json``.
def _add_redes_do_topico(
    session: JobSession, payload: dict[str, bytes], topic_n: int, prefixo: str, redes
) -> None:
    for rede, kwargs in redes:
        _try_add(
            payload,
            f"{prefixo}/word-networks/r{rede}.json",
            lambda rede=rede, kwargs=kwargs: extract_topic_word_network(
                session, topic_n, rede=rede, **kwargs
            ).model_dump(),
        )


def _add_per_topic_visualizations(
    session: JobSession,
    payload: dict[str, bytes],
    topic_n: int,
    *,
    include_texts: bool,
    texts_limit: int = 100,
    redes: list[tuple[int, dict[str, Any]]] = (),
    nuvem: dict[str, Any] | None = None,
    com_nuvem: bool = True,
) -> None:
    # Pasta pelo número de EXIBIÇÃO: o pacote é entregue a uma pessoa, que
    # navega por ele. O viewer embutido converte na leitura
    # (``standalone/staticApi.js``), que é a única fronteira do lado dele.
    prefixo = f"data/topics/{numero_de_exibicao(topic_n)}"
    _try_add(
        payload,
        f"{prefixo}/vocabulary.json",
        lambda: extract_topic_vocabulary(session, topic_n).model_dump(),
    )
    _try_add(
        payload,
        f"{prefixo}/metadata.json",
        lambda: extract_topic_metadata(session, topic_n).model_dump(),
    )
    _try_add(
        payload,
        f"{prefixo}/underrepresented.json",
        lambda: extract_topic_underrepresented_items(session, topic_n).model_dump(),
    )
    _add_redes_do_topico(session, payload, topic_n, prefixo, redes)
    # O viewer desenha a nuvem no canvas a partir do arranjo (``layout``),
    # com a fonte do app (``IATexto Nuvem``); o PNG só vai quando não
    # há arranjo (ver ``_nuvem_sem_png``). O SVG é do download vetorial.
    # Os dois seguem a config de nuvem do projeto, como a aba ao vivo.
    if com_nuvem:
        _try_add(
            payload,
            f"{prefixo}/wordcloud.json",
            lambda: _nuvem_sem_png(extract_topic_wordcloud(session, topic_n, **(nuvem or {}))),
        )
        _try_add(
            payload,
            f"{prefixo}/wordcloud.svg",
            lambda: extract_topic_wordcloud_svg(session, topic_n, **(nuvem or {})),
        )
    if include_texts:
        _try_add(
            payload,
            f"{prefixo}/texts.json",
            lambda: extract_highlighted_texts(session, topic_n, limit=texts_limit).model_dump(),
        )


# CSV para scripts, no padrão internacional: vírgula, ponto decimal e UTF-8
# sem BOM, o que R, pandas, SPSS e Stata leem sem ajuste. Quem abre no Excel
# tem a planilha ao lado (``_gravar_tabela``).
def _df_to_csv_bytes(df, *, index: bool) -> bytes:
    return df.to_csv(index=index, lineterminator="\n").encode("utf-8")


# Grava uma tabela nas duas formas: planilha, para ler, e CSV, para scripts e
# como cópia integral do que passar dos limites do Excel.
def _gravar_tabela(payload, nome: str, df, aba: str, *, index: bool) -> None:
    if cabe_na_planilha(df, index=index):
        payload[f"tabelas/{nome}.xlsx"] = planilha_de_tabela(df, aba, index=index)
    else:
        log.warning("Tabela %s passa dos limites do .xlsx e sai só em CSV.", nome)
    payload[f"tabelas/csv/{nome}.csv"] = _df_to_csv_bytes(df, index=index)


# Rótulo de uma coluna interna no idioma do export. "Tópico N" (já com o
# número de exibição) vira ``columns.topicN``; colunas de metadado e de
# similaridade (``Simi_N``) são do usuário ou técnicas e passam intactas.
def _rotulo_coluna(nome, lang: str | None):
    texto = str(nome)
    if texto in _COLUNAS:
        return tr(lang, f"exports:columns.{_COLUNAS[texto]}")
    numero = texto.removeprefix("Tópico ")
    if numero != texto and numero.isdigit():
        return tr(lang, "exports:columns.topicN", n=numero)
    return nome


# Cópia do DataFrame com cabeçalhos e nome do índice no idioma do export.
def _traduzir_tabela(df, lang: str | None):
    traduzida = df.rename(columns=lambda coluna: _rotulo_coluna(coluna, lang))
    if traduzida.index.name is not None:
        traduzida = traduzida.rename_axis(_rotulo_coluna(traduzida.index.name, lang))
    return traduzida


def _add_tables(
    session: JobSession, payload: dict[str, bytes], topic_ids: list[int], lang: str | None = None
) -> None:
    aba = lambda chave: tr(lang, f"exports:files.{chave}")  # noqa: E731
    df_classificado, _ = _build_classified_dataframe(session, lang)
    _gravar_tabela(
        payload,
        "base-classificada",
        _traduzir_tabela(df_classificado, lang),
        aba("classifiedBase"),
        index=False,
    )

    trechos = tabela_de_trechos_excluidos(session, lang)
    if len(trechos):
        _gravar_tabela(
            payload,
            "trechos-excluidos",
            _traduzir_tabela(trechos, lang),
            aba("excludedPassages"),
            index=False,
        )

    stats = session.stats_vocabulario_df
    if stats is not None:
        _gravar_tabela(
            payload, "vocabulario", _traduzir_tabela(stats, lang), aba("vocabulary"), index=True
        )

    modelo = session.modelo
    if modelo is not None:
        if getattr(modelo, "topicos_chi2", None) is None:
            try:
                modelo.set_topicos_chi2()
            except Exception as exc:
                log.warning("chi² computation failed during package export: %s", exc)
        chi2_obj = getattr(modelo, "chi2", None)
        df_chi2 = getattr(chi2_obj, "_df_chi2", None)
        df_cont = getattr(chi2_obj, "_df_contingencia", None)
        # Cabeçalhos renumerados na serialização: estas tabelas são
        # entregável de leitura, não payload. O DataFrame do modelo (e a
        # resposta da API, onde "Tópico N" é chave de ``Chi2StatsRow`` e
        # valor de ``sort_by``) fica intacto — ``renomear_colunas_de_topico``
        # devolve uma cópia.
        if df_chi2 is not None:
            _gravar_tabela(
                payload,
                "chi2",
                _traduzir_tabela(renomear_colunas_de_topico(df_chi2), lang),
                aba("chi2"),
                index=True,
            )
        if df_cont is not None:
            _gravar_tabela(
                payload,
                "contingencia",
                _traduzir_tabela(renomear_colunas_de_topico(df_cont), lang),
                aba("contingency"),
                index=True,
            )


# Arquivo dos trechos que ficaram fora da análise (Etapas 02 e 03), a mesma
# tabela do pacote, em ``.xlsx`` ou no CSV do pacote, ou None quando nada
# foi excluído.
def arquivo_de_trechos_excluidos(
    session: JobSession, lang: str | None = None, formato: str = "xlsx"
) -> bytes | None:
    tabela = tabela_de_trechos_excluidos(session, lang)
    if not len(tabela):
        return None
    traduzida = _traduzir_tabela(tabela, lang)
    if formato == "csv":
        return _df_to_csv_bytes(traduzida, index=False)
    return planilha_de_tabela(traduzida, tr(lang, "exports:files.excludedPassages"))


# Mesmo envelope do endpoint ``export/config`` — mantém os dois formatos
# idênticos para quem compara o config baixado avulso com o do pacote.
def _build_config_json(session: JobSession, lang: str | None = None) -> str:
    from iatexto import __version__ as iatexto_version

    cfg = frontend_state_to_config(session.state)
    return json.dumps(
        {
            "_metadata": {
                "format_version": 2,
                "iatexto_version": iatexto_version,
            },
            "wizard_state": exportable_state(session.state),
            "effective_config": cfg.model_dump(),
        },
        default=str,
        ensure_ascii=False,
        indent=2,
    )


# A nuvem do tópico como o viewer a lê: com arranjo, sem o PNG em base64,
# que pesava ~250 kB por tópico no HTML e só serve de reserva.
def _nuvem_sem_png(nuvem) -> dict:
    dados = nuvem.model_dump()
    if dados.get("layout"):
        dados["image_b64"] = ""
    return dados


__all__ = ["arquivo_de_trechos_excluidos", "collect_export_payload", "vistas_exportaveis"]
