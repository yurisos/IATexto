from fastapi import APIRouter
from iatexto.api.routers import (
    coherence,
    exports,
    jobs,
    languages,
    lemma_dict,
    network_layouts,
    refine,
    results,
    sistema,
    view_exports,
    vocabulary,
)

# Agrega os routers de dominio num unico APIRouter para o app incluir.


router = APIRouter()
router.include_router(jobs.router)
router.include_router(results.router)
router.include_router(refine.router)
router.include_router(exports.router)
router.include_router(vocabulary.router)
router.include_router(coherence.router)
router.include_router(languages.router)
router.include_router(lemma_dict.router)
router.include_router(network_layouts.router)
router.include_router(sistema.router)
router.include_router(view_exports.router)

__all__ = ["router"]
