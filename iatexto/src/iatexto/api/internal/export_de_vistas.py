from __future__ import annotations
from datetime import datetime
from typing import TYPE_CHECKING
import numpy as np
import pandas as pd
from iatexto.api.internal import masks
from iatexto.api.internal.arquivo_de_tabelas import Tabela
from iatexto.api.internal.mapa_semantico import (
    centros_dos_topicos,
    documentos_elegiveis,
    projecao_dos_documentos,
    termos_do_mapa,
    topicos_do_mapa,
    variaveis_no_mapa,
)
from iatexto.api.internal.results import (
    _detect_topic_column,
    _get_afc,
    _require_iatexto,
    _resolver_metadados_selecionados,
    _topic_label,
    extract_afc_figure_data,
    extract_dendrogram_figure_data,
    extract_dendrogram_pre_fusion_figure_data,
    extract_time_series_data,
    extract_word_map_data,
)
from iatexto.i18n import tr
from iatexto.topic_display import OUTLIER_TOPIC, numero_de_exibicao

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Tabelas dos dados das vistas Plotly: série temporal, dendrograma, os
# mapas semânticos e AC. Cada função devolve tudo o que entrou no cálculo,
# sem os cortes de exibição, e marca numa coluna o que a vista mostra quando
# isso não se refaz por filtro; nada é recalculado. A exceção é o dendrograma com
# top-N, que é outra árvore e sai ao lado da inteira. O arquivo sai de
# ``arquivo_de_tabelas``; o "Sobre" sai de ``sobre_da_vista``.

_ARRED = 1e-6


# Tradutor das chaves de ``exports:view``.
def _t(lang: str | None):
    return lambda chave, **kw: tr(lang, f"exports:view.{chave}", **kw)


# Textos da aba "Sobre" que ``arquivo_de_tabelas`` usa.
def rotulos_do_sobre(lang: str | None) -> dict:
    t = _t(lang)
    return {"aba": t("about.sheet"), "chave": t("about.key"), "valor": t("about.value")}


# Pares do "Sobre": projeto, etapa, vista, modo, máscara exibida e data,
# mais os parâmetros da vista em ``parametros`` (rótulo, valor). ``modo``
# ``None`` omite o modo (vista sem o par tela/completo, como os
# documentos). ``enxuto`` é o cabeçalho de leitura (HTML de documentos):
# sem etapa e vista, que o título já diz, e a máscara só quando há uma.
def sobre_da_vista(
    session: JobSession,
    lang: str | None,
    *,
    etapa: str,
    vista: str,
    modo: str | None,
    parametros: list[tuple[str, object]] = (),
    enxuto: bool = False,
) -> list[tuple[str, str]]:
    t = _t(lang)
    folder = getattr(session, "folder", None)
    mascara = masks.nome_ativo(folder.root) if folder is not None else None
    pares = [(t("about.project"), session.name or "")]
    if not enxuto:
        pares += [(t("about.step"), t(f"steps.{etapa}")), (t("about.view"), t(f"names.{vista}"))]
    if modo is not None:
        chave = "about.modeFull" if modo == "completo" else "about.modeScreen"
        pares.append((t("about.mode"), t(chave)))
    if mascara or not enxuto:
        pares.append((t("about.mask"), mascara or t("about.maskNone")))
    pares.append((t("about.date"), datetime.now().strftime("%Y-%m-%d %H:%M")))
    return pares + [(str(k), "" if v is None else str(v)) for k, v in parametros]


# Rótulo de exibição de cada tópico do modelo (com a máscara ativa, que o
# modelo já carrega como camada).
def _rotulos_dos_topicos(modelo) -> dict[int, str]:
    info = modelo.topicos_info
    coluna = _detect_topic_column(info)
    return {int(n): _topic_label(info, coluna, int(n)) for n in info[coluna].tolist()}


# --------------------------------------------------------------------- #
# Série temporal                                                        #
# --------------------------------------------------------------------- #


