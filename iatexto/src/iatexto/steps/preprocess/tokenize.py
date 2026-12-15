from __future__ import annotations
import copy
import re
import unicodedata
from collections import Counter
from functools import lru_cache
from typing import TypedDict
import pandas as pd
from nltk.stem import SnowballStemmer
from iatexto.steps.preprocess.clean_regex import limpar_textos
from iatexto.steps.preprocess.stopwords import (
    aplicar_customizacoes,
    normalizar_lista,
    personalizar_stopwords,
)
from iatexto.steps.preprocess.utils.lemma_sources import (
    aplicar_escolhas,
    carregar_lematizador,
    formas_divergentes,
    lema_da_fonte,
    lemas_da_fonte,
    lemas_do_usuario,
    normalizar_fonte_lema,
)
from iatexto.steps.preprocess.utils.stopword_sources import (
    carregar_stopwords,
    codigo_snowball,
)
from iatexto.termos import (
    NAO_PALAVRA_NEM_ESPACO,
    PADRAO_NUMERO_SOLTO,
    TERMO_COM_SIMBOLO,
    canonizar_forma,
    minusculas,
    opcoes_de_termo,
    padrao_emoji_texto,
    padrao_termo,
    sem_tom_de_pele,
)

# Substep 2d — Processamento token-level (lematização, stemming, filtros).
#
# Pipeline interno:
#   - carrega stopwords por idioma + customizações do usuário (via 2c)
#   - constrói ``PreProcessadorTexto`` (definido aqui) pra esta execução
#   - introspecção: ``tokens_mapper`` (raw→processed) e
#     ``dict_formas_associadas`` (processed→{raw: count})
#   - processa textos → ``corpus.processado``
#
# ``PreProcessadorTexto`` é a helper class por idioma usada por esta
# substep. Vive aqui porque é exclusivamente consumida por este
# arquivo; corpora multilíngues mantêm um mapping ``lang -> instância``.


# As chaves de ``kwargs_processar_texto``, o dict-flag que atravessa a
# Etapa 02 inteira.
#
# Espelha ``PreprocessConfig`` (config/components/preprocess.py): o dict é
# construído a partir dele e depois ``**spread`` aqui, então ele carrega
# também as chaves de segmentação e de limpeza regex, que esta classe não
# consome mas recebe. Não importar o config aqui é de propósito — o import
# fecha um ciclo (``preprocess/__init__`` → orquestrador → config); o
# teste ``test_chaves_batem_com_o_preprocess_config`` prende os dois lados,
# mesmo padrão já usado para os defaults de fonte.
#
# ``total=False`` porque nem toda chamada monta o dict inteiro: o preview
# da Etapa 03 monta só o subconjunto de nível de token. O tipo é anotação
# pura — custo zero em execução — e serve ao editor e ao type-checker; quem
# barra o erro de digitação de fato é o ``_CHAVES_PROCESSAR_TEXTO`` abaixo.
class KwargsProcessarTexto(TypedDict, total=False):
    # Segmentação. Em ``n_segmentos_por_janela`` e ``passos_janela_deslizante``
    # a unidade contada é a SENTENÇA, que aqui é tomada como um tipo de
    # segmento de texto — daí o nome. Não confundir com o segmento que a etapa
    # produz (a unidade de análise), nem com ocorrências: a janela do IATexto
    # não tem tamanho predeterminado em ocorrências, e é isso que a distingue
    # do corte do Alceste.
    segmentar_paragrafos: bool
    aplicar_janela_deslizante: bool
    n_segmentos_por_janela: int
    passos_janela_deslizante: int
    quebra_linha_como_sentenca: bool
    sentencas_curtas: str
    sentencas_longas: str
    ocorrencias_minimas_sentenca: int
    alvo_corte_sentenca: int
    ocorrencias_maximas_sentenca: int
    # Idiomas
    linguas: str
    coluna_lingua: str | None
    # Limpeza regex em bulk
    remover_underlines: bool
    remover_links: bool
    remover_hashtags: bool
    remover_referencias: bool
    emojis_como_conteudo: bool
    remover_numeros: bool
    # Nível de token
    manter_simbolos_internos: bool
    lowercase: bool
    remocao_stopwords: bool
    stopwords_fontes: list[str]
    lematizacao: bool
    lematizacao_fonte: str
    lematizacao_dict_usuario: str | None
    stemizacao: bool
    stemizacao_lingua: str | None
    remocao_acentos: bool
    # Customizações do usuário
    stopwords_adicionadas: list[str]
    stopwords_removidas: list[str]
    lemas_unificados: dict[str, str]


# Chave desconhecida é erro de digitação, e antes desligava um recurso em
# silêncio: ``lematizacao`` é lida com ``.get(..., False)``, então escrever
# ``lemmatizacao`` desligava a lematização sem sinal nenhum. Validar na
# construção transforma isso em erro imediato, no lugar certo.
_CHAVES_PROCESSAR_TEXTO = frozenset(KwargsProcessarTexto.__annotations__)


# A remoção de acentos da Etapa 03, num lugar só: o passo final do
# processador e a comparação com as palavras vazias usam esta mesma função.
#
# Tira só as marcas diacríticas apoiadas em letra LATINA ou GREGA ("ação" →
# "acao", "λόγος" → "λογος"). Era o ``unidecode``, que não remove acento,
# translitera para ASCII: "москва" virava "moskva", "中国人" virava "Zhong
# Guo Ren" (com maiúscula, depois da minusculização) e o árabe "مدرسة",
# "mdrs@". Tirar a marca de qualquer alfabeto também não serve: em russo
# "мой" viraria "мои", outra palavra, e em hindi a marca é parte da letra.
# Letras próprias como ß, æ, ø e ł ficam: não são letra + acento.
def sem_acentos(texto: str) -> str:
    if texto.isascii():
        return texto
    saida = []
    apoio_latino = False
    for caractere in unicodedata.normalize("NFD", texto):
        if unicodedata.combining(caractere):
            if apoio_latino:
                continue
        else:
            apoio_latino = _letra_latina_ou_grega(caractere)
        saida.append(caractere)
    return unicodedata.normalize("NFC", "".join(saida))


# Se o caractere é letra do alfabeto latino ou grego, pelo nome Unicode.
@lru_cache(maxsize=4096)
def _letra_latina_ou_grega(caractere: str) -> bool:
    return unicodedata.name(caractere, "").startswith(("LATIN ", "GREEK "))


# Devolve ``token`` com a caixa da forma que o originou.
#
# A normalização lexical casa por string EM CAIXA BAIXA: os dicionários de
# lema e o overlay do usuário são gravados assim, e o Snowball minusculiza o
# que reduz. Sem reaplicar a caixa, com a MINUSCULIZAÇÃO DESLIGADA a mesma
# palavra saía com dois tokens conforme a posição na frase — ``Maconheiros``
# escapava do dicionário e ``maconheiros`` não, e com o stemmer ligado uma
# virava ``maconheir`` e a outra ``maconheiro``. Agora o token final é função
# só da forma, e "caixa preservada" continua distinguindo ``Estado`` de
# ``estado``, que é para isso que o toggle existe.
def _aplicar_caixa(original: str, token: str) -> str:
    if not token or original.islower():
        return token
    if original.isupper():
        return token.upper()
    if original[0].isupper():
        return token[0].upper() + token[1:]
    return token


