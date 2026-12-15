from __future__ import annotations
import json
import math
from typing import Any
from fastapi.responses import JSONResponse

# Arredondamento da saída.
#
# Todo float que sai do backend, nas respostas da API, no pacote de
# resultados e no GraphML, vai com 6 algarismos significativos, e não 17.
# Algarismos significativos, e não casas decimais, para que valores
# pequenos (vetor próprio bruto, valores-p) não virem 0; seis, e não
# quatro, para não criar empates que mudem a ordem de tabelas ordenadas.
#
# Nunca nos cálculos nem no que o modelo guarda: só na hora de enviar ou
# gravar. Planilhas e CSV ficam com a precisão completa, porque servem
# para reanálise. Inteiros, booleanos, NaN e infinitos passam intactos.

ALGARISMOS_SIGNIFICATIVOS = 6


# ``valor`` com os floats arredondados, percorrendo dicts, listas e tuplas.
# Devolve estruturas novas; a entrada não muda.
def arredondar(valor: Any, algarismos: int = ALGARISMOS_SIGNIFICATIVOS) -> Any:
    if type(valor) is float:
        return _arredondar_float(valor, algarismos)
    if isinstance(valor, dict):
        return {chave: arredondar(item, algarismos) for chave, item in valor.items()}
    if isinstance(valor, list | tuple):
        return [arredondar(item, algarismos) for item in valor]
    return valor


# Um float com ``algarismos`` significativos; NaN e infinitos como vieram.
def _arredondar_float(valor: float, algarismos: int) -> float:
    if not math.isfinite(valor):
        return valor
    return float(f"{valor:.{algarismos}g}")


# JSON UTF-8 de ``dado`` com os floats arredondados.
def json_arredondado(dado: Any) -> str:
    return json.dumps(arredondar(dado), ensure_ascii=False)


# Resposta JSON padrão da API: o conteúdo já passou pelo
# ``jsonable_encoder`` do FastAPI e só falta arredondar antes de render.
class RespostaArredondada(JSONResponse):
    def render(self, content: Any) -> bytes:
        return super().render(arredondar(content))
