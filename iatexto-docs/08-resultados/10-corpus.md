---
label: "Corpus"
kicker: "Etapa 08 · Resultados"
keywords: "aba corpus corpus em cores leitura texto a texto ordem original faixa colorida número do tópico barra de composição sem vocabulário trechos em cinza ir para o texto textos por página busca filtro tópicos presentes diversidade variáveis de contexto"
---

A aba **Corpus** mostra os textos na ordem original, do primeiro ao último. A unidade da página é o **texto**, a linha original da base, e cada texto apresenta o número, as variáveis de contexto e, abaixo, os seus documentos em sequência, cada um com a cor do tópico em que foi classificado.

Três sinais indicam o tópico de cada trecho:

| Sinal | O que mostra |
| --- | --- |
| **Faixa colorida** na margem direita | A cor do tópico, inclusive em trechos sem nenhum termo marcado. |
| **Número do tópico** ao lado do trecho | Clicar nele abre o tópico no trilho à esquerda. O trecho não classificado aparece como `-1`, sem link. |
| **Termos marcados** na cor do tópico | A [marcação](11-topico-em-detalhe.md) dos documentos característicos, com cada trecho marcado pelo vocabulário do seu tópico. |

**A barra no cabeçalho** de cada texto mostra a sua composição, com uma fatia por tópico proporcional ao número de trechos. Com o mouse sobre uma fatia, a porcentagem aparece sobre ela e o nome do tópico, ao lado da barra.

**Trechos em cinza** são os [documentos excluídos por falta de vocabulário](../04-estatisticas-lexicais.md), que não foram incluídos na modelagem. Eles aparecem sem cor e sem número, com o rótulo *sem vocabulário*. Um texto com todos os trechos excluídos aparece apenas com o número, porque as variáveis do cabeçalho são obtidas do primeiro documento do texto.

**Textos por página.** O aplicativo sugere a quantidade pelo tamanho médio dos textos, com dez por página até mil ocorrências, cinco até cinco mil e um acima disso. O seletor no rodapé substitui a sugestão, e o campo **ir para**, junto da paginação, leva a um texto pelo número.

**Busca.** Um texto aparece no resultado se algum trecho dele contiver o termo, inclusive um trecho cinza, e a página mostra o texto inteiro.

**Filtro.** O ícone ao lado da busca abre um filtro de quatro critérios, combinados entre si e com a busca.

- **Tópicos presentes.** Com mais de um tópico marcado, o texto precisa ter ao menos um documento de cada. Os não classificados também estão na lista.
- **Documentos do texto.** Uma faixa de quantidade de documentos.
- **Diversidade.** Apenas textos de um único tópico ou apenas textos com mais de um tópico.
- **Variáveis de contexto.** Dentro de uma variável, basta um dos valores marcados e, entre variáveis, todas precisam ser atendidas.

Com o filtro ligado, o ícone mostra um ponto, e a linha do topo informa o número de textos do recorte. O recorte fica guardado por projeto.

**Download.** O ícone de download, no topo, exporta os textos do recorte (busca e filtro), na ordem do corpus, em HTML, Alceste/IRaMuTeQ, CSV ou JSON. Sem busca nem filtro, o arquivo contém o corpus inteiro (ver [Conjuntos de documentos](12-exportacao.md#conjuntos-de-documentos)).

A aba existe apenas no aplicativo, porque o pacote de resultados não inclui o corpus.
