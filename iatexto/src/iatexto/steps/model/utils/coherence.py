from __future__ import annotations
from collections.abc import Callable
from itertools import combinations
from gensim.corpora.dictionary import Dictionary
from gensim.models.coherencemodel import CoherenceModel
from iatexto.i18n import coded, coded_message
from iatexto.topic_display import numero_de_exibicao

# Coerência dos tópicos, inspirada no OCTIS
# (https://github.com/MIND-Lab/OCTIS).
#
# Uma rodada avalia UMA fonte de vocabulário sob UMA métrica: o custo
# cresce com o número de tokens do corpus (medido: ~6s por métrica num
# corpus de 1,2 mi de tokens, ~21s em 3,6 mi).
#
# Duas decisões de cálculo:
#
# - **Sem ``corpus=``**: os índices de coluna do ``CountVectorizer`` não
#   são os ids do ``Dictionary`` do gensim, e o ``utils.is_corpus`` dele
#   rejeita a matriz esparsa do sklearn. O argumento é omitido, e o gensim
#   constrói o corpus a partir de ``texts``.
# - **``top_n`` efetivo em vez de recusa**: quando o menor tópico tem
#   menos palavras que o pedido, o ``top_n`` é rebaixado para o que todos
#   os tópicos conseguem sustentar, com aviso — todos seguem comparáveis
#   entre si.

# Mínimo de palavras que um tópico precisa ter para ser avaliado, e
# mínimo do ``top_n`` pela mesma razão: a coerência mede coocorrência
# entre PARES de palavras. Com uma palavra só não se forma par nenhum, o
# gensim devolve NaN para o tópico e o NaN contamina a média do modelo
# inteiro.
MIN_PALAVRAS = 2

# Janelas deslizantes padrão do gensim (``u_mass`` não usa janela).
JANELAS_PADRAO: dict[str, int | None] = {
    "c_v": 110,
    "c_uci": 10,
    "c_npmi": 10,
    "u_mass": None,
}

METRICAS = tuple(JANELAS_PADRAO)

# Atributo de ``ModelagemTopicos`` que guarda cada vocabulário de tópico
# do IATexto, na ordem do app. O c-TF-IDF do BERTopic (``topicos_bertopic``)
# não entra: a coerência e os rótulos comparam só os vocabulários do
# IATexto, e quem quiser medi-lo exporta as listas e as importa como
# tópicos externos.
FONTES: dict[str, str] = {
    "ntfidf": "topicos_iatexto",
    "nsimi": "topicos_similaridades",
    "chi2": "topicos_chi2",
}

# Rótulo de exibição de cada fonte.
ROTULOS_FONTES: dict[str, str] = {
    "ntfidf": "N-TF-IDF",
    "nsimi": "N-Simi",
    "chi2": "χ²",
}


# Corpus processado como listas de tokens, no formato que o gensim
# espera (``doc.split()`` sobre ``corpus.processado``):
# o pré-processamento já entregou os textos tokenizados por espaço.
def tokenizar_corpus(processado) -> list[list[str]]:
    return [str(doc).split() for doc in processado]


# Vocabulário de cada tópico como lista de palavras, pronto para o
# gensim. Devolve também o ``top_n`` efetivamente aplicado e os avisos
# que a tela precisa mostrar.
#
# A chave ``-1`` (outliers) fica de fora: não é um tópico, é o resto.
#
# Tópicos com menos de ``MIN_PALAVRAS`` — possível em χ², onde um tópico
# pode ter uma única palavra significativa, e mais provável em corpus
# multilíngue, onde as significativas se repartem entre os idiomas — saem
# da avaliação e entram no aviso. Rebaixar o ``top_n`` até caber neles
# degeneraria a rodada inteira: com top n 1, TODOS os tópicos sairiam
# NaN, inclusive os que têm dez palavras.
#
# ``exibir`` formata o número do tópico no aviso: o índice interno ganha
# a numeração de quem lê; o número de um conjunto externo já é o dele.
def listas_de_topicos(
    topicos: dict, top_n: int, exibir: Callable[[int], int] = numero_de_exibicao
) -> tuple[list[list[str]], list[int], int, list[dict]]:
    if top_n < MIN_PALAVRAS:
        raise coded(ValueError, "coherenceTopNTooSmall", min=MIN_PALAVRAS)
    avisos: list[dict] = []
    numeros = sorted(n for n in topicos if n != -1)
    vocabularios = {n: [str(p) for p, _ in topicos[n] if str(p)] for n in numeros}

    curtos = [n for n in numeros if len(vocabularios[n]) < MIN_PALAVRAS]
    if curtos:
        avisos.append(
            coded_message(
                "coherenceShortTopics",
                count=len(curtos),
                min=MIN_PALAVRAS,
                topics=", ".join(str(exibir(n)) for n in curtos),
            )
        )
    numeros = [n for n in numeros if len(vocabularios[n]) >= MIN_PALAVRAS]
    if not numeros:
        raise coded(ValueError, "coherenceNoTopicWithMinWords", min=MIN_PALAVRAS)

    menor = min(len(vocabularios[n]) for n in numeros)
    top_n_efetivo = min(top_n, menor)
    if top_n_efetivo < top_n:
        avisos.append(coded_message("coherenceTopNLowered", requested=top_n, effective=top_n_efetivo))
    return [vocabularios[n][:top_n_efetivo] for n in numeros], numeros, top_n_efetivo, avisos


