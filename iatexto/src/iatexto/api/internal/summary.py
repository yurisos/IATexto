from __future__ import annotations
import platform
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime
from importlib.metadata import PackageNotFoundError
from importlib.metadata import version as versao_do_pacote
from typing import TYPE_CHECKING, Any
from iatexto import __version__ as iatexto_version
from iatexto.api.internal import masks
from iatexto.api.internal.coherence_report import blocos_de_coerencia
from iatexto.api.internal.metadata_inventory import (
    MascaraDeMetadado,
    aplicar_no_par,
    mascara_de_metadado,
)
from iatexto.api.internal.project_log import MAX_EVENTOS, ler_eventos
from iatexto.api.internal.results import (
    extract_afc_summary,
    extract_embed_summary,
    extract_highlighted_texts,
    extract_initial_topics,
    extract_lexical,
    extract_semantic_map_extremes,
    extract_topic_metadata,
    extract_topic_underrepresented,
    extract_topics,
    get_refine_state,
)
from iatexto.api.internal.vocabulary_inventory import aplicar, mascara_de_vocabulario
from iatexto.api.mapping import filtro_de_vocabulario_ativo, parametros_de_segmentacao
from iatexto.api.schemas import FrontendState
from iatexto.documentos import documentos_por_texto
from iatexto.i18n import fmt_duracao, fmt_int, fmt_list, fmt_num, tr
from iatexto.steps.model.utils.coherence import ROTULOS_FONTES
from iatexto.steps.model.utils.topic_model.mixins.topics import TERMOS_POR_ROTULO
from iatexto.steps.preprocess.utils.lemma_sources import (
    fontes_lema_da_lingua,
    ler_dicionario_usuario,
)
from iatexto.steps.preprocess.utils.stopword_sources import codigo_snowball, fontes_da_lingua
from iatexto.topic_display import numero_de_exibicao

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Síntese metodológica da análise — prosa descritiva + parâmetros por
# etapa, para o relatório de método (``export/report.html``).
#
# Todo texto sai do namespace ``report`` dos catálogos de tradução
# (``iatexto/i18n.py``), no idioma pedido pelo export; números saem com os
# separadores desse idioma.
#
# Cada seção lê diretamente de ``session`` (config do wizard + estado do
# pipeline já fitado) ou de ``extract_*``/``read_coherence`` já
# existentes; nenhuma reprocessa dado (a única exceção deliberada é
# ``extract_semantic_map_extremes``, que só lê coordenadas JÁ
# cacheadas). O relatório é procedimental, salvo a seção "Resultados", que
# expõe um recorte enxuto do vocabulário e das associações por tópico,
# no mesmo formato do tooltip da rede de tópicos, mais os documentos
# mais característicos de cada tópico (``texts_limit``).
#
# Nomenclatura (ver memória ``nomenclatura-texto-documento``): "texto"
# é uma linha do banco de dados original, antes de qualquer
# segmentação; "documento" é a unidade de análise final — que pode
# COINCIDIR com o texto inteiro, ou ser um parágrafo, ou uma janela de
# contexto (JC), dependendo da segmentação aplicada na Etapa 02.

T = Callable[..., str]

# Tipo de variável (valor interno do wizard) → chave do rótulo que a
# própria Etapa 01 mostra, para o relatório usar o mesmo nome.
_CHAVE_TIPO_VARIAVEL = {
    "categórica": "categorical",
    "descritiva": "descriptive",
    "temporal": "temporal",
    "linguística": "linguistic",
    "tópico": "topic",
    "texto": "text",
}

# Papéis da Etapa 01 que não são variável de contexto: a fonte de texto é o
# próprio texto, e a excluída não entra no corpus.
_PAPEIS_FORA_DO_CONTEXTO = {"texto", "excluído"}

# Seção do state → etapa cujo retrato diz com que valores ela rodou. O
# pré-processamento sai do ``vectorize``, o último a ler a seção (min_df,
# max_df e a retenção de documentos são dele).
_SECOES_EXECUTADAS = (
    ("unit", "segment"),
    ("preproc", "vectorize"),
    ("embed", "embed"),
    ("topics", "model"),
)

_METRICAS_LEXICAS = ("freq", "tfidf", "specificity")


# Tradutor do relatório no idioma pedido: ``t("corpus.title")``.
def _tradutor(lang: str | None) -> T:
    return lambda chave, **params: tr(lang, f"report:{chave}", **params)


# Data em UTC no formato do relatório: por extenso no subtítulo, curta nas
# tabelas de parâmetros.
def formatar_data(t: T, quando: datetime, *, longa: bool) -> str:
    quando = quando.astimezone(UTC)
    hora = {"hour": f"{quando.hour:02d}", "minute": f"{quando.minute:02d}", "year": quando.year}
    if longa:
        return t("date.long", day=quando.day, month=t(f"date.months.{quando.month}"), **hora)
    return t("date.short", day=f"{quando.day:02d}", monthNumber=f"{quando.month:02d}", **hora)


# Nome do idioma com o código, "português (pt)"; código sem nome passa cru.
def _nome_idioma(t: T, lang: str | None, codigo: str) -> str:
    chave = f"lang:names.{codigo}"
    nome = tr(lang, chave)
    return codigo if nome == chave else t("corpus.languageName", name=nome, code=codigo)


# Lista de idiomas em prosa: "português (pt) e inglês (en)".
def _idiomas_em_prosa(t: T, lang: str | None, codigos) -> str:
    return fmt_list(lang, [_nome_idioma(t, lang, c) for c in codigos])


# Monta a síntese completa: uma seção por etapa do pipeline, cada uma
# com parágrafos em prosa e uma tabela de parâmetros. Assume que
# ``model`` já completou (guardado pelo router antes de chamar isto) —
# por isso não checa ``completed_stages`` seção a seção.
#
# ``texts_limit`` é quantos documentos característicos entram por tópico
# na seção "Resultados"; ``0`` omite o bloco de textos inteiro. ``pacote``
# diz o que acompanha o relatório no pacote de resultados (``tabelas``,
# ``visualizador``); ``None`` é o relatório avulso, que não menciona o
# pacote. O texto descreve a configuração com que cada etapa RODOU
# (``_state_executado``), não a da tela.
def build_methodology_summary(
    session: JobSession,
    *,
    texts_limit: int = 20,
    lang: str | None = None,
    pacote: dict[str, bool] | None = None,
) -> dict[str, Any]:
    state = _state_executado(session)
    tabelas = bool(pacote and pacote.get("tabelas"))
    # Lida uma vez e repassada às três seções que escrevem termos. O
    # relatório não tem a ponta que exibe onde o app resolve as máscaras de
    # vocabulário e de metadado, então a resolução é aqui — e ler o arquivo
    # por seção seria um acesso a disco por bloco.
    termos = mascara_de_vocabulario(session)
    secoes = [
        _secao_corpus(session, state, lang),
        _secao_unidade(session, state, lang, tabelas),
        _secao_preprocessamento(session, state, lang),
        _secao_lexical(session, state, lang, termos),
        _secao_semantica(session, state, lang, termos),
        _secao_modelagem(session, state, lang),
        _secao_refinamento(session, state, lang, termos, tabelas),
        _secao_resultados(session, state, texts_limit, lang, termos, tabelas),
    ]
    ac = _secao_ac(session, lang, termos)
    if ac is not None:
        secoes.append(ac)
    secoes += [_secao_ambiente(lang), _secao_citacao(lang)]
    execucoes = _execucoes(session)
    for secao in secoes:
        _anexar_execucao(_tradutor(lang), lang, secao, execucoes)
    return {
        "projeto": session.name,
        "introducao": _introducao(_tradutor(lang), texts_limit, pacote),
        "secoes": secoes,
    }


# O state com que as etapas rodaram: cada seção que alimenta o pipeline
# sai do retrato da etapa que a consumiu (``estado_executado``). Sem
# retrato (projeto anterior ao registro) ou com retrato ilegível, vale a
# seção atual. Variáveis e rótulos seguem do state atual: o nome é camada
# de exibição, e mudar papel ou tipo refaz o carregamento.
def _state_executado(session: JobSession) -> FrontendState:
    state = session.state
    retratos = getattr(session, "estado_executado", None) or {}
    trocas = {}
    for secao, etapa in _SECOES_EXECUTADAS:
        retrato = retratos.get(etapa)
        if retrato is None:
            continue
        try:
            trocas[secao] = getattr(FrontendState.model_validate(retrato), secao)
        except ValueError:
            continue
    return state.model_copy(update=trocas)


# Parágrafos de abertura: o que o relatório cobre e, no pacote, o que o
# acompanha.
def _introducao(t: T, texts_limit: int, pacote: dict[str, bool] | None) -> list[str]:
    paragrafos = [
        t("intro"),
        t("introResultsTexts") if texts_limit > 0 else t("introResults"),
    ]
    tabelas = bool(pacote and pacote.get("tabelas"))
    visualizador = bool(pacote and pacote.get("visualizador"))
    if tabelas or visualizador:
        chave = "both" if tabelas and visualizador else "tables" if tabelas else "viewer"
        paragrafos.append(t(f"introPackage.{chave}"))
    return [" ".join(paragrafos)]


# Stage do pipeline por trás de cada seção, para a data de execução.
# Refinamento e resultados não são stages. O tempo só entra nas duas
# etapas caras (representação e modelagem), onde ele pesa na decisão de
# repetir uma análise.
_STAGE_DA_SECAO = {
    "corpus": "load",
    "unidade": "segment",
    "preprocessamento": "preprocess",
    "lexical": "vectorize",
    "semantica": "embed",
    "modelagem": "model",
}
_STAGES_COM_DURACAO = {"embed", "model"}


# Última conclusão de cada stage no registro do projeto: ``{stage: evento}``.
# Vazio sem pasta ou sem registro (projeto importado de pacote leve, ou
# registro aparado): a seção só perde a linha de data.
def _execucoes(session: JobSession) -> dict[str, dict]:
    pasta = getattr(session, "folder", None)
    if pasta is None:
        return {}
    eventos = ler_eventos(pasta.root, limite=MAX_EVENTOS)
    return {e["etapa"]: e for e in eventos if e.get("code") == "stage.done" and e.get("etapa")}


# Acrescenta à tabela de parâmetros da seção a data (UTC, como a data de
# geração do relatório) e, nas etapas caras, o tempo de execução.
def _anexar_execucao(t: T, lang: str | None, secao: dict, execucoes: dict[str, dict]) -> None:
    stage = _STAGE_DA_SECAO.get(secao["id"])
    evento = execucoes.get(stage) if stage else None
    if evento is None:
        return
    quando = formatar_data(t, datetime.fromisoformat(evento["ts"]), longa=False)
    secao.setdefault("parametros", []).append((t("paramExecutedAt"), quando))
    segundos = (evento.get("params") or {}).get("seconds")
    if stage in _STAGES_COM_DURACAO and segundos is not None:
        secao["parametros"].append((t("paramDuration"), fmt_duracao(lang, segundos)))


# "sim"/"não" no idioma do relatório.
def _sim_nao(t: T, valor: bool) -> str:
    return t("yes") if valor else t("no")


# "ativo"/"desativado" no idioma do relatório.
def _ativo(t: T, valor: bool) -> str:
    return t("active") if valor else t("inactive")


