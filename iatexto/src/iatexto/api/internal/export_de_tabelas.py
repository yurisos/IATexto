from __future__ import annotations
import unicodedata
from typing import TYPE_CHECKING
import pandas as pd
from iatexto.api.internal.arquivo_de_tabelas import Tabela
from iatexto.api.internal.metadata_inventory import mascara_de_metadado
from iatexto.api.internal.results import (
    _mascara_de_vocabulario,
    _partilha_pre_fusao,
    _pre_fusion_topics,
    _require_iatexto,
    chi2_ordenado,
    dados_nuvem_sem_mascara,
    extract_topic_metadata,
    extract_topic_vocabulary,
    extract_topics,
    rotulos_da_nuvem,
)
from iatexto.i18n import tr
from iatexto.topic_display import numero_de_exibicao

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Tabelas das vistas de tabela:
# vocabulário e vocabulário removido (Etapa 04), χ², nuvem de palavras e
# lista de tópicos (Etapa 08). Sai sempre a tabela inteira, na ordem da
# tela: a busca se refaz na planilha, e o que só o desenho decide (a
# nuvem) vira coluna de marca, sem recalcular nada. As tabelas que o front já tem
# inteiras (vizinhos, Perfil, vocabulário associado, tópicos da Etapa 06)
# chegam prontas pela rota genérica e não passam por aqui.


# Tradutor das chaves de ``exports:view``.
def _t(lang: str | None):
    return lambda chave, **kw: tr(lang, f"exports:view.{chave}", **kw)


# Chave de ordenação alfabética sem acento: "álcool" ordena como "alcool".
def chave_alfabetica(s: str) -> str:
    return unicodedata.normalize("NFD", str(s).lower()).encode("ascii", "ignore").decode("ascii")


# --------------------------------------------------------------------- #
# Etapa 04                                                              #
# --------------------------------------------------------------------- #


# A tabela de vocabulário (``stats_vocabulario_df``) filtrada pela busca e
# na ordem da tela. Serve à página da Etapa 04 e ao export.
def vocabulario_ordenado(session: JobSession, q: str, sort_by: str, sort_dir: str) -> pd.DataFrame:
    stats = session.stats_vocabulario_df
    if stats is None or stats.empty:
        return pd.DataFrame()
    asc = sort_dir == "asc"
    if sort_by == "palavra":
        ordenada = stats.sort_index(ascending=asc, key=lambda idx: idx.map(chave_alfabetica))
    elif sort_by == "formas":
        formas = session.dict_formas_associadas or {}
        n_formas = stats.index.map(lambda w: len(formas.get(str(w), {})))
        ordenada = (
            stats.assign(_nf=n_formas)
            .sort_values("_nf", ascending=asc, kind="stable")
            .drop(columns=["_nf"])
        )
    elif sort_by == "contingencia":
        ordenada = stats.sort_values(by="Contingência (N)", ascending=asc)
    elif sort_by == "tfidf":
        ordenada = stats.sort_values(by="TF-IDF médio (0-1)", ascending=asc)
    else:
        ordenada = stats.sort_values(by="Frequência (F)", ascending=asc)
    busca = (q or "").strip().lower()
    if busca:
        dentro = ordenada.index.astype(str).str.lower().str.contains(busca, na=False, regex=False)
        ordenada = ordenada[dentro]
    return ordenada


# As palavras vazias reconhecidas (forma, contagem) filtradas e ordenadas
# como na tela.
def palavras_vazias_ordenadas(
    session: JobSession, q: str, sort_by: str, sort_dir: str
) -> list[tuple[str, int]]:
    reconhecidas = list(session.stopwords_reconhecidas or [])
    busca = (q or "").strip().lower()
    if busca:
        reconhecidas = [(sw, c) for sw, c in reconhecidas if busca in str(sw).lower()]
    desc = sort_dir != "asc"
    if sort_by == "stopword":
        return sorted(reconhecidas, key=lambda x: chave_alfabetica(x[0]), reverse=desc)
    return sorted(reconhecidas, key=lambda x: x[1], reverse=desc)


# As formas originais de um termo, da mais frequente para a menos, como
# "forma (contagem)" separadas por "; ". Todas, sem o teto da tela.
def _formas_originais(formas: dict) -> str:
    pares = sorted(formas.items(), key=lambda x: int(x[1] or 0), reverse=True)
    return "; ".join(f"{f} ({int(c or 0)})" for f, c in pares)


