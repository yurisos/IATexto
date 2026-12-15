from __future__ import annotations
import contextlib
import hashlib
import json
import mmap
import struct
import time
import weakref
from collections import OrderedDict
from collections.abc import Iterable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import TYPE_CHECKING
import numpy as np
import pandas as pd
from scipy import sparse
from iatexto._artifacts import JOBLIB_COMPRESS_LEVEL, PARQUET_COMPRESSION
from iatexto._logging import get_logger
from iatexto.api.internal import masks, project_log, refine_journal
from iatexto.api.internal.metadata_labels import rotulos_do_wizard
from iatexto.api.internal.network_layouts import ESCOPO_NUVEM, ler_vista
from iatexto.api.internal.texts import (
    SpanContext,
    build_items,
    chave_da_forma,
    e_token_de_saida,
    formas_do_termo,
    metadata_matcher,
    normalizacao_da_propria,
    resolve_matching_ids,
    slice_window,
    text_matcher,
)
from iatexto.api.internal.workspace import ARTIFACTS_DIRNAME, _atomic_write_json
from iatexto.api.schemas import (
    ChdSummary,
    Chi2StatsPage,
    Chi2StatsRow,
    DendrogramJoin,
    DendrogramLeaf,
    DendrogramResult,
    EnrichedTopicEdge,
    EnrichedTopicNode,
    EnrichedTopicsNetworkResult,
    GlobalWordEdge,
    GlobalWordNetworkResult,
    GlobalWordNode,
    HighlightedTextsResult,
    LexicalResult,
    OutliersPreviewResult,
    PreFusionTopic,
    ProfileCardsResult,
    ProfileCardsTopic,
    RefineJournalEntry,
    RefineState,
    TargetTopicRow,
    TargetTopicsResult,
    TopicDetailDoc,
    TopicDetailResult,
    TopicMetadataResult,
    TopicMetadataRow,
    TopicNodeCloud,
    TopicNodeCloudsResult,
    TopicsResult,
    TopicSummary,
    TopicUnderrepresentedResult,
    TopicUnderrepresentedRow,
    TopicVocabularyResult,
    TopicVocabularyRow,
    TopicWordcloudResult,
    UmapPoint,
    UmapResult,
    UmapTopicCentroid,
    WordTopicDocs,
)
from iatexto.datas import POR_ID, como_texto, detectar_formato, ler_datas, ler_ordinal
from iatexto.i18n import coded
from iatexto.steps.embed.reduce import reduce_to_n_components
from iatexto.steps.model.utils.impressao import impressao_do_modelo, impressao_dos_escores
from iatexto.steps.model.utils.topic_model.networks.comunidades import modularidade
from iatexto.termos import PADRAO_TERMO_PROCESSADO, padrao_termo
from iatexto.topic_display import com_prefixo_de_exibicao, nome_de_topico, numero_de_exibicao

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Extratores de resultado — convertem o estado da instância ``IATexto`` nos
# envelopes JSON declarados em :mod:`iatexto.api.schemas`.
#
# O modelo mantém os resultados espalhados em muitos atributos
# (``bow.stats_vocabulario_df``, ``modelo.topicos_info``,
# ``modelo.bertopic.get_topic(n)``...). O frontend quer dois formatos
# compactos: um sumário lexical (Etapa 04) e um sumário de tópicos (Etapa 08)
# mais uma visão de detalhe por tópico. Este módulo é o único lugar que
# conhece as duas pontas.

# Teto de palavras características por nó de tópico na rede enriquecida.
# A união dos três métodos passa de 60 palavras em corpora grandes, e o
# card e o balão de hover não comportam isso — 24 cobre confortavelmente
# tudo que converge em dois ou três métodos.
MAX_TOP_WORDS_CARD = 24

# Teto de variáveis de metadado por nó de tópico no balão de hover. Mais
# do que isto vira parede de texto sobre o desenho, e a cauda de um χ²
# ordenado por associação é justamente o que menos interessa.
MAX_TOP_METADATA_CARD = 20


# União das três listas de um tópico (N-TF-IDF, N-Simi, χ²) na ordem dos
# balões e cards: convergência (em quantas listas o termo está), depois a
# melhor posição dele em qualquer das listas, depois o termo. Desempatar só
# pela ordem do N-TF-IDF deixaria os termos exclusivos do N-Simi ou do χ² em
# ordem alfabética, e o teto escolheria entre eles pela letra inicial.
# ``plot_tips.js`` (``termosDoTopico``)
# repete a regra.
def ordem_dos_termos_do_topico(*listas) -> list[str]:
    grau: dict[str, int] = {}
    melhor: dict[str, int] = {}
    for lista in listas:
        for posicao, termo in enumerate(lista):
            grau[termo] = grau.get(termo, 0) + 1
            melhor[termo] = min(melhor.get(termo, posicao), posicao)
    return sorted(grau, key=lambda p: (-grau[p], melhor[p], p))

log = get_logger(__name__)


# --------------------------------------------------------------------- #
# Cache de escores em disco (df_scores_v2.parquet)                      #
# --------------------------------------------------------------------- #
#
# ``set_escores_topicos()`` é uma operação cara na primeira chamada (todos
# os tópicos × todos os documentos). O resultado — três colunas numéricas
# no ``df_documentos`` do modelo — é persistido em parquet para sobreviver a evictions
# do InMemoryJobStore (TTL 30 min) e restarts do backend.
#
# Ciclo de vida:
#   persist  → chamado logo após ``set_escores_topicos()`` completar.
#   restore  → chamado antes, para pular o recálculo quando disponível.
#   invalidate → chamado por operações de refinamento que mudam a
#                atribuição de tópicos (redução de outliers, fusão).

# O nome carrega a versão da fórmula. A validação de ``_try_restore_scores``
# só confere as colunas, então mudar como o escore é calculado sem trocar o
# sufixo faria o cache devolver valores da fórmula antiga para sempre.
# Trocar o sufixo aposenta o arquivo velho, que ``_apagar_escores_em_disco``
# remove ao persistir — em disco fica sempre um só.
_SCORES_PARQUET = "df_scores_v2.parquet"
_SCORES_GLOB = "df_scores*.parquet"
_SCORE_COLS = ("N-TF-IDF", "N-Simi", "Chi2", "Escore")


# Chaves de centralidade que a API envia. Cada medida vai em duas
# versões: escalada (medida ÷ maior da rede, "fração do mais central") e
# bruta ("central quanto", a única comparável entre redes e entre
# configurações da mesma rede).
_CENTRALIDADES_API = (
    ("degree", "degree_centrality"),
    ("strength", "strength_centrality"),
    ("opsahl", "opsahl_centrality"),
    ("closeness", "closeness_centrality"),
    ("betweenness", "betweenness_centrality"),
    ("eigenvector", "eigenvector_centrality"),
)


# Campos de centralidade de um nó, prontos para o construtor do schema.
def _centralidades_do_no(centralidades: dict, node_id) -> dict:
    campos: dict = {}
    for nome, chave in _CENTRALIDADES_API:
        bruto = (centralidades.get(chave) or {}).get(node_id)
        escalado = (centralidades.get(f"{chave}_escalado") or {}).get(node_id)
        campos[f"centrality_{nome}"] = None if escalado is None else float(escalado)
        campos[f"centrality_{nome}_raw"] = None if bruto is None else float(bruto)
    return campos


# O grafo sobre o qual as MEDIDAS são calculadas — centralidades e
# comunidades. ``centralidade_pos_mst`` escolhe entre descrever o desenho
# (a árvore mais as complementares, que é o que está na tela) e descrever
# a rede antes da redução. As duas leituras são legítimas e é preciso que
# sejam a MESMA para os dois cálculos: comunidade detectada sobre um grafo
# e centralidade medida sobre outro descreveriam redes diferentes lado a
# lado no mesmo cartão. A rede guarda esse grafo em ``grafo_medido`` (sem
# as pontes negativas, e com a similaridade bruta na rede de tópicos); no
# modo do desenho ele é recortado aos nós que ficaram na tela.
def _grafo_de_medidas(rede, desenhado):
    medido = getattr(rede, "grafo_medido", None)
    if medido is None:
        if getattr(rede, "centralidade_pos_mst", False):
            return desenhado
        return getattr(rede, "grafo_completo", None) or desenhado
    if getattr(rede, "centralidade_pos_mst", False):
        return medido.subgraph([no for no in desenhado if no in medido]).copy()
    return medido


# Comunidade de cada nó, por id do grafo. Devolve vazio quando a detecção
# está desligada — e nó sem comunidade fica com ``None``, que é diferente
# de "comunidade 0": ele não foi classificado.
#
# Nó que existe no grafo pré-MST mas não no desenho entra no cálculo e
# some do resultado: ele influencia o agrupamento sem aparecer, que é o
# ponto de medir antes da redução.
#
# Devolve também a modularidade Q da partição, medida sobre o mesmo grafo
# em que ela foi encontrada (``None`` com a detecção desligada).
def _comunidades_por_no(rede, grafo) -> tuple[dict[int, int], float | None]:
    if not rede.identificar_comunidades:
        return {}, None
    medido = _grafo_de_medidas(rede, grafo)
    comunidades = rede.get_comunidades_nx(medido)
    por_no: dict[int, int] = {}
    for indice, membros in enumerate(comunidades):
        for node_id in membros:
            por_no[int(node_id)] = indice
    return por_no, modularidade(medido, comunidades)


# Atributo numérico opcional de aresta como ``float``, preservando o vazio.
def _float_ou_none(valor) -> float | None:
    return None if valor is None else float(valor)


# Maior peso entre as ligações do desenho que não são ponte (1 sem
# nenhuma): ``width`` é o peso dividido por ele. O front recalcula a
# espessura por tipo; o campo fica para o viewer de pacotes antigos.
def _maior_peso_sem_pontes(grafo) -> float:
    pesos = [
        float(dados.get("weight", 0.0))
        for _, _, dados in grafo.edges(data=True)
        if not dados.get("ponte")
    ]
    maior = max(pesos, default=0.0)
    return maior if maior > 0 else 1.0


# Ligações da rede com os rótulos dos nós, para exportação: as que estão
# no desenho e as que a árvore máxima cortou. Só é montada quando o
# chamador passa um ``coletor`` — a resposta de desenho não carrega as
# cortadas, que em rede densa são a maioria esmagadora.
#
# ``na_arvore`` distingue a árvore das ligações complementares
# reintroduzidas pelo percentil, e ``acima_do_percentil`` diz se a ligação
# está no grafo de base (passou do percentil mínimo; a ponte pode não ter
# passado). Os dois ficam ``None`` nas ligações tópico↔termo e
# tópico↔variável da rede de tópicos: elas entram depois da árvore e do
# percentil, que só cortam tópico↔tópico.
def _coletar_arestas(
    rede, grafo_desenhado, coletor: dict | None, tipo_padrao: str = "", tipo_de=None
) -> None:
    if coletor is None:
        return
    completo = getattr(rede, "grafo_completo", None)

    def registro(grafo, no_a, no_b, dados, desenhada):
        tipo = tipo_de(grafo, no_a, no_b) if tipo_de else tipo_padrao
        ponte = bool(dados.get("ponte"))
        elegivel = (tipo_de is None or tipo == "topic-topic") and not ponte
        na_arvore = _veio_da_arvore(rede, no_a, no_b) if elegivel else None
        no_base = (completo is not None and completo.has_edge(no_a, no_b)) or (
            completo is None and desenhada and not ponte
        )
        return {
            "origem": str(grafo.nodes[no_a].get("label", no_a)),
            "destino": str(grafo.nodes[no_b].get("label", no_b)),
            "tipo": tipo,
            "peso": float(dados.get("weight", 0.0)),
            "peso_bruto": _float_ou_none(dados.get("peso_bruto")),
            "peso_escalado": _float_ou_none(dados.get("peso_escalado")),
            "na_arvore": na_arvore,
            "acima_do_percentil": no_base if (tipo_de is None or tipo == "topic-topic") else None,
            "ponte": ponte,
            "no_desenho": desenhada,
        }

    arestas = [
        registro(grafo_desenhado, u, v, dados, True)
        for u, v, dados in grafo_desenhado.edges(data=True)
    ]
    if completo is not None:
        arestas.extend(
            registro(completo, u, v, dados, False)
            for u, v, dados in completo.edges(data=True)
            if not grafo_desenhado.has_edge(u, v)
        )
    coletor["arestas"] = arestas


# O "completo" de uma rede de palavras para exportação, só quando o
# ``coletor`` o pede: todos os nós do
# escopo (depois da contagem mín./máx.), com as medidas já calculadas, e
# todos os pares de peso > 0 entre eles, marcados pelo desenho e pelo
# percentil (o grafo de base). As medidas vêm do grafo de todas as positivas,
# salvo com "centralidade pós-árvore", em que são as do desenho e os nós
# fora dele ficam sem centralidade. ``topicos_de`` dá os tópicos de
# pertença de cada termo (só na rede do corpus).
def _coletar_completo_de_palavras(
    rede, grafo_desenhado, coletor, kind, comunidade_do_no, topicos_de=None
) -> None:
    if coletor is None or not coletor.get("completo"):
        return
    from iatexto.steps.model.utils.topic_model.networks.pontes import grafo_das_positivas

    nos = rede.get_nodes()
    ids = [no["id"] for no in nos]
    rotulo = {no["id"]: str(no["label"]) for no in nos}
    centralidades = rede.centralidades or {}
    positivas = grafo_das_positivas(ids, *rede._pares_e_pesos(ids))
    base = getattr(rede, "grafo_completo", None)
    coletor["completo"] = {
        "nos": [
            GlobalWordNode(
                word=rotulo[no["id"]],
                x=0.0,
                y=0.0,
                count=int(no.get("value", 0)),
                community=comunidade_do_no.get(int(no["id"])),
                topic_connections=(sorted(topicos_de.get(rotulo[no["id"]]) or []) or None)
                if topicos_de
                else None,
                **_centralidades_do_no(centralidades, no["id"]),
            )
            for no in nos
        ],
        "arestas": [
            {
                "origem": rotulo[u],
                "destino": rotulo[v],
                "tipo": kind,
                "peso": float(dados.get("weight", 0.0)),
                "peso_bruto": None,
                "peso_escalado": None,
                "na_arvore": None,
                "acima_do_percentil": base.has_edge(u, v) if base is not None else None,
                "ponte": False,
                "no_desenho": grafo_desenhado.has_edge(u, v),
            }
            for u, v, dados in positivas.edges(data=True)
        ],
    }


# O "completo" da rede de tópicos para exportação, só quando o ``coletor``
# o pede. O escopo são os nós (tópicos, termos e categorias selecionados),
# que o desenho já leva inteiros; o que ele corta são ligações tópico↔
# tópico (percentil e árvore). Sai cada nó do desenho, as ligações
# consideradas e, a mais, os pares tópico↔tópico de similaridade positiva
# abaixo do percentil, fora do desenho.
def _coletar_completo_de_topicos(rede, grafo_desenhado, coletor, nos) -> None:
    if coletor is None or not coletor.get("completo"):
        return
    consideradas = list(coletor.get("arestas", []))
    vistas = {frozenset((a["origem"], a["destino"])) for a in consideradas}
    topicos = [no["id"] for no in rede.get_nodes()]
    rotulo = {
        no: str(grafo_desenhado.nodes[no].get("label", no)) if no in grafo_desenhado else str(no)
        for no in topicos
    }
    maior = getattr(rede, "_maior_peso", 0) or 1.0
    pares_i, pares_j, pesos = rede._pares_e_pesos(topicos)
    for i, j, similaridade in zip(pares_i.tolist(), pares_j.tolist(), pesos.tolist(), strict=True):
        par = frozenset((rotulo[i], rotulo[j]))
        if similaridade <= 0 or par in vistas:
            continue
        consideradas.append(
            {
                "origem": rotulo[i],
                "destino": rotulo[j],
                "tipo": "topic-topic",
                "peso": similaridade / maior,
                "peso_bruto": float(similaridade),
                "peso_escalado": similaridade / maior,
                "na_arvore": None,
                "acima_do_percentil": False,
                "ponte": False,
                "no_desenho": False,
            }
        )
    coletor["completo"] = {"nos": list(nos), "arestas": consideradas}


# De onde veio a ligação desenhada: ``True`` na árvore máxima, ``False``
# nas complementares reintroduzidas pelo percentil, ``None`` quando a
# árvore não se aplica. É o que o filtro de visualização usa para separar
# os dois recortes sem refazer a consulta.
def _veio_da_arvore(rede, no_a, no_b) -> bool | None:
    arvore = getattr(rede, "arestas_arvore", None)
    if arvore is None:
        return None
    return frozenset((no_a, no_b)) in arvore


# Natureza de uma ligação da rede de tópicos. Tópico↔tópico vem de
# similaridade e é a única que passa pelo percentil e pela árvore máxima.
# Tópico↔termo vem do ranking combinado de N-TF-IDF, N-Simi e χ² (o peso
# soma a contribuição de cada um, dividida por 3); tópico↔variável, só do
# χ².
def _tipo_de_aresta_enriquecida(grafo, no_a, no_b) -> str:
    tipos = (grafo.nodes[no_a].get("tipo"), grafo.nodes[no_b].get("tipo"))
    if tipos == ("topico", "topico"):
        return "topic-topic"
    if "metadado" in tipos:
        return "topic-metadata"
    return "topic-word"


# Nº de documentos do tópico com o termo (ou a categoria) e a
# significância do χ², por ligação tópico↔termo e tópico↔metadado. Os dois
# saem dos pivots do χ², cuja célula de contingência é exatamente esse n; a
# significância vem como "*", "**" ou "***", e ``None`` quando o par não
# é significativo. Ligação sem linha na tabela fica de fora.
def _contagens_das_arestas_enriquecidas(rede, grafo) -> dict[tuple, tuple[int, str | None]]:
    from iatexto.steps.model.utils.chi2 import marca_de_significancia

    chi2 = rede.iatexto.modelo.chi2
    chi2.ensure_tabelas()
    contagens: dict[tuple, tuple[int, str | None]] = {}
    for u, v in grafo.edges():
        if _tipo_de_aresta_enriquecida(grafo, u, v) == "topic-topic":
            continue
        topico, outro = (u, v) if grafo.nodes[u].get("tipo") == "topico" else (v, u)
        no = grafo.nodes[outro]
        prefixo = "*" if no.get("tipo") == "metadado" else ""
        rotulo, coluna = f"{prefixo}{no.get('label', outro)}", f"Tópico {int(topico)}"
        try:
            escore = float(chi2._df_chi2.at[rotulo, coluna])
            observado = int(chi2._df_contingencia.at[rotulo, coluna])
        except KeyError:
            continue
        contagens[(u, v)] = (observado, marca_de_significancia(escore) or None)
    return contagens


# As quatro medidas de um par de termos, lidas das matrizes que montam as
# redes de palavras (``MatrizesRede``). Par fora de uma delas fica
# ``None`` naquela medida.
def _medidas_do_par(matrizes, termo_a: str, termo_b: str) -> dict[str, float | None]:
    def ler(matriz):
        if matriz is None:
            return None
        try:
            return float(matriz.loc[termo_a, termo_b])
        except (KeyError, TypeError, ValueError):
            return None

    cooco = ler(matrizes.cooc)
    return {
        "n_docs": int(cooco) if cooco is not None else None,
        "npmi": ler(matrizes.npmi),
        "simi": ler(matrizes.simi),
        "jaccard": ler(matrizes.jaccard),
    }


# Sigla de cada medida no ``title`` da ligação.
_SIGLA_DA_MEDIDA = {"npmi": "NPMI", "semantica": "Sim", "jaccard": "Jacc"}


# Rótulo, título e campos do par numa ligação das redes de palavras: as
# quatro medidas do par vão em toda ligação, qualquer que seja a medida da
# rede. Na coocorrência o N é o próprio peso. O ``title`` segue montado
# para o viewer de pacotes antigos.
def _campos_da_aresta_de_palavras(kind: str, weight: float, medidas: dict) -> dict:
    n_docs, npmi = medidas.get("n_docs"), medidas.get("npmi")
    campos = {
        "n_docs": n_docs,
        "npmi": npmi,
        "simi": medidas.get("simi"),
        "jaccard": medidas.get("jaccard"),
    }
    if kind == "coocorrencia":
        title = f"N = {int(weight)}" + (f" (NPMI = {npmi:.2f})" if npmi is not None else "")
        return {"label": f"{int(weight)}", "title": title, **campos, "n_docs": int(weight)}
    medida = _SIGLA_DA_MEDIDA[kind]
    title = f"{medida} = {weight:.2f}" + (f" (N = {n_docs})" if n_docs is not None else "")
    return {"label": f"{weight:.2f}", "title": title, **campos}


# Caminho do artefato de escores para a sessão dada.
def _scores_path(session) -> Path | None:
    folder = session.output_folder
    return Path(folder) / _SCORES_PARQUET if folder else None


# --------------------------------------------------------------------- #
# Cache em disco para projeções 2D/3D de doc + word vectors             #
# --------------------------------------------------------------------- #
#
# doc_vectors_reduzido_2d/3d e word_vectors_reduzido_2d/3d são gerados
# sob demanda (UMAP com n_components=2 ou 3) e ficam apenas em memória
# no objeto Embeddings. Este par de helpers persiste/restaura esses
# arrays em .npy para que a segunda chamada (seja pelo UMAP plot ou pelo
# word map) não precise refitar o UMAP de novo.
#
# Nomenclatura: ``umap2d_doc.npy``, ``umap2d_word.npy``,
#               ``umap3d_doc.npy``, ``umap3d_word.npy``


def _umap_nd_paths(session, dims: int) -> tuple[Path | None, Path | None]:
    folder = session.output_folder
    if not folder:
        return None, None
    p = Path(folder)
    return p / f"umap{dims}d_doc.npy", p / f"umap{dims}d_word.npy"


# Grava doc_2d/word_2d em disco e registra a projeção nova no projeto
# (só é chamada depois de um cálculo, nunca numa restauração). No-op
# silencioso em caso de erro.
#
# Sai fora se qualquer um dos dois for ``None``: o par é lido junto, e um
# ``.npy`` com None dentro só volta via pickle — que ``_try_restore_umap_nd``
# recusa por segurança, deixando um cache que nunca acerta.
def _persist_umap_nd(session, dims: int, doc_arr, word_arr) -> None:
    doc_path, word_path = _umap_nd_paths(session, dims)
    if doc_path is None or doc_arr is None or word_arr is None:
        return
    try:
        np.save(doc_path, np.asarray(doc_arr))
        np.save(word_path, np.asarray(word_arr))
    except Exception:
        return
    project_log.registrar_no_projeto(
        session, "results.umap_projection", "ok", etapa="model", dims=dims
    )


# Tenta carregar doc/word do disco e injetar no objeto emb.
# Retorna True se carregou com sucesso.
# Invalida o cache se _embeddings_instance.joblib for mais recente que o .npy
# (indica que os embeddings foram regravados após a projeção ser calculada —
# seja por reexecução da Etapa 05 com as mesmas configs, seja por mudança de
# kwargs_umap/backend). O joblib mora em <root>/artifacts/embed/, não em
# session.output_folder (que é a pasta ``cache/`` do projeto) — usar o path
# errado faz ``exists()`` retornar False sempre e a invalidação nunca
# disparar.
def _try_restore_umap_nd(session, emb, dims: int) -> bool:
    doc_path, word_path = _umap_nd_paths(session, dims)
    if doc_path is None or not doc_path.exists() or not word_path.exists():
        return False
    project_root = getattr(getattr(session, "folder", None), "root", None)
    if project_root:
        emb_joblib = Path(project_root) / ARTIFACTS_DIRNAME / "embed" / "_embeddings_instance.joblib"
        if emb_joblib.exists() and emb_joblib.stat().st_mtime > doc_path.stat().st_mtime:
            return False
    try:
        doc_arr = np.load(doc_path)
        word_arr = np.load(word_path)
        setattr(emb, f"doc_vectors_reduzido_{dims}d", doc_arr)
        setattr(emb, f"word_vectors_reduzido_{dims}d", word_arr)
        return True
    except Exception:
        return False


# --------------------------------------------------------------------- #
# Caches derivados do modelo, persistidos em disco                      #
# --------------------------------------------------------------------- #
#
# Dois insumos da Etapa 08 (Resultados) custam caro e eram recalculados a cada
# requisição: o fit da AFC (um ``ohe_vectors.toarray()`` seguido de
# ``prince.CA`` com 20 iterações) e o payload de hover do UMAP (HTML com
# marcação palavra a palavra para TODO o corpus). Nenhum dos dois depende
# dos controles do painel — os controles filtram e estilizam o que já foi
# computado —, então valem um cache por modelo.
#
# Duas camadas, como o cache de escores: memo pendurado no próprio
# ``modelo`` (descartado por ``_invalidar_caches_do_modelo`` a cada
# refino) e um joblib em ``output_folder``, que sobrevive à eviction por
# TTL do InMemoryJobStore e ao restart do backend.
#
# A validação é por FINGERPRINT do modelo, não por mtime como no cache de
# projeções UMAP: refinar (fundir, excluir, reduzir outliers) muta a
# instância no lugar sem reescrever artifact nenhum, então mtime não
# enxergaria a mudança. O fingerprint enxerga — e dispensa lembrar destes
# dois caches em cada ponto de invalidação.

# O sufixo muda quando o conteúdo do fit muda sem mudar o formato, porque um
# cache antigo passaria pelo fingerprint e serviria o fit velho em silêncio.
# Os nomes obsoletos ficam só para serem apagados.
_AFC_FIT_CACHE = "afc_fit_v3.joblib"
_AFC_FIT_OBSOLETOS = ("afc_fit_v2.joblib", "afc_fit.joblib")


# Arquivo do fit de uma presença mínima: cada AC em card pode ter a sua
# (``afc_fit_v3_5.joblib``). Sem valor, vale o nome sem sufixo, que também é
# lido como reserva dos demais.
def _arquivo_do_fit_da_afc(min_presenca_palavra: int | None) -> str:
    if min_presenca_palavra is None:
        return _AFC_FIT_CACHE
    return _AFC_FIT_CACHE.replace(".joblib", f"_{int(min_presenca_palavra)}.joblib")


# O hover do UMAP teve cache em disco enquanto levava o documento inteiro
# marcado; agora monta um preview curto sob demanda e não tem mais o que
# guardar. Os nomes ficam para APAGAR o que as versões anteriores
# gravaram — 5 MB por projeto de 78 mil documentos, sem leitor nenhum.
_UMAP_HOVER_OBSOLETOS = ("umap_hover_v2.joblib", "umap_hover.joblib")


# Assinatura do estado do modelo que os caches consomem: a atribuição de
# tópicos por documento (muda a cada refino e a cada refit), a estrutura da
# BOW, o vocabulário e o conteúdo dos metadados (``impressao_do_modelo``).
# Rótulos ficam de fora de propósito — renomear um tópico não altera nem o
# fit da AFC nem as redes, e invalidar aí custaria um recálculo à toa.
def _model_fingerprint(modelo) -> str:
    return impressao_do_modelo(modelo)


# Caminho de um cache derivado do modelo, na pasta de saída do projeto —
# a mesma que hospeda ``umap2d_doc.npy`` e ``df_scores_v2.parquet``.
def _model_cache_path(session, nome: str) -> Path | None:
    folder = session.output_folder
    return Path(folder) / nome if folder else None


# Devolve o valor cacheado em disco quando o fingerprint bate. Qualquer
# falha (arquivo ausente, joblib de uma versão incompatível, disco ruim)
# vira ``None`` e o chamador recalcula — cache nunca derruba requisição.
def _read_model_cache(session, nome: str, fingerprint: str):
    path = _model_cache_path(session, nome)
    if path is None or not path.exists():
        return None
    import joblib

    try:
        payload = joblib.load(path)
    except Exception as exc:
        log.warning("Cache %s ilegível em %s (%s); recalculando.", nome, session.job_id, exc)
        return None
    if not isinstance(payload, dict) or payload.get("fingerprint") != fingerprint:
        return None
    return payload.get("value")


# Grava o valor com o fingerprint que o valida. No-op silencioso em erro —
# perder o cache só custa tempo na próxima abertura.
def _write_model_cache(session, nome: str, fingerprint: str, value) -> None:
    path = _model_cache_path(session, nome)
    if path is None:
        return
    import joblib

    try:
        joblib.dump(
            {"fingerprint": fingerprint, "value": value},
            path,
            compress=JOBLIB_COMPRESS_LEVEL,
        )
    except Exception as exc:
        log.warning("Falha ao gravar cache %s em %s: %s", nome, session.job_id, exc)


# Apaga os caches derivados do modelo em disco. Chamado pela invalidação
# de stage, que já limpa os vizinhos (``umap{2,3}d_*.npy``, escores,
# figura pré-fusão) na mesma pasta.
def _apagar_caches_do_modelo_em_disco(output_folder: Path) -> None:
    for nome in (
        _AFC_FIT_CACHE,
        _SERIE_TEMPORAL_CACHE,
        *_AFC_FIT_OBSOLETOS,
        *_UMAP_HOVER_OBSOLETOS,
    ):
        stale = output_folder / nome
        if stale.exists():
            stale.unlink()
    for fit in output_folder.glob(_AFC_FIT_CACHE.replace(".joblib", "_*.joblib")):
        fit.unlink(missing_ok=True)
    for gravada in (output_folder / REDES_DE_PALAVRAS_DIRNAME).glob("*.joblib"):
        gravada.unlink(missing_ok=True)


# AFC fitada para a sessão, na ordem memo em RAM → cache em disco → fit
# novo. O que vai ao disco é só o quarteto de ``AFC_IATexto.fit`` (CA
# fitado, matriz de contingência e os dois índices de coluna); a instância
# inteira arrastaria o ``modelo`` — e o BERTopic junto — para o pickle.
#
# ``min_presenca_palavra`` entra na chave porque é o único controle do
# painel que refaz o cálculo: muda quais palavras são colunas ativas e,
# com isso, os eixos. Todos os outros filtram coordenadas já calculadas e
# reusam o mesmo fit. Cada valor tem a sua entrada, na memória e no disco:
# duas AC em cards com presenças diferentes não se apagam, e o pacote leva
# as duas sem recalcular.
def _get_afc(session, modelo, min_presenca_palavra: int | None = None, *, only_if_cached: bool = False):
    from iatexto.steps.model.utils.afc import AFC_IATexto

    fingerprint = f"{_model_fingerprint(modelo)}|mpp={min_presenca_palavra}"
    fit = _fit_da_afc_em_cache(session, modelo, fingerprint, min_presenca_palavra)
    if fit is not None:
        return AFC_IATexto(modelo, fit=fit, min_presenca_palavra=min_presenca_palavra)

    # ``only_if_cached``: usado pelo export de pacote, que não deve pagar
    # o custo de um fit de AFC novo só por estar montando o pacote — só
    # inclui a aba se o usuário já a abriu nesta sessão (memo) ou numa
    # anterior (cache em disco), verificados acima.
    if only_if_cached:
        raise RuntimeError("AFC não computada nesta sessão — pulada no export.")

    with project_log.no_projeto(session):
        inicio = time.perf_counter()
        afc = AFC_IATexto(modelo, min_presenca_palavra=min_presenca_palavra)
        project_log.registrar_evento(
            "results.afc", "ok", etapa="model", seconds=round(time.perf_counter() - inicio, 1)
        )
    _guardar_fit_da_afc(modelo, fingerprint, afc.fit)
    _write_model_cache(
        session, _arquivo_do_fit_da_afc(min_presenca_palavra), fingerprint, afc.fit
    )
    return afc


# Guarda o fit na memória do modelo, por último: ``extract_afc_summary`` lê
# o mais recente. Os de um estado anterior do modelo saem.
def _guardar_fit_da_afc(modelo, fingerprint: str, fit) -> None:
    memo = getattr(modelo, "_afc_cache", None) or {}
    prefixo = fingerprint.rpartition("|mpp=")[0] + "|mpp="
    modelo._afc_cache = {
        **{k: v for k, v in memo.items() if k != fingerprint and k.startswith(prefixo)},
        fingerprint: fit,
    }


# O fit já calculado com este fingerprint, da memória ou do disco, ou
# ``None``. O lido do disco fica na memória.
def _fit_da_afc_em_cache(session, modelo, fingerprint: str, min_presenca_palavra: int | None):
    fit = (getattr(modelo, "_afc_cache", None) or {}).get(fingerprint)
    nomes = dict.fromkeys([_arquivo_do_fit_da_afc(min_presenca_palavra), _AFC_FIT_CACHE])
    for nome in nomes if fit is None else ():
        fit = _read_model_cache(session, nome, fingerprint)
        if fit is not None:
            break
    if fit is not None:
        _guardar_fit_da_afc(modelo, fingerprint, fit)
    return fit


# O modelo da sessão, reidratado do disco se preciso, ou ``None`` sem ele.
def _modelo_ou_nada(session):
    try:
        return _require_iatexto(session).modelo
    except RuntimeError:
        return None


# O fit da AFC com ``min_presenca_palavra`` já existe (memo ou disco), sem
# calcular: é o que ``_get_afc(only_if_cached=True)`` aceita. O fit lido do
# disco fica no memo, e o export que vem depois não o relê.
def afc_em_cache(session, min_presenca_palavra: int | None = None) -> bool:
    modelo = _modelo_ou_nada(session)
    if modelo is None:
        return False
    fingerprint = f"{_model_fingerprint(modelo)}|mpp={min_presenca_palavra}"
    return _fit_da_afc_em_cache(session, modelo, fingerprint, min_presenca_palavra) is not None


# A projeção UMAP em ``n_dim`` já existe (na memória ou gravada), sem
# calcular: é o que ``extract_umap_figure_data(only_if_cached=True)`` aceita.
def umap_em_cache(session, n_dim: int = 2) -> bool:
    emb = _require_iatexto(session).embeddings if _modelo_ou_nada(session) is not None else None
    if emb is None:
        return False
    n_dim = 3 if int(n_dim) == 3 else 2
    if getattr(emb, f"doc_vectors_reduzido_{n_dim}d", None) is not None:
        return True
    return _try_restore_umap_nd(session, emb, n_dim)


# Teto de caracteres do texto do documento no balão do UMAP.
#
# O balão já levou o documento inteiro marcado palavra a palavra, cortado
# em 600 caracteres. Medido no corpus de 78 mil documentos, isso eram 43
# dos 49 MB que o navegador baixava e o Plotly mantinha em memória a cada
# abertura da aba — para o usuário ler três balões. O que o balão precisa
# fazer é IDENTIFICAR o ponto, e para isso bastam um preview e a linha de
# metadados; ler o documento marcado é um clique, servido por
# ``extract_document_text``. O corte caiu junto com a marcação: sem os
# ``<span>`` por palavra, 150 caracteres mostram mais texto do que 600
# mostravam (a marcação era 64% do payload).
_UMAP_PREVIEW_MAX_CHARS = 150


# Dados do balão de cada índice pedido, na ordem em que vieram: o preview
# do texto cru e os itens da linha de metadados (com quantos ficaram de
# fora do teto). Dados, não HTML: o balão é desenhado no front, que
# escapa, mascara e marca as variáveis associadas ao tópico do ponto.
#
# Só os índices PLOTADOS entram: marcar o corpus inteiro antes de a
# amostragem recortar faria ``sample=0.3`` pagar 100% do custo, com a
# marcação por regex, para usar 30%. O texto vem do leitor por índice (fatia de mmap) e a linha de
# metadados reusa a lista já memoizada no modelo.
def _dados_do_hover_umap(session, modelo, indices) -> dict[int, tuple[str, list[str], int]]:
    reader = _get_corpus_reader(session, modelo)
    lista = _metadados_docs(modelo, len(reader))
    chi2_obj = getattr(modelo, "chi2", None)
    associadas = {
        topico: [var for var, chi2 in itens if chi2 > 0]
        for topico, itens in ((getattr(chi2_obj, "variaveis_associadas", None) or {}).items())
    }
    topicos = getattr(modelo, "topicos_lista", None)
    dados = {}
    for i in indices:
        i = int(i)
        itens = lista[i] if i < len(lista) else []
        topico = topicos[i] if topicos is not None and i < len(topicos) else None
        visiveis, ocultos = modelo._metadados_do_balao(itens, associadas.get(topico, []))
        dados[i] = (_preview_do_texto(reader[i]), [str(v) for v in visiveis], int(ocultos))
    return dados


# Texto cru cortado no último espaço antes do teto. Sem escapar: quem
# escapa é o front, ao desenhar o balão.
def _preview_do_texto(texto: str) -> str:
    bruto = str(texto or "")
    if len(bruto) > _UMAP_PREVIEW_MAX_CHARS:
        bruto = _recuar_ate_espaco(bruto[:_UMAP_PREVIEW_MAX_CHARS]) + "…"
    return bruto


# Recua o corte até o último espaço, para não terminar no meio da palavra.
# Fatia sem espaço nenhum (palavra gigante) volta inteira.
def _recuar_ate_espaco(fatia: str) -> str:
    corte = fatia.rstrip()
    espaco = corte.rfind(" ")
    return corte[:espaco].rstrip() if espaco > 0 else corte


# Chave da impressão digital nos metadados do parquet (``DataFrame.attrs``,
# que o pandas grava no esquema do arquivo).
_CHAVE_IMPRESSAO = "iatexto_impressao"


