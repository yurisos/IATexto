from __future__ import annotations
import torch

# Runtime hook do PyInstaller, só no macOS: mantém o PyTorch na CPU. O app
# não oferece processamento em GPU nesse sistema, e o dispositivo registrado
# no projeto e no relatório é a CPU; sem isto, o sentence-transformers
# escolheria a GPU do chip Apple (Metal/MPS) sozinho.
torch.backends.mps.is_available = lambda: False