# Tabela do vocabulário (Etapa 04): termo, formas originais, F, N e TF-IDF.
def tabelas_do_vocabulario(
    session: JobSession, lang: str | None, q: str, sort_by: str, sort_dir: str
) -> list[Tabela]:
    t = _t(lang)
    ordenada = vocabulario_ordenado(session, q, sort_by, sort_dir)
    formas = session.dict_formas_associadas or {}
    linhas = [
        [
            str(termo),
            _formas_originais(formas.get(str(termo), {}) or {}),
            int(linha.get("Frequência (F)", 0) or 0),
            int(linha.get("Contingência (N)", 0) or 0),
            float(linha.get("TF-IDF médio (0-1)", 0.0) or 0.0),
        ]
        for termo, linha in ordenada.iterrows()
    ]
    colunas = [
        t(f"cols.{c}") for c in ("term", "originalForms", "occurrences", "docsWithTerm", "tfidf")
    ]
    return [Tabela(t("sheets.vocabulary"), colunas, linhas)]


# Tabela do vocabulário removido (Etapa 04): forma e F.
def tabelas_do_vocabulario_removido(
    session: JobSession, lang: str | None, q: str, sort_by: str, sort_dir: str
) -> list[Tabela]:
    t = _t(lang)
    linhas = [
        [str(sw), int(c)] for sw, c in palavras_vazias_ordenadas(session, q, sort_by, sort_dir)
    ]
    colunas = [t("cols.removedForm"), t("cols.occurrences")]
    return [Tabela(t("sheets.removed"), colunas, linhas)]


# --------------------------------------------------------------------- #
# Etapa 08 · χ²                                                         #
# --------------------------------------------------------------------- #


# Cabeçalho de uma coluna do χ²: "Tópico N" no número de exibição; "Total"
# traduzido.
def _coluna_do_chi2(t, coluna: str) -> str:
    if coluna == "Total":
        return t("cols.total")
    if coluna.startswith("Tópico "):
        return t("cols.nodeTopic", n=numero_de_exibicao(int(coluna[7:])))
    return coluna


# Valor de uma célula: vazio quando não há.
def _celula(df: pd.DataFrame, idx, coluna: str):
    if coluna not in df.columns:
        return None
    valor = df.at[idx, coluna]
    return None if pd.isna(valor) else float(valor)


# As duas leituras da tabela de associações, escores χ² e contingência,
# com as mesmas linhas (a busca e a ordem da tela) e as mesmas colunas. As
# características vão com o identificador do χ² (``*`` nas categorias).
def tabelas_do_chi2(
    session: JobSession, lang: str | None, q: str, sort_by: str, sort_dir: str
) -> list[Tabela]:
    t = _t(lang)
    ordem, df_chi2, df_cont, colunas = chi2_ordenado(session, q, sort_by, sort_dir)
    cabecalho = [t("cols.characteristic"), *(_coluna_do_chi2(t, c) for c in colunas)]
    tabelas = []
    for nome, df in ((t("sheets.chi2"), df_chi2), (t("sheets.contingency"), df_cont)):
        linhas = [[str(idx), *(_celula(df, idx, c) for c in colunas)] for idx in ordem]
        tabelas.append(Tabela(nome, cabecalho, linhas))
    return tabelas


# --------------------------------------------------------------------- #
# Etapa 08 · nuvem de palavras                                          #
# --------------------------------------------------------------------- #


# Termos da nuvem de um tópico, do maior peso para o menor: termo, rótulo
# (com máscara ativa), N-TF-IDF, métodos concordantes (N-TF-IDF, N-Simi e
# χ², o tom da cor) e se o termo coube no desenho com as opções da figura.
# Sai todo termo com peso.
def tabelas_da_nuvem(
    session: JobSession, lang: str | None, topic_n: int, opcoes: dict
) -> list[Tabela]:
    from iatexto.steps.model.utils.wordcloud import termos_desenhados

    t = _t(lang)
    cor, pesos, grau = dados_nuvem_sem_mascara(session, topic_n)
    tabela = _mascara_de_vocabulario(session)
    rotulos = rotulos_da_nuvem(tabela, pesos)
    pesos_exibidos = {rotulos[termo]: peso for termo, peso in pesos.items()}
    graus_exibidos = {rotulos[termo]: g for termo, g in grau.items() if termo in rotulos}
    desenhados = set(termos_desenhados(cor, pesos_exibidos, graus_exibidos, **opcoes))
    ordem = sorted(pesos, key=lambda termo: (-pesos[termo], termo))
    linhas = []
    for termo in ordem:
        linha = [termo]
        if tabela:
            linha.append(rotulos[termo].rstrip("​"))
        linha += [pesos[termo], int(grau.get(termo, 0))]
        linha.append(t("cols.yes") if rotulos[termo] in desenhados else t("cols.no"))
        linhas.append(linha)
    chaves = ["term", *(["termLabel"] if tabela else []), "ntfidf", "methods", "inCloud"]
    return [Tabela(t("sheets.cloud"), [t(f"cols.{c}") for c in chaves], linhas)]


