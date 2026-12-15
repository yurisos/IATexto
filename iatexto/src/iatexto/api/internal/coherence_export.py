from __future__ import annotations
from collections.abc import Iterable
from typing import TYPE_CHECKING, Any
from iatexto import __version__ as iatexto_version
from iatexto.api.internal.arquivo_de_tabelas import Tabela
from iatexto.api.internal.coherence import ler_curva, read_coherence
from iatexto.api.schemas import CoherenceCurveState, CoherenceExternalRef, CoherenceState
from iatexto.i18n import tr
from iatexto.steps.model.utils.coherence import METRICAS, ROTULOS_FONTES

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Tabelas da avaliação de coerência para o export (matriz e curva por N,
# nos formatos do escritor comum), com a ficha de reprodutibilidade no
# "Sobre".
#
# A ficha é o que Hoyle et al. (2021) encontraram ausente na literatura de
# avaliação de tópicos: métrica, N pedido e efetivo, janela efetiva,
# corpus de referência, aproveitamento, data e versão. É montada do
# estado já gravado (matriz ou curva), sem persistência extra, e serve
# também ao relatório metodológico (``ficha_da_matriz``,
# ``ficha_da_curva``).

ROTULOS_METRICAS = {"c_v": "C_V", "c_npmi": "C_NPMI", "c_uci": "C_UCI", "u_mass": "U_MASS"}


# Tradutor das chaves da ficha e da planilha.
def _t(lang: str | None):
    return lambda chave, **p: tr(lang, f"exports:coherenceCsv.{chave}", **p)


# Nome de exibição de cada fonte: internos com a origem, externos pelo
# nome guardado no estado.
def rotulos_das_fontes(externos: Iterable[CoherenceExternalRef]) -> dict[str, str]:
    return {**ROTULOS_FONTES, **{f"ext:{e.id}": e.nome for e in externos}}


# Fontes na ordem da tela: os internos, depois os externos na ordem em que
# aparecem.
def _ordenadas(fontes: Iterable[str]) -> list[str]:
    presentes = list(dict.fromkeys(fontes))
    internas = [f for f in ROTULOS_FONTES if f in presentes]
    return internas + [f for f in presentes if f not in ROTULOS_FONTES]


# Métricas na ordem canônica.
def _metricas(metricas: Iterable[str]) -> list[str]:
    presentes = set(metricas)
    return [m for m in METRICAS if m in presentes]


# Valores distintos em ordem crescente, por extenso.
def _lista(valores: Iterable[Any]) -> str:
    return " · ".join(str(v) for v in sorted(set(valores)))


# Janela efetiva de cada métrica, por extenso; com pontos de várias janelas
# (a curva completa), as janelas distintas de cada métrica.
def _janelas(t, pares: Iterable[tuple[str, int | None]]) -> str:
    por_metrica: dict[str, list[int | None]] = {}
    for metrica, janela in pares:
        vistas = por_metrica.setdefault(metrica, [])
        if janela not in vistas:
            vistas.append(janela)
    return " · ".join(
        f"{ROTULOS_METRICAS[m]} "
        + " / ".join(str(j) if j is not None else t("windowNone") for j in por_metrica[m])
        for m in _metricas(por_metrica)
    )


# Linha do aproveitamento: o dos vocabulários internos e o de cada
# conjunto externo avaliado.
def _aproveitamentos(t, interno: float | None, externos: list[CoherenceExternalRef], fontes) -> str:
    partes = []
    if interno is not None and any(f in ROTULOS_FONTES for f in fontes):
        partes.append(t("classifiedInternal", value=interno))
    for ref in externos:
        if ref.aproveitamento is None:
            partes.append(t("classifiedExternalNone", name=ref.nome))
        else:
            partes.append(t("classifiedExternal", name=ref.nome, value=ref.aproveitamento))
    return " · ".join(partes)


# Data da medição mais recente, em UTC, até os minutos.
def _data(ran_ats: Iterable[str]) -> str:
    mais_recente = max((r for r in ran_ats if r), default="")
    return mais_recente[:16].replace("T", " ") + " UTC" if mais_recente else ""


# Itens da ficha comuns às duas vistas.
def _ficha(t, scope, metricas, n_pedido, n_efetivo, janelas, n_docs, aproveitamento, data):
    return [
        (t("scope"), t("scopeInitial" if scope == "initial" else "scopeFinal")),
        (t("metrics"), " · ".join(ROTULOS_METRICAS[m] for m in _metricas(metricas))),
        (t("nRequested"), n_pedido),
        (t("nEffective"), n_efetivo),
        (t("window"), janelas),
        (t("reference"), t("referenceValue", count=n_docs if n_docs is not None else "?")),
        (t("classified"), aproveitamento),
        (t("diversity"), t("diversityValue")),
        (t("date"), data),
        (t("version"), iatexto_version),
    ]


# N efetivo da matriz: um número quando todas as fontes chegaram ao
# pedido; senão, o de cada fonte que parou antes.
def _n_efetivo_da_matriz(estado: CoherenceState, rotulos: dict[str, str]) -> str:
    por_fonte = {r.fonte: r.top_n_efetivo for r in estado.runs}
    abaixo = {f: n for f, n in por_fonte.items() if n != estado.top_n}
    if not abaixo:
        return str(estado.top_n)
    return " · ".join(f"{rotulos.get(f, f)} {n}" for f, n in abaixo.items())


# Ficha da matriz de um escopo: pares (rótulo, valor).
def ficha_da_matriz(estado: CoherenceState, scope: str, lang: str | None) -> list[tuple[str, str]]:
    t = _t(lang)
    runs = estado.runs
    fontes = [r.fonte for r in runs]
    return _ficha(
        t,
        scope,
        [r.metrica for r in runs],
        str(estado.top_n),
        _n_efetivo_da_matriz(estado, rotulos_das_fontes(estado.externos)),
        _janelas(t, [(r.metrica, r.janela_efetiva) for r in runs]),
        estado.n_documentos,
        _aproveitamentos(t, estado.aproveitamento, estado.externos, fontes),
        _data(r.ran_at for r in runs),
    )


# Ficha da curva de um escopo: pares (rótulo, valor).
def ficha_da_curva(
    estado: CoherenceCurveState, scope: str, lang: str | None
) -> list[tuple[str, str]]:
    t = _t(lang)
    pontos = estado.pontos
    return _ficha(
        t,
        scope,
        [p.metrica for p in pontos],
        _lista(p.n_pedido for p in pontos),
        _lista(p.n_efetivo for p in pontos),
        _janelas(t, [(p.metrica, p.janela_efetiva) for p in pontos]),
        estado.n_documentos,
        _aproveitamentos(t, estado.aproveitamento, estado.externos, [p.fonte for p in pontos]),
        _data(p.ran_at for p in pontos),
    )


# Número para a planilha: vazio quando ausente.
def _num(valor: float | None) -> float | None:
    return None if valor is None else round(float(valor), 4)


# Linhas da tabela da matriz: uma por vocabulário, uma coluna por métrica,
# depois TD, IRBO e o aproveitamento daquele vocabulário.
def _tabela_da_matriz(t, estado: CoherenceState) -> list[list]:
    rotulos = rotulos_das_fontes(estado.externos)
    metricas = _metricas(r.metrica for r in estado.runs)
    por_chave = {(r.fonte, r.metrica): r for r in estado.runs}
    aproveitamento_ext = {f"ext:{e.id}": e.aproveitamento for e in estado.externos}
    linhas = [
        [
            t("colSource"),
            t("colOrigin"),
            *(ROTULOS_METRICAS[m] for m in metricas),
            "TD",
            "IRBO",
            t("colClassified"),
        ]
    ]
    for fonte in _ordenadas(r.fonte for r in estado.runs):
        da_fonte = [r for r in estado.runs if r.fonte == fonte]
        externo = fonte not in ROTULOS_FONTES
        linhas.append(
            [
                rotulos.get(fonte, fonte),
                t("originExternal" if externo else "originInternal"),
                *(
                    _num(por_chave[(fonte, m)].score) if (fonte, m) in por_chave else None
                    for m in metricas
                ),
                _num(da_fonte[0].diversity),
                _num(da_fonte[0].irbo),
                _num(aproveitamento_ext.get(fonte) if externo else estado.aproveitamento),
            ]
        )
    return linhas


# Linhas da tabela por tópico da matriz: uma por rodada e tópico, com o
# rótulo que a rodada mediu (o número e os termos avaliados).
def _tabela_por_topico(t, estado: CoherenceState) -> list[list]:
    rotulos = rotulos_das_fontes(estado.externos)
    linhas = [
        [
            t("colSource"),
            t("colOrigin"),
            t("colMetric"),
            t("colTopic"),
            t("colLabel"),
            t("colScore"),
        ]
    ]
    ordem = {f: i for i, f in enumerate(_ordenadas(r.fonte for r in estado.runs))}
    for run in sorted(estado.runs, key=lambda r: (ordem[r.fonte], METRICAS.index(r.metrica))):
        origem = t("originInternal" if run.fonte in ROTULOS_FONTES else "originExternal")
        linhas += [
            [
                rotulos.get(run.fonte, run.fonte),
                origem,
                ROTULOS_METRICAS[run.metrica],
                topico.n,
                topico.label,
                _num(topico.score),
            ]
            for topico in run.per_topic
        ]
    return linhas


# Linhas da tabela da curva: uma por ponto, com a janela pedida em que foi
# medido. ``pontos`` são pares (janela, ponto).
def _tabela_da_curva(t, estado: CoherenceCurveState, pontos: list[tuple[int, Any]]) -> list[list]:
    rotulos = rotulos_das_fontes(estado.externos)
    linhas = [
        [
            t("colSource"),
            t("colOrigin"),
            t("colMetric"),
            t("colWindow"),
            t("colNRequested"),
            t("colNEffective"),
            t("colScore"),
            "TD",
            "IRBO",
        ]
    ]
    ordem = {f: i for i, f in enumerate(_ordenadas(p.fonte for _, p in pontos))}
    for janela, p in sorted(
        pontos,
        key=lambda par: (
            par[0],
            ordem[par[1].fonte],
            METRICAS.index(par[1].metrica),
            par[1].n_efetivo,
        ),
    ):
        linhas.append(
            [
                rotulos.get(p.fonte, p.fonte),
                t("originInternal" if p.fonte in ROTULOS_FONTES else "originExternal"),
                ROTULOS_METRICAS[p.metrica],
                janela if janela else t("windowDefault"),
                p.n_pedido,
                p.n_efetivo,
                _num(p.score),
                _num(p.td),
                _num(p.irbo),
            ]
        )
    return linhas


# Uma tabela do escritor comum a partir das linhas (cabeçalho primeiro).
def _tabela(nome: str, linhas: list[list]) -> Tabela:
    colunas, *corpo = linhas
    return Tabela(nome, colunas, corpo)


# Pontos da curva que o export leva, como pares (janela, ponto): todas as
# janelas guardadas, sem filtro de fonte nem de métrica.
def _pontos_da_curva(estado: CoherenceCurveState) -> list[tuple[int, Any]]:
    por_janela = {estado.janela: estado.pontos, **estado.outras_janelas}
    return [(j, p) for j, lista in sorted(por_janela.items()) for p in lista]


# Tabelas e ficha da matriz de um escopo: a matriz e o escore de cada
# tópico em cada rodada.
def tabelas_da_matriz(
    session: JobSession, scope: str, lang: str | None
) -> tuple[list[Tabela], list[tuple[str, str]]]:
    t = _t(lang)
    estado = read_coherence(session, scope)
    tabelas = [
        _tabela(t("sheetMatrix"), _tabela_da_matriz(t, estado)),
        _tabela(t("sheetByTopic"), _tabela_por_topico(t, estado)),
    ]
    return tabelas, ficha_da_matriz(estado, scope, lang)


# Tabela e ficha da curva de um escopo (ver ``_pontos_da_curva``).
def tabelas_da_curva(
    session: JobSession, scope: str, lang: str | None
) -> tuple[list[Tabela], list[tuple[str, str]]]:
    t = _t(lang)
    estado = ler_curva(session, scope)
    pontos = _pontos_da_curva(estado)
    da_ficha = estado.model_copy(update={"pontos": [p for _, p in pontos]})
    tabela = _tabela(t("sheetCurve"), _tabela_da_curva(t, estado, pontos))
    return [tabela], ficha_da_curva(da_ficha, scope, lang)


__all__ = [
    "ROTULOS_METRICAS",
    "ficha_da_curva",
    "ficha_da_matriz",
    "rotulos_das_fontes",
    "tabelas_da_curva",
    "tabelas_da_matriz",
]
