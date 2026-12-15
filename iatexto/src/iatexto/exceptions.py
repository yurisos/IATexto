from __future__ import annotations
from iatexto.steps.load.utils.loaders import EmptyTextFileError

# Hierarquia de exceções nomeadas para o IATexto. ``EmptyTextFileError``
# é reexportado do módulo de loaders (``iatexto.steps.load.utils.loaders``,
# junto com os leitores que o levantam) para que chamadores importem todo
# tipo de erro IATexto deste único módulo.
#
# Por que este módulo existe
# --------------------------
# Erro engolido em silêncio torna a depuração difícil. O pacote usa duas
# ferramentas complementares:
#
# 1. Um logger de nível de pacote (``iatexto._logging``) — cada caminho
#    do tipo "capturamos algo mas o show continua" agora registra o que
#    aconteceu em vez de despejar no stdout.
#
# 2. Uma pequena hierarquia tipada de exceções (este arquivo) — cada
#    erro que *deve* propagar ganha uma subclasse nomeada para que
#    chamadores (e a suite de testes) possam fazer match pelo tipo em
#    vez de parsear strings.
#
# Hierarquia
# ----------
#     IATextoError                    — raiz, nunca levantado diretamente.
#     ├── DataError                   — qualquer coisa errada com os dados de entrada.
#     │   └── EmptyTextFileError      — reexportado por retrocompat;
#     │                                 já usado por ``dados.encoding``.
#     ├── ConfigurationError          — chamador passou uma config inválida.
#     │   └── InvalidManualTopicsError — ``topicos_manuais`` não casa.
#     ├── ModelingError               — falha em clustering / topic fit.
#     │   └── CentroidComputationError — caso degenerado de single-cluster.
#     ├── VectorizationError          — TF-IDF / count vectorizer estourou.
#     └── DocumentAlignmentError      — estruturas por documento desalinhadas.
#
# Subclasses herdam do builtin mais específico possível
# (``EmptyTextFileError`` estende ``ValueError`` já que "entrada vazia"
# é um problema do domínio de valor). Os demais erros customizados
# herdam da raiz do pacote por ora; podemos especializar depois sem
# quebrar blocos ``except`` que já dão match em ``IATextoError``.


# Tipo raiz de exceção da biblioteca IATexto.
#
# Qualquer erro levantado por código próprio do IATexto deve
# subclassear isso para que um chamador envolvendo a biblioteca
# possa fazer ``except IATextoError`` e pegar tudo que consideramos
# falha de domínio (sem acidentalmente engolir ``KeyboardInterrupt``
# ou erros de terceiros).
class IATextoError(Exception):
    pass


# Problema com o corpus ou dataset de entrada.
class DataError(IATextoError):
    pass


# Um valor de config fornecido pelo usuário é inválido ou inconsistente.
class ConfigurationError(IATextoError):
    pass


# ``topicos_manuais`` referencia uma coluna ausente ou uma lista inutilizável.
#
# Levantado por ``ModelagemTopicos.set_bertopic`` quando o usuário
# passa um nome de coluna que não existe em ``metadados_df``
# (em vez de seguir em silêncio sem os tópicos manuais).
class InvalidManualTopicsError(ConfigurationError):
    pass


# Falha durante clustering / fit de BERTopic / extração de tópicos.
class ModelingError(IATextoError):
    pass


# O cálculo de centroide dos tópicos não pôde rodar.
#
# Mais frequentemente aparece quando apenas um cluster foi
# encontrado e as operações de matriz downstream de
# ``set_centroides_topicos`` não podem prosseguir.
class CentroidComputationError(ModelingError):
    pass


# Falha dentro da camada de vectorizer BoW / TF-IDF.
class VectorizationError(IATextoError):
    pass


# Estruturas por documento com números de linhas diferentes. Nunca é
# erro do usuário: é um defeito de código que, sem esta checagem,
# mostraria o texto de um documento sob o índice de outro.
class DocumentAlignmentError(IATextoError):
    pass


__all__ = [
    "CentroidComputationError",
    "ConfigurationError",
    "DataError",
    "DocumentAlignmentError",
    "EmptyTextFileError",
    "IATextoError",
    "InvalidManualTopicsError",
    "ModelingError",
    "VectorizationError",
]