# Tenta carregar os escores do parquet para df_seg em-lugar.
# Retorna True se carregou com sucesso, False caso contrário.
#
# O tamanho igual não prova que o parquet é deste modelo: um modelo refeito
# sobre os mesmos documentos tem o mesmo número de linhas, e servi-lo
# mandava NaN ao JSON da resposta. Vale só o arquivo gravado com a mesma
# ``impressao_dos_escores``; o sem impressão (gravado antes dela) é
# recusado e recalculado uma vez.
def _try_restore_scores(session, df_seg: pd.DataFrame, impressao: str) -> bool:
    path = _scores_path(session)
    if path is None or not path.exists():
        return False
    try:
        saved = pd.read_parquet(path)
        cols = [c for c in _SCORE_COLS if c in saved.columns]
        if len(cols) < len(_SCORE_COLS) or len(saved) != len(df_seg):
            return False
        if saved.attrs.get(_CHAVE_IMPRESSAO) != impressao:
            return False
        for col in cols:
            df_seg[col] = saved[col].values
        return True
    except Exception:
        return False


# Apaga os parquets de escore da pasta, opcionalmente poupando um. Sem
# ``manter`` limpa tudo; com ele, só as versões anteriores da fórmula.
def _apagar_escores_em_disco(pasta: Path, manter: Path | None = None) -> None:
    for antigo in pasta.glob(_SCORES_GLOB):
        if antigo != manter:
            with contextlib.suppress(OSError):
                antigo.unlink()


# Persiste as colunas de escore do df_seg para o parquet da sessão, com a
# impressão do modelo que as produziu.
def _persist_scores(session, df_seg: pd.DataFrame, impressao: str) -> None:
    path = _scores_path(session)
    if path is None:
        return
    _apagar_escores_em_disco(path.parent, manter=path)
    cols = [c for c in _SCORE_COLS if c in df_seg.columns]
    if len(cols) < len(_SCORE_COLS):
        return
    bloco = df_seg[list(cols)].copy()
    bloco.attrs = {_CHAVE_IMPRESSAO: impressao}
    with contextlib.suppress(Exception):
        bloco.to_parquet(path, index=True, compression=PARQUET_COMPRESSION)


# Remove as colunas de escore do df_seg e apaga o parquet.
# Chamado quando operações de refinamento invalidam as atribuições de tópicos.
def _invalidate_scores(session, df_seg: pd.DataFrame) -> None:
    cols = [c for c in _SCORE_COLS if c in df_seg.columns]
    if cols:
        df_seg.drop(columns=cols, inplace=True)
    path = _scores_path(session)
    if path:
        _apagar_escores_em_disco(path.parent)


# Caches pendurados no modelo que dependem de quais documentos estão em
# qual tópico, do vocabulário característico de cada tópico ou do rótulo.
#
# Refinar não troca o objeto ``modelo`` — ``fundir_topicos``,
# ``excluir_topicos``, ``reduzir_outliers_similaridade``,
# ``restaurar_topicos_excluidos`` e ``set_novos_rotulos`` mutam a instância
# existente. Sem limpeza explícita os caches sobreviveriam à mudança e
# serviriam a composição de tópicos ou o rótulo anterior: renomear um
# tópico atualizaria a lista de tópicos, e o modal de textos ficaria com o
# nome velho.
#
# As quatro primeiras operações refitam o BERTopic
# (``_refit_com_topicos_manuais``, ou o caminho equivalente da fusão) e
# reconstroem o vocabulário característico de todo tópico — não só o dos
# tópicos mexidos. Medido no corpus de fixture: excluir um tópico mudou o
# vocabulário de 46 dos 49 restantes; fundir para 25 mudou os 25. A razão é
# que o BERTopic renumera os tópicos por frequência a cada fit, então
# **número de tópico não é identidade estável entre refinos** — o "tópico
# 1" depois da exclusão costuma ser outro cluster.
_CACHES_DEPENDENTES_DO_MODELO = (
    "_topic_text_context_cache",
    "_network_cache",
    # As matrizes da rede por tópico saem dos documentos do tópico, e a
    # impressão das redes, do vocabulário de cada tópico.
    "_matrizes_rede_cache",
    "_impressao_das_redes_cache",
    "_text_query_cache",
    "_lista_metadados_docs_cache",
    "_docs_por_categoria_cache",
    # Guarda o tópico de cada bloco da aba de corpus, e número de tópico
    # não é identidade estável entre refinos. O mapa de segmentos
    # descartados fica fora: ele depende da retenção da Etapa 03, que o
    # refino não reexecuta.
    "_mapa_corpus_textos",
    "_N_F_retidos_cache",
    "_N_F_counts_retidos_cache",
    "_formas_retidas_cache",
    # O núcleo do vocabulário é a união dos termos característicos, e é
    # exatamente isso que o refit reconstrói para todo tópico. O IDF entre
    # tópicos sai dos mesmos vocabulários.
    "_nucleo_vocabulario",
    "_idf_entre_topicos_cache",
    # Os dois últimos se validam sozinhos pelo fingerprint do modelo e
    # sobreviveriam ao refino sem servir dado errado; entram aqui só para
    # liberar a RAM na hora — o fit da AFC arrasta a matriz de
    # contingência inteira.
    "_afc_cache",
    "_dendrograma_cache",
    # Guarda o tópico de cada documento em cada ponto da série temporal.
    "_serie_temporal_cache",
)


# Descarta esses caches.
#
# Os demais ficam de pé porque não derivam do modelo, e sim de etapas que o
# refino nunca reexecuta: ``_corpus_reader`` vem de ``corpus.bruto``
# (Etapa 02), ``_matriz_formas_cache`` de ``corpus.bruto`` + ``tokens_
# mapper`` (Etapa 02), ``_bow_column_index`` e ``_indice_por_palavra_cache``
# do ``count_vectors``/``vocabulary`` (Etapa 03). São também os mais caros
# de refazer — o primeiro relê o corpus do disco, o segundo revetoriza o
# corpus inteiro.
#
# A distinção que sustenta isso é entre dois vocabulários diferentes: o de
# FILTRO (Etapa 03, "quais documentos contêm esta palavra"), que o refino
# não altera, e o de MARCAÇÃO (χ²/N-Simi/N-TF-IDF por tópico), que muda a
# cada refit e vive no ``_topic_text_context_cache``, descartado acima.
#
# Se algum dia uma operação de refino passar a mexer no corpus, na
# tokenização ou na vetorização, esses quatro precisam entrar na tupla.
def _invalidar_caches_do_modelo(modelo) -> None:
    for nome in _CACHES_DEPENDENTES_DO_MODELO:
        if hasattr(modelo, nome):
            delattr(modelo, nome)


# --------------------------------------------------------------------- #
# Cache de corpus bruto em disco (corpus_bruto.jsonl + .offsets)        #
# --------------------------------------------------------------------- #
#
# ``corpus.bruto`` pode ter milhares de textos longos. Em vez de
# materializar a lista inteira em RAM a cada chamada de
# ``extract_highlighted_texts``, persiste o corpus em JSONL com um
# índice de offsets binário — 8 bytes por documento. O leitor de disco
# recupera qualquer texto em O(1): um seek no .offsets, um seek no .jsonl.
#
# Formato:
#   corpus_bruto.jsonl   — um json.dumps(text, ensure_ascii=False) por
#                          linha, UTF-8.
#   corpus_bruto.offsets — int64 little-endian, N+1 entradas (offsets de
#                          byte; última entrada = tamanho do arquivo).
#
# Ciclo de vida: write-through na primeira chamada quando o corpus ainda
# está em memória; as chamadas subsequentes lêem apenas os índices
# solicitados do disco.

_CORPUS_JSONL = "corpus_bruto.jsonl"
_CORPUS_OFFSETS = "corpus_bruto.offsets"


# Retorna (jsonl_path, offsets_path) para a sessão, ou (None, None).
def _corpus_paths(session) -> tuple[Path | None, Path | None]:
    folder = session.output_folder
    if not folder:
        return None, None
    p = Path(folder)
    return p / _CORPUS_JSONL, p / _CORPUS_OFFSETS


# Lê documentos individuais do JSONL por índice sem carregar o arquivo
# inteiro. A tabela de offsets vem toda para a memória (8 bytes por
# documento) e o JSONL é mapeado uma vez; assim cada leitura é uma fatia de
# memória, não um par de ``open``: abrir os dois arquivos a
# cada documento custaria, numa varredura de 10 mil documentos, 20 mil
# syscalls (0,65 s contra 0,03 s).
#
# O mmap também é o que torna o leitor seguro no threadpool do FastAPI:
# fatiar não move cursor, então duas requisições simultâneas não embaralham
# um ``seek`` com o ``read`` da outra.
class _CorpusDiskReader:
    def __init__(self, path_jsonl: Path, path_offsets: Path, n: int) -> None:
        with open(path_offsets, "rb") as f:
            self._offsets = np.frombuffer(f.read(), dtype="<i8")
        # Sem context manager de propósito: o descritor precisa sobreviver ao
        # construtor para sustentar o mmap. ``close`` desfaz os dois.
        self._fh = open(path_jsonl, "rb")  # noqa: SIM115
        self._mm = mmap.mmap(self._fh.fileno(), 0, access=mmap.ACCESS_READ)
        self._n = n

    def __len__(self) -> int:
        return self._n

    def __getitem__(self, i: int) -> str:
        start = int(self._offsets[i])
        end = int(self._offsets[i + 1])
        return json.loads(self._mm[start:end].decode("utf-8"))

    # Bytes do corpus no JSONL (com os escapes, que bastam para estimar).
    def bytes_totais(self) -> int:
        return int(self._offsets[-1] - self._offsets[0]) if len(self._offsets) else 0

    def close(self) -> None:
        self._mm.close()
        self._fh.close()


# Retorna _CorpusDiskReader se o artefato existe e ainda descreve o corpus
# atual; caso contrário materializa list(corpus.bruto), reescreve o artefato
# e retorna a lista. O leitor fica memoizado no modelo porque carrega mmap e
# descritor abertos — reabrir por requisição vazaria um par de handles a
# cada consulta.
def _get_corpus_reader(session, modelo) -> _CorpusDiskReader | list[str]:
    cached = getattr(modelo, "_corpus_reader", None)
    if cached is not None:
        return cached
    bruto = modelo.iatexto.corpus.bruto
    n_atual = len(bruto)
    impressao = _impressao_do_corpus(bruto)
    path_jsonl, path_offsets = _corpus_paths(session)
    if _artefato_de_corpus_confere(path_jsonl, path_offsets, n_atual, impressao):
        reader = _CorpusDiskReader(path_jsonl, path_offsets, n_atual)
        modelo._corpus_reader = reader
        return reader
    texts: list[str] = list(bruto)
    _persist_corpus_bruto(path_jsonl, path_offsets, texts, impressao)
    modelo._corpus_reader = texts
    return texts


# Bytes médios do texto bruto por unidade (``n`` unidades no corpus):
# estimativa do tamanho de um conjunto de documentos exportado. Do leitor
# em disco sai o tamanho do JSONL; da lista em memória, a soma, memoizada.
def bytes_por_unidade(session, modelo, n: int) -> float | None:
    reader = _get_corpus_reader(session, modelo)
    if isinstance(reader, _CorpusDiskReader):
        total = reader.bytes_totais()
    else:
        total = getattr(modelo, "_bytes_do_corpus", None)
        if total is None:
            total = sum(len(s.encode("utf-8")) for s in reader)
            modelo._bytes_do_corpus = total
    return total / n if n else None


# Impressão digital dos textos do corpus, na ordem: o hash de cada texto
# (vetorizado pelo pandas) resumido num SHA-1. Custa uma passada sobre
# strings que já estão na memória.
def _impressao_do_corpus(textos) -> str:
    valores = pd.util.hash_pandas_object(pd.Series(list(textos), dtype=object), index=False)
    return hashlib.sha1(valores.to_numpy().tobytes()).hexdigest()


# Arquivo ao lado do JSONL que guarda a impressão do corpus que ele contém.
def _corpus_hash_path(path_jsonl: Path) -> Path:
    return path_jsonl.with_suffix(".hash")


# O artefato em disco existe e descreve exatamente o corpus atual: um
# offset por documento e a mesma impressão digital.
#
# Só a contagem não basta. A retenção da Etapa 03 muda QUAIS segmentos
# viram documento sem necessariamente mudar quantos — trocar uma stopword
# pode excluir um segmento e readmitir outro —, e o leitor devolveria o
# texto antigo sob o índice novo, sem erro nenhum. Reescrever aqui também
# cobre o caso em que apagar o arquivo falha por ele estar mapeado em
# memória por outro leitor ainda vivo.
def _artefato_de_corpus_confere(path_jsonl, path_offsets, n_atual: int, impressao: str) -> bool:
    if not path_jsonl or not path_offsets:
        return False
    path_hash = _corpus_hash_path(path_jsonl)
    if not (path_jsonl.exists() and path_offsets.exists() and path_hash.exists()):
        return False
    if n_atual <= 0 or path_offsets.stat().st_size // 8 - 1 != n_atual:
        return False
    return path_hash.read_text(encoding="utf-8").strip() == impressao


# Escreve corpus_bruto.jsonl + .offsets + .hash em disco. No-op se paths
# são None. O hash vai por último: um artefato interrompido no meio fica
# sem ele e é reescrito na próxima leitura.
def _persist_corpus_bruto(
    path_jsonl: Path | None,
    path_offsets: Path | None,
    texts: list[str],
    impressao: str,
) -> None:
    if path_jsonl is None or path_offsets is None:
        return
    try:
        _corpus_hash_path(path_jsonl).unlink(missing_ok=True)
        offsets: list[int] = []
        with open(path_jsonl, "wb") as f:
            for text in texts:
                offsets.append(f.tell())
                f.write(json.dumps(text, ensure_ascii=False).encode("utf-8") + b"\n")
            offsets.append(f.tell())
        with open(path_offsets, "wb") as f:
            f.write(struct.pack(f"{len(offsets)}q", *offsets))
        _corpus_hash_path(path_jsonl).write_text(impressao, encoding="utf-8")
    except Exception:
        pass


# --------------------------------------------------------------------- #
# Índice documento↔token a partir do BoW                                #
# --------------------------------------------------------------------- #
#
# "Quais documentos contêm este termo?" já está respondido em
# ``count_vectors``: a matriz documentos × vocabulário que a Etapa 03
# produziu, persistida como .npz e carregada sob demanda pelo
# LazyContext. Basta lê-la por coluna.
#
# Antes essa pergunta era um teste de substring sobre o corpus bruto,
# repetido para cada forma de superfície do termo — ``any(f in texto for f
# in formas)``. Como ``formas_do_termo`` devolve todas as formas que
# reduzem ao mesmo token ("adolescente", "adolescentes", "adolescência"…),
# o custo era O(formas × corpus): 6,7 s para 20 formas em 30 mil
# documentos. A coluna esparsa responde o mesmo em microssegundos.
#
# A semântica muda num ponto, e para melhor: o critério passa a ser "o
# documento tem uma ocorrência da forma reduzida", não "o texto contém a
# substring". O conjunto novo é subconjunto do antigo — o que sai são os
# casamentos acidentais no meio de outra palavra ("arma" dentro de
# "farmacêutica", "boca" dentro de "bocada"), que a marcação inline já
# ignorava por ser sempre de palavra inteira. Filtro e marcação passam a
# concordar.
#
# O eixo de linhas é o mesmo ``idx`` do leitor de corpus: ambos derivam dos
# documentos retidos pela Etapa 03, na ordem de ``corpus.bruto``.


# (matriz CSC, token → índice da coluna), memoizada no modelo. ``None``
# quando o stage de vetorização não deixou artefato — aí o chamador volta
# à varredura por substring.
def _bow_index(session, modelo) -> tuple | None:
    cached = getattr(modelo, "_bow_column_index", None)
    if cached is not None:
        return cached or None
    orch = getattr(session, "orchestrator", None)
    ctx = orch.context if orch is not None else None
    vectors = ctx.get("count_vectors") if ctx is not None else None
    vocabulario = ctx.get("vocabulary") if ctx is not None else None
    if vectors is None or vocabulario is None:
        modelo._bow_column_index = ()
        return None
    index = (vectors.tocsc(), {str(t): i for i, t in enumerate(vocabulario)})
    modelo._bow_column_index = index
    return index


# Ids dos documentos em que o token ocorre. ``None`` (distinto de conjunto
# vazio) sinaliza "token fora do vocabulário do BoW" — stopword, ou corte
# por min_df/max_features —, e o chamador cai na varredura por substring.
def _docs_com_token(session, modelo, token: str) -> set[int] | None:
    index = _bow_index(session, modelo)
    if index is None or not token:
        return None
    csc, posicoes = index
    coluna = posicoes.get(token)
    if coluna is None:
        return None
    return set(csc.indices[csc.indptr[coluna] : csc.indptr[coluna + 1]].tolist())


# Vocabulário do BoW como conjunto, memoizado no modelo. É a lista dos
# tokens que o pipeline produziu — o que as tabelas de vocabulário exibem e
# o que o duplo-clique devolve.
#
# O teste de ausência é contra ``None``, e não por veracidade: o vocabulário
# vem do ``CountVectorizer`` como ``ndarray``, e ``vocabulario or ()`` pede a
# verdade do array inteiro — ``ValueError`` em toda palavra clicada.
def _vocabulario_do_bow(modelo) -> set[str]:
    cached = getattr(modelo, "_vocabulario_tokens", None)
    if cached is None:
        vocabulario = getattr(getattr(modelo, "bow", None), "vocabulario", None)
        cached = {str(token) for token in vocabulario} if vocabulario is not None else set()
        modelo._vocabulario_tokens = cached
    return cached


# Token do vocabulário correspondente ao termo pesquisado. A rede desenha
# nós já com a forma reduzida, mas o duplo-clique pode chegar com uma forma
# de superfície — o mapper resolve as duas.
#
# Termo que JÁ É token não passa pelo mapper. Passar sequestrava as palavras
# que são token e forma de superfície ao mesmo tempo: com ``avancée →
# avancé`` e ``avancé → avancer`` no dicionário, o filtro do token ``avancé``
# (18 documentos) devolvia os 3 documentos de ``avancer``. Pior no token que
# alguma língua esvazia — ``mal``, stopword em português e substantivo em
# francês —, onde o mapper devolvia ``""``, nenhuma coluna do BoW casava e a
# busca caía na varredura por substring com as stopwords todas como alvo.
def _token_do_termo(modelo, termo: str, caixa_preservada: bool = False) -> str:
    alvo = termo if caixa_preservada else termo.lower()
    if alvo in _vocabulario_do_bow(modelo):
        return alvo
    mapper = getattr(modelo.iatexto.corpus, "tokens_mapper", None) or {}
    return mapper.get(alvo, alvo)


# --------------------------------------------------------------------- #
# Etapa 04 — Estatísticas lexicais                                                #
# --------------------------------------------------------------------- #


# Coage um valor de contagem para int total de forma segura. O modelo
# guarda ``count_tokens_*`` como int, np.matrix ou ndarray; um
# ``int(v or 0)`` direto estoura "truth value of an array is ambiguous"
# quando ``v`` é uma matriz. ``np.asarray(v).sum()`` soma escalares,
# matrizes e arrays uniformemente (0-d → o próprio valor).
def _scalar_int(value: object) -> int:
    if value is None:
        return 0
    try:
        return int(np.asarray(value).sum())
    except (TypeError, ValueError):
        try:
            return int(value)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            return 0


# Constrói o ranking da Etapa 04 que o wizard renderiza como barras.
#
# ``metric`` é um entre ``"freq"``, ``"tfidf"``, ``"specificity"``.
# Os dois primeiros vêm diretamente de ``stats_vocabulario_df``; o
# terceiro usa ``topicos_chi2`` se o stage de modelo terminou e
# cai para TF-IDF caso contrário (para que o wizard sempre tenha
# dados a exibir mesmo antes da modelagem).
def extract_lexical(session: JobSession, metric: str = "tfidf", top_n: int = 40) -> LexicalResult:
    ia = _require_iatexto(session)

    stats: pd.DataFrame = ia.stats_vocabulario_df
    if stats is None or stats.empty:
        raise RuntimeError("BoW stats not available — vectorize stage has not run.")

    vocabulary = ia.vocabulary
    vocab_size = len(vocabulary) if vocabulary is not None else 0
    vocab_size_original = int(ia.tamanho_vocabulario_original or 0)
    n_segments = int(getattr(ia, "df_segmentado", pd.DataFrame()).shape[0])
    n_excluidos = int(ia.n_segmentos_excluidos or 0)
    n_documentos = n_segments - n_excluidos
    # ``count_tokens_*`` vêm de VectorizeStage; podem ser ``None``
    # (projetos antigos) ou ``np.matrix``/``ndarray``. ``_scalar_int``
    # coage qualquer um desses para int de forma segura.
    textos = ia.textos_df
    n_textos = len(textos) if textos is not None else 0
    orch = ia.orchestrator
    ctx_get = orch.context.get if orch is not None else (lambda k, default=None: default)
    foi_segmentado = bool(ia.foi_segmentado)
    count_tokens_processado_raw = ctx_get("count_tokens_processado", None)
    count_tokens_textos_df_original_raw = ctx_get("count_tokens_textos_df_original", None)
    if foi_segmentado and count_tokens_textos_df_original_raw is not None:
        ocorrencias_inicial = _scalar_int(count_tokens_textos_df_original_raw)
        ocorrencias_segmentado = _scalar_int(count_tokens_processado_raw)
    else:
        ocorrencias_inicial = _scalar_int(count_tokens_processado_raw)
        ocorrencias_segmentado = 0
    ocorrencias_vocabulario_original = _scalar_int(
        ctx_get("ocorrencias_vocabulario_original", None)
    )
    media_ocorrencias_por_texto = ocorrencias_inicial / n_textos if n_textos > 0 else 0.0
    media_ocorrencias_por_documento = (
        ocorrencias_segmentado / n_documentos if n_documentos > 0 else 0.0
    )

    if metric == "freq":
        sort_col = "Frequência (F)"
        score_col = sort_col
    elif metric == "tfidf":
        sort_col = "TF-IDF médio (0-1)"
        score_col = sort_col
    elif metric == "specificity":
        # Usa chi² agregado entre tópicos se o modelo já rodou.
        chi2_words = _aggregate_chi2_by_word(session)
        if chi2_words is not None:
            top = chi2_words.head(top_n)
            top_words = [
                (
                    str(w),
                    float(score),
                    int(stats.loc[w, "Frequência (F)"]) if w in stats.index else 0,
                )
                for w, score in top.items()
            ]
            return LexicalResult(
                vocab_size=vocab_size,
                vocab_size_original=vocab_size_original,
                n_segments=n_segments,
                metric=metric,
                top_words=top_words,
                n_textos=n_textos,
                ocorrencias_inicial=ocorrencias_inicial,
                ocorrencias_segmentado=ocorrencias_segmentado,
                ocorrencias_vocabulario_original=ocorrencias_vocabulario_original,
                media_ocorrencias_por_texto=media_ocorrencias_por_texto,
                media_ocorrencias_por_documento=media_ocorrencias_por_documento,
                n_documentos=n_documentos,
                n_excluidos=n_excluidos,
            )
        # Modelo não rodou: cai para tfidf.
        sort_col = "TF-IDF médio (0-1)"
        score_col = sort_col
    else:
        raise ValueError(f"Unknown metric {metric!r}; use 'freq', 'tfidf' or 'specificity'.")

    sorted_df = stats.sort_values(by=sort_col, ascending=False).head(top_n)
    top_words = [
        (str(palavra), float(row[score_col]), int(row["Frequência (F)"]))
        for palavra, row in sorted_df.iterrows()
    ]

    return LexicalResult(
        vocab_size=vocab_size,
        vocab_size_original=vocab_size_original,
        n_segments=n_segments,
        metric=metric,
        top_words=top_words,
        n_textos=n_textos,
        ocorrencias_inicial=ocorrencias_inicial,
        ocorrencias_segmentado=ocorrencias_segmentado,
        ocorrencias_vocabulario_original=ocorrencias_vocabulario_original,
        media_ocorrencias_por_texto=media_ocorrencias_por_texto,
        media_ocorrencias_por_documento=media_ocorrencias_por_documento,
        n_documentos=n_documentos,
        n_excluidos=n_excluidos,
    )


# --------------------------------------------------------------------- #
# Etapa 08 — tópicos                                                     #
# --------------------------------------------------------------------- #


# Sumário de alto nível usado pelo grid de tópicos + a viz de rede de tópicos.
_INITIAL_TOPICS = "topicos_iniciais.json"


# Caminho do sumário de tópicos congelado no fim da modelagem.
def _initial_topics_path(session) -> Path | None:
    folder = session.retratos_folder
    return Path(folder) / _INITIAL_TOPICS if folder else None


# Sumário de tópicos como a Etapa 06 o produziu: os tópicos iniciais,
# com os rótulos automáticos derivados do vocabulário.
#
# A prévia da Etapa 06 descreve o resultado da *modelagem*; fusão,
# exclusão e rótulos personalizados são decisões da Etapa 07 e não podem
# reescrever retroativamente o que aquela tela mostra. Como a fusão
# destrói os tópicos originais, a única forma de preservá-los é congelar
# o sumário — o que :func:`snapshot_initial_topics` faz assim que o stage
# ``model`` completa.
def extract_initial_topics(session: JobSession) -> TopicsResult:
    path = _initial_topics_path(session)
    if path is not None and path.exists():
        try:
            return TopicsResult.model_validate_json(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            from iatexto._logging import get_logger

            get_logger(__name__).warning(
                "Initial topics snapshot unreadable (%s); rebuilding.", exc
            )
    result = _build_initial_topics(session)
    _write_initial_topics(session, result)
    return result


# Congela o sumário inicial, sobrescrevendo o da rodada anterior —
# re-executar a Etapa 06 produz tópicos novos, e é o resultado mais
# recente da modelagem que a prévia deve mostrar. Best-effort: falhar
# aqui não pode derrubar o run.
def snapshot_initial_topics(session: JobSession) -> None:
    try:
        _write_initial_topics(session, _build_initial_topics(session))
    except Exception as exc:
        from iatexto._logging import get_logger

        get_logger(__name__).warning("Initial topics snapshot failed: %s", exc)


# Monta o sumário atual e troca os rótulos pelos automáticos. Os rótulos
# automáticos são recalculados do vocabulário do tópico em vez de lidos
# de ``topicos_info``, que carrega os personalizados quando existem.
def _build_initial_topics(session: JobSession) -> TopicsResult:
    result = extract_topics(session)
    modelo = _require_iatexto(session).modelo
    rotulos = modelo._gerar_rotulos_iatexto(
        n_palavras=7, prefixo=True, tamanho_palavra=None, separador=" - "
    )
    offset = modelo.bertopic._outliers
    topicos = [
        tp.model_copy(update={"label": _sem_prefixo_numerico(rotulos[tp.n + offset], tp.n)})
        if 0 <= tp.n + offset < len(rotulos)
        else tp
        for tp in result.topics
    ]
    return result.model_copy(update={"topics": topicos, "chd": _resumo_chd(modelo)})


# Resumo da CHD que produziu os tópicos, ou None se o método foi outro.
def _resumo_chd(modelo) -> ChdSummary | None:
    from iatexto.steps.model.utils.chd import resumo

    res = getattr(modelo, "chd", None)
    return ChdSummary.model_validate(resumo(res)) if res is not None else None


def _write_initial_topics(session: JobSession, result: TopicsResult) -> None:
    path = _initial_topics_path(session)
    if path is None:
        return
    try:
        _atomic_write_json(path, result.model_dump(mode="json"), indent=None)
    except OSError as exc:
        from iatexto._logging import get_logger

        get_logger(__name__).warning("Initial topics persist failed: %s", exc)


def extract_topics(session: JobSession) -> TopicsResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    info: pd.DataFrame = modelo.topicos_info
    if info is None or info.empty:
        raise RuntimeError("``topicos_info`` is empty.")

    topic_col = _detect_topic_column(info)
    count_col = _detect_count_column(info)

    # Outliers vêm do BERTopic com id de tópico ``-1``. O frontend os
    # trata separadamente — são excluídos da lista de tópicos e
    # contabilizados na contagem ``classified``.
    classified_mask = info[topic_col] != -1
    n_documents = int(info[count_col].sum())
    n_classified = int(info.loc[classified_mask, count_col].sum())
    classified_pct = (n_classified / n_documents * 100) if n_documents else 0.0

    coh_col = _detect_coherence_column(info)
    coherence_mean = (
        float(info.loc[classified_mask, coh_col].mean()) if coh_col is not None else None
    )

    topicos_iatexto = getattr(modelo, "topicos_iatexto", None)
    summaries: list[TopicSummary] = []
    for _, row in info.loc[classified_mask].iterrows():
        topic_n = int(row[topic_col])
        share_pct = (float(row[count_col]) / n_documents * 100) if n_documents else 0.0
        words = _topic_words(modelo, topicos_iatexto, topic_n)
        label = _sem_prefixo_numerico(_row_name(row), topic_n) or " · ".join(words[:3])
        coherence = (
            float(row[coh_col]) if (coh_col is not None and pd.notna(row.get(coh_col))) else None
        )
        summaries.append(
            TopicSummary(
                n=topic_n,
                label=label,
                share_pct=round(share_pct, 2),
                coherence=coherence,
                n_documents=int(row[count_col]),
                words=words,
            )
        )

    return TopicsResult(
        n_topics=len(summaries),
        n_documents=n_documents,
        n_classified=n_classified,
        classified_pct=round(classified_pct, 2),
        coherence_mean=round(coherence_mean, 3) if coherence_mean is not None else None,
        topics=summaries,
    )


# Tabela de Associações estatísticas (χ²) — escores χ² e frequências
# observadas (contingência) no formato palavras/metadados × tópicos, com
# paginação e busca servidor-side a partir dos Parquet salvos em disco.
#
# As duas leituras (escores e contingência) sempre viajam juntas, linha a
# linha: a ordenação/paginação roda uma vez só sobre a tabela de escores
# (a de contingência só decide quando o critério é "Total", coluna que só
# existe nela), e cada linha devolvida já carrega os dois conjuntos de
# valores. É o que deixa o front trocar de sub-aba sem outro fetch nem
# remontar a tabela — só troca qual dicionário de valores lê por linha.
def extract_chi2_stats(
    session: JobSession,
    page: int,
    page_size: int,
    q: str,
    sort_by: str,
    sort_dir: str,
) -> Chi2StatsPage:
    ordem, df_chi2, df_cont, topic_columns = chi2_ordenado(session, q, sort_by, sort_dir)
    page_size = max(1, page_size)
    start = max(0, page) * page_size
    rows = [
        Chi2StatsRow(
            caracteristica=str(idx),
            chi2={
                col: (None if pd.isna(val) else round(float(val), 4))
                for col, val in df_chi2.loc[idx].items()
            },
            contingencia={
                col: (None if pd.isna(val) else round(float(val), 4))
                for col, val in df_cont.loc[idx].items()
            },
        )
        for idx in ordem[start : start + page_size]
    ]
    return Chi2StatsPage(
        rows=rows,
        topic_columns=topic_columns,
        page=page,
        page_size=page_size,
        total=len(ordem),
    )


# As linhas da tabela de χ² filtradas pela busca e na ordem da tela, mais as
# duas tabelas (escores e contingência) e as colunas de tópico, com "Total"
# no fim. Serve à página da tela e ao export da tabela inteira.
def chi2_ordenado(
    session: JobSession, q: str, sort_by: str, sort_dir: str
) -> tuple[pd.Index, pd.DataFrame, pd.DataFrame, list[str]]:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    chi2_obj = modelo.chi2
    df_chi2 = getattr(chi2_obj, "_df_chi2", None)
    df_cont = getattr(chi2_obj, "_df_contingencia", None)
    if df_chi2 is None or df_cont is None:
        raise RuntimeError("chi² tables not available in memory; try reloading results.")

    topic_columns = df_chi2.columns.tolist()
    if "Total" not in topic_columns:
        topic_columns = [*topic_columns, "Total"]

    # Filtro por substring no nome da característica — mesmo índice nas duas tabelas.
    df = df_chi2
    if q:
        q_norm = q.strip().lower()
        mask = df.index.str.lower().str.contains(q_norm, regex=False)
        df = df[mask]

    # Ordenação
    asc = sort_dir == "asc"
    if sort_by == "caracteristica":
        import unicodedata

        df = df.iloc[
            pd.Index(
                unicodedata.normalize("NFD", s.lower()).encode("ascii", "ignore").decode("ascii")
                for s in df.index
            ).argsort()
            if not asc
            else pd.Index(
                unicodedata.normalize("NFD", s.lower()).encode("ascii", "ignore").decode("ascii")
                for s in df.index
            ).argsort()[::-1]
        ]
    elif sort_by == "Total":
        order_index = (
            df_cont.loc[df.index, "Total"].sort_values(ascending=asc, na_position="last").index
        )
        df = df.loc[order_index]
    elif sort_by in df.columns:
        df = df.sort_values(by=sort_by, ascending=asc, na_position="last")
    else:
        # padrão: ordenar pelo máximo absoluto entre os tópicos
        numeric_cols = [c for c in topic_columns if c != "Total"]
        df = (
            df.assign(_max=df[numeric_cols].abs().max(axis=1))
            .sort_values("_max", ascending=asc, na_position="last")
            .drop(columns=["_max"])
        )
    return df.index, df_chi2, df_cont, topic_columns


# Traduz os nomes de variável que os painéis mandam para o nome que a
# coluna realmente tem em ``metadados_df``.
#
# O painel manda ``v.column``, o nome original, que é o nome da coluna em
# ``metadados_df`` a menos que o teto de caracteres o tenha encurtado. Um
# rótulo do wizard também é aceito (seleção gravada antes de o rótulo
# virar camada de exibição) e volta para a coluna. Sem essa tradução,
# marcar variáveis na AC ou na rede não casaria nenhuma dummy e o filtro
# esvaziaria o gráfico.
def _resolver_metadados_selecionados(session, nomes: list[str] | None) -> list[str]:
    if not nomes:
        return []
    rotulos = rotulos_do_wizard(getattr(session, "state", None))
    coluna_do_rotulo = {rotulo: coluna for coluna, rotulo in rotulos.items()}
    curto_de = {
        original: curto
        for curto, original in ((session.metadados_rotulos or {}).get("colunas") or {}).items()
    }
    resolvidos = []
    for nome in nomes:
        alvo = coluna_do_rotulo.get(str(nome), str(nome))
        resolvidos.append(curto_de.get(alvo, alvo))
    return resolvidos


# Rótulo canônico (``variável: valor``) de volta em variável e categoria,
# pela regra única de ``chi2.separar_rotulo``. Coluna booleana entra no χ²
# com o nome puro: vira variável sem categoria.
def _separar_variavel_categoria(rotulo: str, colunas: list[str]) -> tuple[str, str]:
    from iatexto.steps.model.utils.chi2 import separar_rotulo

    return separar_rotulo(rotulo, colunas)


# Célula do pivot como inteiro — característica ausente de um tópico
# chega como NaN do ``pivot``, não como zero.
def _int_ou_zero(valor) -> int:
    return 0 if pd.isna(valor) else int(valor)


# n do metadado no tópico e N sobre o material classificado. A coluna
# "Total" do pivot já soma só os tópicos retidos — a faixa dos não
# classificados saiu da base do χ² —, então ela é o mesmo N que a tabela
# de vocabulário e o Painel do tópico usam, sem desconto nenhum.
def _contingencia_metadado(df_cont: pd.DataFrame, rotulo: str, coluna: str) -> tuple[int, int]:
    linha = df_cont.loc[rotulo]
    return _int_ou_zero(linha.get(coluna)), _int_ou_zero(linha.get("Total"))


# Variáveis associadas ao tópico, num sentido (sobre ou sub-representação).
# ``negativo=False`` (default, usado pela aba "Variáveis associadas" e pelo
# export do pacote de resultados): categorias sobrerrepresentadas — mesma
# régua que já governa a coluna χ² das palavras (positivo, significativo e
# presente em ao menos ``MIN_N_CHI2`` textos do tópico).
# ``negativo=True`` (usado só pelo relatório metodológico, seção
# Resultados): categorias significativamente sub-representadas — χ² < 0.
# Aqui ``MIN_N_CHI2`` não se aplica: ``n`` baixo é o próprio sinal de
# sub-representação, exigir um mínimo excluiria os casos mais fortes
# (n=0 ou n=1).
#
# Sai dos pivots que a aba "Associações (χ²)" já serve (``_df_chi2`` e
# ``_df_contingencia``, em memória desde ``set_topicos_chi2``): a tabela de
# vocabulário não pode ficar mais lenta por causa deste bloco.
def _metadados_do_topico(modelo, topic_n: int, *, negativo: bool = False) -> list[TopicMetadataRow]:
    from iatexto.steps.model.utils.chi2 import (
        CHI2_SIGNIFICATIVO,
        MIN_N_CHI2,
        marca_de_significancia,
    )

    chi2_obj = getattr(modelo, "chi2", None)
    df_chi2 = getattr(chi2_obj, "_df_chi2", None)
    df_cont = getattr(chi2_obj, "_df_contingencia", None)
    if df_chi2 is None or df_cont is None:
        return []
    coluna = next((c for n, c in chi2_obj._colunas_por_topico() if n == topic_n), None)
    if coluna is None or coluna not in df_cont.columns:
        return []

    # A JobSession não expõe ``metadados_df``: quem tem os nomes de
    # coluna reais usados pelo ``get_dummies`` é o próprio modelo, que os
    # recebeu no construtor e é a mesma fonte que ``chi2_obj`` consultou
    # para gerar as dummies.
    metadados_df = getattr(modelo, "metadados_df", None)
    colunas_metadado = [str(c) for c in metadados_df.columns] if metadados_df is not None else []
    escores = df_chi2.loc[df_chi2.index.str.startswith("*"), coluna].dropna()

    linhas: list[TopicMetadataRow] = []
    for rotulo, escore in escores.items():
        escore = float(escore)
        if negativo:
            if escore >= -CHI2_SIGNIFICATIVO or rotulo not in df_cont.index:
                continue
        else:
            if escore <= CHI2_SIGNIFICATIVO or rotulo not in df_cont.index:
                continue
        n, N = _contingencia_metadado(df_cont, str(rotulo), str(coluna))
        if N <= 0 or (not negativo and n < MIN_N_CHI2):
            continue
        variavel, categoria = _separar_variavel_categoria(str(rotulo)[1:], colunas_metadado)
        linhas.append(
            TopicMetadataRow(
                rotulo=str(rotulo)[1:],
                variavel=variavel,
                categoria=categoria,
                n=n,
                N=N,
                n_pct=round(n / N * 100, 2),
                chi2=round(escore, 2),
                sig=marca_de_significancia(escore),
            )
        )

    linhas.sort(key=lambda r: (r.chi2 if negativo else -r.chi2, r.rotulo))
    return linhas


# Tabela de vocabulário do tópico — palavras estatisticamente
# significativas com χ², contingência observada, marcador de
# significância, frequência global e TF-IDF médio.
#
# Vocabulário característico do tópico com f, F, n, N, percentuais,
# N-TF-IDF, N-SIMI, χ² e marcador de significância.
# Inclui todas as palavras do vocabulário do tópico (união de N-TF-IDF,
# N-SIMI e χ²), não só as χ²-significativas.
def extract_topic_vocabulary(session: JobSession, topic_n: int) -> TopicVocabularyResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    row_info = info.loc[info[topic_col] == topic_n]
    if row_info.empty:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))
    label = _sem_prefixo_numerico(_row_name(row_info.iloc[0]), topic_n) or nome_de_topico(
        topic_n
    )

    idx_no_topico = modelo._get_indices_textos_no_topico(topic_n)
    _words_iatexto, _words_simi, _words_chi2, vocabulario_topico = modelo._get_vocabulario_topico(
        topic_n
    )
    dict_palavra_token = modelo._get_dict_palavra_token_no_topico(vocabulario_topico)
    n_counts, N_counts, f_counts, F_counts = modelo._get_n_f_counts_topico(
        idx_no_topico, vocabulario_topico
    )
    ocorrencias_counts = modelo._get_ocorrencias_palavras_topico(idx_no_topico, dict_palavra_token)

    df = modelo._get_df_vocabulario_topico(
        topic_n,
        vocabulario_topico,
        n_counts,
        N_counts,
        f_counts,
        F_counts,
        ocorrencias_counts,
        dict_palavra_token,
    )

    mapper = getattr(modelo.iatexto.corpus, "tokens_mapper", None) or {}
    rows: list[TopicVocabularyRow] = []
    for _, dr in df.iterrows():
        raw_chi2 = dr["χ²"]
        raw_tfidf = dr["N-TF-IDF"]
        raw_simi = dr["N-SIMI"]
        rows.append(
            TopicVocabularyRow(
                palavra=str(dr["Palavra"]),
                ocorrencias=str(dr["Ocorrências"]) if pd.notna(dr["Ocorrências"]) else "",
                f=int(dr["f"]) if pd.notna(dr["f"]) else 0,
                F=int(dr["F"]) if pd.notna(dr["F"]) else 0,
                f_pct=float(dr["f%"]) if pd.notna(dr["f%"]) else 0.0,
                n=int(dr["n"]) if pd.notna(dr["n"]) else 0,
                N=int(dr["N"]) if pd.notna(dr["N"]) else 0,
                n_pct=float(dr["n%"]) if pd.notna(dr["n%"]) else 0.0,
                w_tfidf=float(raw_tfidf) if raw_tfidf != "" else None,
                w_simi=float(raw_simi) if raw_simi != "" else None,
                chi2=float(raw_chi2) if raw_chi2 != "" else None,
                sig=str(dr["Sig"]),
                **normalizacao_da_propria(str(dr["Palavra"]), mapper),
            )
        )

    # Ordena por χ² decrescente (palavras sem χ² vão ao final), depois alfabético.
    rows.sort(key=lambda r: (r.chi2 is None, -(r.chi2 or 0), r.palavra))
    return TopicVocabularyResult(n=topic_n, label=label, rows=rows)


