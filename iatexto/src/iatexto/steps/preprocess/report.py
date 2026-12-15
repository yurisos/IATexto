from __future__ import annotations

# Substep 2e — Constrói e imprime o relatório textual do preprocess.


def print_relatorio(corpus):
    relatorio = "Informações sobre o corpus\n\n"
    relatorio = f"O corpus inicial possui {len(corpus.textos_df)} textos\n\n"
    relatorio += (
        f"O corpus segmentado possui {len(corpus.processado)} janelas de contexto\n\n"
        if corpus.foi_segmentado
        else ""
    )
    # if corpus.stopwords_reconhecidas:
    #     relatorio += "Palavras ignoradas (stopwords):\n"
    #     relatorio += ", ".join([f"{palavra} ({contagem})" for palavra, contagem in corpus.stopwords_reconhecidas if contagem > 1])
    #     relatorio += "\n"
    # if corpus.stopwords_reconhecidas:
    #     relatorio += "Palavras ignoradas (stopwords):\n"
    #     # Ordenar por frequência (contagem) e limitar às 50 mais frequentes
    #     top_50_stopwords = sorted(corpus.stopwords_reconhecidas, key=lambda x: x[1], reverse=True)
    #     exibicao = top_50_stopwords[:50]
    #     relatorio += ", ".join(
    #         [f"{palavra} ({contagem})" for palavra, contagem in exibicao if contagem > 1]
    #     )
    #     if len(top_50_stopwords) > 50:
    #         relatorio += " (...)"
    #     relatorio += "\n"
    corpus.relatorio = relatorio
    # print(relatorio)

    # ------------------------------------------------------------------ #
    # Ponto de entrada público                                           #
    # ------------------------------------------------------------------ #

    # Roda o pipeline completo de preprocessamento.
    #
    # Sequência:
    #     1. Resolve os idiomas a partir de ``kwargs_processar_texto['linguas']``
    #        (separados por vírgula/espaço/pipe). Se ``coluna_lingua`` for
    #        informado, também constrói uma lista de idioma por documento
    #        a partir dessa coluna.
    #     2. ``_segmentar_janelas`` — produz ``corpus.df_segmentado``.
    #     3. ``_preprocessar_corpus_bruto`` — limpezas regex opt-in.
    #     4. ``_processar_texto`` — processamento em nível de token.
