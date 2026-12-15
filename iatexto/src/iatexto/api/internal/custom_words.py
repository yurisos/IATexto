from __future__ import annotations
import json
import threading
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# custom_words.py — o que a Etapa 04 precisa saber para transformar as linhas
# das suas duas tabelas em entradas das listas do usuário.
#
# As tabelas e as listas vivem em espaços diferentes. A tabela de vocabulário
# mostra o TOKEN FINAL (lema, depois stem, depois sem acento), enquanto a
# stopword personalizada é comparada com a forma escrita e com o token de
# ANTES do stem e da remoção de acentos. ``escol`` não é forma nem lema de
# nada: gravá-la não removeria coisa alguma. Por isso marcar uma linha como
# stopword grava os tokens de decisão que colapsaram nela (``escola``,
# ``escolar``), que continuam valendo se a stemização for desligada depois.
#
# A tabela de stopwords reconhecidas já está no espaço certo — as linhas são
# formas escritas, e a palavra a preservar é literal. O que ela precisa é do
# MOTIVO de cada remoção: a forma descartada por uma correção ``forma → ∅``
# não volta com a preservação (a correção vence), e a que saiu por uma
# stopword personalizada volta melhor tirando a personalizada da lista do que
# acrescentando uma preservada.
#
# Tudo é calculado com a configuração da ÚLTIMA EXECUÇÃO (o retrato
# ``kwargs_processar_texto``), não com a do formulário: é ela que produziu as
# tabelas na tela.


_cache_lock = threading.Lock()
_cache: dict[str, Any] = {"chave": None, "processadores": None}


# Chave do cache: o projeto, o retrato da configuração executada e a versão do
# dicionário do usuário em disco. Qualquer um mudando, os processadores velhos
# já não descrevem as tabelas.
def _chave_do_cache(session: JobSession, kwargs: dict) -> str:
    caminho = kwargs.get("lematizacao_dict_usuario")
    versao = None
    if caminho:
        try:
            versao = Path(caminho).stat().st_mtime_ns
        except OSError:
            versao = None
    retrato = json.dumps(kwargs, sort_keys=True, default=str)
    return f"{session.job_id}|{versao}|{retrato}"


# Um ``PreProcessadorTexto`` por idioma da execução, montado como o pipeline
# monta (``_mapper_da_lingua``): lista do idioma com as customizações, e o
# idioma fixado. Guardado em cache de UMA entrada — com o simplemma cada
# construção custa ~0,5 s por idioma, e a tabela pede uma página por vez.
def processadores_da_execucao(session: JobSession) -> dict[str, Any]:
    from iatexto.steps.preprocess.stopwords import aplicar_customizacoes
    from iatexto.steps.preprocess.tokenize import PreProcessadorTexto
    from iatexto.steps.preprocess.utils.stopword_sources import carregar_stopwords

    kwargs = dict(session.kwargs_processar_texto or {})
    linguas = list(session.linguas_utilizadas or [])
    if not kwargs or not linguas:
        return {}
    chave = _chave_do_cache(session, kwargs)
    with _cache_lock:
        if _cache["chave"] == chave:
            return _cache["processadores"]
    fontes = kwargs.get("stopwords_fontes")
    processadores = {
        lingua: PreProcessadorTexto(
            aplicar_customizacoes(
                carregar_stopwords(lingua, fontes),
                kwargs.get("stopwords_adicionadas"),
                kwargs.get("stopwords_removidas"),
            ),
            [lingua],
            **{**kwargs, "linguas": lingua},
        )
        for lingua in linguas
    }
    with _cache_lock:
        _cache["chave"], _cache["processadores"] = chave, processadores
    return processadores


# Mapper forma→token de cada idioma. Em corpus de um idioma só o pipeline não
# guarda o mapper por idioma, e o global é o dele.
def _mappers_por_lingua(session: JobSession) -> dict[str, dict[str, str]]:
    por_lingua = session.tokens_mapper_por_lingua or {}
    if por_lingua:
        return por_lingua
    linguas = list(session.linguas_utilizadas or [])
    return {linguas[0]: session.tokens_mapper or {}} if linguas else {}


# Token de decisão de uma forma: a normalização lexical sem stem e sem acento,
# em caixa baixa — exatamente o que ``_normalizacao_e_remocao_stopwords``
# compara com as listas.
def _token_de_decisao(processador: Any, forma: str) -> str:
    return processador.normalizar_token(forma).lower()


# Por que UMA forma saiu, num idioma. ``via`` é o token pelo qual a remoção
# chegou até ela, quando não foi pela própria forma escrita.
def _motivo_no_idioma(processador: Any, forma: str) -> dict[str, Any]:
    escrita = processador.chave_de_comparacao(forma)
    if escrita in processador.stopwords_do_usuario:
        return {"motivo": "personalizada", "via": None}
    token = processador.chave_de_comparacao(_token_de_decisao(processador, forma))
    if token == "":
        return {"motivo": "descarte", "via": None}
    partes = token.split()
    via = next((parte for parte in partes if parte in processador.stopwords), token)
    motivo = "personalizada" if via in processador.stopwords_do_usuario else "lista"
    return {"motivo": motivo, "via": via if via != escrita else None}