# Variáveis associadas do tópico como a aba própria as consome. O
# vocabulário não as carrega junto: são duas abas, e quem abre uma não
# deve pagar a transferência da outra.
def extract_topic_metadata(session: JobSession, topic_n: int) -> TopicMetadataResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    row_info = info.loc[info[topic_col] == topic_n]
    if row_info.empty:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))
    label = _sem_prefixo_numerico(_row_name(row_info.iloc[0]), topic_n) or nome_de_topico(
        topic_n
    )

    return TopicMetadataResult(
        n=topic_n,
        label=label,
        rows=_metadados_do_topico(modelo, topic_n),
    )


# Variáveis sub-representadas do tópico (χ² significativamente negativo)
# — contraparte de ``extract_topic_metadata`` para o relatório
# metodológico. Não exposta como rota própria: só o relatório precisa
# desta metade (a aba "Variáveis associadas" mostra só sobre-representação
# por decisão de produto — ver ``_metadados_do_topico``).
def extract_topic_underrepresented(session: JobSession, topic_n: int) -> TopicMetadataResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    row_info = info.loc[info[topic_col] == topic_n]
    if row_info.empty:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))
    label = _sem_prefixo_numerico(_row_name(row_info.iloc[0]), topic_n) or nome_de_topico(
        topic_n
    )

    return TopicMetadataResult(
        n=topic_n,
        label=label,
        rows=_metadados_do_topico(modelo, topic_n, negativo=True),
    )


# Termos e categorias sub-representados no tópico (χ² negativo e
# significativo), a aba "Sub-representados" do Perfil. Mesma base da aba
# Associações: o tópico contra os demais documentos classificados, lida dos
# pivots já em memória. Sem piso de n: o termo frequente que nunca aparece
# no tópico (n = 0) é o caso mais forte. Do χ² mais negativo ao menos.
def extract_topic_underrepresented_items(
    session: JobSession, topic_n: int
) -> TopicUnderrepresentedResult:
    modelo = _modelo_pronto(session)
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    row_info = info.loc[info[topic_col] == topic_n]
    if row_info.empty:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))
    label = _sem_prefixo_numerico(_row_name(row_info.iloc[0]), topic_n) or nome_de_topico(
        topic_n
    )
    return TopicUnderrepresentedResult(
        n=topic_n, label=label, rows=_sub_representados(modelo, topic_n)
    )


# Os itens sub-representados do tópico como ``(escores, contagens)``: o χ²
# negativo e significativo e, por item, n e N. ``None`` sem pivots ou sem
# a coluna do tópico. Base comum das linhas e da contagem dos cards.
def _escores_sub_representados(modelo, topic_n: int):
    from iatexto.steps.model.utils.chi2 import CHI2_SIGNIFICATIVO

    chi2_obj = getattr(modelo, "chi2", None)
    df_chi2 = getattr(chi2_obj, "_df_chi2", None)
    df_cont = getattr(chi2_obj, "_df_contingencia", None)
    if df_chi2 is None or df_cont is None:
        return None
    coluna = next((c for n, c in chi2_obj._colunas_por_topico() if n == topic_n), None)
    if coluna is None or coluna not in df_cont.columns:
        return None
    escores = df_chi2[coluna].dropna()
    escores = escores[(escores < -CHI2_SIGNIFICATIVO) & escores.index.isin(df_cont.index)]
    contagens = df_cont.loc[escores.index, [coluna, "Total"]].fillna(0).astype(int)
    contagens.columns = ["n", "N"]
    return escores, contagens


# Quantas linhas a aba Sub-representados terá: as de N positivo.
def _contar_sub_representados(modelo, topic_n: int) -> int:
    base = _escores_sub_representados(modelo, topic_n)
    return 0 if base is None else int((base[1]["N"].to_numpy() > 0).sum())


# Os cards do Perfil de todos os tópicos (``ProfileCardsResult``), com os
# mesmos filtros das duas abas. Os pivots do χ² já estão em memória: o
# custo é filtrar uma coluna por tópico.
def extract_profile_cards(session: JobSession) -> ProfileCardsResult:
    modelo = _modelo_pronto(session)
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    info: pd.DataFrame = modelo.topicos_info
    numeros = sorted({int(n) for n in info[_detect_topic_column(info)] if int(n) != -1})
    com_variaveis = getattr(modelo, "metadados_df", None) is not None
    return ProfileCardsResult(
        topics=[
            ProfileCardsTopic(
                n=n,
                variables=len(_metadados_do_topico(modelo, n)) if com_variaveis else 0,
                underrepresented=_contar_sub_representados(modelo, n),
            )
            for n in numeros
        ]
    )


# As linhas de ``extract_topic_underrepresented_items``. O esperado é o N do
# item vezes a fração do tópico entre os classificados.
def _sub_representados(modelo, topic_n: int) -> list[TopicUnderrepresentedRow]:
    from iatexto.steps.model.utils.chi2 import marca_de_significancia

    base = _escores_sub_representados(modelo, topic_n)
    if base is None:
        return []
    escores, contagens = base
    topicos = np.asarray(modelo.bertopic.topics_)
    classificados = int((topicos != -1).sum())
    fracao = int((topicos == topic_n).sum()) / classificados if classificados else 0.0
    metadados_df = getattr(modelo, "metadados_df", None)
    colunas_metadado = [str(c) for c in metadados_df.columns] if metadados_df is not None else []
    linhas = []
    for rotulo, escore, n, N in zip(
        escores.index, escores.to_numpy(), contagens["n"].to_numpy(), contagens["N"].to_numpy(),
        strict=True,
    ):
        n, N = int(n), int(N)
        if N <= 0:
            continue
        categoria = str(rotulo).startswith("*")
        item = str(rotulo)[1:] if categoria else str(rotulo)
        variavel, valor = (
            _separar_variavel_categoria(item, colunas_metadado) if categoria else (None, None)
        )
        linhas.append(
            TopicUnderrepresentedRow(
                tipo="categoria" if categoria else "termo",
                item=item,
                variavel=variavel,
                categoria=valor,
                n=n,
                N=N,
                n_pct=round(n / N * 100, 2),
                esperado=round(N * fracao, 2),
                chi2=round(float(escore), 2),
                sig=marca_de_significancia(float(escore)),
            )
        )
    linhas.sort(key=lambda r: (r.chi2, r.item))
    return linhas


# Insumos da nuvem de palavras de um tópico: cor, pesos e o grau de
# convergência entre N-TF-IDF, N-Simi e χ² que mapeia o tom da cor.
# Compartilhado pelos dois formatos de saída — o SVG precisa exatamente
# dos mesmos dados que o PNG para sair idêntico a ele — e pela nuvem do
# nó da rede de tópicos e do card.
#
# O peso (o tamanho do termo) é o N-TF-IDF dele no tópico, ponderado pela
# raridade entre tópicos quando o modelo pede, e não a contingência: com
# ``n``, o vocabulário comum do corpus dominava a nuvem. Calculado aqui
# para os termos exibidos, já que os do χ² e do N-Simi fora da lista do
# N-TF-IDF não têm escore guardado; vai bruto, porque o ``WordCloud`` já
# normaliza pelo maior.
def _dados_nuvem_topico(session, topic_n: int):
    cor_topico, palavras_pesos, dict_token_grau = dados_nuvem_sem_mascara(session, topic_n)
    tabela = _mascara_de_vocabulario(session)
    palavras_pesos, dict_token_grau = _nuvem_com_mascara(tabela, palavras_pesos, dict_token_grau)
    return cor_topico, palavras_pesos, dict_token_grau


# Rótulos da máscara de vocabulário ativa (termo → rótulo); vazio sem ela.
def _mascara_de_vocabulario(session) -> dict[str, str]:
    folder = getattr(session, "folder", None)
    return masks.rotulos(folder.root, "vocabulary") if folder is not None else {}


# Cor, pesos (N-TF-IDF) e grau de convergência da nuvem de um tópico, com
# os termos canônicos (sem a máscara). Ver ``_dados_nuvem_topico``.
def dados_nuvem_sem_mascara(session, topic_n: int):
    from iatexto.steps.model.topicos_iatexto import escores_ntfidf

    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    if info.loc[info[topic_col] == topic_n].empty:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))

    cor_topico = (getattr(modelo, "topico_cor_mapper", None) or {}).get(topic_n, "#333333")
    idx_no_topico = modelo._get_indices_textos_no_topico(topic_n)
    words_iatexto, words_simi, words_chi2, vocabulario_topico = modelo._get_vocabulario_topico(
        topic_n
    )
    dict_token_grau = modelo._get_dict_token_grau_convergencia(
        words_iatexto, words_simi, words_chi2, vocabulario_topico
    )
    indice = modelo._get_indice_por_palavra()
    termos = sorted(t for t in vocabulario_topico if t in indice)
    escores = (
        escores_ntfidf(modelo, idx_no_topico, [indice[t] for t in termos])
        if termos and idx_no_topico
        else []
    )
    palavras_pesos = {t: float(e) for t, e in zip(termos, escores, strict=True) if e > 0}
    if not palavras_pesos:
        raise coded(RuntimeError, "wordcloudEmpty")
    return cor_topico, palavras_pesos, dict_token_grau


# A nuvem é a única figura de vocabulário desenhada aqui, e não na ponta
# que exibe, então a máscara ativa se aplica antes do desenho. A máscara
# nunca agrega: dois termos com o mesmo rótulo continuam duas palavras,
# e o segundo ganha um espaço de largura zero para não sobrescrever o
# primeiro no dicionário de pesos.
def _nuvem_com_mascara(
    tabela: dict[str, str], palavras_pesos: dict[str, float], grau: dict[str, int]
) -> tuple[dict[str, float], dict[str, int]]:
    if not tabela:
        return palavras_pesos, grau
    rotulos = rotulos_da_nuvem(tabela, palavras_pesos)
    pesos = {rotulos[termo]: peso for termo, peso in palavras_pesos.items()}
    graus = {rotulos[termo]: g for termo, g in grau.items() if termo in rotulos}
    return pesos, graus


# Rótulo de cada termo na nuvem (termo → rótulo), na ordem dada: o da
# máscara ou o próprio termo, com espaços de largura zero no fim de cada
# repetição para dois termos de mesmo rótulo não se sobrescreverem.
def rotulos_da_nuvem(tabela: dict[str, str], termos) -> dict[str, str]:
    rotulos: dict[str, str] = {}
    usados: set[str] = set()
    for termo in termos:
        rotulo = tabela.get(termo) or termo
        while rotulo in usados:
            rotulo += "​"
        usados.add(rotulo)
        rotulos[termo] = rotulo
    return rotulos


# Nuvem de palavras de um tópico em PNG base64 — o que a tela desenha.
# ``opcoes`` são os parâmetros de ``_montar_nuvem`` (``wordcloud.py``),
# por nome; os ausentes ficam no padrão de lá.
def extract_topic_wordcloud(session, topic_n: int, **opcoes) -> TopicWordcloudResult:
    from iatexto.steps.model.utils.wordcloud import gerar_nuvem_topico

    cor_topico, palavras_pesos, dict_token_grau = _dados_nuvem_topico(session, topic_n)
    image_b64, layout = gerar_nuvem_topico(cor_topico, palavras_pesos, dict_token_grau, **opcoes)
    return TopicWordcloudResult(n=topic_n, image_b64=image_b64, layout=layout)


# A mesma nuvem em SVG, para download em vetor. O arranjo das palavras tem
# semente fixa (``SEMENTE_NUVEM``), então o arquivo baixado é exatamente a
# figura que está na tela, e não um novo sorteio.
def extract_topic_wordcloud_svg(session, topic_n: int, **opcoes) -> str:
    from iatexto.steps.model.utils.wordcloud import gerar_nuvem_topico_svg

    cor_topico, palavras_pesos, dict_token_grau = _dados_nuvem_topico(session, topic_n)
    return gerar_nuvem_topico_svg(cor_topico, palavras_pesos, dict_token_grau, **opcoes)


# Arranjos das nuvens desenhadas como nó da rede de tópicos, em lote: a
# rede pede todos os tópicos de uma vez. Tópico inexistente, sem palavra
# com contagem ou em que nem o primeiro termo cabe com a fonte mínima fica
# de fora, e o nó dele continua ponto; os outros saem.
#
# ``widths`` é a largura de cada nó na tela, na ordem de ``topics``: a
# fonte mínima (``min_font_px``) vale em px de tela, então um nó pequeno
# pede uma fonte mínima maior na caixa de geração, e mostra menos termos.
def extract_topic_node_clouds(
    session,
    topics: list[int],
    forma: str = "circulo",
    max_words: int = 20,
    relative_scaling: float = 0.2,
    widths: list[float] | None = None,
    min_font_px: int = 8,
) -> TopicNodeCloudsResult:
    from iatexto.steps.model.utils.wordcloud import (
        CAIXAS_DO_NO,
        fonte_minima_na_caixa,
        gerar_arranjo_no_topico,
    )

    largura_da_caixa = CAIXAS_DO_NO[forma][0]
    largura_de = dict(zip(topics, widths or [], strict=False))
    nuvens = []
    for topic_n in dict.fromkeys(topics):
        try:
            cor, pesos, grau = _dados_nuvem_topico(session, topic_n)
        except (KeyError, RuntimeError) as exc:
            if getattr(exc, "i18n_code", None) not in ("topicNotFound", "wordcloudEmpty"):
                raise
            continue
        minima = fonte_minima_na_caixa(largura_da_caixa, largura_de.get(topic_n), min_font_px)
        try:
            arranjo = gerar_arranjo_no_topico(
                cor, pesos, grau, forma, max_words, relative_scaling, minima
            )
        except ValueError:
            continue
        nuvens.append(TopicNodeCloud(topic_n=topic_n, **arranjo))
    return TopicNodeCloudsResult(forma=forma, max_words=max_words, clouds=nuvens)


# Config das nuvens dos resultados por tópico gravada no projeto
# (``layouts/nuvem.json``, seção ``config``), como kwargs de
# ``extract_topic_wordcloud``. Campo ausente ou fora da faixa cai no
# padrão: a config é escrita pelo front, mas o arquivo viaja em pacote e
# pode chegar de outra versão.
def config_de_nuvem(raiz: Path | None) -> dict[str, object]:
    from iatexto.steps.model.utils.wordcloud import FORMAS_NUVEM

    salva = (ler_vista(raiz, ESCOPO_NUVEM)["config"] if raiz is not None else None) or {}

    def numero(chave: str, padrao, minimo, maximo, tipos=(int,)):
        valor = salva.get(chave)
        ok = isinstance(valor, tipos) and not isinstance(valor, bool) and minimo <= valor <= maximo
        return valor if ok else padrao

    forma = salva.get("forma")
    return {
        "width": numero("width", 1200, 200, 2400),
        "height": numero("height", 450, 200, 2400),
        "max_words": numero("max_words", 100, 5, 100),
        "forma": forma if forma in FORMAS_NUVEM else "retangulo",
        "relative_scaling": float(numero("relative_scaling", 0.4, 0, 1, (int, float))),
        "prefer_horizontal": float(numero("prefer_horizontal", 0.8, 0, 1, (int, float))),
    }


# Visão por tópico que alimenta a aba de detalhe da Etapa 08.
def extract_topic_detail(session: JobSession, topic_n: int) -> TopicDetailResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    count_col = _detect_count_column(info)
    row = info.loc[info[topic_col] == topic_n]
    if row.empty:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))
    row_data = row.iloc[0]

    # Palavras por fonte — TF-IDF, frequência, chi²
    words_tfidf = _topic_words_with_scores(modelo, topic_n, source="tfidf")
    words_freq = _topic_words_with_scores(modelo, topic_n, source="freq")
    words_chi2 = _topic_words_with_scores(modelo, topic_n, source="chi2")

    # Documentos mais similares ao centroide do tópico
    examples = _topic_examples(ia, topic_n, k=4)

    coh_col = _detect_coherence_column(info)
    coherence = (
        float(row_data[coh_col])
        if coh_col is not None and pd.notna(row_data.get(coh_col))
        else None
    )

    n_documents_total = int(info[count_col].sum())
    share_pct = (float(row_data[count_col]) / n_documents_total * 100) if n_documents_total else 0.0

    label = _sem_prefixo_numerico(_row_name(row_data), topic_n) or " · ".join(
        [w for w, _ in words_tfidf[:3]]
    )

    return TopicDetailResult(
        n=topic_n,
        label=label,
        share_pct=round(share_pct, 2),
        coherence=coherence,
        n_documents=int(row_data[count_col]),
        words_tfidf=words_tfidf,
        words_freq=words_freq,
        words_chi2=words_chi2,
        examples=examples,
    )


# --------------------------------------------------------------------- #
# Helpers                                                               #
# --------------------------------------------------------------------- #


# Retorna o IATexto fitado da sessão, carregando-o a partir de um
# pickle salvo se necessário.
#
# O caminho de lazy-load do store apenas reidrata o descritor do
# projeto (meta + state). O IATexto fitado real fica ausente até que
# algo tente usá-lo — exatamente aqui. Carregar sob demanda mantém o
# custo de cold-start fora de ``GET /jobs`` enquanto ainda permite
# que um endpoint de resultado sirva a partir do disco após um
# restart de backend.
def _require_iatexto(session: JobSession):
    """Retorna ``session`` — que expõe ``bow``/``modelo``/``embeddings``/etc.
    como propriedades lendo do ``orchestrator.context``. O nome ``ia`` que
    os callers usam é só um alias para a sessão.

    Se o orchestrator não está em memória mas existe pickle do
    Context em disco (caso típico: usuário reabre o app depois de
    fechar o backend), tenta reidratá-lo antes de desistir. Sem essa
    janela de lazy-load, todo GET de resultado dispara 400/500 logo
    após o reopen.

    Levanta ``RuntimeError`` se nenhuma das estratégias produz um
    orchestrator (sem pickle em disco, ou pickle corrompido /
    incompatível com a versão atual).
    """
    if session.orchestrator is not None:
        return session

    # Tenta lazy-load dos artifacts em disco: cada stage tem seus arquivos em
    # ``<projeto>/artifacts/<stage_id>/``. Reconstrói o Orchestrator
    # com LazyContext (valores carregam sob demanda na primeira
    # leitura). Se nenhum stage está persistido, força rerun.
    from iatexto.api.internal.tasks import _try_lazy_load

    if not _try_lazy_load(session):
        raise coded(RuntimeError, "pipelineStateMissing")
    return session


# Os documentos do modelo: uma linha por documento retido, com ``Tópico``
# e, depois de ``set_escores_topicos``, os escores. É a única tabela por
# documento que carrega a atribuição de tópico — ``session.df_segmentado``
# são os segmentos, e ``session.df_documentos`` é a versão do vectorize,
# sem as colunas do modelo.
def _df_documentos_do_modelo(modelo) -> pd.DataFrame | None:
    if modelo is None:
        return None
    return getattr(modelo, "df_documentos", None)


# Rótulo definido pelo usuário para uma linha de ``topicos_info``.
# O IATexto usa a coluna ``Nome`` (PT); fits parciais do BERTopic
# ainda trazem ``Name`` (EN). Retorna string vazia quando nenhuma
# existe — os callers compõem o fallback (join de top-words ou
# ``"Tópico N"``) via ``_row_name(row) or <fallback>``.
def _row_name(row) -> str:
    return str(row.get("Nome", row.get("Name", "")))


# ``modelo.rotulos``/``custom_labels_`` carregam o prefixo "N - " por
# necessidade interna (o dendrograma e o remapeamento pós-refit leem o
# número de volta do texto do rótulo). O frontend já mostra o número do
# tópico ao lado do rótulo, então esse prefixo é redundante na resposta
# da API — removido aqui, na borda de saída, sem tocar no formato interno.
def _sem_prefixo_numerico(label: str, topic_n: int) -> str:
    prefixo = f"{topic_n} - "
    return label[len(prefixo) :] if label.startswith(prefixo) else label


# ``topicos_info`` pode carregar uma coluna de coerência sob
# nomes diferentes dependendo da versão do BERTopic. Sonda alguns
# candidatos.
def _detect_coherence_column(info: pd.DataFrame) -> str | None:
    for cand in ("Coherence", "Coh", "coherence", "topico_coherence"):
        if cand in info.columns:
            return cand
    return None


# IATexto renomeia a coluna ``Topic`` do BERTopic para ``Tópico``
# (PT) assim que o modelo está totalmente populado. Prefere o nome
# do IATexto; cai para o nome em inglês do BERTopic em fits parciais.
def _detect_topic_column(info: pd.DataFrame) -> str:
    for cand in ("Tópico", "Topic"):
        if cand in info.columns:
            return cand
    raise KeyError("topicos_info has no 'Tópico' or 'Topic' column.")


# Mesma ideia de ``_detect_topic_column`` para a coluna de
# contagem de documentos (``N`` no IATexto, ``Count`` no BERTopic puro).
def _detect_count_column(info: pd.DataFrame) -> str:
    for cand in ("N", "Count"):
        if cand in info.columns:
            return cand
    raise KeyError("topicos_info has no 'N' or 'Count' column.")


# Top-k palavras de um tópico.
#
# Prefere ``topicos_iatexto`` (a representação curada que o IATexto
# constrói, que já remove outliers). Cai para o ``get_topic(n)`` cru
# do BERTopic.
def _topic_words(modelo, topicos_iatexto, topic_n: int, k: int = 9) -> list[str]:
    if topicos_iatexto:
        # ``topicos_iatexto`` é uma lista cujas entradas são
        # ``[[word, score], ...]`` por tópico, indexada pela posição
        # do tópico após outliers. O mapeamento não é 1:1 com o id do
        # tópico, então cruzamos pela ordem de linhas em ``topicos_info``.
        try:
            outliers = getattr(modelo.bertopic, "_outliers", 0)
            idx = topic_n + outliers if topic_n >= 0 else None
            if idx is not None and 0 <= idx - outliers < len(topicos_iatexto):
                entries = topicos_iatexto[idx - outliers]
                return [str(w) for w, _score in entries[:k]]
        except (AttributeError, IndexError, TypeError):
            pass

    bertopic = getattr(modelo, "bertopic", None)
    if bertopic is not None:
        words = bertopic.get_topic(topic_n) or []
        return [str(w) for w, _score in words[:k]]
    return []


# Pares top-k (palavra, score) para um único tópico a partir de uma fonte escolhida.
def _topic_words_with_scores(
    modelo, topic_n: int, source: str, k: int = 7
) -> list[tuple[str, float]]:
    if source == "chi2":
        chi2_table = getattr(modelo, "topicos_chi2", None)
        if chi2_table is not None and topic_n in chi2_table:
            entries = chi2_table[topic_n][:k]
            return [(str(w), float(score)) for w, score, *_rest in entries]
        # Sem chi² ainda — lista vazia mantém a resposta estável.
        return []

    bertopic = getattr(modelo, "bertopic", None)
    if bertopic is None:
        return []
    raw = bertopic.get_topic(topic_n) or []
    if not raw:
        return []

    # ``get_topic`` retorna scores c-TF-IDF; para "freq" aproximamos
    # rerankeando as mesmas palavras por contagem crua a partir de
    # ``stats_vocabulario_df``.
    if source == "tfidf":
        return [(str(w), float(s)) for w, s in raw[:k]]
    if source == "freq":
        ia = modelo.iatexto
        stats = ia.bow.stats_vocabulario_df
        if stats is None or stats.empty:
            return [(str(w), float(s)) for w, s in raw[:k]]
        tuples: list[tuple[str, float]] = []
        for w, _ in raw:
            if w in stats.index:
                tuples.append((str(w), float(stats.loc[w, "Frequência (F)"])))
        tuples.sort(key=lambda t: t[1], reverse=True)
        return tuples[:k]

    raise ValueError(f"Unknown source {source!r}")


# Top-k documentos mais similares ao centroide do tópico ``topic_n``.
#
# Usa a coluna ``Similaridade`` em ``df_documentos`` se presente; caso
# contrário, calcula similaridades cosseno na hora a partir de
# ``embeddings.doc_vectors_reduzido`` e ``modelo.centroides_topicos``.
def _topic_examples(ia, topic_n: int, k: int = 4) -> list[TopicDetailDoc]:
    df_seg = _df_documentos_do_modelo(ia.modelo)
    if df_seg is None or df_seg.empty:
        return []

    if "Tópico" not in df_seg.columns:
        return []

    on_topic = df_seg.loc[df_seg["Tópico"] == topic_n].copy()
    if on_topic.empty:
        return []

    # Escolhe uma coluna de similaridade se presente; caso contrário,
    # mantém a ordem das linhas.
    sim_col = next(
        (c for c in ("Similaridade", "N-Simi", "Coherence") if c in on_topic.columns),
        None,
    )
    if sim_col is not None:
        on_topic = on_topic.sort_values(by=sim_col, ascending=False)
    on_topic = on_topic.head(k)

    examples: list[TopicDetailDoc] = []
    for idx, row in on_topic.iterrows():
        text = str(row.get("Texto", row.get("texto", "")))
        sim = float(row.get(sim_col, 0.0)) if sim_col else 0.0
        meta = {
            k: _to_jsonable(v)
            for k, v in row.items()
            if k not in {"Texto", "texto", "Tópico", sim_col}
        }
        examples.append(
            TopicDetailDoc(
                doc_id=str(idx),
                similarity=round(sim, 3),
                metadata=meta,
                text=text,
            )
        )
    return examples


# Agrega scores chi² por tópico em um ranking por palavra. Usado
# quando o wizard solicita ``"specificity"`` na Etapa 04.
def _aggregate_chi2_by_word(session: JobSession) -> pd.Series | None:
    ia = _require_iatexto(session)
    modelo = getattr(ia, "modelo", None)
    if modelo is None:
        return None
    chi2_table = getattr(modelo, "topicos_chi2", None)
    if not chi2_table:
        return None

    rows: dict[str, float] = {}
    for entries in chi2_table.values():
        for entry in entries:
            if len(entry) < 2:
                continue
            word = str(entry[0])
            score = float(entry[1])
            rows[word] = max(rows.get(word, 0.0), score)
    if not rows:
        return None
    return pd.Series(rows).sort_values(ascending=False)


# Coage um escalar pandas/numpy para algo que json.dumps sobreviva.
def _to_jsonable(value: object) -> object:
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        return float(value) if not np.isnan(value) else None
    if isinstance(value, (np.bool_,)):
        return bool(value)
    if isinstance(value, pd.Timestamp):
        return value.isoformat()
    if value is pd.NaT or (isinstance(value, float) and np.isnan(value)):
        return None
    return value


# --------------------------------------------------------------------- #
# Etapa 08 — endpoints de viz (network + UMAP)                            #
# --------------------------------------------------------------------- #


# Calcula (ou reutiliza) uma projeção UMAP 2D dos documentos +
# centroides de tópico.
#
# ``embeddings.reduzir_vetores_2d()`` materializa
# ``doc_vectors_reduzido_2d`` sob demanda e o cacheia no objeto de
# embeddings — reutilizamos isso. Os centroides são a média das
# coordenadas 2D dos documentos de cada tópico — não PCA sobre
# ``modelo.centroides_topicos`` (que vive no espaço de alta dimensão
# e não corresponde ao plano 2D exibido).
def extract_umap(session: JobSession, sample: int | None = 800) -> UmapResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    embeddings = ia.embeddings
    if embeddings is None:
        raise coded(RuntimeError, "embeddingsMissing")

    coords_2d = getattr(embeddings, "doc_vectors_reduzido_2d", None)
    # Primeira chamada da sessão — tenta o ``umap2d_doc.npy`` em disco
    # antes de refitar. Sem essa tentativa, toda eviction por TTL ou
    # restart do backend refazia um UMAP que já estava gravado ao lado,
    # e o gráfico Plotly (que restaura) e este divergiam no custo.
    if coords_2d is None and hasattr(embeddings, "reduzir_vetores_2d"):
        if _try_restore_umap_nd(session, embeddings, 2):
            coords_2d = getattr(embeddings, "doc_vectors_reduzido_2d", None)
        else:
            embeddings.reduzir_vetores_2d()
            coords_2d = getattr(embeddings, "doc_vectors_reduzido_2d", None)
            if coords_2d is not None:
                _persist_umap_nd(
                    session,
                    2,
                    coords_2d,
                    getattr(embeddings, "word_vectors_reduzido_2d", None),
                )
    if coords_2d is None:
        raise RuntimeError("Could not materialize 2D document projection.")

    coords_2d = np.asarray(coords_2d)
    df_seg = _df_documentos_do_modelo(modelo)
    if df_seg is None or df_seg.empty:
        raise coded(RuntimeError, "processedCorpusMissing")

    topic_col_seg = "Tópico" if "Tópico" in df_seg.columns else "Topic"
    text_col_seg = "Texto" if "Texto" in df_seg.columns else "texto"

    n_total = coords_2d.shape[0]
    indices = np.arange(n_total)
    sampled = False
    if sample is not None and n_total > sample:
        rng = np.random.default_rng(seed=42)
        indices = rng.choice(n_total, size=sample, replace=False)
        sampled = True

    documents: list[UmapPoint] = []
    for idx in indices:
        row = df_seg.iloc[int(idx)]
        topic = int(row.get(topic_col_seg, -1))
        text_full = str(row.get(text_col_seg, ""))
        documents.append(
            UmapPoint(
                x=float(coords_2d[idx, 0]),
                y=float(coords_2d[idx, 1]),
                topic=topic,
                preview=text_full[:120],
            )
        )

    # Centroides de tópicos — média das coordenadas 2D (já projetadas
    # via UMAP) dos documentos classificados em cada tópico. Usa TODOS
    # os documentos do tópico (não a amostra), para que o centroide
    # não oscile entre chamadas com sampling diferente.
    info = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    classified = info.loc[info[topic_col] != -1].reset_index(drop=True)
    centroids: list[UmapTopicCentroid] = []
    if not classified.empty and topic_col_seg in df_seg.columns:
        topicos_iatexto = getattr(modelo, "topicos_iatexto", None)
        topicos_arr = df_seg[topic_col_seg].to_numpy()
        for _, row in classified.iterrows():
            topic_n = int(row[topic_col])
            mask = topicos_arr == topic_n
            if not mask.any():
                continue
            centroid_xy = coords_2d[mask].mean(axis=0)
            words = _topic_words(modelo, topicos_iatexto, topic_n, k=3)
            label = _sem_prefixo_numerico(_row_name(row), topic_n) or " · ".join(words)
            centroids.append(
                UmapTopicCentroid(
                    n=topic_n,
                    label=label,
                    x=float(centroid_xy[0]),
                    y=float(centroid_xy[1]),
                )
            )

    return UmapResult(
        documents=documents,
        topic_centroids=centroids,
        sampled=sampled,
        n_total_documents=n_total,
    )


# Base do mapa semântico por instância de embeddings: vocabulário,
# posição de cada termo e F, TF-IDF médio e N em arrays alinhados a ele, e
# a média dos vetores do vocabulário (sob demanda, para os vizinhos).
# Montá-la custava a maior parte de cada consulta de vizinhos (uma busca
# no ``stats_vocabulario_df`` por termo); o
# que ela guarda só muda quando a Etapa 05 roda de novo, e aí a instância
# é outra. Chave fraca: a base morre com a instância, e nada disto vai
# para o pickle dos embeddings.
_BASES_DO_MAPA: weakref.WeakKeyDictionary = weakref.WeakKeyDictionary()


# Base do mapa semântico da sessão (ver ``_BASES_DO_MAPA``), com ``emb``.
def _base_do_mapa(session) -> dict:
    ia = _require_iatexto(session)
    emb = ia.embeddings
    if emb is None:
        raise coded(RuntimeError, "embeddingsMissing")
    base = _BASES_DO_MAPA.get(emb)
    if base is None:
        vocab_modelo = getattr(emb, "vocabulario_modelo", None)
        if vocab_modelo is not None and len(vocab_modelo) > 0:
            vocab_full = list(vocab_modelo)
        elif ia.vocabulary is not None and len(ia.vocabulary) > 0:
            vocab_full = list(ia.vocabulary)
        else:
            raise coded(RuntimeError, "embeddingsMissing")
        freq, tfidf, n = _estatisticas_do_vocabulario(ia.stats_vocabulario_df, vocab_full)
        base = {
            "vocab_full": vocab_full,
            "posicao": {w: i for i, w in enumerate(vocab_full)},
            "freq": freq,
            "tfidf": tfidf,
            "n": n,
        }
        _BASES_DO_MAPA[emb] = base
    return {**base, "emb": emb}


