from __future__ import annotations
import os
import re
from collections import Counter
import pandas as pd
import spacy
from iatexto._logging import get_logger
from iatexto.steps.preprocess.clean_regex import contar_limpeza
from iatexto.steps.preprocess.utils.tamanho_sentencas import (
    SEM_CONTEUDO,
    ContagemSentencas,
    Medida,
    Rastro,
    TrechoExcluido,
    ajustar_tamanho_medido,
    validar_tratamento,
)

# Substep 2a — Segmenta os textos brutos em ``corpus.df_segmentado``.
#
# Três modos:
#   - sem segmentação (default): cada texto vira uma linha
#   - parágrafo (``segmentar_paragrafos=True``): split em parágrafos
#   - janela deslizante (``aplicar_janela_deslizante=True``): spaCy sentencizer,
#     ajuste de tamanho das sentenças (``sentencas_curtas``,
#     ``sentencas_longas``) e janela de N sentenças com passo
#
# ``segmentar_texto`` faz o trabalho para UM texto e é a mesma função que a
# prévia ao vivo da Etapa 02 chama: as duas não podem divergir.
#
# O que a segmentação exclui (sentença curta ou longa, trecho ou texto sem
# letra nem algarismo) sai em ``corpus.trechos_excluidos``, uma linha por
# trecho com o índice do texto de origem.
#
# A medida (ocorrências e conteúdo) é feita sobre o texto LIMPO pela
# limpeza da Etapa 02 (``Medida``); o documento guardado é o original.
# ``corpus.contagem_limpeza`` diz quanto a limpeza tirou do corpus (S1).

log = get_logger(__name__)

COLUNAS_TRECHOS = ["Índice", "Trecho", "Ocorrências", "Motivo"]


# Tabela dos trechos excluídos a partir de ``(índice, TrechoExcluido)``.
def _tabela_de_trechos(linhas) -> pd.DataFrame:
    return pd.DataFrame(
        [(i, e.trecho, e.ocorrencias, e.motivo) for i, e in linhas], columns=COLUNAS_TRECHOS
    ).astype({"Índice": "int64", "Ocorrências": "int64"})


# Modo sem segmentação: cada texto do corpus vira uma linha de
# ``df_segmentado`` (com ``Índice`` posicional); ``foi_segmentado=False``.
# O texto sem letra nem algarismo não vira documento e vai para o registro.
def _segmentar_documentos_unicos(corpus) -> None:
    medida = Medida.de(corpus.kwargs_processar_texto)
    df_segmentado = corpus.textos_df.to_frame()
    df_segmentado["Índice"] = range(len(df_segmentado))
    df_segmentado = df_segmentado.dropna(subset=["Texto"])
    df_segmentado = df_segmentado[["Índice", *df_segmentado.columns[:-1].tolist()]]
    vazio, tamanhos = _medir_textos(df_segmentado["Texto"].astype(str), medida)
    sem_conteudo = df_segmentado[vazio]
    # Índice posicional de novo: quem lê o corpus segmentado por posição
    # (o idioma do segmento, a coluna ``Texto Processado``) desalinhava
    # depois de um texto sem conteúdo sair do meio.
    df_segmentado = df_segmentado[~vazio].reset_index(drop=True)
    corpus.trechos_excluidos = _tabela_de_trechos(
        (i, TrechoExcluido(str(t).strip(), 0, SEM_CONTEUDO))
        for i, t in zip(sem_conteudo["Índice"], sem_conteudo["Texto"], strict=True)
    )
    corpus.df_segmentado = df_segmentado
    # Depois do ``dropna``, não antes: ``bruto`` tem de ter exatamente as
    # linhas de ``df_segmentado`` — é dessa igualdade que o stage vive
    # (``derived_outputs``), e uma linha a mais aqui desalinharia
    # ``bruto`` de ``metadados_ids``.
    corpus.bruto = df_segmentado["Texto"]
    corpus.metadados_ids = df_segmentado["Índice"]
    corpus.foi_segmentado = False
    corpus.n_paragrafos = 0
    corpus.contagem_sentencas = ContagemSentencas(textos_sem_conteudo=len(sem_conteudo)).totais()
    corpus.distribuicao_segmentacao = _distribuicao(tamanhos)