# Uma linha por tópico e período, de todos os tópicos.
def tabelas_da_serie_temporal(
    session: JobSession, lang: str | None, parametros: dict
) -> list[Tabela]:
    t = _t(lang)
    dados = extract_time_series_data(session, **parametros)
    rotulos = _rotulos_dos_topicos(_require_iatexto(session).modelo)
    linhas = []
    for serie in dados["topics"]:
        fins = serie.get("x_end") or [None] * len(serie["x"])
        for i, inicio in enumerate(serie["x"]):
            linhas.append(
                [
                    numero_de_exibicao(serie["n"]),
                    rotulos.get(serie["n"], ""),
                    inicio,
                    fins[i],
                    serie["freq"][i],
                    serie["freq_total"][i],
                    round(serie["freq_relativa"][i] * 100, 4),
                ]
            )
    colunas = [
        t(f"cols.{c}")
        for c in (
            "topicNumber",
            "topicLabel",
            "periodStart",
            "periodEnd",
            "docsTopicPeriod",
            "docsPeriod",
            "pctPeriod",
        )
    ]
    return [Tabela(t("sheets.series"), colunas, linhas)]


# --------------------------------------------------------------------- #
# Dendrograma                                                           #
# --------------------------------------------------------------------- #


# Chave de um ponto da figura (posição da folha, altura), arredondada para
# casar as pontas de cada segmento com os nós já vistos.
def _chave(y: float, x: float) -> tuple[int, int]:
    return round(y / _ARRED), round(abs(x) / _ARRED)


# Fusões lidas da própria figura: cada segmento em U liga dois nós numa
# altura, e as folhas ficam na altura 0. Lê assim a árvore exatamente como
# desenhada, seja ela a final (inteira ou top-N), a pré-fusão ou a da CHD.
def _fusoes_da_figura(dados: dict) -> list[dict]:
    nos = {_chave(f["tickval"], 0.0): {"folha": f} for f in dados["leaves"]}
    segmentos = sorted(dados["links"], key=lambda s: abs(s["x"][1]))
    fusoes = []
    for segmento in segmentos:
        x, y = segmento["x"], segmento["y"]
        a, b = nos.get(_chave(y[0], x[0])), nos.get(_chave(y[3], x[3]))
        if a is None or b is None:
            continue
        fusao = {"passo": len(fusoes) + 1, "a": a, "b": b, "altura": abs(x[1])}
        fusao["folhas"] = _folhas_do_no(a) + _folhas_do_no(b)
        fusoes.append(fusao)
        nos[_chave((y[1] + y[2]) / 2, x[1])] = {"fusao": fusao}
    return fusoes


# Folhas abaixo de um nó.
def _folhas_do_no(no: dict) -> list[dict]:
    return [no["folha"]] if "folha" in no else no["fusao"]["folhas"]


# Nome de um nó na tabela de fusões: "Tópico 3" ou "Fusão 2".
def _nome_do_no(t, no: dict) -> str:
    if "folha" in no:
        return t("cols.nodeTopic", n=numero_de_exibicao(no["folha"]["n"]))
    return t("cols.nodeMerge", n=no["fusao"]["passo"])


# Folhas, fusões e, na árvore da CHD, as divisões. Com ``top_n`` (só na
# árvore final de similaridade), a árvore inteira e, ao lado, a do top-N:
# ela é recalculada só com esses tópicos, e as fusões não saem da inteira
# por filtro.
def tabelas_do_dendrograma(
    session: JobSession, lang: str | None, *, top_n: int | None, arvore: str, pre_fusao: bool
) -> list[Tabela]:
    t = _t(lang)
    if pre_fusao:
        dados = extract_dendrogram_pre_fusion_figure_data(session, arvore=arvore)
        return _tabelas_da_arvore(t, dados)
    dados = extract_dendrogram_figure_data(session, top_n=None, arvore=arvore)
    tabelas = _tabelas_da_arvore(t, dados)
    if top_n is None or arvore == "chd":
        return tabelas
    recorte = extract_dendrogram_figure_data(session, top_n=top_n, arvore=arvore)
    sufixo = t("sheets.topNSuffix", n=top_n)
    return tabelas + [
        Tabela(f"{tabela.nome} {sufixo}", tabela.colunas, tabela.linhas)
        for tabela in _tabelas_da_arvore(t, recorte)
    ]