# Preprocessor por idioma em nível de token.
#
# Stateless após a construção (afora o dict de lema preso a idioma e
# o stemmer Snowball). Uma instância é construída por idioma que a
# execução usa.
#
# A ordem de operações em ``pre_processar_texto`` é fixa e importa:
# só-letras → tom de pele → sem-números → lowercase → normalização lexical
# → stopwords → stem → remoção de acentos. A normalização acontece *antes*
# da remoção de stopwords para que lemas como "ser" não escapem quando suas
# formas flexionadas não estão na lista de stopwords — e, para que essa
# promessa valha de fato, a própria lista é convertida para o lema (o espaço
# do token) na construção (``_stopwords_no_espaco_do_token``).
#
# ``extrair_formas`` marca a passagem que extrai as FORMAS do vocabulário
# (a config "todos" de ``construir_dict_formas_associadas``): nela o tom de
# pele fica, para 👍🏽 existir como forma do termo 👍.
class PreProcessadorTexto:
    def __init__(
        self, stopwords, linguas_utilizadas, extrair_formas=False, **kwargs_processar_texto
    ):
        desconhecidas = set(kwargs_processar_texto) - _CHAVES_PROCESSAR_TEXTO
        if desconhecidas:
            raise TypeError(
                f"kwargs_processar_texto com chave(s) desconhecida(s): "
                f"{', '.join(sorted(desconhecidas))}. "
                f"Aceitas: {', '.join(sorted(_CHAVES_PROCESSAR_TEXTO))}."
            )
        self.kwargs_processar_texto = kwargs_processar_texto
        self.stopwords = stopwords
        self.lingua = linguas_utilizadas
        self.extrair_formas = extrair_formas
        self.padrao_termo = padrao_termo(kwargs_processar_texto)
        self._simbolos, self._emojis = opcoes_de_termo(kwargs_processar_texto)
        self._preservados = _padrao_preservados(self._simbolos, self._emojis)
        # Dict de lema e stemmer são presos a um idioma, então esta INSTÂNCIA
        # só os tem quando recebeu um idioma só. Isso não quer dizer que
        # corpus multilíngue fique sem lematização ou stemização: o caminho
        # multilíngue constrói uma instância POR IDIOMA (``_mapper_da_lingua``,
        # ``_tokenizar_por_lingua``), cada uma com `[lingua]`, e é nelas que
        # os dois rodam. A instância de lista longa é só o processador de
        # fallback do corpus inteiro.
        self.correcoes = self._obter_correcoes()
        self.lemmatizador = self._obter_lemmatizador()
        self._busca_capitalizada = (
            normalizar_fonte_lema(kwargs_processar_texto.get("lematizacao_fonte")) == "simplemma"
        )
        self.stemizador = self._obter_stemizador()
        self._stems: dict[str, str] = {}
        self.tokens_fixados = self._obter_tokens_fixados()
        self.preservadas_do_usuario = normalizar_lista(
            self.kwargs_processar_texto.get("stopwords_removidas")
        )
        self.stopwords_do_usuario = normalizar_lista(
            self.kwargs_processar_texto.get("stopwords_adicionadas")
        )
        self.stopwords = self._stopwords_no_espaco_do_token(stopwords)
        self._comparar_sem_acentos()

    # Com a remoção de acentos ligada, as palavras vazias passam a ser
    # comparadas SEM acento, dos dois lados.
    #
    # A remoção de acentos é o último passo, então o termo final de "você" e
    # de "voce" é o mesmo ``voce`` — mas a comparação com a lista, feita antes,
    # veria grafias diferentes: ``você`` sairia e ``voce`` (a grafia de rede
    # social) ficaria, e o mesmo termo acabaria meio removido. Comparar no
    # espaço sem acento é comparar no espaço do termo FINAL. O custo é o da
    # própria remoção de acentos, que já funde os homógrafos: "más" sai junto
    # com "mas", "sé" junto com "se".
    def _comparar_sem_acentos(self) -> None:
        if not self.kwargs_processar_texto.get("remocao_acentos", False):
            return
        self.stopwords = {sem_acentos(palavra) for palavra in self.stopwords}
        self.stopwords_do_usuario = {sem_acentos(p) for p in self.stopwords_do_usuario}
        self.preservadas_do_usuario = {sem_acentos(p) for p in self.preservadas_do_usuario}

    # A chave pela qual uma palavra é comparada com as listas de palavras
    # vazias: caixa baixa e, com a remoção de acentos ligada, sem acento.
    # Quem explica ou anota uma remoção fora daqui (prévia da Etapa 03,
    # motivos da Etapa 04) tem de comparar pela mesma chave.
    def chave_de_comparacao(self, palavra: str) -> str:
        chave = minusculas(palavra)
        if self.kwargs_processar_texto.get("remocao_acentos", False):
            return sem_acentos(chave)
        return chave

    # A lista de stopwords convertida para o lema, o espaço em que ela é de
    # fato comparada: o do TOKEN.
    #
    # A remoção roda depois da normalização lexical, mas as listas publicadas
    # (iso, spaCy) são escritas em formas de superfície. O descasamento
    # aparecia dos dois lados, e medido num corpus pt/fr: 20 das 245 entradas
    # que ocorrem no corpus eram INERTES — ``vem`` está na lista, vira ``vir``
    # antes do teste e sobrevive —, enquanto 85 formas eram removidas SEM
    # estar na lista, porque o dicionário as levava até uma que estava.
    #
    # Converter a lista (e não testar a forma original) é o que mantém a
    # decisão POR GRUPO DE LEMA: todas as formas de um lema entram ou saem
    # juntas. Testar os dois lados produziria grupo meio removido, que é
    # justamente o que torna a tabela de vocabulário ilegível.
    #
    # Só a LISTA do idioma é convertida. As palavras do usuário entram como
    # foram escritas e nunca agem sobre o que o dicionário faz DELAS: ``vir``
    # é também forma de ``ver`` ("quando eu vir"), e convertê-la alcançava o
    # grupo de ``ver`` inteiro. No multilíngue isso impede a palavra de
    # alcançar um grupo alheio: ``son`` é forma de ``ser`` em espanhol, e
    # ``fue``/``era`` não são tocados.
    #
    # Stopword personalizada age sobre a própria forma escrita, comparada
    # antes da normalização (``_normalizacao_e_remocao_stopwords``), e sobre
    # o token igual a ela: ``escola`` leva ``escolas`` e ``escolinha`` (é o
    # token delas), e ``escolas`` sai sozinha (nenhuma forma reduz a ela).
    #
    # Palavra a preservar é LITERAL: poupa só a forma escrita, nunca o grupo.
    # Preservar ``ser`` não traz ``é`` e ``foi`` de volta — cada uma é
    # resgatada à parte, e é assim que a tabela de stopwords reconhecidas da
    # Etapa 04 as oferece. Por isso ela não sai do conjunto de tokens.
    #
    # A mesma palavra nas duas listas não se anula: a forma escrita fica (é o
    # que preservar diz) e o grupo sai (é o que a personalizada diz). Preservar
    # ``escola`` quando ``escola`` também é personalizada poupa só ``escola``;
    # ``escolas`` e ``escolinha`` continuam saindo.
    #
    # Uma personalizada que também está na lista do idioma é convertida como
    # lista, para não encolher o que a lista já removia. Uma preservada que
    # está na lista volta a ela antes da conversão: quem chama já a subtraiu
    # literalmente, e sem isso preservar a forma ``escola`` pouparia
    # ``escolas`` também.
    #
    # Com a normalização desligada isto é identidade, e nada muda.
    def _stopwords_no_espaco_do_token(self, stopwords) -> set[str]:
        usuario = self.stopwords_do_usuario | self.preservadas_do_usuario
        lista = self._stopwords_da_lista() if usuario else set()
        da_lista = (set(stopwords or ()) - (self.stopwords_do_usuario - lista)) | (
            self.preservadas_do_usuario & lista
        )
        convertidas = {minusculas(self.normalizar_token(palavra)) for palavra in da_lista}
        return {palavra for palavra in convertidas | self.stopwords_do_usuario if palavra}

    # União das listas das fontes para os idiomas desta instância, sem as
    # customizações do usuário.
    def _stopwords_da_lista(self) -> set[str]:
        fontes = self.kwargs_processar_texto.get("stopwords_fontes")
        palavras: set[str] = set()
        for lingua in self.lingua or ():
            palavras |= carregar_stopwords(lingua, fontes)
        return palavras

    # Uma cópia deste processador com as correções do projeto desligadas —
    # responde "o que a FONTE faria com esta forma", que é o que a Etapa 03
    # mostra ao lado do que o usuário está prestes a escrever.
    #
    # Cópia rasa, e não um segundo ``PreProcessadorTexto``: construir outro
    # recarregaria o dicionário do idioma (dezenas de MB, e foi justamente
    # esse o custo cortado na carga preguiçosa). A cópia compartilha a fonte
    # por referência e só troca as duas portas por onde a correção entra —
    # ``correcoes`` e o overlay dentro do lematizador.
    #
    # ``stopwords`` fica como está, já convertida com as correções: quem
    # decide se a forma sobrevive é o processador de verdade, não esta cópia.
    def sem_correcoes(self):
        clone = copy.copy(self)
        clone.correcoes = {}
        clone.lemmatizador = lemas_da_fonte(self.lemmatizador)
        clone.tokens_fixados = set()
        return clone

    # As correções do usuário para este idioma.
    #
    # Viviam DENTRO do lematizador (era ``carregar_lematizador`` que montava o
    # overlay), e por isso desligar a lematização as descartava em silêncio:
    # com só o stemmer ligado, o Snowball reduzia a forma original e a
    # correção não valia nada. Elas são uma decisão sobre o TOKEN FINAL, então
    # independem de qual técnica de normalização está ativa — quem escolhe o
    # que normalizar é o usuário, e a correção dele é o último a falar.
    #
    # A instância multilíngue não tem correções: o overlay é por idioma, e
    # essa instância é só o processador de fallback do corpus inteiro. O
    # caminho multilíngue constrói uma instância POR IDIOMA, e é nelas que a
    # correção roda.
    #
    # Corpus SEM idioma definido cai na seção ``*``, a de dicionário sem
    # idioma. É o caso em que a correção é a única normalização possível — não
    # há lematizador nem stemmer para escolher —, e era justamente onde ela não
    # valia: ``lingua`` vem vazia e a instância descartava o overlay inteiro.
    def _obter_correcoes(self) -> dict[str, str]:
        if len(self.lingua) > 1:
            return {}
        return lemas_do_usuario(
            self.lingua[0] if self.lingua else "*",
            self.kwargs_processar_texto.get("lematizacao_dict_usuario"),
        )

    # Tokens que a correção do usuário fixou, e que por isso o stemmer não
    # pode tocar.
    #
    # Sem isto a correção é engolida: quem escreve ``maconheiros → maconheiro``
    # com a stemização ligada recebe ``maconheir``, porque o stemmer roda
    # depois da lematização e reduz o lema escolhido como reduziria qualquer
    # outro. A correção do usuário é uma decisão sobre o TOKEN FINAL, não uma
    # sugestão de lema — se ela não sobrevive à etapa seguinte, não serve para
    # nada.
    #
    # A remoção de stopwords e a de acentos continuam valendo sobre o token
    # fixado, de propósito: as duas são decisões globais de normalização (a
    # lista de stopwords também é comparada sem acento), e isentar a correção
    # delas produziria um vocabulário com dois padrões ortográficos.
    def _obter_tokens_fixados(self) -> set[str]:
        return {minusculas(token) for token in self.correcoes.values() if token}

    # Carrega o dicionário só quando a lematização está de fato ligada.
    #
    # Sem esta guarda o dict era carregado sempre, inclusive nas duas
    # passagens internas que desligam a lematização de propósito (o
    # ``kwargs_processar_todos`` do mapeamento de vocabulário) e mesmo com
    # o usuário tendo desligado o recurso. Medido num corpus de 400 textos:
    # eram duas cargas por execução, 70% do tempo do stage com o dict do
    # IRaMuTeQ e 95% com o do simplemma — mais o pico de memória dobrado,
    # já que os dois processadores coexistem. Agora são zero cargas com a
    # lematização desligada e uma por idioma quando ligada.
    def _obter_lemmatizador(self):
        if not self.kwargs_processar_texto.get("lematizacao", False):
            return None
        if len(self.lingua) == 1:
            return carregar_lematizador(
                self.lingua[0],
                self.kwargs_processar_texto.get("lematizacao_fonte"),
                self.kwargs_processar_texto.get("lematizacao_dict_usuario"),
            )
        return None

    # Correção do usuário e lema, nesta ordem, sobre UM token.
    #
    # A busca é em caixa baixa nos dois dicionários e a caixa da forma é
    # reaplicada ao resultado (``_aplicar_caixa``) — antes o casamento era por
    # string exata e toda ocorrência capitalizada escapava da normalização.
    # A correção ganha do lema por definição: é o que o usuário escreveu para
    # aquela forma, e com a lematização desligada é a única regra que resta.
    #
    # A correção é consultada DUAS vezes: sobre a forma e sobre o lema que ela
    # produziu. Só sobre a forma, corrigir o que se vê no vocabulário não
    # funcionava — a tabela exibe TOKENS, e um token costuma ser o lema de
    # outra forma, não uma forma que ocorra no texto. Os dicionários são
    # encadeados ("avancées → avancée → avancé → avancer") e a lematização
    # aplica um passo, então quem escrevia ``avancé → avancer`` corrigia uma
    # forma que já ia para ``avancer`` sozinha, enquanto ``avancée`` — que
    # produz o ``avancé`` da tabela — não passava por correção alguma.
    #
    # Uma consulta, e não iteração até ponto fixo: o alcance da correção fica
    # previsível (a forma escrita e o que a fonte reduz até ela) e não há
    # ciclo a tratar. Resolver a cadeia inteira da FONTE é outra decisão, mais
    # cara, e não é esta.
    #
    # O lema da fonte vem por ``lema_da_fonte``, que já o devolve como termo
    # (minúsculo, sem espaço nem ``|``) ou ``None`` quando é expressão.
    def normalizar_token(self, token):
        chave = minusculas(token)
        alvo = self.correcoes.get(chave)
        if alvo is None and self.lemmatizador is not None:
            alvo = lema_da_fonte(self.lemmatizador, chave, self._busca_capitalizada)
            if alvo is not None:
                alvo = self.correcoes.get(alvo, alvo)
        return token if alvo is None else _aplicar_caixa(token, alvo)

    # Idioma para escolher o algoritmo Snowball: o do corpus quando ele tem
    # um só, ou o escolhido explicitamente na Etapa 03 quando o corpus NÃO
    # tem idioma nenhum (nem ``linguas``, nem coluna linguística).
    #
    # Ao contrário da lematização — que depende de um dicionário embarcado
    # por idioma —, o Snowball é um algoritmo por regras fixas: só precisa
    # saber QUAL idioma aplicar, não tem dicionário para faltar. É esse
    # detalhe que torna razoável estimizar sem o corpus ter idioma definido,
    # coisa que a lematização não pode fazer.
    #
    # Corpus multilíngue (``len(self.lingua) > 1``) não usa este fallback: o
    # caminho por idioma já constrói uma instância POR LÍNGUA, cada uma com
    # ``len(lingua) == 1``, e a escolha explícita faria menos sentido do que
    # "sem stemmer" para o idioma que a coluna linguística não resolveu.
    def _idioma_do_stem(self) -> str | None:
        if len(self.lingua) == 1:
            return self.lingua[0]
        if not self.lingua:
            return self.kwargs_processar_texto.get("stemizacao_lingua")
        return None

    def _obter_stemizador(self):
        codigo = self._idioma_do_stem()
        language = codigo_snowball(codigo) if codigo else None
        return SnowballStemmer(language) if language else None

    # Troca por espaço o que não é caractere de palavra, preservando os
    # termos com símbolo (``pol#tica``) e os emojis, conforme as opções. O
    # termo preservado sai entre espaços: o emoji colado em palavra se separa
    # dela (``isso🙆`` → ``isso 🙆``), e a palavra com símbolo não muda,
    # porque o padrão só a casa inteira.
    def _apenas_letras_numeros(self, texto):
        if self._preservados is None:
            return _NAO_PALAVRA.sub(" ", texto)
        if self._emojis:
            texto = canonizar_forma(texto)
        return self._preservados.sub(r" \1 ", texto)

    def _unificar_tom_de_pele(self, texto):
        if not self._emojis or self.extrair_formas:
            return texto
        return sem_tom_de_pele(texto)

    # Só o número solto sai: ``covid19`` e ``mp3`` ficam inteiros.
    def _remover_numeros(self, texto):
        if not self.kwargs_processar_texto["remover_numeros"]:
            return texto
        return PADRAO_NUMERO_SOLTO.sub("", texto)

    def _lowercase(self, texto):
        return minusculas(texto) if self.kwargs_processar_texto["lowercase"] else texto

    def _normalizacao_lexical(self, texto):
        if self.lemmatizador is None and not self.correcoes:
            return texto
        return " ".join(self.normalizar_token(token) for token in texto.split())

    def _remocao_acentos(self, texto):
        return sem_acentos(texto) if self.kwargs_processar_texto["remocao_acentos"] else texto

    # Normalização lexical e remoção de stopwords num passo só, palavra a
    # palavra, porque as palavras do usuário também decidem pela FORMA
    # escrita: a forma preservada escapa de todo teste, e a stopword do usuário
    # sai antes de normalizar. Preservar vem primeiro porque é a instrução mais
    # específica — a mesma palavra nas duas listas fica. O resultado é o mesmo de
    # normalizar o texto inteiro e depois filtrar: o token normalizado é
    # quebrado em partes e cada parte é testada, como o ``split`` fazia.
    def _normalizacao_e_remocao_stopwords(self, texto):
        if not self.kwargs_processar_texto["remocao_stopwords"]:
            return self._normalizacao_lexical(texto)
        normaliza = self.lemmatizador is not None or bool(self.correcoes)
        saida = []
        for palavra in texto.split():
            forma = self.chave_de_comparacao(palavra)
            preservada = forma in self.preservadas_do_usuario
            if not preservada and forma in self.stopwords_do_usuario:
                continue
            partes = (self.normalizar_token(palavra) if normaliza else palavra).split()
            if not preservada:
                partes = [
                    parte
                    for parte in partes
                    if self.chave_de_comparacao(parte) not in self.stopwords
                ]
            saida.extend(partes)
        return " ".join(saida)

    # Stem de UM token, respeitando a correção do usuário.
    #
    # O ``stem()`` do Snowball minusculiza o que reduz, então a caixa da forma
    # é reaplicada aqui também: sem isso, com a minusculização desligada, o
    # stemmer era a única etapa que apagava a caixa e o vocabulário saía com
    # ``Interessante`` intacto ao lado de ``interess``.
    #
    # O resultado do Snowball fica guardado por palavra, em memória e só
    # durante a execução: o stem é função pura da palavra, e repeti-lo a cada
    # ocorrência era a maior parte do tempo da etapa. A guarda vem DEPOIS da
    # checagem dos tokens fixados, que muda entre esta instância e a cópia de
    # ``sem_correcoes`` (as duas compartilham o dicionário).
    def stemizar_token(self, palavra):
        if not self.kwargs_processar_texto["stemizacao"] or not self.stemizador:
            return palavra
        if minusculas(palavra) in self.tokens_fixados:
            return palavra
        stem = self._stems.get(palavra)
        if stem is None:
            stem = self._stems[palavra] = _aplicar_caixa(palavra, self.stemizador.stem(palavra))
        return stem

    # O stemmer já vem do ``__init__``; reconstruí-lo aqui a cada texto era
    # redundante (e o ternário interno reavaliava uma condição que o ``if``
    # externo já garantia).
    def _stemizacao(self, texto):
        if not self.kwargs_processar_texto["stemizacao"] or not self.stemizador:
            return texto
        return " ".join(self.stemizar_token(palavra) for palavra in texto.split())

    def pre_processar_texto(self, texto):
        texto = self._apenas_letras_numeros(texto)
        texto = self._unificar_tom_de_pele(texto)
        texto = self._remover_numeros(texto)
        texto = self._lowercase(texto)
        texto = self._normalizacao_e_remocao_stopwords(texto)
        texto = self._stemizacao(texto)
        texto = self._remocao_acentos(texto)
        return texto


