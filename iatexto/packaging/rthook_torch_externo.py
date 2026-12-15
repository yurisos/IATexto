from __future__ import annotations
import os
import re
import sys
from pathlib import Path

# Runtime hook do PyInstaller: escolhe a pasta do PyTorch e a põe no
# ``sys.path`` antes de qualquer import do app.
#
# O torch não fica dentro do bundle congelado (``excludes`` no spec): vai
# numa pasta ao lado do exe. A variante CPU vem no app (``torch-cpu/``);
# a CUDA é baixada pelo app e chega por ``IATEXTO_TORCH_DIR``. Uma pasta
# pedida só vale se tiver a versão do build (``torch_esperado.txt``, gravado
# pelo spec), porque o resto do bundle foi congelado contra ela; senão o
# backend segue com a CPU e deixa o motivo em ``IATEXTO_TORCH_AVISO``.
#
# O ``FrozenImporter`` vem antes do ``sys.path``: um módulo que existe no
# bundle nunca é lido da pasta do torch, então anexar no fim basta.
#
# Saída para o resto do backend: ``IATEXTO_TORCH_ATIVO``
# (versão carregada, ex. ``2.12.1+cu132``) e ``IATEXTO_TORCH_AVISO``.

_VERSAO = re.compile(r"""^__version__\s*=\s*['"]([^'"]+)['"]""", re.MULTILINE)


# Versão do torch de uma pasta lida do ``torch/version.py``, sem importar
# nada. ``None`` se a pasta não tem um torch legível.
def _versao_da_pasta(pasta: Path) -> str | None:
    try:
        texto = (pasta / "torch" / "version.py").read_text(encoding="utf-8")
    except OSError:
        return None
    achado = _VERSAO.search(texto)
    return achado.group(1) if achado else None


# Pasta escolhida, versão dela e aviso (ou ``None``). A pedida vence quando
# tem a versão esperada, com qualquer sufixo (``+cpu``, ``+cu132``).
def _escolher_pasta() -> tuple[Path, str | None, str | None]:
    embarcada = Path(sys.executable).resolve().parent / "torch-cpu"
    esperada = (Path(sys._MEIPASS) / "torch_esperado.txt").read_text(encoding="utf-8").strip()
    pedida = os.environ.get("IATEXTO_TORCH_DIR", "").strip()
    if not pedida:
        return embarcada, _versao_da_pasta(embarcada), None
    versao = _versao_da_pasta(Path(pedida))
    if versao and versao.split("+")[0] == esperada:
        return Path(pedida), versao, None
    aviso = f"torch em {pedida} tem versão {versao or 'ilegível'}, esperado {esperada}; usando a CPU"
    return embarcada, _versao_da_pasta(embarcada), aviso


# Aplica a escolha: ``sys.path``, variáveis de saída e uma linha no log.
def _instalar() -> None:
    pasta, versao, aviso = _escolher_pasta()
    sys.path.append(str(pasta))
    os.environ["IATEXTO_TORCH_ATIVO"] = versao or ""
    if aviso:
        os.environ["IATEXTO_TORCH_AVISO"] = aviso
        print(f"[torch] AVISO: {aviso}", file=sys.stderr, flush=True)
    print(f"[torch] {versao or 'ausente'} em {pasta}", file=sys.stderr, flush=True)


_instalar()