# Folhas (de cima para baixo), fusões e, na CHD, as divisões de uma árvore
# desenhada.
def _tabelas_da_arvore(t, dados: dict) -> list[Tabela]:
    folhas = sorted(dados["leaves"], key=lambda f: -f["tickval"])
    tabelas = [
        Tabela(
            t("sheets.leaves"),
            [
                t(f"cols.{c}")
                for c in ("order", "topicNumber", "topicLabel", "documents", "pctDocuments")
            ],
            [
                [i + 1, numero_de_exibicao(f["n"]), f["label"], f["count"], f["pct"]]
                for i, f in enumerate(folhas)
            ],
        ),
        Tabela(
            t("sheets.merges"),
            [
                t(f"cols.{c}")
                for c in ("merge", "branchA", "branchB", "height", "topics", "documents")
            ],
            [
                [
                    f["passo"],
                    _nome_do_no(t, f["a"]),
                    _nome_do_no(t, f["b"]),
                    f["altura"],
                    len(f["folhas"]),
                    sum(int(x["count"]) for x in f["folhas"]),
                ]
                for f in _fusoes_da_figura(dados)
            ],
        ),
    ]
    if dados.get("divisoes"):
        tabelas.append(_tabela_das_divisoes(t, dados["divisoes"]))
    return tabelas


# Divisões da CHD: o degrau, a classe dividida, o χ²/T e os tamanhos.
def _tabela_das_divisoes(t, divisoes: list[dict]) -> Tabela:
    return Tabela(
        t("sheets.divisions"),
        [t(f"cols.{c}") for c in ("height", "dividedClass", "inertia", "sizes")],
        [
            [d["altura"], d["classe"], d["inercia"], " · ".join(str(n) for n in d["tamanhos"])]
            for d in divisoes
        ],
    )


# --------------------------------------------------------------------- #
# Mapa semântico dos resultados (Etapa 08)                              #
# --------------------------------------------------------------------- #


# Uma camada do mapa em tabela: as colunas próprias dela, as coordenadas, as
# desenhadas (com a redução de extremos, calibrada em todos os documentos,
# como na tela) e se o ponto está no mapa.
def _tabela_da_camada(
    t, aba: str, colunas: list[str], bases: list[list], coords, dentro, referencia
) -> Tabela:
    from iatexto.steps.model.utils.afc import comprimir_extremos

    eixos = "xyz"[: coords.shape[1]]
    partes = [coords]
    cabecalho = [t(f"cols.{c}") for c in colunas] + list(eixos)
    if referencia is not None:
        partes.append(comprimir_extremos(coords, referencia))
        cabecalho += [t("cols.drawn", axis=e) for e in eixos]
    valores = np.hstack(partes).tolist()
    linhas = [
        [*base, *linha, t("cols.yes") if esta else t("cols.no")]
        for base, linha, esta in zip(bases, valores, dentro, strict=True)
    ]
    return Tabela(t(f"sheets.{aba}"), [*cabecalho, t("cols.inMap")], linhas)


# Documentos: todos, com número (posição na base classificada) e tópico. "No
# mapa" segue os filtros da tela; a amostra, sorteada a cada desenho, não
# conta.
def _tabela_dos_documentos(t, coords, topicos, rotulos: dict, dentro, referencia) -> Tabela:
    bases = [
        [
            i + 1,
            numero_de_exibicao(int(n)) if int(n) != OUTLIER_TOPIC else None,
            rotulos.get(int(n), ""),
        ]
        for i, n in enumerate(topicos)
    ]
    colunas = ["document", "topicNumber", "topicLabel"]
    return _tabela_da_camada(t, "documents", colunas, bases, coords, dentro, referencia)


# Termos: todos os que têm vetor e aparecem em documentos classificados, com F
# e N entre eles.
def _tabela_dos_termos(t, session, top_n: int, n_dim: int, referencia) -> Tabela:
    todos = termos_do_mapa(session, n_dim, top_n)
    return _tabela_da_camada(
        t,
        "terms",
        ["term", "occurrences", "docsWithTerm"],
        [list(x) for x in zip(todos["labels"], todos["freq"], todos["count"], strict=True)],
        todos["coords"],
        todos["dentro"].tolist(),
        referencia,
    )