# Nome do tipo de variável como a Etapa 01 o mostra; tipo desconhecido
# passa cru.
def _tipo_variavel(lang: str | None, tipo: str) -> str:
    chave = _CHAVE_TIPO_VARIAVEL.get(tipo)
    return tr(lang, f"preparation:corpus.varTypes.{chave}") if chave else tipo


# Tipos das variáveis em prosa, com o rótulo concordando com a contagem:
# "2 categóricas e 1 temporal". Uma variável só dispensa o número.
def _tipos_em_prosa(t: T, lang: str | None, contagem_por_tipo: dict[str, int]) -> str:
    def rotulo(tipo: str, n: int) -> str:
        chave = _CHAVE_TIPO_VARIAVEL.get(tipo)
        return t(f"corpus.varTypes.{chave}", count=n) if chave else tipo

    itens = sorted(contagem_por_tipo.items())
    if sum(contagem_por_tipo.values()) == 1:
        return rotulo(*itens[0])
    return fmt_list(lang, [t("corpus.variableCount", n=n, type=rotulo(tipo, n)) for tipo, n in itens])


# Fontes de texto do corpus carregado, com o rótulo que o usuário lê (o
# da Etapa 01, quando renomeou a coluna). Uma só sem empilhamento.
def _fontes_de_texto_lidas(session: JobSession, state) -> list[str]:
    fontes = list(session.colunas_texto_origem or [])
    nomes = {
        str(v.column): v.name
        for v in state.metadata.variables
        if v.type == "texto" and v.column and v.name
    }
    return [nomes.get(f, f) for f in fontes]


# Corpus lido de um arquivo no formato do IRaMuTeQ (.txt ou .docx), com
# ou sem códigos ``-*``.
def _formato_iramuteq(session: JobSession) -> bool:
    if session.codigos_texto:
        return True
    nome = str(session.input_filename or "").lower()
    return nome.endswith((".txt", ".docx"))


# De onde os textos foram lidos: colunas da planilha, códigos ``-*`` do
# IRaMuTeQ ou o corpus do IRaMuTeQ sem códigos.
def _frase_fontes(t: T, lang: str | None, session: JobSession, fontes: list[str]) -> str:
    citadas = fmt_list(lang, [f'"{f}"' for f in fontes])
    if session.codigos_texto:
        if len(fontes) >= 2:
            return t("corpus.codes", codes=citadas)
        return t("corpus.code", code=fontes[0] if fontes else session.coluna_texto_origem)
    if _formato_iramuteq(session):
        return t("corpus.iramuteq")
    if len(fontes) >= 2:
        return t("corpus.columns", columns=citadas)
    return t("corpus.column", column=session.coluna_texto_origem)


# Frases das variáveis de contexto: quantas e de que tipos, mais a nota
# das descritivas, que ficam fora dos testes.
def _frases_variaveis(t: T, lang: str | None, contagem_por_tipo: dict[str, int]) -> list[str]:
    total = sum(contagem_por_tipo.values())
    if not total:
        return [t("corpus.noVariables")]
    frases = [t("corpus.variables", count=total, types=_tipos_em_prosa(t, lang, contagem_por_tipo))]
    if contagem_por_tipo.get("descritiva"):
        frases.append(t("corpus.descriptiveNote"))
    return frases


def _secao_corpus(session: JobSession, state, lang: str | None) -> dict[str, Any]:
    t = _tradutor(lang)
    variaveis = [v for v in state.metadata.variables if v.type not in _PAPEIS_FORA_DO_CONTEXTO]
    n_textos = session.n_textos or 0
    n_descartados = session.n_textos_descartados or 0
    linguas = session.linguas_utilizadas or []

    paragrafos = [
        t(
            "corpus.source",
            file=session.input_filename or t("corpus.importedFile"),
            count=n_textos,
            n=fmt_int(lang, n_textos),
        )
    ]
    fontes = _fontes_de_texto_lidas(session, state)
    if n_descartados:
        chave = "corpus.discardedCells" if len(fontes) >= 2 else "corpus.discarded"
        paragrafos.append(t(chave, count=n_descartados, n=fmt_int(lang, n_descartados)))
    paragrafos.append(_frase_fontes(t, lang, session, fontes))
    if linguas:
        paragrafos.append(
            t("corpus.languages", count=len(linguas), languages=_idiomas_em_prosa(t, lang, linguas))
        )
    contagem_por_tipo: dict[str, int] = {}
    for v in variaveis:
        contagem_por_tipo[v.type] = contagem_por_tipo.get(v.type, 0) + 1
    paragrafos += _frases_variaveis(t, lang, contagem_por_tipo)

    parametros = [
        (t("corpus.paramTexts"), fmt_int(lang, n_textos)),
        (t("corpus.paramDiscarded"), fmt_int(lang, n_descartados)),
        (t("corpus.paramColumn"), ", ".join(fontes) if fontes else str(session.coluna_texto_origem)),
        (
            t("corpus.paramLanguages"),
            ", ".join(_nome_idioma(t, lang, c) for c in linguas) if linguas else t("corpus.notIdentified"),
        ),
        (t("corpus.paramVariables"), str(len(variaveis))),
    ]
    parametros += [
        (t("corpus.paramVariablesOfType", type=_tipo_variavel(lang, tipo)), str(n))
        for tipo, n in sorted(contagem_por_tipo.items())
    ]
    tabelas = []
    if variaveis:
        tabelas.append({
            "titulo": t("corpus.tableTitle"),
            "colunas": [t("corpus.colVariable"), t("corpus.colType")],
            "linhas": [[v.name or v.column, _tipo_variavel(lang, v.type)] for v in variaveis],
        })
    return {
        "id": "corpus",
        "titulo": t("corpus.title"),
        "paragrafos": paragrafos,
        "parametros": parametros,
        "tabelas": tabelas,
    }


# Frase que fecha a seção da unidade de análise. Sem exclusões, os
# segmentos são os documentos e basta uma frase; com exclusões, o
# relatório conta o corte da Etapa 03, porque é ele que explica por que
# há menos documentos do que segmentos.
def _frase_documentos(t: T, lang: str | None, n_segmentos, n_excluidos, n_documentos) -> str:
    if not n_excluidos:
        return t("unit.documents", count=n_documentos, n=fmt_int(lang, n_documentos))
    return " ".join(
        (
            t("unit.segments", count=n_segmentos, n=fmt_int(lang, n_segmentos)),
            t("unit.excluded", count=n_excluidos, n=fmt_int(lang, n_excluidos)),
            t("unit.documentsRetained", count=n_documentos, n=fmt_int(lang, n_documentos)),
        )
    )


# Parâmetros com que a segmentação RODOU (o snapshot do stage), ou, sem
# ele, os que o estado atual daria. O passo sai limitado à janela, como a
# segmentação o aplica.
def _segmentacao_executada(session: JobSession, state) -> dict:
    kw = dict(session.kwargs_processar_texto or parametros_de_segmentacao(state.unit))
    if kw.get("aplicar_janela_deslizante"):
        kw["passos_janela_deslizante"] = min(kw["passos_janela_deslizante"], kw["n_segmentos_por_janela"])
    return kw


# Modo da quebra de linha no vocabulário do relatório.
def _modo_quebra(kw: dict) -> str:
    if kw.get("segmentar_paragrafos"):
        return "paragraph"
    return "sentence" if kw.get("quebra_linha_como_sentenca") else "ignore"


# Como os textos foram divididos antes de qualquer janela: texto inteiro,
# parágrafos (com quantos saíram) ou um fluxo com a quebra de linha
# tratada como fim de sentença ou como espaço.
def _frase_quebra(t: T, lang: str | None, kw: dict, n_paragrafos: int) -> str:
    modo = _modo_quebra(kw)
    janela = kw.get("aplicar_janela_deslizante")
    if modo == "paragraph":
        frase = t("unit.lineBreak.paragraph", count=n_paragrafos, n=fmt_int(lang, n_paragrafos))
        return frase if janela else f"{frase} {t('unit.paragraphIsDocument')}"
    if not janela:
        return t("unit.wholeText")
    return t(f"unit.lineBreak.{modo}")


# A janela: segmentador, tamanho, passo, sobreposição e o destino da sobra.
def _frases_janela(t: T, kw: dict) -> list[str]:
    tamanho, passo = kw["n_segmentos_por_janela"], kw["passos_janela_deslizante"]
    frases = [t("unit.window", count=tamanho, step=passo)]
    if passo < tamanho:
        frases.append(t("unit.windowOverlap", count=tamanho - passo))
    if kw.get("segmentar_paragrafos"):
        frases.append(t("unit.windowParagraph"))
    return frases


# Tratamento gravado no config → sufixo das chaves do relatório.
_TRATAMENTOS = {"fundir": "merge", "partir": "split", "excluir": "exclude", "manter": "keep"}


# A segmentação gravada traz o ajuste de tamanho? Projeto segmentado antes
# dele existir não traz, e o relatório descreve o que rodou, não o atual.
def _houve_ajuste(kw: dict) -> bool:
    return "ocorrencias_minimas_sentenca" in kw


# O que conta como conteúdo de um trecho, conforme os emojis sejam
# conteúdo ou não.
def _conteudo(t: T, emojis: bool) -> str:
    return t("unit.content.emoji" if emojis else "unit.content.plain")


