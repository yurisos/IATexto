from __future__ import annotations
from fastapi import APIRouter, Depends
from iatexto.api._deps import _com_pipeline, _require_session, get_store
from iatexto.api.internal.store import InMemoryJobStore
from iatexto.api.mapping import frontend_state_to_config
from iatexto.steps.preprocess.tokenize import calcular_divergencias
from iatexto.steps.preprocess.utils.lemma_sources import FONTE_LEMA_PADRAO, FONTES_LEMA
from iatexto.steps.preprocess.utils.stopword_sources import (
    FONTE_PADRAO,
    FONTES,
    matriz_linguas,
)

# Router de metadados linguísticos — matriz de idiomas por capacidade.
#
# Estático: não depende de job nem de corpus, só do que está empacotado.
# O wizard consome isto para popular o seletor de idioma da Etapa 02 e
# para desabilitar, COM O MOTIVO À MOSTRA, o que não se aplica: fonte de
# stopwords que não cobre o idioma, lematização sem dicionário, stemização
# sem Snowball. Antes essas três faltas eram silenciosas — um ``print`` no
# stdout do backend que o usuário nunca via.

router = APIRouter(prefix="/api")


# Shim mínimo com a forma que ``calcular_divergencias`` espera. Os
# subetapas do pacote ``preprocess`` leem atributos de um objeto "corpus"; aqui montamos um
# a partir da sessão, sem instanciar o pipeline.
class _CorpusDoSegment:
    def __init__(self, session, cfg) -> None:
        self.bruto = session.bruto
        self.metadados_ids = session.metadados_ids
        self.lista_linguas_textos_df = session.lista_linguas_textos_df
        self.linguas_utilizadas = list(session.linguas_utilizadas or [])
        self.stopwords_adicionadas = list(cfg.preprocess.stopwords_adicionadas or [])
        self.stopwords_removidas = list(cfg.preprocess.stopwords_removidas or [])


# Formas cujo token efetivo diverge entre os idiomas do corpus.
#
# Roda sobre as saídas da SEGMENTAÇÃO, então responde já na primeira vez,
# antes de o pré-processamento existir — é o que permite a Etapa 03 mostrar
# a contagem sem obrigar o usuário a rodar a etapa para descobrir. Corpus
# monolíngue devolve lista vazia: sem dois idiomas não há divergência.
#
# A lista vem ordenada por ocorrências, que é o que a torna tratável: as
# primeiras dezenas respondem pela maior parte do impacto, então o modal
# pagina sobre uma ordem já útil e ``limit`` corta a cauda irrelevante.
@router.get("/jobs/{job_id}/lemma-ties")
def list_lemma_ties(
    job_id: str, limit: int = 500, store: InMemoryJobStore = Depends(get_store)
) -> dict[str, object]:
    session = _require_session(job_id, store)
    if "segment" not in (session.completed_stages or []):
        return {"ready": False, "total": 0, "ties": []}
    _com_pipeline(session)

    cfg = frontend_state_to_config(session.state)
    if session.lemma_dict_path is not None:
        cfg.preprocess.lematizacao_dict_usuario = str(session.lemma_dict_path)
    divergentes = calcular_divergencias(
        _CorpusDoSegment(session, cfg), cfg.preprocess.model_dump_preprocess_only()
    )
    ties = [
        {"forma": forma, "ocorrencias": dados["ocorrencias"], "tokens": dados["tokens"]}
        for forma, dados in list(divergentes.items())[: max(1, limit)]
    ]
    return {"ready": True, "total": len(divergentes), "ties": ties}


# Matriz de idiomas suportados + fontes disponíveis e default do app.
@router.get("/languages")
def list_languages() -> dict[str, object]:
    return {
        "sources": list(FONTES),
        "defaultSource": FONTE_PADRAO,
        "lemmaSources": list(FONTES_LEMA),
        "defaultLemmaSource": FONTE_LEMA_PADRAO,
        "languages": matriz_linguas(),
    }
