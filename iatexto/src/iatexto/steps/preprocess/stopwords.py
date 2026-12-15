from __future__ import annotations
from iatexto.termos import minusculas, palavra_do_usuario

# Substep 2c — Constrói o conjunto efetivo de stopwords.
#
# Parte da união das listas por idioma já em ``corpus.stopwords`` e
# deixa o caller adicionar/remover palavras via strings separadas
# por vírgula.


# Normaliza uma entrada de palavras do usuário para um set minúsculo.
# Aceita ``None`` (o default do ``Corpus``), string separada por vírgula
# ou já uma coleção. Sem isso, passar só um dos dois inputs quebrava o
# report builder com ``len(None)``. Emoji perde seletor e tom de pele
# (``palavra_do_usuario``).
def normalizar_lista(valor) -> set[str]:
    if not valor:
        return set()
    if isinstance(valor, str):
        valor = valor.split(",")
    normalizadas = (palavra_do_usuario(minusculas(str(palavra).strip())) for palavra in valor)
    return {palavra for palavra in normalizadas if palavra}


# Aplica as customizações do usuário sobre UM conjunto de stopwords.
# Usado por idioma pelo substep 2d, onde cada língua tem seu próprio
# conjunto e a aritmética precisa ser a mesma que a da união.
def aplicar_customizacoes(palavras, stopwords_adicionadas="", stopwords_removidas=""):
    resultado = set(palavras)
    resultado |= normalizar_lista(stopwords_adicionadas)
    resultado -= normalizar_lista(stopwords_removidas)
    return resultado


# Grava em ``corpus.stopwords_personalizadas`` a união das listas por
# idioma com as customizações do usuário. Gravava também um
# ``relatorio_stopwords.txt`` na pasta de cache, que nada lia.
def personalizar_stopwords(corpus, stopwords_adicionadas="", stopwords_removidas=""):
    corpus.stopwords_personalizadas = aplicar_customizacoes(
        corpus.stopwords, stopwords_adicionadas, stopwords_removidas
    )