# Variáveis: todas com o piso de documentos, e as do mapa marcadas.
def _tabela_das_variaveis(t, todas: dict, no_mapa: dict | None, referencia) -> Tabela:
    marcadas = set(no_mapa["labels"]) if no_mapa else set()
    return _tabela_da_camada(
        t,
        "variables",
        ["variable", "documents"],
        [
            [rotulo.removeprefix("*"), n]
            for rotulo, n in zip(todas["labels"], todas["count"], strict=True)
        ],
        todas["coords"],
        [rotulo in marcadas for rotulo in todas["labels"]],
        referencia,
    )


# As camadas de um mapa semântico, uma tabela por camada ligada. Cada uma
# traz tudo (todos os documentos, tópicos, termos com vetor e variáveis) e
# marca em "No mapa" o que os filtros da tela deixam. ``parametros`` são os
# de ``SemanticMapConfig``.
def tabelas_do_mapa_dos_resultados(
    session: JobSession, lang: str | None, parametros: dict, *, reduzir_extremos: bool = False
) -> list[Tabela]:
    t = _t(lang)
    modelo = _require_iatexto(session).modelo
    n_dim = parametros["n_dim"]
    coords = projecao_dos_documentos(session, n_dim)[:, :n_dim]
    referencia = coords if reduzir_extremos else None
    topicos = np.asarray(modelo.bertopic.topics_)
    rotulos = _rotulos_dos_topicos(modelo)
    marcados = topicos_do_mapa(topicos, parametros["top_n_topicos"])
    tabelas = []
    if parametros["documentos"]:
        dentro = documentos_elegiveis(topicos, True, marcados)
        tabelas.append(_tabela_dos_documentos(t, coords, topicos, rotulos, dentro, referencia))
    if parametros["topicos"]:
        centros = centros_dos_topicos(coords, topicos)
        bases = [
            [numero_de_exibicao(n), rotulos.get(n, ""), int((topicos == n).sum())] for n in centros
        ]
        tabelas.append(
            _tabela_da_camada(
                t,
                "topics",
                ["topicNumber", "topicLabel", "documents"],
                bases,
                np.array(list(centros.values())).reshape(-1, n_dim),
                [n in marcados for n in centros],
                referencia,
            )
        )
    if parametros["termos"]:
        tabelas.append(_tabela_dos_termos(t, session, parametros["top_n_termos"], n_dim, referencia))
    todas = variaveis_no_mapa(session, coords, topicos) if parametros["variaveis"] else None
    if todas is not None:
        escolhidas = variaveis_no_mapa(
            session,
            coords,
            topicos,
            parametros["metadados_selecionados"],
            parametros["categorias_excluidas"],
            parametros["top_n_variaveis"],
        )
        tabelas.append(_tabela_das_variaveis(t, todas, escolhidas, referencia))
    return tabelas


# Parâmetros de um mapa semântico para o "Sobre": as quatro camadas e só os
# recortes das que estão ligadas. A lista de variáveis fica de fora: a coluna
# "No mapa" já a diz.
def parametros_do_mapa_dos_resultados(
    parametros: dict, reduzir_extremos: bool
) -> list[tuple[str, object]]:
    recortes = {
        "documentos": ("amostra",),
        "topicos": ("top_n_topicos",),
        "termos": ("top_n_termos",),
        "variaveis": ("top_n_variaveis",),
    }
    pares = [("n_dim", parametros["n_dim"])]
    for camada, campos in recortes.items():
        pares.append((camada, parametros[camada]))
        if parametros[camada]:
            pares += [(campo, parametros[campo]) for campo in campos]
    return [*pares, ("reduzir_extremos", reduzir_extremos)]


# --------------------------------------------------------------------- #
# Mapa semântico (Etapa 05)                                             #
# --------------------------------------------------------------------- #


