from iatexto.steps.model.utils.topic_model import ModelagemTopicos

# Pacote ``model`` — Etapa 06 (Modelagem de tópicos): orquestrador e subetapas.
#
# A classe pós-fit ``ModelagemTopicos`` (com 8 mixins, builders de rede e
# assets HTML) vive em
# :mod:`iatexto.steps.model.utils.topic_model`. Este pacote contém:
#
#   - ``step_orchestration.py``  — ``ModelStage`` + ``model_corpus``
#   - subetapas puras, na ordem: ``clusterize.py``, ``bertopic.py``,
#     ``topics_info.py``, ``similarities.py``, ``topicos_iatexto.py``
#
# Re-export por compat — consumers externos que chamam
# ``from iatexto.steps.model import ModelagemTopicos`` continuam
# funcionando, mas o caminho canônico é
# ``from iatexto.steps.model.utils.topic_model import ModelagemTopicos``.


__all__ = ["ModelagemTopicos"]
