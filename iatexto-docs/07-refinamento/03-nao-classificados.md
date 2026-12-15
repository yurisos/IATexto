---
label: "Não classificados"
kicker: "Etapa 07 · Refinamento"
keywords: "não classificados"
---

A aba **Não classificados** permite classificar nos tópicos do modelo vigente os documentos que a modelagem deixou sem tópico. O link **restaurar** desfaz essa redução enquanto não houver fusão ou exclusão posterior. A redução dos não classificados não se aplica à CHD.

## Reduzir não classificados

Cada documento não classificado é atribuído ao tópico de centroide mais próximo, desde que o cosseno entre eles seja maior ou igual ao **limiar**. O limiar vai de 0 a 1 e é o mesmo para todos os tópicos. O cosseno vai de −1 a 1, e 0 indica proximidade neutra (ver [Similaridade semântica](../06-modelagem-de-topicos.md)).

O histograma mostra o cosseno entre cada documento e o tópico mais próximo e pode ser ajustado: clicar ou arrastar sobre o gráfico move o limiar. As barras à direita da linha correspondem aos documentos que serão classificados e os cossenos negativos ficam na primeira barra e não podem ser classificados. O rótulo da linha informa o limiar (`cos ≥ 0,30`) e a porcentagem dos documentos classificados que estão menos próximos do próprio tópico do que esse valor. O limiar começa no percentil 20 desses cossenos. O ícone de download, ao lado do título, exporta a imagem e a similaridade de cada documento (ver [Exportação](../08-resultados/12-exportacao.md)).

O documento classificado passa a compor o centroide e o vocabulário do tópico que o recebe. No mapa semântico, que resulta de outra projeção, ele pode aparecer distante dos demais documentos do tópico.

Enquanto a redução pode ser desfeita, a aba mostra o limiar aplicado, o total de documentos classificados e quantos cada tópico recebeu. Depois de uma fusão ou exclusão, os tópicos são renumerados e apenas a contagem de não classificados permanece.
