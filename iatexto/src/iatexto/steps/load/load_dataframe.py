from __future__ import annotations
from pathlib import Path
import numpy as np
import pandas as pd
from iatexto.i18n import coded
from iatexto.steps.load.utils.loaders import load as _load_by_extension

# Lê o arquivo de input como DataFrame, despachando pelo loader da
# extensão (csv/xlsx/json/txt-Iramuteq/docx). Os loaders por formato vivem
# em ``utils.loaders`` (uso compartilhado entre pipeline e notebooks/CLI);
# este substep só delega ao dispatcher.


# Carrega o DataFrame: extensão não suportada propaga o ``ValueError``
# original; demais falhas viram ``DataError`` (subclasse de ``Exception``,
# então ``except Exception`` continua pegando, e captável por
# ``except IATextoError``). ``DataError`` é importado dentro da função
# porque ``iatexto.exceptions`` importa este pacote em tempo de módulo —
# importá-lo no topo fecharia um ciclo. Os nomes de coluna saem como
# texto: o ``read_excel`` devolve cabeçalho numérico como ``int`` (``2020``)
# e o resto do app, do wizard ao filtro de variáveis, compara por string.
def load_dataframe(filepath: Path | str) -> pd.DataFrame:
    try:
        df = _load_by_extension(Path(filepath))
    except ValueError:
        raise
    except Exception as exc:
        from iatexto.exceptions import DataError

        raise coded(DataError, "fileLoadFailed", error=exc) from exc
    df.columns = [str(c) for c in df.columns]
    return _tipos_mistos_como_texto(_inteiros_sem_decimal(df))


# Coluna decimal cujos valores são todos inteiros vira texto sem ".0", com o
# ausente preservado. O pandas promove a coluna de inteiros a decimal quando
# falta um valor, e a categoria virava ``idade_34.0``; uma 0/1 com ausente
# virava ``flag_0.0`` e ``flag_1.0``. Texto, e não ``Int64``: o ``pd.NA``
# dele não passa pelo JSON da API, e o χ² já lê os metadados como texto.
def _inteiros_sem_decimal(df: pd.DataFrame) -> pd.DataFrame:
    for coluna in df.columns:
        valores = df[coluna]
        if valores.dtype.kind != "f":
            continue
        presentes = valores.dropna()
        if presentes.empty or not (np.isfinite(presentes) & (presentes % 1 == 0)).all():
            continue
        df[coluna] = valores.map(lambda v: str(int(v)), na_action="ignore").astype("str")
    return df


# Coluna que mistura texto com outros tipos (``2025`` e ``"2025"``, ou
# números e "não informado") vira toda texto, com o ausente preservado.
# Misturada, o mesmo valor contava duas vezes e a gravação em parquet
# falhava. Número inteiro sai sem ".0", como em ``_inteiros_sem_decimal``.
def _tipos_mistos_como_texto(df: pd.DataFrame) -> pd.DataFrame:
    for coluna in df.columns:
        valores = df[coluna]
        if valores.dtype != object:
            continue
        tipos = {isinstance(v, str) for v in valores.dropna()}
        if tipos == {True, False}:
            df[coluna] = valores.map(_valor_como_texto, na_action="ignore")
    return df


# Um valor como texto; decimal inteiro (``34.0``) sai como ``34``.
def _valor_como_texto(valor: object) -> str:
    if isinstance(valor, float) and np.isfinite(valor) and valor % 1 == 0:
        return str(int(valor))
    return str(valor)