# Cada texto medido uma vez: quais não têm conteúdo (os que têm só espaço
# ficam, como sempre ficaram) e a distribuição de ocorrências dos que viram
# documento, onde o de só espaço conta 0.
def _medir_textos(textos: pd.Series, medida: Medida) -> tuple[pd.Series, Counter]:
    medidas = [medida.medir(texto) for texto in textos]
    vazio = [bool(texto.strip()) and n is None for texto, n in zip(textos, medidas, strict=True)]
    tamanhos = Counter(n or 0 for n, sai in zip(medidas, vazio, strict=True) if not sai)
    return pd.Series(vazio, index=textos.index, dtype=bool), tamanhos


# Carrega os sentencizers do spaCy: o ``nlp_padrao`` multilíngue (``xx``,
# bom default quando não há coluna de língua, quando ``spacy.blank(lingua)``
# falha, ou em corpus de línguas misturadas) e, na janela deslizante, um
# sentencizer por idioma em ``nlp_mapper`` (cai para ``xx`` se indisponível).
def _carregar_sentencizers(corpus):
    nlp_padrao = criar_sentencizer("xx")
    nlp_mapper = {}
    if corpus.kwargs_processar_texto["aplicar_janela_deslizante"]:
        for lingua in corpus.linguas_utilizadas:
            try:
                nlp = criar_sentencizer(lingua)
            except (ImportError, OSError, ValueError) as exc:
                log.warning(
                    "spaCy sentencizer for language %r unavailable (%s); falling back to 'xx' (multilíngue).",
                    lingua,
                    exc,
                )
                lingua = "xx"
                nlp = criar_sentencizer(lingua)
            nlp_mapper[lingua] = nlp
    return nlp_padrao, nlp_mapper


# Teto de caracteres de um trecho entregue ao spaCy. O padrão dele (1
# milhão) protege os modelos de sintaxe, que gastam ~1 GB por milhão; aqui
# só roda o tokenizador e o divisor de sentenças, e um texto de 1 milhão de
# caracteres custou 2 s e ~60 MB. Sem aumentar, um
# livro inteiro numa célula, sem quebra de parágrafo, derrubaria a etapa.
_MAX_CARACTERES_SPACY = 20_000_000


# Pipeline do spaCy só com o divisor de sentenças, para ``lingua``. Sem
# modelo treinado: ``spacy.blank`` carrega apenas as regras de tokenização
# do idioma. A prévia da Etapa 02 monta os seus por aqui também.
def criar_sentencizer(lingua: str):
    nlp = spacy.blank(lingua)
    nlp.add_pipe("sentencizer")
    nlp.max_length = _MAX_CARACTERES_SPACY
    return nlp


# Sentencizer dos textos sem idioma próprio (sem coluna de idioma). Corpus
# de um idioma só usa o daquele idioma: cair no ``xx`` partia abreviações
# que o tokenizer da língua conhece ("Sr.", "art.").
def _sentencizer_sem_coluna(corpus, nlp_padrao, nlp_mapper):
    if len(corpus.linguas_utilizadas or []) == 1:
        return nlp_mapper.get(corpus.linguas_utilizadas[0], nlp_padrao)
    return nlp_padrao


# Passo efetivo da janela: maior que a janela pularia sentenças sem aviso,
# então é limitado ao tamanho dela.
def _passo_efetivo(n_segmentos: int, passos: int) -> int:
    if passos > n_segmentos:
        log.warning(
            "Passo da janela (%d) maior que a janela (%d); usando %d para não pular sentenças.",
            passos,
            n_segmentos,
            n_segmentos,
        )
        return n_segmentos
    return passos


