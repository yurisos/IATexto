from __future__ import annotations
import csv
import io
import json
import math
import zipfile
from collections.abc import Sequence
from dataclasses import dataclass
import numpy as np
from iatexto.api.internal.nome_de_arquivo import slug
from iatexto.api.internal.planilha import MAX_LINHAS, MEDIA_XLSX, planilha_de_abas
from iatexto.i18n import coded

# Uma ou mais tabelas viram um arquivo nos formatos dos exports:
# ``.xlsx`` com uma aba por tabela e a aba "Sobre"; ``.csv``
# solto quando é uma tabela só (sem "Sobre", que o formato não comporta), ou
# um ``.zip`` com um CSV por tabela e o ``sobre.csv``; ``.json`` com uma
# chave por tabela e a chave ``sobre``. O CSV é o internacional (vírgula,
# ponto decimal, UTF-8 sem BOM), o mesmo do pacote de resultados.

FORMATOS = ("xlsx", "csv", "json")
MEDIA_CSV = "text/csv; charset=utf-8"
MEDIA_ZIP = "application/zip"
MEDIA_JSON = "application/json; charset=utf-8"


# Uma tabela: nome (aba, arquivo no zip, chave no JSON), colunas e linhas.
@dataclass
class Tabela:
    nome: str
    colunas: list[str]
    linhas: list[list]


# O arquivo pronto: conteúdo, tipo de mídia e extensão.
@dataclass
class Arquivo:
    conteudo: bytes
    media: str
    extensao: str


# Tabela grande demais para uma aba do Excel. O router devolve 409 e o menu
# já desabilita o item; isto cobre quem chama a rota direto.
class TabelaForaDoExcel(ValueError):
    pass


# Valor pronto para CSV e JSON: tipos do numpy viram os do Python, e o que
# não é número finito fica vazio.
def _valor(valor):
    if isinstance(valor, np.generic):
        valor = valor.item()
    if isinstance(valor, float) and not math.isfinite(valor):
        return None
    return valor


# Texto CSV de uma tabela (colunas + linhas).
def _csv(colunas: Sequence, linhas: Sequence[Sequence]) -> bytes:
    saida = io.StringIO()
    escritor = csv.writer(saida, lineterminator="\n")
    escritor.writerow(colunas)
    for linha in linhas:
        escritor.writerow(["" if (v := _valor(x)) is None else v for x in linha])
    return saida.getvalue().encode("utf-8")


# Nome de arquivo de uma tabela dentro do zip; nomes repetidos ganham sufixo.
def _nomes_no_zip(tabelas: Sequence[Tabela]) -> list[str]:
    vistos: dict[str, int] = {}
    nomes = []
    for tabela in tabelas:
        base = slug(tabela.nome) or "tabela"
        vistos[base] = vistos.get(base, 0) + 1
        nomes.append(base if vistos[base] == 1 else f"{base}-{vistos[base]}")
    return nomes


# ``.xlsx``: uma aba por tabela, e a "Sobre" por último.
def _xlsx(tabelas: Sequence[Tabela], sobre: Sequence[tuple[str, str]], rotulos: dict) -> Arquivo:
    if any(len(t.linhas) + 1 > MAX_LINHAS for t in tabelas):
        raise coded(
            TabelaForaDoExcel, "tableOverExcelLimit", rows=max(len(t.linhas) for t in tabelas)
        )
    abas = [(t.nome, t.colunas, t.linhas) for t in tabelas]
    abas.append((rotulos["aba"], [rotulos["chave"], rotulos["valor"]], [list(p) for p in sobre]))
    return Arquivo(planilha_de_abas(abas), MEDIA_XLSX, "xlsx")


# ``.csv`` solto (uma tabela) ou ``.zip`` (várias, com o ``sobre.csv``).
def _csv_ou_zip(
    tabelas: Sequence[Tabela], sobre: Sequence[tuple[str, str]], rotulos: dict
) -> Arquivo:
    if len(tabelas) == 1:
        return Arquivo(_csv(tabelas[0].colunas, tabelas[0].linhas), MEDIA_CSV, "csv")
    saida = io.BytesIO()
    with zipfile.ZipFile(saida, "w", zipfile.ZIP_DEFLATED) as zf:
        for nome, tabela in zip(_nomes_no_zip(tabelas), tabelas, strict=True):
            zf.writestr(f"{nome}.csv", _csv(tabela.colunas, tabela.linhas))
        zf.writestr("sobre.csv", _csv([rotulos["chave"], rotulos["valor"]], sobre))
    return Arquivo(saida.getvalue(), MEDIA_ZIP, "zip")


# ``.json``: ``sobre`` como objeto e cada tabela como lista de registros.
def _json(tabelas: Sequence[Tabela], sobre: Sequence[tuple[str, str]]) -> Arquivo:
    corpo: dict = {"sobre": dict(sobre)}
    for tabela in tabelas:
        corpo[tabela.nome] = [
            {c: _valor(v) for c, v in zip(tabela.colunas, linha, strict=False)}
            for linha in tabela.linhas
        ]
    texto = json.dumps(corpo, ensure_ascii=False, indent=1, allow_nan=False)
    return Arquivo(texto.encode("utf-8"), MEDIA_JSON, "json")


# Monta o arquivo. ``rotulos`` traz os textos da "Sobre" no idioma do
# export: ``aba``, ``chave`` e ``valor``.
def arquivo_de_tabelas(
    tabelas: Sequence[Tabela],
    sobre: Sequence[tuple[str, str]],
    formato: str,
    rotulos: dict,
) -> Arquivo:
    if formato == "xlsx":
        return _xlsx(tabelas, sobre, rotulos)
    if formato == "csv":
        return _csv_ou_zip(tabelas, sobre, rotulos)
    if formato == "json":
        return _json(tabelas, sobre)
    raise ValueError(f"formato desconhecido: {formato}")


__all__ = ["FORMATOS", "Arquivo", "Tabela", "TabelaForaDoExcel", "arquivo_de_tabelas"]
