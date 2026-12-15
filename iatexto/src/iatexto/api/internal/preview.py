from __future__ import annotations
import re
from functools import lru_cache
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.i18n import coded
from iatexto.steps.preprocess.clean_regex import (
    PADROES_LIMPEZA,
    flag_de_limpeza_ativa,
    limpar_texto,
    padroes_ativos,
)
from iatexto.steps.preprocess.step_orchestration import codigo_da_lingua
from iatexto.steps.preprocess.tokenize import sem_acentos
from iatexto.termos import (
    CARACTERE_DE_PALAVRA,
    PADRAO_NUMERO_SOLTO,
    canonizar_forma,
    minusculas,
    sem_tom_de_pele,
)

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession
    from iatexto.api.schemas import CleaningInput, PreprocInput

# preview.py — utilitário de live preview do pré-processamento.
#
# Mostra o efeito do pipeline de pré-processamento numa
# amostra de 300 caracteres do primeiro documento, atualizando on-change
# conforme o usuário mexe nos controles da Etapa 03. O endpoint
# ``POST /jobs/{id}/preview/preproc`` invoca essa função.
#
# Estratégia: replica os mesmos substeps que ``preprocess_corpus`` roda
# (regex clean + PreProcessadorTexto) mas sobre uma string única, sem
# segmentação. Para corpus multilíngue, usa a língua do primeiro doc
# (via session.linguistica_series ou raw_df[coluna_lingua]); cai para
# stopwords_lang global se nenhuma fonte está disponível.


log = get_logger(__name__)


# Motivo exibido na prévia para o que cada regex de limpeza apaga. O
# underline fica de fora: ele vira espaço, não é removido. Os quatro são
# limpeza da Etapa 02, e a prévia da 03 os mostra apagados.
_MOTIVO_DA_LIMPEZA = {
    "remover_links": "link",
    "remover_hashtags": "hashtag",
    "remover_referencias": "mention",
    "remover_emojis": "emoji",
}


# A limpeza da tela nas chaves de ``kwargs_processar_texto``, para usar os
# padrões do substep 2b em vez de uma cópia deles.
def _flags_de_limpeza(cleaning: Any) -> dict[str, bool]:
    from iatexto.api.mapping import flags_de_limpeza

    return flags_de_limpeza(cleaning)


# Marca no vetor de motivos os caracteres apagados por cada regex de
# limpeza, na ordem de ``PADROES_LIMPEZA``, sem sobrescrever uma marca já
# feita: o primeiro filtro a agir leva o crédito.
def _mark_regex_removals(trecho: str, flags: dict, reasons: list[str | None]) -> None:
    for chave, motivo in _MOTIVO_DA_LIMPEZA.items():
        if not flag_de_limpeza_ativa(flags, chave):
            continue
        for match in re.finditer(PADROES_LIMPEZA[chave][0], trecho):
            for pos in range(match.start(), match.end()):
                if reasons[pos] is None:
                    reasons[pos] = motivo


# Reproduz a limpeza da Etapa 02 sobre uma cópia de mesmo comprimento do
# trecho — o que some vira espaço, de modo que todo offset continua
# apontando para o original. Devolve o texto de trabalho e o motivo de cada
# caractere descartado. Os padrões rodam sobre o trecho COM underlines, como
# no pipeline, que os troca por espaço por último.
#
# A pontuação NÃO é apagada aqui: quem separa as palavras é a regra de termo
# do processador (``_palavras``), que mantém ``pol#tica`` e o emoji inteiros.
def _blank_removed_chars(trecho: str, flags: dict) -> tuple[str, list[str | None]]:
    reasons: list[str | None] = [None] * len(trecho)
    _mark_regex_removals(trecho, flags, reasons)
    working = trecho.replace("_", " ") if flags.get("remover_underlines") else trecho
    chars = [" " if reasons[pos] is not None else c for pos, c in enumerate(working)]
    return "".join(chars), reasons


# Posição → palavra do texto de trabalho, pela regra de termo da execução.
# Palavras de um caractere entram também: não são termo, mas podem ser
# lematizadas ("é" → "ser") ou removidas, e a prévia mostra o destino delas.
def _palavras(working: str, processador: Any) -> dict[int, str]:
    padrao = re.compile(rf"{processador.padrao_termo.pattern}|{CARACTERE_DE_PALAVRA}+")
    return {m.start(): m.group(0) for m in padrao.finditer(working)}