# Uma linha por termo com vetor, de todos: F, N, TF-IDF, coordenadas e se
# está no mapa (os filtros de N da tela). Com a redução de extremos, também
# as desenhadas, que só os termos do mapa têm (a compressão é sobre eles).
def tabelas_do_mapa_semantico(
    session: JobSession,
    lang: str | None,
    *,
    dims: int,
    min_n: int,
    max_n: int | None,
    top_n: int | None,
    reduzir_extremos: bool,
) -> list[Tabela]:
    from iatexto.steps.model.utils.afc import comprimir_extremos

    t = _t(lang)
    dados = extract_word_map_data(session, min_n=0, dims=dims, com_formas=False)
    try:
        no_mapa = extract_word_map_data(
            session, min_n=min_n, max_n=max_n, top_n=top_n, dims=dims, com_formas=False
        )
    except RuntimeError:
        no_mapa = {"words": []}
    eixos = "xyz"[:dims]
    brutas = np.column_stack([dados[e] for e in eixos])
    desenhadas = {}
    if reduzir_extremos and no_mapa["words"]:
        base = np.column_stack([no_mapa[e] for e in eixos])
        desenhadas = dict(zip(no_mapa["words"], comprimir_extremos(base).tolist(), strict=True))
    colunas = [t(f"cols.{c}") for c in ("term", "occurrences", "docsWithTerm", "tfidf")] + list(
        eixos
    )
    if reduzir_extremos:
        colunas += [t("cols.drawn", axis=e) for e in eixos]
    colunas.append(t("cols.inMap"))
    dentro = set(no_mapa["words"])
    linhas = []
    for i, termo in enumerate(dados["words"]):
        linha = [termo, dados["freq"][i], dados["count"][i], dados["tfidf"][i], *brutas[i].tolist()]
        if reduzir_extremos:
            linha += desenhadas.get(termo, [None] * dims)
        linha.append(t("cols.yes") if termo in dentro else t("cols.no"))
        linhas.append(linha)
    return [Tabela(t("sheets.terms"), colunas, linhas)]


# --------------------------------------------------------------------- #
# Análise de correspondências                                           #
# --------------------------------------------------------------------- #


# Pontos que a figura mostra com estes parâmetros: tópicos (números
# internos) e colunas da tabela (termos e categorias, como no índice).
def _pontos_da_tela(session: JobSession, parametros: dict) -> tuple[set[int], set[str]]:
    dados = extract_afc_figure_data(session, **parametros)
    topicos = set(dados["topics"]["n"]) if dados.get("topics") else set()
    colunas = set()
    for bloco in ("words", "metadata"):
        if dados.get(bloco):
            colunas |= set(dados[bloco]["labels"])
    return topicos, colunas


# O ajuste da AC já calculado para estes parâmetros.
def _ajuste_da_afc(session: JobSession, parametros: dict):
    modelo = _require_iatexto(session).modelo
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    return _get_afc(session, modelo, parametros.get("min_presenca_palavra"))


# Eixos: autovalor, % da inércia e % acumulada, mais a inércia total.
def _tabela_dos_eixos(t, ca) -> Tabela:
    autovalores = np.asarray(ca.eigenvalues_, dtype=float)
    total = float(ca.total_inertia_)
    pct = autovalores / total * 100 if total else np.zeros_like(autovalores)
    linhas = [
        [f"D{i + 1}", float(v), float(p), float(np.sum(pct[: i + 1]))]
        for i, (v, p) in enumerate(zip(autovalores, pct, strict=True))
    ]
    linhas.append([t("about.totalInertia"), total, 100.0, None])
    colunas = [t(f"cols.{c}") for c in ("axis", "eigenvalue", "inertiaPct", "cumulativePct")]
    return Tabela(t("sheets.axes"), colunas, linhas)


# Coordenadas desenhadas de um bloco inteiro, como a figura as calcula:
# afastamento dos pontos sobrepostos dentro do bloco e, se ligada, a
# redução de extremos. Devolve também se alguma difere da do ajuste.
def _desenhadas(afc, coords: pd.DataFrame, n_dim: int, referencia) -> tuple[pd.DataFrame, bool]:
    from iatexto.steps.model.utils.afc import comprimir_extremos

    componentes = list(coords.columns[:n_dim])
    afastadas = afc._jitter_duplicatas(coords, componentes)[componentes]
    valores = afastadas.to_numpy(float)
    if referencia is not None:
        valores = comprimir_extremos(valores, referencia)
    difere = referencia is not None or not np.array_equal(
        valores, coords[componentes].to_numpy(float)
    )
    return pd.DataFrame(valores, index=coords.index), difere


