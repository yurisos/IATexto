from __future__ import annotations
import io
import math
import re
import zipfile
from collections.abc import Sequence
import numpy as np
import pandas as pd
from openpyxl import Workbook, load_workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter
from openpyxl.utils.exceptions import InvalidFileException

# Tabelas em .xlsx para quem abre no Excel. A planilha guarda o tipo de cada
# célula, então número continua número em qualquer configuração regional, e
# texto como "=soma" ou "1-2" não vira fórmula nem data, o que nenhum CSV
# garante. Quem usa scripts tem o CSV ao lado (``package.py``).

MEDIA_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

# Limites do formato. Texto maior é cortado na célula pelo próprio openpyxl, e
# tabela maior não vira planilha: nos dois casos o CSV leva os dados inteiros.
MAX_LINHAS = 1_048_576
MAX_COLUNAS = 16_384

_LARGURA_MINIMA = 8
_LARGURA_MAXIMA = 60
_LINHAS_DA_AMOSTRA = 200
_CARACTERES_PROIBIDOS_NA_ABA = re.compile(r"[\[\]:*?/\\]")
_LIMITE_NOME_DA_ABA = 31


# Valor de uma célula: ausente e não finito ficam vazios, e o tipo numérico do
# numpy vira o do Python. O que o formato não representa sai como texto.
def _valor(valor):
    if valor is None or valor is pd.NA or valor is pd.NaT or valor == "":
        return None
    if isinstance(valor, np.generic):
        valor = valor.item()
    if isinstance(valor, float) and not math.isfinite(valor):
        return None
    if isinstance(valor, str):
        return ILLEGAL_CHARACTERS_RE.sub("", valor)
    return valor if isinstance(valor, bool | int | float) else str(valor)


# Linha pronta para a aba. Texto começando com "=" iria como fórmula, e por
# isso passa por uma célula própria, marcada como texto.
def _linha(aba, linha):
    saida = []
    for bruto in linha:
        valor = _valor(bruto)
        if isinstance(valor, str) and valor.startswith("="):
            celula = WriteOnlyCell(aba, value=valor)
            celula.data_type = "s"
            valor = celula
        saida.append(valor)
    return saida


# Largura de cada coluna, pelo cabeçalho e por uma amostra das linhas.
def _larguras(colunas, linhas):
    larguras = [len(str(c)) + 3 for c in colunas]
    for linha in linhas[:_LINHAS_DA_AMOSTRA]:
        for i, valor in enumerate(linha):
            larguras[i] = max(larguras[i], len(str(valor)) if valor is not None else 0)
    return [min(max(n, _LARGURA_MINIMA), _LARGURA_MAXIMA) for n in larguras]


# Escreve uma aba: cabeçalho em negrito e fixo, com filtro, e depois as linhas.
def _escrever_aba(livro, nome, colunas, linhas):
    aba = livro.create_sheet(_CARACTERES_PROIBIDOS_NA_ABA.sub(" ", str(nome))[:_LIMITE_NOME_DA_ABA])
    aba.freeze_panes = "A2"
    for i, largura in enumerate(_larguras(colunas, linhas), 1):
        aba.column_dimensions[get_column_letter(i)].width = largura
    if colunas:
        aba.auto_filter.ref = f"A1:{get_column_letter(len(colunas))}{len(linhas) + 1}"
    negrito = Font(bold=True)
    cabecalho = []
    for coluna in colunas:
        celula = WriteOnlyCell(aba, value=None)
        celula.value = _valor(str(coluna))
        celula.data_type = "s" if celula.value is not None else "n"
        celula.font = negrito
        cabecalho.append(celula)
    aba.append(cabecalho)
    for linha in linhas:
        aba.append(_linha(aba, linha))


# Bytes de um .xlsx com as abas dadas: (nome, colunas, linhas).
def planilha_de_abas(abas: Sequence[tuple[str, Sequence, Sequence[Sequence]]]) -> bytes:
    livro = Workbook(write_only=True)
    for nome, colunas, linhas in abas:
        _escrever_aba(livro, nome, colunas, linhas)
    saida = io.BytesIO()
    livro.save(saida)
    return saida.getvalue()


# Se a tabela cabe nos limites do formato.
def cabe_na_planilha(df: pd.DataFrame, *, index: bool = False) -> bool:
    return len(df) + 1 <= MAX_LINHAS and df.shape[1] + int(index) <= MAX_COLUNAS


# Bytes de um .xlsx com o DataFrame numa aba só. O índice, quando pedido, é a
# primeira coluna.
def planilha_de_tabela(df: pd.DataFrame, nome: str = "Dados", *, index: bool = False) -> bytes:
    colunas = list(df.columns)
    linhas = list(df.itertuples(index=index, name=None))
    if index:
        colunas = [df.index.name or "", *colunas]
    return planilha_de_abas([(nome, colunas, linhas)])


# Texto de uma célula lida: vazio para ausente, e inteiro sem o ".0" que a
# planilha põe em número digitado.
def _texto_da_celula(valor) -> str:
    if valor is None:
        return ""
    if isinstance(valor, float) and valor.is_integer():
        return str(int(valor))
    return str(valor)


# Linhas da primeira aba de um .xlsx, como texto. Arquivo que não é uma
# planilha levanta ``ValueError``.
def linhas_da_planilha(bruto: bytes) -> list[list[str]]:
    try:
        livro = load_workbook(io.BytesIO(bruto), read_only=True, data_only=True)
    except (InvalidFileException, zipfile.BadZipFile, KeyError, OSError) as exc:
        raise ValueError(str(exc)) from exc
    try:
        linhas = livro.worksheets[0].iter_rows(values_only=True)
        return [[_texto_da_celula(v) for v in linha] for linha in linhas]
    finally:
        livro.close()
