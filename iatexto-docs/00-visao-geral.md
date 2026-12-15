---
label: "IATexto"
kicker: "Começar"
keywords: "visão geral iatexto fluxo etapas assistente trilho executar avançar voltar desatualizado execução interromper bloqueado em execução processamento local versão"
---

O **IATexto** é um sistema integrado de análise de dados textuais que combina lexicometria e aprendizado de máquina. A ferramenta facilita a identificação de temas e de padrões de relação entre os conteúdos e o vocabulário de um conjunto de textos. Sem usar IA generativa em nenhuma etapa da análise, os resultados oferecem indicadores e visualizações que apoiam decisões contextualizadas e interpretações fundamentadas nos dados.

Todo o processamento ocorre no computador em que o aplicativo está instalado, sem envio de dados a servidores externos ([Privacidade](13-privacidade.md)).

## Como o fluxo funciona

A estrutura de análise do IATexto segue 8 etapas integradas. Os botões das etapas, no topo, levam a qualquer etapa disponível. À direita ficam o botão de executar (▸ na primeira execução, ↻ para refazer) e a seta de avançar, e à esquerda, a seta de voltar. Enquanto a etapa não foi executada, a seta de avançar é dupla (≫) e executa a etapa antes de avançar.

Alterar a configuração de uma etapa marca com ⚠ as etapas defasadas, sem apagar resultados. Executar refaz apenas o que depende da alteração.

Durante a execução, o botão de executar passa a ■ ao passar o mouse e permite interromper o processamento em um ponto seguro. Nem sempre a modelagem da Etapa 06 pode ser interrompida.

| Etapa | O que faz |
| --- | --- |
| [01 · Banco de dados](01-banco-de-dados.md) | Carrega o arquivo e define o tipo de cada variável: texto, categórica, descritiva, temporal, linguística ou tópico. |
| [02 · Preparação do texto](02-unidade-de-analise.md) | Limpa o texto, define o idioma e segmenta o corpus em documentos. |
| [03 · Pré-processamento](03-pre-processamento.md) | Define os termos do vocabulário, as palavras vazias (stopwords) e a normalização lexical. |
| [04 · Estatísticas lexicais](04-estatisticas-lexicais.md) | Apresenta indicadores quantitativos sobre o vocabulário resultante do pré-processamento e permite ajustar as listas de palavras vazias. |
| [05 · Representação semântica](05-representacao-semantica.md) | Calcula representações numéricas em vetores densos que codificam propriedades semânticas dos documentos e dos termos do vocabulário. |
| [06 · Modelagem de tópicos](06-modelagem-de-topicos.md) | Agrupa os documentos em tópicos e extrai o vocabulário característico de cada tópico. |
| [07 · Refinamento](07-refinamento.md) | Funde, exclui ou renomeia tópicos e classifica os não classificados por similaridade semântica. |
| [08 · Resultados](08-resultados.md) | Reúne resultados detalhados e visualizações do modelo final e exporta relatórios e arquivos complementares. |

Esta documentação corresponde ao IATexto **1.0.0-beta.1**.
