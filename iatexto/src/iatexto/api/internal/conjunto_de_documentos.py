from __future__ import annotations
import html
import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import TYPE_CHECKING
import pandas as pd
from iatexto.api.internal.arquivo_de_tabelas import MEDIA_JSON, Arquivo, Tabela, arquivo_de_tabelas
from iatexto.api.internal.corpus_texts import extract_corpus_texts
from iatexto.api.internal.export_de_vistas import rotulos_do_sobre
from iatexto.api.internal.exports import (
    COLUNA_DOC,
    COLUNAS_DE_ESCORE,
    _build_classified_dataframe,
    _build_iramuteq_corpus,
)
from iatexto.api.internal.results import extract_highlighted_texts, extract_pre_fusion_texts
from iatexto.fontes import PILHAS, css_das_fontes
from iatexto.i18n import tr
from iatexto.topic_display import numero_de_exibicao

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Gerador único de "conjunto de documentos": os documentos
# característicos de um tópico (ou de um
# tópico anterior à fusão) e o recorte da aba Corpus saem do mesmo lugar,
# em quatro formatos: HTML autocontido (leitura, Ctrl+F, impressão), TXT
# no formato do IRaMuTeQ (bruto ou processado, como no pacote), CSV (uma
# linha por documento) e JSON (``{sobre, documentos}``).
#
# Os documentos vêm dos mesmos extratores das telas, sem a paginação: a
# ordem, o posto, os escores e as marcas são os que a aba mostra. As
# variáveis e as linhas do IRaMuTeQ vêm da base classificada, achadas pela
# posição do documento (ou pelo segmento, no trecho que a retenção excluiu
# e que a aba Corpus mostra em cinza).

# Sem quantidade: todos os documentos do conjunto.
_TODOS = 10**9
# Cor das marcas no HTML quando o tópico não tem cor própria.
_COR_NEUTRA = "#5a7a8c"
# Transparência do fundo por número de marcas, a mesma da tela.
_ALFA_POR_CONVERGENCIA = {1: 0.3, 2: 0.45, 3: 0.6}
_MARCAS_DE_VOCABULARIO = ("chi2", "simi", "tfidf")
FORMATOS_DE_CONJUNTO = ("html", "iramuteq", "iramuteqProcessado", "csv", "json")
MEDIA_HTML = "text/html; charset=utf-8"
MEDIA_TXT = "text/plain; charset=utf-8"


# Um documento do conjunto. ``doc`` é a posição em ``df_documentos``;
# ``segmento`` só existe no trecho excluído pela retenção (sem documento).
# ``escores`` segue ``COLUNAS_DE_ESCORE``; vazio quando o conjunto não tem
# escore (aba Corpus).
@dataclass
class Item:
    doc: int | None
    segmento: int | None
    topico: int | None
    posto: int | None
    escores: tuple
    rotulos: list[str]
    spans: list
    texto_n: int | None = None


# Um texto da aba Corpus no HTML: cabeçalho do texto e os seus blocos.
@dataclass
class Grupo:
    texto_n: int
    rotulos: list[str]
    itens: list[Item]


# O conjunto pronto para virar arquivo. ``escores`` diz quais colunas de
# escore valem (todas, só o N-TF-IDF no pré-fusão, nenhuma no Corpus);
# ``com_topico`` põe o tópico atual no cabeçalho de cada documento;
# ``total`` é quantos a consulta acha (textos, no Corpus) antes do corte.
@dataclass
class Conjunto:
    titulo: str
    cor: str
    escores: tuple[str, ...]
    com_posto: bool
    itens: list[Item]
    grupos: list[Grupo] = field(default_factory=list)
    com_topico: bool = False
    total: int = 0


# Tradutor das chaves de ``exports:documentSet``.
def _t(lang: str | None):
    return lambda chave, **kw: tr(lang, f"exports:documentSet.{chave}", **kw)


# Item a partir de um documento dos leitores por tópico.
def _item_do_documento(doc, topico: int | None) -> Item:
    return Item(
        doc=int(doc.doc_id),
        segmento=None,
        topico=doc.doc_topic_n if doc.doc_topic_n is not None else topico,
        posto=doc.rank,
        escores=(doc.score_tfidf, doc.score_simi, doc.score_chi2, doc.score),
        rotulos=[m.value for m in doc.metadata],
        spans=list(doc.spans),
    )