# Decide o destino de uma palavra que sobreviveu à limpeza de
# caracteres, aplicando lowercase, normalização lexical, stopwords,
# stemização e acentos na mesma ordem de ``pre_processar_texto``. Devolve o
# par (motivo da remoção, forma final) — motivo ``None`` significa mantida.
#
# A normalização e o stem são DELEGADOS ao processador, em vez de repetidos
# aqui: cada regra reescrita neste arquivo (o overlay do usuário, o pino
# contra o stemmer, agora a caixa) já divergiu do pipeline em algum momento,
# e a tela existe justamente para conferir o que o pipeline vai gravar.
def _classify_token(
    surface: str, preproc: PreprocInput, stopwords: set, processador: Any
) -> tuple[str | None, str]:
    if preproc.remove_numbers and PADRAO_NUMERO_SOLTO.fullmatch(surface):
        return "number", ""
    forma = canonizar_forma(surface)
    if processador._emojis:
        forma = sem_tom_de_pele(forma)
    forma = minusculas(forma) if preproc.lowercase else forma
    chave = processador.chave_de_comparacao(forma)
    preservada = chave in processador.preservadas_do_usuario
    if preproc.stopwords and not preservada and chave in processador.stopwords_do_usuario:
        return "stopword", ""
    forma = processador.normalizar_token(forma)
    if (
        preproc.stopwords
        and not preservada
        and processador.chave_de_comparacao(forma) in stopwords
    ):
        return "stopword", ""
    forma = processador.stemizar_token(forma)
    if preproc.strip_diacritics:
        forma = sem_acentos(forma)
    if not processador.padrao_termo.search(forma):
        return "empty", ""
    return None, forma


# Percorre o trecho original emitindo faixas em ordem: palavras
# classificadas, blocos apagados por regex ou por número, e o resto
# (espaços e pontuação) agrupado como separador.
def _build_spans(
    trecho: str, tokens: dict[int, str], reasons: list[str | None], classify
) -> list[dict[str, Any]]:
    spans: list[dict[str, Any]] = []
    sep: list[str] = []
    pos = 0
    while pos < len(trecho):
        if pos in tokens:
            _flush_sep(sep, spans)
            surface = tokens[pos]
            spans.append(_word_span(trecho[pos : pos + len(surface)], classify(surface)))
            pos += len(surface)
        elif reasons[pos] is not None:
            _flush_sep(sep, spans)
            start, reason = pos, reasons[pos]
            while pos < len(trecho) and reasons[pos] == reason and pos not in tokens:
                pos += 1
            spans.append({"text": trecho[start:pos], "kind": "removed", "reason": reason})
        else:
            sep.append(trecho[pos])
            pos += 1
    _flush_sep(sep, spans)
    return spans


# Descarrega o separador acumulado como uma faixa única e zera o buffer.
def _flush_sep(sep: list[str], spans: list[dict[str, Any]]) -> None:
    if sep:
        spans.append({"text": "".join(sep), "kind": "sep"})
        sep.clear()


# Monta a faixa de uma palavra a partir do veredito de ``_classify_token``.
# ``form`` só viaja quando a forma final difere da escrita no original,
# que é o caso em que o tooltip tem algo a acrescentar.
def _word_span(surface: str, veredito: tuple[str | None, str]) -> dict[str, Any]:
    reason, forma = veredito
    if reason is not None:
        return {"text": surface, "kind": "removed", "reason": reason}
    span: dict[str, Any] = {"text": surface, "kind": "kept"}
    if forma != surface:
        span["form"] = forma
    return span


# Anota o trecho original palavra a palavra: o que sobrevive ao pipeline
# e, entre o que some, por qual filtro. É o que a Etapa 03 pinta por
# cima da caixa "Original", sem precisar rodar o pré-processamento.
def _annotate_original(
    trecho: str, preproc: PreprocInput, flags: dict, stopwords: set, processador: Any
) -> list[dict[str, Any]]:
    working, reasons = _blank_removed_chars(trecho, flags)
    return _build_spans(
        trecho,
        _palavras(working, processador),
        reasons,
        lambda surface: _classify_token(surface, preproc, stopwords, processador),
    )