# Vocabulário do mapa semântico, compartilhado pelo mapa e pela consulta
# de vizinhos (o "no mapa" de um tem de bater com o do outro): a base da
# sessão mais, em ``indices``, as posições em ``vocab_full`` dos termos que
# o mapa mostra (min/max_n e top_n por N, empate pela ordem do
# vocabulário). N (documentos com o termo) é o peso único do mapa: o mesmo
# que decide tamanho e rótulo no frontend.
def _vocabulario_do_mapa(session, min_n: int, max_n: int | None, top_n: int | None) -> dict:
    base = _base_do_mapa(session)
    n = base["n"]
    mascara = n >= min_n
    if max_n is not None:
        mascara &= n <= max_n
    indices = np.flatnonzero(mascara)
    if not len(indices):
        raise coded(RuntimeError, "noWordWithMinN", min=min_n)
    if top_n is not None and top_n > 0 and len(indices) > top_n:
        indices = np.sort(indices[np.argsort(-n[indices], kind="stable")[:top_n]])
    return {**base, "indices": indices}


# F, TF-IDF médio e N por termo, alinhados a ``vocab_full`` e lidos de
# ``stats_vocabulario_df`` de uma vez. Termo ausente vale 0; coluna
# ausente vale 1 (F, TF-IDF) ou 0 (N) nos termos presentes.
def _estatisticas_do_vocabulario(stats_df, vocab_full: list[str]):
    zeros = np.zeros(len(vocab_full))
    if stats_df is None or stats_df.empty:
        return zeros, zeros.copy(), zeros.astype(int)
    stats = stats_df[~stats_df.index.duplicated()]
    alinhado = stats.reindex(vocab_full)
    presente = alinhado.index.isin(stats.index)

    def coluna(achar, padrao: float) -> np.ndarray:
        nome = next((c for c in stats.columns if achar(c)), None)
        if nome is None:
            return np.where(presente, padrao, 0.0)
        return pd.to_numeric(alinhado[nome], errors="coerce").fillna(0).to_numpy(dtype=float)

    freq = coluna(lambda c: "Freq" in c and "%" not in c, 1.0)
    tfidf = coluna(lambda c: "TF-IDF" in c, 1.0)
    n = coluna(lambda c: "(N)" in c, 0.0).astype(int)
    return freq, tfidf, n


# Vetores de palavra originais (mapeados do disco num projeto reaberto) e
# a média do vocabulário, guardada na base: os vizinhos são medidos pelo
# cosseno V3, o mesmo espaço do N-Simi (``utils/geometria.py``).
def _vetores_dos_vizinhos(base: dict) -> tuple[np.ndarray, np.ndarray]:
    from iatexto.steps.model.utils import geometria

    vetores = base["emb"].vetores_originais("word_vectors")
    if vetores is None or vetores.shape[0] != len(base["vocab_full"]):
        raise coded(RuntimeError, "embeddingsMissing")
    media = base.get("media_palavras")
    if media is None:
        media = base["media_palavras"] = geometria.media(vetores)
    return vetores, media


# Formas de superfície de cada termo, das mais frequentes às menos, com
# no máximo ``limite`` pares [forma, ocorrências]; ``resto`` conta as que
# ficaram de fora. Arrays paralelos a ``palavras``.
def _formas_dos_termos(session, palavras: list[str], limite: int = 6):
    formas_por_linha = session.dict_formas_associadas or {}
    formas, resto = [], []
    for palavra in palavras:
        ordenadas = sorted(
            (formas_por_linha.get(palavra) or {}).items(), key=lambda x: x[1], reverse=True
        )
        formas.append([[str(forma), int(n)] for forma, n in ordenadas[:limite]])
        resto.append(max(0, len(ordenadas) - limite))
    return formas, resto


# O que o espaço de origem da Etapa 05 guarda, para o resumo dela e o
# relatório: no LSA, a fração da variância da matriz retida pelas
# dimensões (``explained_variance_ratio_`` somado; o peso dos valores
# singulares não a altera); no SBERT/Qwen, quantos documentos longos
# foram codificados em pedaços e em que dispositivo (CPU ou GPU, com o
# motivo quando a GPU ficou sem memória ou falhou). Cada campo é ``None`` quando não se
# aplica à abordagem ou o dado não existe (execução anterior ao campo).
def extract_embed_summary(session: JobSession) -> dict:
    instancia = session.embeddings
    razoes = getattr(getattr(instancia, "modelo", None), "explained_variance_ratio_", None)
    return {
        "variancia_retida": float(np.sum(razoes)) if razoes is not None else None,
        "documentos_em_pedacos": getattr(instancia, "n_documentos_em_pedacos", None),
        "dispositivo": getattr(instancia, "dispositivo", None),
        "termos_sem_vetor": _termos_sem_vetor(session, instancia),
    }


# No Doc2Vec, quantos termos do vocabulário (Etapa 03) ficaram sem vetor
# por estarem abaixo do ``min_count`` do encoder:
# ficam fora do N-Simi, do mapa semântico, dos
# vizinhos e da rede semântica. ``None`` nos outros modelos, em que todo
# termo tem vetor.
def _termos_sem_vetor(session: JobSession, instancia) -> int | None:
    if getattr(instancia, "abordagem", None) != "Doc2Vec":
        return None
    vocabulario_modelo = getattr(instancia, "vocabulario_modelo", None)
    vocabulario = session.vocabulary
    if vocabulario_modelo is None or vocabulario is None:
        return None
    com_vetor = set(vocabulario_modelo)
    return sum(1 for termo in vocabulario if termo not in com_vetor)


# Dados do mapa semântico de palavras: seleção do vocabulário
# (``_vocabulario_do_mapa``), coordenadas UMAP cacheadas e a compressão
# de extremos ficam aqui; escala de fonte, cinzas, balão e layout são
# apresentação, montados no frontend (src/charts/word_map.js). Arrays
# paralelos: words[i] ↔ x[i]/y[i](/z[i]) ↔ freq[i]/tfidf[i]/count[i]/
# forms[i]/forms_rest[i]. ``com_formas=False`` dispensa as formas de
# superfície, que só o balão usa (o export de dados não precisa delas).
def extract_word_map_data(
    session,
    min_n: int = 3,
    max_n: int | None = None,
    top_n: int | None = None,
    dims: int = 2,
    reduzir_extremos: bool = False,
    com_formas: bool = True,
) -> dict:
    from iatexto.steps.embed.reduce import reduce_to_n_components

    vocab = _vocabulario_do_mapa(session, min_n, max_n, top_n)
    emb, vocab_full, word_indices_in_full = vocab["emb"], vocab["vocab_full"], vocab["indices"]
    words_filtered = [vocab_full[i] for i in word_indices_in_full]
    word_vectors_orig = getattr(emb, "word_vectors", None)
    if word_vectors_orig is None:
        raise coded(RuntimeError, "embeddingsMissing")

    n_words_esperado = len(vocab_full)
    word_reduced_cached = getattr(emb, f"word_vectors_reduzido_{dims}d", None)
    if word_reduced_cached is None or np.asarray(word_reduced_cached).shape[0] != n_words_esperado:
        _try_restore_umap_nd(session, emb, dims)
        word_reduced_cached = getattr(emb, f"word_vectors_reduzido_{dims}d", None)
        if (
            word_reduced_cached is not None
            and np.asarray(word_reduced_cached).shape[0] != n_words_esperado
        ):
            word_reduced_cached = None

    if word_reduced_cached is not None:
        coords = np.asarray(word_reduced_cached)[word_indices_in_full]
    else:
        doc_vectors = getattr(emb, "doc_vectors", None)
        if doc_vectors is None:
            raise coded(RuntimeError, "docVectorsMissing")
        kwargs_umap = getattr(emb, "kwargs_umap", {}) or {}
        doc_reduced, word_reduced = reduce_to_n_components(
            np.asarray(doc_vectors), np.asarray(word_vectors_orig), kwargs_umap, dims
        )
        setattr(emb, f"doc_vectors_reduzido_{dims}d", doc_reduced)
        setattr(emb, f"word_vectors_reduzido_{dims}d", word_reduced)
        _persist_umap_nd(session, dims, doc_reduced, word_reduced)
        coords = np.asarray(word_reduced)[word_indices_in_full]

    if reduzir_extremos:
        from iatexto.steps.model.utils.afc import comprimir_extremos

        coords = comprimir_extremos(coords)

    formas, formas_resto = _formas_dos_termos(session, words_filtered) if com_formas else (None, None)
    out: dict = {
        "dims": dims,
        "words": words_filtered,
        "x": [float(v) for v in coords[:, 0]],
        "y": [float(v) for v in coords[:, 1]],
        "freq": [int(v) for v in vocab["freq"][word_indices_in_full]],
        "tfidf": [float(v) for v in vocab["tfidf"][word_indices_in_full]],
        "count": [int(v) for v in vocab["n"][word_indices_in_full]],
        "forms": formas,
        "forms_rest": formas_resto,
    }
    if dims == 3:
        out["z"] = [float(v) for v in coords[:, 2]]
    return out


# Termos mais próximos de ``word`` pelo mesmo critério do N-Simi da Etapa
# 06: o cosseno V3 entre os vetores originais, centralizados pela média do
# vocabulário (``utils/geometria.py``), de −1 a 1. Não é o espaço do
# gráfico (2D/3D sai de um UMAP à parte), então vizinho no mapa e vizinho
# aqui podem divergir. ``escopo`` "mapa" procura só entre os termos que o
# mapa mostra (mesmos filtros); "vocabulario", no vocabulário inteiro, com
# ``in_map`` dizendo quem está fora do mapa. Vocabulário, estatísticas e a
# média vêm da base cacheada (``_BASES_DO_MAPA``); os vetores são lidos do
# disco mapeado, sem ficar na sessão.
def extract_word_neighbors(
    session,
    word: str,
    k: int = 20,
    escopo: str = "mapa",
    min_n: int = 3,
    max_n: int | None = None,
    top_n: int | None = None,
) -> dict:
    vocab = _vocabulario_do_mapa(session, min_n, max_n, top_n)
    alvo = vocab["posicao"].get(word)
    if alvo is None:
        raise coded(KeyError, "termNotFound", word=word)
    from iatexto.steps.model.utils import geometria

    vetores, media = _vetores_dos_vizinhos(vocab)
    no_mapa = np.zeros(len(vocab["vocab_full"]), dtype=bool)
    no_mapa[vocab["indices"]] = True
    universo = vocab["indices"] if escopo == "mapa" else np.arange(len(vocab["vocab_full"]))
    candidatos = universo[universo != alvo]
    vetor_alvo = geometria.centralizados(vetores, media, [alvo])
    similaridades = geometria.cossenos(vetores, media, vetor_alvo)[candidatos, 0]
    ordem = np.argsort(-similaridades, kind="stable")[:k]
    return {
        "word": word,
        "count": int(vocab["n"][alvo]),
        "freq": int(vocab["freq"][alvo]),
        "scope": escopo,
        "dims": int(vetores.shape[1]),
        "neighbors": [
            {
                "word": vocab["vocab_full"][i],
                "similarity": float(s),
                "freq": int(vocab["freq"][i]),
                "count": int(vocab["n"][i]),
                "in_map": bool(no_mapa[i]),
            }
            for i, s in zip(candidatos[ordem].tolist(), similaridades[ordem].tolist(), strict=True)
        ],
    }


# Termos mais extremos (10 mais altos e 10 mais baixos) em cada eixo do
# mapa semântico de palavras — para o relatório metodológico.
#
# Só lê coordenadas JÁ CACHEADAS (``word_vectors_reduzido_{2,3}d``,
# preenchidas quando a Etapa 05 gerou o mapa) — nunca aciona um fit de
# UMAP novo, ao contrário de ``extract_word_map_data``. Retorna
# ``None`` quando nenhum mapa foi gerado nesta sessão (não há o que
# reportar).
def extract_semantic_map_extremes(session: JobSession) -> dict[int, dict] | None:
    ia = _require_iatexto(session)
    emb = ia.embeddings
    if emb is None:
        return None

    bow_vocab = ia.vocabulary
    vocab_modelo = getattr(emb, "vocabulario_modelo", None)
    if vocab_modelo is not None and len(vocab_modelo) > 0:
        vocab_full = list(vocab_modelo)
    elif bow_vocab is not None and len(bow_vocab) > 0:
        vocab_full = list(bow_vocab)
    else:
        return None

    extremos_por_dim: dict[int, dict] = {}
    for dims in (2, 3):
        coords = getattr(emb, f"word_vectors_reduzido_{dims}d", None)
        if coords is None:
            continue
        coords = np.asarray(coords)
        if coords.shape[0] != len(vocab_full):
            continue
        eixos = {}
        for eixo in range(dims):
            valores = coords[:, eixo]
            ordem = np.argsort(valores)
            baixos = [(vocab_full[i], float(valores[i])) for i in ordem[:10]]
            altos = [(vocab_full[i], float(valores[i])) for i in ordem[::-1][:10]]
            eixos[eixo + 1] = {"altos": altos, "baixos": baixos}
        extremos_por_dim[dims] = eixos

    return extremos_por_dim or None


# A reducao via UMAP e custosa;
# por isso e cacheada em ``ia.embeddings.doc_vectors_reduzido_{2,3}d`` —
# so roda na primeira chamada, chamadas subsequentes com sample/width/
# height diferentes reusam os coords ja computados.
# Dados da figura UMAP 2D ou 3D (``n_dim``): projeção cacheada em disco
# (a 3D é o mesmo ``umap3d_doc.npy`` do mapa semântico 3D da Etapa 05 —
# um único fit serve às duas vistas), o balão de cada ponto (preview do
# texto cru mais a linha de metadados, montado só para os índices
# plotados) e, por tópico, as listas de palavras e metadados que o
# cliente usa para compor o hover rico do centroide. ``ids`` dá ao ponto
# a identidade que o clique usa para pedir o documento marcado. Agrupamento por
# tópico em ordem crescente; documentos na ordem do corpus — a ordem dos
# pontos num scatter de marcadores não é visual. Cores, rótulos,
# tamanhos de marcador, anotações e layout são apresentação
# (src/charts/umap.js). ``elegiveis`` (máscara por documento) restringe
# quem pode ser plotado; a amostra sai do que sobra. É a camada de documentos
# do mapa semântico dos resultados (``mapa_semantico.py``). Distinto de
# ``extract_umap`` (payload leve de outra view, com preview de 120 chars e
# amostragem por contagem).
def extract_umap_figure_data(
    session: JobSession,
    sample: float = 1.0,
    n_dim: int = 2,
    *,
    only_if_cached: bool = False,
    elegiveis: np.ndarray | None = None,
) -> dict:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    emb = ia.embeddings
    if emb is None:
        raise coded(RuntimeError, "embeddingsMissing")
    n_dim = 3 if int(n_dim) == 3 else 2
    attr_doc = f"doc_vectors_reduzido_{n_dim}d"
    if getattr(emb, attr_doc, None) is None:
        doc_vectors_orig = getattr(emb, "doc_vectors", None)
        restaurado = _try_restore_umap_nd(session, emb, n_dim)
        if only_if_cached and not restaurado:
            raise RuntimeError(f"UMAP {n_dim}D não computado nesta sessão — pulado no export.")
        if not restaurado:
            word_vectors_orig = getattr(emb, "word_vectors", None)
            if doc_vectors_orig is None:
                raise coded(RuntimeError, "docVectorsMissing")
            kwargs_umap = getattr(emb, "kwargs_umap", {}) or {}
            if word_vectors_orig is None:
                word_vectors_orig = np.empty((0, np.asarray(doc_vectors_orig).shape[1]))
            doc_red, word_red = reduce_to_n_components(
                doc_vectors_orig, word_vectors_orig, kwargs_umap, n_dim
            )
            setattr(emb, attr_doc, doc_red)
            setattr(emb, f"word_vectors_reduzido_{n_dim}d", word_red)
            _persist_umap_nd(session, n_dim, doc_red, word_red)
    coords = np.asarray(getattr(emb, attr_doc))

    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    _descartar_hover_obsoleto(session)
    chi2_obj = getattr(modelo, "chi2", None)
    variaveis_associadas = (
        {
            topico: [(var, float(chi2_val)) for var, chi2_val in lista if chi2_val > 0]
            for topico, lista in chi2_obj.variaveis_associadas.items()
        }
        if chi2_obj is not None and getattr(chi2_obj, "variaveis_associadas", None)
        else {}
    )

    topic_per_doc = np.asarray(modelo.bertopic.topics_)
    fracao = min(max(float(sample), 0.01), 1.0)

    # Amostragem por tópico — fração < 1 sorteia um subconjunto por tópico
    # (aleatório de propósito, é a semântica do controle "sample" da UI);
    # fração 1 leva todos, na ordem do corpus.
    def _indices_do_topico(topico: int) -> np.ndarray:
        s = np.where(topic_per_doc == topico)[0]
        if elegiveis is not None:
            s = s[elegiveis[s]]
        if fracao >= 1.0 or not len(s):
            return s
        size = max(1, int(len(s) * fracao))
        return np.sort(np.random.choice(s, size=size, replace=False))

    grupos = {topico: _indices_do_topico(topico) for topico in _topicos_ordenados(topic_per_doc)}
    if (topic_per_doc == -1).any():
        grupos[OUTLIER_TOPIC] = _indices_do_topico(OUTLIER_TOPIC)
    plotados = [int(i) for indices in grupos.values() for i in indices]
    hover = _dados_do_hover_umap(session, modelo, plotados)

    # ``ids`` é o índice do documento no corpus, e é o que o clique num
    # ponto devolve ao servidor para pedir o texto marcado inteiro. Sem
    # ele o ponto não tem identidade: a ordem dentro do trace é a da
    # amostragem, que muda a cada requisição. ``preview``/``meta``/
    # ``meta_hidden`` são o balão do ponto, em dados (ver
    # ``_dados_do_hover_umap``).
    def _grupo(indices) -> dict:
        ids = [int(i) for i in indices]
        grupo = {
            "ids": ids,
            "x": [float(coords[i, 0]) for i in ids],
            "y": [float(coords[i, 1]) for i in ids],
            "preview": [hover[i][0] for i in ids],
            "meta": [hover[i][1] for i in ids],
            "meta_hidden": [hover[i][2] for i in ids],
        }
        if n_dim == 3:
            grupo["z"] = [float(coords[i, 2]) for i in ids]
        return grupo

    sizes = modelo.bertopic.topic_sizes_ or {}
    topicos_iatexto = getattr(modelo, "topicos_iatexto", None) or {}
    topicos_simi = getattr(modelo, "topicos_similaridades", None) or {}
    topicos_chi2 = getattr(modelo, "topicos_chi2", None) or {}

    topics_out: list[dict] = []
    for topico, idx in grupos.items():
        if topico == OUTLIER_TOPIC:
            continue
        chi2_palavras = [word for word, _ in topicos_chi2.get(topico, [])]
        topics_out.append(
            {
                "n": topico,
                "count": int(sizes.get(topico, 0)),
                **_grupo(idx),
                "ntfidf_words": [word for word, _ in topicos_iatexto.get(topico, [])],
                "nsimi_words": [word for word, _ in topicos_simi.get(topico, [])],
                "chi2_words": chi2_palavras[:50],
                "chi2_total": len(chi2_palavras),
                "metadata": [
                    {"label": str(var), "chi2": chi2_val}
                    for var, chi2_val in variaveis_associadas.get(topico, [])
                ],
            }
        )

    return {
        "n_dim": n_dim,
        "n_docs_plotted": len(plotados),
        "outliers": _grupo(grupos.get(OUTLIER_TOPIC, [])),
        "topics": topics_out,
    }


# Termos característicos de ao menos um tópico do modelo (a união das listas
# de N-TF-IDF, N-Simi e χ²): os únicos termos que a AC e o mapa semântico dos
# resultados mostram.
def _vocabulario_do_modelo(modelo) -> set[str]:
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    vocabulario: set[str] = set()
    for idx_topico in getattr(modelo, "topicos_iatexto", None) or {}:
        vocabulario |= modelo._get_vocabulario_topico(idx_topico)[3]
    return vocabulario


# Os tópicos classificados, em ordem crescente.
def _topicos_ordenados(topic_per_doc) -> list[int]:
    return sorted(int(t) for t in set(topic_per_doc.tolist()) if int(t) != OUTLIER_TOPIC)


# Apaga o cache de hover que as versões anteriores gravaram por projeto.
# Ele guardava o corpus inteiro marcado em HTML e já não tem leitor; num
# projeto de 78 mil documentos são 5 MB parados na pasta.
def _descartar_hover_obsoleto(session) -> None:
    for nome in _UMAP_HOVER_OBSOLETOS:
        stale = _model_cache_path(session, nome)
        if stale is not None and stale.exists():
            with contextlib.suppress(OSError):
                stale.unlink()


# --------------------------------------------------------------------- #
# Etapa 08 — Série temporal de tópicos                                    #
# --------------------------------------------------------------------- #


# Lê as datas de uma coluna pelo formato pedido ou, sem ele, pelo
# detectado (catálogo fechado de ``iatexto.datas``).
# Um ``date_format`` fora do catálogo
# vem de configuração antiga e é lido como strftime estrito, sem cair em
# inferência. Devolve as datas (``NaT`` no que não leu), o formato usado
# e se ele não tem ano.
def _ler_datas_da_serie(serie: pd.Series, date_format: str | None) -> tuple[pd.Series, str | None, bool]:
    if date_format and date_format not in POR_ID:
        return _ler_strftime(serie, date_format), date_format, False
    formato = date_format or detectar_formato(serie)["formato"]
    if formato is None:
        return pd.Series(pd.NaT, index=serie.index, dtype="datetime64[us]"), None, False
    return ler_datas(serie, formato), formato, POR_ID[formato].sem_ano


# Lê por um strftime estrito, em hora local. Fusos misturados levantam
# erro no pandas mesmo com ``errors="coerce"``: aí nada é lido.
def _ler_strftime(serie: pd.Series, date_format: str) -> pd.Series:
    try:
        datas = pd.to_datetime(como_texto(serie), format=date_format, errors="coerce")
    except ValueError:
        return pd.Series(pd.NaT, index=serie.index, dtype="datetime64[us]")
    return datas.dt.tz_localize(None) if datas.dt.tz is not None else datas


# Inspeciona as colunas de metadados e devolve só as que de fato contêm
# datas: o formato detectado lê ao menos METADE dos valores não vazios.
# Cada coluna leva a detecção, que o seletor da Etapa 08 já marca.
def extract_date_columns(session: JobSession) -> list[dict]:
    ia = _require_iatexto(session)
    raw_df = ia.df
    if raw_df is None or raw_df.empty:
        return []
    out: list[dict] = []
    for col in raw_df.columns:
        if col == "Texto":
            continue
        deteccao = detectar_formato(raw_df[col])
        if deteccao["total"] and deteccao["lidos"] / deteccao["total"] >= 0.5:
            out.append(
                {
                    "name": str(col),
                    "valid_fraction": round(deteccao["lidos"] / deteccao["total"], 3),
                    "n_total": deteccao["total"],
                    "detection": deteccao,
                }
            )
    return out


# Dados da série temporal de tópicos: resolução da coluna de data,
# binning/modo categórico e os termos específicos de cada ponto, pelo χ²
# do período dentro do tópico (``_especificidades_do_topico``), ficam aqui;
# cores, nomes de trace, balão, eixos e layout são apresentação no
# frontend (src/charts/time_series.js). Devolve TODOS os tópicos ≠ -1 com
# contagem absoluta E relativa por bin — top_n/seleção/absoluto-relativo
# são recortes client-side, sem refetch. ``count``/``pct`` por tópico
# alimentam a legenda; ``x_end`` é o fim de cada intervalo de datas.
#
# A série da última configuração fica memoizada no modelo com os
# documentos de cada ponto: é o que o clique num ponto lista
# (``extract_time_series_texts``), sem refazer o binning nem o χ².
def extract_time_series_data(
    session: JobSession,
    *,
    date_column: str,
    n_bins: int | None = None,
    date_format: str | None = None,
    divisao: str | None = None,
) -> dict:
    return _serie_temporal(
        session,
        date_column=date_column,
        n_bins=n_bins,
        date_format=date_format,
        divisao=_divisao_valida(divisao),
    )["payload"]


# Cache em disco da série da última configuração: o binning e o χ² de
# todos os pontos custam segundos em corpus grande, e eram refeitos a cada
# reabertura, troca de projeto ou devolução por ociosidade.
_SERIE_TEMPORAL_CACHE = "serie_temporal.joblib"


# A série de uma configuração, da memória quando é a mesma da última
# chamada, senão do disco, senão calculada. ``pontos`` mapeia
# ``(tópico, período)`` aos documentos e às especificidades do ponto.
def _serie_temporal(session: JobSession, **cfg) -> dict:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    chave = json.dumps(cfg, sort_keys=True)
    memo = getattr(modelo, "_serie_temporal_cache", None)
    if memo is None or memo["chave"] != chave:
        impressao = _impressao_da_serie(session, modelo, chave, cfg["date_column"])
        guardada = _read_model_cache(session, _SERIE_TEMPORAL_CACHE, impressao)
        if guardada is None:
            payload, pontos = _calcular_serie_temporal(session, **cfg)
            guardada = {"payload": payload, "pontos": pontos}
            _write_model_cache(session, _SERIE_TEMPORAL_CACHE, impressao, guardada)
        memo = {"chave": chave, **guardada}
        modelo._serie_temporal_cache = memo
    return memo


# Versão do cálculo da série, na impressão do cache em disco: muda quando a
# leitura das datas ou o agrupamento mudam, para a série guardada não
# sobreviver a eles.
_VERSAO_DA_SERIE = 5


# Tudo de que a série depende: a configuração, o modelo (atribuição,
# corpus, metadados), quantos termos vão ao balão, os valores da coluna de
# data e o documento de origem de cada linha — a coluna pode vir de fora
# dos metadados, e a impressão do modelo não a veria mudar.
def _impressao_da_serie(session, modelo, chave: str, date_column: str) -> str:
    h = hashlib.sha1(f"{chave}|{impressao_do_modelo(modelo)}".encode())
    h.update(f"{getattr(modelo, 'top_n_words', None)}|{_VERSAO_DA_SERIE}".encode())
    fonte = _fonte_das_datas(session, date_column)
    h.update(pd.util.hash_pandas_object(fonte.astype(str), index=False).to_numpy().tobytes())
    indice = _df_documentos_do_modelo(modelo).get("Índice")
    if indice is not None:
        h.update(np.asarray(indice, dtype=np.int64).tobytes())
    return h.hexdigest()


# Série de onde saem as datas: a tabela bruta, a série temporal do
# contexto ou os metadados, nessa ordem.
def _fonte_das_datas(session: JobSession, date_column: str):
    ia = _require_iatexto(session)
    raw_df = ia.df
    orch_ts = ia.orchestrator
    metadados_df = orch_ts.context.get("metadados") if orch_ts is not None else None
    if raw_df is not None and date_column in raw_df.columns:
        return raw_df[date_column]
    if session.temporal_series is not None and len(session.temporal_series) > 0:
        return session.temporal_series
    if metadados_df is not None and date_column in metadados_df.columns:
        return metadados_df[date_column]
    raise KeyError(
        f"Date column {date_column!r} not found in raw_df, temporal_series, or metadados_df."
    )


# Calcula a série do zero. Devolve o payload da rota e os pontos. Dois
# modos: datas (pelo formato pedido ou detectado) e ordinal (números em
# ordem numérica). Não há série por rótulos de texto: a ordem alfabética
# pode trocar a ordem real dos períodos. ``fora`` conta os documentos que
# não entraram: sem valor, ou com valor que o formato não lê.
def _calcular_serie_temporal(
    session: JobSession,
    *,
    date_column: str,
    n_bins: int | None = None,
    date_format: str | None = None,
    divisao: str | None = None,
) -> tuple[dict, dict]:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    bertopic = getattr(modelo, "bertopic", None)
    if bertopic is None:
        raise RuntimeError("BERTopic instance missing; cannot build time series.")
    docs = list(modelo.iatexto.corpus.processado)
    if not docs:
        raise coded(RuntimeError, "processedCorpusEmpty")
    valores = _valores_por_documento(modelo, _fonte_das_datas(session, date_column), len(docs))
    serie = {"unidade": None, "formato": None, "sem_ano": False, "rotulos": None}
    por_quantidade = bool(n_bins) and divisao == _POR_QUANTIDADE
    if date_format == _ORDINAL:
        df_over_time, fora, rotulos = _serie_ordinal(
            bertopic, docs, valores, date_column, n_bins, por_quantidade
        )
        serie.update(formato=_ORDINAL, rotulos=rotulos)
    else:
        df_over_time, fora, extra = _serie_por_datas(
            bertopic, docs, valores, date_column, n_bins, date_format, por_quantidade
        )
        serie.update(extra)
    topics_out, pontos = _tracos_da_serie(modelo, df_over_time, serie["rotulos"])
    payload = {
        "mode": "date" if serie["rotulos"] is None else "ordinal",
        "topics": topics_out,
        "unidade": serie["unidade"],
        "formato": serie["formato"],
        "sem_ano": serie["sem_ano"],
        "fora": int(fora),
        "periodos": None if serie["rotulos"] is None else list(serie["rotulos"].values()),
        "divisao": _POR_QUANTIDADE if por_quantidade else None,
        "intervalos": int(df_over_time["Timestamp"].nunique()) if por_quantidade else None,
    }
    return payload, pontos


# Opção do seletor que trata a coluna como números em ordem numérica.
_ORDINAL = "ordinal"

# Divisão dos intervalos pela quantidade de documentos; a outra, a
# padrão, divide o trecho coberto pelos valores em partes de mesma largura.
_POR_QUANTIDADE = "documentos"


# A divisão pedida, reduzida às que o cálculo conhece: por quantidade de
# documentos ou ``None`` (mesma largura).
def _divisao_valida(divisao: str | None) -> str | None:
    return _POR_QUANTIDADE if divisao == _POR_QUANTIDADE else None


# Junta valores ordenados em até ``n`` grupos com quantidades parecidas de
# documentos, sem separar documentos do mesmo valor. Cada valor vai ao
# grupo onde cai o meio da sua faixa na contagem acumulada; um valor que
# sozinho passa da cota pula grupos, e a série fica com menos intervalos
# que o pedido. Devolve o número do grupo de cada valor, em ordem.
def _grupos_por_quantidade(contagens: list[int], n: int) -> list[int]:
    total = sum(contagens)
    acumulado = 0
    grupos = []
    for c in contagens:
        grupos.append(min(int((acumulado + c / 2) * n / total), n - 1))
        acumulado += c
    return grupos


# O valor da coluna de data de cada documento, pela linha de origem
# (``Índice``) em ``df_documentos``.
def _valores_por_documento(modelo, fonte: pd.Series, n_docs: int) -> pd.Series:
    df_documentos = _df_documentos_do_modelo(modelo)
    if df_documentos is None or df_documentos.empty:
        raise coded(RuntimeError, "processedCorpusMissing")
    if "Índice" not in df_documentos.columns:
        raise RuntimeError("df_documentos has no 'Índice' column — cannot align timestamps.")
    indices = df_documentos["Índice"].to_numpy(dtype=np.int64)[:n_docs]
    return fonte.iloc[indices].reset_index(drop=True)


# Série ordinal: números em ordem numérica, e o que não é número fica fora.
# Com ``n_bins`` (> 0), os valores se juntam em intervalos de mesma
# largura ou, com ``por_quantidade``, de quantidades parecidas de
# documentos; sem ele, um ponto por valor. Os períodos vão ao
# ``custom_topics_over_time`` como posições na ordem, e voltam a rótulo só
# nos traços, depois de ordenados. Devolve a tabela, quantos ficaram fora
# e os rótulos por posição.
def _serie_ordinal(bertopic, docs, valores, date_column, n_bins=None, por_quantidade=False):
    numeros = ler_ordinal(valores)
    texto = numeros.map(_rotulo_ordinal).where(numeros.notna())
    chaves = sorted(set(numeros.dropna().tolist()))
    ordem = [_rotulo_ordinal(v) for v in chaves]
    if n_bins and por_quantidade:
        contagens = numeros.value_counts()
        grupos = _grupos_por_quantidade([int(contagens[c]) for c in chaves], int(n_bins))
        grupo_de, ordem = _rotular_grupos(ordem, grupos)
        texto = texto.map(grupo_de)
    elif n_bins:
        grupo_de, ordem = _intervalos_de_rotulos(ordem, chaves, int(n_bins))
        texto = texto.map(grupo_de)
    com_valor = np.flatnonzero(texto.notna().to_numpy()).tolist()
    if not com_valor:
        raise coded(RuntimeError, "timeSeriesNoValues", column=date_column)
    posicao = {rotulo: i for i, rotulo in enumerate(ordem)}
    try:
        df_over_time = bertopic.custom_topics_over_time(
            [docs[i] for i in com_valor],
            [posicao[texto.iloc[i]] for i in com_valor],
            nr_bins=None,
            doc_indices=com_valor,
        )
    except (ValueError, TypeError, KeyError) as exc:
        raise coded(RuntimeError, "timeSeriesOrdinalFailed", column=date_column, error=exc) from exc
    return df_over_time, len(docs) - len(com_valor), dict(enumerate(ordem))


# Junta os valores ordenados em até ``n`` intervalos de mesma largura, a
# dos números (1-10, 11-20...). Intervalo vazio some. Devolve o intervalo
# de cada rótulo e os intervalos em ordem (``_rotular_grupos``).
def _intervalos_de_rotulos(ordem, chaves, n) -> tuple[dict, list]:
    menor, maior = chaves[0], chaves[-1]
    largura = (maior - menor) / n if maior > menor else 1
    return _rotular_grupos(ordem, [min(int((c - menor) / largura), n - 1) for c in chaves])


# Rótulos dos grupos de valores ordenados: "primeiro – último" dos valores
# que o grupo tem, ou só o valor, se tem um. Devolve o grupo de cada
# rótulo e os grupos em ordem.
def _rotular_grupos(ordem, indices) -> tuple[dict, list]:
    grupos: dict[int, list[str]] = {}
    for rotulo, g in zip(ordem, indices, strict=True):
        grupos.setdefault(g, []).append(rotulo)
    rotulos = {g: m[0] if len(m) == 1 else f"{m[0]} – {m[-1]}" for g, m in grupos.items()}
    grupo_de = {r: rotulos[g] for g, membros in grupos.items() for r in membros}
    return grupo_de, [rotulos[g] for g in sorted(grupos)]


# Um número da série ordinal como rótulo: inteiro sem ``.0``.
def _rotulo_ordinal(v: float) -> str:
    return str(int(v)) if float(v).is_integer() else str(v)


# Série por datas. Com ``por_quantidade``, os intervalos juntam datas
# inteiras em grupos de quantidades parecidas de documentos
# (``_datas_por_quantidade``). Devolve a tabela, quantos ficaram fora e o
# que o payload diz da leitura: unidade de calendário, formato e falta de
# ano.
def _serie_por_datas(
    bertopic, docs, valores, date_column, n_bins, date_format, por_quantidade=False
):
    datas, formato, sem_ano = _ler_datas_da_serie(valores, date_format)
    if int(datas.notna().sum()) == 0:
        raise coded(RuntimeError, "timeSeriesNoDates", column=date_column)
    fora = int(datas.isna().sum())
    if fora:
        project_log.registrar_evento(
            "results.time_series_undated", "warn", etapa="model", column=date_column, n=fora
        )
    datados = np.flatnonzero(datas.notna().to_numpy()).tolist()
    lista = datas.iloc[datados].tolist()
    unidade = _unidade_de_calendario(lista) if n_bins is None else None
    inicio_de, fim_de = _datas_por_quantidade(lista, int(n_bins)) if por_quantidade else ({}, {})
    try:
        df_over_time = bertopic.custom_topics_over_time(
            [docs[i] for i in datados],
            [inicio_de[d] for d in lista] if por_quantidade else lista,
            nr_bins=None if n_bins is None or por_quantidade else int(n_bins),
            doc_indices=datados,
            periodo=_FREQUENCIA_DA_UNIDADE.get(unidade),
        )
    except (ValueError, TypeError, KeyError) as exc:
        raise coded(
            RuntimeError, "timeSeriesFailed", column=date_column, format=date_format, error=exc
        ) from exc
    if por_quantidade:
        df_over_time["TimestampEnd"] = df_over_time["Timestamp"].map(fim_de)
    elif n_bins:
        df_over_time = _intervalos_em_dias(df_over_time, lista)
    return df_over_time, fora, {"unidade": unidade, "formato": formato, "sem_ano": sem_ano}


# Intervalos com quantidades parecidas de documentos sobre as datas: cada
# data inteira vai a um grupo (``_grupos_por_quantidade``), e o grupo vai
# da primeira à última data que tem. Devolve, por data, o início do seu
# grupo, e, por início, o fim (nulo no grupo de uma data só).
def _datas_por_quantidade(datas: list, n: int) -> tuple[dict, dict]:
    contagens = pd.Series(datas).value_counts().sort_index()
    grupos = _grupos_por_quantidade(contagens.tolist(), n)
    membros: dict[int, list] = {}
    for data, g in zip(contagens.index, grupos, strict=True):
        membros.setdefault(g, []).append(data)
    inicio_de = {d: m[0] for m in membros.values() for d in m}
    fim_de = {m[0]: (m[-1] if len(m) > 1 else None) for m in membros.values()}
    return inicio_de, fim_de


