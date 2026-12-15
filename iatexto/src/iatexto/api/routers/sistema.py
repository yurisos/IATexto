from __future__ import annotations
import os
import warnings
import torch
from fastapi import APIRouter
from iatexto.steps.embed.encode import (
    configurar_gpu_deterministica,
    nucleos_da_maquina,
)

# Router do sistema: qual PyTorch o backend carregou e se a GPU responde.
#
# A aba Processamento das Configurações lê isto depois de reiniciar o
# backend com a variante CUDA (``IATEXTO_TORCH_DIR``, ver
# ``packaging/rthook_torch_externo.py``): o processo que vai rodar a
# Etapa 05 é quem diz se a placa funciona, não um teste à parte.

router = APIRouter(prefix="/api")


# Nome da placa e um cálculo curto nela, já no modo determinístico da
# Etapa 05 (precisa vir antes da primeira conta na placa); o erro, se
# houver, vai como texto. ``is_available`` avisa por ``warnings`` quando o driver é velho
# demais para a variante, e esse aviso é o motivo mais útil para a tela.
def _testar_gpu() -> tuple[str | None, str | None]:
    with warnings.catch_warnings(record=True) as avisos:
        warnings.simplefilter("always")
        disponivel = torch.cuda.is_available()
    if not disponivel:
        motivo = str(avisos[-1].message) if avisos else None
        return None, motivo
    try:
        configurar_gpu_deterministica()
        matriz = torch.ones(256, 256, device="cuda")
        float((matriz @ matriz).sum())
        torch.cuda.synchronize()
    except Exception as exc:
        return None, f"{type(exc).__name__}: {exc}"
    return torch.cuda.get_device_name(0), None


# Versão do torch carregado, CUDA da variante (``None`` na CPU), placa em
# uso e motivo de falha. ``aviso`` vem do runtime hook quando a pasta
# pedida foi recusada e o backend seguiu com a CPU.
@router.get("/sistema/torch")
def torch_carregado() -> dict[str, str | bool | None]:
    gpu, erro = _testar_gpu() if torch.version.cuda else (None, None)
    return {
        "versao": torch.__version__,
        "cuda": torch.version.cuda,
        "gpu": gpu,
        "gpuDisponivel": gpu is not None,
        "erro": erro,
        "aviso": os.environ.get("IATEXTO_TORCH_AVISO") or None,
    }


# Núcleos lógicos da máquina: o teto de ``workers`` do Doc2Vec e de
# ``n_jobs`` do UMAP na Etapa 05. Projeto vindo de máquina maior roda
# rebaixado a este teto (``nucleos_da_maquina``).
@router.get("/sistema/nucleos")
def nucleos() -> dict[str, int]:
    return {"nucleos": nucleos_da_maquina()}


__all__ = ["router"]