# Documentos característicos de um tópico, na ordem da aba, com a busca e
# até ``quantidade`` documentos.
def conjunto_do_topico(
    session: JobSession, lang: str | None, topic_n: int, busca: str | None, quantidade: int | None
) -> Conjunto:
    res = extract_highlighted_texts(session, topic_n, search=busca, limit=quantidade or _TODOS)
    titulo = _t(lang)("titleTopic", n=numero_de_exibicao(topic_n) or "", label=res.topic_label)
    return Conjunto(
        titulo=titulo,
        cor=res.topic_color or _COR_NEUTRA,
        escores=COLUNAS_DE_ESCORE if topic_n >= 0 else (),
        com_posto=topic_n >= 0,
        itens=[_item_do_documento(d, topic_n) for d in res.items],
        total=res.total,
    )


# Documentos de um tópico anterior à fusão: só há o N-TF-IDF, e cada
# documento leva o tópico em que está hoje.
def conjunto_pre_fusao(
    session: JobSession, lang: str | None, topic_n: int, busca: str | None, quantidade: int | None
) -> Conjunto:
    res = extract_pre_fusion_texts(session, topic_n, search=busca, limit=quantidade or _TODOS)
    titulo = _t(lang)("titlePreFusion", n=numero_de_exibicao(topic_n) or "", label=res.topic_label)
    return Conjunto(
        titulo=titulo,
        cor=_COR_NEUTRA,
        escores=COLUNAS_DE_ESCORE[:1],
        com_posto=True,
        itens=[_item_do_documento(d, None) for d in res.items],
        com_topico=True,
        total=res.total,
    )


# O recorte da aba Corpus (busca e filtro de 4 eixos), na ordem do corpus.
# Cada bloco de cada texto vira um item, inclusive o trecho excluído.
def conjunto_do_corpus(
    session: JobSession, lang: str | None, busca: str | None, filtro: dict
) -> Conjunto:
    res = extract_corpus_texts(session, search=busca, limit=_TODOS, **filtro)
    segmentos = _segmentos_dos_excluidos(session)
    grupos = []
    for texto in res.items:
        rotulos = [m.value for m in texto.metadata]
        itens = [_item_do_bloco(b, texto.text_n, rotulos, segmentos) for b in texto.blocks]
        grupos.append(Grupo(texto_n=texto.text_n, rotulos=rotulos, itens=itens))
    return Conjunto(
        titulo=_t(lang)("titleCorpus"),
        cor=_COR_NEUTRA,
        escores=(),
        com_posto=False,
        itens=[i for g in grupos for i in g.itens],
        grupos=grupos,
        total=res.total,
    )


# Item de um bloco da aba Corpus. O trecho excluído não tem documento: é
# achado pelo segmento, que o bloco não traz e sai do texto do trecho.
def _item_do_bloco(bloco, texto_n: int, rotulos: list[str], segmentos: dict) -> Item:
    doc = None if bloco.doc_id is None else int(bloco.doc_id)
    texto = "".join(s.text for s in bloco.spans)
    return Item(
        doc=doc,
        segmento=segmentos.get((texto_n, texto)) if doc is None else None,
        topico=bloco.topic_n,
        posto=None,
        escores=(),
        rotulos=rotulos if doc is not None else [],
        spans=list(bloco.spans),
        texto_n=texto_n,
    )


# Segmento de cada trecho excluído, pela chave (texto, conteúdo), lido do
# mapa que a aba Corpus já guarda no modelo.
def _segmentos_dos_excluidos(session: JobSession) -> dict[tuple[int, str], int]:
    modelo = session.modelo
    descartados = getattr(modelo, "_segmentos_descartados_cache", None) or {}
    return {(indice, texto): segmento for segmento, (indice, texto) in descartados.items()}


