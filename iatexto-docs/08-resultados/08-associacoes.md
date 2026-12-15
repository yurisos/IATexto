---
label: "Associações (χ²)"
kicker: "Etapa 08 · Resultados"
keywords: "associações qui-quadrado chi2 χ² significância p-valor sobrerrepresentação sub-representação contingência tabela 2×2 corpus classificado não classificados pisos documentos especificidade representatividade termos categorias variáveis"
---

A aba **Associações (χ²)** apresenta, em uma tabela paginada e com busca, todas as associações testadas entre tópicos e termos ou variáveis. O mesmo teste define o vocabulário χ² de cada tópico, as variáveis associadas, a marcação em negrito nos textos e as ligações entre tópico e termo e entre tópico e variável na rede de tópicos.

## O teste

Para cada par tópico × termo ou tópico × variável, o χ² compara a frequência **observada** em uma tabela de contingência 2×2 (documentos do tópico e dos demais tópicos, com e sem o termo) com a frequência **esperada** se o termo se distribuísse ao acaso. O sinal indica a direção, com valores **positivos** para a sobrerrepresentação no tópico e **negativos** para a sub-representação. A significância é marcada como *** p < 0,001 · ** p < 0,01 · * p < 0,05.

O χ² mede a **especificidade**, isto é, o quanto a distribuição do termo no tópico se afasta do esperado ao acaso, e não o número de documentos do tópico em que o termo aparece.

**Base.** O tópico é comparado aos demais documentos **classificados**, e não ao corpus inteiro. Do mesmo modo, no IRaMuTeQ, a classe é comparada aos demais segmentos de texto retidos na classificação. Os não classificados ficam fora da tabela de contingência e não têm vocabulário χ² nem variáveis associadas. Por isso, excluir um tópico ou reduzir os não classificados na [Etapa 07](../07-refinamento.md) altera a base e os escores dos tópicos restantes.

**Pisos.**

- **Teste.** Todo termo ou variável presente em ao menos **3 documentos classificados** é testado, e os demais não aparecem na tabela.
- **Vocabulário χ² do tópico.** Reúne os termos **sobrerrepresentados**, significativos e presentes em ao menos **2 documentos do próprio tópico**, do maior χ² ao menor, até o limite de **Termos por tópico (χ²)** da [Etapa 06](../06-modelagem-de-topicos.md).
- **Variáveis associadas.** Seguem as mesmas regras, e a sub-representação não tem piso no tópico.

Os termos que não integram o vocabulário χ² continuam sendo avaliados pelos outros dois critérios e, se forem relevantes pelo N-TF-IDF ou pelo N-Simi, aparecem no Perfil do tópico sem valor na coluna χ².

## A tabela

A tabela apresenta todas as associações testadas, positivas e negativas, significativas ou não, sem o limite de termos por tópico. Os valores significativos aparecem em negrito, em azul escuro na sobrerrepresentação e em vermelho na sub-representação, tanto nos escores quanto na contingência, e os demais valores ficam em preto. As variáveis aparecem em negrito, para que se distingam dos termos.

Clicar em uma célula abre os textos daquele tópico com o termo ou a variável, com a direção e a significância do χ² no topo, e o painel mostra apenas esse tópico e o Corpus geral. Clicar no termo abre o Corpus geral.

A tabela é exportada em planilha e em CSV no pacote de resultados (`chi2` e `contingencia`, ver [Exportação](12-exportacao.md)).
