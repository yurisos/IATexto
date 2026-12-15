from iatexto.steps.load.step_orchestration import LoadStage, load_corpus

# Subpacote de ingestão de dados. Entry point único: ``LoadStage`` (e a
# função pura ``load_corpus`` que ele envolve), composta pelos substeps
# ``step1a..step1d``.

__all__ = ["LoadStage", "load_corpus"]