# Intervalos manuais sobre datas sem hora (todas à meia-noite). O
# ``pd.cut`` devolve intervalos (início, fim] de mesma duração, com bordas
# no meio do dia e o primeiro alargado em 0,1%: o rótulo mostrava o dia de
# cada borda, e o fim de um intervalo repetia no início do seguinte. Aqui
# o intervalo vira os dias que ele contém: do dia seguinte ao do início
# até o dia do fim (17/08 – 28/08, 29/08 – 08/09). Com hora nas datas, as
# bordas ficam como estão: lá um dia pode mesmo se dividir entre dois.
def _intervalos_em_dias(df_over_time: pd.DataFrame, datas: list) -> pd.DataFrame:
    serie = pd.Series(datas)
    if serie.empty or not bool((serie == serie.dt.normalize()).all()):
        return df_over_time
    df = df_over_time.copy()
    df["Timestamp"] = pd.to_datetime(df["Timestamp"]).dt.floor("D") + pd.Timedelta(days=1)
    df["TimestampEnd"] = pd.to_datetime(df["TimestampEnd"]).dt.floor("D")
    return df


# Os traços da série, um por tópico classificado, e os pontos (documentos
# e especificidades de cada período). ``rotulos`` traduz as posições da
# série por rótulos; nas datas, o período vai em ISO.
def _tracos_da_serie(modelo, df_over_time, rotulos):
    bertopic = modelo.bertopic
    sizes = getattr(bertopic, "topic_sizes_", {}) or {}
    pct_mapper = getattr(modelo, "topico_porcentagem_mapper", {}) or {}
    data = df_over_time.loc[df_over_time.Topic != -1, :].sort_values(["Topic", "Timestamp"])
    periodo = _periodo_da_serie if rotulos is None else rotulos.__getitem__
    topics_out: list[dict] = []
    pontos: dict[tuple[int, str], tuple[list[int], dict]] = {}
    top_n = int(getattr(modelo, "top_n_words", None) or 10)
    for topic in data.Topic.unique():
        trace = data.loc[data.Topic == topic, :]
        xs = [periodo(v) for v in trace.Timestamp.tolist()]
        ids_por_ponto = trace.IDs.tolist()
        especificas = _especificidades_do_topico(modelo, int(topic), ids_por_ponto)
        for x, ids, esp in zip(xs, ids_por_ponto, especificas, strict=True):
            pontos[(int(topic), x)] = (ids, esp)
        topics_out.append(
            {
                "n": int(topic),
                "count": int(sizes.get(int(topic), 0)),
                "pct": float(pct_mapper.get(int(topic), 0)),
                "x": xs,
                "x_end": [
                    None if v is None or pd.isna(v) else _periodo_da_serie(v)
                    for v in trace.TimestampEnd.tolist()
                ],
                "freq": [int(v) for v in trace.Frequency.tolist()],
                "freq_total": [int(v) for v in trace.FreqTotal.tolist()],
                "freq_relativa": [float(v) for v in trace.FreqRelativa.tolist()],
                "over": [_termos_do_balao(e["sobre"], top_n) for e in especificas],
                "under": [_termos_do_balao(e["sub"], top_n) for e in especificas],
            }
        )
    return topics_out, pontos


# Unidade de calendário do modo Automático da série, pelo intervalo
# coberto pelas datas: até 2 meses, dia; até 1 ano, semana; até 5 anos,
# mês; até 20 anos, trimestre; acima, ano.
def _unidade_de_calendario(datas) -> str:
    dias = (max(datas) - min(datas)).days if datas else 0
    for unidade, teto in _TETO_DA_UNIDADE_EM_DIAS:
        if dias <= teto:
            return unidade
    return "ano"


_TETO_DA_UNIDADE_EM_DIAS = (("dia", 62), ("semana", 366), ("mes", 5 * 366), ("trimestre", 20 * 366))
_FREQUENCIA_DA_UNIDADE = {"dia": "D", "semana": "W", "mes": "M", "trimestre": "Q", "ano": "Y"}


# Especificidades de cada ponto de um tópico: a parte são os
# documentos do ponto, a referência é o tópico INTEIRO, inclusive os
# documentos sem data ou sem categoria, que contam como fora do período.
# Tudo em lote: as linhas do tópico são recortadas uma vez, as contagens de
# todos os pontos saem de um produto esparso (pontos × documentos do
# tópico), que segue esparso até o recorte das colunas testadas, e o χ² de
# cada bloco de pontos é uma tabela só. Chamar a versão de uma parte por
# ponto custaria ~3 s em 100 mil documentos e 2 mil pontos.
def _especificidades_do_topico(modelo, topic_n: int, ids_por_ponto) -> list[dict]:
    from iatexto.steps.model.utils.chi2 import especificidades_das_partes, linhas_por_bloco

    bow = modelo.iatexto.bow
    referencia = np.unique(np.asarray(modelo._get_indices_textos_no_topico(topic_n), dtype=np.int64))
    linhas_do_topico = sparse.csr_matrix(bow.ohe_vectors)[referencia]
    contagem_referencia = np.ravel(linhas_do_topico.sum(axis=0)).astype(np.int64)
    indicadora = _pontos_por_documento(ids_por_ponto, referencia)
    tamanhos = np.ravel(indicadora.sum(axis=1)).astype(np.int64)
    bloco = linhas_por_bloco(contagem_referencia)
    saida: list[dict] = []
    for inicio in range(0, len(ids_por_ponto), bloco):
        fatia = slice(inicio, inicio + bloco)
        contagens = indicadora[fatia] @ linhas_do_topico
        saida.extend(
            especificidades_das_partes(
                contagens, tamanhos[fatia], contagem_referencia, referencia.size, bow.vocabulario
            )
        )
    return saida


# Matriz esparsa pontos × documentos da referência (ordenada), com 1 onde o
# documento está no ponto. Documento fora da referência não entra.
def _pontos_por_documento(ids_por_ponto, referencia):
    linhas, colunas = [], []
    for i, ids in enumerate(ids_por_ponto):
        ids = np.asarray(ids, dtype=np.int64)
        posicoes = np.clip(np.searchsorted(referencia, ids), 0, max(referencia.size - 1, 0))
        dentro = posicoes[referencia[posicoes] == ids] if referencia.size else posicoes[:0]
        linhas.append(np.full(dentro.size, i))
        colunas.append(dentro)
    linhas = np.concatenate(linhas) if linhas else np.array([], dtype=np.int64)
    colunas = np.concatenate(colunas) if colunas else np.array([], dtype=np.int64)
    return sparse.csr_matrix(
        (np.ones(linhas.size, dtype=np.int32), (linhas, colunas)),
        shape=(len(ids_por_ponto), referencia.size),
    )


# Os primeiros ``top_n`` termos de uma lista de especificidades, só com o
# que o balão mostra: o termo e a marca de significância.
def _termos_do_balao(lista: list[dict], top_n: int) -> list[dict]:
    return [{"term": t["term"], "sig": t["sig"]} for t in lista[:top_n]]


# Um período da série como o eixo x o recebe: data em ISO, categoria crua.
def _periodo_da_serie(valor) -> str:
    return valor.isoformat() if isinstance(valor, pd.Timestamp) else str(valor)


# Documentos de um tópico num período da série temporal — o clique num
# ponto. Os documentos são os que a série contou ali (memoizados por
# ``_serie_temporal``, ou recalculados com a mesma configuração), na ordem
# do Escore do tópico e com as marcas de qualquer modal de tópico.
# ``term`` restringe aos documentos do período que têm aquele termo (o
# chip de especificidade ativo).
def extract_time_series_texts(
    session: JobSession,
    topic_n: int,
    period: str,
    *,
    date_column: str,
    n_bins: int | None = None,
    date_format: str | None = None,
    divisao: str | None = None,
    term: str | None = None,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
) -> HighlightedTextsResult:
    serie = _serie_temporal(
        session,
        date_column=date_column,
        n_bins=n_bins,
        date_format=date_format,
        divisao=_divisao_valida(divisao),
    )
    ids, _ = serie["pontos"].get((topic_n, period), ([], None))
    prep, label, color = _topic_text_context(session, topic_n, search)
    if prep is None or not ids:
        return _resultado_vazio(topic_n, label, color, offset)
    modelo, reader, ordered, ctx = prep
    ctx, restrict = _aplicar_chip(session, modelo, ctx, term, set(ids))
    key = ("time_series", topic_n, serie["chave"], period, term, ctx.search_lower)
    matches = text_matcher(reader, None, ctx.search_lower)
    return _janela(
        (modelo, reader, ordered, ctx), key, matches, topic_n, label, color, offset, limit, restrict
    )


# O chip de especificidade ativo: restringe aos documentos com o
# termo e o realça como termo procurado. O mapper do tópico só tem o
# vocabulário característico, e o termo específico nem sempre está nele:
# entra o mapper inteiro do corpus, que só acrescenta formas e não muda as
# outras marcas. Sem ``term``, devolve tudo como veio.
def _aplicar_chip(session, modelo, ctx: SpanContext, term: str | None, restrict):
    if not term:
        return ctx, restrict
    mapper = getattr(modelo.iatexto.corpus, "tokens_mapper", None) or ctx.dict_palavra_token
    ctx = replace(ctx, dict_palavra_token=mapper, termo_filtrado=term)
    return ctx, _interseccao(restrict, _docs_com_token(session, modelo, term) or set())


# Os termos específicos de um ponto da série, para os chips do modal: os
# sobrerrepresentados no período diante do tópico, pelo χ², com n e N para
# o balão de cada chip. Os sub-representados ficam no balão do ponto.
def extract_time_series_terms(
    session: JobSession,
    topic_n: int,
    period: str,
    *,
    date_column: str,
    n_bins: int | None = None,
    date_format: str | None = None,
    divisao: str | None = None,
) -> dict:
    serie = _serie_temporal(
        session,
        date_column=date_column,
        n_bins=n_bins,
        date_format=date_format,
        divisao=_divisao_valida(divisao),
    )
    _, esp = serie["pontos"].get((topic_n, period), ([], None))
    return _resultado_de_especificidades(esp)


# Payload comum das especificidades (``SpecificitiesResult``): tamanhos da
# parte e da referência e os sobrerrepresentados. Sem conjunto, tudo zero.
def _resultado_de_especificidades(esp: dict | None) -> dict:
    if esp is None:
        return {"part": 0, "reference": 0, "terms": [], "under": []}
    return {
        "part": esp["parte"],
        "reference": esp["referencia"],
        "terms": esp["sobre"],
        "under": esp["sub"],
    }


# Especificidades dos documentos com um termo: a parte são os
# documentos com o termo dentro do tópico, ou do corpus inteiro com
# ``topic_n`` nulo; o próprio termo sai da lista. Termo fora do BoW não
# tem conjunto.
def extract_word_specificities(session: JobSession, topic_n: int | None, word: str) -> dict:
    modelo = _modelo_pronto(session)
    token = _token_do_termo(modelo, word, _caixa_preservada(session))
    docs = _docs_com_token(session, modelo, token)
    if docs is None:
        return _resultado_de_especificidades(None)
    return _especificidades_do_conjunto(modelo, docs, topic_n, excluir=(token,))


# Especificidades dos documentos com uma categoria de variável, no tópico ou
# no corpus. Documento sem valor na variável não tem a categoria e fica na
# não-parte.
def extract_metadata_specificities(session: JobSession, topic_n: int | None, value: str) -> dict:
    modelo = _modelo_pronto(session)
    docs = _docs_da_categoria(modelo, value, modelo.iatexto.bow.ohe_vectors.shape[0])
    return _especificidades_do_conjunto(modelo, docs, topic_n)


# Documentos de uma categoria por um índice categoria → documentos, montado
# uma vez por modelo a partir da linha de metadados de cada documento.
# Varrer os metadados a cada aba aberta custava ~40 ms em 100 mil
# documentos e ~100 ms em 300 mil.
def _docs_da_categoria(modelo, value: str, n_docs: int) -> list[int]:
    indice = getattr(modelo, "_docs_por_categoria_cache", None)
    if indice is None:
        indice = {}
        for i, valores in enumerate(_metadados_docs(modelo, n_docs)):
            for v in {str(v) for v in valores}:
                indice.setdefault(v, []).append(i)
        modelo._docs_por_categoria_cache = indice
    return indice.get(value, [])


# O modelo da sessão, ou o erro de modelo ausente.
def _modelo_pronto(session: JobSession):
    modelo = _require_iatexto(session).modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    return modelo


# χ² de um conjunto de documentos dentro da referência: os documentos do
# tópico ou, com ``topic_n`` nulo, o corpus inteiro, INCLUINDO os não
# classificados (a mesma base que a aba Corpus geral lista).
def _especificidades_do_conjunto(modelo, docs, topic_n: int | None, excluir=()) -> dict:
    from iatexto.steps.model.utils.chi2 import especificidades

    bow = modelo.iatexto.bow
    referencia = None if topic_n is None else modelo._get_indices_textos_no_topico(int(topic_n))
    esp = especificidades(
        bow.ohe_vectors, sorted(docs), referencia, bow.vocabulario, excluir=excluir
    )
    return _resultado_de_especificidades(esp)


# --------------------------------------------------------------------- #
# Etapa 08 — AFC (Análise de Correspondências)                            #
# --------------------------------------------------------------------- #


# Resumo da AC para o relatório metodológico: presença mínima do termo,
# termos ativos, categorias suplementares, % da inércia por eixo e os dez
# termos mais altos e mais baixos de cada eixo (D1 a D3; o 3D usa os mesmos
# eixos do plano). Só lê o fit JÁ calculado, o da memória (com a presença
# mínima que a Etapa 08 usou por último) ou o do disco com a presença
# padrão; sem fit, devolve ``None`` e o relatório omite o apêndice.
def extract_afc_summary(session: JobSession) -> dict | None:
    from iatexto.steps.model.utils.afc import MIN_OCORRENCIAS_MODALIDADE

    modelo = _require_iatexto(session).modelo
    if modelo is None:
        return None
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    ultimo = next(reversed(getattr(modelo, "_afc_cache", None) or {}), "")
    prefixo = f"{_model_fingerprint(modelo)}|mpp="
    minimo = None
    if ultimo.startswith(prefixo):
        sufixo = ultimo.removeprefix(prefixo)
        minimo = int(sufixo) if sufixo.isdigit() else None
    try:
        afc = _get_afc(session, modelo, minimo, only_if_cached=True)
    except RuntimeError:
        return None
    ca, X = afc.ac_prince, afc.dtm_agrupado
    eig = ca._eigenvalues_summary
    inercia = [float(eig.iloc[i]["% of variance"]) for i in range(min(3, eig.shape[0]))] if eig is not None else []
    coords = ca.column_coordinates(X.iloc[:, afc.idx_cols_vocabulario]) if afc.idx_cols_vocabulario else None
    eixos = {}
    if coords is not None and not coords.empty:
        for eixo in range(min(len(inercia), coords.shape[1])):
            valores = coords.iloc[:, eixo].sort_values()
            eixos[eixo + 1] = {
                "altos": [(str(p), float(v)) for p, v in valores[::-1][:10].items()],
                "baixos": [(str(p), float(v)) for p, v in valores[:10].items()],
            }
    return {
        "min_presenca": afc.min_presenca_palavra,
        "min_categoria": MIN_OCORRENCIAS_MODALIDADE,
        "n_ativos": len(afc.idx_cols_vocabulario),
        "n_suplementares": len(afc.idx_cols_metadados),
        "inercia": inercia,
        "eixos": eixos,
    }


# Dados da figura AFC: reusa o fit cacheado (``_get_afc``) e delega a
# seleção/coordenadas a ``AFC_IATexto.dados_figura``; a figura é montada
# no frontend (src/charts/afc.js). Dos parâmetros, só
# ``min_presenca_palavra`` refaz o cálculo (decide quais palavras são
# colunas ativas da CA); os demais recortam coordenadas já calculadas.
# Além dos campos de ``AFCConfig``, aceita ``n_dim`` (plano D1×D2 ou espaço
# D1×D2×D3) e os três ``top_n_*``. A figura mostra só os termos
# característicos de algum tópico, como as redes de palavras: o ajuste usa
# todo o vocabulário ativo.
def extract_afc_figure_data(
    session: JobSession,
    exibir_topicos: bool = True,
    exibir_palavras: bool = True,
    exibir_metadados: bool = False,
    metadados_selecionados: list[str] | None = None,
    reduzir_extremos: bool = False,
    categorias_excluidas: list[str] | None = None,
    n_dim: int = 2,
    min_presenca_palavra: int | None = None,
    top_n_cont_topicos: int = 0,
    top_n_cont_palavras: int = 0,
    top_n_cont_metadados: int = 0,
    *,
    only_if_cached: bool = False,
) -> dict:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    afc = _get_afc(session, modelo, min_presenca_palavra, only_if_cached=only_if_cached)

    return afc.dados_figura(
        exibir_topicos=exibir_topicos,
        exibir_palavras=exibir_palavras,
        exibir_metadados=exibir_metadados,
        metadados_selecionados=_resolver_metadados_selecionados(session, metadados_selecionados)
        or None,
        categorias_excluidas=categorias_excluidas or None,
        reduzir_extremos=reduzir_extremos,
        vocabulario_modelo=_vocabulario_do_modelo(modelo),
        n_dim=n_dim,
        top_n_cont_topicos=top_n_cont_topicos,
        top_n_cont_palavras=top_n_cont_palavras,
        top_n_cont_metadados=top_n_cont_metadados,
    )


# --------------------------------------------------------------------- #
# Etapa 08 — Dendrogram                                                   #
# --------------------------------------------------------------------- #

_PRE_FUSION_DATA = "dendrograma_pre_fusao_dados.json"
_PRE_FUSION_DATA_CHD = "dendrograma_pre_fusao_chd_dados.json"


# Caminho do payload de DADOS do dendrograma pré-fusão, congelado no
# instante da fusão. A árvore da CHD, quando o método foi a CHD e ela
# representava os tópicos de antes da fusão, tem arquivo próprio.
def _pre_fusion_data_path(session, arvore: str = "similaridade") -> Path | None:
    folder = session.retratos_folder
    if not folder:
        return None
    return Path(folder) / (_PRE_FUSION_DATA_CHD if arvore == "chd" else _PRE_FUSION_DATA)


# Existem dados pré-fusão para servir? Nem toda análise tem: sem fusão de
# tópicos não há "antes", e isso é estado normal, não falha. Quem monta o
# pacote de resultados pergunta ANTES de pedir, para não gravar um aviso
# de "item pulado" no log a cada export de projeto que nunca fundiu nada.
# O endpoint segue pedindo direto: lá o 404 é a resposta certa.
def has_pre_fusion_data(session: JobSession) -> bool:
    path = _pre_fusion_data_path(session)
    return path is not None and path.exists()


# Grava o payload congelado. No-op silencioso em caso de erro — o
# dendrograma pré-fusão é um extra, não pode derrubar a fusão.
def _write_pre_fusion_data(session, dados: dict, arvore: str = "similaridade") -> None:
    path = _pre_fusion_data_path(session, arvore)
    if path is None:
        return
    try:
        _atomic_write_json(path, dados, indent=None)
    except OSError as exc:
        from iatexto._logging import get_logger

        get_logger(__name__).warning("Pre-fusion dendrogram data persist failed: %s", exc)


# Dados da figura do dendrograma pré-fusão — lê o payload congelado na
# fusão e reaplica os rótulos pré-fusão CORRENTES (editáveis na Etapa
# 07) de forma estruturada: nas folhas pelo id do tópico, e nos textos
# de hover dos links por substituição de rótulo de exibição — sem regex,
# sem renumeração (o payload já nasce com números de exibição). Cada folha
# leva também o ``destino``, o tópico atual que recebeu os documentos
# dela: é o que pinta a barra da folha com a cor do tópico final. E leva
# ``destinos``, a partilha inteira, que o modal do tópico inicial mostra.
#
# ``arvore="chd"`` lê a árvore da CHD congelada na fusão; sem ela, vale a
# de similaridade. Com a CHD, o payload diz se essa árvore existe
# (``arvore_chd_disponivel``).
#
# O arquivo só vale com a fusão de pé no modelo vivo: um payload que sobrou
# de outro modelo descreveria um "antes" que este nunca teve. A sondagem
# ``has_pre_fusion_data`` fica só no arquivo, de propósito; é aqui que a
# sobra é recusada.
def extract_dendrogram_pre_fusion_figure_data(
    session: JobSession, arvore: str = "similaridade"
) -> dict:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    path = _pre_fusion_data_path(session, arvore)
    if arvore == "chd" and (path is None or not path.exists()):
        path = _pre_fusion_data_path(session)
    if path is None or not path.exists() or not getattr(modelo, "fusao_realizada", False):
        raise RuntimeError("No pre-fusion snapshot — topic fusion has not run.")
    dados = json.loads(path.read_text(encoding="utf-8"))
    if getattr(modelo, "chd", None) is not None:
        caminho_chd = _pre_fusion_data_path(session, "chd")
        dados["arvore_chd_disponivel"] = caminho_chd is not None and caminho_chd.exists()

    base = list(getattr(modelo, "rotulos_pre_fusao_base", None) or [])
    atual = list(_rotulos_pre_fusao_exibidos(modelo))
    rotulo_por_topico = _rotulos_por_numero(atual)
    trocas_display: dict[str, str] = {}
    for antigo, novo in zip(base, atual, strict=False):
        if antigo != novo:
            trocas_display[com_prefixo_de_exibicao(antigo)] = com_prefixo_de_exibicao(novo)

    destinos = _destinos_pre_fusao(modelo)
    partilha = _partilha_pre_fusao(modelo)
    for leaf in dados.get("leaves", []):
        rotulo = rotulo_por_topico.get(int(leaf["n"]))
        if rotulo and rotulo not in ("nan", ""):
            leaf["label"] = rotulo
        leaf["destino"] = destinos.get(int(leaf["n"]))
        leaf["destinos"] = [
            {"n": int(d), "docs": int(c)} for d, c in partilha.get(int(leaf["n"]), [])
        ]
    if trocas_display:
        for link in dados.get("links", []):
            textos = link.get("text")
            if isinstance(textos, list):
                link["text"] = [
                    trocas_display.get(v, v) if isinstance(v, str) else v for v in textos
                ]
    return dados


# Texto de cada rótulo "N - texto" de uma lista, pelo número N do tópico.
#
# A lista pré-fusão foi montada com o deslocamento dos outliers do modelo
# de ANTES da fusão; indexá-la com o ``_outliers`` do modelo atual trocava
# os rótulos das folhas quando uma exclusão (que cria o -1) ou uma redução
# que realoca todos os outliers (que o apaga) vinha depois da fusão.
def _rotulos_por_numero(rotulos: list) -> dict[int, str]:
    por_numero: dict[int, str] = {}
    for rotulo in rotulos:
        numero, _, texto = str(rotulo).partition(" - ")
        try:
            por_numero[int(numero.strip())] = texto
        except ValueError:
            continue
    return por_numero


# Dados da figura do dendrograma FINAL: linkage UPGMA + hierarquia +
# posições dos segmentos via ``CustomBERTopic.dados_dendrograma``. A figura é montada no frontend
# (src/charts/dendrogram.js); largura/ticks/barras são apresentação.
#
# ``arvore="chd"`` desenha a árvore das divisões da CHD (todas as folhas,
# ``top_n`` não se aplica). Se o método não foi a CHD ou a árvore deixou de
# representar os tópicos, vale a de similaridade; ``arvore`` no
# payload diz qual veio. Com a CHD, o payload diz também se a árvore dela
# está disponível.
def extract_dendrogram_figure_data(
    session: JobSession, top_n: int | None = None, arvore: str = "similaridade"
) -> dict:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    _exigir_dois_topicos(modelo)
    if arvore == "chd" and _arvore_chd_do_modelo(modelo) is None:
        arvore = "similaridade"
    cache = modelo.__dict__.setdefault("_dendrograma_cache", {})
    chave = ("chd", None) if arvore == "chd" else top_n
    if chave not in cache:
        cache[chave] = (
            _calcular_dendrograma_chd(modelo) if arvore == "chd" else _calcular_dendrograma(modelo, top_n)
        )
    dados = dict(cache[chave])
    if getattr(modelo, "chd", None) is not None:
        dados["arvore_chd_disponivel"] = _arvore_chd_do_modelo(modelo) is not None
    return dados


# Um dendrograma precisa de ao menos dois tópicos classificados; com um só
# (comum na CHD de corpus pequeno com o mínimo automático), o linkage falha.
def _exigir_dois_topicos(modelo) -> None:
    topicos = {int(t) for t in np.asarray(modelo.topicos_lista).tolist() if t != -1}
    if len(topicos) < 2:
        raise coded(RuntimeError, "dendrogramFewTopics", count=len(topicos))


# Árvore da CHD sobre os tópicos atuais do modelo, ou None (método não foi
# a CHD, ou a árvore deixou de representar os tópicos).
def _arvore_chd_do_modelo(modelo):
    from iatexto.steps.model.utils.chd_arvore import arvore_chd

    res = getattr(modelo, "chd", None)
    if res is None:
        return None
    topicos = np.asarray(modelo.topicos_lista)
    n_topicos = len({int(t) for t in topicos.tolist() if t != -1})
    return arvore_chd(res, topicos, n_topicos)


# Dendrograma da árvore da CHD: o mesmo desenho do de similaridade, com a
# linkage das divisões (altura = ordem da divisão) e o resumo de cada
# divisão para o balão do nó.
def _calcular_dendrograma_chd(modelo) -> dict:
    arvore = _arvore_chd_do_modelo(modelo)
    if arvore is None:
        raise coded(RuntimeError, "chdTreeUnavailable")
    processado = modelo.iatexto.corpus.processado
    docs = list(processado) if processado is not None else []
    if not docs:
        raise coded(RuntimeError, "processedCorpusMissing")
    bertopic = modelo.bertopic
    hierarchical_topics = bertopic.custom_hierarchical_topics(docs, arvore.Z)
    dados = bertopic.dados_dendrograma(
        color_threshold=0, Z=arvore.Z, hierarchical_topics=hierarchical_topics, linkage=arvore.Z
    )
    dados["arvore"] = "chd"
    dados["divisoes"] = [
        {**vars(d), "tamanhos": list(d.tamanhos)} for d in arvore.divisoes
    ]
    return dados


# Hierarquia dos tópicos para o dendrograma. É cara (calcula o TF-IDF
# médio dos documentos de cada junção), por isso o resultado fica em
# ``_dendrograma_cache`` no modelo, por ``top_n``. O cache cai junto com
# os demais caches do modelo a cada refino (``_invalidar_caches_do_modelo``),
# e um modelo refeito é outra instância, que nasce sem ele.
def _calcular_dendrograma(modelo, top_n: int | None) -> dict:
    from scipy.cluster import hierarchy

    bertopic = getattr(modelo, "bertopic", None)
    if bertopic is None:
        raise RuntimeError("BERTopic instance missing; cannot build dendrogram.")

    distancias = getattr(modelo, "distancias_topicos_x_topicos", None)
    if distancias is None:
        raise RuntimeError("Topic distance matrix not computed.")

    processado = modelo.iatexto.corpus.processado
    docs = list(processado) if processado is not None else []
    if not docs:
        raise coded(RuntimeError, "processedCorpusMissing")

    Z = hierarchy.linkage(np.asarray(distancias), method="average", optimal_ordering=True)
    hierarchical_topics = bertopic.custom_hierarchical_topics(docs, Z)
    return bertopic.dados_dendrograma(
        top_n_topics=top_n,
        color_threshold=0,
        Z=Z,
        hierarchical_topics=hierarchical_topics,
    )


# Roda o UPGMA (``average``) do scipy na matriz de distâncias condensada
# de tópicos e retorna a matriz de linkage + metadados por folha.
#
# O frontend reproduz o layout do dendrograma a partir das linhas
# de linkage: cada linha é ``(a, b, distance, cluster_size)`` onde
# ``a``/``b`` são índices de folha abaixo de ``len(leaves)`` ou ids
# de cluster mesclado (``len(leaves) + row_index``) acima. O layout
# recursivo padrão percorre linhas de cima para baixo, posicionando
# folhas em ordem fixa e unindo-as na distância da linha.
#
# ``arvore="chd"``: as junções são as divisões da CHD (distância = degrau),
# se a árvore ainda representa os tópicos; senão, o UPGMA. Com a CHD, o
# resultado diz se a árvore dela está disponível.
def extract_dendrogram(session: JobSession, arvore: str = "similaridade") -> DendrogramResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    _exigir_dois_topicos(modelo)
    resultado = _dendrograma_de_similaridade(modelo)
    if getattr(modelo, "chd", None) is None:
        return resultado
    arvore_chd = _arvore_chd_do_modelo(modelo)
    resultado.arvore_chd_disponivel = arvore_chd is not None
    if arvore != "chd" or arvore_chd is None:
        return resultado
    folhas = sorted(resultado.leaves, key=lambda f: f.n)
    juncoes = [
        DendrogramJoin(a=int(a), b=int(b), distance=float(d), cluster_size=int(s))
        for a, b, d, s in arvore_chd.Z
    ]
    return DendrogramResult(
        leaves=folhas, joins=juncoes, method="chd", arvore_chd_disponivel=True
    )


# Folhas (tópicos classificados) e linkage UPGMA sobre as distâncias de
# cosseno (1 − cos) entre os centroides.
def _dendrograma_de_similaridade(modelo) -> DendrogramResult:
    distancias = getattr(modelo, "distancias_topicos_x_topicos", None)
    if distancias is None:
        raise RuntimeError("Topic distance matrix not computed.")

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    count_col = _detect_count_column(info)
    classified = info.loc[info[topic_col] != -1].reset_index(drop=True)
    n_documents_total = int(info[count_col].sum())

    leaves: list[DendrogramLeaf] = []
    topicos_iatexto = getattr(modelo, "topicos_iatexto", None)
    for pos in range(len(classified)):
        row = classified.iloc[pos]
        topic_n = int(row[topic_col])
        share_pct = (float(row[count_col]) / n_documents_total * 100) if n_documents_total else 0.0
        words = _topic_words(modelo, topicos_iatexto, topic_n, k=6)
        label = _sem_prefixo_numerico(_row_name(row), topic_n) or " · ".join(words[:3])
        leaves.append(
            DendrogramLeaf(
                n=topic_n,
                label=label,
                share_pct=round(share_pct, 2),
                n_documents=int(row[count_col]),
            )
        )

    return _build_dendrogram_result(np.asarray(distancias), leaves)


# Helper: roda o UPGMA numa matriz condensada de distâncias e
# devolve o ``DendrogramResult`` pronto. Compartilhado entre o
# dendrograma "final" (pós-fusão / pós-redução de outliers) e o
# ``pre-fusion`` quando aplicável.
def _build_dendrogram_result(
    distances: np.ndarray, leaves: list[DendrogramLeaf]
) -> DendrogramResult:
    from scipy.cluster import hierarchy

    Z = hierarchy.linkage(distances, method="average", optimal_ordering=True)
    joins: list[DendrogramJoin] = []
    for row in Z:
        a, b, distance, cluster_size = row
        joins.append(
            DendrogramJoin(
                a=int(a),
                b=int(b),
                distance=float(distance),
                cluster_size=int(cluster_size),
            )
        )
    return DendrogramResult(leaves=leaves, joins=joins, method="average")


# --------------------------------------------------------------------- #
# Cache das redes montadas                                              #
# --------------------------------------------------------------------- #
#
# Uma rede é função determinística de (modelo, parâmetros), mas era
# reconstruída do zero a cada requisição — abrir a rede, fechar e reabrir
# com os mesmos parâmetros pagava o preço inteiro de novo. Como é da rede
# que saem os duplo-cliques que abrem os modais de texto, esse custo estava
# na frente de toda consulta a textos.
#
# O cache mora no modelo, como os de texto: refazer o modelo o descarta
# junto, sem invalidação explícita. Mudar um parâmetro na tela muda a chave
# e reconstrói, que é o comportamento desejado.
MAX_REDES_CACHEADAS = 6


# Chave estável a partir dos parâmetros nomeados. Listas viram tuplas para
# poder entrar num dict; ``coletor`` fica de fora por ser saída, não
# entrada.
def _chave_de_params(params: dict) -> tuple:
    return tuple(
        (nome, tuple(valor) if isinstance(valor, list) else valor)
        for nome, valor in sorted(params.items())
        if nome != "coletor"
    )


# Constrói uma rede e, se for da visão geral, registra no projeto com a
# duração. Redes por tópico (``topic_word``) ficam de fora do registro:
# seriam uma linha a cada tópico aberto.
def _construir_rede_registrada(session: JobSession, chave: tuple, construir):
    if chave[0] == "topic_word":
        return construir()
    with project_log.no_projeto(session):
        inicio = time.perf_counter()
        rede = construir()
        project_log.registrar_evento(
            "results.network",
            "ok",
            etapa="model",
            kind=chave[0],
            seconds=round(time.perf_counter() - inicio, 1),
        )
    return rede


# Devolve a rede do cache ou a constrói. O caminho de exportação passa
# ``coletor`` — um dict preenchido durante a montagem — e por isso não pode
# usar o cache: entregar um resultado pronto deixaria o coletor vazio.
#
# A rede sai com a versão do modelo vivo (``model_version``), conferida a
# cada entrega porque a gravada em disco e a do cache não a trazem: é com
# ela que o front guarda os nomes de comunidade.
def _rede_cacheada(session: JobSession, chave: tuple, coletor: dict | None, construir):
    modelo = getattr(_require_iatexto(session), "modelo", None)
    if coletor is not None or modelo is None:
        return construir()
    cache = getattr(modelo, "_network_cache", None)
    if cache is None:
        cache = OrderedDict()
        modelo._network_cache = cache
    if chave not in cache:
        cache[chave] = _construir_rede_registrada(session, chave, construir)
        while len(cache) > MAX_REDES_CACHEADAS:
            cache.popitem(last=False)
    cache.move_to_end(chave)
    rede = cache[chave]
    if hasattr(rede, "model_version"):
        rede.model_version = impressao_do_modelo(modelo)[:16]
    return rede


# --------------------------------------------------------------------- #
# Etapa 08 — Rede de palavras por tópico (NPMI / coocorrência / semântica #
# / Jaccard)                                                            #
# --------------------------------------------------------------------- #

# As medidas que podem dar o peso de uma rede de palavras.
TIPOS_DE_REDE_DE_PALAVRAS = ("npmi", "coocorrencia", "semantica", "jaccard")


# A matriz de pesos da rede e a que dá a coocorrência das pontes e do
# rótulo: a de documentos, ou o NPMI na própria rede de coocorrência.
def _matrizes_do_tipo(matrizes, kind: str):
    if kind not in TIPOS_DE_REDE_DE_PALAVRAS:
        raise ValueError(f"kind must be one of {TIPOS_DE_REDE_DE_PALAVRAS}; got {kind!r}")
    complementar = matrizes.npmi if kind == "coocorrencia" else matrizes.cooc
    return matrizes.do_tipo(kind), complementar


# --------------------------------------------------------------------- #
# Resultado das redes de palavras em disco                              #
# --------------------------------------------------------------------- #
#
# Cada rede de palavras criada pelo "+" tem um id (``rede``), e o
# resultado final dela vai para a pasta de saída do projeto: um arquivo por
# rede do corpus (``corpus.r<id>``) e por rede × tópico já aberto
# (``topico.r<id>.<n>``). Reabrir o projeto mostra a rede sem recalcular,
# e exportar só calcula o que falta.
#
# O arquivo guarda a última config pedida àquela rede, validada pela chave
# dos parâmetros e por uma impressão digital que cobre o que muda a rede
# sem mudar os parâmetros (``_impressao_das_redes``). Excluir a rede apaga
# os arquivos dela (``apagar_resultados_da_rede``).
REDES_DE_PALAVRAS_DIRNAME = "redes_palavras"


# Impressão digital do que as redes de palavras leem do modelo: a do
# modelo (atribuição de tópicos, BOW, metadados), o vocabulário de cada
# tópico — as listas de N-TF-IDF, N-Simi e χ² mudam sem que a atribuição
# mude, com a raridade entre tópicos, por exemplo — e os vetores de
# palavras. Calculada uma vez por modelo. ``VERSAO_DO_CALCULO_DAS_REDES``
# entra junto: mudar o cálculo invalida as redes gravadas (a 2 tirou o
# teto oculto de 300 termos da rede do corpus).
def _impressao_das_redes(modelo) -> str:
    cache = getattr(modelo, "_impressao_das_redes_cache", None)
    if cache is not None:
        return cache
    h = hashlib.sha1(_model_fingerprint(modelo).encode())
    h.update(f"calculo-v{VERSAO_DO_CALCULO_DAS_REDES}".encode())
    info = getattr(modelo, "topicos_info", None)
    if info is not None and getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    if info is not None:
        for topico in sorted(int(t) for t in info[_detect_topic_column(info)].values):
            if topico < 0:
                continue
            *_, vocabulario = modelo._get_vocabulario_topico(topico)
            termos = "|".join(sorted(map(str, vocabulario)))
            h.update(f"{topico}:{termos}".encode())
    ia = getattr(modelo, "iatexto", None)
    h.update(str(getattr(ia, "nome_modelo", None)).encode())
    with contextlib.suppress(Exception):
        h.update(str(getattr(ia.vetores_originais("word_vectors"), "shape", None)).encode())
    modelo._impressao_das_redes_cache = h.hexdigest()
    return modelo._impressao_das_redes_cache