# A base classificada com as chaves internas, que o gerador consulta. Quem
# gera vários conjuntos de uma vez (o pacote) a monta uma vez só.
def base_com_chaves(session: JobSession, lang: str | None):
    return _build_classified_dataframe(session, lang, chaves=True)


# Linhas da base classificada do conjunto, na ordem dele: documento pela
# posição, trecho excluído pelo segmento.
def _linhas_da_base(session: JobSession, lang: str | None, itens: Sequence[Item], base=None):
    base, meta_cols = base if base is not None else base_com_chaves(session, lang)
    por_doc = {int(d): i for i, d in base[COLUNA_DOC].items() if pd.notna(d)}
    por_segmento = {}
    if "Segmento" in base.columns:
        excluidos = base[base[COLUNA_DOC].isna()]
        por_segmento = {int(s): i for i, s in excluidos["Segmento"].items() if pd.notna(s)}
    posicoes = [
        por_doc.get(item.doc) if item.doc is not None else por_segmento.get(item.segmento)
        for item in itens
    ]
    linhas = base.loc[[p for p in posicoes if p is not None]]
    return linhas, meta_cols, posicoes


# O arquivo do conjunto no formato pedido. ``base`` é a de
# ``base_com_chaves``, quando já montada.
def arquivo_do_conjunto(
    session: JobSession,
    lang: str | None,
    conjunto: Conjunto,
    sobre: list[tuple[str, str]],
    formato: str,
    base=None,
) -> Arquivo:
    if formato == "html":
        return Arquivo(_html(lang, conjunto, sobre).encode("utf-8"), MEDIA_HTML, "html")
    linhas, meta_cols, posicoes = _linhas_da_base(session, lang, conjunto.itens, base)
    if formato in ("iramuteq", "iramuteqProcessado"):
        texto = _build_iramuteq_corpus(
            linhas, meta_cols, lang, texto_processado=formato == "iramuteqProcessado"
        )
        return Arquivo(texto.encode("utf-8"), MEDIA_TXT, "txt")
    registros = _registros(lang, conjunto, linhas, meta_cols, posicoes)
    if formato == "json":
        corpo = {"sobre": dict(sobre), "documentos": registros}
        texto = json.dumps(corpo, ensure_ascii=False, indent=1, allow_nan=False, default=str)
        return Arquivo(texto.encode("utf-8"), MEDIA_JSON, "json")
    tabela = _tabela(lang, conjunto, registros, meta_cols)
    return arquivo_de_tabelas([tabela], sobre, "csv", rotulos_do_sobre(lang))


# Um registro por documento, já com o texto, o tópico da base e as
# variáveis com o valor original. Chaves fixas: é o JSON lido por código.
def _registros(lang, conjunto: Conjunto, linhas: pd.DataFrame, meta_cols, posicoes) -> list[dict]:
    registros = []
    for item, posicao in zip(conjunto.itens, posicoes, strict=True):
        linha = linhas.loc[posicao] if posicao is not None else None
        registros.append(
            {
                "id": item.doc,
                "texto_n": _texto_n(item, linha),
                "tópico": _celula(linha, "Tópico (nº)"),
                "nome_tópico": _celula(linha, "Nome Tópico"),
                "posto": item.posto if conjunto.com_posto else None,
                "escores": dict(zip(conjunto.escores, item.escores, strict=False)),
                "variáveis": {c: _celula(linha, c) for c in meta_cols},
                "texto": "".join(s.text for s in item.spans),
            }
        )
    return registros


# Número do texto de origem (a partir de 1), do bloco ou do ``Índice`` da
# base.
def _texto_n(item: Item, linha) -> int | None:
    if item.texto_n is not None:
        return item.texto_n + 1
    indice = _celula(linha, "Índice")
    return None if indice in (None, "") else int(indice) + 1


# Valor de uma célula da base pronto para o arquivo: NaN e ausente viram
# ``None``; tipos do numpy viram nativos.
def _celula(linha, coluna: str):
    if linha is None or coluna not in linha.index:
        return None
    valor = linha[coluna]
    if valor is None or (not isinstance(valor, str) and pd.isna(valor)):
        return None
    return valor.item() if hasattr(valor, "item") else valor


