from __future__ import annotations
import copy
from collections.abc import Iterable, Mapping
from typing import Any
from iatexto.api.mapping import filtro_de_vocabulario_ativo
from iatexto.api.schemas import FrontendState, strip_local_paths
from iatexto.orchestrator import STAGE_ORDER

# Defasagem das etapas do pipeline em relação à configuração da tela.
#
# Cada etapa guarda o retrato do ``state`` do instante em que rodou
# (``meta.json["estado_executado"]``). Uma etapa fica defasada quando o
# state atual difere desse retrato numa seção que a alimenta, e com ela
# tudo a jusante. A defasagem só esconde a etapa (ela sai de
# ``completed_stages`` e os endpoints respondem 409); os artefatos ficam
# em disco até o próximo ``/run``, que é quem apaga de fato. Voltar os
# parâmetros ao valor da última execução desfaz a defasagem sem
# reexecutar nada.


# Primeira etapa que precisa rodar de novo quando cada seção do state
# muda. Seções fora daqui não alimentam o pipeline: ``refine`` e
# ``results`` são memória de tela, ``lexical`` é parâmetro de consulta.
#
# ``embed`` e ``topics`` são separadas para que mexer na clusterização
# refaça só o ``model``, reaproveitando os embeddings.
STATE_SECTION_INVALIDATES_FROM: dict[str, str] = {
    "corpus": "load",
    "metadata": "load",
    "unit": "segment",
    "preproc": "preprocess",
    "embed": "embed",
    "topics": "model",
}

# Campos ignorados na comparação por seção. ``completed`` é flag de
# navegação do wizard, e ``min_cluster_size_auto`` diz só quem escolheu o
# valor, que é comparado por si. ``only_valid_documents`` entra pelo valor EFETIVO
# do filtro de vocabulário, que depende também da abordagem da Etapa 05.
# ``fonte_rotulos`` só escolhe de qual vocabulário saem os rótulos, e a
# troca é aplicada no modelo vivo pela própria rota, sem re-modelar.
_CAMPOS_IGNORADOS = {
    "completed",
    "min_cluster_size_auto",
    "only_valid_documents",
    "fonte_rotulos",
}


# Etapa a partir da qual ``new_state`` diverge de ``old_state``, ou None
# se nenhuma seção que alimenta o pipeline mudou.
#
# Trocar o idioma das stopwords ancora no ``segment``, não no
# ``preprocess``: o idioma escolhe o tokenizer da segmentação. Mudar o
# valor efetivo do filtro de vocabulário ancora no ``vectorize``, que é
# onde a retenção de documentos acontece.
def compute_invalidation_anchor(new_state: FrontendState, old_state: FrontendState) -> str | None:
    new_dump = new_state.model_dump()
    old_dump = old_state.model_dump()
    earliest_idx: int | None = None
    if filtro_de_vocabulario_ativo(new_state) != filtro_de_vocabulario_ativo(old_state):
        earliest_idx = STAGE_ORDER.index("vectorize")
    for section, anchor in STATE_SECTION_INVALIDATES_FROM.items():
        new_section = _secao_comparavel(new_dump, section)
        old_section = _secao_comparavel(old_dump, section)
        if new_section == old_section:
            continue
        if section == "preproc" and new_section.get("stopwords_lang", "") != old_section.get(
            "stopwords_lang", ""
        ):
            anchor = "segment"
        idx = STAGE_ORDER.index(anchor)
        if earliest_idx is None or idx < earliest_idx:
            earliest_idx = idx
    if earliest_idx is None:
        return None
    return STAGE_ORDER[earliest_idx]


# Uma seção do dump sem os campos que não alimentam o pipeline. Em
# ``metadata``, o rótulo (``name``) de uma variável com coluna original
# também sai: ele é só exibição, e o pipeline lê a variável pela coluna.
# Em ``corpus``, sai o caminho do arquivo de origem: o pipeline lê a cópia
# em ``corpus/``, e o caminho só vale na máquina que o escolheu.
def _secao_comparavel(dump: Mapping[str, Any], section: str) -> dict[str, Any]:
    secao = {k: v for k, v in (dump.get(section) or {}).items() if k not in _CAMPOS_IGNORADOS}
    if section == "metadata" and isinstance(secao.get("variables"), list):
        secao["variables"] = [_variavel_sem_rotulo(v) for v in secao["variables"]]
    if section == "corpus":
        secao = strip_local_paths({"corpus": copy.deepcopy(secao)})["corpus"]
    return secao


# Uma variável do wizard sem o rótulo, quando ela tem a coluna original.
# Sem coluna (projeto antigo), o nome é a própria chave da coluna e fica.
def _variavel_sem_rotulo(variavel: Any) -> Any:
    if isinstance(variavel, dict) and variavel.get("column"):
        return {k: v for k, v in variavel.items() if k != "name"}
    return variavel


# Seções que o retrato deixa de fora: memória de tela (configs de figura
# e de rede, seletores de resultados e de coerência), que não alimenta o
# pipeline. Com elas, cada etapa guardava uma cópia de ~12 KB das configs
# de visualização no ``meta.json`` que a tela de projetos lê.
_FORA_DO_RETRATO = {
    "refine",
    "results",
    "coherence",
    "coherence_final",
    "viz_configs",
    "network_config",
    "embed_viz_configs",
}


# Retrato serializável do state, no formato que ``meta.json`` guarda e
# que ``FrontendState.model_validate`` relê. Só as seções que descrevem
# a execução (``_FORA_DO_RETRATO``), e sem caminhos desta máquina.
def retrato(state: FrontendState) -> dict[str, Any]:
    return strip_local_paths(
        state.model_dump(mode="json", by_alias=True, exclude=_FORA_DO_RETRATO)
    )


# Etapas defasadas: a primeira cujo retrato diverge do state atual numa
# seção que a alimenta, mais todas a jusante dela. Etapa sem retrato
# (projeto anterior a este registro) conta como em dia.
def etapas_defasadas(state: FrontendState, retratos: Mapping[str, Any]) -> set[str]:
    for idx, etapa in enumerate(STAGE_ORDER):
        foto = retratos.get(etapa)
        if foto is None:
            continue
        ancora = compute_invalidation_anchor(state, FrontendState.model_validate(foto))
        if ancora is not None and STAGE_ORDER.index(ancora) <= idx:
            return set(STAGE_ORDER[idx:])
    return set()


# Das etapas executadas, as que seguem válidas para o state atual, na
# ordem do pipeline.
def etapas_validas(
    executadas: Iterable[str], state: FrontendState, retratos: Mapping[str, Any]
) -> list[str]:
    feitas = set(executadas)
    defasadas = etapas_defasadas(state, retratos)
    return [etapa for etapa in STAGE_ORDER if etapa in feitas and etapa not in defasadas]


__all__ = [
    "STATE_SECTION_INVALIDATES_FROM",
    "compute_invalidation_anchor",
    "etapas_defasadas",
    "etapas_validas",
    "retrato",
]