def _arquivo_da_rede(session, escopo: str) -> Path | None:
    folder = session.output_folder
    return Path(folder) / REDES_DE_PALAVRAS_DIRNAME / f"{escopo}.joblib" if folder else None


# Resultado gravado da rede, ou ``None`` quando não há arquivo, ele não se
# lê, ou foi gravado para outro modelo ou outros parâmetros.
def _ler_rede_gravada(session, escopo: str, impressao: str, chave: str):
    caminho = _arquivo_da_rede(session, escopo)
    if caminho is None or not caminho.is_file():
        return None
    import joblib

    try:
        payload = joblib.load(caminho)
        if payload.get("impressao") != impressao or payload.get("chave") != chave:
            return None
        return GlobalWordNetworkResult.model_validate(payload["resultado"])
    except Exception as exc:
        log.warning("Rede %s gravada ilegível em %s (%s); recalculando.", escopo, session.job_id, exc)
        return None


# Grava o resultado da rede por cima do anterior. Falha só custa tempo.
def _gravar_rede(session, escopo: str, impressao: str, chave: str, resultado) -> None:
    caminho = _arquivo_da_rede(session, escopo)
    if caminho is None:
        return
    import joblib

    try:
        caminho.parent.mkdir(parents=True, exist_ok=True)
        payload = {"impressao": impressao, "chave": chave, "resultado": resultado.model_dump()}
        joblib.dump(payload, caminho, compress=JOBLIB_COMPRESS_LEVEL)
    except Exception as exc:
        log.warning("Falha ao gravar a rede %s em %s: %s", escopo, session.job_id, exc)


# A rede pelo disco quando há ``escopo`` (a rede tem id): lê o resultado
# gravado ou constrói e grava. Sem id, ou na exportação (``coletor``, que
# precisa ser preenchido na montagem), só constrói.
def _rede_em_disco(session, escopo: str | None, params: dict, construir):
    modelo = getattr(_require_iatexto(session), "modelo", None)
    if escopo is None or params.get("coletor") is not None or modelo is None:
        return construir()
    impressao = _impressao_das_redes(modelo)
    chave = repr(_chave_de_params(params))
    gravada = _ler_rede_gravada(session, escopo, impressao, chave)
    if gravada is not None:
        return gravada
    resultado = construir()
    _gravar_rede(session, escopo, impressao, chave, resultado)
    return resultado


# Apaga os resultados gravados da rede de ``prefixo`` (``corpus.r3`` ou
# ``topico.r3``, este com um arquivo por tópico).
def apagar_resultados_da_rede(session, prefixo: str) -> None:
    folder = session.output_folder
    if not folder:
        return
    pasta = Path(folder) / REDES_DE_PALAVRAS_DIRNAME
    for caminho in [pasta / f"{prefixo}.joblib", *pasta.glob(f"{prefixo}.*.joblib")]:
        caminho.unlink(missing_ok=True)


def extract_topic_word_network(
    session: JobSession, topic_n: int, rede: int | None = None, **kwargs
):
    escopo = f"topico.r{int(rede)}.{int(topic_n)}" if rede is not None else None
    return _rede_cacheada(
        session,
        ("topic_word", topic_n, _chave_de_params(kwargs)),
        kwargs.get("coletor"),
        lambda: _rede_em_disco(
            session,
            escopo,
            kwargs,
            lambda: _construir_topic_word_network(session, topic_n, **kwargs),
        ),
    )


# Constrói a rede de palavras restrita a um único tópico.
#
# Vocabulário: união de palavras TF-IDF + similaridade + χ² do tópico.
# Corpus: documentos atribuídos ao tópico.
# Retorna ``GlobalWordNetworkResult`` — mesmo schema da rede global, e o
# mesmo conjunto de recursos: a detecção de comunidades vem desligada
# por padrão, mas é escolha do usuário e não uma limitação desta rede.
def _construir_topic_word_network(
    session: JobSession,
    topic_n: int,
    kind: str = "npmi",
    janela_contexto_rede: int = 5,
    arvore_maxima: int = 1,
    ligacoes_complementares: int = 0,
    min_count: int = 3,
    max_count: int = 0,
    percentil_min_ligacoes: int = 0,
    percentil_min_complementares: int = 80,
    identificar_comunidades: int = 1,
    metodo_comunidades: str = "louvain",
    resolucao: float = 1.0,
    top_n_palavras: int = 50,
    centralidade_pos_mst: bool = True,
    manter_conectada: bool = True,
    coletor: dict | None = None,
) -> GlobalWordNetworkResult:
    import networkx as nx
    from iatexto.steps.model.utils.topic_model.networks.words import (
        RedePalavras,
        get_args_rede_palavras,
        matrizes_cacheadas,
    )

    if kind not in TIPOS_DE_REDE_DE_PALAVRAS:
        raise ValueError(f"kind must be one of {TIPOS_DE_REDE_DE_PALAVRAS}; got {kind!r}")

    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    if topic_n not in info[topic_col].values:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))

    # Vocabulário e corpus restritos ao tópico
    _, _, _, vocabulario_topico = modelo._get_vocabulario_topico(topic_n)
    idx_no_topico = modelo._get_indices_textos_no_topico(topic_n)

    processado = modelo.iatexto.corpus.processado
    if processado is None:
        raise coded(RuntimeError, "processedCorpusMissing")
    corpus_topico = [str(processado[i]) for i in idx_no_topico if i < len(processado)]
    if not corpus_topico:
        raise coded(RuntimeError, "topicNoDocuments", topic=numero_de_exibicao(topic_n))

    # Vetor de contagens BOW somado sobre os documentos do tópico
    bow_topico = np.asarray(modelo.bow.ohe_vectors[idx_no_topico, :].sum(axis=0)).ravel()

    # Filtra o vocabulário BOW ao vocabulário do tópico.
    # Para Doc2Vec: get_similaridades_palavras (words.py) só indexa palavras
    # em vocabulario_modelo — passar palavras fora desse conjunto causa mismatch
    # de dimensões no DataFrame de similaridade. Por isso o vocabulário é
    # vocabulario_modelo ∩ vocabulario_topico. TF-IDF e chi2 definem quais
    # palavras pertencem ao tópico, mas a rede usa só a interseção com vocab_modelo.
    bow_vocab_arr = np.array(modelo.bow.vocabulario)
    bow_vocab_index = {str(w): i for i, w in enumerate(bow_vocab_arr)}

    emb_obj = ia.embeddings
    _abordagem = getattr(emb_obj, "abordagem", "") or ""
    if _abordagem == "Doc2Vec":
        _vocab_modelo_set = set(getattr(emb_obj, "vocabulario_modelo", None) or [])
        vocab_topico_list = [
            str(w)
            for w in bow_vocab_arr
            if str(w) in vocabulario_topico and str(w) in _vocab_modelo_set
        ]
    else:
        vocab_topico_list = [str(w) for w in bow_vocab_arr if str(w) in vocabulario_topico]

    if not vocab_topico_list:
        raise coded(RuntimeError, "topicVocabularyEmpty", topic=numero_de_exibicao(topic_n))
    counts_topico = np.array(
        [float(bow_topico[bow_vocab_index[w]]) for w in vocab_topico_list], dtype=float
    )

    # Limita ao top-N palavras por contingência antes de construir a rede
    if top_n_palavras > 0 and len(vocab_topico_list) > top_n_palavras:
        top_idx = np.argsort(counts_topico)[::-1][:top_n_palavras]
        vocab_topico_list = [vocab_topico_list[i] for i in top_idx]
        counts_topico = counts_topico[top_idx]

    # As quatro matrizes do tópico, guardadas por (tópico, janela, termos)
    janela = janela_contexto_rede if janela_contexto_rede > 0 else None
    matrizes = matrizes_cacheadas(
        modelo,
        ("topico", int(topic_n)),
        janela,
        vocab_topico_list,
        lambda: get_args_rede_palavras(
            modelo.iatexto,
            vocab_topico_list,
            counts_topico,
            corpus_topico,
            bow_topico,
            janela_contexto=janela,
            top_n_words=len(vocab_topico_list),
        ),
    )
    matriz, complementar = _matrizes_do_tipo(matrizes, kind)

    cor_topico = (getattr(modelo, "topico_cor_mapper", None) or {}).get(topic_n, "#333333")
    rede_kwargs: dict = {
        "arvore_maxima": arvore_maxima,
        "ligacoes_complementares": ligacoes_complementares,
        "identificar_comunidades": int(identificar_comunidades),
        "metodo_comunidades": metodo_comunidades,
        "resolucao": resolucao,
        "min_count": min_count,
        "max_count": max_count,
        "percentil_min_ligacoes": percentil_min_ligacoes,
        "percentil_min_complementares": percentil_min_complementares,
        "idx_topico": topic_n,
        "cor_topico": cor_topico,
        "centralidade_pos_mst": centralidade_pos_mst,
        "manter_conectada": bool(manter_conectada),
        "matriz_infos_complementares": complementar,
    }

    rede = RedePalavras(
        modelo.iatexto, matriz, matrizes.contagens, tipo_rede=kind, **rede_kwargs
    )
    grafo = rede.get_grafo_nx()

    pos = nx.circular_layout(grafo)

    centralidades = rede.centralidades or {}
    comunidade_do_no, modularidade_q = _comunidades_por_no(rede, grafo)

    nodes: list[GlobalWordNode] = []
    node_id_to_idx: dict[int, int] = {}
    for pos_idx, (node_id, data) in enumerate(grafo.nodes(data=True)):
        node_id_int = int(node_id)
        x, y = pos[node_id]
        nodes.append(
            GlobalWordNode(
                word=str(data.get("label", node_id_int)),
                x=float(x),
                y=float(y),
                count=int(data.get("value", 0)),
                community=comunidade_do_no.get(node_id_int),
                **_centralidades_do_no(centralidades, node_id),
            )
        )
        node_id_to_idx[node_id_int] = pos_idx

    maior_peso = _maior_peso_sem_pontes(grafo)

    edges: list[GlobalWordEdge] = []
    for u, v, edata in grafo.edges(data=True):
        src = node_id_to_idx.get(int(u))
        tgt = node_id_to_idx.get(int(v))
        if src is None or tgt is None:
            continue
        weight = float(edata.get("weight", 0.0))
        medidas = _medidas_do_par(
            matrizes,
            grafo.nodes[u].get("label", str(u)),
            grafo.nodes[v].get("label", str(v)),
        )

        ponte = bool(edata.get("ponte"))
        edges.append(
            GlobalWordEdge(
                source=src,
                target=tgt,
                weight=weight,
                width=max(weight, 0.0) / maior_peso,
                na_arvore=None if ponte else _veio_da_arvore(rede, u, v),
                bridge=ponte,
                **_campos_da_aresta_de_palavras(kind, weight, medidas),
            )
        )

    _coletar_arestas(rede, grafo, coletor, tipo_padrao=kind)
    _coletar_completo_de_palavras(rede, grafo, coletor, kind, comunidade_do_no)
    return GlobalWordNetworkResult(
        kind=kind,
        nodes=nodes,
        edges=edges,
        n_words_total=len(matriz.index),
        min_count_used=int(rede.min_count),
        centrality_base="desenhado" if centralidade_pos_mst else "completo",
        n_components=int(rede.n_componentes),
        n_bridges=len(rede.pontes),
        modularity=modularidade_q,
    )


# --------------------------------------------------------------------- #
# Etapa 08 — Rede global de palavras (NPMI / coocorrência / semântica)    #
# --------------------------------------------------------------------- #


# Constrói a rede global de palavras. Difere de
# :func:`extract_topic_word_network` (que é centrada em um único tópico):
# aqui todos os nós coexistem num layout 2D único, sem palavra "central".
#
# Reusa o pipeline do relatório (``RedesDispatchMixin.carregar_rede_palavras``
# + :class:`RedePalavras.get_grafo_nx`) para que filtros (min_count,
# percentis), MST + ligações complementares e detecção de comunidades
# fiquem em sincronia com o que o relatório HTML mostra. Pula o pyvis:
# extraímos o ``networkx.Graph`` direto e o serializamos.
#
# ``kind`` escolhe qual matriz de pesos vira a rede:
#     - ``"npmi"`` (default) → matriz NPMI ∈ (-1, 1)
#     - ``"coocorrencia"`` → contagens brutas de coocorrência
#     - ``"semantica"`` → similaridade cosseno via word embeddings
#     - ``"jaccard"`` → n_ab / (n_a + n_b − n_ab) na unidade do NPMI
#
# Posições 2D são só semente (``nx.circular_layout``): o layout é da
# física do vis.js no front.
# Constrói, para cada palavra do vocabulário BOW, a lista de tópicos aos
# quais ela pertence (união TF-IDF ∪ Simi ∪ χ² por tópico — mesmo
# critério de ``_get_vocabulario_topico``) e o χ² dela em cada um desses
# tópicos (para desempate quando pertence a mais de um). Itera todos os
# tópicos classificados (exclui outlier ``-1``), reaproveitando o mesmo
# helper usado por ``extract_topic_word_network``/``extract_word_texts``.
def _build_word_topic_membership(
    modelo,
) -> tuple[dict[str, list[int]], dict[str, dict[int, float]]]:
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    topic_ids = [int(t) for t in info[topic_col].tolist() if int(t) != -1]

    palavra_topicos: dict[str, list[int]] = {}
    palavra_chi2_por_topico: dict[str, dict[int, float]] = {}
    for topico in topic_ids:
        _, _, _, vocabulario_topico = modelo._get_vocabulario_topico(topico)
        chi2_topico = {
            token: float(chi2) for token, chi2 in modelo.chi2.topicos_chi2[topico] if token
        }
        for palavra in vocabulario_topico:
            palavra_topicos.setdefault(palavra, []).append(topico)
            palavra_chi2_por_topico.setdefault(palavra, {})[topico] = chi2_topico.get(palavra, 0.0)

    return palavra_topicos, palavra_chi2_por_topico


# Documentos por tópico em que cada palavra OCORRE — o que não é a mesma
# pergunta que ``_build_word_topic_membership`` responde.
#
# A pertença é vocabulário característico: o tópico que a palavra ajuda a
# distinguir. A ocorrência é o documento que a carrega, e ela acontece em
# tópicos onde a palavra não distingue nada — foi o que abriu o buraco no
# modal de textos, que só oferecia aba para os tópicos de pertença e assim
# escondia parte dos documentos que o próprio nó conta.
#
# Uma leitura de coluna esparsa por palavra da rede, sobre a matriz binária
# que já está em memória. A faixa dos não classificados entra como -1, e a
# soma das contagens é exatamente o ``count`` do nó.
def _docs_por_topico(modelo, palavras: Iterable[str]) -> dict[str, dict[int, int]]:
    ohe = modelo.bow.ohe_vectors.tocsc()
    coluna_de = {str(p): i for i, p in enumerate(modelo.bow.vocabulario)}
    topicos = np.asarray(modelo.topicos_lista)
    resultado: dict[str, dict[int, int]] = {}
    for palavra in palavras:
        coluna = coluna_de.get(palavra)
        if coluna is None:
            continue
        linhas = ohe.indices[ohe.indptr[coluna] : ohe.indptr[coluna + 1]]
        linhas = linhas[linhas < topicos.shape[0]]
        valores, contagens = np.unique(topicos[linhas], return_counts=True)
        resultado[palavra] = {int(t): int(c) for t, c in zip(valores, contagens, strict=True)}
    return resultado


# Rótulo de exibição do tópico para a fila de abas do modal de textos. -1
# é a faixa dos não classificados; os demais saem de ``topicos_info``, com
# "Tópico N" de fallback quando a linha não carrega rótulo.
#
# Sai sem o prefixo "N - " que ``modelo.rotulos`` carrega, como todo rótulo
# que a API devolve: o modal já nomeia o número do tópico ao lado, e o
# prefixo o fazia aparecer duas vezes na mesma linha.
def _topic_label(info: pd.DataFrame, topic_col: str, topic_n: int) -> str:
    if topic_n == OUTLIER_TOPIC:
        return OUTLIER_LABEL
    row = info.loc[info[topic_col] == topic_n]
    if row.empty:
        return nome_de_topico(topic_n)
    return _sem_prefixo_numerico(_row_name(row.iloc[0]), topic_n) or nome_de_topico(topic_n)


# Ordem da fila de abas que o modal de textos recebe: χ² desc, depois nº
# do tópico para desempate — o front respeita a ordem recebida sem
# reordenar. Toda linha aqui já é característica (outliers nunca entram,
# ver os dois extratores) — não sobra critério de pertença a aplicar.
def _ordenar_linhas_alvo(rows: list[TargetTopicRow]) -> list[TargetTopicRow]:
    return sorted(rows, key=lambda r: (-(r.chi2 or 0.0), r.topic_n))


# O F (frequência de ocorrência) da palavra, na MESMA base da coluna F da
# tabela de vocabulário do tópico: os documentos classificados, sem a faixa
# de outliers. ``stats_vocabulario_df`` não serve aqui — cobre o corpus
# inteiro e daria um F que não bate com nenhuma tabela da análise.
# ``None`` quando o token não está no vocabulário do BOW.
def _frequencia_retida(modelo, token: str) -> int | None:
    _, F_counts = modelo._get_N_F_counts_retidos()
    valor = F_counts.get(token)
    return int(valor) if valor is not None else None


# Tópico "dono" de cada termo ligado a mais de um tópico, para a cor do
# nó na rede de palavras do corpus e na rede de tópicos: entre os
# ``candidatos`` (termo → tópicos), vence o de maior N-TF-IDF BRUTO do termo
# no tópico (``escores_ntfidf``, o escore do tamanho da nuvem, com ou sem a
# raridade entre tópicos conforme o modelo). Bruto porque a reescala
# 0,01–1 é por tópico e não compara tópicos. Um recorte de documentos por
# tópico, só com os termos que o têm como candidato; empate fica com o
# primeiro candidato.
def _topicos_donos(modelo, candidatos: dict[str, list[int]]) -> dict[str, int]:
    from iatexto.steps.model.topicos_iatexto import escores_ntfidf

    indice = modelo._get_indice_por_palavra()
    termos_por_topico: dict[int, list[str]] = {}
    for termo, topicos in candidatos.items():
        if termo in indice and len(topicos) > 1:
            for topico in topicos:
                termos_por_topico.setdefault(int(topico), []).append(termo)
    escores: dict[str, dict[int, float]] = {}
    for topico, termos in termos_por_topico.items():
        idx_docs = modelo._get_indices_textos_no_topico(topico)
        if len(idx_docs) == 0:
            continue
        valores = escores_ntfidf(modelo, idx_docs, [indice[t] for t in termos])
        for termo, valor in zip(termos, valores, strict=True):
            escores.setdefault(termo, {})[topico] = float(valor)
    return {
        termo: max(topicos, key=lambda t: escores.get(termo, {}).get(int(t), 0.0))
        for termo, topicos in candidatos.items()
        if topicos
    }


# Onde uma palavra vive no corpus: em que tópicos ela CARACTERIZA (união
# TF-IDF ∪ N-SIMI ∪ χ² — mesmo critério de ``_build_word_topic_membership``)
# e quantos documentos de cada um desses tópicos a carregam
# (``_docs_por_topico``, ocorrência, não pertença — a fila só usa esse
# número para o subtítulo de cada aba, nunca para decidir se ela existe).
# É a fonte da fila de abas do modal de textos, qualquer que seja o ponto
# de entrada: só o vocabulário característico gera aba — um tópico onde a
# palavra apenas ocorre sem caracterizar não teria o que uma aba com
# escore e cor prometeria mostrar, e cai na aba "Corpus geral" junto com o
# resto do corpus.
def extract_word_topics(session: JobSession, word: str) -> TargetTopicsResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    token = _token_do_termo(modelo, word, _caixa_preservada(session))
    linhas_docs = [
        WordTopicDocs(topic_n=t, docs=d)
        for t, d in _docs_por_topico(modelo, [token]).get(token, {}).items()
    ]
    docs_por_topico = {linha.topic_n: linha.docs for linha in linhas_docs}
    palavra_topicos, palavra_chi2_por_topico = _build_word_topic_membership(modelo)
    pertenca = set(palavra_topicos.get(token, []))
    chi2_por_topico = palavra_chi2_por_topico.get(token, {})

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)

    rows = [
        TargetTopicRow(
            topic_n=topico,
            label=_topic_label(info, topic_col, topico),
            docs=docs_por_topico.get(topico, 0),
            chi2=chi2_por_topico.get(topico),
        )
        for topico in pertenca
    ]
    total_docs = sum(docs_por_topico.values())
    classified_docs = total_docs - docs_por_topico.get(OUTLIER_TOPIC, 0)

    return TargetTopicsResult(
        target=word,
        topics=_ordenar_linhas_alvo(rows),
        total_docs=total_docs,
        classified_docs=classified_docs,
        total_occurrences=_frequencia_retida(modelo, token),
    )


# Mesma pergunta de ``extract_word_topics``, para uma categoria de
# metadado: em que tópicos o χ² associa a variável (``TopicMetadataRow``
# aponta os associados de UM tópico; aqui percorremos todos para UM
# valor) e em quantos documentos de cada um desses tópicos ela ocorre.
# ``value`` é o rótulo dummy "Coluna_Valor" sem o "*" — a forma que
# ``MetadataTextsModal`` já usa e que ``metadata_matcher`` compara.
#
# A faixa de não classificados nunca gera linha: a base do χ² é só o
# corpus classificado, e ela nem coluna tem no pivot.
# Associar um metadado ao que o modelo não classificou não teria o mesmo
# sentido teórico que associá-lo a um tópico, e a aba "Não classificados"
# que isso abriria não teria vocabulário nem escore nenhum para
# justificar existir separada do "Corpus geral".
def extract_metadata_topics(session: JobSession, value: str) -> TargetTopicsResult:
    from iatexto.steps.model.utils.chi2 import CHI2_SIGNIFICATIVO

    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    n_docs = len(modelo.topicos_lista)
    metadados_por_doc = _metadados_docs(modelo, n_docs)
    docs_por_topico: dict[int, int] = {}
    for topico, valores in zip(modelo.topicos_lista, metadados_por_doc, strict=True):
        if value in (valores or []):
            topico = int(topico)
            docs_por_topico[topico] = docs_por_topico.get(topico, 0) + 1

    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    chi2_obj = getattr(modelo, "chi2", None)
    if chi2_obj is not None and hasattr(chi2_obj, "ensure_variaveis_associadas"):
        chi2_obj.ensure_variaveis_associadas()
    df_chi2 = getattr(chi2_obj, "_df_chi2", None)
    rotulo = "*" + value

    caracteriza: dict[int, float] = {}
    if chi2_obj is not None and df_chi2 is not None and rotulo in df_chi2.index:
        for topico, coluna in chi2_obj._colunas_por_topico():
            if topico == OUTLIER_TOPIC:
                continue
            escore = df_chi2.loc[rotulo, coluna]
            if pd.notna(escore) and float(escore) > CHI2_SIGNIFICATIVO:
                caracteriza[int(topico)] = float(escore)

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)

    rows = [
        TargetTopicRow(
            topic_n=topico,
            label=_topic_label(info, topic_col, topico),
            docs=docs_por_topico.get(topico, 0),
            chi2=escore,
        )
        for topico, escore in caracteriza.items()
    ]
    total_docs = sum(docs_por_topico.values())
    classified_docs = total_docs - docs_por_topico.get(OUTLIER_TOPIC, 0)

    return TargetTopicsResult(
        target=value,
        topics=_ordenar_linhas_alvo(rows),
        total_docs=total_docs,
        classified_docs=classified_docs,
    )


def extract_global_word_network(session: JobSession, rede: int | None = None, **kwargs):
    escopo = f"corpus.r{int(rede)}" if rede is not None else None
    return _rede_cacheada(
        session,
        ("global_word", _chave_de_params(kwargs)),
        kwargs.get("coletor"),
        lambda: _rede_em_disco(
            session, escopo, kwargs, lambda: _construir_global_word_network(session, **kwargs)
        ),
    )


# Versão do cálculo das redes de palavras, na impressão digital delas.
VERSAO_DO_CALCULO_DAS_REDES = 2

# Teto do top-N da rede do corpus, o mesmo do formulário e da rota; o 0
# ("todos") vale "todos, até este teto".
TOP_N_REDE_CORPUS_MAX = 1000


# Escopo do cálculo da rede do corpus, decidido ANTES de ler o texto: os
# termos do vocabulário do modelo (fora
# dele a rede não tem leitura útil: sem tópico de pertença não há para onde
# levar o duplo clique, e o vocabulário bruto é dominado por termos que o
# modelo descartou), os ``top_n`` de maior N. A ordem é estável (N
# decrescente, depois a do vocabulário), então um top-N menor é sempre
# prefixo de um maior e o cache das matrizes o serve fatiado. Sem termo do
# modelo (projeto antigo), vale o vocabulário inteiro.
def _escopo_da_rede_do_corpus(modelo, palavra_topicos, top_n: int | None) -> list[str]:
    vocabulario, contagens = modelo.vocabulario_da_rede_palavras()
    no_modelo = np.array([p in palavra_topicos for p in vocabulario])
    if no_modelo.any():
        vocabulario, contagens = vocabulario[no_modelo], contagens[no_modelo]
    limite = top_n if top_n else TOP_N_REDE_CORPUS_MAX
    ordem = np.argsort(-np.asarray(contagens, dtype=float), kind="stable")[:limite]
    return [str(vocabulario[i]) for i in ordem]


def _construir_global_word_network(
    session: JobSession,
    kind: str = "npmi",
    janela_contexto: int | None = None,
    arvore_maxima: int | None = None,
    ligacoes_complementares: int | None = None,
    min_count: int | None = None,
    max_count: int | None = None,
    percentil_min_ligacoes: int | None = None,
    percentil_min_complementares: int | None = None,
    identificar_comunidades: int | None = None,
    metodo_comunidades: str | None = None,
    resolucao: float | None = None,
    top_n_palavras: int | None = None,
    metodo_cor: str = "comunidade",
    centralidade_pos_mst: bool = True,
    manter_conectada: bool = True,
    coletor: dict | None = None,
) -> GlobalWordNetworkResult:
    import networkx as nx
    from iatexto.steps.model.utils.topic_model.networks.words import RedePalavras

    if kind not in TIPOS_DE_REDE_DE_PALAVRAS:
        raise ValueError(f"kind must be one of {TIPOS_DE_REDE_DE_PALAVRAS}; got {kind!r}")
    valid_metodos_cor = ("comunidade", "topico_pertenca")
    if metodo_cor not in valid_metodos_cor:
        raise ValueError(f"metodo_cor must be one of {valid_metodos_cor}; got {metodo_cor!r}")

    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    # Matrizes da janela pedida (ou a da config do tipo), do cache por
    # (escopo, janela) do modelo: as redes do corpus com a mesma janela
    # compartilham a leitura do texto. O Jaccard parte da config do NPMI,
    # que mede na mesma unidade.
    base = "npmi" if kind == "jaccard" else kind
    if janela_contexto is None:
        cfg_obj = getattr(ia.config, f"rede_palavras_{base}", None)
        janela_contexto = getattr(cfg_obj, "janela_contexto", 0) if cfg_obj else 0

    # Palavra -> tópico(s) de pertença: define o escopo da rede (só o
    # vocabulário do modelo) e alimenta a cor por "topico_pertenca".
    palavra_topicos, _ = _build_word_topic_membership(modelo)
    termos = _escopo_da_rede_do_corpus(modelo, palavra_topicos, top_n_palavras)
    matrizes = modelo.carregar_rede_palavras(
        janela_contexto=janela_contexto or None, termos=termos
    )
    counts_filtrado = list(matrizes.contagens)
    matriz, complementar = _matrizes_do_tipo(matrizes, kind)
    kwargs = dict(getattr(modelo, f"kwargs_rede_palavras_{base}"))
    kwargs["matriz_infos_complementares"] = complementar

    # Aplica overrides vindos da requisição — só sobrescreve chaves
    # explicitamente fornecidas (não-None). ``top_n_palavras`` já foi
    # aplicado acima como corte de vocabulário — não é uma chave que
    # RedePalavras reconhece, então não entra em ``kwargs``.
    overrides = {
        "arvore_maxima": arvore_maxima,
        "ligacoes_complementares": ligacoes_complementares,
        "min_count": min_count,
        "max_count": max_count,
        "percentil_min_ligacoes": percentil_min_ligacoes,
        "percentil_min_complementares": percentil_min_complementares,
        "identificar_comunidades": identificar_comunidades,
        "metodo_comunidades": metodo_comunidades,
        "resolucao": resolucao,
        "centralidade_pos_mst": centralidade_pos_mst,
        "manter_conectada": manter_conectada,
    }
    for k, v in overrides.items():
        if v is not None:
            kwargs[k] = v

    # ``kwargs_rede_palavras_{kind}`` já carrega ``tipo_rede`` (vem do
    # config dump — ``RedePalavras{Kind}Config.tipo_rede`` é Literal),
    # então passar ``tipo_rede=kind`` separado dispararia
    # "multiple values for keyword argument". Removemos do dict como
    # garantia e re-injetamos via posicional. ``top_n_palavras`` também
    # pode ter vindo do config base (``kwargs_rede_palavras_{kind}``) —
    # remove por segurança já que não é um kwarg reconhecido.
    kwargs.pop("tipo_rede", None)
    kwargs.pop("top_n_palavras", None)
    rede = RedePalavras(
        modelo.iatexto,
        matriz,
        counts_filtrado,
        tipo_rede=kind,
        **kwargs,
    )
    grafo = rede.get_grafo_nx()

    # Coloração: "comunidade" roda a detecção normal (Louvain/etc.);
    # "topico_pertenca" reaproveita o mesmo campo ``community`` do nó
    # para carregar o tópico ao qual a palavra pertence (``_topico_dono``,
    # a mesma regra da rede de tópicos), sem gradiente/mistura de cores.
    community_of_node: dict[int, int] = {}
    modularidade_q: float | None = None
    if rede.identificar_comunidades:
        if metodo_cor == "topico_pertenca":
            rotulos = {int(n): str(d.get("label", n)) for n, d in grafo.nodes(data=True)}
            candidatos = {n: (p, palavra_topicos.get(p)) for n, p in rotulos.items()}
            donos = _topicos_donos(
                modelo, {palavra: topicos for palavra, topicos in candidatos.values() if topicos}
            )
            community_of_node = {
                node_id: donos[palavra]
                for node_id, (palavra, _) in candidatos.items()
                if palavra in donos
            }
        else:
            community_of_node, modularidade_q = _comunidades_por_no(rede, grafo)

    # Posição 2D só de semente: o vis.js refaz o layout (Kamada–Kawai +
    # física) ao montar, então um círculo O(V) basta.
    pos = nx.circular_layout(grafo)

    centralidades = rede.centralidades or {}

    nodes: list[GlobalWordNode] = []
    node_id_to_idx: dict[int, int] = {}
    for pos_idx, (node_id, data) in enumerate(grafo.nodes(data=True)):
        node_id_int = int(node_id)
        x, y = pos[node_id]
        palavra = str(data.get("label", node_id_int))
        topicos_pertenca = sorted(palavra_topicos.get(palavra) or []) or None
        nodes.append(
            GlobalWordNode(
                word=palavra,
                x=float(x),
                y=float(y),
                count=int(data.get("value", 0)),
                community=community_of_node.get(node_id_int),
                topic_connections=topicos_pertenca,
                **_centralidades_do_no(centralidades, node_id),
            )
        )
        node_id_to_idx[node_id_int] = pos_idx

    maior_peso = _maior_peso_sem_pontes(grafo)

    edges: list[GlobalWordEdge] = []
    for u, v, edata in grafo.edges(data=True):
        src = node_id_to_idx.get(int(u))
        tgt = node_id_to_idx.get(int(v))
        if src is None or tgt is None:
            continue
        weight = float(edata.get("weight", 0.0))
        medidas = _medidas_do_par(
            matrizes,
            grafo.nodes[u].get("label", str(u)),
            grafo.nodes[v].get("label", str(v)),
        )

        ponte = bool(edata.get("ponte"))
        edges.append(
            GlobalWordEdge(
                source=src,
                target=tgt,
                weight=weight,
                width=max(weight, 0.0) / maior_peso,
                na_arvore=None if ponte else _veio_da_arvore(rede, u, v),
                bridge=ponte,
                **_campos_da_aresta_de_palavras(kind, weight, medidas),
            )
        )

    _coletar_arestas(rede, grafo, coletor, tipo_padrao=kind)
    _coletar_completo_de_palavras(rede, grafo, coletor, kind, community_of_node, palavra_topicos)
    return GlobalWordNetworkResult(
        kind=kind,
        nodes=nodes,
        edges=edges,
        n_words_total=len(matriz.index),
        min_count_used=int(rede.min_count),
        centrality_base="desenhado" if centralidade_pos_mst else "completo",
        n_components=int(rede.n_componentes),
        n_bridges=len(rede.pontes),
        modularity=modularidade_q,
    )


# --------------------------------------------------------------------- #
# Etapa 08 — Textos representativos com marcação inline                   #
# --------------------------------------------------------------------- #


# Reproduz a marcação inline que o relatório aplica em cada
# texto característico do tópico, mas devolve **spans estruturados**
# em vez de HTML. Cada palavra tokenizada pela regra de termo vira
# um span com um subconjunto de ``marks`` ⊆ {tfidf, simi, chi2};
# espaços/pontuação/palavras-fora-do-vocabulário viram spans sem
# marks. Concatenar ``text`` de todos os spans reconstrói o texto
# bruto.
#
# Decisão (vs HTML server-side): o front controla 100% da
# apresentação (cor por tópico, hover, toggle de tipo de marcação,
# dark mode). Custo é um componente novo no front (~50-100 LOC); em
# troca, ganha tematização real e testabilidade sem snapshot de DOM.
#
# Os cinco extratores desta seção compartilham o núcleo de
# :mod:`iatexto.api.internal.texts`: a lista de ids que casam a consulta
# fica em cache no modelo e a montagem de spans — a parte cara — roda só
# sobre a janela pedida.


# Rótulo do que o modelo não classificou. O BERTopic nomeia o -1 com as
# palavras mais frequentes do resto, e chamá-lo de "Tópico -1" na aba o
# faria passar por mais um tópico da lista.
OUTLIER_TOPIC = -1
OUTLIER_LABEL = "Não classificados"


# Preâmbulo comum dos modais por tópico: rótulo, cor, documentos ordenados
# por relevância, escores e o vocabulário característico que dá as marcas.
# ``None`` quando o tópico não tem documentos.
#
# Só ``search`` varia entre requisições do mesmo tópico — virar página ou
# digitar na busca não muda escores, vocabulário nem metadados. O resto vem
# do cache; ``replace`` devolve um SpanContext novo por requisição porque
# os extratores rebindam ``target_forms`` e ``dict_palavra_token``.
def _topic_text_context(session: JobSession, topic_n: int, search: str | None):
    prep, label, color = _topic_text_context_base(session, topic_n)
    if prep is None:
        return None, label, color
    modelo, reader, ordered, ctx_base = prep
    ctx = replace(ctx_base, search_lower=_search_lower(search))
    return (modelo, reader, ordered, ctx), label, color


# A parte do preâmbulo que não depende da busca, memoizada por tópico no
# modelo — mesma convenção do cache de consultas: refazer o modelo descarta
# tudo junto, sem invalidação explícita.
def _topic_text_context_base(session: JobSession, topic_n: int):
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    cache = getattr(modelo, "_topic_text_context_cache", None)
    if cache is None:
        cache = {}
        modelo._topic_text_context_cache = cache
    if topic_n not in cache:
        cache[topic_n] = _montar_topic_text_context(session, ia, modelo, topic_n)
    return cache[topic_n]


# Constrói o preâmbulo do zero. Chamado uma vez por tópico e sessão.
def _montar_topic_text_context(session: JobSession, ia, modelo, topic_n: int):
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    if topic_n == OUTLIER_TOPIC:
        return _montar_outlier_text_context(session, ia, modelo)

    info: pd.DataFrame = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    row = info.loc[info[topic_col] == topic_n]
    if row.empty:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))
    label = _sem_prefixo_numerico(_row_name(row.iloc[0]), topic_n) or nome_de_topico(topic_n)
    color = (getattr(modelo, "topico_cor_mapper", None) or {}).get(topic_n)

    words_iatexto, words_simi, words_chi2, vocab_topico = modelo._get_vocabulario_topico(topic_n)
    idx_no_topico = modelo._get_indices_textos_no_topico(topic_n)
    if not idx_no_topico:
        return None, label, color

    df_seg = _df_documentos_com_escores(session, ia)
    ordered, scores = _escores_do_topico(df_seg, idx_no_topico)
    ctx = SpanContext(
        dict_palavra_token=modelo._get_dict_palavra_token_no_topico(vocab_topico),
        **_roteamento_por_lingua(session),
        set_chi2=set(words_chi2),
        set_simi=set(words_simi),
        set_tfidf=set(words_iatexto),
        scores=scores,
        metadata_por_doc=_metadados_docs(modelo, len(df_seg)),
        associated_metadata=_metadados_associados(modelo, topic_n),
    )
    return (modelo, _get_corpus_reader(session, modelo), ordered, ctx), label, color


