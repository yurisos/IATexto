# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for the IATexto API server.

Builds a ``--onedir`` distribution at ``packaging/dist/iatexto-api/``
with ``iatexto-api.exe`` at the top and all Python deps + native
libs under ``_internal/``, except PyTorch, which goes to ``torch-cpu/``
beside them (see the PyTorch block below). The folder is meant to be copied wholesale
into the Electron installer's ``resources/backend/`` directory by
electron-builder's ``extraResources`` config.

Run from the iatexto repo root:

    .venv\\Scripts\\pyinstaller.exe packaging/iatexto-api.spec --noconfirm

Iteration tip: when imports fail at runtime, add the missing module
to ``hiddenimports`` and rebuild. ``collect_all`` already grabs most
sub-packages but ML libs use lazy imports / plugin systems that
defeat static analysis.
"""

import importlib.util
import os
import re
import shutil
import sys
from pathlib import Path
from PyInstaller.utils.hooks import collect_all, collect_data_files, collect_submodules

datas = []
binaries = []
hiddenimports = []


# ----------------------------------------------------------------------
# PyTorch fora do bundle congelado
# ----------------------------------------------------------------------
# O torch é excluído da análise (``excludes``) e vai numa pasta ao lado do
# exe, ``torch-cpu/``, copiada do .venv depois do COLLECT. O runtime hook
# ``rthook_torch_externo.py`` a põe no ``sys.path``, ou põe a variante
# CUDA que o app baixa (``IATEXTO_TORCH_DIR``) quando tem a mesma versão.
# A versão esperada vai para ``_internal/torch_esperado.txt``.
TORCH_PACOTES = ["torch", "torchgen", "functorch"]
TORCH_SITE = Path(importlib.util.find_spec("torch").submodule_search_locations[0]).parent
_versao_torch = re.search(
    r"""__version__\s*=\s*['"]([^'"+]+)""",
    (TORCH_SITE / "torch" / "version.py").read_text(encoding="utf-8"),
).group(1)
_arquivo_versao = Path(workpath) / "torch_esperado.txt"
_arquivo_versao.parent.mkdir(parents=True, exist_ok=True)
_arquivo_versao.write_text(_versao_torch, encoding="utf-8")
datas += [(str(_arquivo_versao), ".")]
print(f"[spec] torch {_versao_torch} fora do bundle, de {TORCH_SITE}")
# As dependências puras do torch ficam no congelado, inteiras: o
# FrozenImporter serve o pacote, e um submódulo que a análise não viu (o
# torch não é analisado) falharia no import tardio. Sem isto, o sympy
# entrava com 572 de 854 módulos, só pelo que outros pacotes importam.
for _dep in ["sympy", "mpmath", "fsspec", "filelock", "typing_extensions"]:
    hiddenimports += collect_submodules(_dep, filter=lambda nome: ".tests" not in nome)


# ----------------------------------------------------------------------
# ML stack — broad collection to survive lazy imports
# ----------------------------------------------------------------------
# ``collect_all`` walks a package and grabs every submodule + data file
# + native binary. Saves us writing dozens of explicit hidden imports.
# Each tuple it returns is (datas, binaries, hiddenimports).
for pkg in [
    # Sentence embeddings stack
    "sentence_transformers",
    "transformers",
    "tokenizers",
    "huggingface_hub",
    "safetensors",
    # spaCy + its native blas backends
    "spacy",
    "spacy_legacy",
    "spacy_loggers",
    "thinc",
    "blis",
    "preshed",
    "cymem",
    "murmurhash",
    "srsly",
    "catalogue",
    "wasabi",
    "confection",
    "weasel",
    "langcodes",
    # Dicionários de lemas (.plzma) do simplemma — sem isto o registry de
    # lematização cai para os 6 idiomas do IRaMuTeQ dentro do bundle.
    "simplemma",
    # BERTopic + its clustering deps
    "bertopic",
    "hdbscan",
    "umap",
    "pynndescent",
    "numba",
    "llvmlite",
    # Plotting
    "plotly",
    "wordcloud",
    "matplotlib",
    # Recorte da fonte de emoji do viewer do pacote (``package_zip.py``).
    "fontTools",
    # Graph viz
    "networkx",
    # Web framework
    "fastapi",
    "starlette",
    "uvicorn",
    "pydantic",
    "pydantic_core",
    # Misc
    "jinja2",
    "click",
    "anyio",
    "h11",
    "httpx",
    "httpcore",
    # Our package
    "iatexto",
]:
    try:
        d, b, h = collect_all(pkg)
        datas += d
        binaries += b
        hiddenimports += h
    except Exception as exc:  # pragma: no cover — best effort
        print(f"[spec] could not collect {pkg!r}: {exc}")