# --------------------------------------------------------------------- #
# Etapa 08 · lista de tópicos                                           #
# --------------------------------------------------------------------- #


# Os três critérios do vocabulário: o campo do escore na linha da tabela
# do Perfil e a chave da coluna.
_CRITERIOS = (("w_tfidf", "termsNtfidf"), ("w_simi", "termsNsimi"), ("chi2", "termsChi2"))


# Os termos de um critério, do maior escore ao menor: os que têm escore
# nele (cada critério tem a sua lista; a tabela do Perfil é a união das
# três). No χ², só os positivos, como na lista do critério.
def _termos_do_criterio(linhas, campo: str) -> list[str]:
    com_escore = [
        r for r in linhas if getattr(r, campo) is not None and (campo != "chi2" or r.chi2 > 0)
    ]
    com_escore.sort(key=lambda r: (-getattr(r, campo), r.palavra))
    return [r.palavra for r in com_escore]


# O termo como a tela o mostra: o rótulo da máscara de vocabulário, se há.
def _termo_exibido(mascara: dict[str, str], termo: str) -> str:
    return (mascara.get(termo) or termo).rstrip("\u200b")


# As categorias sobrerrepresentadas do tópico (a aba Variáveis associadas
# do Perfil), como a aba Associações as escreve: ``*variável: valor``, com
# a máscara de variáveis.
def _categorias_associadas(session: JobSession, topic_n: int, mascara) -> str:
    linhas = extract_topic_metadata(session, topic_n).rows
    return ", ".join(f"*{mascara.compostos.get(r.rotulo, r.rotulo)}" for r in linhas)


# Os tópicos atuais: nº, rótulo, documentos, % dos documentos, os termos de
# cada critério (do maior escore ao menor) e as categorias associadas,
# quando o projeto tem variáveis. ``vocabularios`` (nº → linhas do Perfil)
# é preenchido aqui para a aba de vocabulário não pedir as tabelas de novo.
def _topicos_atuais(session: JobSession, t, vocabularios: dict) -> Tabela:
    resumo = extract_topics(session)
    mascara = _mascara_de_vocabulario(session)
    modelo = _require_iatexto(session).modelo
    metadados = getattr(modelo, "metadados_df", None)
    com_variaveis = metadados is not None and len(metadados.columns) > 0
    mascara_meta = mascara_de_metadado(session) if com_variaveis else None
    linhas = []
    for tp in resumo.topics:
        vocabulario = vocabularios.setdefault(tp.n, extract_topic_vocabulary(session, tp.n).rows)
        linha = [numero_de_exibicao(tp.n), tp.label, tp.n_documents, tp.share_pct]
        linha += [
            ", ".join(_termo_exibido(mascara, p) for p in _termos_do_criterio(vocabulario, campo))
            for campo, _ in _CRITERIOS
        ]
        if com_variaveis:
            linha.append(_categorias_associadas(session, tp.n, mascara_meta))
        linhas.append(linha)
    chaves = ["topicNumber", "topicLabel", "documents", "pctDocuments"]
    chaves += [c for _, c in _CRITERIOS] + (["associatedCategories"] if com_variaveis else [])
    return Tabela(t("sheets.current"), [t(f"cols.{c}") for c in chaves], linhas)


# A similaridade entre os tópicos atuais, a mesma da rede de tópicos
# (cosseno entre os centroides, de -1 a 1), inteira: a rede corta por
# percentil, esta matriz não.
def _similaridade_entre_topicos(session: JobSession, t) -> Tabela | None:
    modelo = _require_iatexto(session).modelo
    matriz = getattr(modelo, "similaridades_topicos_x_topicos", None)
    if matriz is None:
        return None
    numeros = [tp.n for tp in extract_topics(session).topics if 0 <= tp.n < len(matriz)]
    colunas = [t("cols.topicNumber")] + [str(numero_de_exibicao(n)) for n in numeros]
    linhas = [
        [numero_de_exibicao(i)] + [round(float(matriz[i][j]), 4) for j in numeros] for i in numeros
    ]
    return Tabela(t("sheets.topicSimilarity"), colunas, linhas)