# Preâmbulo dos textos que o modelo não classificou (rótulo -1). O outlier
# não é um tópico: não tem vocabulário característico nem escore de
# representatividade, então a ordem é a do corpus e a lista de escores fica
# vazia — o front já omite a linha quando não há escore.
#
# A única marca de vocabulário que sobra é a do χ², que testa a faixa dos
# outliers como testa qualquer tópico e pode ter apontado palavras
# sobrerrepresentadas nela. Cor fica ``None``: ``topico_cor_mapper`` não
# atribui cor ao -1, e quem pinta a aba é o front.
#
# O mapa palavra→token entra inteiro, e não recortado pelo vocabulário
# como no preâmbulo por tópico: quem marca é a pertinência a ``set_chi2``,
# e o mapa é também o que expande o termo buscado nas suas formas de
# superfície — recortá-lo deixaria "drogas" de fora do realce de "droga".
# Roteamento por idioma para o ``SpanContext``: um mapper por idioma mais o
# idioma de cada documento. Vazio em corpus monolíngue, onde o contexto cai
# nos campos globais.
#
# É o que corrige a marcação em multilíngue: o ``tokens_mapper`` global funde
# os mappers por idioma com "vazio vence", então uma palavra que é stopword
# num idioma e conteúdo em outro vira vazio e some da marcação em qualquer
# texto — inclusive naquele em que ela é token legítimo do tópico.
def _roteamento_por_lingua(session: JobSession | None) -> dict:
    return {
        "mappers_por_lingua": getattr(session, "tokens_mapper_por_lingua", None) or {},
        "lingua_por_doc": getattr(session, "lingua_por_documento", None) or (),
        "underscore_virou_espaco": _underscore_virou_espaco(session),
        "caixa_preservada": _caixa_preservada(session),
        "padrao": _padrao_termo_da_sessao(session),
    }


# A regra de termo com que a marcação separa as palavras do texto exibido:
# a mesma do pré-processamento (termos com símbolo inteiros, emojis).
def _padrao_termo_da_sessao(session: JobSession | None):
    state = getattr(session, "state", None)
    cleaning = getattr(getattr(state, "unit", None), "cleaning", None)
    return padrao_termo({"emojis_como_conteudo": getattr(cleaning, "emojis_as_content", False)})


# Se a execução rodou com a MINUSCULIZAÇÃO DESLIGADA — o que faz as chaves do
# mapper conservarem a caixa. Ver ``SpanContext.caixa_preservada``.
def _caixa_preservada(session: JobSession | None) -> bool:
    state = getattr(session, "state", None)
    preproc = getattr(state, "preproc", None)
    return not bool(getattr(preproc, "lowercase", True))


# Se o substep 2b trocou ``_`` por espaço nesta execução.
#
# O texto exibido no modal é o ORIGINAL, que conserva o underscore; o
# vocabulário, não. Sem saber disso, a marcação não tem como decidir se
# ``science_fiction`` é um token que ficou de fora do vocabulário ou duas
# palavras que o pipeline separou — os dois casos se parecem, porque em nenhum
# a palavra composta está no mapper.
def _underscore_virou_espaco(session: JobSession | None) -> bool:
    state = getattr(session, "state", None)
    cleaning = getattr(getattr(state, "unit", None), "cleaning", None)
    return bool(getattr(cleaning, "underlines", False))


# Formas de superfície do termo, por idioma e em união.
#
# A união alimenta ``target_forms`` (e a restrição de candidatos, que deve
# ser ampla: um documento de qualquer idioma pode conter alguma das formas);
# o recorte por idioma é o que decide o que de fato marcar em cada texto.
#
# "Já é token?" é decidido UMA vez, sobre todos os idiomas, e imposto a cada
# mapper — ver ``e_token_de_saida``. O fallback para o próprio termo também
# sobe para cá pelo mesmo motivo: aplicado por idioma, ele devolvia o termo
# cru justamente nos idiomas que não produzem aquele token.
def _alvos_do_termo(termo: str, ctx) -> tuple[set, dict]:
    caixa = ctx.caixa_preservada
    mappers = ctx.mappers_por_lingua or {}
    if not mappers:
        return formas_do_termo(termo, ctx.dict_palavra_token, caixa), {}
    e_token = e_token_de_saida(termo, mappers.values(), caixa)
    por_lingua = {
        lingua: formas_do_termo(termo, mapper, caixa, e_token)
        for lingua, mapper in mappers.items()
    }
    return set().union(*por_lingua.values()) or {chave_da_forma(termo, ctx)}, por_lingua


def _montar_outlier_text_context(session: JobSession, ia, modelo):
    ordered = modelo._get_indices_textos_no_topico(OUTLIER_TOPIC)
    if not ordered:
        return None, OUTLIER_LABEL, None
    palavras_chi2 = _palavras_chi2_do_topico(modelo, OUTLIER_TOPIC)
    ctx = SpanContext(
        dict_palavra_token=getattr(modelo.iatexto.corpus, "tokens_mapper", None) or {},
        **_roteamento_por_lingua(session),
        set_chi2=palavras_chi2,
        metadata_por_doc=_metadados_docs(modelo, len(modelo.df_documentos)),
        associated_metadata=_metadados_associados(modelo, OUTLIER_TOPIC),
    )
    return (modelo, _get_corpus_reader(session, modelo), ordered, ctx), OUTLIER_LABEL, None


# Palavras que o χ² apontou como sobrerrepresentadas no tópico — escore
# positivo, o mesmo critério de ``_get_vocabulario_topico``.
def _palavras_chi2_do_topico(modelo, topic_n: int) -> set:
    tabela = getattr(modelo, "topicos_chi2", None) or {}
    return {token for token, valor in tabela.get(topic_n, []) if token and valor > 0}


# Documentos do tópico em ordem de relevância e o dicionário de escores.
# As quatro colunas saem como arrays de uma vez — o acesso escalar por
# ``.loc`` custava quatro buscas de rótulo por documento.
def _escores_do_topico(df_seg: pd.DataFrame, idx_no_topico: list) -> tuple[list, dict]:
    bloco = df_seg.loc[idx_no_topico, ["N-TF-IDF", "N-Simi", "Chi2", "Escore"]]
    bloco = bloco.sort_values("Escore", ascending=False)
    ordered = [int(i) for i in bloco.index]
    valores = bloco.to_numpy(dtype=float)
    scores = {
        doc_id: tuple(_escore_finito(valores[k, c]) for c in range(4))
        for k, doc_id in enumerate(ordered)
    }
    return ordered, scores


# Escore pronto para o JSON. NaN ou infinito vira ``None``, que o front já
# trata como "sem escore": o JSON não aceita não-finitos, e um único NaN
# derrubava a página inteira de textos com 500.
def _escore_finito(valor) -> float | None:
    valor = float(valor)
    return valor if np.isfinite(valor) else None


# Garante as colunas de escore nos documentos do modelo. Restaurar do
# parquet evita o recálculo caro de ``set_escores_topicos`` a cada sessão.
#
# Roda sob a trava do modelo: um refino em paralelo (que derruba as colunas
# e apaga o parquet) poderia terminar no meio deste cálculo, que então
# regravaria colunas e arquivo com os escores de antes do refino.
def _df_documentos_com_escores(session: JobSession, ia) -> pd.DataFrame:
    df_docs = _df_documentos_do_modelo(ia.modelo)
    if all(c in df_docs.columns for c in _SCORE_COLS):
        return df_docs
    with getattr(session, "modelo_lock", None) or contextlib.nullcontext():
        modelo = ia.modelo
        df_docs = _df_documentos_do_modelo(modelo)
        if all(c in df_docs.columns for c in _SCORE_COLS):
            return df_docs
        if getattr(modelo, "topicos_chi2", None) is None:
            modelo.set_topicos_chi2()
        impressao = impressao_dos_escores(modelo)
        if not _try_restore_scores(session, df_docs, impressao):
            modelo.set_escores_topicos()
            _persist_scores(session, df_docs, impressao)
    return df_docs


# Lista de metadados por documento, degradando para vazio em corpora
# só-texto. Memoizada no modelo: a lista cobre o corpus inteiro e não muda
# depois do stage de modelo, mas era reconstruída a cada requisição de
# texto — dummies e ``iterrows`` sobre todas as linhas para usar as dez da
# janela. Custava 0,6 s em 10 mil documentos e 3,6 s em 30 mil.
def _metadados_docs(modelo, n_docs: int):
    cached = getattr(modelo, "_lista_metadados_docs_cache", None)
    if cached is not None:
        return cached
    try:
        lista = modelo._get_lista_metadados_docs()
    except (AttributeError, KeyError, ValueError):
        lista = [[] for _ in range(n_docs)]
    modelo._lista_metadados_docs_cache = lista
    return lista


# Variáveis que o χ² associou ao tópico. Só a sobre-representação entra:
# χ² positivo quer dizer "aparece MAIS neste tópico do que no corpus", que
# é o que o negrito na linha de metadados promete. O negativo é achado
# também, mas de sinal oposto — marcá-lo igual faria o negrito dizer duas
# coisas contrárias.
#
# ``ensure_variaveis_associadas`` reconstrói o mapa quando o projeto foi
# reaberto do disco, e o memoriza no objeto de χ²: é calculado uma vez por
# modelo, não uma vez por página de textos.
def _metadados_associados(modelo, topic_n: int) -> set:
    chi2_obj = getattr(modelo, "chi2", None)
    if chi2_obj is None:
        return set()
    associadas = getattr(chi2_obj, "variaveis_associadas", None)
    if associadas is None and hasattr(chi2_obj, "ensure_variaveis_associadas"):
        associadas = chi2_obj.ensure_variaveis_associadas()
    if not associadas:
        return set()
    return {var for var, score in associadas.get(topic_n, []) if score and score > 0}


def _search_lower(search: str | None) -> str | None:
    return search.strip().lower() if search and search.strip() else None


# Envelope vazio, para tópico sem documentos ou janela fora do total.
def _resultado_vazio(topic_n, label, color, offset=0) -> HighlightedTextsResult:
    return HighlightedTextsResult(
        topic_n=topic_n,
        topic_label=label,
        topic_color=color,
        items=[],
        total=0,
        offset=offset,
    )


# Resolve a janela e monta os itens — o trecho final idêntico em todos os
# extratores por tópico.
def _janela(prep, key, matches, topic_n, label, color, offset, limit, restrict=None):
    modelo, reader, ordered, ctx = prep
    ids = resolve_matching_ids(modelo, reader, key, ordered, matches, restrict)
    janela = slice_window(ids, offset, limit)
    return HighlightedTextsResult(
        topic_n=topic_n,
        topic_label=label,
        topic_color=color,
        items=build_items(reader, janela, ctx, start_rank=offset + 1),
        total=len(ids),
        offset=offset,
    )


# Um documento do corpus pelo índice — o clique num ponto do mapa UMAP.
#
# Reusa o preâmbulo do tópico a que o documento pertence: mesmo
# vocabulário característico, mesmas marcas, mesma linha de metadados que
# a aba de documentos característicos mostra. O documento clicado é um
# item daquela lista, visto fora da janela de paginação — por isso a
# resposta é o mesmo envelope, com um item só, e o painel do front é o
# mesmo componente. Um documento não classificado cai no contexto de
# outliers, que não marca nada e é o certo: ali não há vocabulário de
# tópico para destacar.
def extract_document_text(session: JobSession, doc_index: int) -> HighlightedTextsResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    topicos = list(getattr(modelo, "topicos_lista", None) or [])
    if not 0 <= doc_index < len(topicos):
        raise coded(KeyError, "documentNotFound", index=doc_index)
    topic_n = int(topicos[doc_index])
    prep, label, color = _topic_text_context(session, topic_n, None)
    if prep is None:
        return _resultado_vazio(topic_n, label, color)
    _, reader, _, ctx = prep
    return HighlightedTextsResult(
        topic_n=topic_n,
        topic_label=label,
        topic_color=color,
        items=build_items(reader, [doc_index], ctx),
        total=1,
    )


def extract_highlighted_texts(
    session: JobSession,
    topic_n: int,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
) -> HighlightedTextsResult:
    prep, label, color = _topic_text_context(session, topic_n, search)
    if prep is None:
        return _resultado_vazio(topic_n, label, color, offset)
    modelo, reader, _, ctx = prep
    key = ("topic", topic_n, ctx.search_lower)
    matches = text_matcher(reader, None, ctx.search_lower)
    res = _janela(prep, key, matches, topic_n, label, color, offset, limit)
    res.bytes_per_doc = bytes_por_unidade(session, modelo, len(reader))
    return res


# Documentos de um tópico do modelo anterior à fusão — o clique numa folha
# do dendrograma pré-fusão. O tópico não existe mais: os documentos dele
# estão hoje nos tópicos que o absorveram, e cada item leva o seu
# (``doc_topic_n``). Marca e ordem vêm das palavras do tópico inicial,
# recalculadas pelo TF-IDF médio dos documentos dele (o N-TF-IDF); o
# vocabulário do tópico atual marcaria pelo que o tópico virou, não pelo
# que ele era. Só há escore de N-TF-IDF: N-Simi e χ² não foram guardados.
def extract_pre_fusion_texts(
    session: JobSession,
    topic_n: int,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
) -> HighlightedTextsResult:
    modelo, prep = _pre_fusion_text_context_base(session, topic_n)
    rotulo = nome_de_topico(topic_n)
    if prep is None:
        return _resultado_vazio(topic_n, rotulo, None, offset)
    reader, ordered, ctx_base = prep
    ctx = replace(ctx_base, search_lower=_search_lower(search))
    ids = resolve_matching_ids(
        modelo,
        reader,
        ("pre_fusion", topic_n, ctx.search_lower),
        ordered,
        text_matcher(reader, None, ctx.search_lower),
    )
    return HighlightedTextsResult(
        topic_n=topic_n,
        topic_label=rotulo,
        topic_color=None,
        items=build_items(
            reader,
            slice_window(ids, offset, limit),
            ctx,
            start_rank=offset + 1,
            topicos_por_doc=modelo.topicos_lista,
        ),
        total=len(ids),
        offset=offset,
        bytes_per_doc=bytes_por_unidade(session, modelo, len(reader)),
    )


# Preâmbulo do tópico pré-fusão, memoizado no mesmo cache dos tópicos
# atuais (chave própria): fundir e desfazer a fusão o descartam junto.
def _pre_fusion_text_context_base(session: JobSession, topic_n: int):
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    antes = getattr(modelo, "topicos_pre_fusao", None)
    if not antes:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))
    cache = getattr(modelo, "_topic_text_context_cache", None)
    if cache is None:
        cache = {}
        modelo._topic_text_context_cache = cache
    chave = ("pre_fusion", topic_n)
    if chave not in cache:
        cache[chave] = _montar_pre_fusion_text_context(session, modelo, antes, topic_n)
    return modelo, cache[chave]


# Constrói o preâmbulo do tópico pré-fusão. ``None`` sem documentos.
def _montar_pre_fusion_text_context(session: JobSession, modelo, antes, topic_n: int):
    idx = np.flatnonzero(np.asarray(antes) == topic_n)
    if not idx.size:
        return None
    ordered, escores, palavras = modelo.ranking_do_recorte(idx)
    vocabulario = set(palavras)
    ctx = SpanContext(
        dict_palavra_token=modelo._get_dict_palavra_token_no_topico(vocabulario),
        **_roteamento_por_lingua(session),
        set_tfidf=vocabulario,
        scores={i: (e, None, None, None) for i, e in zip(ordered, escores, strict=True)},
        metadata_por_doc=_metadados_docs(modelo, len(modelo.df_documentos)),
    )
    return _get_corpus_reader(session, modelo), ordered, ctx


# Textos do tópico que contêm a palavra alvo, com marca "target" nas
# ocorrências da palavra. Demais marcas (chi2/simi/tfidf) permanecem.
# ``search`` filtra adicionalmente por substring no corpus bruto e insere
# a marca "search" nos spans correspondentes.
# Como o termo será filtrado. Devolve ``(restrict, formas_para_varredura)``
# — exatamente um dos dois é não-nulo. Com o token no vocabulário do BoW o
# conjunto de documentos já vem pronto e nada precisa ser lido do disco;
# fora dele (stopword, ou corte por min_df/max_features) as formas voltam
# para a varredura por substring, que preserva o comportamento antigo.
def _restricao_por_termo(session, modelo, termo: str, formas: set, caixa_preservada=False):
    docs = _docs_com_token(session, modelo, _token_do_termo(modelo, termo, caixa_preservada))
    return (None, formas) if docs is None else (docs, None)


# Interseção tolerante a ``None`` — um lado resolvido pelo BoW e o outro
# pela varredura ainda restringe pelo lado que resolveu.
def _interseccao(a: set | None, b: set | None) -> set | None:
    if a is None:
        return b
    return a if b is None else a & b


# ``term`` é o chip de especificidade ativo (``_aplicar_chip``).
def extract_word_texts(
    session: JobSession,
    topic_n: int,
    word: str,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
    term: str | None = None,
) -> HighlightedTextsResult:
    prep, label, color = _topic_text_context(session, topic_n, search)
    if prep is None:
        return _resultado_vazio(topic_n, label, color, offset)
    modelo, reader, ordered, ctx = prep
    ctx.target_forms, ctx.target_forms_por_lingua = _alvos_do_termo(word, ctx)
    restrict, formas_scan = _restricao_por_termo(
        session, modelo, word, ctx.target_forms, ctx.caixa_preservada
    )
    ctx, restrict = _aplicar_chip(session, modelo, ctx, term, restrict)
    key = ("word", topic_n, chave_da_forma(word, ctx), term, ctx.search_lower)
    matches = text_matcher(
        reader, formas_scan, ctx.search_lower, caixa_preservada=ctx.caixa_preservada
    )
    prep = (modelo, reader, ordered, ctx)
    return _janela(prep, key, matches, topic_n, label, color, offset, limit, restrict)


# Pedido do modal de coocorrência com janela: os dois termos (tokens do
# vocabulário, como estão na rede), as formas de superfície de cada um
# para o realce, a janela e se a lista leva também os documentos em que o
# par nunca fica a até ``janela`` termos.
@dataclass(frozen=True)
class _PedidoDoPar:
    termo_a: str
    termo_b: str
    formas_a: set
    formas_b: set
    janela: int
    todos: bool


# Ocorrências de cada termo do par no texto processado do documento, na
# ordem, com a resposta a "o outro termo está a até ``janela`` termos?".
# As posições saem da mesma função que conta a coocorrência da rede
# (``networks/words.py``), e a janela é a mesma conta de
# ``_vizinhos_na_janela``: é o que faz a lista do modal bater com o N da
# ligação.
def _ocorrencias_do_par(texto_processado: str, termo_a: str, termo_b: str, janela: int):
    from iatexto.steps.model.utils.topic_model.networks.npmi import (
        _ocorrencias_por_posicao,
    )

    termos = {termo_a, termo_b}
    tamanhos = sorted({termo.count(" ") + 1 for termo in termos})
    tokens = PADRAO_TERMO_PROCESSADO.findall(texto_processado)
    ocorrencias = _ocorrencias_por_posicao(tokens, termos, tamanhos)
    pos_a = [i for i, achados in sorted(ocorrencias.items()) if termo_a in achados]
    pos_b = [i for i, achados in sorted(ocorrencias.items()) if termo_b in achados]
    perto_a = [any(abs(i - j) <= janela for j in pos_b) for i in pos_a]
    perto_b = [any(abs(i - j) <= janela for j in pos_a) for i in pos_b]
    return perto_a, perto_b


# Divide os documentos com os dois termos entre os que têm o par na janela
# e os demais, preservando a ordem de exibição, e guarda as ocorrências
# de cada um para o realce por distância.
def _separar_pela_janela(modelo, ids: list[int], par: _PedidoDoPar):
    processado = modelo.iatexto.corpus.processado
    perto, longe, ocorrencias = [], [], {}
    for i in ids:
        texto = str(processado[i]) if processado is not None and i < len(processado) else ""
        ocorrencias[i] = _ocorrencias_do_par(texto, par.termo_a, par.termo_b, par.janela)
        (perto if any(ocorrencias[i][0]) else longe).append(i)
    return perto, longe, ocorrencias


# Fecha a janela do modal de coocorrência: os documentos com o par na
# janela primeiro e, com ``todos``, os demais depois, marcados com
# ``out_of_window``. A resposta leva as duas contagens (o n e o N do título)
# e o realce por distância (``janela_do_par`` em ``texts.py``).
def _janela_do_par(
    modelo, reader, ctx, ids, par: _PedidoDoPar, offset, limit, topicos_por_doc=None, **envelope
):
    perto, longe, ocorrencias = _separar_pela_janela(modelo, ids, par)
    lista = perto + longe if par.todos else perto
    ctx.janela_do_par = (par.formas_a, par.formas_b, ocorrencias)
    fora = set(longe)
    itens = build_items(
        reader, slice_window(lista, offset, limit), ctx, offset + 1, topicos_por_doc
    )
    for item in itens:
        item.out_of_window = int(item.doc_id) in fora
    return HighlightedTextsResult(
        **envelope,
        items=itens,
        total=len(lista),
        offset=offset,
        pair_near=len(perto),
        pair_any=len(ids),
    )


# Textos do tópico com coocorrência de dois termos (duplo-clique numa
# aresta da rede de palavras). Ambos os termos recebem a marca "target".
# Ordena pelo score médio do tópico — textos mais representativos que
# contenham os dois termos simultaneamente.
def extract_edge_texts(
    session: JobSession,
    topic_n: int,
    word_a: str,
    word_b: str,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
    janela: int | None = None,
    todos: bool = False,
) -> HighlightedTextsResult:
    prep, label, color = _topic_text_context(session, topic_n, search)
    if prep is None:
        return _resultado_vazio(topic_n, label, color, offset)
    modelo, reader, _, ctx = prep
    formas_a, por_lingua_a = _alvos_do_termo(word_a, ctx)
    formas_b, por_lingua_b = _alvos_do_termo(word_b, ctx)
    ctx.target_forms = formas_a | formas_b
    ctx.target_forms_por_lingua = {
        lingua: por_lingua_a.get(lingua, set()) | por_lingua_b.get(lingua, set())
        for lingua in set(por_lingua_a) | set(por_lingua_b)
    }
    restrict_a, scan_a = _restricao_por_termo(
        session, modelo, word_a, formas_a, ctx.caixa_preservada
    )
    restrict_b, scan_b = _restricao_por_termo(
        session, modelo, word_b, formas_b, ctx.caixa_preservada
    )
    key = (
        "edge",
        topic_n,
        chave_da_forma(word_a, ctx),
        chave_da_forma(word_b, ctx),
        ctx.search_lower,
    )
    matches = text_matcher(reader, scan_a, ctx.search_lower, scan_b, ctx.caixa_preservada)
    restrict = _interseccao(restrict_a, restrict_b)
    if not janela:
        return _janela(prep, key, matches, topic_n, label, color, offset, limit, restrict)
    ids = resolve_matching_ids(modelo, reader, key, prep[2], matches, restrict)
    par = _PedidoDoPar(word_a, word_b, formas_a, formas_b, janela, todos)
    return _janela_do_par(
        modelo, reader, ctx, ids, par, offset, limit,
        topic_n=topic_n, topic_label=label, topic_color=color,
    )


# Textos do tópico que carregam um valor de metadado — duplo-clique num nó
# de metadado ou numa aresta tópico↔metadado da rede enriquecida. O filtro
# é sobre os metadados do documento, não sobre o texto, então a leitura do
# corpus só acontece para a janela exibida (ou quando há busca livre).
# ``term`` é o chip de especificidade ativo (``_aplicar_chip``).
def extract_metadata_texts(
    session: JobSession,
    topic_n: int,
    value: str,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
    term: str | None = None,
) -> HighlightedTextsResult:
    prep, label, color = _topic_text_context(session, topic_n, search)
    if prep is None:
        return _resultado_vazio(topic_n, label, color, offset)
    modelo, reader, ordered, ctx = prep
    ctx, restrict = _aplicar_chip(session, modelo, ctx, term, None)
    key = ("metadata", topic_n, value, term, ctx.search_lower)
    matches = metadata_matcher(reader, ctx.metadata_por_doc, value, ctx.search_lower)
    prep = (modelo, reader, ordered, ctx)
    return _janela(prep, key, matches, topic_n, label, color, offset, limit, restrict)


# Preâmbulo das buscas sem recorte de tópico. Não há vocabulário nem
# scores tópico-agnósticos prontos, então a ordenação é pela posição no
# corpus e as únicas marcas possíveis são "target"/"search".
def _global_text_context(session: JobSession, search: str | None):
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    reader = _get_corpus_reader(session, modelo)
    ctx = SpanContext(
        dict_palavra_token=getattr(modelo.iatexto.corpus, "tokens_mapper", None) or {},
        **_roteamento_por_lingua(session),
        search_lower=_search_lower(search),
    )
    return modelo, reader, ctx


# Fecha a janela das buscas sem recorte de tópico. Sem recorte de tópico a
# ordem de exibição é a do corpus, então os ids do BoW entram já como
# candidatos — não há ordenação por escore a preservar, e o corpus inteiro
# nem chega a ser percorrido.
def _janela_global(modelo, reader, ctx, key, matches, offset, limit, restrict=None):
    candidatos = range(len(reader)) if restrict is None else sorted(restrict)
    ids = resolve_matching_ids(modelo, reader, key, candidatos, matches)
    janela = slice_window(ids, offset, limit)
    return HighlightedTextsResult(
        topic_n=None,
        topic_label="Corpus geral",
        topic_color=None,
        items=build_items(
            reader, janela, ctx, start_rank=offset + 1, topicos_por_doc=modelo.topicos_lista
        ),
        total=len(ids),
        offset=offset,
    )


# Textos do corpus inteiro que contêm a palavra alvo, sem recorte de
# tópico (aba "Corpus geral" do modal de textos na rede geral de
# palavras — usada quando a palavra não pertence a nenhum tópico, ou
# como visão complementar às abas por tópico). A linha de metadados
# continua aparecendo ali — só a marcação "associada" some, porque sem
# tópico de referência não há χ² contra o qual testar.
# ``term`` é o chip de especificidade ativo (``_aplicar_chip``); com ele o
# mapper fica, porque sem vocabulário de tópico a única marca que ele dá é
# a do próprio chip.
def extract_word_texts_global(
    session: JobSession,
    word: str,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
    term: str | None = None,
) -> HighlightedTextsResult:
    modelo, reader, ctx = _global_text_context(session, search)
    ctx.target_forms, ctx.target_forms_por_lingua = _alvos_do_termo(word, ctx)
    if not term:
        ctx.dict_palavra_token = {}
        ctx.mappers_por_lingua = {}
    ctx.metadata_por_doc = _metadados_docs(modelo, len(reader))
    restrict, formas_scan = _restricao_por_termo(
        session, modelo, word, ctx.target_forms, ctx.caixa_preservada
    )
    ctx, restrict = _aplicar_chip(session, modelo, ctx, term, restrict)
    key = ("gword", chave_da_forma(word, ctx), term, ctx.search_lower)
    matches = text_matcher(
        reader, formas_scan, ctx.search_lower, caixa_preservada=ctx.caixa_preservada
    )
    return _janela_global(modelo, reader, ctx, key, matches, offset, limit, restrict)


# Textos do corpus inteiro que carregam um valor de metadado, sem recorte
# de tópico (aba "Corpus geral" do modal de textos de variável). Sem
# tópico de referência não há "associada" para negritar, e sem vocabulário
# de tópico a marcação sai neutra — só "search" se aplica aqui.
# ``term`` como em ``extract_word_texts_global``.
def extract_metadata_texts_global(
    session: JobSession,
    value: str,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
    term: str | None = None,
) -> HighlightedTextsResult:
    modelo, reader, ctx = _global_text_context(session, search)
    if not term:
        ctx.dict_palavra_token = {}
        ctx.mappers_por_lingua = {}
    ctx.metadata_por_doc = _metadados_docs(modelo, len(reader))
    ctx, restrict = _aplicar_chip(session, modelo, ctx, term, None)
    key = ("gmetadata", value, term, ctx.search_lower)
    matches = metadata_matcher(reader, ctx.metadata_por_doc, value, ctx.search_lower)
    return _janela_global(modelo, reader, ctx, key, matches, offset, limit, restrict)


# Textos do corpus inteiro com coocorrência de dois termos, sem recorte
# de tópico (aba "Corpus geral" do modal de coocorrência).
def extract_edge_texts_global(
    session: JobSession,
    word_a: str,
    word_b: str,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
    janela: int | None = None,
    todos: bool = False,
) -> HighlightedTextsResult:
    modelo, reader, ctx = _global_text_context(session, search)
    formas_a, por_lingua_a = _alvos_do_termo(word_a, ctx)
    formas_b, por_lingua_b = _alvos_do_termo(word_b, ctx)
    ctx.target_forms = formas_a | formas_b
    ctx.target_forms_por_lingua = {
        lingua: por_lingua_a.get(lingua, set()) | por_lingua_b.get(lingua, set())
        for lingua in set(por_lingua_a) | set(por_lingua_b)
    }
    ctx.dict_palavra_token = {}
    ctx.mappers_por_lingua = {}
    ctx.metadata_por_doc = _metadados_docs(modelo, len(reader))
    restrict_a, scan_a = _restricao_por_termo(
        session, modelo, word_a, formas_a, ctx.caixa_preservada
    )
    restrict_b, scan_b = _restricao_por_termo(
        session, modelo, word_b, formas_b, ctx.caixa_preservada
    )
    key = ("gedge", chave_da_forma(word_a, ctx), chave_da_forma(word_b, ctx), ctx.search_lower)
    matches = text_matcher(reader, scan_a, ctx.search_lower, scan_b, ctx.caixa_preservada)
    restrict = _interseccao(restrict_a, restrict_b)
    if not janela:
        return _janela_global(modelo, reader, ctx, key, matches, offset, limit, restrict)
    candidatos = range(len(reader)) if restrict is None else sorted(restrict)
    ids = resolve_matching_ids(modelo, reader, key, candidatos, matches)
    par = _PedidoDoPar(word_a, word_b, formas_a, formas_b, janela, todos)
    return _janela_do_par(
        modelo, reader, ctx, ids, par, offset, limit,
        topic_n=None, topic_label="Corpus geral", topic_color=None,
        topicos_por_doc=modelo.topicos_lista,
    )


# --------------------------------------------------------------------- #
# Etapa 08 — Rede de tópicos enriquecida (palavras + metadados)           #
# --------------------------------------------------------------------- #


# As três listas de palavras características de um tópico, cada uma da sua
# fonte: N-TF-IDF do modelo, N-Simi das similaridades e χ² dos resultados do
# teste. Degrada por método em vez de tudo-ou-nada — se o χ² não voltou do
# cache em disco, as outras duas ainda aparecem no card, com o rótulo χ²
# apenas não marcando ninguém.
def _palavras_por_metodo(modelo, rede, topic_n: int) -> tuple[list, list, list]:
    def _da_fonte(fonte) -> list[str]:
        try:
            return [p for p, _ in (fonte or {}).get(topic_n, []) if p]
        except (AttributeError, TypeError, ValueError):
            return []

    tfidf = _da_fonte(getattr(modelo, "topicos_iatexto", None))
    simi = _da_fonte(getattr(modelo, "topicos_similaridades", None))
    chi2 = _da_fonte(getattr(modelo, "topicos_chi2", None))
    if not chi2:
        chi2 = _da_fonte(getattr(rede, "palavras_significativas_por_topico", None))
    return tfidf, simi, chi2


# Variáveis de metadado associadas a cada tópico pelo χ², da mais
# associada à menos. Sai do teste inteiro e não das ligações desenhadas:
# ``max_metadados_por_topico`` limita quantas viram nó, e uma lista
# recortada por isso diria que as demais não são significativas.
def _metadados_associados_por_topico(rede) -> dict[int, list[str]]:
    bruto = getattr(rede, "metadados_significativos_por_topico", None) or {}
    associados: dict[int, list[str]] = {}
    for topico, pares in bruto.items():
        try:
            ordenados = sorted(pares, key=lambda par: -float(par[1]))
            associados[int(topico)] = [str(nome) for nome, _ in ordenados[:MAX_TOP_METADATA_CARD]]
        except (IndexError, TypeError, ValueError):
            continue
    return associados


# Constrói a rede tópico-palavra-metadado para renderização vis.js.
# Três tipos de nó: tópicos, palavras características (χ²) e metadados
# significativos (χ²). Todos os parâmetros de configuração do grafo
# (MST, ligações complementares, comunidades, percentis) são expostos
# como overrides opcionais — ``None`` cai no default do config do job.
#
# Campos enriquecidos por tipo:
#   topic    — centralidades normalizadas (degree/closeness/betweenness/
#              eigenvector), community, top_words (união dos três métodos
#              ordenada por convergência), as listas words_tfidf/
#              words_simi/words_chi2 que marcam cada palavra e
#              top_metadata (variáveis associadas pelo χ², independentes
#              do corte que limita quantas viram nó)
#   word     — f_count (ocorrências entre os documentos retidos),
#              topic_connections
#   metadata — apenas campos base
def extract_enriched_topics_network(session: JobSession, **kwargs):
    return _rede_cacheada(
        session,
        ("enriched", _chave_de_params(kwargs)),
        kwargs.get("coletor"),
        lambda: _construir_enriched_topics_network(session, **kwargs),
    )


