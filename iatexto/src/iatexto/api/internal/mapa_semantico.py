from __future__ import annotations
from typing import TYPE_CHECKING
import numpy as np
from iatexto.api.internal.results import (
    _require_iatexto,
    _resolver_metadados_selecionados,
    _vocabulario_do_modelo,
    extract_umap_figure_data,
    extract_word_map_data,
)
from iatexto.i18n import coded

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Mapa semântico dos resultados (Etapa 08): documentos, tópicos, termos e
# variáveis no mesmo plano. Não há
# projeção nova: documentos e termos saem do mesmo ajuste UMAP, gravado
# desde a Etapa 05, e tópicos e variáveis são a média das coordenadas dos
# documentos deles. Cada mapa da tela é um conjunto de parâmetros daqui; a
# figura é montada no frontend (src/charts/semantic_map.js). É o par da AC: os
# mesmos termos (os característicos), as mesmas contagens (só documentos
# classificados) e o mesmo piso das variáveis.


# Média das coordenadas dos documentos de cada tópico, todos eles e não só
# os plotados: a amostra não desloca o tópico. ``{tópico: [x, y(, z)]}``.
def centros_dos_topicos(coords: np.ndarray, topicos: np.ndarray) -> dict[int, list[float]]:
    return {
        int(n): coords[topicos == n].mean(axis=0).tolist() for n in np.unique(topicos) if n != -1
    }


# Mediana e desvio absoluto mediano de cada eixo sobre todos os documentos:
# o que o frontend usa para comprimir os extremos. Uma calibração só para
# todas as camadas e todos os mapas, qualquer que seja o recorte.
def escala_de_compressao(coords: np.ndarray) -> dict[str, list[float]]:
    centro = np.median(coords, axis=0)
    escala = np.median(np.abs(coords - centro), axis=0)
    escala[escala == 0] = 1.0
    return {"center": centro.tolist(), "scale": escala.tolist()}


# As variáveis no mapa: rótulos (com o ``*`` de metadado, como na AC),
# documentos de cada uma e a média das coordenadas deles. Só os documentos
# classificados contam, na posição e em N, e o piso vale dos dois lados, como
# na AC. Entram as escolhidas e, depois, as ``top_n`` de mais documentos (0 =
# todas). ``None`` sem nenhuma.
def variaveis_no_mapa(
    session: JobSession,
    coords: np.ndarray,
    topicos: np.ndarray,
    selecionadas: list[str] | None = None,
    excluidas: list[str] | None = None,
    top_n: int = 0,
) -> dict | None:
    from iatexto.steps.model.utils.afc import MIN_OCORRENCIAS_MODALIDADE
    from iatexto.steps.model.utils.chi2 import categoria_selecionada, dummies_de_variaveis

    modelo = _require_iatexto(session).modelo
    metadados = getattr(modelo, "metadados_df", None)
    if metadados is None or not len(metadados.columns):
        return None
    classificados = np.asarray(topicos) != -1
    matriz, rotulos = dummies_de_variaveis(
        metadados,
        getattr(modelo, "metadados_descritivas", None),
        modelo.df_documentos["Índice"].to_numpy()[classificados],
    )
    if not rotulos:
        return None
    variaveis = _resolver_metadados_selecionados(session, selecionadas)
    fora = set(excluidas or [])
    contagens = np.asarray(matriz.getnnz(axis=0))
    piso = MIN_OCORRENCIAS_MODALIDADE
    mantidas = np.array(
        [
            j
            for j, rotulo in enumerate(rotulos)
            if contagens[j] >= piso
            and matriz.shape[0] - contagens[j] >= piso
            and categoria_selecionada(rotulo, variaveis, fora)
        ],
        dtype=int,
    )
    if top_n > 0 and len(mantidas) > top_n:
        mantidas = np.sort(mantidas[np.argsort(-contagens[mantidas], kind="stable")[:top_n]])
    if not len(mantidas):
        return None
    recorte = (matriz.tocsc()[:, mantidas] != 0).astype(float)
    return {
        "labels": [f"*{rotulos[j]}" for j in mantidas],
        "count": [int(contagens[j]) for j in mantidas],
        "coords": np.asarray(recorte.T @ coords[classificados]) / contagens[mantidas][:, None],
    }


# Bloco de variáveis do payload, ou ``None``.
def _bloco_das_variaveis(variaveis: dict | None) -> dict | None:
    if variaveis is None:
        return None
    coords = variaveis["coords"]
    return {
        "labels": variaveis["labels"],
        "count": variaveis["count"],
        **{eixo: coords[:, i].tolist() for i, eixo in enumerate("xyz"[: coords.shape[1]])},
    }


# Todos os termos com vetor presentes em algum documento classificado:
# rótulos, coordenadas, N e F entre os classificados e ``dentro``, que marca
# os do mapa (os característicos de algum tópico e, deles, os ``top_n`` de
# maior N; 0 = todos).
def termos_do_mapa(session: JobSession, n_dim: int, top_n: int) -> dict:
    modelo = _require_iatexto(session).modelo
    dados = extract_word_map_data(session, dims=n_dim, min_n=0, com_formas=False)
    todos_n, todos_f = modelo._get_N_F_counts_retidos()
    coords = np.column_stack([dados[eixo] for eixo in "xyz"[:n_dim]])
    n = np.array([todos_n.get(termo, 0) for termo in dados["words"]], dtype=int)
    presentes = np.flatnonzero(n >= 1)
    rotulos = [dados["words"][i] for i in presentes]
    n = n[presentes]
    do_modelo = _vocabulario_do_modelo(modelo)
    dentro = np.fromiter((termo in do_modelo for termo in rotulos), bool, len(rotulos))
    if top_n > 0:
        ordem = np.argsort(np.where(dentro, -n, 1), kind="stable")[:top_n]
        mais_presentes = np.zeros(len(rotulos), dtype=bool)
        mais_presentes[ordem] = True
        dentro &= mais_presentes
    return {
        "labels": rotulos,
        "coords": coords[presentes],
        "count": n.tolist(),
        "freq": [int(todos_f.get(termo, 0)) for termo in rotulos],
        "dentro": dentro,
    }


