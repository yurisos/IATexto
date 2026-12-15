from __future__ import annotations
import re
from iatexto.termos import MARCAS, padrao_emoji_texto

# Substep 2b — Aplica cleanups opt-in via regex em ``corpus.bruto`` in-place.
#
# Flags controladas por ``kwargs_processar_texto``:
#   remover_underlines, remover_links, remover_hashtags, remover_referencias.
#
# A tabela de padrões é pública porque a limpeza precisa ser reproduzível
# fora daqui: o ``bruto`` que chega às etapas seguintes é o de ANTES desta
# limpeza (ela reatribui ``corpus.bruto`` dentro do stage, e ``bruto`` é
# entrada do PreprocessStage, não saída dele), de propósito — os modais de
# texto exibem o original, com underscores e links à vista. Quem precisa
# CONTAR sobre o mesmo texto que o pipeline processou, ou entregá-lo ao
# encoder da Etapa 05, tem de aplicar estes mesmos padrões, e importá-los
# daqui é o que impede as leituras de divergirem com o tempo.
#
# A ORDEM da tabela é a de aplicação e importa: o underline sai por último.
# Trocado por espaço antes, ele partiria ``@joao_silva``, ``#saude_publica`` e
# ``https://x.com/a_b`` ao meio, e a limpeza deixaria ``silva``, ``publica``
# e ``b`` para trás.
#
# Os padrões:
#   - link: ``http(s)://`` ou ``www.`` em qualquer caixa, sem levar a
#     pontuação que fecha a frase ou o parêntese depois dele;
#   - #hashtag: ``#`` no início de palavra seguido de ao menos uma letra —
#     ``C#``, ``item #1`` e a entidade ``&#39;`` ficam;
#   - @citação: ``@`` no início de palavra, com pontos internos
#     (``@joao.silva``), e o e-mail INTEIRO (``fulano@gmail.com``). O e-mail
#     é tratado como citação, não como link: os dois identificam uma pessoa,
#     são dado pessoal e não dizem nada sobre o tema. Sem o padrão próprio,
#     o ``@`` do meio era lido como início de citação e ``fulano`` ficava;
#   - emoji: sai quando "Emojis como conteúdo" está DESLIGADA (a chave
#     ``remover_emojis`` é derivada de ``emojis_como_conteudo``, ver
#     ``flag_de_limpeza_ativa``). Vira espaço, para não colar as palavras vizinhas
#     (``isso🙆ok``). Fica antes do underline, como os demais.

_FECHO_DE_LINK = r"""[.,;:!?)\]}"'»]*(?:\s|$)"""
_EMAIL = rf"[\w{MARCAS}.+-]+@[\w{MARCAS}-]+(?:\.[\w{MARCAS}-]+)+"
_W = rf"[\w{MARCAS}]"
_PERFIL = rf"(?<!{_W})@{_W}+(?:\.{_W}+)*"

PADROES_LIMPEZA: dict[str, tuple[str, str]] = {
    "remover_links": (rf"(?i)\b(?:https?://|www\.)\S+?(?={_FECHO_DE_LINK})", ""),
    "remover_hashtags": (rf"(?<!{_W})#{_W}*[^\W\d_]{_W}*", ""),
    "remover_referencias": (rf"{_EMAIL}|{_PERFIL}", ""),
    "remover_emojis": (padrao_emoji_texto(), " "),
    "remover_underlines": (r"_", " "),
}


# Se a limpeza ``chave`` está ligada. A dos emojis é o inverso da opção
# "Emojis como conteúdo", e por isso vale também quando a chave falta.
def flag_de_limpeza_ativa(kwargs_processar_texto, chave: str) -> bool:
    if chave == "remover_emojis":
        return not kwargs_processar_texto.get("emojis_como_conteudo", False)
    return bool(kwargs_processar_texto.get(chave, False))


# Os padrões que as flags desta execução ativam, já compilados.
def padroes_ativos(kwargs_processar_texto) -> list[tuple[re.Pattern, str]]:
    return [
        (_padrao_da_limpeza(chave), substituto)
        for chave, (_, substituto) in PADROES_LIMPEZA.items()
        if flag_de_limpeza_ativa(kwargs_processar_texto, chave)
    ]


# Caractere sem o qual o padrão da limpeza não casa. Testá-lo com ``in``
# antes do regex poupa a varredura na maioria dos trechos, que não têm ``@``
# nem ``#``: o padrão de e-mail recomeça em cada posição de cada palavra e
# era a parte mais cara da Etapa 02, que mede cada sentença sobre o texto
# limpo. Links e emojis não têm um caractere obrigatório só.
_GATILHOS = {"remover_hashtags": "#", "remover_referencias": "@", "remover_underlines": "_"}