def _construir_enriched_topics_network(
    session: JobSession,
    *,
    max_palavras_por_topico: int | None = None,
    max_metadados_por_topico: int | None = None,
    arvore_maxima: bool | None = None,
    ligacoes_complementares: bool | None = None,
    percentil_min_ligacoes: int | None = None,
    percentil_min_complementares: int | None = None,
    identificar_comunidades: bool | None = None,
    metodo_comunidades: str | None = None,
    resolucao: float | None = None,
    eliminar_palavras_repetidas: bool | None = None,
    min_count_topicos: int | None = None,
    min_count_palavras: int | None = None,
    min_count_metadados: int | None = None,
    rotulo_do_topico: bool | None = None,
    metadados_selecionados: list[str] | None = None,
    centralidade_pos_mst: bool = True,
    manter_conectada: bool = True,
    coletor: dict | None = None,
    exibir_metadados: bool | None = None,
    categorias_excluidas: list[str] | None = None,
) -> EnrichedTopicsNetworkResult:
    import networkx as nx
    from iatexto.steps.model.utils.topic_model.networks.topics import (
        RedeTopicos,
        get_args_rede_topicos,
    )

    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")

    # Garante chi² antes de construir a rede — sem chi² não há palavras
    # nem metadados significativos pra anexar aos tópicos.
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    # Reusa o montador de argumentos da rede (mesma matriz de similaridades
    # + counts que o pipeline do relatório HTML usa).
    simi_topicos_df, counts_topicos = get_args_rede_topicos(modelo.iatexto)

    rede = RedeTopicos(modelo.iatexto, simi_topicos_df, counts_topicos)

    # Overrides na instância (não mutar ``kwargs_rede_topicos``
    # compartilhado entre chamadas).
    if max_palavras_por_topico is not None:
        rede.max_palavras_por_topico = int(max_palavras_por_topico)
    if max_metadados_por_topico is not None:
        rede.max_metadados_por_topico = int(max_metadados_por_topico)
    if arvore_maxima is not None:
        rede.arvore_maxima = int(arvore_maxima)
    if ligacoes_complementares is not None:
        rede.ligacoes_complementares = int(ligacoes_complementares)
    if percentil_min_ligacoes is not None:
        rede.percentil_min_ligacoes = int(percentil_min_ligacoes)
    if percentil_min_complementares is not None:
        rede.percentil_min_complementares = int(percentil_min_complementares)
    if identificar_comunidades is not None:
        rede.identificar_comunidades = int(identificar_comunidades)
    if metodo_comunidades is not None:
        rede.metodo_comunidades = str(metodo_comunidades)
    if resolucao is not None:
        rede.resolucao = float(resolucao)
    rede.centralidade_pos_mst = bool(centralidade_pos_mst)
    rede.manter_conectada = bool(manter_conectada)
    if eliminar_palavras_repetidas is not None:
        rede.eliminar_palavras_repetidas = int(eliminar_palavras_repetidas)
    if min_count_topicos is not None:
        rede.min_count_topicos = int(min_count_topicos)
    if min_count_palavras is not None:
        rede.min_count_palavras = int(min_count_palavras)
    if min_count_metadados is not None:
        rede.min_count_metadados = int(min_count_metadados)
    if rotulo_do_topico is not None:
        rede.rotulo_do_topico = bool(rotulo_do_topico)
    if metadados_selecionados is not None:
        rede.metadados_selecionados = (
            _resolver_metadados_selecionados(session, metadados_selecionados) or None
        )
        # Lista vazia na config salva é "nenhuma variável marcada", e o pacote
        # exportado a recebe direto. A rota nunca a envia: traduz para ``None``.
        if not metadados_selecionados:
            rede.max_metadados_por_topico = 0
    # Interruptor "Variáveis" desligado: a rede sai sem nós de variável.
    # ``None`` (config salva sem o campo) não mexe.
    if exibir_metadados is False:
        rede.max_metadados_por_topico = 0
    if categorias_excluidas:
        rede.categorias_excluidas = list(categorias_excluidas)
    # Recalcula chi² com novos limiares de contagem antes de construir o grafo
    rede.palavras_significativas_por_topico, rede.metadados_significativos_por_topico = (
        rede._set_resultados_chi2()
    )

    # Constrói subgrafo de tópicos (com centralidades + MST + ligações
    # complementares). ``get_grafo_nx`` popula ``rede.centralidades``
    # com as quatro métricas normalizadas — lidas logo abaixo.
    grafo = rede.get_grafo_nx()
    topic_ids = [node for node in grafo.nodes(data=False)]

    # Extrai centralidades normalizadas (0–1) calculadas por get_grafo_nx.
    centralidades = rede.centralidades or {}

    # Palavras características por tópico, pelos três métodos. A lista
    # plana `top_words` é a união ordenada por grau de convergência (quantos
    # dos três selecionam a palavra), a mesma medida que dá o tom da cor na
    # nuvem, e no empate pela melhor posição da palavra em qualquer das três
    # listas (``ordem_dos_termos_do_topico``); as três listas acompanham para
    # o front marcar cada palavra.
    words_por_topico: dict[int, tuple[list[str], list[str], list[str]]] = {}
    top_words_por_topico: dict[int, list[str]] = {}
    for tid in topic_ids:
        topic_n = int(tid)
        listas = _palavras_por_metodo(modelo, rede, topic_n)
        w_tfidf, w_simi, w_chi2 = listas
        vocab = set(w_tfidf) | set(w_simi) | set(w_chi2)
        if not vocab:
            continue
        words_por_topico[topic_n] = listas
        top_words_por_topico[topic_n] = ordem_dos_termos_do_topico(*listas)[:MAX_TOP_WORDS_CARD]

    metadados_por_topico = _metadados_associados_por_topico(rede)

    # Comunidades sobre o subgrafo só-de-tópicos antes de adicionar
    # palavras/metadados (community detection ficaria ruidosa misturando
    # tipos de nó). ``centralidade_pos_mst`` escolhe entre o subgrafo do
    # desenho e o de antes da redução, a mesma escolha que a centralidade
    # faz — as duas medidas têm de descrever a mesma rede.
    community_of_topic: dict[int, int] = {}
    modularidade_q: float | None = None
    if rede.identificar_comunidades:
        base = _grafo_de_medidas(rede, grafo)
        topic_subgraph = base.subgraph([i for i in topic_ids if i in base]).copy()
        comunidades = rede.get_comunidades_nx(topic_subgraph)
        modularidade_q = modularidade(topic_subgraph, comunidades)
        for cid, members in enumerate(comunidades):
            for node_id in members:
                community_of_topic[int(node_id)] = cid

    # Enriquece com palavras (TF-IDF → Simi → χ²) + metadados (χ²).
    # Nesta ordem: TF-IDF adiciona relevância geral, simi
    # acumula peso semântico nas arestas existentes ou cria novas,
    # chi² completa com palavras estatisticamente características.
    # As três lentes compartilham um único ranking por tópico (scores
    # min-max normalizados e somados) — ``max_palavras_por_topico``
    # limita o total de palavras únicas no grafo, não cada lente.
    palavras_permitidas = rede._selecionar_palavras_por_topico(topic_ids)
    rede._add_nodes_edges_palavras_tfidf(grafo, topic_ids, palavras_permitidas)
    rede._add_nodes_edges_palavras_simi(grafo, topic_ids, palavras_permitidas)
    rede._add_nodes_edges_palavras_chi2(grafo, topic_ids, palavras_permitidas)
    rede._add_nodes_edges_metadados_chi2(grafo, topic_ids)

    # Remove palavras conectadas a múltiplos tópicos (preserva apenas
    # as univocamente associadas).
    if rede.eliminar_palavras_repetidas:
        nodes_palavras = [n for n, data in grafo.nodes(data=True) if data.get("tipo") == "palavra"]
        for node in nodes_palavras:
            if grafo.degree(node) > 1:
                grafo.remove_node(node)

    # Posição 2D inicial apenas — o frontend (vis.js) reposiciona os
    # nós via physics assim que a rede monta, então um layout barato
    # O(V) basta como seed (evita nós sobrepostos no primeiro frame);
    # o custo iterativo do spring_layout seria descartado de qualquer forma.
    pos = nx.circular_layout(grafo)

    # Frequências (F) dos documentos retidos — a rede de tópicos é estatística
    # do modelo, então a base exclui outliers. stats_vocabulario_df, que cobre
    # o corpus inteiro, serve só à rede global de palavras.
    F_counts_retidos = getattr(rede, "F_counts_retidos", None) or {}

    # Tópico dono de cada palavra ligada a mais de um tópico no desenho.
    vizinhos_topicos = {
        node_key: [
            int(nb) for nb in grafo.neighbors(node_key) if grafo.nodes[nb].get("tipo") == "topico"
        ]
        for node_key, data in grafo.nodes(data=True)
        if data.get("tipo") == "palavra"
    }
    donos = _topicos_donos(
        modelo,
        {
            str(grafo.nodes[k].get("label", k)): v
            for k, v in vizinhos_topicos.items()
            if v
        },
    )

    nodes: list[EnrichedTopicNode] = []
    node_key_to_idx: dict[object, int] = {}
    for pos_idx, (node_key, data) in enumerate(grafo.nodes(data=True)):
        tipo = data.get("tipo", "topico")
        x, y = pos[node_key]
        count = int(data.get("value", 0))
        label = str(data.get("label", node_key))
        if tipo == "topico":
            topic_n = int(node_key)
            nodes.append(
                EnrichedTopicNode(
                    kind="topic",
                    id=str(topic_n),
                    label=label,
                    x=float(x),
                    y=float(y),
                    count=count,
                    topic_n=topic_n,
                    community=community_of_topic.get(topic_n),
                    **_centralidades_do_no(centralidades, topic_n),
                    top_words=top_words_por_topico.get(topic_n),
                    top_metadata=metadados_por_topico.get(topic_n) or None,
                    words_tfidf=words_por_topico.get(topic_n, ([], [], []))[0] or None,
                    words_simi=words_por_topico.get(topic_n, ([], [], []))[1] or None,
                    words_chi2=words_por_topico.get(topic_n, ([], [], []))[2] or None,
                )
            )
        elif tipo == "palavra":
            # f_count: ocorrências (F) da palavra entre os documentos retidos.
            f_count: int | None = F_counts_retidos.get(label)
            # topic_connections: tópicos vizinhos (int) da palavra no grafo;
            # primary_topic: o dono dela para a cor (``_topicos_donos``).
            topic_connections = vizinhos_topicos.get(node_key, [])
            primary_topic = donos.get(label) if topic_connections else None
            nodes.append(
                EnrichedTopicNode(
                    kind="word",
                    id=str(node_key),
                    label=label,
                    x=float(x),
                    y=float(y),
                    count=count,
                    topic_n=None,
                    community=None,
                    f_count=f_count,
                    topic_connections=topic_connections or None,
                    primary_topic=primary_topic,
                )
            )
        elif tipo == "metadado":
            # topic_connections: tópicos que o χ² associou ao metadado. O
            # card os lista como links e cada um abre a aba do modal com os
            # textos daquele tópico que carregam esta categoria.
            nodes.append(
                EnrichedTopicNode(
                    kind="metadata",
                    id=str(node_key),
                    label=label,
                    x=float(x),
                    y=float(y),
                    count=count,
                    topic_n=None,
                    community=None,
                    topic_connections=[
                        int(nb)
                        for nb in grafo.neighbors(node_key)
                        if grafo.nodes[nb].get("tipo") == "topico"
                    ]
                    or None,
                )
            )
        else:
            # Tipo desconhecido — não deveria ocorrer; pula pra não
            # quebrar a resposta.
            continue
        node_key_to_idx[node_key] = pos_idx

    contagens = _contagens_das_arestas_enriquecidas(rede, grafo)
    edges: list[EnrichedTopicEdge] = []
    for u, v, edata in grafo.edges(data=True):
        src = node_key_to_idx.get(u)
        tgt = node_key_to_idx.get(v)
        if src is None or tgt is None:
            continue
        n_docs, sig = contagens.get((u, v), (None, None))
        tipo = _tipo_de_aresta_enriquecida(grafo, u, v)
        ponte = bool(edata.get("ponte"))
        edges.append(
            EnrichedTopicEdge(
                source=src,
                target=tgt,
                weight=float(edata.get("weight", 0.0)),
                weight_raw=_float_ou_none(edata.get("peso_bruto")),
                weight_scaled=_float_ou_none(edata.get("peso_escalado")),
                kind=tipo,
                label=str(edata.get("label", "")),
                n_docs=n_docs,
                sig=sig,
                tfidf=_float_ou_none(edata.get("tfidf")),
                simi=_float_ou_none(edata.get("simi")),
                simi_scaled=_float_ou_none(edata.get("simi_escalado")),
                chi2=_float_ou_none(edata.get("chi2")),
                chi2_scaled=_float_ou_none(edata.get("chi2_escalado")),
                na_arvore=(
                    _veio_da_arvore(rede, u, v) if tipo == "topic-topic" and not ponte else None
                ),
                bridge=ponte,
            )
        )

    _coletar_arestas(rede, grafo, coletor, tipo_de=_tipo_de_aresta_enriquecida)
    _coletar_completo_de_topicos(rede, grafo, coletor, nodes)
    return EnrichedTopicsNetworkResult(
        nodes=nodes,
        edges=edges,
        n_topics=sum(1 for n in nodes if n.kind == "topic"),
        n_words=sum(1 for n in nodes if n.kind == "word"),
        n_metadata=sum(1 for n in nodes if n.kind == "metadata"),
        centrality_base="desenhado" if centralidade_pos_mst else "completo",
        n_components=int(rede.n_componentes),
        n_bridges=len(rede.pontes),
        modularity=modularidade_q,
    )


# --------------------------------------------------------------------- #
# Etapa 07 — Refinamento (redução de outliers, fusão, labels)             #
# --------------------------------------------------------------------- #


# Snapshot de quais ações one-shot de refine já dispararam.
#
# Tanto ``reduzir_outliers_similaridade`` quanto ``fundir_topicos``
# setam uma flag sticky no modelo (``reduziu_outliers``,
# ``fusao_realizada``) e recusam rodar pela segunda vez. O frontend
# precisa desse estado para desabilitar botões que de outra forma
# retornariam 409.
def get_refine_state(session: JobSession) -> RefineState:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        return RefineState(outliers_reduced=False, fusion_applied=False)
    outliers_reduced = bool(getattr(modelo, "reduziu_outliers", False))
    fusion_applied = bool(getattr(modelo, "fusao_realizada", False))
    excluded = getattr(modelo, "rotulos_topicos_excluidos", ()) or ()
    snapshot_estado = getattr(modelo, "estado_refino_no_snapshot", None)
    contagem_antes = getattr(modelo, "contagem_classificados_antes_reducao_outliers", None)
    return RefineState(
        outliers_reduced=outliers_reduced,
        custom_labels={
            int(topico): str(rotulo).split(" - ", 1)[-1]
            for topico, rotulo in (getattr(modelo, "rotulo_mapper", None) or {}).items()
        },
        original_labels=_rotulos_do_original(modelo),
        fusion_applied=fusion_applied,
        # Já com o número de exibição: é frase pronta, não chave — os dois
        # consumidores (o card de exclusão da Etapa 07 e o relatório) a
        # imprimem inteira, e nenhum resolve tópico por ela.
        excluded_labels=[com_prefixo_de_exibicao(label) for label in excluded],
        can_restore_excluded=(
            getattr(modelo, "topicos_lista_original", None) is not None
            and snapshot_estado == (outliers_reduced, fusion_applied)
        ),
        pre_fusion_topics=_pre_fusion_topics(modelo),
        fusion_manual=bool(getattr(modelo, "fusao_manual", False)),
        metodo_chd=getattr(modelo, "chd", None) is not None,
        can_restore_fusion=(
            fusion_applied
            and getattr(modelo, "estado_pre_fusao", None) is not None
            and bool(getattr(modelo, "topicos_pre_fusao", None))
        ),
        outliers_reduced_before_fusion=bool(
            getattr(modelo, "outliers_reduzidos_antes_da_fusao", False)
        ),
        can_restore_outliers=bool(
            getattr(modelo, "pode_restaurar_outliers", lambda: False)()
        ),
        n_classified_before_outlier_reduction=contagem_antes[0] if contagem_antes else None,
        n_total_before_outlier_reduction=contagem_antes[1] if contagem_antes else None,
        outlier_threshold=getattr(modelo, "limiar_reducao_outliers", None) if outliers_reduced else None,
        outliers_reassigned=_realocados_por_topico(modelo),
        journal=[RefineJournalEntry(**e) for e in refine_journal.summary(session)],
    )


# Documentos que a redução de outliers levou a cada tópico. Modelo gravado
# antes de o método existir não tem o que contar.
def _realocados_por_topico(modelo) -> dict[int, int]:
    contar = getattr(modelo, "realocados_por_topico", None)
    return contar() if callable(contar) else {}


# Rótulo de cada tópico no Original, escrito ou automático, sem prefixo:
# o que a tela mostra quando não há máscara. Com uma ativa, é o que
# "preencher com o Original" copia e o que aparece na grade do Original.
def _rotulos_do_original(modelo) -> dict[int, str]:
    sem_mascara = getattr(modelo, "_rotulos_sem_mascara", None)
    if not callable(sem_mascara):
        return {}
    unicos = sorted({int(t) for t in modelo.bertopic.topics_})
    return {
        t: str(r).split(" - ", 1)[-1]
        for t, r in zip(unicos, sem_mascara(), strict=False)
        if t != -1
    }


# Rótulos pré-fusão como a tela os mostra: os do Original com a camada da
# máscara ativa por cima. Modelo sem o método (dublês de teste) lê a lista
# crua.
def _rotulos_pre_fusao_exibidos(modelo) -> list:
    exibidos = getattr(modelo, "rotulos_pre_fusao_exibidos", None)
    if callable(exibidos):
        return exibidos()
    return list(getattr(modelo, "rotulos_pre_fusao", None) or [])


# Tópicos do modelo pré-fusão com o rótulo que o dendrograma pré-fusão
# exibe hoje, e o tamanho (documentos) no instante do snapshot. Lista
# vazia enquanto a fusão não rodou. O prefixo numérico de cada rótulo é
# o id do tópico original — a lista inclui o rótulo do tópico -1
# (outliers), que não entra no editor nem tem tamanho reportado.
def _pre_fusion_topics(modelo) -> list[PreFusionTopic]:
    rotulos = _rotulos_pre_fusao_exibidos(modelo)
    tamanhos = getattr(modelo, "tamanhos_pre_fusao", None) or {}
    destinos = _destinos_pre_fusao(modelo)
    topicos: list[PreFusionTopic] = []
    for rotulo in rotulos:
        numero, _, texto = str(rotulo).partition(" - ")
        try:
            n = int(numero.strip())
        except ValueError:
            continue
        if n != -1:
            topicos.append(
                PreFusionTopic(
                    n=n,
                    label=texto or str(rotulo),
                    size=int(tamanhos.get(n, 0)),
                    merged_into=destinos.get(n),
                )
            )
    return topicos


# Para onde foram os documentos de cada tópico pré-fusão: pares
# ``(tópico atual, documentos)``, do maior para o menor, cruzando a
# atribuição guardada no snapshot com a de agora. O tópico atual -1 conta
# os documentos que uma exclusão posterior à fusão devolveu aos não
# classificados. Calculado na leitura, e não gravado na fusão, porque uma
# redução de outliers ou exclusão posterior renumera os tópicos. Vazio
# quando o snapshot é de uma versão que não guardava a atribuição.
def _partilha_pre_fusao(modelo) -> dict[int, list[tuple[int, int]]]:
    antes = getattr(modelo, "topicos_pre_fusao", None)
    bertopic = getattr(modelo, "bertopic", None)
    if not antes or bertopic is None or len(antes) != len(bertopic.topics_):
        return {}
    pares = np.column_stack([np.asarray(antes), np.asarray(bertopic.topics_)])
    pares = pares[pares[:, 0] != -1]
    if not len(pares):
        return {}
    unicos, contagens = np.unique(pares, axis=0, return_counts=True)
    partilha: dict[int, list[tuple[int, int]]] = {}
    for (origem, destino), contagem in zip(unicos.tolist(), contagens.tolist(), strict=True):
        partilha.setdefault(origem, []).append((destino, contagem))
    for lista in partilha.values():
        lista.sort(key=lambda par: (-par[1], par[0]))
    return partilha


# Tópico atual que recebeu a maior parte dos documentos de cada tópico
# pré-fusão — o primeiro da partilha que não seja o -1. Tópico cujos
# documentos foram todos excluídos depois fica sem destino.
def _destinos_pre_fusao(modelo) -> dict[int, int]:
    destinos: dict[int, int] = {}
    for origem, lista in _partilha_pre_fusao(modelo).items():
        destino = next((d for d, _ in lista if d != -1), None)
        if destino is not None:
            destinos[origem] = destino
    return destinos


# Gêmeo read-only de :func:`apply_refine_outliers`.
#
# Para cada outlier realocável (os de tópicos excluídos ficam de fora,
# como na redução), o tópico de centroide mais próximo e o cosseno V3 até
# ele, sem mutar o modelo. O frontend desenha o histograma, marca a
# referência (p20 do cosseno dos documentos classificados ao próprio
# tópico, valor inicial do τ) e mostra ao vivo quantos outliers serão
# realocados conforme o usuário escolhe o τ na Etapa 07. A realocação de
# fato continua em :func:`apply_refine_outliers`.
def extract_outliers_preview(session: JobSession) -> OutliersPreviewResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    vazio = OutliersPreviewResult(
        n_outliers=0, n_topics=0, best_similarities=[], best_topics=[], reference=None
    )
    if getattr(modelo, "bertopic", None) is None:
        return vazio
    outlier_ids = modelo._outliers_realocaveis()
    centroides = np.asarray(modelo.centroides_topicos)
    if not outlier_ids or centroides.size == 0:
        return vazio.model_copy(update={"n_outliers": len(outlier_ids)})
    destinos, melhores = modelo.destinos_dos_outliers(outlier_ids)
    return OutliersPreviewResult(
        n_outliers=len(outlier_ids),
        n_topics=int(centroides.shape[0]),
        best_similarities=[round(float(s), 4) for s in melhores],
        best_topics=[int(t) for t in destinos],
        reference=modelo.referencia_limiar_outliers(),
        member_quantiles=[round(q, 4) for q in modelo.quantis_dos_membros()],
    )


# Envelopa ``modelo.reduzir_outliers_similaridade``.
#
# Levanta ``RuntimeError`` se a proteção one-shot do modelo
# recusar (já reduzido, ou sem outliers a reduzir); a camada de rota
# mapeia isso para 409.
# Reescreve as chaves de tópico das máscaras com o de-para do refit que
# acabou de rodar.
#
# O modelo já remapeia o próprio ``rotulo_mapper`` (ver
# ``_remapear_rotulos``); as máscaras vivem em disco e não passariam por
# lá. Sem isto, trocar de máscara depois de uma redução de outliers ou de
# uma exclusão reescreveria os rótulos sobre os tópicos errados — e em
# silêncio, que é o pior jeito de errar um rótulo.
def _remapear_mascaras(session: JobSession, modelo) -> None:
    folder = getattr(session, "folder", None)
    de_para = getattr(modelo, "de_para_ultimo_refit", None)
    if folder is None or not de_para:
        return
    masks.remapear_topicos(folder.root, de_para)


# Guarda os rótulos de tópico das máscaras antes da primeira exclusão, e
# os devolve na restauração. A exclusão é a única operação reversível que
# descarta chave: o tópico excluído sai do de-para e o rótulo dele vai
# junto (ver ``masks.guardar_snapshot_de_exclusao``).
def _guardar_mascaras_da_exclusao(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is not None:
        masks.guardar_snapshot_de_exclusao(folder.root)


def _restaurar_mascaras_da_exclusao(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is not None:
        masks.restaurar_snapshot_de_exclusao(folder.root)


# Descarta o snapshot depois de fusão ou redução de outliers, que são as
# operações que o próprio modelo recusa restaurar depois
# (``estado_refino_no_snapshot``).
def _descartar_mascaras_da_exclusao(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is not None:
        masks.descartar_snapshot_de_exclusao(folder.root)


# Passa os rótulos de tópico das máscaras para o escopo pré-fusão.
#
# A fusão não tem de-para — N tópicos viram um —, e o próprio modelo
# descarta o ``rotulo_mapper`` nessa hora. Os tópicos nomeados continuam
# existindo no dendrograma pré-fusão, que é onde o trabalho sobrevive.
def _mover_mascaras_para_pre_fusao(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    masks.mover_para_pre_fusao(folder.root)


# Guarda nas máscaras o que desfazer a fusão vai precisar devolver.
def _guardar_mascaras_da_fusao(session: JobSession) -> None:
    folder = getattr(session, "folder", None)
    if folder is not None:
        masks.guardar_snapshot_de_fusao(folder.root)


# Desfaz a fusão nas máscaras. A camada da ativa volta ao modelo pela
# rota, em ``aplicar_mascara_ativa``.
def _desfazer_fusao_nas_mascaras(session: JobSession, de_para: dict[int, int]) -> None:
    folder = getattr(session, "folder", None)
    if folder is None:
        return
    masks.desfazer_fusao(folder.root, de_para)


# Repõe no modelo a camada da máscara ativa, lida de ``masks.json``.
#
# A máscara fica por cima dos rótulos do Original, sem tocá-los: antes ela
# era escrita no próprio ``rotulo_mapper``, e trocar de máscara (ou voltar
# ao Original) apagava o que o usuário tinha escrito no Original. Sem
# máscara, ou com a ativa defasada depois de um ``/run``, a camada sai: as
# chaves velhas poriam o rótulo de um tópico em outro.
#
# Devolve se a camada mudou. Gravar só vocabulário ou metadados não a
# muda, e aí nada é refeito no modelo nem regravado em disco.
def aplicar_mascara_ativa(session: JobSession) -> bool:
    modelo = _require_iatexto(session).modelo
    folder = getattr(session, "folder", None)
    if modelo is None or folder is None:
        return False
    doc = masks.ler(folder.root)
    ativa = doc["masks"].get(doc["active"]) if doc["active"] else None
    vale = ativa is not None and not ativa["stale"]
    topicos = masks.rotulos_de_topico(folder.root, "topics") if vale else {}
    pre_fusao = masks.rotulos_de_topico(folder.root, "pre_fusion") if vale else {}
    atuais = (
        getattr(modelo, "rotulos_mascara", None) or {},
        getattr(modelo, "rotulos_pre_fusao_mascara", None) or {},
    )
    if atuais == (topicos, pre_fusao):
        return False
    modelo.set_rotulos_da_mascara(topicos, pre_fusao)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)
    return True


def apply_refine_outliers(session: JobSession, min_similaridade: float) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    if getattr(modelo, "reduziu_outliers", False):
        raise coded(RuntimeError, "outliersAlreadyReduced")
    if getattr(modelo, "chd", None) is not None:
        raise coded(RuntimeError, "outliersChdUnavailable")
    bertopic = getattr(modelo, "bertopic", None)
    if bertopic is None or getattr(bertopic, "_outliers", 0) == 0:
        raise coded(RuntimeError, "noOutlierTopic")
    modelo.reduzir_outliers_similaridade(min_similaridade=min_similaridade)
    _remapear_mascaras(session, modelo)
    _descartar_mascaras_da_exclusao(session)
    _invalidate_scores(session, modelo.df_documentos)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)


# Envelopa ``modelo.restaurar_reducao_outliers``: os documentos
# realocados voltam a não classificados, refitando a partir da atribuição
# de antes da redução.
def apply_refine_outliers_restore(session: JobSession) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    modelo.restaurar_reducao_outliers()
    _remapear_mascaras(session, modelo)
    _invalidate_scores(session, modelo.df_documentos)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)


# Envelopa ``modelo.fundir_topicos``.
#
# Se ``n_topicos`` é dado e é menor que a contagem atual de tópicos, a
# fusão o usa; caso contrário, cai para ``distancia_corte``. O método do
# modelo retorna silenciosamente se a fusão já foi aplicada: expomos isso
# como ``RuntimeError`` para que a rota retorne 409 em vez de um 200
# enganoso.
def apply_refine_fusion(
    session: JobSession,
    distancia_corte: float | None,
    n_topicos: int | None,
    labels_pre_fusao: dict[int, str] | None = None,
) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    if getattr(modelo, "fusao_realizada", False):
        raise coded(RuntimeError, "fusionAlreadyApplied")
    if distancia_corte is None and n_topicos is None:
        raise RuntimeError("Forneça ``distancia_corte`` ou ``n_topicos``.")
    # Rótulos do modelo inicial precisam entrar ANTES da captura dos dados
    # pré-fusão: é ela que a Etapa 08 exibe, e o rótulo das folhas sai de
    # ``bertopic.custom_labels_`` no momento da captura.
    if labels_pre_fusao:
        apply_refine_labels(session, labels_pre_fusao)
    kwargs: dict[str, float | int] = {}
    if distancia_corte is not None:
        kwargs["distancia_corte"] = distancia_corte
    if n_topicos is not None:
        kwargs["n_topicos"] = n_topicos
    _capturar_dendrograma_pre_fusao(session, modelo, kwargs)
    modelo.fundir_topicos(**kwargs)
    # O ``fundir_topicos`` do modelo imprime "Não há tópicos a fundir"
    # e retorna sem virar ``fusao_realizada``; se isso aconteceu, é
    # um no-op suave, não um erro. A captura já foi gravada e precisa
    # sair: sem fusão não há "antes", e o arquivo faria o relatório e o
    # pacote mostrarem um dendrograma pré-fusão de uma fusão que não houve.
    if not getattr(modelo, "fusao_realizada", False):
        _apagar_dendrogramas_pre_fusao(session)
        return
    _guardar_mascaras_da_fusao(session)
    _mover_mascaras_para_pre_fusao(session)
    _descartar_mascaras_da_exclusao(session)
    _invalidate_scores(session, modelo.df_documentos)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)


# Apaga os dois payloads congelados do dendrograma pré-fusão.
def _apagar_dendrogramas_pre_fusao(session: JobSession) -> None:
    for arvore in ("similaridade", "chd"):
        caminho = _pre_fusion_data_path(session, arvore)
        if caminho is not None:
            caminho.unlink(missing_ok=True)


# Captura os DADOS do dendrograma PRÉ-fusão ANTES de a fusão mutar o
# bertopic — essa é a única janela em que ``distancias_topicos_x_topicos``
# ainda reflete o estado pré-fusão. Falha aqui não pode bloquear a fusão
# — logamos e seguimos sem a aba pré-fusão.
def _capturar_dendrograma_pre_fusao(session: JobSession, modelo, kwargs: dict) -> None:
    try:
        _write_pre_fusion_data(session, modelo.dados_dendrograma_pre_fusao(**kwargs))
    except Exception as exc:
        from iatexto._logging import get_logger

        get_logger(__name__).warning(
            "Pre-fusion dendrogram capture failed (report will omit it): %s", exc
        )
    _capturar_arvore_chd_pre_fusao(session, modelo)


# Congela a árvore da CHD de antes da fusão, se o método foi a CHD e ela
# ainda representava os tópicos; senão apaga a de uma fusão anterior.
def _capturar_arvore_chd_pre_fusao(session: JobSession, modelo) -> None:
    caminho = _pre_fusion_data_path(session, "chd")
    if caminho is None:
        return
    caminho.unlink(missing_ok=True)
    if getattr(modelo, "chd", None) is None or _arvore_chd_do_modelo(modelo) is None:
        return
    try:
        _write_pre_fusion_data(session, _calcular_dendrograma_chd(modelo), "chd")
    except Exception as exc:
        from iatexto._logging import get_logger

        get_logger(__name__).warning("Pre-fusion CHD tree capture failed: %s", exc)


# Envelopa ``modelo.fundir_topicos_por_selecao``.
#
# Mesmos efeitos colaterais da fusão CHA. O dendrograma pré-fusão também
# é capturado — a árvore do modelo anterior existe do mesmo jeito —, mas
# com limiar zero: não houve corte, e a figura sai sem linha nem cores
# de corte. ``grupos`` é a lista de ``(tópicos, rótulo)``; rótulo
# preenchido vira o nome do tópico novo.
def apply_refine_fusion_manual(
    session: JobSession,
    grupos: list[tuple[list[int], str]],
    labels_pre_fusao: dict[int, str] | None = None,
) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    if getattr(modelo, "fusao_realizada", False):
        raise coded(RuntimeError, "fusionAlreadyApplied")
    topicos_dos_grupos = [topicos for topicos, _ in grupos]
    modelo._validar_grupos_da_fusao(topicos_dos_grupos)
    if labels_pre_fusao:
        apply_refine_labels(session, labels_pre_fusao)
    _capturar_dendrograma_pre_fusao(session, modelo, {"distancia_corte": 0})
    novos = modelo.fundir_topicos_por_selecao(topicos_dos_grupos)
    _guardar_mascaras_da_fusao(session)
    _mover_mascaras_para_pre_fusao(session)
    _descartar_mascaras_da_exclusao(session)
    _rotular_grupos_fundidos(session, modelo, novos, [rotulo for _, rotulo in grupos])
    _invalidate_scores(session, modelo.df_documentos)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)


# Dá aos tópicos novos os rótulos escritos nos grupos. Com máscara ativa
# o rótulo vai para ela, como na aba Tópicos; sem, vai para o modelo.
# Durante o replay de um import a máscara já chega com o estado final e
# não é tocada.
def _rotular_grupos_fundidos(session, modelo, novos: list, rotulos: list[str]) -> None:
    dados = {
        int(n): str(r).strip()
        for n, r in zip(novos, rotulos, strict=True)
        if n is not None and str(r).strip()
    }
    if not dados:
        return
    modelo.set_novos_rotulos(dados)
    folder = getattr(session, "folder", None)
    if folder is None or refine_journal.replaying(session):
        return
    ativa = masks.ler(folder.root)["active"]
    if ativa:
        atuais = masks.rotulos(folder.root, "topics", ativa)
        novos_da_mascara = {**atuais, **{str(n): r for n, r in dados.items()}}
        masks.gravar_escopo(folder.root, ativa, "topics", novos_da_mascara)


# Envelopa ``modelo.restaurar_fusao``: volta ao modelo de antes da
# fusão, desfazendo junto a redução de outliers e as exclusões feitas
# depois dela. O dendrograma pré-fusão congelado deixa de ter sentido e é
# apagado.
def apply_refine_fusion_restore(session: JobSession) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    de_para = modelo.restaurar_fusao()
    _desfazer_fusao_nas_mascaras(session, de_para)
    _apagar_dendrogramas_pre_fusao(session)
    _invalidate_scores(session, modelo.df_documentos)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)


# Troca o vocabulário dos rótulos automáticos no modelo vivo, sem
# re-modelar e sem defasar etapa. Devolve a fonte anterior e os tópicos
# que recuaram para o N-TF-IDF. A prévia da Etapa 06 é refeita só antes
# do primeiro refinamento: depois, ela descreve um modelo que não está
# mais vivo, e os rótulos congelados de antes da fusão ficam com a fonte
# que valia na hora da fusão.
def apply_label_source(session: JobSession, fonte: str) -> tuple[str, list[int]]:
    from iatexto.api.internal.coherence import _modelo_refinado

    modelo = _require_iatexto(session).modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    anterior = getattr(modelo, "fonte_rotulos", None) or "ntfidf"
    modelo.aplicar_fonte_rotulos(fonte)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)
    if not _modelo_refinado(modelo):
        snapshot_initial_topics(session)
    return anterior, list(getattr(modelo, "topicos_com_recuo_rotulo", []) or [])


# Envelopa ``modelo.set_novos_rotulos``.
#
# Idempotente — pode ser chamado quantas vezes for para renomear
# tópicos. Dict vazio reverte para os nomes auto-gerados do BERTopic.
def apply_refine_labels(session: JobSession, labels: dict[int, str]) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    # Filtra para tópicos que existem no topic_info atual para evitar
    # KeyErrors no fundo do modelo se o frontend estiver
    # desatualizado.
    info = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    valid_topics = set(info[topic_col].astype(int).tolist())
    cleaned = {
        int(k): str(v).strip()
        for k, v in labels.items()
        if int(k) in valid_topics and str(v).strip()
    }
    modelo.set_novos_rotulos(cleaned)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)


# Modelo da sessão, desde que ``topic_n`` seja um tópico dele. Os não
# classificados não têm rótulo a editar.
def exigir_topico_rotulavel(session: JobSession, topic_n: int):
    modelo = _require_iatexto(session).modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    info = modelo.topicos_info
    validos = set(info[_detect_topic_column(info)].astype(int).tolist()) - {-1}
    if int(topic_n) not in validos:
        raise coded(KeyError, "topicNotFound", topic=numero_de_exibicao(topic_n))
    return modelo


# Troca (ou apaga, com rótulo vazio) o rótulo personalizado de UM tópico
# do Original e mantém os outros. ``set_novos_rotulos`` substitui o
# conjunto, então o conjunto parte do ``rotulo_mapper`` do backend, nunca
# do que a tela tem: um front defasado não apaga rótulo alheio. Devolve o
# conjunto gravado, que é o que o diário registra.
def apply_refine_topic_label(session: JobSession, topic_n: int, label: str) -> dict[int, str]:
    modelo = exigir_topico_rotulavel(session, topic_n)
    conjunto = {
        int(topico): str(rotulo).split(" - ", 1)[-1]
        for topico, rotulo in (modelo.rotulo_mapper or {}).items()
    }
    if label.strip():
        conjunto[int(topic_n)] = label.strip()
    else:
        conjunto.pop(int(topic_n), None)
    apply_refine_labels(session, conjunto)
    return conjunto


# Envelopa ``modelo.excluir_topicos``.
#
# Os documentos dos tópicos escolhidos voltam para -1 e o modelo é
# refitado, então tudo que deriva da atribuição de tópicos (escores em
# cache, relatório) é invalidado — como na redução de outliers.
def apply_refine_exclude(session: JobSession, topics: list[int]) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    _guardar_mascaras_da_exclusao(session)
    modelo.excluir_topicos(topics)
    _remapear_mascaras(session, modelo)
    _invalidate_scores(session, modelo.df_documentos)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)


# Envelopa ``modelo.restaurar_topicos_excluidos`` — desfaz todas as
# exclusões refitando a partir do snapshot anterior à primeira delas.
def apply_refine_restore_excluded(session: JobSession) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    modelo.restaurar_topicos_excluidos()
    _remapear_mascaras(session, modelo)
    _restaurar_mascaras_da_exclusao(session)
    _invalidate_scores(session, modelo.df_documentos)
    _invalidar_caches_do_modelo(modelo)
    _discard_cached_report(session)


# Envelopa ``modelo.set_rotulos_pre_fusao``.
#
# Renomeia os tópicos do modelo *inicial*, que só existem no snapshot
# pré-fusão. Não toca no modelo vivo: o efeito é apenas no dendrograma
# pré-fusão, que reaplica esses rótulos sobre a figura congelada. Dict
# vazio restaura os rótulos que valiam no momento da fusão.
def apply_refine_labels_pre_fusion(session: JobSession, labels: dict[int, str]) -> None:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    cleaned = {int(k): str(v).strip() for k, v in labels.items() if str(v).strip()}
    modelo.set_rotulos_pre_fusao(cleaned)
    _discard_cached_report(session)


# Indireção lazy para ``tasks.discard_cached_report`` — import no topo
# criaria ciclo (tasks importa schemas/results downstream). Cada
# operação de refinamento muta o modelo em memória, tornando o
# relatório HTML cacheado obsoleto.
def _discard_cached_report(session: JobSession) -> None:
    from iatexto.api.internal.tasks import discard_cached_report

    discard_cached_report(session)


__all__ = [
    "afc_em_cache",
    "aplicar_mascara_ativa",
    "apply_label_source",
    "apply_refine_exclude",
    "apply_refine_fusion",
    "apply_refine_fusion_manual",
    "apply_refine_fusion_restore",
    "apply_refine_labels",
    "apply_refine_labels_pre_fusion",
    "apply_refine_outliers",
    "apply_refine_outliers_restore",
    "apply_refine_restore_excluded",
    "apply_refine_topic_label",
    "exigir_topico_rotulavel",
    "extract_afc_figure_data",
    "extract_afc_summary",
    "extract_dendrogram",
    "extract_dendrogram_figure_data",
    "extract_dendrogram_pre_fusion_figure_data",
    "extract_embed_summary",
    "extract_enriched_topics_network",
    "extract_global_word_network",
    "extract_highlighted_texts",
    "extract_initial_topics",
    "extract_lexical",
    "extract_metadata_specificities",
    "extract_outliers_preview",
    "extract_pre_fusion_texts",
    "extract_time_series_data",
    "extract_time_series_terms",
    "extract_time_series_texts",
    "extract_topic_detail",
    "extract_topic_vocabulary",
    "extract_topics",
    "extract_umap",
    "extract_umap_figure_data",
    "extract_word_map_data",
    "extract_word_specificities",
    "extract_word_texts",
    "get_refine_state",
    "snapshot_initial_topics",
    "umap_em_cache",
]
