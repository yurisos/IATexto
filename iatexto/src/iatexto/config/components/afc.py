from __future__ import annotations
from typing import Any
from pydantic import Field
from iatexto.config.base import IATextoBaseModel

# Configuração da análise de correspondência (AFC).


# Knobs para o plot AFC (``utils/afc_iatexto.py``).
class AFCConfig(IATextoBaseModel):
    exibir_topicos: int = Field(default=1, ge=0, le=1)
    exibir_palavras: int = Field(default=1, ge=0, le=1)
    exibir_metadados: int = Field(default=1, ge=0, le=1)
    metadados_selecionados: list[Any] | None = Field(default=None)
    font_scaler: float = Field(default=1.0, gt=0.0)
    reduzir_extremos: int = Field(default=0, ge=0, le=1)