# A tabela do CSV: uma linha por documento.
def _tabela(lang, conjunto: Conjunto, registros: list[dict], meta_cols) -> Tabela:
    t = _t(lang)
    colunas = [t("colId"), t("colText"), t("colTopic"), t("colTopicName")]
    colunas += [t("colRank")] if conjunto.com_posto else []
    colunas += list(conjunto.escores) + list(meta_cols) + [t("colContent")]
    linhas = []
    for r in registros:
        linha = [r["id"], r["texto_n"], r["tópico"], r["nome_tópico"]]
        linha += [r["posto"]] if conjunto.com_posto else []
        linha += [r["escores"].get(c) for c in conjunto.escores]
        linha += [r["variáveis"].get(c) for c in meta_cols] + [r["texto"]]
        linhas.append(linha)
    return Tabela(t("sheet"), colunas, linhas)


# Tradutor das chaves de ``exports:view``.
def _t_da_vista(lang: str | None):
    return lambda chave, **kw: tr(lang, f"exports:view.{chave}", **kw)


# Parâmetros do "Sobre" de um conjunto: o que foi recortado e como. O
# título fica de fora com ``com_titulo`` falso (no HTML ele já é o h1); a
# contagem só diz "n de total" quando houve corte.
def parametros_do_conjunto(
    lang: str | None,
    conjunto: str,
    dados: Conjunto,
    busca: str | None,
    filtro: dict,
    *,
    com_titulo: bool = True,
) -> list[tuple[str, object]]:
    t = _t_da_vista(lang)
    pares: list[tuple[str, object]] = []
    if com_titulo:
        pares.append((_chave_do_titulo(t, conjunto), dados.titulo))
    if conjunto == "corpus":
        pares += _filtro_do_corpus(t, filtro)
        pares.append((t("params.order"), t("params.orderCorpus")))
    else:
        ordem = "params.orderTfidf" if conjunto == "preFusion" else "params.orderScore"
        pares.append((t("params.order"), t(ordem)))
    if busca:
        pares.append((t("about.search"), busca))
    n = len(dados.grupos) if conjunto == "corpus" else len(dados.itens)
    chave = "params.texts" if conjunto == "corpus" else "params.documents"
    contagem = n if n == dados.total else t("params.nOfTotal", n=n, total=dados.total)
    pares.append((t(chave), contagem))
    return pares


# Rótulo da primeira linha dos parâmetros: tópico, tópico inicial ou
# conjunto.
def _chave_do_titulo(t, conjunto: str) -> str:
    if conjunto == "topic":
        return t("about.topic")
    if conjunto == "preFusion":
        return t("params.initialTopic")
    return t("about.set")


# Os eixos do filtro da aba Corpus que estão em uso.
def _filtro_do_corpus(t, filtro: dict) -> list[tuple[str, object]]:
    pares: list[tuple[str, object]] = []
    if filtro["topics"]:
        numeros = [numero_de_exibicao(n) for n in filtro["topics"]]
        texto = ", ".join(str(n) if n is not None else t("params.unclassified") for n in numeros)
        pares.append((t("params.topicsPresent"), texto))
    if filtro["meta"]:
        pares.append((t("params.variables"), " · ".join(filtro["meta"])))
    if filtro["min_docs"] is not None or filtro["max_docs"] is not None:
        faixa = f"{filtro['min_docs'] or ''}–{filtro['max_docs'] or ''}"
        pares.append((t("params.docsPerText"), faixa))
    if filtro["diversity"]:
        chave = (
            "params.diversitySingle" if filtro["diversity"] == "single" else "params.diversityMulti"
        )
        pares.append((t("params.diversity"), t(chave)))
    return pares


# --- HTML ---------------------------------------------------------------


# Faces das fontes do app que o HTML usa, embutidas no ``<style>``
# (``iatexto/fontes.py``): documentos, título e legendas nas pilhas de
# leitura, título e interface (``PILHAS``), e o cabeçalho de cada
# documento (posto, ids, data) em IATexto Mono.
_FACES = (
    "serif:400",
    "serif:700",
    "serif:400i",
    "serif:700i",
    "titulo:600",
    "sans:400",
    "sans:600",
    "mono:400",
    "mono:700",
)