_COM_GATILHO: dict[str, _ComGatilho] = {}


# O padrão compilado de ``chave``, embrulhado no seu gatilho quando há um.
# A mesma instância a cada chamada, para ``Medida`` continuar comparável.
def _padrao_da_limpeza(chave: str):
    padrao = _compilado(PADROES_LIMPEZA[chave][0])
    gatilho = _GATILHOS.get(chave)
    if gatilho is None:
        return padrao
    if chave not in _COM_GATILHO:
        _COM_GATILHO[chave] = _ComGatilho(padrao, gatilho)
    return _COM_GATILHO[chave]


# Um ``re.Pattern`` que só roda quando o trecho tem o caractere ``gatilho``.
# Sem ele, devolve o que o regex devolveria sem casamento. Expõe só o que os
# consumidores da limpeza usam do padrão.
class _ComGatilho:
    __slots__ = ("_gatilho", "_padrao")

    def __init__(self, padrao: re.Pattern, gatilho: str) -> None:
        self._padrao = padrao
        self._gatilho = gatilho

    # O texto do padrão, como em ``re.Pattern.pattern``.
    @property
    def pattern(self) -> str:
        return self._padrao.pattern

    # ``re.Pattern.sub``, pulado quando o gatilho falta.
    def sub(self, substituto, texto: str) -> str:
        return self._padrao.sub(substituto, texto) if self._gatilho in texto else texto

    # ``re.Pattern.findall``, pulado quando o gatilho falta.
    def findall(self, texto: str) -> list:
        return self._padrao.findall(texto) if self._gatilho in texto else []

    # ``re.Pattern.finditer``, pulado quando o gatilho falta.
    def finditer(self, texto: str):
        return self._padrao.finditer(texto) if self._gatilho in texto else iter(())


# Cache da compilação: o padrão de emoji tem centenas de faixas, e o ``re``
# só guarda poucos padrões no próprio cache.
_COMPILADOS: dict[str, re.Pattern] = {}


def _compilado(padrao: str) -> re.Pattern:
    if padrao not in _COMPILADOS:
        _COMPILADOS[padrao] = re.compile(padrao)
    return _COMPILADOS[padrao]


# Quantas ocorrências cada limpeza ativa tira de ``textos`` (S1), na ordem
# de aplicação. O e-mail sai contado à parte das @citações de perfil.
def contar_limpeza(textos, kwargs_processar_texto) -> dict[str, int]:
    contagens: dict[str, int] = {}
    ativos = [
        (chave, _padrao_da_limpeza(chave), substituto)
        for chave, (_, substituto) in PADROES_LIMPEZA.items()
        if flag_de_limpeza_ativa(kwargs_processar_texto, chave) and chave != "remover_underlines"
    ]
    if not ativos:
        return contagens
    email = _compilado(_EMAIL)
    for texto in textos:
        texto = str(texto)
        for chave, padrao, substituto in ativos:
            achados = padrao.findall(texto)
            if not achados:
                continue
            texto = padrao.sub(substituto, texto)
            if chave == "remover_referencias":
                emails = [a for a in achados if email.fullmatch(a)]
                _somar(contagens, "emails", len(emails))
                achados = [a for a in achados if not email.fullmatch(a)]
            _somar(contagens, _NOME_DA_CONTAGEM[chave], len(achados))
    return contagens


# Soma ``n`` à contagem ``nome``; tipo sem ocorrência não entra.
def _somar(contagens: dict[str, int], nome: str, n: int) -> None:
    if n:
        contagens[nome] = contagens.get(nome, 0) + n


_NOME_DA_CONTAGEM = {
    "remover_links": "links",
    "remover_hashtags": "hashtags",
    "remover_referencias": "references",
    "remover_emojis": "emojis",
}


# Um texto com os cleanups ativos aplicados. ``padroes`` vem de
# ``padroes_ativos`` — recebê-lo pronto evita recompilar por documento.
def limpar_texto(texto: str, padroes) -> str:
    for padrao, substituto in padroes:
        texto = padrao.sub(substituto, texto)
    return texto


# Os textos com os cleanups ativos, para quem lê o corpus fora do 2b (o
# encoder da Etapa 05). Sem nada ativo, devolve os textos como vieram.
def limpar_textos(textos, kwargs_processar_texto) -> list[str]:
    padroes = padroes_ativos(kwargs_processar_texto or {})
    if not padroes:
        return list(textos)
    return [limpar_texto(str(texto), padroes) for texto in textos]


# Aplica a limpeza sobre ``corpus.bruto`` (substep 2b).
def preprocessar_corpus_bruto(corpus):
    padroes = padroes_ativos(corpus.kwargs_processar_texto)
    if padroes:
        corpus.bruto = [limpar_texto(texto, padroes) for texto in corpus.bruto]
