from __future__ import annotations
from typing import TYPE_CHECKING
import pandas as pd
from iatexto.api.internal.exports import com_metadados_originais
from iatexto.documentos import COLUNA_INDICE, COLUNA_SEGMENTO
from iatexto.i18n import tr
from iatexto.steps.preprocess.utils.tamanho_sentencas import contar_ocorrencias

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Trechos que ficaram fora da análise, para conferência e material
# suplementar: o que a segmentação da Etapa 02 excluiu (sentença curta ou
# longa, trecho ou texto sem letra nem algarismo) e os documentos que a
# retenção da Etapa 03 descartou por não terem vocabulário válido. Uma
# linha por trecho, com o índice do texto de origem (o mesmo ``Índice``
# da base classificada) e as variáveis de contexto. Alimenta o CSV da
# Etapa 02 e a pasta de tabelas do pacote de resultados.

_COLUNAS = ["Índice", "Etapa", "Motivo", "Trecho", "Ocorrências"]

# Motivo gravado → chave de ``exports:excludedPassages.reasons``.
_MOTIVOS = {
    "curta": "short",
    "longa": "long",
    "sem_conteudo": "noContent",
    "sem_vocabulario": "noVocabulary",
}


# A tabela completa, com motivos no idioma do export e os metadados
# originais à direita. Vazia (só cabeçalho) quando nada foi excluído.
def tabela_de_trechos_excluidos(session: JobSession, lang: str | None = None) -> pd.DataFrame:
    partes = [p for p in (_da_segmentacao(session), _da_retencao(session)) if len(p)]
    df = pd.concat(partes, ignore_index=True) if partes else pd.DataFrame(columns=_COLUNAS)
    df = df.sort_values([COLUNA_INDICE, "Etapa"], kind="stable").reset_index(drop=True)
    df["Motivo"] = df["Motivo"].map(
        lambda m: tr(lang, f"exports:excludedPassages.reasons.{_MOTIVOS[m]}")
    )
    # ``Índice`` (0-based) cruza com a base classificada; o número que o app
    # mostra na prévia ("674 de 1202") vai ao lado.
    df.insert(1, "Texto (nº)", df[COLUNA_INDICE] + 1)
    df, _ = com_metadados_originais(df, session)
    return df


# Uma página do registro da Etapa 02 para o modal de trechos excluídos,
# opcionalmente só de um motivo (``short``, ``long``, ``noContent``), com
# a contagem por motivo para os filtros.
def pagina_da_segmentacao(session: JobSession, motivo: str | None, page: int, page_size: int) -> dict:
    df = _da_segmentacao(session).copy()
    df["Motivo"] = df["Motivo"].map(_MOTIVOS)
    contagens = {m: int(n) for m, n in df["Motivo"].value_counts().items()}
    if motivo:
        df = df[df["Motivo"] == motivo]
    fatia = df.iloc[page * page_size : (page + 1) * page_size]
    linhas = [
        {"index": int(i), "passage": str(t), "occurrences": int(n), "reason": m}
        for i, t, n, m in zip(fatia["Índice"], fatia["Trecho"], fatia["Ocorrências"], fatia["Motivo"], strict=True)
    ]
    return {"rows": linhas, "total": len(df), "counts": contagens, "page": page, "page_size": page_size}


# O registro da Etapa 02, gravado pelo stage de segmentação.
def _da_segmentacao(session: JobSession) -> pd.DataFrame:
    registro = session.trechos_excluidos
    if registro is None or not len(registro):
        return pd.DataFrame(columns=_COLUNAS)
    df = registro.copy()
    df["Etapa"] = "02"
    return df[_COLUNAS]


# Os documentos que a retenção da Etapa 03 descartou: os segmentos que não
# estão entre os documentos retidos (mesma conta da base classificada).
def _da_retencao(session: JobSession) -> pd.DataFrame:
    segmentos, documentos = session.df_segmentado, session.df_documentos
    if segmentos is None or documentos is None or COLUNA_SEGMENTO not in documentos.columns:
        return pd.DataFrame(columns=_COLUNAS)
    segmentos = segmentos.reset_index(drop=True)
    fora = segmentos.loc[segmentos.index.difference(pd.Index(documentos[COLUNA_SEGMENTO]))]
    textos = fora["Texto"].astype(str)
    return pd.DataFrame(
        {
            "Índice": fora[COLUNA_INDICE].astype("int64"),
            "Etapa": "03",
            "Motivo": "sem_vocabulario",
            "Trecho": textos,
            "Ocorrências": textos.map(contar_ocorrencias).astype("int64"),
        }
    )[_COLUNAS]


__all__ = ["pagina_da_segmentacao", "tabela_de_trechos_excluidos"]