# O vocabulário de todos os tópicos no formato da tabela do Perfil, com o
# nº do tópico na frente.
def _vocabulario_dos_topicos(session: JobSession, t, vocabularios: dict) -> Tabela:
    mascara = _mascara_de_vocabulario(session)
    linhas = []
    for n, vocabulario in vocabularios.items():
        for r in vocabulario:
            linha = [numero_de_exibicao(n), r.palavra]
            if mascara:
                linha.append(_termo_exibido(mascara, r.palavra))
            linha += [r.ocorrencias or None, r.f, r.F, r.f_pct, r.n, r.N, r.n_pct]
            linha += [r.w_tfidf, r.w_simi, r.chi2, r.sig or None]
            linhas.append(linha)
    chaves = ["topicNumber", "term", *(["termLabel"] if mascara else []), "originalForms"]
    chaves += ["fTopic", "occurrences", "fPct", "nTopic", "docsWithTerm", "nPct"]
    chaves += ["ntfidf", "nsimi", "chi2", "sig"]
    return Tabela(t("sheets.vocabulary"), [t(f"cols.{c}") for c in chaves], linhas)


# Os tópicos de antes da fusão: nº inicial, rótulo, documentos, o tópico
# atual que recebeu a maior parte e a partilha inteira ("3: 120; 5: 4";
# "-" conta os que uma exclusão posterior devolveu aos não classificados).
# ``None`` sem fusão.
def _topicos_pre_fusao(modelo, t) -> Tabela | None:
    topicos = _pre_fusion_topics(modelo)
    if not topicos:
        return None
    partilha = _partilha_pre_fusao(modelo)

    def _numero(n):
        return "-" if n == -1 else str(numero_de_exibicao(n))

    linhas = [
        [
            numero_de_exibicao(tp.n),
            tp.label,
            tp.size,
            None if tp.merged_into is None else numero_de_exibicao(tp.merged_into),
            "; ".join(f"{_numero(d)}: {c}" for d, c in partilha.get(tp.n, [])),
        ]
        for tp in topicos
    ]
    colunas = [
        t(f"cols.{c}")
        for c in ("initialNumber", "topicLabel", "documents", "mergedInto", "currentShare")
    ]
    return Tabela(t("sheets.preFusion"), colunas, linhas)


# Os tópicos excluídos na Etapa 07, pelo registro gravado na exclusão.
# Exclusões de antes do registro só têm o rótulo; as demais colunas ficam
# vazias. ``None`` sem exclusão.
def _topicos_excluidos(modelo, t) -> Tabela | None:
    registro = list(getattr(modelo, "registro_topicos_excluidos", ()) or ())
    rotulos = list(getattr(modelo, "rotulos_topicos_excluidos", ()) or ())
    if not registro and not rotulos:
        return None
    momento = {"antes": t("cols.beforeFusion"), "depois": t("cols.afterFusion")}
    linhas = [
        [
            r.get("numero"),
            r.get("rotulo", ""),
            momento.get(r.get("momento"), ""),
            r.get("tamanho"),
            ", ".join(r.get("termos") or []),
        ]
        for r in registro
    ]
    for rotulo in rotulos[len(registro) :]:
        linhas.append([None, str(rotulo).split(" - ", 1)[-1], None, None, None])
    colunas = [
        t(f"cols.{c}") for c in ("numberAtExclusion", "topicLabel", "moment", "documents", "terms")
    ]
    return Tabela(t("sheets.excluded"), colunas, linhas)


# Lista de tópicos: os atuais, a similaridade entre eles, o
# vocabulário de cada um no formato do Perfil e, quando houve, os de antes
# da fusão e os excluídos, uma aba por grupo (a fusão e a exclusão
# renumeram, e os números não estão no mesmo espaço).
def tabelas_da_lista_de_topicos(session: JobSession, lang: str | None) -> list[Tabela]:
    t = _t(lang)
    vocabularios: dict = {}
    tabelas = [_topicos_atuais(session, t, vocabularios)]
    modelo = _require_iatexto(session).modelo
    extras = (
        _similaridade_entre_topicos(session, t),
        _vocabulario_dos_topicos(session, t, vocabularios),
        _topicos_pre_fusao(modelo, t),
        _topicos_excluidos(modelo, t),
    )
    return tabelas + [x for x in extras if x is not None]


__all__ = [
    "chave_alfabetica",
    "palavras_vazias_ordenadas",
    "tabelas_da_lista_de_topicos",
    "tabelas_da_nuvem",
    "tabelas_do_chi2",
    "tabelas_do_vocabulario",
    "tabelas_do_vocabulario_removido",
    "vocabulario_ordenado",
]
