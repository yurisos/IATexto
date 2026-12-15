from __future__ import annotations

# Substep 3e — String de relatório legível das estatísticas léxicas.
#
# Pura formatação de texto a partir dos números já calculados pelos
# substeps anteriores. Sem I/O, sem dependência de objetos vivos.


def build_lexical_report(
    *,
    tamanho_vocabulario_original: int,
    ocorrencias_vocabulario_original: int,
    vocabulario,
    n_textos: int,
    foi_segmentado: bool,
    count_tokens_processado,
    n_segmentos: int,
    count_tokens_textos_df_original,
    n_documentos: int | None = None,
) -> str:
    if n_documentos is None:
        n_documentos = n_segmentos
    n_excluidos = n_segmentos - n_documentos
    pct_selecionado = (
        (len(vocabulario) / tamanho_vocabulario_original * 100)
        if tamanho_vocabulario_original > 0
        else 0.0
    )

    relatorio = "Informações de pré-processamento de texto e tokenização:\n"
    relatorio += f"Textos iniciais: {n_textos}\n"
    if foi_segmentado:
        relatorio += f"Segmentos: {n_segmentos}\n"
    if n_excluidos > 0:
        relatorio += f"Excluídos sem vocabulário válido: {n_excluidos}\n"
    relatorio += f"Documentos analisados: {n_documentos}\n"
    relatorio += f"Vocabulário completo (após pré-processamento): {tamanho_vocabulario_original}\n"
    relatorio += (
        f"Vocabulário selecionado: {len(vocabulario)} "
        f"({pct_selecionado:.2f}% do vocabulário completo)\n"
    )
    relatorio += f"Ocorrências totais (vocabulário original): {ocorrencias_vocabulario_original}\n"

    if not foi_segmentado:
        ocorrencias_corpus = float(count_tokens_processado.sum())
        avg = ocorrencias_corpus / n_textos if n_textos > 0 else 0.0
        pct_ocorrencias = (
            (ocorrencias_corpus / ocorrencias_vocabulario_original * 100)
            if ocorrencias_vocabulario_original > 0
            else 0.0
        )
        relatorio += f"Ocorrências retidas: {pct_ocorrencias:.2f}%\n"
        relatorio += f"Média de ocorrências por texto inicial: {avg:.2f}\n"
    else:
        ocorrencias_segmentos = float(count_tokens_processado.sum())
        avg_texto = (
            count_tokens_textos_df_original.sum() / n_textos if n_textos > 0 else 0.0
        )
        avg_documento = ocorrencias_segmentos / n_documentos if n_documentos > 0 else 0.0
        pct_ocorrencias = (
            (ocorrencias_segmentos / ocorrencias_vocabulario_original * 100)
            if ocorrencias_vocabulario_original > 0
            else 0.0
        )
        relatorio += f"Ocorrências retidas: {pct_ocorrencias:.2f}%\n"
        relatorio += f"Média de ocorrências por texto inicial: {avg_texto:.2f}\n"
        relatorio += f"Média de ocorrências por documento: {avg_documento:.2f}\n"

    return relatorio