# Documento HTML autocontido: CSS inline e fontes embutidas, sem script, no
# idioma do export.
def _html(lang: str | None, conjunto: Conjunto, sobre: list[tuple[str, str]]) -> str:
    t = _t(lang)
    corpo = (
        "".join(_html_do_grupo(lang, g, conjunto) for g in conjunto.grupos)
        if conjunto.grupos
        else "".join(_html_do_item(lang, i, conjunto) for i in conjunto.itens)
    )
    vazio = f'<p class="vazio">{html.escape(t("empty"))}</p>' if not conjunto.itens else ""
    pagina = (
        f"<body><header><h1>{html.escape(conjunto.titulo)}</h1>{_html_do_sobre(sobre)}"
        f"{_html_da_legenda(lang, conjunto)}</header><main>{corpo}{vazio}</main></body>"
    )
    estilo = css_das_fontes(_FACES, pagina) + _css(conjunto.cor)
    return (
        f'<!doctype html><html lang="{html.escape(lang or "pt-BR")}"><head><meta charset="utf-8">'
        f"<title>{html.escape(conjunto.titulo)}</title><style>{estilo}</style></head>"
        f"{pagina}</html>"
    )


# Estilos do arquivo, com as marcas da tela (χ² em negrito, similaridade
# em itálico, TF-IDF sublinhado, fundo pela convergência, busca em amarelo)
# e a regra de impressão: documento não se parte entre páginas.
def _css(cor: str) -> str:
    fundos = "".join(
        f".c{n}{{background:{_com_alfa(cor, a)};padding:1px 2px;border-radius:2px}}"
        for n, a in _ALFA_POR_CONVERGENCIA.items()
    )
    serif, titulo, sans, mono = (PILHAS[p] for p in ("serif", "titulo", "sans", "mono"))
    return (
        f"body{{font-family:{serif};color:#222;background:#fff;"
        "max-width:820px;margin:24px auto;padding:0 16px;line-height:1.55}"
        f"h1{{font-family:{titulo};font-weight:600;font-size:20px;margin:0 0 8px}}"
        "header{border-bottom:2px solid " + cor + ";margin-bottom:20px;padding-bottom:12px}"
        "dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:8px 0;"
        f"font:12px {sans};color:#555}}dt{{font-weight:600}}dd{{margin:0}}"
        f".legenda{{font:12px {sans};color:#555;margin:6px 0 0}}"
        "article{border-left:3px solid " + cor + ";padding:4px 0 4px 12px;margin:0 0 18px;"
        "break-inside:avoid;page-break-inside:avoid}"
        f".cab{{font:12px {mono};color:#555;margin-bottom:2px}}"
        f".cab b{{color:#222}}.vars{{font:12px {sans};color:#777;margin-bottom:4px}}"
        ".texto{white-space:pre-wrap;margin:0}.bloco{margin:0 0 6px}"
        f".excluido{{color:#999}}.tag{{font:11px {sans};color:#555;"
        "border:1px solid #ccc;border-radius:3px;padding:0 4px;margin-right:6px}"
        ".chi2{font-weight:700}.simi{font-style:italic}.tfidf{text-decoration:underline}"
        + fundos
        + ".busca{background:rgba(255,210,0,0.55);padding:1px 2px;border-radius:2px}"
        ".vazio{color:#777}@media print{body{margin:0;max-width:none}}"
    )


# Cor ``#rrggbb`` com transparência, em ``rgba``.
def _com_alfa(cor: str, alfa: float) -> str:
    cor = cor.lstrip("#")
    if len(cor) != 6:
        cor = _COR_NEUTRA.lstrip("#")
    r, g, b = (int(cor[i : i + 2], 16) for i in (0, 2, 4))
    return f"rgba({r},{g},{b},{alfa})"


# Os pares do "Sobre" como lista de definições.
def _html_do_sobre(sobre: list[tuple[str, str]]) -> str:
    pares = "".join(
        f"<dt>{html.escape(str(k))}</dt><dd>{html.escape(str(v))}</dd>" for k, v in sobre
    )
    return f"<dl>{pares}</dl>"


