---
label: "Dendrograma"
kicker: "Etapa 08 · Resultados"
keywords: "dendrograma árvore hierárquica ligação média upgma cosseno distância final pré-fusão chd similaridade divisões χ²/T junção termos da junção n-tf-idf"
---

O dendrograma mostra a proximidade hierárquica entre os tópicos pela **ligação média** (UPGMA) sobre a distância 1 − cosseno entre os centroides (o cosseno centralizado descrito na [Etapa 06](../06-modelagem-de-topicos.md)). Cada junção fica na altura de 1 − a similaridade média entre os tópicos dos dois lados, e o balão do ponto da junção mostra os dois valores.

## Final e pré-fusão

Dois botões, acima da árvore, escolhem a árvore exibida: **Final** mostra os tópicos do modelo atual e **Pré-fusão**, habilitado apenas depois de uma fusão na [Etapa 07](../07-refinamento.md), mostra a figura com os dados e os rótulos do modelo inicial. No pré-fusão, as linhas ficam em cinza e a barra de cada tópico recebe a cor do tópico final que reuniu seus documentos.

As palavras de cada junção são as de maior TF-IDF médio nos documentos dos tópicos agrupados, o mesmo critério do N-TF-IDF.

## Clique

Clicar no rótulo, na barra ou no ponto de um tópico abre os documentos dele. No pré-fusão, o clique abre os documentos do tópico inicial, marcados e ordenados pelas palavras desse tópico (o N-TF-IDF recalculado sobre os seus documentos), cada um com a etiqueta do tópico em que está atualmente. O subtítulo indica os tópicos para onde os documentos foram. "Não classificado" conta os que uma exclusão posterior à fusão retirou dos tópicos.

## Árvore da CHD

Quando os tópicos resultam da CHD, os botões **CHD · Similaridade** alternam a árvore. Na árvore da CHD, cada degrau é uma divisão, com a primeira no topo, e o ponto de cada uma mostra o χ²/T entre as classes resultantes. Cada χ²/T é calculado na submatriz da sua divisão, de modo que os valores não são comparáveis como distâncias. Apenas as divisões entre classes retidas aparecem e, depois de uma fusão que não reúne um ramo inteiro, somente a árvore de similaridade fica disponível.