# Parâmetros como a segmentação os usa: passo limitado à janela e limites
# do ajuste de tamanho validados. Uma vez por corpus (ou por prévia), não
# por texto, para o aviso do passo não se repetir.
def parametros_efetivos(kwargs: dict) -> dict:
    efetivos = dict(kwargs)
    efetivos["medida"] = Medida.de(kwargs)
    if kwargs["aplicar_janela_deslizante"]:
        efetivos["passos_janela_deslizante"] = _passo_efetivo(
            kwargs["n_segmentos_por_janela"], kwargs["passos_janela_deslizante"]
        )
        validar_tratamento(*_tratamento(kwargs))
    return efetivos


# Argumentos do ajuste de tamanho na ordem de ``ajustar_tamanho``.
def _tratamento(kw: dict) -> tuple[str, str, int, int, int]:
    return (
        kw["sentencas_curtas"],
        kw["sentencas_longas"],
        kw["ocorrencias_minimas_sentenca"],
        kw["alvo_corte_sentenca"],
        kw["ocorrencias_maximas_sentenca"],
    )


# Divide o texto nos domínios da janela. Com ``segmentar_paragrafos`` cada
# linha é um domínio (fronteira dura); com ``quebra_linha_como_sentenca``
# o texto é um domínio só e as quebras ficam para ``_sentencas``
# (fronteira branda); sem nenhum dos dois a quebra vira espaço.
def _paragrafos(texto: str, kw: dict) -> list[str]:
    texto = re.sub(r"\n+", "\n", texto)
    if kw["segmentar_paragrafos"]:
        return [paragrafo for paragrafo in texto.split("\n") if paragrafo.strip()]
    if kw.get("quebra_linha_como_sentenca"):
        return [texto]
    return [texto.replace("\n", " ")]


# Blocos de sentenças ajustadas de um parágrafo, linha a linha (só há mais
# de uma linha com a quebra como fronteira de sentença), e a contagem do
# ajuste. Só a longa excluída fecha um bloco; a curta excluída e o trecho
# sem letra nem algarismo ("***", ">") apenas saem.
#
# Cada unidade vem como ``(unidade, ocorrências)`` (``ajustar_tamanho_medido``).
def _blocos(
    paragrafo: str, nlp, kw: dict, rastro: Rastro
) -> tuple[list[list[tuple[str, int]]], ContagemSentencas]:
    linhas = [linha for linha in paragrafo.split("\n") if linha.strip()]
    brutas = [sent.text.strip() for linha in linhas for sent in nlp(linha).sents]
    return ajustar_tamanho_medido([s for s in brutas if s], *_tratamento(kw), rastro, _medida(kw))


# A medida de ``kw`` (posta por ``parametros_efetivos``), ou a do próprio dict.
def _medida(kw: dict) -> Medida:
    return kw.get("medida") or Medida.de(kw)


# Janelas de ``n`` sentenças com passo ``passo`` sobre um bloco. Bloco com
# até ``n`` sentenças vira um documento só; a sobra do fim, que não
# completa uma janela, se junta à última, sem repetir sentenças. As
# sentenças chegam como ``(sentença, ocorrências)`` e cada janela sai com a
# soma das ocorrências delas, que é a medida do documento (as sentenças se
# juntam por espaço, que nem palavra nem limpeza atravessa).
def _janelas(sentencas: list[tuple[str, int]], n: int, passo: int) -> list[tuple[str, int]]:
    if len(sentencas) <= n:
        janelas = [sentencas]
    else:
        inicios = range(0, len(sentencas) - n + 1, passo)
        janelas = [sentencas[i : i + n] for i in inicios]
        janelas[-1] = sentencas[inicios[-1] :]
    return [(" ".join(s for s, _ in janela), sum(o for _, o in janela)) for janela in janelas]


