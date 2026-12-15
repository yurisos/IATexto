from __future__ import annotations
from collections.abc import Callable
from typing import TYPE_CHECKING, Any
from iatexto.api.internal.coherence import read_coherence
from iatexto.api.internal.coherence_curve import read_curve
from iatexto.api.internal.coherence_export import (
    ROTULOS_METRICAS,
    ficha_da_curva,
    ficha_da_matriz,
    rotulos_das_fontes,
)
from iatexto.api.schemas import CoherenceCurveState, CoherenceExternalRef, CoherenceState
from iatexto.i18n import fmt_list, fmt_num
from iatexto.steps.model.utils.coherence import METRICAS, ROTULOS_FONTES

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# A avaliação de coerência no relatório metodológico: o parágrafo que a
# descreve com a filiação de cada vocabulário, a matriz (coerência por
# métrica, TD e IRBO), a ficha de reprodutibilidade e, se
# houver, a curva por N com a média sobre os N comuns.
#
# Lê só o estado gravado (matriz e curva), como a exportação CSV — os
# conjuntos externos saem pelo ``externos`` do estado, sem o registro.

T = Callable[..., str]


# Métricas presentes, na ordem canônica.
def _metricas(metricas) -> list[str]:
    presentes = set(metricas)
    return [m for m in METRICAS if m in presentes]


# Fontes na ordem da tela: internos e depois externos.
def _fontes(fontes) -> list[str]:
    presentes = list(dict.fromkeys(fontes))
    return [f for f in ROTULOS_FONTES if f in presentes] + [
        f for f in presentes if f not in ROTULOS_FONTES
    ]


# Uma fonte por extenso, com a filiação: a do método para os internos, o
# formato do arquivo e o aproveitamento para os externos.
def _descricao(t: T, lang, fonte: str, externos: dict[str, CoherenceExternalRef]) -> str:
    if fonte in ROTULOS_FONTES:
        return t(f"coherence.source.{fonte}")
    ref = externos.get(fonte)
    if ref is None:
        return fonte
    if ref.aproveitamento is None:
        return t("coherence.source.externalNone", name=ref.nome)
    return t(
        "coherence.source.external",
        name=ref.nome,
        pct=fmt_num(lang, ref.aproveitamento, 1),
    )


# Parágrafos que descrevem uma avaliação: métricas, N, janela e corpus de
# referência; os vocabulários com a filiação; a diversidade; o
# aproveitamento dos internos.
def _paragrafos(t: T, lang, estado, metricas, fontes, n_texto: str, janelas: str) -> list[str]:
    externos = {f"ext:{e.id}": e for e in estado.externos}
    paragrafos = [
        t(
            "coherence.intro",
            metrics=fmt_list(lang, [ROTULOS_METRICAS[m] for m in metricas]),
            n=n_texto,
            window=janelas,
            docs=estado.n_documentos if estado.n_documentos is not None else "?",
        ),
        t(
            "coherence.sources",
            list="; ".join(_descricao(t, lang, f, externos) for f in fontes),
        ),
        t("coherence.diversity"),
    ]
    if estado.aproveitamento is not None and any(f in ROTULOS_FONTES for f in fontes):
        paragrafos.append(t("coherence.classified", pct=fmt_num(lang, estado.aproveitamento, 1)))
    return paragrafos


# Janelas efetivas por métrica, por extenso.
def _janelas(t: T, pares) -> str:
    por_metrica = dict(pares)
    return ", ".join(
        f"{ROTULOS_METRICAS[m]} {por_metrica[m] if por_metrica[m] is not None else t('coherence.noWindow')}"
        for m in _metricas(por_metrica)
    )


# Número com três casas, ou o traço.
def _num(lang, valor: float | None) -> str:
    return "·" if valor is None else fmt_num(lang, valor, 3)


# Valores numéricos de uma fonte na ordem das colunas: as métricas, TD e
# IRBO (``None`` onde não há medida).
def _valores_da_fonte(estado: CoherenceState, fonte: str, metricas: list[str]) -> list:
    por_chave = {(r.fonte, r.metrica): r for r in estado.runs}
    primeira = next(r for r in estado.runs if r.fonte == fonte)
    escores = [getattr(por_chave.get((fonte, m)), "score", None) for m in metricas]
    return [*escores, primeira.diversity, primeira.irbo]


# Células em negrito: o maior valor de cada coluna (no U_MASS, o mais perto
# de 0), quando a coluna tem ao menos duas fontes. Pares (linha, coluna),
# com a coluna contando a do nome da fonte.
def _destaques(valores: list[list]) -> list[list[int]]:
    destaques = []
    for j in range(len(valores[0]) if valores else 0):
        coluna = [(i, linha[j]) for i, linha in enumerate(valores) if linha[j] is not None]
        if len(coluna) < 2:
            continue
        melhor = max(v for _, v in coluna)
        destaques += [[i, j + 1] for i, v in coluna if v == melhor]
    return destaques


# Texto de uma célula de escore, com o asterisco do top n rebaixado.
def _celula(lang, estado: CoherenceState, fonte: str, metrica: str) -> str:
    run = next((r for r in estado.runs if r.fonte == fonte and r.metrica == metrica), None)
    if run is None:
        return "·"
    return _num(lang, run.score) + ("*" if run.top_n_efetivo != estado.top_n else "")