# Um bloco de pontos (tópicos, termos ou categorias): nomes, a marca "na
# figura" e as matrizes alinhadas a eles. ``massa``, ``desenhadas`` e
# ``contribuicao`` podem faltar (suplementar não tem massa nem contribui).
def _linhas_do_bloco(t, bloco: dict) -> list[list]:
    k = bloco["coords"].shape[1]
    linhas = []
    for i, nome in enumerate(bloco["nomes"]):
        marca = t("cols.yes") if bloco["na_figura"][i] else t("cols.no")
        linha = [bloco["tipo"], bloco["papel"], nome, marca, int(bloco["frequencia"][i])]
        linha.append(None if bloco["massa"] is None else float(bloco["massa"][i]))
        linha += [float(v) for v in bloco["coords"][i]]
        if bloco["desenhadas"] is not None:
            linha += [float(v) for v in bloco["desenhadas"][i]]
        contribuicao = bloco["contribuicao"]
        linha += [float(v) for v in contribuicao[i]] if contribuicao is not None else [None] * k
        linha += [float(v) for v in bloco["cos2"][i]]
        linhas.append(linha)
    return linhas


# Os três blocos da AC inteiros, com as coordenadas desenhadas calculadas
# sobre o bloco inteiro, como na figura, e a marca dos pontos da figura.
def _blocos_da_afc(t, afc, n_dim, referencia, selecao, rotulos) -> tuple[list[dict], bool]:
    ca, X = afc.ac_prince, afc.dtm_agrupado
    topicos_tela, colunas_tela = selecao
    linhas_t = ca.row_coordinates(X)
    colunas = ca.column_coordinates(X)
    cos2_t = ca.row_cosine_similarities(X)
    cos2_c = ca.column_cosine_similarities(X)
    nomes_termos = list(X.columns[afc.idx_cols_vocabulario])
    nomes_cat = list(X.columns[afc.idx_cols_metadados])
    desenho = {
        "t": _desenhadas(afc, linhas_t, n_dim, referencia),
        "p": _desenhadas(afc, colunas.loc[nomes_termos], n_dim, referencia),
        "c": _desenhadas(afc, colunas.loc[nomes_cat], n_dim, referencia),
    }
    com_desenho = any(difere for _, difere in desenho.values())
    sel_t = list(linhas_t.index)
    sel_p = nomes_termos
    sel_c = nomes_cat
    ativos = X.iloc[:, afc.idx_cols_vocabulario]

    def _desenho(chave, sel):
        return desenho[chave][0].loc[sel].to_numpy(float) if com_desenho else None

    blocos = [
        {
            "nomes": [f"{numero_de_exibicao(int(n))} · {rotulos.get(int(n), '')}" for n in sel_t],
            "tipo": t("cols.kindTopic"),
            "papel": t("cols.active"),
            "frequencia": ativos.loc[sel_t].sum(axis=1).to_numpy(),
            "massa": ca.row_masses_.loc[sel_t].to_numpy(),
            "coords": linhas_t.loc[sel_t].to_numpy(float),
            "desenhadas": _desenho("t", sel_t),
            "contribuicao": ca.row_contributions_.loc[sel_t].to_numpy(float) * 100,
            "cos2": cos2_t.loc[sel_t].to_numpy(float),
            "na_figura": [n in topicos_tela for n in sel_t],
        },
        {
            "nomes": sel_p,
            "tipo": t("cols.kindTerm"),
            "papel": t("cols.active"),
            "frequencia": X[sel_p].sum(axis=0).to_numpy(),
            "massa": ca.col_masses_.loc[sel_p].to_numpy(),
            "coords": colunas.loc[sel_p].to_numpy(float),
            "desenhadas": _desenho("p", sel_p),
            "contribuicao": ca.column_contributions_.loc[sel_p].to_numpy(float) * 100,
            "cos2": cos2_c.loc[sel_p].to_numpy(float),
            "na_figura": [c in colunas_tela for c in sel_p],
        },
        {
            "nomes": [c.lstrip("*") for c in sel_c],
            "tipo": t("cols.kindCategory"),
            "papel": t("cols.supplementary"),
            "frequencia": X[sel_c].sum(axis=0).to_numpy(),
            "massa": None,
            "coords": colunas.loc[sel_c].to_numpy(float),
            "desenhadas": _desenho("c", sel_c),
            "contribuicao": None,
            "cos2": cos2_c.loc[sel_c].to_numpy(float),
            "na_figura": [c in colunas_tela for c in sel_c],
        },
    ]
    return blocos, com_desenho