# Bloco de termos do payload, ou ``None`` sem nenhum: os do mapa, com as
# formas de superfície nos documentos classificados.
def _bloco_dos_termos(session: JobSession, n_dim: int, top_n: int) -> dict | None:
    todos = termos_do_mapa(session, n_dim, top_n)
    posicoes = np.flatnonzero(todos["dentro"])
    if not len(posicoes):
        return None
    labels = [todos["labels"][i] for i in posicoes]
    coords = todos["coords"][posicoes]
    return {
        "labels": labels,
        "count": [todos["count"][i] for i in posicoes],
        "freq": [todos["freq"][i] for i in posicoes],
        "forms": _require_iatexto(session).modelo.get_formas_retidas(labels),
        **{eixo: coords[:, i].tolist() for i, eixo in enumerate("xyz"[:n_dim])},
    }


# Os tópicos do mapa, em ordem de número: todos ou os ``top_n`` de mais
# documentos.
def topicos_do_mapa(topicos: np.ndarray, top_n: int = 0) -> list[int]:
    numeros, contagens = np.unique(topicos[topicos != -1], return_counts=True)
    if 0 < top_n < len(numeros):
        numeros = np.sort(numeros[np.argsort(-contagens, kind="stable")[:top_n]])
    return [int(n) for n in numeros]


# Quais documentos podem aparecer: nenhum com a camada desligada; com ela,
# os dos tópicos do mapa e os não classificados. Os de um tópico cortado
# pelo Top N ficam de fora: em cinza, pareceriam não classificados.
def documentos_elegiveis(topicos: np.ndarray, documentos: bool, do_mapa: list[int]) -> np.ndarray:
    if not documentos:
        return np.zeros(len(topicos), dtype=bool)
    return np.isin(topicos, [-1, *do_mapa])


# Coordenadas de todos os documentos na dimensão pedida. A projeção que
# ainda não existe é calculada e gravada aqui, ou recusada com
# ``only_if_cached`` (montagem do pacote).
def projecao_dos_documentos(
    session: JobSession, n_dim: int, only_if_cached: bool = False
) -> np.ndarray:
    ia = _require_iatexto(session)
    if ia.modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    nenhum = np.zeros(len(ia.modelo.bertopic.topics_), dtype=bool)
    extract_umap_figure_data(session, 1.0, n_dim, only_if_cached=only_if_cached, elegiveis=nenhum)
    return np.asarray(getattr(ia.embeddings, f"doc_vectors_reduzido_{n_dim}d"), dtype=float)


# Dados de um mapa semântico. ``documentos``, ``topicos``, ``termos`` e
# ``variaveis`` dizem o que entra, e os ``top_n_*``, quantos (0 = todos). Os
# tópicos do mapa vêm sempre no payload, com o centro em ``center``: os
# documentos precisam deles para a cor e a legenda, e ``show_topics`` diz se
# a caixinha aparece.
def extract_semantic_map_data(
    session: JobSession,
    *,
    n_dim: int = 2,
    documentos: bool = True,
    amostra: float = 1.0,
    topicos: bool = True,
    termos: bool = True,
    variaveis: bool = False,
    metadados_selecionados: list[str] | None = None,
    categorias_excluidas: list[str] | None = None,
    top_n_topicos: int = 0,
    top_n_termos: int = 300,
    top_n_variaveis: int = 0,
    only_if_cached: bool = False,
) -> dict:
    n_dim = 3 if int(n_dim) == 3 else 2
    coords = projecao_dos_documentos(session, n_dim, only_if_cached)
    topico_do_doc = np.asarray(_require_iatexto(session).modelo.bertopic.topics_)
    do_mapa = topicos_do_mapa(topico_do_doc, top_n_topicos)
    elegiveis = documentos_elegiveis(topico_do_doc, documentos, do_mapa)
    figura = extract_umap_figure_data(session, amostra, n_dim, elegiveis=elegiveis)
    centros = centros_dos_topicos(coords, topico_do_doc)
    escolhidas = None
    if variaveis:
        escolhidas = variaveis_no_mapa(
            session,
            coords,
            topico_do_doc,
            metadados_selecionados,
            categorias_excluidas,
            top_n_variaveis,
        )
    return {
        "n_dim": n_dim,
        "n_docs_plotted": figura["n_docs_plotted"],
        "n_classified": int((topico_do_doc != -1).sum()),
        "show_topics": topicos,
        "compression": escala_de_compressao(coords),
        "outliers": figura["outliers"],
        "topics": [
            {**tp, "center": centros[tp["n"]]} for tp in figura["topics"] if tp["n"] in do_mapa
        ],
        "words": _bloco_dos_termos(session, n_dim, top_n_termos) if termos else None,
        "variables": _bloco_das_variaveis(escolhidas),
    }