# O padrão que ``_apenas_letras_numeros`` aplica: um termo preservado (grupo
# 1) ou um caractere avulso que não é de palavra. ``None`` quando nada é
# preservado, e a troca simples basta.
@lru_cache(maxsize=4)
def _padrao_preservados(simbolos: bool, emojis: bool) -> re.Pattern | None:
    partes = ([padrao_emoji_texto()] if emojis else []) + ([TERMO_COM_SIMBOLO] if simbolos else [])
    if not partes:
        return None
    return re.compile(rf"({'|'.join(partes)})|{NAO_PALAVRA_NEM_ESPACO}")


# Caractere avulso que não é de palavra nem espaço, pela regra de termo
# (marcas combinantes são de palavra: ``iatexto.termos``).
_NAO_PALAVRA = re.compile(NAO_PALAVRA_NEM_ESPACO)


# As formas de cada texto, como as chaves do ``tokens_mapper`` as gravam:
# os termos dele (``padrao_termo``), sem seletor de variação e, com a
# minusculização ligada, em caixa baixa.
#
# É a tokenização única da Etapa 03: as formas de cada segmento saem daqui
# uma vez e servem ao vocabulário (mapper e formas associadas) e ao texto
# processado, que assim não divergem.
def _formas_dos_textos(textos, kwargs_processar_texto) -> list[list[str]]:
    return list(_iterar_formas(textos, kwargs_processar_texto))