# Segmenta UM texto: os documentos que ele gera, quantos parágrafos
# (domínios da janela) havia e a contagem do ajuste de sentenças. ``kw``
# vem de ``parametros_efetivos``; ``rastro`` recebe o que foi excluído
# (e, na prévia, o que foi fundido e partido). Parágrafo com todas as
# sentenças excluídas não gera documento. A contagem traz também a
# distribuição dos documentos gerados (``tamanhos_documentos``).
#
# O texto sem conteúdo é o que não tem parágrafo com conteúdo: a limpeza
# não atravessa quebra de linha.
#
# ``n_segmentos_por_janela`` conta SENTENÇAS: o nome do parâmetro toma a
# sentença como um tipo de segmento.
def segmentar_texto(
    texto: str, nlp, kw: dict, rastro: Rastro | None = None
) -> tuple[list[str], int, ContagemSentencas]:
    rastro = rastro if rastro is not None else Rastro()
    contagem = ContagemSentencas()
    medida = _medida(kw)
    medidos = [(p, medida.medir(p)) for p in _paragrafos(texto, kw)]
    if all(n is None for _, n in medidos):
        if texto.strip():
            contagem.textos_sem_conteudo = 1
            rastro.excluir(texto.strip(), 0, SEM_CONTEUDO)
        return [], 0, contagem
    paragrafos = _paragrafos_com_conteudo(medidos, contagem, rastro)
    if not kw["aplicar_janela_deslizante"]:
        contagem.tamanhos_documentos.update(n for _, n in paragrafos)
        return [p for p, _ in paragrafos], len(paragrafos), contagem
    segmentos: list[str] = []
    for paragrafo, _ in paragrafos:
        blocos, do_paragrafo = _blocos(paragrafo, nlp, kw, rastro)
        contagem.somar(do_paragrafo)
        for bloco in blocos:
            for documento, n in _janelas(bloco, kw["n_segmentos_por_janela"], kw["passos_janela_deslizante"]):
                segmentos.append(documento)
                contagem.tamanhos_documentos[n] += 1
    return segmentos, len(paragrafos), contagem


# Parágrafo sem letra nem algarismo (linha de "***" no modo parágrafo)
# não conta como parágrafo nem vira documento: sai para o registro. Recebe
# e devolve pares ``(parágrafo, ocorrências)``, com ``None`` no lugar das
# ocorrências do parágrafo sem conteúdo.
def _paragrafos_com_conteudo(
    medidos: list[tuple[str, int | None]], contagem: ContagemSentencas, rastro: Rastro
) -> list[tuple[str, int]]:
    com_conteudo = []
    for paragrafo, n in medidos:
        if n is not None:
            com_conteudo.append((paragrafo, n))
        else:
            contagem.sem_conteudo += 1
            rastro.excluir(paragrafo.strip(), 0, SEM_CONTEUDO)
    return com_conteudo


# Modo com segmentação: cada texto passa por ``segmentar_texto`` com o
# sentencizer do seu idioma. ``foi_segmentado=True``.
#
# Parágrafo de uma palavra fica: o critério de validade de um segmento é
# ter termo do vocabulário da análise, e esse corte é do vectorize
# (count), que o conta e o mostra. O antigo descarte de parágrafos
# com < 2 palavras contava palavras do texto BRUTO e só valia no modo
# parágrafo sem janela; os outros modos já deixavam passar.
#
# ``n_paragrafos`` conta as unidades intermediárias — o que existe DEPOIS
# do split em parágrafos e ANTES da janela deslizante — porque a Etapa 02
# mostra esse número ao lado do próprio controle de segmentação por
# parágrafo (``n_segmentos`` só reflete o resultado dos dois critérios
# combinados). Fica em 0 quando o usuário não pediu segmentação por
# parágrafo, caso em que ``paragrafos`` é o texto inteiro e não haveria
# parágrafo algum a reportar.
def _segmentar_com_janelas(corpus) -> None:
    kw = parametros_efetivos(corpus.kwargs_processar_texto)
    segmentos, metadados_ids, n_paragrafos, contagem, maiores, excluidos = _segmentar_textos(corpus, kw)
    corpus.trechos_excluidos = _tabela_de_trechos(excluidos)
    corpus.metadados_ids = metadados_ids
    df_segmentado = pd.DataFrame({"Índice": metadados_ids, "Texto": segmentos})
    df_segmentado["Texto"] = df_segmentado["Texto"].astype(str)
    df_segmentado = df_segmentado.dropna(subset=["Texto"])
    corpus.df_segmentado = df_segmentado
    if not os.path.exists(corpus.output_folder):
        os.makedirs(corpus.output_folder)
    corpus.bruto = df_segmentado["Texto"]
    corpus.foi_segmentado = True
    corpus.n_paragrafos = n_paragrafos if kw["segmentar_paragrafos"] else 0
    janela = kw["aplicar_janela_deslizante"]
    corpus.contagem_sentencas = contagem.totais()
    corpus.distribuicao_segmentacao = _distribuicao(
        contagem.tamanhos_documentos, contagem if janela else None, maiores
    )


