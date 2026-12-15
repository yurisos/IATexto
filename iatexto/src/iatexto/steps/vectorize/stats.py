from __future__ import annotations
import numpy as np
import pandas as pd

# Substep 3d — DataFrame de estatísticas léxicas por token.
#
# Colunas:
#     - Ocorrências (com lematização/stemização, ou quando outra regra
#       juntou formas num termo): lista das formas originais com contagens
#     - Frequência (F):   contagem total do token entre segmentos
#     - Contingência (N): número de segmentos em que o token aparece
#     - TF-IDF médio (0-1): TF-IDF médio dividido pelo maior do vocabulário
#       (o termo de maior TF-IDF médio vale 1; zero continua zero)
#
# Ordenado por Frequência descendente, indexado por Palavra.


# Se algum termo do vocabulário reúne uma forma escrita diferente dele.
# Sem lematização nem stemização isso ainda acontece: a remoção de acentos
# (``ação`` → ``acao``), as correções do dicionário do usuário e o tom de
# pele dos emojis (``👍🏽`` → ``👍``) juntam formas, e a coluna
# "Ocorrências" é o único lugar da planilha que mostra quais.
def _ha_formas_juntadas(vocabulario, dict_formas_associadas: dict) -> bool:
    return any(
        forma != termo
        for termo in vocabulario
        for forma in dict_formas_associadas.get(termo, {})
    )


def compute_lexical_stats(
    *,
    vocabulario: np.ndarray,
    ohe_vectors,
    count_tokens_processado,
    tfidf_medio_tokens,
    kwargs_processar_texto: dict,
    dict_formas_associadas: dict,
) -> pd.DataFrame:
    tfidf_medio = np.asarray(tfidf_medio_tokens, dtype=float).ravel()
    maximo = tfidf_medio.max() if tfidf_medio.size else 0
    tfidf_medio_escalado = np.round(tfidf_medio / maximo if maximo > 0 else tfidf_medio, 3)
    contagem_binaria = np.ravel(ohe_vectors.sum(axis=0))
    frequencia = np.ravel(count_tokens_processado)

    stats_vocabulario_df = pd.DataFrame({"Palavra": vocabulario})

    if (
        kwargs_processar_texto["lematizacao"]
        or kwargs_processar_texto["stemizacao"]
        or _ha_formas_juntadas(vocabulario, dict_formas_associadas)
    ):
        formas_associadas = stats_vocabulario_df["Palavra"].map(
            lambda palavra: ", ".join(
                f"{k} ({v})"
                for k, v in sorted(
                    dict_formas_associadas.get(palavra, {}).items(),
                    key=lambda item: item[1],
                    reverse=True,
                )
            )
        )
        stats_vocabulario_df["Ocorrências"] = formas_associadas

    stats_vocabulario_df["Frequência (F)"] = frequencia
    stats_vocabulario_df["Contingência (N)"] = contagem_binaria
    stats_vocabulario_df["TF-IDF médio (0-1)"] = tfidf_medio_escalado

    stats_vocabulario_df = stats_vocabulario_df.sort_values(by="Frequência (F)", ascending=False)
    stats_vocabulario_df.reset_index(inplace=True)
    stats_vocabulario_df.rename(columns={"index": "ID"}, inplace=True)
    stats_vocabulario_df.set_index("Palavra", inplace=True)
    return stats_vocabulario_df
