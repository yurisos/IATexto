---
label: "04 · Estatísticas lexicais"
kicker: "Etapa 04"
keywords: "vocabulário frequência contingência tf-idf médio hápax formas originais vocabulário removido matriz documento termo esparsa documentos excluídos sem vocabulário válido marcar palavra vazia preservar aplicar descartar"
---

Apresenta o vocabulário resultante da [Etapa 03](03-pre-processamento.md) em tabelas descritivas, com estatísticas da distribuição de cada termo no corpus, calculadas sobre a representação lexical dos documentos (saco de palavras). Apresenta também o vocabulário removido.

## Colunas da tabela

| Métrica | O que mede |
| --- | --- |
| Frequência (F) | Ocorrências do termo no corpus. |
| Contingência (N) | Documentos em que o termo ocorre. |
| TF-IDF médio | Média do TF-IDF do termo em todos os documentos do corpus, dividida pela maior média do vocabulário, de modo que o termo de maior média vale 1. |
| Formas originais | Formas do texto reduzidas ao termo, com a contagem de ocorrências de cada uma. |

A tabela é exportada no pacote de resultados da Etapa 08.

## Documentos sem vocabulário

Documentos que ficam sem nenhum termo após o pré-processamento são excluídos da análise e o resumo lateral mostra a quantidade. Na base classificada exportada, esses documentos aparecem com o status "Excluído (sem vocabulário válido)".

Com SBERT ou Qwen3-Embedding, a exclusão pode ser desligada nas configurações avançadas da Etapa 03, já que esses documentos são representados pelo texto original e podem formar um tópico sem vocabulário característico.

## Ajustar as listas pelas tabelas

As tabelas de vocabulário retido e removido editam as listas da Etapa 03:

- **⊘**, no vocabulário retido, marca o termo como palavra vazia, com todas as suas formas associadas;
- **✓**, no vocabulário removido, marca a forma como palavra a preservar.

**Aplicar** grava as marcações nas listas da Etapa 03, que fica desatualizada até a próxima execução; **descartar** desfaz as marcações.