# ``_formas_dos_textos`` texto a texto, sem guardar o corpus inteiro. O
# mesmo termo cru se repete pelo corpus, então a forma de cada um é
# calculada uma vez.
def _iterar_formas(textos, kwargs_processar_texto):
    separar = _separador_de_termos(kwargs_processar_texto)
    baixa = kwargs_processar_texto.get("lowercase", True)
    cache: dict[str, str] = {}
    for texto in textos:
        formas = []
        for termo in separar(texto):
            forma = cache.get(termo)
            if forma is None:
                forma = cache[termo] = _forma_do_termo(termo, baixa)
            if forma:
                formas.append(forma)
        yield formas


# Os termos de um texto pela regra de termo da execução (``padrao_termo``),
# como ``findall``. O termo com símbolo exige um de ``*``, ``#``, ``@`` ou
# ``&``: no texto sem nenhum deles, a alternativa dele nunca casa, e o
# padrão sem ela acha exatamente os mesmos termos. Usá-lo poupa a tentativa
# dessa alternativa em cada posição do texto, a parte cara da separação.
def _separador_de_termos(kwargs_processar_texto):
    completo = padrao_termo(kwargs_processar_texto)
    simbolos, _ = opcoes_de_termo(kwargs_processar_texto)
    if not simbolos:
        return completo.findall
    simples = padrao_termo({**kwargs_processar_texto, "manter_simbolos_internos": False})

    def separar(texto: str) -> list[str]:
        if "*" in texto or "#" in texto or "@" in texto or "&" in texto:
            return completo.findall(texto)
        return simples.findall(texto)

    return separar


