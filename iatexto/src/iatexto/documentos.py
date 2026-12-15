from __future__ import annotations
from typing import Any
from iatexto.exceptions import DocumentAlignmentError
from iatexto.i18n import coded
from iatexto.steps.load.normalize import COLUNA_TEXTO

# O conjunto de DOCUMENTOS: os segmentos que sobreviveram à retenção da
# Etapa 03 (linha do count não-nula). É a unidade de análise de tudo que
# vem depois dela — embeddings, modelo, resultados, exportações.
#
# Toda estrutura por documento (``df_documentos``, as matrizes BoW, os
# vetores, ``topicos_lista``) é lida por POSIÇÃO em dezenas de lugares.
# Uma delas com uma linha a mais não quebra nada: mostra o texto de um
# documento sob o índice de outro, em silêncio. ``verificar_alinhamento``
# troca esse silêncio por um erro, nas fronteiras onde o conjunto nasce
# (vectorize), é consumido (embed, model) e volta do disco.

COLUNA_INDICE = "Índice"
COLUNA_PROCESSADO = "Texto Processado"
COLUNA_SEGMENTO = "Segmento"

__all__ = [
    "COLUNA_INDICE",
    "COLUNA_PROCESSADO",
    "COLUNA_SEGMENTO",
    "COLUNA_TEXTO",
    "documentos_por_texto",
    "verificar_alinhamento",
]


# Quantos documentos cada texto gerou: mínimo, mediana, média e máximo
# sobre os ``n_textos`` textos, contando com zero os que não geraram
# nenhum (tudo excluído). A média sozinha esconde o texto que vira
# centenas de documentos e pesa no modelo. ``None`` sem a coluna de
# índice ou sem textos.
def documentos_por_texto(df: Any, n_textos: int) -> dict[str, float] | None:
    if df is None or not n_textos or COLUNA_INDICE not in getattr(df, "columns", ()):
        return None
    contagem = df[COLUNA_INDICE].value_counts().reindex(range(n_textos), fill_value=0)
    return {
        "minimo": float(contagem.min()),
        "mediana": float(contagem.median()),
        "media": float(contagem.mean()),
        "maximo": float(contagem.max()),
    }


# Número de linhas de uma estrutura por documento: ``shape[0]`` para
# matrizes e DataFrames, ``len`` para o resto.
def _n_linhas(valor: Any) -> int:
    forma = getattr(valor, "shape", None)
    if forma is not None and len(forma) > 0:
        return int(forma[0])
    return len(valor)


# Levanta ``DocumentAlignmentError`` se as estruturas nomeadas não têm
# todas o mesmo número de linhas. ``None`` é ignorado (chave opcional
# ausente); lista vazia também, que é como ``lingua_por_documento``
# representa o corpus monolíngue.
def verificar_alinhamento(etapa: str, **por_documento: Any) -> None:
    tamanhos = {
        nome: _n_linhas(valor)
        for nome, valor in por_documento.items()
        if valor is not None and not (isinstance(valor, list) and not valor)
    }
    if len(set(tamanhos.values())) > 1:
        detalhe = ", ".join(f"{nome}={n}" for nome, n in tamanhos.items())
        raise coded(DocumentAlignmentError, "documentsMisaligned", stage=etapa, sizes=detalhe)
