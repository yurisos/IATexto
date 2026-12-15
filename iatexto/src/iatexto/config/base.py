from __future__ import annotations
from pydantic import BaseModel, ConfigDict

# Configuração compartilhada de ``BaseModel`` pydantic para todas as configs IATexto.
#
# Um único lugar para controlar comportamentos globais:
#
# - ``extra='forbid'`` — typos na construção via dict viram erro
#   imediatamente em vez de ficarem preservados silenciosamente no
#   modelo. Pega coisas como ``PreprocessConfig(lower=True)`` (em vez de
#   ``lowercase``).
# - ``validate_assignment=True`` — atribuições diretas em atributo
#   passam pelos validators, então ``cfg.svd.n_components = "ten"``
#   levanta erro no ponto da mutação em vez de produzir resultado errado
#   depois.
# - ``frozen=False`` — instâncias permanecem mutáveis: há código que
#   atualiza campos in-place.


# Classe-base para todo modelo de config IATexto.
class IATextoBaseModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        validate_assignment=True,
        frozen=False,
    )
