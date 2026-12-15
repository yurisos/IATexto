from iatexto.steps.preprocess.step_orchestration import PreprocessStage, preprocess_corpus

# Subpacote de preprocessamento de texto.
#
# O pacote contém o orquestrador (``step_orchestration.py``) + as 5
# subetapas, na ordem: ``segment.py``, ``clean_regex.py``,
# ``stopwords.py``, ``tokenize.py``, ``report.py``. Onde estão os helpers:
#
# - ``PreProcessadorTexto`` → inline em ``tokenize`` (único
#   consumidor)
# - ``_load_lemma_dict`` / ``_load_stopwords`` → ``iatexto.steps.preprocess.utils.resources``
#   (compartilhado com testes externos e legível fora do pipeline)
#
# Superfície pública:
#
#     >>> from iatexto.steps.preprocess import PreprocessStage, preprocess_corpus


__all__ = [
    "PreprocessStage",
    "preprocess_corpus",
]
