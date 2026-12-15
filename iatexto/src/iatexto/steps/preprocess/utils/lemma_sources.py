from __future__ import annotations
import json
import re
from functools import lru_cache
from importlib.resources import files
from pathlib import Path
from iatexto.termos import NAO_PALAVRA_NEM_ESPACO, minusculas

# Registry das fontes de lematização.
#
# Três fontes, e **só uma vale por execução** — diferente das stopwords, que
# unem as fontes marcadas. Unir dicionários de lema não significaria nada:
# dois deles discordariam sobre o lema do mesmo token, e não há critério de
# desempate que não seja arbitrário.
#
# - ``iramuteq``  — dicts do IRaMuTeQ 0.8a7 em ``utils/lemma_dicts/`` (GPL), 11
#                   idiomas
#                   (versão e sha256 dos léxicos em ``iramuteq_manifesto.json``).
# - ``simplemma`` — pacote ``simplemma`` (MIT), 50 idiomas ISO 639-1.
# - ``outro``     — dicionário do próprio usuário, enviado no projeto.
#
# A fonte embarcada leva o nome de quem a produziu, e não o do app: os
# dicionários são do IRaMuTeQ (GPL-2.0), apenas redistribuídos aqui. A
# chave antiga ``iatexto`` segue aceita na leitura — ver
# ``normalizar_fonte_lema``.
#
# O default é ``iramuteq``: nos idiomas que cobre ele é mais preciso que o
# simplemma (que lematiza "melhores" como "melhorar", tratando o adjetivo
# como verbo) e ocupa cerca de um quinto da memória — 143 mil entradas /
# ~19 MB contra 927 mil / ~86 MB em português. Quando a fonte escolhida não
# cobre o idioma, **não há fallback silencioso**: a lematização é desligada e
# a interface diz qual fonte teria dicionário, para o usuário trocar.
#
# Sobre memória: restringir os idiomas empacotados não ajudaria, porque os
# dados do simplemma são lidos por idioma, sob demanda — idioma que não se usa
# já não custa RAM alguma. O custo também é transitório, já que
# ``pre_processador_texto`` não é output do stage.

_LEMMA_DICTS_RESOURCES = files("iatexto.steps.preprocess.utils") / "lemma_dicts"

# Ordem canônica, usada na UI. Só as fontes EMBARCADAS: o dicionário do
# usuário não é uma terceira fonte, e sim um overlay sobre a escolhida: ver ``carregar_lematizador``.
FONTES_LEMA: tuple[str, ...] = ("iramuteq", "simplemma")

# Fonte do projeto quando o usuário não escolhe.
FONTE_LEMA_PADRAO: str = "iramuteq"


# Chaves gravadas em projetos anteriores. ``iatexto`` é de antes da correção
# de crédito, quando a fonte do IRaMuTeQ levava o nome do app. ``outro`` é de
# quando o dicionário do usuário era uma fonte que SUBSTITUÍA a embarcada;
# hoje ele complementa qualquer uma, então a escolha volta ao default e o
# dicionário do projeto segue valendo — as formas que o usuário escreveu
# continuam ganhando, e as que ele não escreveu passam a ser lematizadas em
# vez de ficarem intactas.
_ALIAS_LEGADO = {"iatexto": "iramuteq", "outro": FONTE_LEMA_PADRAO}


# Nome canônico da fonte, traduzindo as chaves equivalentes.
def normalizar_fonte_lema(fonte: str | None) -> str | None:
    return _ALIAS_LEGADO.get(fonte, fonte)


# Idiomas com dict do IRaMuTeQ, descobertos pelos arquivos no pacote.
@lru_cache(maxsize=1)
def _linguas_iramuteq() -> frozenset[str]:
    sufixo = "_dict.json"
    return frozenset(
        recurso.name[: -len(sufixo)]
        for recurso in _LEMMA_DICTS_RESOURCES.iterdir()
        if recurso.name.endswith(sufixo)
    )