# Janela de contexto que uma métrica vai efetivamente usar.
#
# ``None`` em ``janela`` significa "padrão da métrica". ``u_mass`` conta
# coocorrência no documento inteiro e ignora janela — devolver ``None``
# aqui mantém o registro honesto sobre o que foi usado de fato.
def janela_efetiva(metrica: str, janela: int | None) -> int | None:
    if metrica == "u_mass":
        return None
    return janela if janela else JANELAS_PADRAO[metrica]


# Roda uma métrica de coerência sobre as listas de tópicos.
#
# ``processes=1`` é intencional: o default do gensim
# (``cpu_count() - 1``) dispara multiprocessing, e disparar processos
# filhos de dentro de um worker do FastAPI no Windows é armadilha.
#
# O escore global é a média dos escores por tópico, então pedir os dois
# não custa nada a mais.
def avaliar(
    textos: list[list[str]],
    listas: list[list[str]],
    metrica: str,
    top_n: int,
    janela: int | None = None,
) -> tuple[float, list[float]]:
    if metrica not in JANELAS_PADRAO:
        raise ValueError(f"Métrica de coerência desconhecida: {metrica!r}.")
    modelo = CoherenceModel(
        topics=listas,
        texts=textos,
        dictionary=Dictionary(textos),
        coherence=metrica,
        topn=top_n,
        window_size=janela_efetiva(metrica, janela),
        processes=1,
    )
    por_topico = [float(v) for v in modelo.get_coherence_per_topic()]
    return float(modelo.get_coherence()), por_topico


# Diversidade de tópicos (Dieng, Ruiz e Blei, 2020, *Topic Modeling in
# Embedding Spaces*): proporção de termos distintos entre os ``top_n``
# primeiros de todos os tópicos. Mesma conta do ``TopicDiversity`` do
# OCTIS, reimplementada para não trazer a dependência. Vai de 0 (todos os
# tópicos repetem os mesmos termos) a 1 (nenhum termo se repete). Recebe
# as listas de ``listas_de_topicos``, já cortadas no ``top_n`` efetivo, e
# por isso cobre os mesmos tópicos e termos que a coerência da rodada.
def diversidade_de_topicos(listas: list[list[str]], top_n: int) -> float:
    if not listas:
        raise ValueError("Diversidade sem tópicos.")
    distintos = {termo for lista in listas for termo in lista[:top_n]}
    return len(distintos) / (top_n * len(listas))


# Peso ``p`` do RBO no IRBO: o padrão do ``InvertedRBO`` do OCTIS. Com
# 0,9, os 10 primeiros postos levam ~86% do peso.
PESO_RBO = 0.9


# Concordância de duas listas na profundidade ``d``: 2|A∩B| / (|A|+|B|)
# sobre os ``d`` primeiros de cada uma, como no ``rbo.agreement`` do OCTIS
# (sem empates, é a interseção dividida por ``d``).
def _concordancia(a: list[str], b: list[str], d: int) -> float:
    sa, sb = set(a[:d]), set(b[:d])
    return 2 * len(sa & sb) / (len(sa) + len(sb)) if sa or sb else 0.0


# Interseção na profundidade ``d``, escalada como no ``rbo.overlap`` do
# OCTIS: concordância × min(d, |a|, |b|).
def _sobreposicao(a: list[str], b: list[str], d: int) -> float:
    return _concordancia(a, b, d) * min(d, len(a), len(b))


# RBO extrapolado (Webber, Moffat e Zobel, 2010, eq. 32; ``rbo_ext`` do
# OCTIS, que é o que o ``InvertedRBO`` usa — o ``[2]`` da tupla). Vale 1
# para listas idênticas e 0 para listas sem nada em comum.
def _rbo_ext(a: list[str], b: list[str], p: float) -> float:
    curta, longa = sorted((a, b), key=len)
    s, lg = len(curta), len(longa)
    if s == 0:
        return 0.0
    x_l, x_s = _sobreposicao(a, b, lg), _sobreposicao(a, b, s)
    soma1 = sum(p**d * _concordancia(a, b, d) for d in range(1, lg + 1))
    soma2 = sum(p**d * x_s * (d - s) / s / d for d in range(s + 1, lg + 1))
    return (1 - p) / p * (soma1 + soma2) + p**lg * ((x_l - x_s) / lg + x_s / s)


# IRBO, o Inverted Rank-Biased Overlap (Bianchi et al., 2021; o
# ``InvertedRBO`` do OCTIS, reimplementado sem a dependência): 1 menos a
# média do RBO extrapolado sobre todos os pares de tópicos, nos ``top_n``
# primeiros termos e com ``p = 0,9``. Ao contrário da TD, pesa a posição:
# dois tópicos que compartilham o primeiro termo se parecem mais do que
# dois que compartilham o décimo. Vai de 0 (tópicos idênticos) a 1 (nada
# em comum). Com menos de dois tópicos não há par: ``None``.
def irbo_de_topicos(listas: list[list[str]], top_n: int, p: float = PESO_RBO) -> float | None:
    if len(listas) < 2:
        return None
    valores = [_rbo_ext(a[:top_n], b[:top_n], p) for a, b in combinations(listas, 2)]
    return 1 - sum(valores) / len(valores)


__all__ = [
    "FONTES",
    "JANELAS_PADRAO",
    "METRICAS",
    "MIN_PALAVRAS",
    "ROTULOS_FONTES",
    "avaliar",
    "diversidade_de_topicos",
    "irbo_de_topicos",
    "janela_efetiva",
    "listas_de_topicos",
    "tokenizar_corpus",
]
