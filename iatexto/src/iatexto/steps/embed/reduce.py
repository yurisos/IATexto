from __future__ import annotations
import os
import time
from dataclasses import dataclass
from typing import Any
import numpy as np
from numpy.typing import NDArray
from umap import UMAP

# Substep 4c — Redução dimensional via UMAP.
#
# Roda UMAP nos doc_vectors. O resultado serve só ao HDBSCAN: as medidas
# semânticas da Etapa 06 usam os vetores originais (geometria V3), e os
# termos não passam pela redução principal. Os mapas 2D/3D têm um UMAP
# próprio, que projeta documentos e termos (``reduce_to_n_components``).
#
# Expõe duas funções:
#   - :func:`reduce_with_umap`: pipeline principal usado pelo stage
#   - :func:`reduce_to_n_components`: helper genérico para
#     dimensionalidades alvo arbitrárias (usado pelos métodos lazy
#     ``reduzir_vetores_2d/3d`` de ``Embeddings``)
#
# Guard: dimensionalidade alvo precisa ser menor que dim de entrada.
# Em entradas minúsculas, reduz o alvo para 5 numa cópia local —
# ``kwargs_umap`` do caller não é mutado (ver comentário em
# reduce_with_umap).


# Kwargs que o UMAP de fato recebe. Com seed, o umap-learn força
# ``n_jobs=1`` em silêncio (a descida de gradiente paralela não é
# determinística). Quando o usuário pede mais núcleos, a escolha dele
# vale: a seed sai e a projeção deixa de ser reproduzível, como a Etapa
# 05 avisa.
def _kwargs_efetivos(kwargs_umap: dict[str, Any]) -> dict[str, Any]:
    kwargs = dict(kwargs_umap)
    kwargs["n_jobs"] = max(1, min(int(kwargs.get("n_jobs") or 1), os.cpu_count() or 1))
    if kwargs["n_jobs"] != 1:
        kwargs["random_state"] = None
    return kwargs


@dataclass
class ReducerResult:
    doc_vectors_reduzido: NDArray[Any]
    redutor_umap: UMAP


# Roda UMAP em ``doc_vectors``.
def reduce_with_umap(
    doc_vectors: NDArray[Any],
    kwargs_umap: dict[str, Any],
) -> ReducerResult:
    # Copia para não mutar o dict do caller — Embeddings.kwargs_umap
    # precisa manter os valores originais para uso posterior em
    # reduzir_vetores_2d/3d. Cada execução do EmbedStage já parte de
    # um dict fresco (config.umap.model_dump()), mas dentro da mesma
    # execução a mutação contaminaria o objeto persistido.
    kwargs = _kwargs_efetivos(kwargs_umap)
    # Guard: dim alvo precisa ser menor que dim de entrada; rebaixa ao teto.
    if doc_vectors.shape[1] <= kwargs["n_components"]:
        kwargs["n_components"] = max(2, doc_vectors.shape[1] - 1)
        print(
            f"[umap] n_components ajustado para {kwargs['n_components']} — dim de entrada "
            f"({doc_vectors.shape[1]}) <= valor configurado "
            f"({kwargs_umap['n_components']})."
        )
    print(
        f"[umap] Iniciando fit: n_components={kwargs['n_components']}, "
        f"n_neighbors={kwargs.get('n_neighbors')}, "
        f"min_dist={kwargs.get('min_dist')}, "
        f"n_docs={doc_vectors.shape[0]}, dim_entrada={doc_vectors.shape[1]}",
        flush=True,
    )
    umap_model = UMAP(**kwargs)
    _t0 = time.time()
    doc_reduzido = umap_model.fit_transform(doc_vectors)
    print(
        f"[umap] fit_transform concluído em {time.time() - _t0:.1f}s",
        flush=True,
    )
    return ReducerResult(
        doc_vectors_reduzido=np.asarray(doc_reduzido),
        redutor_umap=umap_model,
    )


# Roda um UMAP *separado* em uma dimensionalidade alvo dada.
#
# Usado pelos métodos lazy ``reduzir_vetores_2d/3d`` de
# ``Embeddings`` para gerar projeções de plot. Constrói um UMAP novo
# a cada chamada (não toca no manifold fitado por
# :func:`reduce_with_umap`). NÃO muta o ``kwargs_umap`` do caller.
def reduce_to_n_components(
    doc_vectors: NDArray[Any],
    word_vectors: NDArray[Any],
    kwargs_umap: dict[str, Any],
    n_components: int,
) -> tuple[NDArray[Any], NDArray[Any]]:
    overrides = _kwargs_efetivos(kwargs_umap)
    overrides["n_components"] = n_components
    umap_model = UMAP(**overrides)
    doc_reduzido = umap_model.fit_transform(doc_vectors)
    word_reduzido = umap_model.transform(word_vectors)
    return np.asarray(doc_reduzido), np.asarray(word_reduzido)


# Alias mantido pela compat de imports do stage.
ReduceResult = ReducerResult


def reduce_dimensions(doc_vectors: Any, kwargs_umap: dict) -> ReducerResult:
    return reduce_with_umap(doc_vectors, kwargs_umap)


__all__ = [
    "ReduceResult",
    "ReducerResult",
    "reduce_dimensions",
    "reduce_to_n_components",
    "reduce_with_umap",
]
