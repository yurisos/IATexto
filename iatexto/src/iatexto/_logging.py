from __future__ import annotations
import logging
from typing import Any

# Logger de nível de pacote para o IATexto.
#
# Por que um módulo privado
# -------------------------
# A biblioteca NÃO PODE chamar ``logging.basicConfig`` ou anexar um
# handler real no import — isso é trabalho da aplicação. Seguimos a
# convenção da standard library:
#
#     1. Expor um único logger nomeado ``iatexto`` (e loggers filhos
#        sob ele, ``iatexto.modelo``, ``iatexto.bow``, ...).
#     2. Anexar um ``NullHandler`` para que usuários que nunca
#        configuram logging não vejam um warning "No handlers could be
#        found" nas versões mais antigas do Python, e para que as
#        mensagens sejam silenciosamente descartadas por default.
#     3. Deixar a aplicação setar o level / handlers que quiser.
#
# Uso de dentro do pacote:
#
#     from iatexto._logging import get_logger
#     log = get_logger(__name__)   # -> "iatexto.modelo._clustering" etc.
#     log.warning("manual topics column %r not found", col_name)
#
# O underscore inicial marca o módulo como privado; aplicações
# downstream devem usar a API de logging padrão sobre o nome
# ``"iatexto"`` para configurar verbosidade.


_PACKAGE_LOGGER_NAME = "iatexto"

# Anexa o NullHandler exatamente uma vez. ``logging.getLogger`` é
# idempotente, mas adicionar um handler não é — protege com uma flag
# guardada no próprio objeto logger para que reimportar este módulo
# (ex.: durante coleta do pytest) não empilhe handlers.
_root = logging.getLogger(_PACKAGE_LOGGER_NAME)
if not getattr(_root, "_iatexto_null_attached", False):
    _root.addHandler(logging.NullHandler())
    _root._iatexto_null_attached = True  # type: ignore[attr-defined]


# Retorna um logger aninhado sob ``iatexto``.
#
# Args:
#     name: normalmente ``__name__`` do chamador. Se já começa com
#         ``"iatexto"`` é usado como está; caso contrário é
#         anexado após um ponto (de modo que ``"foo.bar"`` vira
#         ``"iatexto.foo.bar"``). Passar ``None`` para obter o
#         logger raiz do pacote diretamente.
#
# Returns:
#     Uma instância ``logging.Logger`` da standard library — sem
#     monkey-patches.
def get_logger(name: str | None = None) -> logging.Logger:
    if not name:
        return _root
    if name == _PACKAGE_LOGGER_NAME or name.startswith(_PACKAGE_LOGGER_NAME + "."):
        return logging.getLogger(name)
    return logging.getLogger(f"{_PACKAGE_LOGGER_NAME}.{name}")


# ``extra`` de um ``log.info`` que carrega um evento estruturado (código +
# parâmetros). Fora da API é um log comum; dentro de uma ação de projeto,
# o registro do projeto (``iatexto.api.internal.project_log``) o grava
# como evento traduzível. É como o pipeline, que não conhece a API,
# anuncia subetapas.
def evento_de_log(code: str, nivel: str = "info", **params: Any) -> dict[str, Any]:
    return {"evento": {"code": code, "nivel": nivel, "params": params}}


__all__ = ["evento_de_log", "get_logger"]