# A forma de um termo cru: sem seletor de variação e, se ``baixa``, em
# caixa baixa (os emojis perdem o seletor como na extração do vocabulário).
def _forma_do_termo(termo: str, baixa: bool) -> str:
    forma = canonizar_forma(termo.strip())
    return minusculas(forma) if baixa else forma


# Um texto processado reduzido aos seus termos, pela regra de termo da
# execução (``iatexto.termos.padrao_termo``).
#
# O caminho monolíngue gravava a saída do processador como veio, com as
# palavras de uma letra ("e", "a") e lemas que não são termo ("&", "a" de
# "aos"); o multilíngue as perdia na tokenização. O vetorizador as descarta
# de qualquer jeito, mas o Doc2Vec e as demais leituras de ``processado``
# viam corpora diferentes conforme o modo. Agora os dois gravam a mesma
# sequência de termos que o vocabulário conta.
def _so_termos(texto: str, padrao=None) -> str:
    return " ".join((padrao or padrao_termo()).findall(texto))


# Conjunto de stopwords de CADA língua da execução, já com as
# customizações do usuário aplicadas.
#
# Um dict por língua, e não a união de todas, é o que torna seguro
# oferecer dezenas de idiomas: com a união aplicada a TODO texto, uma
# palavra funcional numa língua apagaria a palavra de conteúdo homógrafa
# de outra ("no" em espanhol vs. "no" em inglês). Com 58 idiomas, a união
# passa de 21 mil tokens.
def _stopwords_por_lingua(corpus) -> dict[str, set[str]]:
    fontes = corpus.kwargs_processar_texto.get("stopwords_fontes")
    return {
        lingua: aplicar_customizacoes(
            carregar_stopwords(lingua, fontes),
            corpus.stopwords_adicionadas,
            corpus.stopwords_removidas,
        )
        for lingua in corpus.linguas_utilizadas
    }


# Resolve as stopwords da execução (idioma + customizações via 2c) e
# constrói o ``corpus.pre_processador_texto``. Muta ``corpus`` in-place
# (``stopwords``, ``stopwords_por_lingua``, ``stopwords_personalizadas``,
# ``pre_processador_texto``).
#
# ``corpus.stopwords`` segue sendo a união — o relatório e o processador
# monolíngue a consomem, e em corpus de uma língua só ela é idêntica ao
# conjunto daquela língua. Quem roteia por língua usa
# ``corpus.stopwords_por_lingua``.
def _resolver_stopwords_e_processador(corpus) -> None:
    fontes = corpus.kwargs_processar_texto.get("stopwords_fontes")
    stopwords_utilizadas = set()
    for lingua in corpus.linguas_utilizadas:
        stopwords_utilizadas.update(carregar_stopwords(lingua, fontes))
    corpus.stopwords = stopwords_utilizadas
    if corpus.stopwords_adicionadas or corpus.stopwords_removidas:
        personalizar_stopwords(corpus, corpus.stopwords_adicionadas, corpus.stopwords_removidas)
    else:
        personalizar_stopwords(corpus)
        corpus.stopwords_personalizadas = None
    stopwords_utilizadas = corpus.stopwords_personalizadas or corpus.stopwords
    corpus.stopwords = stopwords_utilizadas
    corpus.stopwords_por_lingua = _stopwords_por_lingua(corpus)
    corpus.pre_processador_texto = PreProcessadorTexto(
        stopwords_utilizadas, corpus.linguas_utilizadas, **corpus.kwargs_processar_texto
    )


