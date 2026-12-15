from iatexto.steps.model.utils.topic_model.networks.topics import (
    RedeTopicos,
    get_args_rede_topicos,
)
from iatexto.steps.model.utils.topic_model.networks.words import (
    RedePalavras,
    get_args_rede_palavras,
)

# Builders de rede (tópicos + palavras) para os relatórios do IATexto.
#
# Dividido em módulos focados, entre eles:
#
# - ``topics.py`` — ``RedeTopicos`` + ``get_args_rede_topicos``
# - ``words.py``  — ``RedePalavras`` + ``get_args_rede_palavras``
#
# Os quatro nomes públicos abaixo são o que o resto do pacote importa.


__all__ = [
    "RedePalavras",
    "RedeTopicos",
    "get_args_rede_palavras",
    "get_args_rede_topicos",
]
