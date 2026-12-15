from __future__ import annotations
from pathlib import Path

# Cria a pasta de saída por execução, no layout
# ``<input_dir>/IATexto - <nome>/<nome>_<N>/`` com ``N`` auto-incrementado.
# Reaproveita a pasta anterior se estiver vazia (runs abortados não deixam
# pasta vazia permanente). Efeito colateral: cria o diretório em disco.


# Resolve o índice ``N`` livre — reusando o anterior se vazio — e cria a
# pasta correspondente em disco.
def setup_output_folder(parent_dir: Path | str, nome_arquivo: str) -> str:
    pasta_analise = Path(parent_dir) / f"IATexto - {nome_arquivo}"
    if not pasta_analise.exists():
        output_folder = pasta_analise / f"{nome_arquivo}_1"
        output_folder.mkdir(parents=True, exist_ok=True)
        return str(output_folder)
    existentes = {p.name for p in pasta_analise.iterdir() if p.is_dir()}
    count = 1
    while f"{nome_arquivo}_{count}" in existentes:
        count += 1
    anterior = pasta_analise / f"{nome_arquivo}_{count - 1}"
    if not anterior.exists() or not any(anterior.iterdir()):
        count -= 1
    output_folder = pasta_analise / f"{nome_arquivo}_{count}"
    output_folder.mkdir(parents=True, exist_ok=True)
    return str(output_folder)
