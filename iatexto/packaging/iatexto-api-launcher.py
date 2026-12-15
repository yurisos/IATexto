"""PyInstaller entry point for the IATexto API server.

Wraps ``iatexto.api.app:main`` so PyInstaller has a single ``.py``
script to analyse — it can't follow the console_scripts entry point
declared in ``pyproject.toml``.

Also pre-configures ``PLAYWRIGHT_BROWSERS_PATH`` to a folder shipped
alongside the bundled exe (``_internal/playwright_browsers``), so the
PDF export works on a machine that never ran ``playwright install``.

The same trick is applied to the HuggingFace + spaCy caches: when models
are bundled, they live next to the exe and the env vars point at them so
first-launch is offline-friendly.

Multiprocessing inside a frozen bundle
--------------------------------------
``joblib.Parallel(n_jobs=-1)`` defaults to the ``loky`` backend, which
spawns child Python interpreters. In a PyInstaller ``--onedir``
bundle there's no Python interpreter visible — only ``iatexto-api.exe``
— so the workers crash with "A worker process managed by the executor
was unexpectedly terminated". This blew up our PDF export
(``utils/chi2_iatexto.py`` parallelises chi² over topic × vocab).

We defuse it two ways:

1. ``multiprocessing.freeze_support()`` BEFORE any heavy imports.
   This is the official PyInstaller recipe; the bootstrapper detects
   when the exe is being re-launched as a worker and turns it into
   one.

2. ``JOBLIB_MULTIPROCESSING=0`` env var (set if not already there).
   Forces joblib to fall back to sequential execution. Slower but
   100% reliable inside the bundle.

If we ever wire a true freeze-friendly multiprocessing path (worth
~3× speed-up on chi² for large corpora), drop the env var. The
``freeze_support()`` call must remain.
"""

from __future__ import annotations
import multiprocessing
import os
import sys
from pathlib import Path

# Must run BEFORE any imports that might spawn workers (which is
# basically anything that touches numpy/sklearn/joblib transitively).
# Idempotent + cheap when not running as a frozen worker.
multiprocessing.freeze_support()

# Belt-and-suspenders: even if a worker tries to spawn, force it
# sequential. Caller can override by setting the env var explicitly
# before launching.
os.environ.setdefault("JOBLIB_MULTIPROCESSING", "0")
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "1")


def _bundle_root() -> Path:
    """Return the folder containing the running exe.

    PyInstaller's onedir layout puts the binary at the top of an
    ``app/`` folder (e.g. ``iatexto-api/iatexto-api.exe``), with all
    runtime resources under ``_internal/``. ``sys.frozen`` is set when
    we're running from the bundle.
    """
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    # Source-mode (during development); resolve relative to repo root.
    return Path(__file__).resolve().parent.parent


def _configure_browser_paths() -> None:
    """Steer Playwright (and any kaleido leftovers) to the bundled
    browser cache so the PDF export endpoint works without the user
    ever running ``playwright install`` post-install."""
    root = _bundle_root()
    pw_dir = root / "_internal" / "playwright_browsers"
    print(f"[launcher] bundle root: {root}", file=sys.stderr, flush=True)
    print(
        f"[launcher] playwright_browsers exists={pw_dir.exists()} path={pw_dir}",
        file=sys.stderr,
        flush=True,
    )
    if pw_dir.exists():
        os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(pw_dir)
        for entry in pw_dir.iterdir():
            print(f"[launcher]   {entry.name}", file=sys.stderr, flush=True)
        print(
            f"[launcher] PLAYWRIGHT_BROWSERS_PATH={os.environ['PLAYWRIGHT_BROWSERS_PATH']}",
            file=sys.stderr,
            flush=True,
        )
    else:
        print(
            "[launcher] WARN: no bundled playwright_browsers; PDF export will fail.",
            file=sys.stderr,
            flush=True,
        )


def _configure_model_caches() -> None:
    """Mirror the env-var approach for HF + spaCy if their caches
    are bundled next to the exe. It is a no-op when the dirs don't
    exist."""
    root = _bundle_root()
    hf_cache = root / "_internal" / "hf_cache"
    if hf_cache.exists():
        os.environ["HF_HOME"] = str(hf_cache)
        os.environ["TRANSFORMERS_CACHE"] = str(hf_cache / "hub")
    spacy_data = root / "_internal" / "spacy_data"
    if spacy_data.exists():
        os.environ["SPACY_DATA"] = str(spacy_data)


def main() -> None:
    _configure_browser_paths()
    _configure_model_caches()
    # Defer heavy imports until env vars are set — torch/transformers
    # cache the env values at import time.
    from iatexto.api.app import main as run_api

    run_api()


if __name__ == "__main__":
    main()