# Modo multilíngue: constrói um mapper raw→processed por idioma (cada um
# com o lemma dict / stemmer da sua língua), persiste-os em
# ``corpus.tokens_mapper_por_lingua`` (o loop de processamento de segmento
# roteia por idioma), e funde tudo num ``tokens_mapper`` global.
#
# Merge entre línguas: por token original,
# coleta todas as formas entre línguas; forma única → usa ela; vazio entre
# elas → vazio vence (stopword em ao menos uma língua); múltiplas não-vazias
# → prefere a não-identidade, senão mantém o original (fallback seguro).
# O mapa por língua é mantido à parte: num merge ambíguo, "le" (stopword em
# FR, token em PT) viraria vazio para ambas.
#
# Cada processador recebe só o conjunto de stopwords da sua própria
# língua (``corpus.stopwords_por_lingua``). O parâmetro
# ``stopwords_utilizadas`` é o fallback para chamadas
# que não passaram pelo ``_resolver_stopwords_e_processador``.
# Formas de cada idioma, na ordem dos segmentos, a partir das formas de
# cada segmento (``_formas_dos_textos``). A tokenização não depende do
# idioma; só o agrupamento depende.
#
# Separado do mapeamento porque a detecção de ambiguidade precisa dos tokens
# de todos os idiomas antes que qualquer mapper seja construído.
def _tokenizar_por_lingua(corpus, formas_por_segmento):
    lingua_dos_segmentos = [corpus.lista_linguas_textos_df[i] for i in corpus.metadados_ids]
    tokens_por_lingua = {}
    for lingua in corpus.linguas_utilizadas:
        if lingua not in lingua_dos_segmentos:
            continue
        tokens_por_lingua[lingua] = [
            forma
            for formas, lg in zip(formas_por_segmento, lingua_dos_segmentos, strict=False)
            if lg == lingua
            for forma in formas
        ]
    return tokens_por_lingua


# Mapper forma→token de UM idioma, com a cadeia completa aplicada
# (lema, stopword e stem do idioma). Ainda sem política de unificação: é
# o retrato do que cada idioma faz sozinho, e é sobre ele que a divergência
# é medida.
def _mapper_da_lingua(lingua, tokens_lingua, stopwords_lingua, kwargs_full):
    kwargs_full = {**kwargs_full, "linguas": lingua}
    processador = PreProcessadorTexto(stopwords_lingua, [lingua], **kwargs_full)
    return {forma: _token_do_mapper(forma, processador) for forma in set(tokens_lingua)}


# O token de UMA forma, como o mapper o grava: a cadeia completa do
# processador e, se ela ainda produzir mais de uma parte (correção do
# usuário escrita com espaço), as partes unidas por ``_``. Os dois caminhos,
# o de um idioma e o multilíngue, montam o mapper por aqui, e é isso que
# faz o texto processado sair igual nos dois.
def _token_do_mapper(forma: str, processador) -> str:
    return "_".join(processador.pre_processar_texto(forma).split())


# Um mapper por idioma, a partir dos tokens já separados por idioma.
def _mappers_por_lingua(corpus, tokens_por_lingua, stopwords_utilizadas):
    stopwords_por_lingua = getattr(corpus, "stopwords_por_lingua", None) or {}
    kwargs_full = corpus.pre_processador_texto.kwargs_processar_texto
    mappers = {}
    for lingua in corpus.linguas_utilizadas:
        tokens_lingua = tokens_por_lingua.get(lingua)
        mappers[lingua] = (
            _mapper_da_lingua(
                lingua,
                tokens_lingua,
                stopwords_por_lingua.get(lingua, stopwords_utilizadas),
                kwargs_full,
            )
            if tokens_lingua
            else {}
        )
    return mappers


# Divergências entre idiomas, com a contagem de ocorrências de cada forma.
#
# Calculável logo após a SEGMENTAÇÃO, antes de qualquer pré-processamento:
# depende só de ``bruto`` e da coluna de idiomas, que são saídas do
# SegmentStage. É o que permite a Etapa 03 mostrar quantas formas estão em
# conflito já na primeira execução, sem obrigar a rodar a etapa para
# descobrir. Ordenar por ocorrências é o que torna a lista tratável — as
# primeiras dezenas respondem pela maior parte do impacto. O empate sai em
# ordem alfabética da forma: as formas vêm de conjuntos, cuja ordem muda a
# cada processo do Python, e a lista do modal trocava de ordem a cada
# reinício do backend.
#
# Custo: uma tokenização por idioma mais um ``pre_processar_texto`` por forma
# do vocabulário de cada idioma. É a mesma conta que o pré-processamento faz,
# e não o corpus inteiro.
def calcular_divergencias(corpus, kwargs_processar_texto) -> dict[str, dict]:
    tokens_por_lingua = _tokenizar_por_lingua(
        corpus, _formas_dos_textos(corpus.bruto, kwargs_processar_texto)
    )

    corpus_efetivo = _CorpusParaMappers(corpus, kwargs_processar_texto)
    mappers = _mappers_por_lingua(corpus_efetivo, tokens_por_lingua, set())
    divergentes = formas_divergentes(mappers)

    contagens = Counter(token for lista in tokens_por_lingua.values() for token in lista)
    return {
        forma: {"tokens": tokens, "ocorrencias": contagens[forma]}
        for forma, tokens in sorted(divergentes.items(), key=lambda kv: (-contagens[kv[0]], kv[0]))
    }


# Shim para ``_mappers_por_lingua`` fora do pipeline: o cálculo pré-execução
# só tem as saídas do SegmentStage, não um ``corpus`` montado. As stopwords
# por idioma são resolvidas aqui porque a divergência precisa saber o que é
# stopword em cada idioma para EXCLUIR essas formas da comparação.
class _CorpusParaMappers:
    def __init__(self, corpus, kwargs_processar_texto) -> None:
        self.linguas_utilizadas = corpus.linguas_utilizadas
        self.kwargs_processar_texto = kwargs_processar_texto
        self.stopwords_adicionadas = getattr(corpus, "stopwords_adicionadas", None) or []
        self.stopwords_removidas = getattr(corpus, "stopwords_removidas", None) or []
        self.stopwords_por_lingua = _stopwords_por_lingua(self)
        self.pre_processador_texto = _ProcessadorSoKwargs(kwargs_processar_texto)


class _ProcessadorSoKwargs:
    def __init__(self, kwargs_processar_texto) -> None:
        self.kwargs_processar_texto = kwargs_processar_texto


