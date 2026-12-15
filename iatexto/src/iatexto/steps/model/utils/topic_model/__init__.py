from iatexto.steps.model.utils.topic_model.core import ModelagemTopicos

# Modelagem de tópicos — classe pós-fit + mixins de API.
#
# O "miolo" de model: a classe ``ModelagemTopicos`` com seus 8
# mixins, os builders de rede ``RedeTopicos`` / ``RedePalavras`` e os assets
# HTML/Jinja. O step em si (``iatexto.steps.model``) fica só com a
# orquestração do pipeline + os substeps puros.
#
# Esta classe é a saída pós-fit do pacote ``model`` — a API HTTP e endpoints de
# refinamento (``api/internal/results.py``, ``api/routes.py``) chamam
# métodos diretamente nela:
#
#     >>> modelo.fundir_topicos(distancia_corte=1.2)
#     >>> modelo.reduzir_outliers_similaridade(min_similaridade=0.3)
#     >>> modelo.set_novos_rotulos({0: "rotulo"})


__all__ = ["ModelagemTopicos"]