# Motivo de cada forma pedida, no primeiro idioma em que ela de fato saiu.
#
# ``grupo`` só interessa a uma personalizada escrita como a própria forma: é
# quantas OUTRAS formas removidas chegam ao mesmo token, e portanto voltariam
# junto se a entrada saísse da lista. Com zero, tirar a personalizada é o
# jeito limpo de desfazer; com mais, a Etapa 04 grava uma palavra a preservar.
def motivos_das_stopwords(session: JobSession, formas: list[str]) -> dict[str, dict[str, Any]]:
    processadores = processadores_da_execucao(session)
    mappers = _mappers_por_lingua(session)
    motivos: dict[str, dict[str, Any]] = {}
    for forma in formas:
        for lingua, mapper in mappers.items():
            processador = processadores.get(lingua)
            if processador is not None and mapper.get(forma) == "":
                motivos[forma] = _motivo_no_idioma(processador, forma)
                break
    literais = {
        forma
        for forma, info in motivos.items()
        if info["motivo"] == "personalizada" and info["via"] is None
    }
    if literais:
        grupos = _tamanho_dos_grupos(processadores, mappers, literais)
        for forma in literais:
            motivos[forma]["grupo"] = grupos.get(forma, 0)
    return motivos


# Quantas formas removidas, além da própria, têm cada palavra como token de
# decisão. Percorre só as formas que saíram (token vazio), não o vocabulário.
def _tamanho_dos_grupos(
    processadores: dict[str, Any], mappers: dict[str, dict[str, str]], palavras: set[str]
) -> dict[str, int]:
    membros: dict[str, set[str]] = {}
    for lingua, mapper in mappers.items():
        processador = processadores.get(lingua)
        if processador is None:
            continue
        for forma, token in mapper.items():
            if token != "" or forma.lower() in palavras:
                continue
            decisao = _token_de_decisao(processador, forma)
            if decisao in palavras:
                membros.setdefault(decisao, set()).add(forma)
    return {palavra: len(formas) for palavra, formas in membros.items()}


# O que marcar cada linha do vocabulário como stopword grava na lista.
#
# ``tokens`` são os tokens de decisão das formas da linha, em cada idioma em
# que a forma produz aquela linha. ``formas`` vai inteira (a tabela manda no
# máximo seis) para a Etapa 04 achar palavras a preservar em conflito.
# ``alcanca`` lista as formas de OUTRAS linhas que também sairiam: a
# personalizada age ainda sobre a forma escrita igual a ela, então gravar
# ``vir`` (lema de vem, veio) tira também a forma ``vir`` da linha ``ver``.
def resolver_linhas_do_vocabulario(
    session: JobSession, palavras: list[str]
) -> dict[str, dict[str, Any]]:
    processadores = processadores_da_execucao(session)
    mappers = _mappers_por_lingua(session)
    formas_por_linha = session.dict_formas_associadas or {}
    resolvidas: dict[str, dict[str, Any]] = {}
    for palavra in palavras:
        formas = list(formas_por_linha.get(palavra, {}) or {})
        tokens = _tokens_da_linha(processadores, mappers, palavra, formas)
        resolvidas[palavra] = {
            "tokens": sorted(tokens),
            "formas": sorted(formas),
            "alcanca": _alcance_extra(mappers, palavra, tokens),
        }
    return resolvidas


# Tokens de decisão das formas de uma linha. A forma entra pelo idioma em que
# ela produz ESTA linha — em corpus multilíngue a mesma forma pode ir para
# linhas diferentes, e só a ida para esta interessa.
def _tokens_da_linha(
    processadores: dict[str, Any],
    mappers: dict[str, dict[str, str]],
    palavra: str,
    formas: list[str],
) -> set[str]:
    tokens: set[str] = set()
    for forma in formas:
        for lingua, mapper in mappers.items():
            processador = processadores.get(lingua)
            if processador is None or mapper.get(forma) != palavra:
                continue
            tokens.update(parte for parte in _token_de_decisao(processador, forma).split())
    return {token for token in tokens if token}


# Formas escritas iguais a algum dos tokens que vão para a lista, mas que
# hoje produzem OUTRA linha do vocabulário.
def _alcance_extra(
    mappers: dict[str, dict[str, str]], palavra: str, tokens: set[str]
) -> list[dict[str, str]]:
    extra: dict[str, str] = {}
    for mapper in mappers.values():
        for token in tokens:
            destino = mapper.get(token)
            if destino and destino != palavra:
                extra[token] = destino
    return [{"forma": forma, "linha": linha} for forma, linha in sorted(extra.items())]