# O ajuste de tamanho: a medida, o tratamento de cada lado e a regra de
# fronteira das exclusões.
def _frases_ajuste(t: T, kw: dict, emojis: bool) -> list[str]:
    if not _houve_ajuste(kw):
        return []
    minimo, alvo, maximo = (
        kw["ocorrencias_minimas_sentenca"],
        kw["alvo_corte_sentenca"],
        kw["ocorrencias_maximas_sentenca"],
    )
    perto_de, perto_ate = max(minimo, -(-alvo // 2)), min(maximo, alvo * 3 // 2)
    curtas, longas = _TRATAMENTOS[kw["sentencas_curtas"]], _TRATAMENTOS[kw["sentencas_longas"]]
    medida = t("unit.adjust.measure")
    if emojis:
        medida = f"{medida} {t('unit.adjust.measureEmojis')}"
    return [
        medida,
        t(f"unit.adjust.short.{curtas}", min=minimo, max=maximo),
        t(f"unit.adjust.long.{longas}", max=maximo, target=alvo, lo=perto_de, hi=perto_ate),
        t("unit.noContent.window", content=_conteudo(t, emojis)),
        t("unit.adjust.boundary"),
    ]


# O que o ajuste encontrou e excluiu, em números.
def _frases_contagem(t: T, lang: str | None, contagem: dict) -> list[str]:
    n = contagem.get("sentencas", 0)
    if not n:
        return []
    frases = [
        t(
            "unit.counts",
            count=n,
            n=fmt_int(lang, n),
            occ=fmt_int(lang, contagem.get("ocorrencias", 0)),
            short=fmt_int(lang, contagem.get("curtas", 0)),
            long=fmt_int(lang, contagem.get("longas", 0)),
        )
    ]
    excluidas = contagem.get("excluidas", 0)
    if excluidas:
        ocorrencias = contagem.get("ocorrencias_excluidas", 0)
        frases.append(
            t(
                "unit.countsExcluded",
                count=excluidas,
                n=fmt_int(lang, excluidas),
                occ=fmt_int(lang, ocorrencias),
                pct=_pct(lang, ocorrencias, contagem.get("ocorrencias", 0), "0%"),
            )
        )
    return frases


# A regra (fora da janela) e as contagens dos trechos e textos sem letra
# nem algarismo.
def _frases_sem_conteudo(t: T, lang: str | None, kw: dict, contagem: dict, emojis: bool) -> list[str]:
    frases = []
    if not kw.get("aplicar_janela_deslizante"):
        chave = "unit.noContent.paragraph" if kw.get("segmentar_paragrafos") else "unit.noContent.text"
        frases.append(t(chave, content=_conteudo(t, emojis)))
    for chave, campo in (("unit.countsNoContent", "sem_conteudo"), ("unit.countsNoContentTexts", "textos_sem_conteudo")):
        n = contagem.get(campo, 0)
        if n:
            frases.append(t(chave, count=n, n=fmt_int(lang, n)))
    return frases


# Houve algum trecho fora da análise, em qualquer das duas etapas?
def _houve_exclusao(contagem: dict, n_excluidos: int) -> bool:
    campos = ("excluidas", "sem_conteudo", "textos_sem_conteudo")
    return bool(n_excluidos or any(contagem.get(c, 0) for c in campos))


# Frases da limpeza: o que saiu do texto e, com a opção ligada, que os
# emojis ficaram como conteúdo.
def _frases_limpeza(t: T, lang: str | None, session, cleaning) -> list[str]:
    frases = []
    limpeza = _frase_limpeza(t, lang, session, cleaning)
    if limpeza:
        frases.append(limpeza)
    if cleaning.emojis_as_content:
        frases.append(t("unit.emojisKept"))
    return frases


# ``tabelas`` diz se o pacote leva as tabelas, onde está a planilha dos
# trechos excluídos que o texto cita.
def _secao_unidade(session: JobSession, state, lang: str | None, tabelas: bool) -> dict[str, Any]:
    t = _tradutor(lang)
    kw = _segmentacao_executada(session, state)
    cleaning = state.unit.cleaning
    emojis = bool(cleaning.emojis_as_content)
    contagem = dict(session.contagem_sentencas or {})
    df_seg = session.df_segmentado
    n_segmentos = len(df_seg) if df_seg is not None else None
    n_excluidos = int(session.n_segmentos_excluidos or 0)
    n_documentos = n_segmentos - n_excluidos if n_segmentos is not None else None

    paragrafos = _frases_limpeza(t, lang, session, cleaning)
    paragrafos.append(_frase_quebra(t, lang, kw, session.n_paragrafos or 0))
    if kw.get("aplicar_janela_deslizante"):
        paragrafos += _frases_janela(t, kw) + _frases_ajuste(t, kw, emojis) + _frases_contagem(t, lang, contagem)
    paragrafos += _frases_sem_conteudo(t, lang, kw, contagem, emojis)
    if n_documentos is not None:
        paragrafos.append(_frase_documentos(t, lang, n_segmentos, n_excluidos, n_documentos))
    if not filtro_de_vocabulario_ativo(state):
        paragrafos.append(t("unit.keptWithoutVocabulary"))
    if tabelas and _houve_exclusao(contagem, n_excluidos):
        arquivo = f"{tr(lang, 'exports:files.excludedPassages')}.xlsx"
        paragrafos.append(t("unit.excludedFile", file=arquivo))
    return {
        "id": "unidade",
        "titulo": t("unit.title"),
        "paragrafos": paragrafos,
        "parametros": [
            *_parametros_limpeza(t, lang, cleaning),
            *_parametros_unidade(t, lang, session, kw, contagem, n_segmentos, n_excluidos),
        ],
    }


# Parâmetros da limpeza: o que saiu do texto e os emojis como conteúdo.
def _parametros_limpeza(t: T, lang: str | None, cleaning) -> list:
    removidos = [
        t(f"unit.removals.{chave}")
        for chave, ativo in (
            ("links", cleaning.links),
            ("hashtags", cleaning.hashtags),
            ("references", cleaning.references),
            ("emojis", not cleaning.emojis_as_content),
            ("underlines", cleaning.underlines),
        )
        if ativo
    ]
    return [
        (t("unit.paramCleaning"), fmt_list(lang, removidos) if removidos else t("unit.cleaningNone")),
        (t("unit.paramEmojis"), _sim_nao(t, cleaning.emojis_as_content)),
    ]


# Tabela de parâmetros da unidade de análise: segmentação, ajuste,
# contagens do ajuste e documentos.
def _parametros_unidade(t: T, lang, session, kw: dict, contagem: dict, n_segmentos, n_excluidos) -> list:
    parametros = [(t("unit.paramLineBreak"), t(f"unit.lineBreakValue.{_modo_quebra(kw)}"))]
    if kw.get("segmentar_paragrafos"):
        parametros.append((t("unit.paramParagraphs"), fmt_int(lang, session.n_paragrafos or 0)))
    parametros.append((t("unit.paramWindow"), _sim_nao(t, bool(kw.get("aplicar_janela_deslizante")))))
    if kw.get("aplicar_janela_deslizante"):
        parametros += _parametros_janela(t, lang, kw, contagem)
    for chave, campo in (("unit.paramNoContent", "sem_conteudo"), ("unit.paramNoContentTexts", "textos_sem_conteudo")):
        if contagem.get(campo):
            parametros.append((t(chave), fmt_int(lang, contagem[campo])))
    return parametros + _parametros_documentos(t, lang, session, n_segmentos, n_excluidos)


# Janela, limites e tratamentos do ajuste e o que ele contou.
def _parametros_janela(t: T, lang, kw: dict, contagem: dict) -> list:
    parametros = [
        (t("unit.paramWindowSize"), str(kw["n_segmentos_por_janela"])),
        (t("unit.paramWindowStep"), str(kw["passos_janela_deslizante"])),
    ]
    if not _houve_ajuste(kw):
        return parametros
    parametros.append((t("unit.paramSentenceMin"), str(kw["ocorrencias_minimas_sentenca"])))
    if kw["sentencas_longas"] == "partir":
        parametros.append((t("unit.paramCutTarget"), str(kw["alvo_corte_sentenca"])))
    parametros += [
        (t("unit.paramSentenceMax"), str(kw["ocorrencias_maximas_sentenca"])),
        (t("unit.paramShort"), t(f"unit.treatment.{_TRATAMENTOS[kw['sentencas_curtas']]}")),
        (t("unit.paramLong"), t(f"unit.treatment.{_TRATAMENTOS[kw['sentencas_longas']]}")),
    ]
    if not contagem.get("sentencas"):
        return parametros
    ocorrencias = contagem.get("ocorrencias", 0)
    excluidas = contagem.get("ocorrencias_excluidas", 0)
    return [
        *parametros,
        (t("unit.paramSentences"), fmt_int(lang, contagem["sentencas"])),
        (t("unit.paramShortCount"), fmt_int(lang, contagem.get("curtas", 0))),
        (t("unit.paramLongCount"), fmt_int(lang, contagem.get("longas", 0))),
        (t("unit.paramExcludedSentences"), fmt_int(lang, contagem.get("excluidas", 0))),
        (t("unit.paramExcludedOccurrences"), f"{fmt_int(lang, excluidas)} ({_pct(lang, excluidas, ocorrencias, '0%')})"),
    ]


# Documentos gerados, excluídos na Etapa 03, analisados e por texto.
def _parametros_documentos(t: T, lang, session, n_segmentos, n_excluidos) -> list:
    if n_segmentos is None:
        return []
    n_documentos = n_segmentos - n_excluidos
    parametros = []
    if n_excluidos:
        parametros += [
            (t("unit.paramSegments"), fmt_int(lang, n_segmentos)),
            (t("unit.paramExcluded"), fmt_int(lang, n_excluidos)),
        ]
    parametros.append((t("unit.paramDocuments"), fmt_int(lang, n_documentos)))
    por_texto = documentos_por_texto(session.df_documentos, session.n_textos or 0)
    if por_texto:
        parametros += [
            (
                t("unit.paramDocsPerTextRange"),
                t("unit.rangeValue", min=fmt_int(lang, por_texto["minimo"]), max=fmt_int(lang, por_texto["maximo"])),
            ),
            (t("unit.paramDocsPerTextMedian"), fmt_num(lang, por_texto["mediana"], 1)),
            (t("unit.paramDocsPerText"), fmt_num(lang, por_texto["media"], 1)),
        ]
    return parametros + _parametros_tamanho_documento(t, lang, session)


# Menor, mediano, médio e maior documento gerado, em ocorrências, como o
# Resumo da Etapa 02 os mostra. A mediana segue a regra do histograma: o
# primeiro tamanho em que a contagem acumulada alcança a metade.
def _parametros_tamanho_documento(t: T, lang, session) -> list:
    bruto = (session.distribuicao_segmentacao or {}).get("documentos") or {}
    pares = sorted((int(k), int(v)) for k, v in bruto.items())
    total = sum(v for _, v in pares)
    if not total:
        return []
    acumulado, mediana = 0, pares[-1][0]
    for tamanho, quantos in pares:
        acumulado += quantos
        if acumulado >= total / 2:
            mediana = tamanho
            break
    media = sum(n * v for n, v in pares) / total
    faixa = t("unit.rangeValue", min=fmt_int(lang, pares[0][0]), max=fmt_int(lang, pares[-1][0]))
    return [
        (t("unit.paramOccPerDocRange"), faixa),
        (t("unit.paramOccPerDocMedian"), fmt_int(lang, mediana)),
        (t("unit.paramOccPerDoc"), fmt_num(lang, media, 1)),
    ]


# Faixa de n-gramas em prosa: "1 token" quando o intervalo é degenerado,
# "1 a 2 tokens" quando não. O relatório é lido por quem não abriu a
# Etapa 03, e "(1, 2)" ali não diz nada.
def _faixa_ngrama(t: T, pp) -> str:
    minimo, maximo = sorted((pp.ngram_min, pp.ngram_max))
    if minimo == maximo:
        return t("preproc.ngramSingle", count=minimo)
    return t("preproc.ngramRange", min=minimo, max=maximo)


# Frase da ponderação TF-IDF: normalização + os complementos que valem
# para a configuração usada.
def _frase_tfidf(t: T, pp) -> str:
    if not pp.tfidf_use_idf:
        idf = t("preproc.tfidfNoIdf")
    elif pp.tfidf_smooth_idf:
        idf = t("preproc.tfidfSmoothIdf")
    else:
        idf = ""
    sublinear = t("preproc.tfidfSublinear") if pp.tfidf_sublinear_tf else ""
    if pp.tfidf_norm == "none":
        return t("preproc.tfidfNoNorm", idf=idf, sublinear=sublinear)
    return t("preproc.tfidf", norm=t(f"preproc.normValues.{pp.tfidf_norm}"), idf=idf, sublinear=sublinear)


# Teto de entradas do dicionário do projeto listadas.
_MAX_ENTRADAS_DICIONARIO = 50


# A regra de termo em prosa (``iatexto.termos``): um ou mais caracteres,
# palavras com símbolo (sempre inteiras), emojis e números soltos.
def _frases_regra_de_termo(t: T, pp, cleaning) -> list[str]:
    frases = [t("preproc.tokenPattern")]
    if cleaning.emojis_as_content:
        frases.append(t("preproc.emojisAsTerms"))
    frases.append(t("preproc.innerSymbols"))
    frases.append(t("preproc.looseNumbers" if pp.remove_numbers else "preproc.numbersKept"))
    return frases


# O que a limpeza da Etapa 02 tirou do texto, com as contagens (S1) quando
# a execução as registrou.
def _frase_limpeza(t: T, lang: str | None, session, cleaning) -> str | None:
    contagens = getattr(session, "contagem_limpeza", None) or {}
    itens = []
    for chave, ativo in (
        ("links", cleaning.links),
        ("hashtags", cleaning.hashtags),
        ("references", cleaning.references),
        ("emails", cleaning.references),
        ("emojis", not cleaning.emojis_as_content),
    ):
        if not ativo:
            continue
        if chave in contagens:
            itens.append(t(f"unit.removalsCount.{chave}", count=contagens[chave], n=fmt_int(lang, contagens[chave])))
        elif chave != "emails":
            itens.append(t(f"unit.removals.{chave}"))
    if cleaning.underlines:
        itens.append(t("unit.removals.underlines"))
    if not itens:
        return None
    return t("unit.removed", items=fmt_list(lang, itens))


# Entradas do dicionário do projeto, de todos os idiomas, separadas pelo
# efeito: correção de lema, forma mantida sem redução e forma descartada.
def _entradas_do_dicionario(session) -> dict[str, list[tuple[str, str]]]:
    caminho = getattr(session, "lemma_dict_path", None)
    grupos: dict[str, list[tuple[str, str]]] = {"corrections": [], "kept": [], "discarded": []}
    for mapa in ler_dicionario_usuario(str(caminho) if caminho else None).values():
        for forma, token in sorted(mapa.items()):
            grupo = "discarded" if not token else "kept" if token == forma else "corrections"
            grupos[grupo].append((forma, token))
    return grupos


# Frases do dicionário do projeto: as contagens por efeito e a lista das
# entradas, cortada em ``_MAX_ENTRADAS_DICIONARIO``.
def _frases_dicionario(t: T, lang: str | None, grupos: dict) -> list[str]:
    total = sum(len(v) for v in grupos.values())
    if not total:
        return []
    partes = [
        t(f"preproc.dict{chave.capitalize()}", count=len(grupos[chave]))
        for chave in ("corrections", "kept", "discarded")
        if grupos[chave]
    ]
    entradas = [
        f"{forma} → {token}"
        for forma, token in grupos["corrections"]
    ] + [t("preproc.dictKeptValue", form=f) for f, _ in grupos["kept"]] + [
        t("preproc.dictDiscardedValue", form=f) for f, _ in grupos["discarded"]
    ]
    listadas = ", ".join(entradas[:_MAX_ENTRADAS_DICIONARIO])
    restantes = len(entradas) - _MAX_ENTRADAS_DICIONARIO
    lista = (
        t("preproc.dictEntriesMore", entries=listadas, count=restantes)
        if restantes > 0
        else t("preproc.dictEntries", entries=listadas)
    )
    return [t("preproc.lemmaDict", count=total, parts=fmt_list(lang, partes)), lista]


# Frase da lematização e da radicalização, com a fonte do lematizador.
def _frase_normalizacao(t: T, pp) -> str:
    fonte = t(f"preproc.lemmaSources.{pp.lemmatizer_source}")
    if pp.lemmatize and pp.stemming:
        return t("preproc.lemmatizedStemmed", source=fonte)
    if pp.lemmatize:
        return t("preproc.lemmatized", source=fonte)
    return t("preproc.stemmed") if pp.stemming else t("preproc.noNormalization")


# Frase das palavras vazias: listas de idioma (com as fontes e os
# idiomas) ou só as do projeto, mais quantas formas foram reconhecidas.
def _frase_palavras_vazias(t: T, lang: str | None, pp, linguas, reconhecidas) -> str:
    if not pp.stopwords_sources and not pp.custom_stopwords:
        return t("preproc.noStopwords")
    if not pp.stopwords_sources:
        frase = t("preproc.stopwordsCustomOnly")
    else:
        codigos = [pp.stopwords_lang] if pp.stopwords_lang else list(linguas or [])
        idioma = (
            t("preproc.stopwordLanguages", count=len(codigos), languages=_idiomas_em_prosa(t, lang, codigos))
            if codigos
            else t("preproc.autoLanguage")
        )
        fontes = fmt_list(lang, [t(f"preproc.sourceNames.{f}") for f in pp.stopwords_sources])
        listas = t("preproc.stopwordLists", count=len(pp.stopwords_sources), sources=fontes)
        frase = t("preproc.stopwords", lists=listas, language=idioma)
    return frase + " " + t("preproc.stopwordsRecognized", count=len(reconhecidas))


# Parágrafos da seção de pré-processamento, na ordem em que as operações
# acontecem: extração dos termos, grafia, normalização lexical, palavras
# vazias e vocabulário. A limpeza é da preparação do texto.
def _paragrafos_preprocessamento(
    t: T, lang: str | None, session, pp, reconhecidas, cleaning
) -> list[str]:
    linguas = session.linguas_utilizadas
    paragrafos = [" ".join(_frases_regra_de_termo(t, pp, cleaning))]
    paragrafos.append(t("preproc.lowercase") if pp.lowercase else t("preproc.caseKept"))
    if pp.strip_diacritics:
        paragrafos.append(t("preproc.diacritics"))
    paragrafos.append(_frase_normalizacao(t, pp))
    paragrafos += _frases_dicionario(t, lang, _entradas_do_dicionario(session))
    if pp.lemma_ties:
        paragrafos.append(t("preproc.lemmaTies", count=len(pp.lemma_ties)))
    if pp.stopwords:
        paragrafos.append(_frase_palavras_vazias(t, lang, pp, linguas, reconhecidas))
    else:
        paragrafos.append(t("preproc.noStopwords"))
    if pp.custom_stopwords:
        paragrafos.append(t("preproc.customStopwords", words=", ".join(pp.custom_stopwords)))
    if pp.custom_keepwords:
        paragrafos.append(t("preproc.keepwords", words=", ".join(pp.custom_keepwords)))
    paragrafos.append(_frase_vocabulario(t, lang, pp))
    paragrafos.append(_frase_tfidf(t, pp))
    return paragrafos


# Frase do vocabulário: n-gramas, presença mínima em documentos (min_df),
# proporção máxima de documentos (max_df, omitida quando é 100%) e teto.
def _frase_vocabulario(t: T, lang: str | None, pp) -> str:
    limite = (
        t("preproc.vocabularyLimit", n=fmt_int(lang, pp.max_features))
        if pp.max_features
        else t("preproc.vocabularyNoLimit")
    )
    comuns = {"ngrams": _faixa_ngrama(t, pp), "minFreq": fmt_int(lang, pp.min_freq), "limit": limite}
    if pp.max_df >= 1.0:
        return t("preproc.vocabulary", count=pp.min_freq, **comuns)
    return t("preproc.vocabularyMaxDf", count=pp.min_freq, maxDf=_pct(lang, pp.max_df, 1, ""), **comuns)


# Normalização lexical que um idioma recebeu, para a tabela por idioma.
def _normalizacao_do_idioma(t: T, pp, codigo: str) -> str:
    partes = []
    if pp.lemmatize:
        fonte = pp.lemmatizer_source
        coberto = fonte == "outro" or fonte in fontes_lema_da_lingua(codigo)
        nome = t(f"preproc.lemmaSourceNames.{fonte}")
        partes.append(t("preproc.normLemma", source=nome) if coberto else t("preproc.normNoLemmatizer"))
    if pp.stemming and codigo_snowball(codigo):
        partes.append(t("preproc.normStem"))
    return "; ".join(partes) or t("preproc.normNone")


# Tabela dos recursos por idioma, só em corpus multilíngue: quantos textos,
# de que fontes saíram as palavras vazias e que normalização cada um teve.
def _tabela_por_idioma(t: T, lang: str | None, session, pp) -> list[dict]:
    linguas = list(session.linguas_utilizadas or [])
    if len(linguas) < 2:
        return []
    textos = Counter(session.lista_linguas_textos_df or [])
    linhas = []
    for codigo in linguas:
        fontes = [f for f in pp.stopwords_sources if f in fontes_da_lingua(codigo)] if pp.stopwords else []
        linhas.append([
            _nome_idioma(t, lang, codigo),
            fmt_int(lang, textos.get(codigo, 0)),
            ", ".join(t(f"preproc.sourceNames.{f}") for f in fontes) or t("empty"),
            _normalizacao_do_idioma(t, pp, codigo),
        ])
    return [{
        "titulo": t("preproc.languageTable"),
        "colunas": [
            t("preproc.colLanguage"),
            t("preproc.colTexts"),
            t("preproc.colStopwordSources"),
            t("preproc.colNormalization"),
        ],
        "linhas": linhas,
    }]


def _secao_preprocessamento(session: JobSession, state, lang: str | None) -> dict[str, Any]:
    t = _tradutor(lang)
    pp = state.preproc
    reconhecidas = session.stopwords_reconhecidas or []
    vazio = t("empty")
    entradas = sum(len(v) for v in _entradas_do_dicionario(session).values())
    fontes = ", ".join(t(f"preproc.sourceNames.{f}") for f in pp.stopwords_sources)

    parametros = [
        (t("preproc.paramNumbers"), _sim_nao(t, pp.remove_numbers)),
        (t("preproc.paramLowercase"), _sim_nao(t, pp.lowercase)),
        (t("preproc.paramDiacritics"), _sim_nao(t, pp.strip_diacritics)),
        (t("preproc.paramLemmatization"), _sim_nao(t, pp.lemmatize)),
        (
            t("preproc.paramLemmaSource"),
            t(f"preproc.lemmaSourceNames.{pp.lemmatizer_source}") if pp.lemmatize else vazio,
        ),
        (t("preproc.paramStemming"), _sim_nao(t, pp.stemming)),
        (t("preproc.paramLemmaDict"), fmt_int(lang, entradas)),
        *([(t("preproc.paramLemmaTies"), fmt_int(lang, len(pp.lemma_ties)))] if pp.lemma_ties else []),
        (t("preproc.paramStopwords"), _sim_nao(t, pp.stopwords)),
        (t("preproc.paramStopwordSources"), (fontes or vazio) if pp.stopwords else vazio),
        (
            t("preproc.paramStopwordsRecognized"),
            fmt_int(lang, len(reconhecidas)) if pp.stopwords else vazio,
        ),
        (t("preproc.paramMinFreq"), fmt_int(lang, pp.min_freq)),
        (t("preproc.paramMaxDf"), fmt_num(lang, pp.max_df, 2)),
        (
            t("preproc.paramMaxFeatures"),
            fmt_int(lang, pp.max_features) if pp.max_features else t("preproc.noLimit"),
        ),
        (t("preproc.paramNgrams"), _faixa_ngrama(t, pp)),
        (t("preproc.paramOnlyValidDocuments"), _sim_nao(t, filtro_de_vocabulario_ativo(state))),
        (t("preproc.paramTfidfNorm"), t(f"preproc.normValues.{pp.tfidf_norm}")),
        (t("preproc.paramTfidfUseIdf"), _ativo(t, pp.tfidf_use_idf)),
        (t("preproc.paramTfidfSmoothIdf"), _ativo(t, pp.tfidf_smooth_idf)),
        (t("preproc.paramTfidfSublinear"), _ativo(t, pp.tfidf_sublinear_tf)),
    ]
    return {
        "id": "preprocessamento",
        "titulo": t("preproc.title"),
        "paragrafos": _paragrafos_preprocessamento(
            t, lang, session, pp, reconhecidas, state.unit.cleaning
        ),
        "parametros": parametros,
        "tabelas": _tabela_por_idioma(t, lang, session, pp),
    }


# Nome da métrica de ordenação lexical no idioma do relatório.
def _nome_metrica(t: T, metrica: str) -> str:
    return t(f"lexical.metrics.{metrica}") if metrica in _METRICAS_LEXICAS else metrica


# Percentual "12,5%" no idioma, ou o traço quando o denominador é zero.
def _pct(lang: str | None, parte, total, vazio: str) -> str:
    return f"{fmt_num(lang, parte / total * 100, 1)}%" if total else vazio


# Parágrafo, parâmetros e tabela que dependem do ``extract_lexical`` —
# ficam de fora quando a extração falha.
def _lexical_detalhado(
    t: T, lang: str | None, session, lex, tamanhos, termos: dict[str, str]
) -> tuple[list, list, list]:
    try:
        resultado = extract_lexical(session, metric=lex.metric, top_n=lex.top_n)
    except (RuntimeError, ValueError):
        return [], [], []
    tamanho_original, tamanho_final = tamanhos
    vazio = t("empty")
    segmentado = resultado.n_segments > 0 and resultado.n_segments != resultado.n_textos
    ocorrencias = resultado.ocorrencias_segmentado if segmentado else resultado.ocorrencias_inicial
    por_texto = fmt_num(lang, resultado.media_ocorrencias_por_texto, 1)
    por_documento = fmt_num(lang, resultado.media_ocorrencias_por_documento, 1)
    paragrafo = t(
        "lexical.occurrences",
        occurrences=fmt_int(lang, ocorrencias),
        original=fmt_int(lang, resultado.ocorrencias_vocabulario_original),
        perText=por_texto,
        perDocument=t("lexical.perDocument", value=por_documento) if segmentado else "",
    )
    parametros = [
        (t("lexical.paramVocabRetained"), _pct(lang, tamanho_final or 0, tamanho_original, vazio)),
        (t("lexical.paramOccRaw"), fmt_int(lang, resultado.ocorrencias_vocabulario_original)),
        (t("lexical.paramOccFinal"), fmt_int(lang, ocorrencias)),
        (
            t("lexical.paramOccRetained"),
            _pct(lang, ocorrencias, resultado.ocorrencias_vocabulario_original, vazio),
        ),
        (t("lexical.paramAvgPerText"), por_texto),
    ]
    if segmentado:
        parametros.append((t("lexical.paramAvgPerDoc"), por_documento))
    resumo = [
        (aplicar(termos, palavra), fmt_num(lang, valor, 3), fmt_int(lang, contagem))
        for palavra, valor, contagem in resultado.top_words
    ]
    tabelas = []
    if resumo:
        metrica = _nome_metrica(t, lex.metric)
        tabelas.append({
            "titulo": t("lexical.tableTitle", count=len(resumo), metric=metrica),
            "colunas": [t("lexical.colTerm"), metrica, t("lexical.colOccurrences")],
            "linhas": resumo,
        })
    return [paragrafo], parametros, tabelas


def _secao_lexical(
    session: JobSession, state, lang: str | None, termos: dict[str, str]
) -> dict[str, Any]:
    t = _tradutor(lang)
    lex = state.lexical
    tamanho_original = session.tamanho_vocabulario_original
    vocabulario = session.vocabulary
    tamanho_final = len(vocabulario) if vocabulario is not None else None
    vazio = t("empty")

    paragrafos = []
    if tamanho_original is not None and tamanho_final is not None:
        paragrafos.append(
            t(
                "lexical.vocabulary",
                count=tamanho_final,
                original=fmt_int(lang, tamanho_original),
                final=fmt_int(lang, tamanho_final),
                pct=_pct(lang, tamanho_final, tamanho_original, vazio),
            )
        )

    parametros = [
        (
            t("lexical.paramRawVocab"),
            fmt_int(lang, tamanho_original) if tamanho_original is not None else vazio,
        ),
        (
            t("lexical.paramFinalVocab"),
            fmt_int(lang, tamanho_final) if tamanho_final is not None else vazio,
        ),
    ]
    mais_paragrafos, mais_parametros, tabelas = _lexical_detalhado(
        t, lang, session, lex, (tamanho_original, tamanho_final), termos
    )
    return {
        "id": "lexical",
        "titulo": t("lexical.title"),
        "paragrafos": paragrafos + mais_paragrafos,
        "parametros": parametros + mais_parametros,
        "tabelas": tabelas,
    }


# Dimensão inicial e final dos vetores de documento, quando existem.
def _dimensoes(session: JobSession) -> tuple[int | None, int | None]:
    embeddings = session.embeddings
    if embeddings is None:
        return None, None
    doc_vectors = getattr(embeddings, "doc_vectors", None)
    reduzido = getattr(embeddings, "doc_vectors_reduzido", None)
    return (
        int(doc_vectors.shape[1]) if doc_vectors is not None else None,
        int(reduzido.shape[1]) if reduzido is not None else None,
    )


# Frase de abertura da seção semântica, conforme a abordagem de embeddings.
# ``dims`` é a dimensão real dos vetores (o SBERT a declara pelo modelo).
def _frase_abordagem(t: T, emb, dims: int | None) -> str:
    if emb.approach == "sbert":
        modelo = emb.sbert_custom if emb.sbert_model == "custom" else emb.sbert_model
        if dims is None:
            return t("semantic.sbertNoDims", model=modelo)
        return t("semantic.sbert", count=dims, model=modelo)
    if emb.approach == "doc2vec":
        return t(
            "semantic.doc2vec",
            size=dims or emb.doc2vec_vector_size,
            arch=t(f"semantic.doc2vecArch.{'dm' if emb.doc2vec_dm else 'dbow'}"),
            window=emb.doc2vec_window,
            count=emb.doc2vec_epochs,
        )
    return t(
        "semantic.lsa",
        count=dims or emb.svd_n_components,
        matrix=t(f"semantic.lsaMatrix.{emb.lsa_matrix}"),
    )


# Instrução efetivamente aplicada aos documentos, ou ``None``. Só a
# família Qwen3-Embedding a usa; num SBERT clássico o campo pode ter
# sobrado de um teste e não entrou na codificação, então não é relatado.
def _instrucao_aplicada(emb) -> str | None:
    if emb.approach != "sbert":
        return None
    from iatexto.steps.embed.encode import perfil_do_modelo

    modelo = emb.sbert_custom if emb.sbert_model == "custom" else emb.sbert_model
    instrucao = emb.sbert_instruction.strip()
    return instrucao if instrucao and perfil_do_modelo(modelo) == "qwen3" else None


# Frases e parâmetros próprios do SBERT/Qwen: instrução e origem dos
# vetores de palavra. Vazio fora da abordagem SBERT.
def _detalhes_sbert(t: T, emb) -> tuple[list[str], list[tuple[str, str]]]:
    if emb.approach != "sbert":
        return [], []
    contextual = emb.sbert_word_vectors == "contextual"
    paragrafos = [
        t("semantic.sbertWordVectorsContextual" if contextual else "semantic.sbertWordVectorsIsolated")
    ]
    parametros = [
        (
            t("semantic.paramWordVectors"),
            t("semantic.wordVectorsContextual" if contextual else "semantic.wordVectorsIsolated"),
        )
    ]
    instrucao = _instrucao_aplicada(emb)
    if instrucao:
        paragrafos.insert(0, t("semantic.sbertInstruction", instruction=instrucao))
        parametros.insert(0, (t("semantic.paramInstruction"), instrucao))
    return paragrafos, parametros


# Frase e parâmetro do dispositivo do encoder (SBERT/Qwen). A GPU ganha
# uma frase porque muda os vetores na última casa e, com eles, pode mudar
# os agrupamentos; a CPU é o caso comum e fica só no parâmetro. Sem
# dispositivo (LSA, Doc2Vec, execução anterior ao campo), nada.
def _dispositivo_no_relatorio(t: T, session: JobSession) -> tuple[list[str], list[tuple[str, str]]]:
    dispositivo = extract_embed_summary(session)["dispositivo"]
    if not dispositivo:
        return [], []
    motivo = dispositivo.get("motivo")
    codigo = motivo if motivo in ("oom", "falha") else dispositivo["tipo"]
    gpu = dispositivo.get("placa") or ""
    frases = {
        "gpu": [t("semantic.deviceGpu", gpu=gpu)],
        "oom": [t("semantic.deviceOom")],
        "falha": [t("semantic.deviceFailure")],
    }
    return frases.get(codigo, []), [(t("semantic.paramDevice"), t(f"semantic.deviceValue.{codigo}", gpu=gpu))]


# Frases e parâmetros do que o espaço de origem guarda (ver
# ``extract_embed_summary``). Documentos em pedaços não são perda de
# texto: é a estratégia para caber na janela do modelo, e a frase o diz.
def _variancia_e_pedacos(
    t: T, lang: str | None, session: JobSession, emb, dims: int | None
) -> tuple[list[str], list[tuple[str, str]]]:
    resumo = extract_embed_summary(session)
    if emb.approach == "lsa":
        if resumo["variancia_retida"] is None:
            return [], []
        pct = fmt_num(lang, resumo["variancia_retida"] * 100, 1)
        return (
            [t("semantic.lsaVariance", count=dims or 0, pct=pct)],
            [(t("semantic.paramLsaVariance"), f"{pct}%")],
        )
    em_pedacos = resumo["documentos_em_pedacos"]
    if emb.approach != "sbert" or em_pedacos is None:
        return [], []
    paragrafos = [t("semantic.chunked", count=em_pedacos, n=fmt_int(lang, em_pedacos))] if em_pedacos else []
    return paragrafos, [(t("semantic.paramChunked"), fmt_int(lang, em_pedacos))]


# Tabelas de termos extremos do mapa semântico, uma por eixo.
def _tabelas_extremos(
    t: T, lang: str | None, session: JobSession, termos: dict[str, str]
) -> list[dict[str, Any]]:
    tabelas = []
    for dims, eixos in sorted((extract_semantic_map_extremes(session) or {}).items()):
        for eixo, dados in sorted(eixos.items()):
            tabelas.append({
                "titulo": t("semantic.extremesTitle", dims=dims, axis=eixo),
                "colunas": [t("semantic.colHighest"), t("semantic.colLowest")],
                "linhas": [
                    [
                        f"{aplicar(termos, p_alto)} ({fmt_num(lang, v_alto, 2)})",
                        f"{aplicar(termos, p_baixo)} ({fmt_num(lang, v_baixo, 2)})",
                    ]
                    for (p_alto, v_alto), (p_baixo, v_baixo) in zip(
                        dados["altos"], dados["baixos"], strict=False
                    )
                ],
            })
    return tabelas


# Frases do UMAP. A projeção principal só serve ao HDBSCAN; os mapas 2D e
# 3D têm projeção própria, com os mesmos vizinhos e distância mínima. Na
# CHD e no modo supervisionado a principal não entra na análise.
def _frases_umap(t: T, emb, min_dist: str, componentes, hdbscan: bool) -> list[str]:
    if not hdbscan:
        return [t("semantic.umapMapsParams", neighbors=emb.umap_n_neighbors, minDist=min_dist)]
    return [
        t("semantic.umapCluster", components=componentes, neighbors=emb.umap_n_neighbors, minDist=min_dist),
        t("semantic.umapMaps"),
    ]


# Etapas que rodaram em paralelo e tiram a reprodutibilidade exata, na
# ordem do pipeline.
def _etapas_paralelas(emb) -> list[str]:
    causas = []
    if emb.approach == "doc2vec" and emb.doc2vec_workers != 1:
        causas.append("doc2vec")
    if emb.approach == "lsa" and emb.svd_algorithm != "arpack":
        causas.append("svd")
    if emb.umap_n_jobs != 1:
        causas.append("umap")
    return causas


def _secao_semantica(
    session: JobSession, state, lang: str | None, termos: dict[str, str]
) -> dict[str, Any]:
    t = _tradutor(lang)
    emb = state.embed
    dim_inicial, dim_final = _dimensoes(session)
    min_dist = fmt_num(lang, emb.umap_min_dist, None)

    paragrafos_sbert, parametros_sbert = _detalhes_sbert(t, emb)
    paragrafos = [_frase_abordagem(t, emb, dim_inicial), *paragrafos_sbert]
    if emb.approach == "lsa":
        peso = fmt_num(lang, emb.svd_singular_weight, None)
        paragrafos.append(t("semantic.lsaWeight", weight=peso))
    paragrafos_extra, parametros_extra = _variancia_e_pedacos(t, lang, session, emb, dim_inicial)
    paragrafos_disp, parametros_disp = _dispositivo_no_relatorio(t, session)
    paragrafos += paragrafos_extra + paragrafos_disp
    hdbscan = state.topics.metodo_agrupamento == "hdbscan"
    componentes = dim_final if dim_final is not None else emb.umap_n_components
    paragrafos += [t("semantic.normalization"), *_frases_umap(t, emb, min_dist, componentes, hdbscan)]
    paragrafos.append(t("semantic.geometry"))
    paragrafos.append(t("semantic.seed", seed=emb.random_seed))

    paralelos = _etapas_paralelas(emb)
    if paralelos:
        causas = fmt_list(lang, [t(f"semantic.parallelCauses.{c}") for c in paralelos])
        paragrafos.append(t("semantic.notReproducible", count=len(paralelos), causes=causas[:1].upper() + causas[1:]))

    parametros = [
        (t("semantic.paramApproach"), t(f"semantic.approachNames.{emb.approach}")),
        *parametros_sbert,
        (t("semantic.paramInitialDims"), str(dim_inicial) if dim_inicial is not None else t("empty")),
        *parametros_extra,
        *parametros_disp,
        (t("semantic.paramNormalization"), t("preproc.normValues.l2")),
        *([(t("semantic.paramUmapComponents"), str(componentes))] if hdbscan else []),
        (t("semantic.paramUmapNeighbors"), str(emb.umap_n_neighbors)),
        (t("semantic.paramUmapMinDist"), min_dist),
        (t("semantic.paramSeed"), str(emb.random_seed)),
        (t("semantic.paramReproducible"), _sim_nao(t, not paralelos)),
    ]
    return {
        "id": "semantica",
        "titulo": t("semantic.title"),
        "paragrafos": paragrafos,
        "parametros": parametros,
        "tabelas": _tabelas_extremos(t, lang, session, termos),
    }


# Tabela de distribuição da solução anterior à fusão, mais os parágrafos
# que a introduzem.
def _pre_fusao(t: T, lang: str | None, refine_state) -> tuple[list[str], dict]:
    topicos = refine_state.pre_fusion_topics
    total = sum(tp.size for tp in topicos)
    paragrafos = [t("modeling.preFusion", count=len(topicos))]
    if refine_state.outliers_reduced_before_fusion:
        paragrafos.append(t("modeling.outliersBeforeFusion"))
    tabela = {
        "titulo": t("modeling.preFusionTable"),
        "colunas": [t("modeling.colNumber"), t("modeling.colTopic"), "N", "%"],
        "linhas": [
            [
                str(numero_de_exibicao(tp.n)),
                tp.label,
                fmt_int(lang, tp.size),
                _pct(lang, tp.size, total, t("empty")),
            ]
            for tp in topicos
        ],
    }
    return paragrafos, tabela


# Parágrafo (e parâmetro, quando houve redução de outliers) sobre quanto
# do corpus terminou classificado.
def _aproveitamento(t: T, lang: str | None, refine_state, resultado) -> tuple[str | None, tuple | None]:
    pct_atual = fmt_num(lang, resultado.classified_pct, 1)
    if not refine_state.outliers_reduced:
        return (
            t(
                "modeling.classified",
                classified=fmt_int(lang, resultado.n_classified),
                total=fmt_int(lang, resultado.n_documents),
                pct=pct_atual,
            ),
            None,
        )
    antes_n = refine_state.n_classified_before_outlier_reduction
    antes_total = refine_state.n_total_before_outlier_reduction
    if antes_n is None or not antes_total:
        return None, None
    antes_pct = fmt_num(lang, antes_n / antes_total * 100, 1)
    paragrafo = t(
        "modeling.outlierReduction",
        before=fmt_int(lang, antes_n),
        beforeTotal=fmt_int(lang, antes_total),
        beforePct=antes_pct,
        after=fmt_int(lang, resultado.n_classified),
        afterTotal=fmt_int(lang, resultado.n_documents),
        afterPct=pct_atual,
    )
    return paragrafo, (t("modeling.paramUsage"), f"{antes_pct}% → {pct_atual}%")


# Tamanho dos tópicos do modelo da Etapa 06 (antes do refino), em
# documentos: faixa e mediana. Mostra o desequilíbrio que a contagem de
# tópicos esconde (um tópico que engole o corpus ao lado de vários
# mínimos). Sem gráfico: o relatório é só texto e tabela.
def _tamanhos_dos_topicos(t: T, lang: str | None, inicial) -> list[tuple[str, str]]:
    tamanhos = sorted(tp.n_documents for tp in inicial.topics)
    if not tamanhos:
        return []
    meio = len(tamanhos) // 2
    mediana = tamanhos[meio] if len(tamanhos) % 2 else (tamanhos[meio - 1] + tamanhos[meio]) / 2
    return [
        (
            t("modeling.paramSizeRange"),
            t("unit.rangeValue", min=fmt_int(lang, tamanhos[0]), max=fmt_int(lang, tamanhos[-1])),
        ),
        (t("modeling.paramSizeMedian"), fmt_num(lang, mediana, 1)),
        (t("modeling.paramSizeMean"), fmt_num(lang, sum(tamanhos) / len(tamanhos), 1)),
    ]


# De que lista saem os rótulos automáticos, mais os tópicos que, sem termo
# nela, recuaram para o N-TF-IDF (contagem lida do modelo vivo).
def _frase_dos_rotulos(t: T, session: JobSession, topics) -> str:
    fonte = topics.fonte_rotulos
    frase = t("modeling.labelSource", source=ROTULOS_FONTES[fonte], count=TERMOS_POR_ROTULO)
    if fonte == "ntfidf":
        return frase
    recuo = len(getattr(session.modelo, "topicos_com_recuo_rotulo", None) or [])
    return f"{frase} {t('modeling.labelSourceFallback', count=recuo)}" if recuo else frase


# Variável que define a partição no modo supervisionado: a de tipo
# "tópico" da Etapa 01, ou o campo manual que o mapeamento usa de reserva.
def _variavel_supervisionada(state) -> str:
    variavel = next((v for v in state.metadata.variables if v.type == "tópico"), None)
    return (variavel.name or variavel.column) if variavel else state.topics.topicos_manuais


# Frase do agrupamento e parâmetros do HDBSCAN, ou a frase e a variável do
# modo supervisionado, em que o HDBSCAN não roda. O tamanho mínimo vai
# também em percentual dos documentos agrupados, com uma casa decimal.
def _agrupamento(t: T, lang: str | None, state, n_documentos: int) -> tuple[str, list]:
    topics = state.topics
    if topics.metodo_agrupamento == "supervisionado":
        variavel = _variavel_supervisionada(state)
        return t("modeling.supervised", variable=variavel), [(t("modeling.paramSupervised"), variavel)]
    pct = _pct(lang, topics.min_cluster_size, n_documentos, t("empty"))
    frase = t(
        "modeling.hdbscan",
        minClusterSize=fmt_int(lang, topics.min_cluster_size),
        pct=pct,
        minSamples=topics.min_samples,
    )
    return frase, [
        (
            t("modeling.paramMinClusterSize"),
            t("modeling.minClusterSizeValue", n=fmt_int(lang, topics.min_cluster_size), pct=pct),
        ),
        (t("modeling.paramMinSamples"), str(topics.min_samples)),
        (t("modeling.paramLeafSize"), str(topics.leaf_size)),
        (t("modeling.paramSelection"), t(f"modeling.selectionValues.{topics.hdbscan_selection_method}")),
        (t("modeling.paramMetric"), t(f"modeling.metricValues.{topics.hdbscan_metric}")),
    ]


# Frase, parâmetros e tabela das partições da CHD, a partir do resumo
# congelado da Etapa 06 (não do estado, que pode ter mudado depois). O
# critério de heterogeneidade leva o crédito ao autor.
def _agrupamento_chd(t: T, lang: str | None, chd) -> tuple[str, list, dict]:
    criterio = t(f"modeling.chdCriterion.{chd.criterio}")
    frase = " ".join([
        t(
            "modeling.chd",
            partitions=len(chd.particoes),
            classes=chd.n_classes,
            criterion=criterio,
            mincl=fmt_int(lang, chd.mincl),
            auto=t("modeling.chdAutoMin") if chd.mincl_automatico else "",
        ),
        t(
            "modeling.chdRetention",
            retained=chd.classes_retidas,
            below=chd.abaixo_minimo_classes,
            belowDocs=fmt_int(lang, chd.abaixo_minimo_documentos),
            noTerms=fmt_int(lang, chd.sem_termos_documentos),
        ),
        t("modeling.chdTableNote"),
    ])
    minimo = fmt_int(lang, chd.mincl)
    parametros = [
        (t("modeling.paramChdClasses"), str(chd.n_classes)),
        (t("modeling.paramChdMin"), t("modeling.chdMinAutoValue", n=minimo) if chd.mincl_automatico else minimo),
        (t("modeling.paramChdCriterion"), t(f"modeling.chdCriterionShort.{chd.criterio}")),
        (t("modeling.paramChdRetained"), str(chd.classes_retidas)),
    ]
    return frase, parametros, _tabela_das_particoes(t, lang, chd)


# Tabela das partições da CHD, na ordem em que aconteceram.
def _tabela_das_particoes(t: T, lang: str | None, chd) -> dict:
    return {
        "titulo": t("modeling.chdTable"),
        "colunas": [
            t("modeling.colChdOrder"),
            t("modeling.colChdClass"),
            t("modeling.colChdDaughters"),
            t("modeling.colChdDocs"),
            t("modeling.colChdTerms"),
            "χ²/T",
        ],
        "linhas": [
            [
                str(i),
                str(p.mae),
                f"{p.filhas[0]} · {p.filhas[1]}",
                f"{fmt_int(lang, p.tamanhos[0])} · {fmt_int(lang, p.tamanhos[1])}",
                fmt_int(lang, p.n_colunas),
                fmt_num(lang, p.inercia, 3),
            ]
            for i, p in enumerate(chd.particoes, start=1)
        ],
    }


# Os três critérios do vocabulário característico, cada um com o seu piso
# e o seu teto (step5e e chi2), e a regra dos tópicos pequenos.
def _frase_vocabulario_dos_topicos(t: T, topics) -> str:
    return " ".join([
        t("modeling.vocabulary"),
        t(
            "modeling.vocabularyNtfidf",
            idf=t("modeling.vocabularyIdf") if topics.ponderar_idf else "",
            count=topics.top_n_words,
        ),
        t("modeling.vocabularyNsimi", count=topics.top_n_words),
        t("modeling.vocabularySmall"),
        t("modeling.vocabularyChi2", countChi2=topics.max_palavras_chi2),
    ])


def _secao_modelagem(session: JobSession, state, lang: str | None) -> dict[str, Any]:
    t = _tradutor(lang)
    topics = state.topics
    resultado = extract_topics(session)
    refine_state = get_refine_state(session)
    inicial = extract_initial_topics(session)

    tabelas = []
    if inicial.chd is not None:
        frase_agrupamento, parametros, tabela_chd = _agrupamento_chd(t, lang, inicial.chd)
        tabelas.append(tabela_chd)
    else:
        frase_agrupamento, parametros = _agrupamento(t, lang, state, inicial.n_documents)
    paragrafos = [frase_agrupamento, _frase_vocabulario_dos_topicos(t, topics), _frase_dos_rotulos(t, session, topics)]
    parametros += [
        (t("modeling.paramWordsPerTopic"), str(topics.top_n_words)),
        (t("modeling.paramWordsChi2"), str(topics.max_palavras_chi2)),
        (t("modeling.paramIdfWeighting"), _sim_nao(t, topics.ponderar_idf)),
        (t("modeling.paramLabelSource"), ROTULOS_FONTES[topics.fonte_rotulos]),
        *_tamanhos_dos_topicos(t, lang, inicial),
    ]

    if refine_state.fusion_applied and refine_state.pre_fusion_topics:
        mais, tabela = _pre_fusao(t, lang, refine_state)
        paragrafos += mais
        tabelas.append(tabela)
    else:
        paragrafos.append(t("modeling.solution", count=resultado.n_topics))

    paragrafo, parametro = _aproveitamento(t, lang, refine_state, resultado)
    if paragrafo:
        paragrafos.append(paragrafo)
    if parametro:
        parametros.append(parametro)

    parametros += [
        (t("modeling.paramTopics"), str(resultado.n_topics)),
        (
            t("modeling.paramClassified"),
            f"{fmt_int(lang, resultado.n_classified)}/{fmt_int(lang, resultado.n_documents)} "
            f"({fmt_num(lang, resultado.classified_pct, 1)}%)",
        ),
    ]
    mais, coerencia = blocos_de_coerencia(
        t, lang, session, "initial", t("modeling.coherenceInitial")
    )
    paragrafos += mais
    tabelas += coerencia

    return {
        "id": "modelagem",
        "titulo": t("modeling.title"),
        "paragrafos": paragrafos,
        "parametros": parametros,
        "tabelas": tabelas,
    }


# Os grupos de uma fusão, em números de exibição pré-fusão ("3+5+7"),
# reconstruídos pelo destino de cada tópico: quem divide destino com
# outro foi fundido com ele.
def _grupos_da_fusao(refine_state) -> list[str]:
    por_destino: dict[int, list[int]] = {}
    for tp in refine_state.pre_fusion_topics:
        if tp.merged_into is not None:
            por_destino.setdefault(tp.merged_into, []).append(numero_de_exibicao(tp.n))
    return [
        "+".join(str(n) for n in sorted(membros))
        for membros in por_destino.values()
        if len(membros) > 1
    ]


# A última entrada do diário de refino com a operação dada, ou None.
def _ultima_do_diario(refine_state, op: str):
    return next((e for e in reversed(refine_state.journal) if e.op == op), None)


# Frase da fusão automática, com os parâmetros tirados do diário de
# refino. ``state.refine`` só serve de reserva para projeto sem diário: a
# seção é memória de UI que o frontend nunca manda ao backend, então ali
# estão sempre os valores padrão.
def _frase_fusao_automatica(t: T, lang: str | None, refine, refine_state) -> str:
    entrada = _ultima_do_diario(refine_state, "fusion")
    if entrada is not None and entrada.n_topics is not None:
        return t("refine.fusionTarget", count=entrada.n_topics)
    if entrada is not None and entrada.distance is not None:
        return t("refine.fusionDistance", distance=fmt_num(lang, entrada.distance, None))
    if refine.fusion_mode == "n_topics":
        return t("refine.fusionTarget", count=refine.fusion_n_topics)
    return t("refine.fusionDistance", distance=fmt_num(lang, refine.fusion_distance, None))


# Parágrafos do refinamento: uma frase por operação aplicada, ou a frase
# de "nada aplicado".
def _paragrafos_refinamento(t: T, lang: str | None, refine, refine_state) -> list[str]:
    paragrafos: list[str] = []
    if refine_state.outliers_reduced:
        entrada = _ultima_do_diario(refine_state, "outliers")
        limiar = (
            entrada.min_similarity
            if entrada is not None and entrada.min_similarity is not None
            else refine.outlier_threshold
        )
        frase = t("refine.outliers", threshold=fmt_num(lang, limiar, None))
        if refine_state.excluded_labels:
            frase = f"{frase} {t('refine.outliersExcluded')}"
        paragrafos.append(frase)
    if refine_state.fusion_applied:
        if refine_state.fusion_manual:
            grupos = _grupos_da_fusao(refine_state)
            paragrafos.append(
                t("refine.fusionManual", count=len(grupos), groups="; ".join(grupos))
            )
        else:
            paragrafos.append(_frase_fusao_automatica(t, lang, refine, refine_state))
    if refine_state.excluded_labels:
        paragrafos.append(
            t(
                "refine.excluded",
                count=len(refine_state.excluded_labels),
                labels=", ".join(refine_state.excluded_labels),
            )
        )
    return paragrafos or [t("refine.none")]


# O efeito somado do refino: tópicos e classificados do modelo da Etapa 06
# ao final. O diário diz o que foi feito, operação a operação; isto diz
# onde se chegou. Vazio quando nada mudou.
def _antes_e_depois(t: T, lang: str | None, inicial, final) -> tuple[list[str], list[tuple[str, str]]]:
    mudou = (inicial.n_topics, inicial.n_classified) != (final.n_topics, final.n_classified)
    if not mudou:
        return [], []
    antes_pct = fmt_num(lang, inicial.classified_pct, 1)
    depois_pct = fmt_num(lang, final.classified_pct, 1)
    paragrafo = t(
        "refine.beforeAfter",
        before=inicial.n_topics,
        after=final.n_topics,
        beforePct=antes_pct,
        afterPct=depois_pct,
    )
    return [paragrafo], [
        (t("refine.paramTopicsBeforeAfter"), f"{inicial.n_topics} → {final.n_topics}"),
        (t("refine.paramClassifiedBeforeAfter"), f"{antes_pct}% → {depois_pct}%"),
    ]


# Nome da máscara ativa quando ela tem rótulos de tópico em vigor, ou None.
def _mascara_de_rotulos(session: JobSession) -> str | None:
    modelo = session.modelo
    folder = getattr(session, "folder", None)
    if folder is None or not (getattr(modelo, "rotulos_mascara", None) or {}):
        return None
    return masks.nome_ativo(folder.root)


# Frase e parâmetros dos rótulos atribuídos à mão: os do Original
# (``rotulo_mapper``) somados aos da máscara em vigor, contados só entre os
# tópicos do modelo final. Vazio quando todos os rótulos são automáticos.
def _rotulos_manuais(t: T, session: JobSession, topicos) -> tuple[list[str], list[tuple[str, str]]]:
    modelo = session.modelo
    atuais = {tp.n for tp in topicos}
    manuais = set(getattr(modelo, "rotulo_mapper", None) or {}) | set(getattr(modelo, "rotulos_mascara", None) or {})
    n = len(manuais & atuais)
    if not n:
        return [], []
    nome = _mascara_de_rotulos(session)
    mascara = t("refine.labelsMask", mask=nome) if nome else ""
    if n == len(atuais):
        frase = t("refine.labelsManualAll", mask=mascara)
    else:
        frase = t("refine.labelsManual", count=n, total=len(atuais), mask=mascara)
    parametros = [(t("refine.paramLabels"), f"{n}/{len(atuais)}")]
    if nome:
        parametros.append((t("refine.paramMask"), nome))
    return [frase], parametros


# Frase dos nomes trocados pelas máscaras de vocabulário e de metadado:
# quantos termos, variáveis e categorias aparecem renomeados. A ressalva
# das tabelas, que trazem os nomes originais, só vale com elas no pacote.
def _nomes_mascarados(
    t: T, lang: str | None, termos: dict[str, str], mascara: MascaraDeMetadado, tabelas: bool
) -> list[str]:
    contagens = (
        ("refine.maskedTerms", len(termos)),
        ("refine.maskedVariables", len(mascara.variaveis)),
        ("refine.maskedCategories", len(mascara.modalidades)),
    )
    itens = [t(chave, count=n) for chave, n in contagens if n]
    if not itens:
        return []
    frase = t("refine.maskedNames", count=sum(n for _, n in contagens), items=fmt_list(lang, itens))
    return [f"{frase} {t('refine.maskedNamesTables')}" if tabelas else frase]


# Parâmetros de uma entrada do diário, na forma curta da tabela.
def _parametros_da_operacao(t: T, lang: str | None, entrada) -> str:
    if entrada.op == "outliers" and entrada.min_similarity is not None:
        return t("refine.opThreshold", value=fmt_num(lang, entrada.min_similarity, None))
    if entrada.op == "fusion" and entrada.n_topics is not None:
        return t("refine.opTarget", count=entrada.n_topics)
    if entrada.op == "fusion" and entrada.distance is not None:
        return t("refine.opDistance", value=fmt_num(lang, entrada.distance, None))
    if entrada.op == "fusion_manual" and entrada.count is not None:
        return t("refine.opGroups", count=entrada.count)
    if entrada.op == "exclude" and entrada.count is not None:
        return t("refine.opTopics", count=entrada.count)
    if entrada.op in ("labels", "labels_pre_fusion"):
        return t("refine.opLabels", count=entrada.count) if entrada.count else t("refine.opLabelsReset")
    return t("empty")


# Tabela com a sequência das operações do diário de refino, em ordem, com
# os parâmetros e a data. Vazia sem diário.
def _tabela_do_diario(t: T, lang: str | None, refine_state) -> list[dict]:
    linhas = []
    for i, entrada in enumerate(refine_state.journal, start=1):
        try:
            quando = formatar_data(t, datetime.fromisoformat(entrada.at), longa=False)
        except ValueError:
            quando = t("empty")
        linhas.append([str(i), t(f"refine.ops.{entrada.op}"), _parametros_da_operacao(t, lang, entrada), quando])
    if not linhas:
        return []
    return [{
        "titulo": t("refine.journalTable"),
        "colunas": [t("modeling.colNumber"), t("refine.colOperation"), t("refine.colParameters"), t("refine.colDate")],
        "linhas": linhas,
    }]


def _secao_refinamento(
    session: JobSession, state, lang: str | None, termos: dict[str, str], tabelas: bool
) -> dict[str, Any]:
    t = _tradutor(lang)
    refine_state = get_refine_state(session)
    resultado = extract_topics(session)
    paragrafos_ad, parametros_ad = _antes_e_depois(t, lang, extract_initial_topics(session), resultado)
    paragrafos_rot, parametros_rot = _rotulos_manuais(t, session, resultado.topics)
    paragrafos = _paragrafos_refinamento(t, lang, state.refine, refine_state)
    paragrafos += paragrafos_ad + paragrafos_rot
    paragrafos += _nomes_mascarados(t, lang, termos, mascara_de_metadado(session), tabelas)
    parametros = [
        (t("refine.paramOutliers"), _sim_nao(t, refine_state.outliers_reduced)),
        (t("refine.paramFusion"), _sim_nao(t, refine_state.fusion_applied)),
        (t("refine.paramExcluded"), str(len(refine_state.excluded_labels))),
        *parametros_ad,
        *parametros_rot,
    ]
    tabelas = [*_tabela_do_diario(t, lang, refine_state), {
        "titulo": t("refine.finalTable"),
        "colunas": [t("modeling.colNumber"), t("modeling.colTopic"), "N", "%"],
        "linhas": [
            [
                str(numero_de_exibicao(tp.n)),
                tp.label,
                fmt_int(lang, tp.n_documents),
                f"{fmt_num(lang, tp.share_pct, 1)}%",
            ]
            for tp in resultado.topics
        ],
    }]
    return {
        "id": "refinamento",
        "titulo": t("refine.title"),
        "paragrafos": paragrafos,
        "parametros": parametros,
        "tabelas": tabelas,
    }


# Máximo de termos por lista de vocabulário no relatório (N-TF-IDF,
# N-Simi, χ²) — bem mais generoso que o Top 50 do tooltip da rede
# (que precisa caber num balão de hover), mas ainda limitado para não
# estender demais em modelos com muitos termos característicos por χ².
_MAX_TERMOS_VOCABULARIO_RELATORIO = 100


# Junta pares (palavra, valor) num texto único, cortando em
# ``_MAX_TERMOS_VOCABULARIO_RELATORIO`` e sinalizando o corte — mesma
# ideia do "(Top 50)" do tooltip da rede de tópicos, mas explícito.
def _formatar_lista_termos(t: T, pares: list[tuple[str, float]], termos: dict[str, str]) -> str:
    palavras = [aplicar(termos, str(p[0])) for p in pares]
    if len(palavras) > _MAX_TERMOS_VOCABULARIO_RELATORIO:
        restantes = len(palavras) - _MAX_TERMOS_VOCABULARIO_RELATORIO
        palavras = palavras[:_MAX_TERMOS_VOCABULARIO_RELATORIO]
        return ", ".join(palavras) + " " + t("topic.moreTerms", count=restantes)
    return ", ".join(palavras)


# Os textos mais característicos de um tópico, no formato que o
# template renderiza: cada documento vira uma lista de trechos com as
# marcas (χ², similaridade, TF-IDF) que a aba "Textos representativos"
# usa ao vivo, mais os metadados da linha de origem. O escore já sai com o
# separador decimal de ``lang``. ``limite <= 0`` devolve lista vazia — é
# como o chamador desliga o bloco inteiro.
def _textos_caracteristicos(
    session: JobSession, topic_n: int, limite: int, mascara: MascaraDeMetadado, lang: str | None = None
) -> list[dict[str, Any]]:
    if limite <= 0:
        return []
    resultado = extract_highlighted_texts(session, topic_n, limit=limite)
    return [
        {
            "rank": doc.rank,
            "score": fmt_num(lang, doc.score, 3) if doc.score is not None else None,
            "metadata": [mascara.compostos.get(m.value, m.value) for m in doc.metadata],
            "trechos": [{"texto": s.text, "marcas": s.marks} for s in doc.spans],
        }
        for doc in resultado.items
    ]


# Uma variável associada em texto: "var: categoria (χ²=3,14)". A máscara
# nomeia a modalidade, então entra na categoria — ou na variável, quando a
# booleana não tem categoria.
def _associada(lang: str | None, r, mascara: MascaraDeMetadado) -> str:
    variavel, categoria = aplicar_no_par(mascara, r.rotulo, r.variavel, r.categoria)
    return f"{variavel}: {categoria} (χ²={fmt_num(lang, r.chi2, 2)})"


# Um bloco de tópico da seção "Resultados": vocabulário pelos três
# métodos, variáveis associadas nos dois sentidos e os textos
# característicos.
def _bloco_do_topico(
    session: JobSession,
    modelo,
    tp,
    texts_limit: int,
    lang: str | None,
    mascara: MascaraDeMetadado,
    termos: dict[str, str],
) -> dict[str, Any]:
    t = _tradutor(lang)
    n = tp.n
    iatexto = (getattr(modelo, "topicos_iatexto", None) or {}).get(n, []) if modelo else []
    simi = (getattr(modelo, "topicos_similaridades", None) or {}).get(n, []) if modelo else []
    chi2 = (getattr(modelo, "topicos_chi2", None) or {}).get(n, []) if modelo else []
    return {
        "n": numero_de_exibicao(n),
        "label": tp.label,
        "n_tfidf": _formatar_lista_termos(t, iatexto, termos),
        "n_simi": _formatar_lista_termos(t, simi, termos),
        "chi2": _formatar_lista_termos(t, chi2, termos),
        "associadas_positivas": [
            _associada(lang, r, mascara) for r in extract_topic_metadata(session, n).rows
        ],
        "associadas_negativas": [
            _associada(lang, r, mascara) for r in extract_topic_underrepresented(session, n).rows
        ],
        "textos": _textos_caracteristicos(session, n, texts_limit, mascara, lang),
    }


# Seção "Resultados" — única exceção ao relatório ser só procedimento
# (ver docstring do módulo). Por tópico, replica o mesmo recorte enxuto
# do tooltip da rede de tópicos (as três listas de palavras + variáveis
# associadas), em vez da tabela completa de ``extract_topic_vocabulary``,
# e acrescenta os ``texts_limit`` documentos mais característicos.
# Parágrafos de abertura dos resultados: o teste das categorias, o alcance
# da significância (sem a ressalva da circularidade no modo supervisionado,
# em que os tópicos não saem dos documentos), as tabelas do pacote e os
# documentos característicos.
def _paragrafos_resultados(t: T, state, texts_limit: int, tabelas: bool) -> list[str]:
    frases = [t("results.intro")]
    if state.topics.metodo_agrupamento != "supervisionado":
        frases.append(t("results.significance"))
    frases.append(t("results.rare"))
    if tabelas:
        frases.append(t("results.fullLists"))
    if texts_limit > 0:
        textos = f"{t('results.textsIncluded', count=texts_limit)} {t('results.textsScore')}"
    else:
        textos = t("results.textsOmitted")
    return [" ".join(frases), textos]


def _secao_resultados(
    session: JobSession, state, texts_limit: int, lang: str | None, termos: dict[str, str], tabelas: bool
) -> dict[str, Any]:
    t = _tradutor(lang)
    resultado = extract_topics(session)
    modelo = session.modelo
    if modelo is not None and getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()

    paragrafos_coerencia, coerencia = blocos_de_coerencia(
        t, lang, session, "final", t("results.coherenceFinal")
    )
    mascara = mascara_de_metadado(session)
    return {
        "id": "resultados",
        "titulo": t("results.title"),
        "paragrafos": [*_paragrafos_resultados(t, state, texts_limit, tabelas), *paragrafos_coerencia],
        "parametros": [],
        "tabelas": coerencia,
        "topicos": [
            _bloco_do_topico(session, modelo, tp, texts_limit, lang, mascara, termos)
            for tp in resultado.topics
        ],
    }


# Apêndice da Análise de Correspondências: a tabela, os elementos ativos e
# suplementares, a inércia dos eixos e os termos extremos de cada eixo.
# Só entra quando a AC já foi calculada no projeto (ver
# ``extract_afc_summary``): o relatório não paga um fit novo.
def _secao_ac(session: JobSession, lang: str | None, termos: dict[str, str]) -> dict[str, Any] | None:
    resumo = extract_afc_summary(session)
    if resumo is None or not resumo["inercia"]:
        return None
    t = _tradutor(lang)
    inercia = [f"{fmt_num(lang, v, 1)}%" for v in resumo["inercia"]]
    paragrafos = [
        t("ac.intro", minPresence=resumo["min_presenca"], minCategory=resumo["min_categoria"]),
        t("ac.inertia", count=len(inercia), list=fmt_list(lang, inercia)),
    ]
    parametros = [
        (t("ac.paramMinPresence"), str(resumo["min_presenca"])),
        (t("ac.paramActiveTerms"), fmt_int(lang, resumo["n_ativos"])),
        (t("ac.paramSupplementary"), fmt_int(lang, resumo["n_suplementares"])),
        *((t("ac.paramAxisInertia", axis=i), v) for i, v in enumerate(inercia, start=1)),
    ]
    tabelas = [
        {
            "titulo": t("ac.extremesTitle", axis=eixo),
            "colunas": [t("ac.colHighest"), t("ac.colLowest")],
            "linhas": [
                [
                    f"{aplicar(termos, p_alto)} ({fmt_num(lang, v_alto, 2)})",
                    f"{aplicar(termos, p_baixo)} ({fmt_num(lang, v_baixo, 2)})",
                ]
                for (p_alto, v_alto), (p_baixo, v_baixo) in zip(dados["altos"], dados["baixos"], strict=False)
            ],
        }
        for eixo, dados in sorted(resumo["eixos"].items())
    ]
    return {"id": "ac", "titulo": t("ac.title"), "paragrafos": paragrafos, "parametros": parametros, "tabelas": tabelas}


# Pacotes cujas versões entram no ambiente de execução, com o nome exibido.
_COMPONENTES = (
    ("sentence-transformers", "sentence-transformers"),
    ("torch", "PyTorch"),
    ("umap-learn", "umap-learn"),
    ("hdbscan", "hdbscan"),
    ("bertopic", "BERTopic"),
    ("scikit-learn", "scikit-learn"),
    ("spacy", "spaCy"),
    ("gensim", "gensim"),
    ("prince", "prince"),
)


# Versões do IATexto, do Python e das bibliotecas da análise no processo
# que gera o relatório. Pacote ausente sai da tabela, sem erro.
def _secao_ambiente(lang: str | None) -> dict[str, Any]:
    t = _tradutor(lang)
    linhas = [["IATexto", iatexto_version], ["Python", platform.python_version()]]
    for pacote, nome in _COMPONENTES:
        try:
            linhas.append([nome, versao_do_pacote(pacote)])
        except PackageNotFoundError:
            continue
    return {
        "id": "ambiente",
        "titulo": t("environment.title"),
        "paragrafos": [t("environment.intro")],
        "parametros": [],
        "tabelas": [{"titulo": "", "colunas": [t("environment.colComponent"), t("environment.colVersion")], "linhas": linhas}],
    }


# Referência do software com a versão em execução e o ano da geração.
def _secao_citacao(lang: str | None) -> dict[str, Any]:
    t = _tradutor(lang)
    referencia = t("cite.reference", year=datetime.now(UTC).year, version=iatexto_version)
    return {"id": "citacao", "titulo": t("cite.title"), "paragrafos": [t("cite.intro"), referencia], "parametros": []}


__all__ = ["build_methodology_summary", "formatar_data"]