def _build_mapper_multilingua(corpus, stopwords_utilizadas, formas_por_segmento):
    # Uma "passagem" de contagem por idioma: os tokens daquele idioma com o
    # mapper daquele idioma. Contar assim, em vez de uma vez só sobre o
    # mapper fundido, é o que faz as contagens baterem com o texto que foi
    # de fato processado — o merge abaixo aplica "vazio vence", então um
    # homógrafo como "son" (stopword em espanhol, substantivo em inglês)
    # era contado como stopword nas suas ocorrências inglesas também, e
    # sumia inteiro do ``dict_formas_associadas`` apesar de estar no
    # vocabulário.
    passagens = []

    # Passagem 1 — agrupa as formas por idioma. Precisa terminar antes de
    # mapear: só com os tokens de TODOS os idiomas em mãos dá para saber
    # quais formas ocorrem em mais de um e podem conflitar.
    tokens_por_lingua = _tokenizar_por_lingua(corpus, formas_por_segmento)

    # Passagem 2 — o mapper de cada idioma, com a cadeia completa. A
    # divergência é medida sobre o TOKEN EFETIVO destes mappers, não sobre os
    # dicionários de lema: com a stemização ligada o Snowball roda depois do
    # lema e é ele que decide o token final.
    tokens_mapper_por_lingua = _mappers_por_lingua(corpus, tokens_por_lingua, stopwords_utilizadas)

    # Passagem 3 — a política. Por default a forma em conflito não é reduzida
    # em idioma algum ("desconsiderar"), o que faz os mappers concordarem e o
    # mapper global parar de contradizer o texto — o caso ``genes``, que
    # virava ``gene`` globalmente enquanto o texto francês o mantinha, e por
    # isso quebrava a marcação inline. As escolhas do usuário na Etapa 03
    # sobrescrevem forma a forma.
    divergentes = formas_divergentes(tokens_mapper_por_lingua)
    corpus.formas_divergentes = divergentes
    kwargs_full = corpus.pre_processador_texto.kwargs_processar_texto
    aplicar_escolhas(
        tokens_mapper_por_lingua,
        divergentes,
        kwargs_full.get("lemas_unificados"),
        sem_acentos if kwargs_full.get("remocao_acentos") else None,
    )

    for lingua in corpus.linguas_utilizadas:
        tokens_lingua = tokens_por_lingua.get(lingua)
        if tokens_lingua:
            passagens.append((lingua, tokens_lingua, tokens_mapper_por_lingua[lingua]))

    corpus.tokens_mapper_por_lingua = tokens_mapper_por_lingua

    tokens_mapper_colecao: dict[str, list[str]] = {}
    for lingua_mapper in tokens_mapper_por_lingua.values():
        for token_original, token_processado in lingua_mapper.items():
            tokens_mapper_colecao.setdefault(token_original, []).append(token_processado)
    tokens_mapper = {}
    for token_original, formas_reduzidas in tokens_mapper_colecao.items():
        set_formas_reduzidas = set(formas_reduzidas)
        if len(set_formas_reduzidas) == 1:
            tokens_mapper[token_original] = formas_reduzidas[0]
        else:
            if "" in set_formas_reduzidas:
                forma_escolhida = ""
            else:
                candidatas_nao_identidade = [
                    forma for forma in set_formas_reduzidas if forma != token_original
                ]
                if len(candidatas_nao_identidade) == 1:
                    forma_escolhida = candidatas_nao_identidade[0]
                else:
                    forma_escolhida = token_original
            tokens_mapper[token_original] = forma_escolhida
    return tokens_mapper, passagens


# Modo monolíngue: o vocabulário são as formas de todos os segmentos, e
# cada uma é mapeada pela sua forma processada via o pré-processador
# completo.
def _build_mapper_monolingua(corpus, formas_por_segmento):
    todos_tokens = [forma for formas in formas_por_segmento for forma in formas]
    vocabulario_original = set(todos_tokens)

    # Cópia RASA de propósito. O ``deepcopy`` que estava aqui duplicava o
    # dicionário de lemas junto — ~19 MB com o IRaMuTeQ e ~86 MB com o
    # simplemma em português, para nada: ninguém escreve no dicionário. A
    # cópia rasa já dá a instância independente que o loop quer, porque o
    # único atributo que ``pre_processar_texto`` reatribui é ``stemizador``,
    # e cada cópia tem o seu próprio ``__dict__``.
    copia_processador = copy.copy(corpus.pre_processador_texto)
    tokens_mapper = {forma: _token_do_mapper(forma, copia_processador) for forma in vocabulario_original}
    lingua = corpus.linguas_utilizadas[0] if len(corpus.linguas_utilizadas) == 1 else None
    return tokens_mapper, [(lingua, todos_tokens, tokens_mapper)]


# A partir dos tokens (em ordem) e do mapper raw→processed, conta as
# ocorrências de cada forma original por token processado e separa as
# stopwords (chave processada vazia) do dicionário de formas associadas.
#
# Forma e token entram COMO VIERAM da tokenização. O ``.lower()`` que havia
# aqui era no-op com a minusculização ligada — os tokens já chegam em caixa
# baixa daquela passagem — e, desligada, achatava justamente a distinção que
# o toggle existe para preservar: ``Estado`` e ``estado`` viravam uma linha
# só na tabela lexical, que passava a relatar um corpus que não é o do
# usuário.
def _build_dict_formas_associadas_de_tokens(todos_tokens, tokens_mapper):
    dict_formas_associadas = {}
    for token_original in todos_tokens:
        token_processado = tokens_mapper.get(token_original, token_original)
        if token_processado not in dict_formas_associadas:
            dict_formas_associadas[token_processado] = {}
        if token_original not in dict_formas_associadas[token_processado]:
            dict_formas_associadas[token_processado][token_original] = 0
        dict_formas_associadas[token_processado][token_original] += 1
    dict_formas_associadas = dict(sorted(dict_formas_associadas.items(), key=lambda x: x[0]))
    dict_stopwords = dict_formas_associadas.pop("", {})
    dict_formas_associadas = {k: v for k, v in dict_formas_associadas.items() if v}
    dict_stopwords = sorted(dict_stopwords.items(), key=lambda x: x[1], reverse=True)
    return dict_formas_associadas, dict_stopwords


# Soma as contagens de várias passagens (uma por idioma) num só trio.
#
# Com uma passagem só — o caso monolíngue — o resultado é idêntico ao de
# chamar ``_build_dict_formas_associadas_de_tokens`` diretamente, incluindo
# a ordenação. É de propósito: assim o caminho monolíngue não muda em nada.
#
# ``linguas_por_token`` registra de quais idiomas cada token veio. Sem isso
# a tabela da Etapa 04 fica ilegível em corpus multilíngue: a mesma forma
# de superfície pode virar dois tokens distintos ("genes" reduz a "gene" em
# português e permanece "genes" em francês), e as duas linhas aparecem lado
# a lado sem nada que explique por que existem duas.
def _somar_passagens(passagens):
    formas: dict[str, dict[str, int]] = {}
    stopwords: dict[str, int] = {}
    linguas_por_token: dict[str, list[str]] = {}
    for lingua, tokens, mapper in passagens:
        parcial_formas, parcial_stopwords = _build_dict_formas_associadas_de_tokens(tokens, mapper)
        for processado, originais in parcial_formas.items():
            alvo = formas.setdefault(processado, {})
            for original, contagem in originais.items():
                alvo[original] = alvo.get(original, 0) + contagem
            if lingua:
                idiomas = linguas_por_token.setdefault(processado, [])
                if lingua not in idiomas:
                    idiomas.append(lingua)
        for palavra, contagem in parcial_stopwords:
            stopwords[palavra] = stopwords.get(palavra, 0) + contagem
    formas = dict(sorted(formas.items(), key=lambda x: x[0]))
    return (
        formas,
        sorted(stopwords.items(), key=lambda x: x[1], reverse=True),
        linguas_por_token,
    )