# Idiomas do simplemma, restritos a ISO 639-1 (descarta ast/enm/grc/hbs, que
# a coluna linguística não aceitaria). Vazio se o pacote não estiver presente.
@lru_cache(maxsize=1)
def _linguas_simplemma() -> frozenset[str]:
    try:
        from simplemma.strategies.dictionaries.dictionary_factory import SUPPORTED_LANGUAGES
    except Exception:
        return frozenset()
    return frozenset(lg for lg in SUPPORTED_LANGUAGES if len(lg) == 2)


def _lematizador_iramuteq(lingua: str, caminho_usuario: str | None):
    recurso = _LEMMA_DICTS_RESOURCES / f"{lingua}_dict.json"
    if not recurso.is_file():
        return None
    return json.loads(recurso.read_text(encoding="utf-8"))


# Dicionário do simplemma para o idioma. ``cache_max_size=1`` em vez do
# default 8: a fábrica guarda os dicionários carregados, e reter oito deles
# custaria centenas de MB num corpus multilíngue. O objeto devolvido expõe
# ``get(chave, default)`` com a mesma semântica de um ``dict``, que é tudo
# que ``PreProcessadorTexto.lematizar`` consome.
def _lematizador_simplemma(lingua: str, caminho_usuario: str | None):
    if lingua not in _linguas_simplemma():
        return None
    try:
        from simplemma.strategies.dictionaries import DefaultDictionaryFactory

        return DefaultDictionaryFactory(cache_max_size=1).get_dictionary(lingua)
    except Exception:
        return None