# Segmenta cada texto com o sentencizer do seu idioma. Devolve os
# documentos, o texto de origem de cada um, os parágrafos, a contagem do
# ajuste, a distribuição da maior sentença de cada texto e os trechos
# excluídos como ``(índice do texto, TrechoExcluido)``.
def _segmentar_textos(corpus, kw: dict):
    lista_linguas_textos_df = corpus.lista_linguas_textos_df
    nlp_padrao, nlp_mapper = _carregar_sentencizers(corpus)
    nlp_sem_coluna = _sentencizer_sem_coluna(corpus, nlp_padrao, nlp_mapper)
    segmentos, metadados_ids, n_paragrafos, excluidos = [], [], 0, []
    contagem, maiores = ContagemSentencas(), Counter()
    for i, texto in enumerate(corpus.textos_df):
        if not texto:
            continue
        if lista_linguas_textos_df:
            nlp = nlp_mapper.get(lista_linguas_textos_df[i], nlp_padrao)
        else:
            nlp = nlp_sem_coluna
        rastro = Rastro()
        do_texto, n, do_texto_contagem = segmentar_texto(texto, nlp, kw, rastro)
        segmentos.extend(do_texto)
        metadados_ids.extend([i] * len(do_texto))
        n_paragrafos += n
        contagem.somar(do_texto_contagem)
        excluidos.extend((i, e) for e in rastro.excluidos)
        if do_texto_contagem.tamanhos:
            maiores[max(do_texto_contagem.tamanhos)] += 1
    return segmentos, metadados_ids, n_paragrafos, contagem, maiores, excluidos


# Distribuições em ocorrências para o histograma da Etapa 02, como
# ``{"ocorrências": quantos}`` (chave em texto, para gravar em JSON).
# ``sentencas`` (antes do ajuste), ``sentencas_ajustadas`` (o que a janela
# recebeu) e ``maior_sentenca_por_texto`` só existem com a janela, que é
# quem passa pelo sentencizer. ``tamanhos_documentos`` já vem contado de
# quem montou os documentos, que os mediu ao montar.
def _distribuicao(
    tamanhos_documentos: Counter, contagem: ContagemSentencas | None = None, maiores=None
) -> dict:
    distribuicao = {"documentos": _em_texto(tamanhos_documentos)}
    if contagem is not None:
        distribuicao["sentencas"] = _em_texto(contagem.tamanhos)
        distribuicao["sentencas_ajustadas"] = _em_texto(contagem.tamanhos_ajustados)
        distribuicao["maior_sentenca_por_texto"] = _em_texto(maiores)
    return distribuicao


# Contagem com as chaves em texto, em ordem crescente.
def _em_texto(contagem: Counter) -> dict[str, int]:
    return {str(k): v for k, v in sorted(contagem.items())}


# Despacha entre o modo sem segmentação (cada texto vira uma linha) e o
# modo com segmentação (parágrafos / janela deslizante).
def segmentar_janelas(corpus):
    corpus.contagem_limpeza = contar_limpeza(corpus.textos_df, corpus.kwargs_processar_texto)
    if (
        not corpus.kwargs_processar_texto["segmentar_paragrafos"]
        and not corpus.kwargs_processar_texto["aplicar_janela_deslizante"]
    ):
        _segmentar_documentos_unicos(corpus)
    else:
        _segmentar_com_janelas(corpus)