# Pontos da AC: tipo, papel (ativo ou suplementar), se está na figura,
# frequência na tabela, massa, coordenadas do ajuste, desenhadas (quando
# diferem), contribuição por eixo em % (só ativos) e cos² por eixo.
def _tabela_dos_pontos(t, afc, parametros, selecao, rotulos) -> Tabela:
    k = len(afc.ac_prince.eigenvalues_)
    n_dim = 3 if int(parametros.get("n_dim", 2)) == 3 and k >= 3 else 2
    referencia = (
        afc._referencia_da_compressao(n_dim) if parametros.get("reduzir_extremos") else None
    )
    blocos, com_desenho = _blocos_da_afc(t, afc, n_dim, referencia, selecao, rotulos)
    eixos = [f"D{i + 1}" for i in range(k)]
    colunas = [
        t(f"cols.{c}") for c in ("kind", "role", "point", "inFigure", "frequency", "mass")
    ] + eixos
    if com_desenho:
        colunas += [t("cols.drawn", axis=e) for e in eixos[:n_dim]]
    colunas += [t("cols.contribution", axis=e) for e in eixos] + [
        t("cols.cos2", axis=e) for e in eixos
    ]
    return Tabela(
        t("sheets.points"), colunas, [linha for b in blocos for linha in _linhas_do_bloco(t, b)]
    )


# Tabela de contingência do ajuste: uma linha por termo (ativo) e por
# categoria (suplementar), uma coluna por tópico.
def _tabela_de_contingencia(t, afc) -> Tabela:
    X = afc.dtm_agrupado
    linhas_x = list(X.index)
    bloco = X.T
    colunas = [t("cols.point"), t("cols.kind")] + [
        t("cols.nodeTopic", n=numero_de_exibicao(int(n))) for n in linhas_x
    ]
    linhas = [
        [
            nome.lstrip("*"),
            t("cols.kindCategory" if nome.startswith("*") else "cols.kindTerm"),
            *[int(v) for v in valores],
        ]
        for nome, valores in zip(bloco.index, bloco.to_numpy(), strict=True)
    ]
    return Tabela(t("sheets.table"), colunas, linhas)


# Eixos, Pontos e Tabela da AC, e o χ² da tabela para o "Sobre".
def tabelas_da_afc(
    session: JobSession, lang: str | None, parametros: dict
) -> tuple[list[Tabela], list[tuple[str, object]]]:
    t = _t(lang)
    parametros = {
        **parametros,
        "metadados_selecionados": _resolver_metadados_selecionados(
            session, parametros.get("metadados_selecionados")
        )
        or None,
    }
    topicos_tela, colunas_tela = _pontos_da_tela(session, parametros)
    afc = _ajuste_da_afc(session, parametros)
    rotulos = _rotulos_dos_topicos(_require_iatexto(session).modelo)
    ca = afc.ac_prince
    n_tabela = float(afc.dtm_agrupado.iloc[:, afc.idx_cols_vocabulario].to_numpy().sum())
    tabelas = [
        _tabela_dos_eixos(t, ca),
        _tabela_dos_pontos(t, afc, parametros, (topicos_tela, colunas_tela), rotulos),
        _tabela_de_contingencia(t, afc),
    ]
    extras = [
        (t("about.totalInertia"), float(ca.total_inertia_)),
        (t("about.chi2"), float(ca.total_inertia_) * n_tabela),
        (t("about.drawnNote"), t("about.drawnNoteText")),
    ]
    return tabelas, extras


__all__ = [
    "parametros_do_mapa_dos_resultados",
    "rotulos_do_sobre",
    "sobre_da_vista",
    "tabelas_da_afc",
    "tabelas_da_serie_temporal",
    "tabelas_do_dendrograma",
    "tabelas_do_mapa_dos_resultados",
    "tabelas_do_mapa_semantico",
]
