from __future__ import annotations
import pandas as pd

# Constrói a string de relatório legível do carregamento — pura formatação
# a partir dos primitivos já calculados, sem I/O. O caller decide o que
# fazer com o retorno (o stage o envia ao log em nível INFO).


# Monta o relatório textual: nome do arquivo, pasta de saída, dimensões,
# colunas, a procedência da coluna de corpus e amostra do primeiro/último
# texto. A linha de procedência é o registro em log da decisão que a
# Etapa 01 mostra na UI — sem ela, um corpus lido da coluna errada só
# aparece muito depois, como resultado estranho.
def build_load_report(
    *,
    nome_arquivo: str,
    output_folder: str,
    df: pd.DataFrame,
    textos: pd.Series,
    coluna_origem: str = "Texto",
    motivo: str = "nome IATexto",
    n_descartados: int = 0,
) -> str:
    relatorio = (
        f"Nome do arquivo: {nome_arquivo}\n\n"
        f"Pasta de saída: {output_folder!s}\n\n"
        f"Banco de dados: {df.shape[0]} textos e "
        f"{(df.shape[1] - 1)} variáveis\n\n"
        f"Coluna de texto: {coluna_origem!r} ({motivo})\n\n"
        f"Colunas da base de dados: {df.columns.tolist()}\n\n"
    )
    if n_descartados:
        relatorio += f"Linhas descartadas por não terem texto: {n_descartados}\n\n"
    if not textos.empty:
        relatorio += f"Primeiro registro de texto: {textos.iloc[0][:100]}...\n\n"
        relatorio += f"Último registro de texto: {textos.iloc[-1][:100]}...\n\n"
    return relatorio