# O arquivo do usuário inteiro, no formato ``{lingua: {forma: lema}}``.
#
# Aceita também a forma PLANA ``{forma: lema}`` dos projetos anteriores, em
# que o dicionário era único e valia para qualquer idioma. Ela é convertida
# na leitura para a chave ``*``, que ``lemas_do_usuario`` serve a todos os
# idiomas — assim um projeto salvo antes continua se comportando igual sem
# precisar de migração em disco.
def ler_dicionario_usuario(caminho_usuario: str | None) -> dict[str, dict[str, str]]:
    if not caminho_usuario:
        return {}
    arquivo = Path(caminho_usuario)
    if not arquivo.is_file():
        return {}
    try:
        dados = json.loads(arquivo.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(dados, dict) or not dados:
        return {}
    if all(isinstance(valor, dict) for valor in dados.values()):
        return dados
    return {"*": dados}


# Entradas do usuário que valem para este idioma: as da própria língua mais
# as do dicionário plano, sem idioma.
def lemas_do_usuario(lingua: str, caminho_usuario: str | None) -> dict[str, str]:
    por_lingua = ler_dicionario_usuario(caminho_usuario)
    return {**por_lingua.get("*", {}), **por_lingua.get(lingua, {})}


_CARREGADORES = {
    "iramuteq": _lematizador_iramuteq,
    "simplemma": _lematizador_simplemma,
}


# Dicionário de lemas com as correções do usuário por cima.
#
# O dicionário do usuário complementa a fonte embarcada, sem substituí-la:
# dá para corrigir vinte palavras do IRaMuTeQ sem perder as outras 143 mil
# entradas. Isso não fere a regra de fonte única — o overlay não é uma segunda fonte
# concorrente, é uma correção do projeto, e por isso não há empate a
# desempatar: o que o usuário escreveu ganha, sempre.
#
# Expõe só ``get(chave, default)``, que é tudo que
# ``PreProcessadorTexto.lematizar`` consome. Não copia a base — ela pode ter
# centenas de milhares de entradas.
class LemasComOverlay:
    def __init__(self, base, overlay) -> None:
        self._base = base
        self._overlay = overlay

    def get(self, chave, default=None):
        if chave in self._overlay:
            return self._overlay[chave]
        return self._base.get(chave, default) if self._base is not None else default

    # Só a fonte embarcada, sem as correções por cima. ``None`` quando o
    # overlay é o único dicionário (idioma que a fonte não cobre).
    @property
    def fonte(self):
        return self._base


# O dicionário da FONTE dentro de um lematizador, seja ele o overlay ou a
# fonte crua. É o que responde "o que a fonte faria com esta forma" sem
# carregar o dicionário uma segunda vez — a Etapa 03 precisa disso para
# mostrar o lema atual ao lado do que o usuário está prestes a escrever.
def lemas_da_fonte(lematizador):
    return lematizador.fonte if isinstance(lematizador, LemasComOverlay) else lematizador


# O lema que o dicionário dá para ``chave`` (já em caixa baixa), como termo.
#
# Duas leituras. Com ``capitalizada`` (só o simplemma), sem resultado em
# caixa baixa tenta a forma capitalizada, como o próprio simplemma faz: o
# dicionário alemão grava os substantivos com maiúscula ("Häuser → Haus"), e
# só a busca minúscula nunca os achava. Nos léxicos do IRaMuTeQ a maiúscula
# da chave quer dizer "só escrita assim", e o IRaMuTeQ procura em caixa
# baixa: a busca capitalizada levaria a preposição romena "cu" ao símbolo
# químico "Cu → cupru".
#
# E o lema vira termo (``_lema_como_termo``): os dicionários do IRaMuTeQ
# trazem rótulos que não são uma palavra só. No IRaMuTeQ o lema é um rótulo
# opaco, uma unidade: ``accaniamo → accanare|accanirsi`` agrupa as formas
# ambíguas entre os dois verbos, sem escolher um.
def lema_da_fonte(lematizador, chave: str, capitalizada: bool = False) -> str | None:
    lema = lematizador.get(chave)
    if lema is None and capitalizada and chave[:1].islower():
        lema = lematizador.get(chave.capitalize())
    return _lema_como_termo(lema)


# Um rótulo de lema como termo único, ou ``None`` para não reduzir.
#
# Rótulo com espaço é expressão ("airways → british airways", "aecid →
# Agencia Española de…"), e o IATexto não usa expressões: a forma fica. O
# ponto final de abreviatura sai ("ap." → "ap"). Os demais separadores
# (``|`` das alternativas, ``-``, ``/``, ``+``) viram ``_``, para o rótulo
# continuar uma unidade: ``accanare_accanirsi``. Antes o ``|`` partia o
# lema em dois termos no corpus de um idioma só (cada forma contava duas
# vezes) e virava a primeira alternativa no multilíngue. O lema sai em
# caixa baixa: alguns rótulos vêm capitalizados ("Alpes", "Achilleus"), e a
# caixa da forma é reaplicada depois por quem chama.
def _lema_como_termo(lema) -> str | None:
    if lema is None:
        return None
    lema = str(lema).strip().rstrip(".")
    if not lema or any(c.isspace() for c in lema):
        return None
    return minusculas(_SEPARADORES.sub("_", lema)).strip("_") or None


_SEPARADORES = re.compile(NAO_PALAVRA_NEM_ESPACO + "+")


@lru_cache(maxsize=1)
def _cobertura() -> dict[str, frozenset[str]]:
    return {"iramuteq": _linguas_iramuteq(), "simplemma": _linguas_simplemma()}


# Fontes embarcadas que têm dicionário para este idioma. O dicionário do
# usuário fica de fora porque sua disponibilidade é por projeto (depende de
# ele ter escrito entradas), não por idioma — quem sabe disso é a API.
def fontes_lema_da_lingua(lingua: str) -> list[str]:
    cobertura = _cobertura()
    return [fonte for fonte in FONTES_LEMA if lingua in cobertura[fonte]]


# Idiomas lematizáveis pela ``fonte`` pedida (por qualquer uma, se omitida).
def linguas_com_lematizacao(fonte: str | None = None) -> frozenset[str]:
    cobertura = _cobertura()
    escolhida = normalizar_fonte_lema(fonte)
    if escolhida in cobertura:
        return cobertura[escolhida]
    return frozenset(cobertura["iramuteq"] | cobertura["simplemma"])


# Dicionário de lemas da ``fonte`` escolhida, com as correções do projeto por
# cima. ``None`` quando não há nem uma nem outra para o idioma — o caller
# então não lematiza, e a interface explica por quê.
#
# Um idioma que a fonte embarcada não cobre passa a ser lematizável se o
# usuário escreveu entradas para ele: o overlay sozinho já é um dicionário.
def carregar_lematizador(lingua: str, fonte: str | None = None, caminho_usuario: str | None = None):
    pedida = normalizar_fonte_lema(fonte)
    escolhida = pedida if pedida in _CARREGADORES else FONTE_LEMA_PADRAO
    base = _CARREGADORES[escolhida](lingua, caminho_usuario) if lingua else None
    overlay = lemas_do_usuario(lingua, caminho_usuario)
    if not overlay:
        return base
    return LemasComOverlay(base, overlay)


# Formas cujo lema diverge entre os idiomas em que ELAS DE FATO OCORREM.
#
# Só é ambígua a forma que aparece em texto de mais de um idioma e recebe
# lemas diferentes neles. Restringir aos idiomas de ocorrência é o que torna
# a lista utilizável: comparar os dicionários inteiros acusaria ``usuários``
# (o dict francês não conhece a palavra, logo "diverge"), quando na verdade
# ela só aparece em texto português e não há conflito nenhum. Sem esse
# recorte a lista salta de dezenas para centenas de formas, e "ignorar as
# divergências" desligaria a lematização de quase todos os plurais.
#
# A comparação é do TOKEN EFETIVO, não do lema. Os mappers por idioma já
# embutem a cadeia inteira — lema, stopword e stem —, e comparar só os
# dicionários de lema erraria nos dois sentidos quando a stemização está
# ligada: falso positivo quando os lemas divergem mas os stems convergem, e
# falso negativo quando os lemas concordam e os dois Snowball produzem raízes
# diferentes. Este segundo caso é o pior, porque unificar o lema não o
# resolveria: o stemmer roda depois e desfaria a unificação.
#
# Token vazio significa "stopword neste idioma" e fica FORA da comparação: a
# marcação já roteia pelo idioma do documento, então divergência de stopword
# não precisa de decisão do usuário. Sem essa exclusão, toda palavra
# funcional de um idioma só entraria na lista como falso empate.
#
# Recebe ``{lingua: {forma: token}}`` e devolve ``{forma: {lingua: token}}``,
# só com as formas em conflito e só com os idiomas de token não-vazio.
def formas_divergentes(mappers_por_lingua) -> dict[str, dict[str, str]]:
    tokens_da_forma: dict[str, dict[str, str]] = {}
    for lingua, mapper in mappers_por_lingua.items():
        for forma, token in mapper.items():
            if token:
                tokens_da_forma.setdefault(forma, {})[lingua] = token
    return {
        forma: tokens
        for forma, tokens in tokens_da_forma.items()
        if len(tokens) > 1 and len(set(tokens.values())) > 1
    }


# Aplica a política de unificação aos mappers por idioma, in-place.
#
# ``escolhas`` guarda só os DESVIOS do default: forma ausente significa
# "desconsiderar a divergência", que é não reduzir a forma em idioma algum —
# assim os mappers concordam sobre ela e o mapper global para de contradizer
# o texto processado. Forma presente significa "unificar neste token".
#
# Uma escolha que não está entre os tokens observados cai de volta no
# default. É o que protege contra escolha velha: mudar a fonte de lemas ou
# ligar a stemização muda os tokens candidatos, e uma escolha gravada antes
# passaria a apontar para um token que nenhum idioma produz mais.
#
# ``forma_padrao`` leva a forma ao espaço do termo final no default: com a
# remoção de acentos ligada, a forma crua deixava ``populações`` acentuado
# num vocabulário sem acento. É identidade quando nada se aplica.
def aplicar_escolhas(mappers_por_lingua, divergentes, escolhas, forma_padrao=None) -> None:
    for forma, tokens in divergentes.items():
        alvo = (escolhas or {}).get(forma)
        if alvo not in set(tokens.values()):
            alvo = forma_padrao(forma) if forma_padrao else forma
        for lingua in tokens:
            mappers_por_lingua[lingua][forma] = alvo


__all__ = [
    "FONTES_LEMA",
    "FONTE_LEMA_PADRAO",
    "LemasComOverlay",
    "aplicar_escolhas",
    "carregar_lematizador",
    "fontes_lema_da_lingua",
    "formas_divergentes",
    "lema_da_fonte",
    "lemas_da_fonte",
    "lemas_do_usuario",
    "ler_dicionario_usuario",
    "linguas_com_lematizacao",
    "normalizar_fonte_lema",
]
