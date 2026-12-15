from __future__ import annotations
import contextlib
import json
import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

# Persistência de artifacts por stage baseada em arquivos.
#
# Stage outputs vão pra disco como arquivos NOMEADOS (1 por chave do
# Context), em vez de um único pickle monolítico. Cada stage tem sua
# própria pasta com um ``manifest.json`` listando as chaves + tipo +
# serializer usado.
#
# Substeps NÃO conhecem arquivos. ``Stage.persist()`` (definido na
# ABC do orchestrator) chama as funções deste módulo. Stages com
# requisito especial (SentenceTransformer.modelo no EmbedStage) podem
# override seu próprio ``persist``/``load`` sem alterar este módulo.
#
# Despacho de serializador é por TIPO (não por nome de chave):
#   - pd.DataFrame / pd.Series      → parquet (com marker pra Series)
#   - scipy.sparse                   → npz
#   - np.ndarray                     → npy
#   - str/int/float/bool/None        → json
#   - dict[str, json-safe]           → json
#   - list/tuple json-safe           → json
#   - set                            → joblib (perde ordem; conservador)
#   - dict com chave não-str         → joblib (json colapsaria pra str)
#   - resto (sklearn, BERTopic, ...) → joblib (compress=3 sempre)
#
# Compressão joblib: ``compress=3`` por padrão, para poupar disco. Read
# barely afetado; write ~2x mais lento em objetos grandes. Detectar
# tamanho antes (pra compress condicional) exigia 2-pass que dobraria
# o pico de memória — não vale. Um stage pode pedir outro nível pelo
# atributo ``Stage.joblib_compress``: o modelo é regravado a cada
# refino e vai sem compressão.


MANIFEST_FILENAME = "manifest.json"
MANIFEST_VERSION = 1

# Nível de compressão joblib aplicado a todas as escritas .joblib. O
# nível 3 do zlib é o ponto ideal: ~50% de redução de tamanho, ~2x de
# penalidade na escrita, penalidade de leitura desprezível.
JOBLIB_COMPRESS_LEVEL = 3

# Compressão de toda tabela em parquet: sem perda, cerca de um terço menor
# que o ``snappy`` padrão do pandas, com tempo de leitura e de escrita
# equivalente. O codec fica no próprio arquivo; a leitura aceita os dois.
PARQUET_COMPRESSION = "zstd"


# ---------------------------------------------------------------------- #
# Detecção de tipo                                                       #
# ---------------------------------------------------------------------- #