# Constrói uma instância one-shot de ``PreProcessadorTexto`` com a
# config fornecida e aplica num único texto. Stopwords são carregadas
# do ``_load_stopwords(lingua)``, depois filtradas pelas listas de
# customização do usuário (custom_stopwords / custom_keepwords).
def preview_preprocess(
    session: JobSession,
    preproc: PreprocInput,
    max_chars: int = 500,
    doc_index: int = 0,
    cleaning: CleaningInput | None = None,
) -> dict[str, Any]:
    from iatexto.steps.preprocess.tokenize import PreProcessadorTexto
    from iatexto.steps.preprocess.utils.stopword_sources import carregar_stopwords

    textos = session.bruto
    ids_origem = session.metadados_ids
    if textos is None or len(textos) == 0:
        textos = session.textos_df
        ids_origem = None
    if textos is None or len(textos) == 0:
        raise coded(RuntimeError, "corpusNotLoaded")

    total_docs = len(textos)
    # Clamp para garantir índice válido mesmo se o corpus encolheu.
    idx = max(0, min(doc_index, total_docs - 1))

    texto = textos.iloc[idx] if hasattr(textos, "iloc") else textos[idx]
    trecho = str(texto)[:max_chars]
    idx_texto = idx
    if ids_origem is not None and len(ids_origem) == total_docs:
        idx_texto = int(ids_origem.iloc[idx] if hasattr(ids_origem, "iloc") else ids_origem[idx])

    # Resolve a língua para carregar stopwords. Ordem de preferência:
    #   1. linguistica_series — se o usuário marcou variável como
    #      "linguística", usa a língua do doc escolhido
    #   2. preproc.stopwords_lang — global default (pode estar vazio)
    lingua_para_stopwords = preproc.stopwords_lang
    ling_series = session.linguistica_series
    if ling_series is not None and len(ling_series) > idx_texto:
        candidato = codigo_da_lingua(ling_series.iloc[idx_texto])
        if candidato != "xx":
            lingua_para_stopwords = candidato

    # Resolve a(s) língua(s) para o processador. Se indefinida, passa
    # lista vazia — isso desabilita lematização e stemização naturalmente.
    linguas_para_processador: list[str] = []
    if lingua_para_stopwords:
        linguas_para_processador = [lingua_para_stopwords]

    # Stopwords: lista de idioma (só se definido) + customizações.
    # Quando idioma está indefinido, começa com lista vazia, mas aceita
    # stopwords customizadas. Keepwords só funciona quando há lista base.
    stopwords_lingua: set[str] = set()
    if lingua_para_stopwords:
        stopwords_lingua = carregar_stopwords(
            lingua_para_stopwords, list(preproc.stopwords_sources)
        )
    if preproc.custom_stopwords:
        stopwords_lingua.update(minusculas(s.strip()) for s in preproc.custom_stopwords if s.strip())
    if preproc.custom_keepwords and lingua_para_stopwords:
        stopwords_lingua.difference_update(
            minusculas(s.strip()) for s in preproc.custom_keepwords if s.strip()
        )

    # ``kwargs_processar_texto`` é o dict-flag que ``PreProcessadorTexto``
    # consome. Mapeia diretamente os campos do PreprocInput.
    if cleaning is None:
        cleaning = _limpeza_da_sessao(session)
    flags = _flags_de_limpeza(cleaning)
    kwargs_processar_texto = {
        "lowercase": preproc.lowercase,
        "remover_numeros": preproc.remove_numbers,
        "emojis_como_conteudo": flags["emojis_como_conteudo"],
        "lematizacao": preproc.lemmatize,
        "lematizacao_fonte": preproc.lemmatizer_source,
        "lematizacao_dict_usuario": (
            str(session.lemma_dict_path) if session.lemma_dict_path else None
        ),
        "stemizacao": preproc.stemming,
        "stemizacao_lingua": preproc.stem_language or None,
        "remocao_stopwords": preproc.stopwords,
        "remocao_acentos": preproc.strip_diacritics,
        "stopwords_fontes": list(preproc.stopwords_sources),
        "stopwords_adicionadas": list(preproc.custom_stopwords),
        "stopwords_removidas": list(preproc.custom_keepwords),
    }

    # Aplica a limpeza da Etapa 02: a prévia da 03 parte do texto limpo.
    trecho_limpo = limpar_texto(trecho, padroes_ativos(flags))

    spans: list[dict[str, Any]] = []
    try:
        processador = PreProcessadorTexto(
            stopwords_lingua,
            linguas_para_processador,
            **kwargs_processar_texto,
        )
        processado = processador.pre_processar_texto(trecho_limpo)
        # A lista que vale é a do PROCESSADOR, não a que foi passada a ele: o
        # construtor a traduz para o espaço do token (é lá que a remoção
        # acontece, depois da normalização). Anotar pela lista crua faria a
        # tela riscar palavras que o pipeline mantém, e vice-versa.
        spans = _annotate_original(trecho, preproc, flags, processador.stopwords, processador)
    except Exception as exc:
        log.warning("preview preprocess failed: %s", exc)
        # Falha não pode quebrar a UI — devolve original mesmo.
        processado = ""

    return {
        "original": trecho,
        "processed": processado,
        "lingua_usada": lingua_para_stopwords,
        "doc_index": idx,
        "total_docs": total_docs,
        "spans": spans,
        "effective_stopwords": sorted(stopwords_lingua) if preproc.stopwords else [],
    }


