from __future__ import annotations
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

# Relato de progresso e ponto de parada dos stages.
#
# Um stage chama ``relatar(fase, feito, total)`` nos pontos em que sabe
# onde está; quem roda o pipeline instala, com ``relatando``, a função que
# recebe esses relatos. Fora disso (testes, notebook, CLI) o relato é
# no-op, e ``steps/`` nunca precisa conhecer a API.
#
# O mesmo relato é o ponto de parada cooperativa: a função instalada pela
# API levanta ``ExecucaoInterrompida`` quando o usuário pediu para
# interromper. Python não mata thread, então a parada só acontece onde um
# stage relata.
#
# O relator vale por thread: o pipeline roda numa thread de fundo, e
# relatos de outra execução não podem cair na sessão errada.
#
# ``anunciar(chave, valor)`` é um canal à parte para fatos da execução em
# curso que a tela mostra junto do progresso (ex.: o dispositivo da
# Etapa 05), sem ser parada nem fase.

Relator = Callable[[str, int | None, int | None], None]
Anunciador = Callable[[str, Any], None]

_local = threading.local()


# Execução interrompida a pedido do usuário. Herda de ``BaseException``
# para atravessar os ``except Exception`` de fallback dentro dos stages,
# que a tratariam como falha comum.
class ExecucaoInterrompida(BaseException):
    pass


# Relata a fase em curso e, quando ela tem medida, quanto já foi feito de
# quanto. Pode levantar ``ExecucaoInterrompida``.
def relatar(fase: str, feito: int | None = None, total: int | None = None) -> None:
    relator = getattr(_local, "relator", None)
    if relator is not None:
        relator(fase, feito, total)


# Anuncia um fato da execução em curso. No-op sem anunciador instalado.
def anunciar(chave: str, valor: Any) -> None:
    anunciador = getattr(_local, "anunciador", None)
    if anunciador is not None:
        anunciador(chave, valor)


# Instala ``relator`` (e ``anunciador``, se houver) para os relatos desta
# thread enquanto o bloco roda.
@contextmanager
def relatando(relator: Relator, anunciador: Anunciador | None = None) -> Iterator[None]:
    anteriores = getattr(_local, "relator", None), getattr(_local, "anunciador", None)
    _local.relator, _local.anunciador = relator, anunciador
    try:
        yield
    finally:
        _local.relator, _local.anunciador = anteriores


__all__ = ["Anunciador", "ExecucaoInterrompida", "Relator", "anunciar", "relatando", "relatar"]