# ----------------------------------------------------------------------
# IATexto's own data files (lemma dicts, stopwords)
# ----------------------------------------------------------------------
# Paths are relative to the spec file's directory (set via DISTPATH).
# When the spec runs from ``iatexto/``, these resolve correctly.
datas += [
    # Recursos linguísticos (lemma dicts + stopwords) — step2
    (
        "../src/iatexto/steps/preprocess/utils/lemma_dicts",
        "iatexto/steps/preprocess/utils/lemma_dicts",
    ),
    (
        "../src/iatexto/steps/preprocess/utils/stopwords",
        "iatexto/steps/preprocess/utils/stopwords",
    ),
    # Noto Color Emoji em bitmap (CBDT): silhueta dos emojis na nuvem
    # (``model/utils/wordcloud.py``), com a licença OFL ao lado.
    (
        "../src/iatexto/steps/model/utils/fontes",
        "iatexto/steps/model/utils/fontes",
    ),
    # Template Jinja do relatório metodológico (export/report.html)
    (
        "../src/iatexto/api/internal/templates",
        "iatexto/api/internal/templates",
    ),
    # Viewer standalone (pacote de resultados) — JS/CSS buildados pelo
    # Vite do frontend e copiados para cá antes do PyInstaller. Sem
    # ``standalone.js``/``.css``, ``export/package.zip`` falha em runtime,
    # não no build: a pasta sempre existe, só o conteúdo pode faltar.
    (
        "../src/iatexto/api/static/standalone",
        "iatexto/api/static/standalone",
    ),
    # Fontes do app, guardadas no frontend: a TTF da nuvem de palavras e os woff2
    # que o relatório e os HTMLs exportados embutem. ``iatexto/fontes.py``
    # procura ``iatexto/fontes_app`` primeiro.
    (
        "../../iatexto-frontend/src/assets/fonts/iatexto",
        "iatexto/fontes_app",
    ),
    # Catálogos de tradução do frontend (fonte única dos textos). O
    # backend os lê para relatório, CSVs e nomes de arquivo dos exports
    # (``iatexto/i18n.py`` procura ``iatexto/i18n_locales`` primeiro).
    (
        "../../iatexto-frontend/src/i18n/locales",
        "iatexto/i18n_locales",
    ),
]


# ----------------------------------------------------------------------
# Hidden imports that ``collect_all`` typically misses
# ----------------------------------------------------------------------
hiddenimports += [
    # uvicorn picks workers + protocol via string config
    "uvicorn.workers",
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.protocols.websockets.wsproto_impl",
    "uvicorn.loops.auto",
    "uvicorn.loops.asyncio",
    # FastAPI / starlette use these dynamically
    "email_validator",
    "python_multipart",
    "multipart",
    # sklearn lazy-loads sub-modules
    "sklearn.utils._cython_blas",
    "sklearn.neighbors.typedefs",
    "sklearn.neighbors.quad_tree",
    "sklearn.tree",
    "sklearn.tree._utils",
    # scipy.special imports
    "scipy.special.cython_special",
    # Top-level + steps + post-fit topic model surface
    "iatexto.api",
    "iatexto.orchestrator",
    "iatexto.steps",
    "iatexto.steps.load",
    "iatexto.steps.preprocess",
    "iatexto.steps.vectorize",
    "iatexto.steps.embed",
    "iatexto.steps.model",
    "iatexto.steps.model.utils.topic_model",
]
hiddenimports += collect_submodules("iatexto")
hiddenimports += collect_submodules("sklearn")


# ----------------------------------------------------------------------
# Analysis + assembly
# ----------------------------------------------------------------------
a = Analysis(
    ["iatexto-api-launcher.py"],
    pathex=["../src"],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    # O segundo hook importa o torch: vem depois do que o põe no sys.path.
    runtime_hooks=[
        os.path.join(SPECPATH, hook)
        for hook in ["rthook_torch_externo.py"]
        + (["rthook_mac_cpu.py"] if sys.platform == "darwin" else [])
    ],
    excludes=[
        # PyTorch vai em pasta própria (ver o bloco "PyTorch fora do bundle").
        *TORCH_PACOTES,
        # Heavy unused stack.
        "tkinter",
        "PyQt5",
        "PyQt6",
        "PySide2",
        "PySide6",
        "IPython",
        "jupyter",
        "notebook",
        "jupyterlab",
        "ipykernel",
        "ipywidgets",
        "qtconsole",
        # Documentation / dev tools that occasionally get pulled in
        "pytest",
        "pytest_asyncio",
        "hypothesis",
        "syrupy",
        "mypy",
        "ruff",
        "black",
    ],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="iatexto-api",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,           # UPX compression is finicky with PyInstaller; skip.
    console=True,        # Backend logs to stdout/stderr; keep visible for now.
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="iatexto-api",
)

# Pasta do torch CPU ao lado do exe, sem os caches de bytecode do .venv.
_destino_torch = Path(DISTPATH) / "iatexto-api" / "torch-cpu"
shutil.rmtree(_destino_torch, ignore_errors=True)
for _pacote in TORCH_PACOTES:
    shutil.copytree(
        TORCH_SITE / _pacote,
        _destino_torch / _pacote,
        ignore=shutil.ignore_patterns("__pycache__"),
    )
print(f"[spec] torch copiado para {_destino_torch}")