# A limpeza do estado salvo da sessão, para quem não manda a da tela.
def _limpeza_da_sessao(session: JobSession) -> Any:
    from iatexto.api.schemas import CleaningInput

    unit = getattr(getattr(session, "state", None), "unit", None)
    return getattr(unit, "cleaning", None) or CleaningInput()


# Sentencizer por idioma, reaproveitado entre prévias: montar o pipeline a
# cada chamada custava mais que segmentar o trecho, e a busca pelo próximo
# texto com exclusão segmenta centenas deles.
@lru_cache(maxsize=16)
def _sentencizer(lang: str):
    from iatexto.steps.preprocess.segment import criar_sentencizer

    try:
        return criar_sentencizer(lang)
    except Exception:
        return criar_sentencizer("xx")


# Parâmetros da segmentação como o pipeline os usaria para ``unit``.
def _kw_de_segmentacao(unit: Any) -> dict:
    from iatexto.api.mapping import parametros_de_segmentacao
    from iatexto.config.components.preprocess import PreprocessConfig
    from iatexto.steps.preprocess.segment import parametros_efetivos

    return parametros_efetivos(PreprocessConfig(**parametros_de_segmentacao(unit)).model_dump())


# Segmenta um único texto com a MESMA função do pipeline
# (``segment.segmentar_texto``), sem acessar o corpus completo.
# Devolve os documentos e o rastro do ajuste (excluídos e, com
# ``marcas``, fundidas e cortes). Sem segmentação, só o texto inteiro sem
# conteúdo é excluído, como em ``_segmentar_documentos_unicos``.
def _segmentar_com_rastro(text: str, kw: dict, lang: str, marcas: bool = True):
    from iatexto.steps.preprocess.segment import segmentar_texto
    from iatexto.steps.preprocess.utils.tamanho_sentencas import (
        SEM_CONTEUDO,
        Rastro,
        tem_conteudo,
    )

    rastro = Rastro(marcas=marcas)
    if not kw["segmentar_paragrafos"] and not kw["aplicar_janela_deslizante"]:
        if not text.strip():
            return [], rastro
        if not tem_conteudo(text, kw["medida"]):
            rastro.excluir(text.strip(), 0, SEM_CONTEUDO)
            return [], rastro
        return [text], rastro
    return segmentar_texto(text, _sentencizer(lang), kw, rastro)[0], rastro


# Os documentos de um texto, como a prévia da Etapa 02 os mostra.
def _segment_text_once(text: str, unit: Any, lang: str) -> list[str]:
    return _segmentar_com_rastro(text, _kw_de_segmentacao(unit), lang)[0]


_MOTIVOS_DA_MARCA = {"curta": "short", "longa": "long", "sem_conteudo": "noContent"}


# Posição de ``trecho`` em ``texto`` a partir de ``desde``, tolerando
# espaço diferente entre as palavras: a quebra de linha ignorada vira
# espaço e a sentença sai sem as bordas.
def _localizar(texto: str, trecho: str, desde: int) -> tuple[int, int] | None:
    partes = trecho.split()
    if not partes:
        return None
    achado = re.compile(r"\s+".join(map(re.escape, partes))).search(texto, desde)
    return (achado.start(), achado.end()) if achado else None


