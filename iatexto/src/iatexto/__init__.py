from iatexto.config import IATextoConfig
from iatexto.exceptions import (
    CentroidComputationError,
    ConfigurationError,
    DataError,
    EmptyTextFileError,
    IATextoError,
    InvalidManualTopicsError,
    ModelingError,
    VectorizationError,
)
from iatexto.orchestrator import (
    Context,
    Orchestrator,
    OrchestratorError,
    Stage,
    StageError,
)
from iatexto.steps.embed.step_orchestration import EmbedStage
from iatexto.steps.load.step_orchestration import LoadStage
from iatexto.steps.model.step_orchestration import ModelStage
from iatexto.steps.preprocess.step_orchestration import PreprocessStage
from iatexto.steps.vectorize.step_orchestration import VectorizeStage

# IATexto — biblioteca de análise de texto baseada em estatística e IA.
#
# O ponto de entrada é o ``Orchestrator``, que dirige o DAG canônico de
# stages (load → preprocess → vectorize → embed → model) compartilhando
# um ``Context`` imutável entre eles.
#
# Uso típico::
#
#     >>> from iatexto import Orchestrator, IATextoConfig
#     >>> orch = Orchestrator.from_path(
#     ...     input_path="corpus.csv",
#     ...     config=IATextoConfig(),
#     ...     nome_modelo="LSA_TFIDF",
#     ... )
#     >>> orch.run(target="model")
#     >>> topicos = orch.context["_modelo_instance"].topicos_info
#
# Para uso mais granular, os ``Stage`` individuais (LoadStage,
# PreprocessStage, ...) são públicos e podem ser instanciados/testados
# em isolamento.
#
# Erros levantados por código próprio do IATexto fazem subclass de
# :class:`IATextoError`, então um único ``except IATextoError`` pega
# as falhas de domínio da biblioteca inteira sem engolir exceções de
# terceiros. A hierarquia de exceções está documentada em
# :mod:`iatexto.exceptions`.
#
# O logging segue a convenção padrão ``logging``: o pacote anexa um
# ``NullHandler`` ao logger ``"iatexto"`` e deixa a aplicação host
# configurar a verbosidade. Loggers de submódulos são aninhados
# abaixo (``iatexto.modelo._clustering`` etc.).


__all__ = [
    "CentroidComputationError",
    "ConfigurationError",
    "Context",
    "DataError",
    "EmbedStage",
    "EmptyTextFileError",
    "IATextoConfig",
    "IATextoError",
    "InvalidManualTopicsError",
    "LoadStage",
    "ModelStage",
    "ModelingError",
    "Orchestrator",
    "OrchestratorError",
    "PreprocessStage",
    "Stage",
    "StageError",
    "VectorizationError",
    "VectorizeStage",
    "__version__",
]
__version__ = "1.0.0-beta.1"
