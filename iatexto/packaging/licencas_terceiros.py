import re
import shutil
import sys
from importlib import metadata
from pathlib import Path
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

# Reúne as licenças das bibliotecas Python embarcadas no executável.
#
# O PyInstaller só leva os metadados de parte dos pacotes, e com eles as
# licenças. Este script percorre as dependências do ``iatexto`` (diretas e
# indiretas), copia os arquivos de licença de cada uma para uma subpasta
# própria e escreve ``LISTA.md`` com nome, versão e licença declarada.
#
# Uso: python licencas_terceiros.py PASTA_DE_SAIDA

PACOTE = "iatexto"
EXTRAS = ("api",)
ARQUIVO_DE_LICENCA = re.compile(r"(licen[sc]e|copying|notice|authors)", re.IGNORECASE)


# Nomes das dependências de uma distribuição que valem neste ambiente.
def dependencias(dist: metadata.Distribution, extras: tuple[str, ...]) -> list[Requirement]:
    ativos = []
    for texto in dist.requires or []:
        req = Requirement(texto)
        if req.marker is None or any(req.marker.evaluate({"extra": e}) for e in ("", *extras)):
            ativos.append(req)
    return ativos


# Percorre as dependências a partir do pacote, sem repetir; uma que não está
# instalada (opcional de outro sistema) fica de fora.
def fecho_de_dependencias() -> list[metadata.Distribution]:
    vistas: dict[str, metadata.Distribution] = {}
    visitados: set[tuple[str, tuple[str, ...]]] = set()
    fila = [(PACOTE, EXTRAS)]
    while fila:
        nome, extras = fila.pop()
        chave = (canonicalize_name(nome), tuple(sorted(extras)))
        if chave in visitados:
            continue
        visitados.add(chave)
        try:
            dist = metadata.distribution(nome)
        except metadata.PackageNotFoundError:
            continue
        vistas[chave[0]] = dist
        fila += [(r.name, tuple(r.extras)) for r in dependencias(dist, extras)]
    vistas.pop(canonicalize_name(PACOTE), None)
    return [vistas[n] for n in sorted(vistas)]


# Licença declarada nos metadados: expressão SPDX, classificadores ou a
# primeira linha do campo livre.
def licenca_declarada(dist: metadata.Distribution) -> str:
    meta = dist.metadata
    if meta.get("License-Expression"):
        return meta["License-Expression"]
    classes = [c.split(" :: ")[-1] for c in meta.get_all("Classifier") or [] if c.startswith("License ::")]
    if classes:
        return "; ".join(classes)
    return (meta.get("License") or "").strip().split("\n")[0][:80] or "ver os arquivos"


# Copia os arquivos de licença de uma distribuição; devolve quantos. Nomes
# iguais em subpastas diferentes levam a subpasta no nome.
def copiar_licencas(dist: metadata.Distribution, destino: Path) -> int:
    arquivos = [f for f in dist.files or []
                if ".dist-info" in f.parts[0] and ARQUIVO_DE_LICENCA.search(f.name) and f.locate().is_file()]
    for arquivo in arquivos:
        partes = [p for p in arquivo.parts[1:] if p != "licenses"]
        destino.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(arquivo.locate(), destino / "__".join(partes))
    return len(arquivos)


# Grava a pasta inteira e devolve os pacotes que não trazem arquivo de licença.
def gerar(saida: Path) -> list[str]:
    shutil.rmtree(saida, ignore_errors=True)
    saida.mkdir(parents=True)
    linhas, sem_arquivo = [], []
    for dist in fecho_de_dependencias():
        nome = dist.metadata["Name"]
        if not copiar_licencas(dist, saida / f"{nome}-{dist.version}"):
            sem_arquivo.append(nome)
        linhas.append(f"| {nome} | {dist.version} | {licenca_declarada(dist)} |")
    cabecalho = ["# Bibliotecas Python embarcadas", "",
                 "Cada pasta traz os arquivos de licença distribuídos com a biblioteca.", "",
                 "| Biblioteca | Versão | Licença declarada |", "| --- | --- | --- |"]
    (saida / "LISTA.md").write_text("\n".join([*cabecalho, *linhas, ""]), encoding="utf-8")
    print(f"{len(linhas)} bibliotecas; sem arquivo de licença no pacote: {', '.join(sem_arquivo) or 'nenhuma'}")
    return sem_arquivo


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Uso: python licencas_terceiros.py PASTA_DE_SAIDA")
    gerar(Path(sys.argv[1]))