# Marcas do rastro sobre o texto original, em ordem: trecho excluído e
# curta fundida como intervalo, corte de longa como ponto (``start ==
# end``). Cada tipo sai em ordem de texto, então cada um tem seu cursor.
def _marcas(texto: str, rastro) -> list[dict[str, Any]]:
    marcas = []
    tipos = (
        ("excluded", [(e.trecho, _MOTIVOS_DA_MARCA[e.motivo]) for e in rastro.excluidos]),
        ("merged", [(t, None) for t in rastro.fundidas]),
        ("cut", [(t, None) for t in rastro.cortes]),
    )
    for tipo, itens in tipos:
        desde = 0
        for trecho, motivo in itens:
            achado = _localizar(texto, trecho, desde)
            if achado is None:
                continue
            desde = achado[1]
            inicio = achado[1] if tipo == "cut" else achado[0]
            marcas.append({"start": inicio, "end": achado[1], "kind": tipo, "reason": motivo})
    return sorted(marcas, key=lambda m: (m["start"], m["end"]))


# O que a limpeza da Etapa 02 tira do trecho, como faixas do original com
# o motivo. A troca do underline por espaço sai como ``underline``.
def _marcas_da_limpeza(trecho: str, unit: Any) -> list[dict[str, Any]]:
    flags = _flags_de_limpeza(unit.cleaning)
    motivos: list[str | None] = [None] * len(trecho)
    _mark_regex_removals(trecho, flags, motivos)
    if flags.get("remover_underlines"):
        for pos, caractere in enumerate(trecho):
            if caractere == "_" and motivos[pos] is None:
                motivos[pos] = "underline"
    marcas: list[dict[str, Any]] = []
    for pos, motivo in enumerate(motivos):
        if motivo is None:
            continue
        if marcas and marcas[-1]["end"] == pos and marcas[-1]["reason"] == motivo:
            marcas[-1]["end"] = pos + 1
        else:
            marcas.append({"start": pos, "end": pos + 1, "reason": motivo})
    return marcas


# Idioma de um texto: o da coluna linguística, quando válido, ou ``lang``.
def _lingua_do_texto(session: JobSession, idx: int, lang: str) -> str:
    ling_series = session.linguistica_series
    if ling_series is not None and len(ling_series) > idx:
        candidato = codigo_da_lingua(ling_series.iloc[idx])
        if candidato != "xx":
            return candidato
    return lang


# Trecho do texto ``idx`` que a prévia mostra.
def _trecho_da_previa(textos, idx: int, max_chars: int) -> str:
    return str(textos.iloc[idx] if hasattr(textos, "iloc") else textos[idx])[:max_chars]


# Extrai o trecho original do doc selecionado e aplica a segmentação
# ao vivo, devolvendo os documentos resultantes e as marcas do ajuste
# sobre o original.
def preview_segment(
    session: JobSession,
    unit: Any,
    max_chars: int = 3000,
    doc_index: int = 0,
    lang: str = "pt",
) -> dict[str, Any]:
    textos = session.textos_df
    if textos is None or len(textos) == 0:
        raise coded(RuntimeError, "corpusNotLoaded")

    total_docs = len(textos)
    idx = max(0, min(doc_index, total_docs - 1))
    trecho = _trecho_da_previa(textos, idx, max_chars)
    try:
        segments, rastro = _segmentar_com_rastro(
            trecho, _kw_de_segmentacao(unit), _lingua_do_texto(session, idx, lang)
        )
        marks = _marcas(trecho, rastro)
        cleaned = _marcas_da_limpeza(trecho, unit)
        segments_cleaned = [_marcas_da_limpeza(seg, unit) for seg in segments]
    except Exception as exc:
        log.warning("preview segment failed: %s", exc)
        segments, marks, cleaned = ([trecho] if trecho.strip() else []), [], []
        segments_cleaned = []

    return {
        "original": trecho,
        "segments": segments,
        "marks": marks,
        "cleaned": cleaned,
        "segments_cleaned": segments_cleaned,
        "doc_index": idx,
        "total_docs": total_docs,
    }


__all__ = ["preview_preprocess", "preview_segment"]