# Normaliza recursivamente sets→listas ordenadas, tuples→listas, chaves
# de dict→str (quando seguro). Usado só no caminho json; tipos que
# perdem informação (sets, dicts com chave não-str) são roteados pra
# joblib lá em cima, então essa normalização é no-op para os casos que
# chegam aqui.
def _to_json_safe(value: Any) -> Any:
    if isinstance(value, set):
        return sorted(value, key=str)
    if isinstance(value, tuple):
        return [_to_json_safe(v) for v in value]
    if isinstance(value, list):
        return [_to_json_safe(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _to_json_safe(v) for k, v in value.items()}
    return value


# True se e somente se o valor, após a normalização de _to_json_safe,
# faz round-trip por ``json``. Conservador — tudo que falha é roteado
# pra joblib.
def _is_json_safe(value: Any) -> bool:
    try:
        json.dumps(_to_json_safe(value))
        return True
    except (TypeError, ValueError):
        return False


def detect_serializer(value: Any) -> str:
    # Imports lazy — mantém o módulo leve quando usado em ambientes de
    # teste sem scipy/numpy.
    import numpy as np
    import pandas as pd
    from scipy.sparse import issparse

    if value is None:
        return "json"
    if isinstance(value, pd.DataFrame):
        return "parquet"
    if isinstance(value, pd.Series):
        return "parquet"
    if issparse(value):
        return "npz"
    if isinstance(value, np.ndarray):
        # ``np.save(allow_pickle=False)`` rejeita arrays de dtype object
        # (typicamente strings, listas, ou tuplas). Roteamos esses pra
        # joblib — npy só lida com dtypes numéricos puros.
        if value.dtype == object:
            return "joblib"
        return "npy"
    if isinstance(value, (str, int, float, bool)):
        return "json"
    if isinstance(value, dict):
        # dict[non-str, ...] perderia o tipo da chave em JSON. Joblib.
        if not all(isinstance(k, str) for k in value):
            return "joblib"
        return "json" if _is_json_safe(value) else "joblib"
    if isinstance(value, (list, tuple)):
        return "json" if _is_json_safe(value) else "joblib"
    if isinstance(value, set):
        # Set perde ordem ao virar lista no JSON; reverter pra set no
        # read precisa de marker — joblib é menos surpresa.
        return "joblib"
    return "joblib"


# ---------------------------------------------------------------------- #
# Escrita                                                                #
# ---------------------------------------------------------------------- #


def write_value(
    value: Any, folder: Path, key: str, compress: int = JOBLIB_COMPRESS_LEVEL
) -> dict:
    folder.mkdir(parents=True, exist_ok=True)
    fmt = detect_serializer(value)
    writers = {
        "json": _write_json,
        "parquet": _write_parquet,
        "npz": _write_npz,
        "npy": _write_npy,
        "joblib": lambda v, f, k: _write_joblib(v, f, k, compress),
    }
    if fmt not in writers:
        raise ValueError(f"Unsupported format from detect_serializer: {fmt!r}")
    # Tenta o serializador escolhido por tipo; se falhar (parquet com
    # coluna heterogênea, npy com dtype object, etc.), cai pra joblib
    # como fallback universal. Mantém o sistema robusto a casos extremos
    # sem precisar de allow-list manual por chave.
    try:
        return writers[fmt](value, folder, key)
    except Exception as exc:
        if fmt == "joblib":
            raise
        import logging

        logging.getLogger(__name__).warning(
            "Serializer %r failed for key %r (%s); falling back to joblib.",
            fmt,
            key,
            exc,
        )
        # Limpa um possível arquivo parcial do serializador tentado.
        for ext in (".json", ".parquet", ".npz", ".npy"):
            stale = folder / f"{key}{ext}"
            if stale.exists():
                with contextlib.suppress(OSError):
                    stale.unlink()
        return _write_joblib(value, folder, key, compress)


def _write_json(value: Any, folder: Path, key: str) -> dict:
    path = folder / f"{key}.json"
    safe = _to_json_safe(value)
    path.write_text(
        json.dumps(safe, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return {
        "serializer": "json",
        "file": path.name,
        "size_bytes": path.stat().st_size,
    }


def _write_parquet(value: Any, folder: Path, key: str) -> dict:
    import pandas as pd

    path = folder / f"{key}.parquet"
    if isinstance(value, pd.Series):
        col_name = str(value.name) if value.name is not None else "value"
        df = value.to_frame(name=col_name)
        marker: dict[str, Any] = {"pd_type": "Series", "col": col_name}
    else:
        df = value
        marker = {"pd_type": "DataFrame"}
    df.to_parquet(path, compression=PARQUET_COMPRESSION)
    return {
        "serializer": "parquet",
        "file": path.name,
        "size_bytes": path.stat().st_size,
        **marker,
    }


def _write_npz(value: Any, folder: Path, key: str) -> dict:
    from scipy.sparse import save_npz

    path = folder / f"{key}.npz"
    save_npz(path, value)
    return {
        "serializer": "npz",
        "file": path.name,
        "size_bytes": path.stat().st_size,
    }


def _write_npy(value: Any, folder: Path, key: str) -> dict:
    import numpy as np

    path = folder / f"{key}.npy"
    # ``allow_pickle=False`` — arrays de objetos arbitrários deveriam
    # cair em joblib, não npy.
    np.save(path, value, allow_pickle=False)
    return {
        "serializer": "npy",
        "file": path.name,
        "size_bytes": path.stat().st_size,
    }


# Grava em ``.tmp`` e só troca pelo nome final com o dump completo. Um
# pickle que falha no meio deixava o ``.joblib`` truncado sob um manifesto
# que ainda o listava, e o próximo load quebrava com ``EOFError``; assim
# a versão anterior fica intacta.
def _write_joblib(
    value: Any, folder: Path, key: str, compress: int = JOBLIB_COMPRESS_LEVEL
) -> dict:
    import joblib

    path = folder / f"{key}.joblib"
    tmp = path.with_name(f"{path.name}.tmp")
    try:
        joblib.dump(value, tmp, compress=compress)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    return {
        "serializer": "joblib",
        "file": path.name,
        "size_bytes": path.stat().st_size,
        "compress": compress,
    }


# ---------------------------------------------------------------------- #
# Leitura                                                                #
# ---------------------------------------------------------------------- #


def read_value(folder: Path, manifest_entry: Mapping[str, Any]) -> Any:
    serializer = manifest_entry["serializer"]
    path = folder / manifest_entry["file"]
    if not path.exists():
        raise FileNotFoundError(f"Artifact file missing: {path} (manifest claimed it exists)")
    if serializer == "json":
        return _read_json(path)
    if serializer == "parquet":
        return _read_parquet(path, manifest_entry)
    if serializer == "npz":
        return _read_npz(path)
    if serializer == "npy":
        return _read_npy(path)
    if serializer == "joblib":
        return _read_joblib(path)
    raise ValueError(f"Unknown serializer in manifest: {serializer!r}")


def _read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _read_parquet(path: Path, entry: Mapping[str, Any]) -> Any:
    import pandas as pd

    df = pd.read_parquet(path)
    if entry.get("pd_type") == "Series":
        col = entry.get("col", "value")
        if col in df.columns:
            return df[col]
        # Fallback — primeira coluna.
        return df.iloc[:, 0]
    return df


def _read_npz(path: Path) -> Any:
    from scipy.sparse import load_npz

    return load_npz(path)


def _read_npy(path: Path) -> Any:
    import numpy as np

    return np.load(path, allow_pickle=False)


def _read_joblib(path: Path) -> Any:
    import joblib

    return joblib.load(path)


# ---------------------------------------------------------------------- #
# Manifest                                                               #
# ---------------------------------------------------------------------- #


@dataclass(frozen=True)
class StageManifest:
    stage: str
    version: int
    keys: dict[str, dict]  # chave → dict de entrada do manifest

    @classmethod
    def empty(cls, stage: str) -> StageManifest:
        return cls(stage=stage, version=MANIFEST_VERSION, keys={})


def write_manifest(folder: Path, manifest: StageManifest) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / MANIFEST_FILENAME
    payload = {
        "stage": manifest.stage,
        "version": manifest.version,
        "keys": manifest.keys,
    }
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def read_manifest(folder: Path) -> StageManifest | None:
    path = folder / MANIFEST_FILENAME
    if not path.exists():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("version") != MANIFEST_VERSION:
        return None
    return StageManifest(
        stage=data["stage"],
        version=data["version"],
        keys=data["keys"],
    )


# Lê uma chave do manifesto de ``<raiz>/<stage>/``, opcionalmente
# projetando uma coluna de um DataFrame.
#
# Serve às instâncias que os stages persistem com atributos ELIDIDOS —
# aqueles cujo conteúdo já é artefato de alguma stage e que, guardados
# dentro do joblib, gravariam o mesmo dado uma segunda vez. Na releitura
# o atributo vem daqui, da única cópia que existe.
#
# Devolve None quando o artefato não está lá: projeto gravado por uma
# versão anterior, ou stage invalidada. É o mesmo valor que o atributo
# teria antes de existir elisão, então o consumidor não vê um modo novo
# de falhar.
def read_elided(raiz: Path, stage: str, chave: str, coluna: str | None = None) -> Any:
    manifest = read_manifest(raiz / stage)
    if manifest is None or chave not in manifest.keys:
        return None
    try:
        valor = read_value(raiz / stage, manifest.keys[chave])
    except (OSError, ValueError, KeyError) as exc:
        import logging

        logging.getLogger(__name__).warning(
            "Artefato %s/%s ilegível (%s); atributo elidido fica None.", stage, chave, exc
        )
        return None
    if coluna is not None and valor is not None:
        return valor[coluna]
    return valor


# Abre uma chave ``.npy`` de ``<raiz>/<stage>/`` mapeada em memória, só
# leitura: o arquivo não é carregado inteiro, e as páginas lidas voltam
# ao sistema quando o array sai de escopo. Serve aos vetores originais da
# Etapa 05, que a geometria semântica da 06 lê em blocos e não guarda na
# sessão. None quando a chave não existe ou não é ``.npy``.
def open_npy_mmap(raiz: Path, stage: str, chave: str) -> Any:
    manifest = read_manifest(raiz / stage)
    if manifest is None or chave not in manifest.keys:
        return None
    entrada = manifest.keys[chave]
    if entrada.get("serializer") != "npy":
        return None
    import numpy as np

    try:
        return np.load(raiz / stage / entrada["file"], mmap_mode="r", allow_pickle=False)
    except (OSError, ValueError) as exc:
        import logging

        logging.getLogger(__name__).warning(
            "Artefato %s/%s ilegível (%s).", stage, chave, exc
        )
        return None


# Apaga de ``folder`` os arquivos que o manifesto não lista.
#
# Uma pasta de stage acumulava arquivos de chaves que deixaram de
# existir: o serializador de uma chave muda (parquet → joblib), ou a
# chave sai dos ``outputs`` do stage, e o arquivo antigo ficava lá para
# sempre, contado no tamanho do projeto e sem nada que voltasse a lê-lo.
# Chamado no fim de ``Stage.persist``, quando o manifesto recém-escrito
# é, por definição, a lista completa do que a pasta deve conter.
def prune_unlisted(folder: Path, manifest: StageManifest) -> int:
    mantidos = {e["file"] for e in manifest.keys.values()} | {MANIFEST_FILENAME}
    removidos = 0
    for arquivo in folder.iterdir():
        if not arquivo.is_file() or arquivo.name in mantidos:
            continue
        try:
            arquivo.unlink()
            removidos += 1
        except OSError:
            continue
    return removidos


def has_stage_artifacts(folder: Path) -> bool:
    return (folder / MANIFEST_FILENAME).exists()


__all__ = [
    "JOBLIB_COMPRESS_LEVEL",
    "MANIFEST_FILENAME",
    "MANIFEST_VERSION",
    "StageManifest",
    "detect_serializer",
    "has_stage_artifacts",
    "prune_unlisted",
    "read_elided",
    "read_manifest",
    "read_value",
    "write_manifest",
    "write_value",
]