# Constrói (tokens_mapper, dict_formas_associadas, stopwords_reconhecidas,
# linguas_por_token) escolhendo o modo multi/monolíngue, a partir das formas
# CRUAS de cada segmento (``_formas_dos_textos``), que são as chaves do
# mapper. Sem ``formas_por_segmento``, tokeniza ``corpus.bruto`` aqui.
def construir_dict_formas_associadas(corpus, formas_por_segmento=None):
    if formas_por_segmento is None:
        formas_por_segmento = _formas_dos_textos(corpus.bruto, corpus.kwargs_processar_texto)
    if corpus.lista_linguas_textos_df:
        tokens_mapper, passagens = _build_mapper_multilingua(
            corpus, corpus.stopwords, formas_por_segmento
        )
    else:
        tokens_mapper, passagens = _build_mapper_monolingua(corpus, formas_por_segmento)
    return (tokens_mapper, *_somar_passagens(passagens))


# Processa cada segmento em texto tokenizado pelo mapper forma→token, nos
# dois modos: o do idioma do segmento no multilíngue, o global no de um
# idioma só. Retorna a Series ``Texto Processado``. As formas de cada
# segmento já vêm tokenizadas (``_formas_dos_textos``), as mesmas de que o
# mapper foi construído.
#
# O modo de um idioma processava o texto inteiro de novo, ocorrência por
# ocorrência, e o resultado já estava no mapper, calculado uma vez por forma
# (o stem era a maior parte do tempo da etapa). Pelo mapper os dois modos
# produzem o mesmo texto por construção. Forma ausente do mapper (não
# deveria haver: ele vem da mesma tokenização) é processada na hora no modo
# de um idioma, em vez de sumir.
def _processar_segmentos(corpus, formas_por_segmento) -> pd.Series:
    padrao = padrao_termo(corpus.kwargs_processar_texto)
    ids_textos = list(corpus.metadados_ids) if corpus.lista_linguas_textos_df else None
    termos: dict[str, str] = {}
    textos_processados = []
    for i, formas in enumerate(formas_por_segmento):
        mapper, reserva = _mapper_do_segmento(corpus, ids_textos[i] if ids_textos else None)
        textos_processados.append(_texto_processado(formas, mapper, reserva, termos, padrao))
    return pd.Series(textos_processados, name="Texto Processado")


# O texto processado de uma lista de formas: o token de cada uma pelo
# ``mapper`` (``reserva`` para a que falta nele), reduzido aos termos da
# regra de termo (``_so_termos``). ``termos`` guarda essa redução por token,
# que é a mesma a cada ocorrência. Reduzir token a token dá o mesmo que
# reduzir o texto já juntado: o token não tem espaço, e termo não
# atravessa espaço.
def _texto_processado(formas, mapper, reserva, termos: dict[str, str], padrao) -> str:
    partes = []
    for forma in formas:
        token = mapper.get(forma)
        if token is None:
            token = reserva(forma)
        reduzido = termos.get(token)
        if reduzido is None:
            reduzido = termos[token] = _so_termos(token, padrao) if token.strip() else ""
        if reduzido:
            partes.append(reduzido)
    return " ".join(partes)


# Mapper do segmento e o que fazer com a forma que não está nele. No
# multilíngue (``id_texto`` dado), o mapper do idioma do texto de origem com
# o global de reserva; no de um idioma, o global com o processador de
# reserva.
def _mapper_do_segmento(corpus, id_texto):
    if id_texto is not None:
        lingua = corpus.lista_linguas_textos_df[id_texto]
        mapper = corpus.tokens_mapper_por_lingua.get(lingua, corpus.tokens_mapper)
        return mapper, lambda forma: corpus.tokens_mapper.get(forma, "")
    return corpus.tokens_mapper, lambda forma: _token_do_mapper(forma, corpus.pre_processador_texto)


# Processa os textos ORIGINAIS (pré-segmentação) em
# ``corpus.textos_df_original_processado`` — usado pelo bow.py. Roteia por
# idioma quando multilíngue (indexando direto em ``lista_linguas_textos_df``
# pois aqui iteramos os textos originais, não os segmentados). Os textos
# passam pela mesma limpeza do 2b que os segmentos: sem ela, o pedaço de um
# link que coincide com uma palavra do vocabulário ("com", "br") contava.
#
# Forma ausente do mapper (trecho que a segmentação excluiu) sai vazia. A
# saída é o texto, e não só a contagem por termo, porque o vetorizador
# conta sobre ela os n-gramas da configuração.
def _processar_textos_df_original(corpus) -> None:
    mapper_por_lingua = getattr(corpus, "tokens_mapper_por_lingua", None)
    padrao = padrao_termo(corpus.kwargs_processar_texto)
    termos: dict[str, str] = {}
    textos_df_processados = []
    textos = limpar_textos(corpus.textos_df, corpus.kwargs_processar_texto)
    for i, formas in enumerate(_iterar_formas(textos, corpus.kwargs_processar_texto)):
        if corpus.lista_linguas_textos_df and mapper_por_lingua:
            lingua_texto = corpus.lista_linguas_textos_df[i]
            mapper_seg = mapper_por_lingua.get(lingua_texto, corpus.tokens_mapper)
        else:
            mapper_seg = corpus.tokens_mapper
        textos_df_processados.append(
            _texto_processado(
                formas, mapper_seg, lambda forma: corpus.tokens_mapper.get(forma, ""), termos, padrao
            )
        )
    corpus.textos_df_original_processado = textos_df_processados


# Orquestra o pré-processamento token-level in-place sobre ``corpus``:
# resolve stopwords/processador, tokeniza os segmentos uma vez, constrói os
# mappers + formas associadas, processa os segmentos e (se houve
# segmentação) processa também os textos originais.
def processar_texto(corpus):
    _resolver_stopwords_e_processador(corpus)
    formas_por_segmento = _formas_dos_textos(corpus.bruto, corpus.kwargs_processar_texto)
    (
        corpus.tokens_mapper,
        corpus.dict_formas_associadas,
        corpus.stopwords_reconhecidas,
        corpus.linguas_por_token,
    ) = construir_dict_formas_associadas(corpus, formas_por_segmento)
    corpus.processado = _processar_segmentos(corpus, formas_por_segmento)
    corpus.df_segmentado["Texto Processado"] = corpus.processado.to_numpy()
    if corpus.foi_segmentado:
        _processar_textos_df_original(corpus)