# Legenda das marcas, só quando o conjunto tem vocabulário de tópico.
def _html_da_legenda(lang: str | None, conjunto: Conjunto) -> str:
    if not conjunto.escores and not conjunto.grupos:
        return ""
    return f'<p class="legenda">{html.escape(_t(lang)("legend"))}</p>'


# Um documento dos característicos: posto, tópico, escores, variáveis e
# texto marcado.
def _html_do_item(lang: str | None, item: Item, conjunto: Conjunto) -> str:
    t = _t(lang)
    partes = [f"<b>#{item.posto}</b>"] if conjunto.com_posto and item.posto else []
    if conjunto.com_topico and item.topico is not None:
        partes.append(html.escape(_nome_do_topico(lang, item.topico)))
    partes += [
        f"{html.escape(nome)} {_numero(lang, valor)}"
        for nome, valor in zip(conjunto.escores, item.escores, strict=False)
        if valor is not None
    ]
    cab = f'<div class="cab">{" · ".join(partes)}</div>' if partes else ""
    vars_ = (
        f'<div class="vars">{html.escape(" · ".join(item.rotulos))}</div>' if item.rotulos else ""
    )
    texto = f'<p class="texto">{_html_dos_spans(item.spans)}</p>'
    return f'<article aria-label="{html.escape(t("document"))}">{cab}{vars_}{texto}</article>'


# Um texto da aba Corpus: número, variáveis e os blocos, cada um com a tag
# do tópico em que caiu (o excluído em cinza).
def _html_do_grupo(lang: str | None, grupo: Grupo, conjunto: Conjunto) -> str:
    t = _t(lang)
    n_docs = sum(1 for i in grupo.itens if i.doc is not None)
    cab = f'<div class="cab"><b>{html.escape(t("textN", n=grupo.texto_n + 1))}</b> · '
    cab += f"{html.escape(t('docCount', count=n_docs))}</div>"
    vars_ = (
        f'<div class="vars">{html.escape(" · ".join(grupo.rotulos))}</div>' if grupo.rotulos else ""
    )
    blocos = "".join(_html_do_bloco(lang, i) for i in grupo.itens)
    return f"<article>{cab}{vars_}{blocos}</article>"


# Um bloco do texto da aba Corpus.
def _html_do_bloco(lang: str | None, item: Item) -> str:
    if item.doc is None:
        tag = _t(lang)("excluded")
        classe = "bloco excluido"
    else:
        tag = _nome_do_topico(lang, item.topico)
        classe = "bloco"
    return (
        f'<p class="{classe} texto"><span class="tag">{html.escape(tag)}</span>'
        f"{_html_dos_spans(item.spans)}</p>"
    )


# Nome curto do tópico de um documento: "Tópico 3" ou "Não classificado".
def _nome_do_topico(lang: str | None, topico: int | None) -> str:
    numero = None if topico is None else numero_de_exibicao(int(topico))
    if numero is None:
        return tr(lang, "exports:outlierLabel")
    return _t(lang)("topicN", n=numero)


# Os trechos marcados do texto, com uma classe por marca.
def _html_dos_spans(spans) -> str:
    saida = []
    for span in spans:
        texto = html.escape(span.text)
        marcas = list(span.marks or [])
        classes = [m for m in marcas if m in _MARCAS_DE_VOCABULARIO]
        n = len(classes)
        if n:
            classes.append(f"c{min(n, 3)}")
        if "search" in marcas:
            classes.append("busca")
        saida.append(f'<span class="{" ".join(classes)}">{texto}</span>' if classes else texto)
    return "".join(saida)


# Escore com três casas, na vírgula ou no ponto do idioma.
def _numero(lang: str | None, valor: float) -> str:
    texto = f"{valor:.3f}"
    return texto if (lang or "pt").lower().startswith("en") else texto.replace(".", ",")


__all__ = [
    "FORMATOS_DE_CONJUNTO",
    "Conjunto",
    "arquivo_do_conjunto",
    "base_com_chaves",
    "conjunto_do_corpus",
    "conjunto_do_topico",
    "conjunto_pre_fusao",
    "parametros_do_conjunto",
]