# Tabela da matriz: coerência por métrica, TD e IRBO, com o melhor de cada
# coluna em negrito.
def _tabela_da_matriz(t: T, lang, estado: CoherenceState, titulo: str) -> dict[str, Any]:
    rotulos = rotulos_das_fontes(estado.externos)
    metricas = _metricas(r.metrica for r in estado.runs)
    fontes = _fontes(r.fonte for r in estado.runs)
    valores = [_valores_da_fonte(estado, f, metricas) for f in fontes]
    linhas = [
        [
            rotulos.get(fonte, fonte),
            *(_celula(lang, estado, fonte, m) for m in metricas),
            _num(lang, vals[-2]),
            _num(lang, vals[-1]),
        ]
        for fonte, vals in zip(fontes, valores, strict=True)
    ]
    return {
        "titulo": titulo,
        "colunas": [
            t("modeling.colSource"),
            *(ROTULOS_METRICAS[m] for m in metricas),
            "TD",
            "IRBO",
        ],
        "linhas": linhas,
        "destaques": _destaques(valores),
    }


# Tabela da ficha de reprodutibilidade.
def _tabela_da_ficha(t: T, ficha: list[tuple[str, str]], titulo_key: str) -> dict[str, Any]:
    return {
        "titulo": t(titulo_key),
        "colunas": [t("coherence.colItem"), t("coherence.colValue")],
        "linhas": [[rotulo, str(valor)] for rotulo, valor in ficha],
    }


# Uma tabela da curva por métrica: N nas colunas e a média sobre os N
# que todas as linhas têm.
def _tabelas_da_curva(t: T, lang, curva: CoherenceCurveState) -> list[dict[str, Any]]:
    rotulos = rotulos_das_fontes(curva.externos)
    tabelas = []
    for m in _metricas(p.metrica for p in curva.pontos):
        series = {
            f: {p.n_efetivo: p.score for p in curva.pontos if p.fonte == f and p.metrica == m}
            for f in _fontes(p.fonte for p in curva.pontos if p.metrica == m)
        }
        ns = sorted({n for s in series.values() for n in s})
        comuns = sorted(set.intersection(*(set(s) for s in series.values()))) if series else []
        cabecalho_media = (
            t("coherence.colMean", valores=" · ".join(str(n) for n in comuns))
            if comuns
            else t("coherence.colMeanNone")
        )
        tabelas.append(
            {
                "titulo": t("coherence.curveTable", metric=ROTULOS_METRICAS[m]),
                "colunas": [t("modeling.colSource"), *(f"N={n}" for n in ns), cabecalho_media],
                "linhas": [
                    [
                        rotulos.get(f, f),
                        *(_num(lang, s.get(n)) for n in ns),
                        _num(lang, sum(s[n] for n in comuns) / len(comuns)) if comuns else "·",
                    ]
                    for f, s in series.items()
                ],
            }
        )
    return tabelas


# Ressalva de quando um conjunto externo foi medido sobre outro número de
# tópicos que os vocabulários do IATexto (que partilham a partição do
# modelo, valendo o maior número entre eles). ``itens`` são rodadas e
# pontos (``fonte``, ``n_topics``). ``None`` quando não há o que comparar.
def _particoes(t: T, lang, itens: list, externos: list[CoherenceExternalRef]) -> str | None:
    internos = [i.n_topics for i in itens if i.fonte in ROTULOS_FONTES]
    if not internos:
        return None
    rotulos = rotulos_das_fontes(externos)
    por_externo: dict[str, int] = {}
    for item in itens:
        if item.fonte not in ROTULOS_FONTES:
            por_externo[item.fonte] = max(por_externo.get(item.fonte, 0), item.n_topics)
    diferentes = [(f, n) for f, n in por_externo.items() if n != max(internos)]
    if not diferentes:
        return None
    partes = [("IATexto", max(internos))] + [(rotulos.get(f, f), n) for f, n in diferentes]
    lista = fmt_list(lang, [t("coherence.partitionItem", source=s, count=n) for s, n in partes])
    return t("coherence.partitions", list=lista)


# Parágrafos e tabelas da avaliação de coerência de um escopo, ou listas
# vazias quando nada foi medido. ``titulo`` é o da tabela da matriz.
def blocos_de_coerencia(
    t: T, lang: str | None, session: JobSession, scope: str, titulo: str
) -> tuple[list[str], list[dict[str, Any]]]:
    paragrafos: list[str] = []
    tabelas: list[dict[str, Any]] = []
    estado = read_coherence(session, scope)
    if estado.runs:
        metricas = _metricas(r.metrica for r in estado.runs)
        paragrafos += _paragrafos(
            t,
            lang,
            estado,
            metricas,
            _fontes(r.fonte for r in estado.runs),
            str(estado.top_n),
            _janelas(t, [(r.metrica, r.janela_efetiva) for r in estado.runs]),
        )
        tabelas.append(_tabela_da_matriz(t, lang, estado, titulo))
        tabelas.append(
            _tabela_da_ficha(t, ficha_da_matriz(estado, scope, lang), "coherence.sheetMatrix")
        )
    curva = read_curve(session, scope)
    if curva.pontos:
        ns = sorted({p.n_efetivo for p in curva.pontos})
        paragrafos.append(
            t(
                "coherence.curve",
                metrics=fmt_list(
                    lang, [ROTULOS_METRICAS[m] for m in _metricas(p.metrica for p in curva.pontos)]
                ),
                valores=" · ".join(str(n) for n in ns),
            )
        )
        tabelas += _tabelas_da_curva(t, lang, curva)
        tabelas.append(
            _tabela_da_ficha(t, ficha_da_curva(curva, scope, lang), "coherence.sheetCurve")
        )
    ressalva = _particoes(
        t, lang, [*estado.runs, *curva.pontos], [*estado.externos, *curva.externos]
    )
    if ressalva:
        paragrafos.append(ressalva)
    return paragrafos, tabelas


__all__ = ["blocos_de_coerencia"]
