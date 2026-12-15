---
label: "07 · Refinamento"
kicker: "Etapa 07"
keywords: "fusão fundir tópicos não classificados outliers reduzir classificar realocar rótulos renomear excluir exclusão dendrograma pré-fusão corte seleção máscaras máscara de variáveis máscara de vocabulário histórico desfazer restaurar limiar cosseno chd árvore"
---
Ajusta a solução de tópicos em quatro abas: [Tópicos](07-refinamento/01-topicos.md), [Fusão](07-refinamento/02-fusao.md) e [Não classificados](07-refinamento/03-nao-classificados.md), que alteram o modelo, e [Máscaras](07-refinamento/04-mascaras.md), que altera apenas os rótulos exibidos.

| Operação | O que faz | Reversível? |
| --- | --- | --- |
| Rótulos | Renomeia tópicos em todas as visualizações e no relatório. | Sim |
| Exclusão | Retira tópicos do modelo e seus documentos ficam não classificados. | Sim, enquanto nenhuma fusão ou redução dos não classificados vier depois. |
| Fusão | Une tópicos pelo dendrograma ou por seleção. | Sim. Desfazer a fusão desfaz também as operações posteriores. |
| Redução dos não classificados | Atribui cada documento não classificado ao tópico de centroide mais próximo, desde que o cosseno satisfaça o limiar definido. | Sim, enquanto nenhuma fusão ou exclusão vier depois. Não se aplica à CHD. |

> A fusão e a redução dos não classificados são aplicadas uma vez por modelagem.

## Histórico das operações

A ordem das operações altera o resultado. Por exemplo, documentos classificados antes da fusão são incluídos nos tópicos fundidos. O painel da direita lista as operações aplicadas, na ordem em que ocorreram. Edições ainda não aplicadas são mantidas ao trocar de aba. Quando uma operação renumera os tópicos, as edições feitas sob a numeração anterior são descartadas, com aviso, porque passariam a se referir a outros tópicos.
