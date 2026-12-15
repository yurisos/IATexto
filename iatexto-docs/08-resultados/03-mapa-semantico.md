---
label: "Mapa semântico"
kicker: "Etapa 08 · Resultados"
keywords: "mapa semântico umap 2d 3d documentos tópicos termos variáveis pontos bolinha x círculo projeção cards criar mapa balão clique rótulos de tópico esconder legenda exibir duplo clique comprimir extremos log mediana desvio absoluto mediano"
---

O mapa semântico exibe documentos, tópicos, termos e variáveis em um espaço reduzido, bidimensional (2D) ou tridimensional (3D). A projeção é feita pelo UMAP sobre os vetores da [Etapa 05](../05-representacao-semantica.md), com documentos e termos projetados juntos.

| Forma | Elemento | Posição |
| --- | --- | --- |
| Círculo na cor do tópico | Documento | Da projeção |
| Círculo cinza-claro, menor | Documento não classificado | Da projeção |
| Círculo escuro, com tamanho conforme o N | Termo | Da projeção |
| Caixa numerada | Tópico | Média das posições dos documentos do tópico |
| "x" vermelho | Variável | Média das posições dos documentos classificados com a variável |

Apenas os termos característicos de algum tópico são exibidos, como na [Análise de Correspondência](04-correspondencias.md). N, F e as formas de cada termo consideram somente os documentos classificados. As posições médias não dependem da amostra nem dos filtros do mapa e variáveis com menos de 5 documentos classificados não são exibidas.

## Criar mapas

O **+** abre o formulário de um mapa novo. Cada mapa é um botão numerado, ao lado do título, com o número e a dimensão ("1 · 2D"), até 8 por projeto. O ⚙ altera o mapa em tela, e a lixeira o exclui. O formulário é o mesmo da Análise de Correspondência:

- **Ajuste do mapa**: 2D ou 3D e a compressão dos extremos.
- **Exibir**: os elementos exibidos. Um mapa novo começa com tópicos, termos e documentos, e os documentos não classificados são sempre exibidos com os demais.
- **Máximo (0 = todos)**: o número de tópicos, termos e variáveis exibidos, escolhidos pelo maior número de documentos classificados. O padrão é 300 termos e todos os tópicos e variáveis, e o limite de tópicos se aplica também aos seus documentos. Cada campo aparece apenas com o elemento marcado em **Exibir**.
- **% documentos por tópico**: a proporção dos documentos de cada tópico desenhada no mapa.
- **Variáveis**: com a opção marcada, a seleção das variáveis e dos valores exibidos.
- **Marcadores**: a escala e a opacidade, com valores próprios para os documentos. Os não classificados têm metade da opacidade dos demais.

Os rótulos de termos e variáveis seguem a regra de *Rótulos sem sobreposição* da [Etapa 05](../05-representacao-semantica.md), alternando um termo e uma variável, do maior N ao menor.

## 2D ou 3D

O formulário escolhe entre o plano (D1 × D2) e o espaço (D1 × D2 × D3). No 3D, arrastar gira a cena, e o duplo clique em espaço vazio volta à câmera inicial. O plano e o espaço vêm de duas projeções UMAP distintas sobre os mesmos vetores, diferentes também da redução usada no agrupamento. Cada uma é calculada uma vez por projeto e reaproveitada pelos outros mapas e pela prévia da [Etapa 05](../05-representacao-semantica.md).

## Legenda

A legenda **Exibir**, no mapa e na Análise de Correspondência, tem um item por tipo de elemento e, recuados sob **Tópicos**, os tópicos. Um clique esconde ou mostra o item. **Tópicos** esconde as caixas e recolhe a lista, mas os documentos continuam visíveis. Um tópico da lista esconde a caixa e os documentos daquele tópico.

O duplo clique deixa visível apenas o item, entre aqueles do mesmo nível, e um novo duplo clique mostra todos. O que foi escondido não é gravado e o gráfico retorna completo ao ser reaberto. Esconder ou mostrar itens não altera o enquadramento.

## Balões e clique

Um clique sobre os pontos do mapa semântico e da Análise de Correspondência exibe detalhes. 

| Ponto | Balão | Clique |
| --- | --- | --- |
| Documento | tópico, início do texto e variáveis, com as variáveis associadas ao tópico em negrito | o documento inteiro, marcado |
| Tópico | o mesmo do nó de tópico da rede de tópicos: N, termos característicos com a marca de cada critério e variáveis associadas | os documentos característicos do tópico |
| Termo | N (documentos), F (ocorrências), as formas e, na AC, a contribuição a cada eixo exibido, sempre entre os documentos classificados | os documentos com o termo, a partir do Corpus geral |
| Variável | N | os documentos com a variável, a partir do Corpus geral |

A proximidade no mapa é aproximada. A lista de termos mais próximos, calculada com a similaridade entre os vetores originais, é encontrada na prévia da [Etapa 05](../05-representacao-semantica.md).

No pacote de resultados, termos e variáveis têm apenas o balão, porque o pacote não inclui o corpus. Cada mapa é exportado como foi gerado e o ⚙ altera somente a aparência. A prévia da Etapa 05 é exploratória e não é incluída no pacote (ver [Exportação](12-exportacao.md)).

## Rótulos de tópico

No mapa semântico e na Análise de Correspondência, cada tópico é marcado por uma caixa branca com o seu número. Quando duas caixas se sobreporiam, elas são afastadas, e a que saiu do lugar recebe uma linha fina até o centro do seu tópico. O afastamento é refeito a cada zoom ou giro e a imagem exportada reproduz a tela.

## Comprimir extremos (log)

A opção é desligada por padrão e existe também na Análise de Correspondência e na prévia da Etapa 05. Em cada eixo, a coordenada *x* é substituída por sinal(*x* − *m*) · log(1 + |*x* − *m*| / *d*), em que *m* é a mediana e *d* o desvio absoluto mediano das coordenadas daquele eixo. No mapa semântico dos resultados, *m* e *d* são calculados com todos os documentos e aplicados a todas as camadas. A transformação é monótona, de modo que a ordem dos pontos em cada eixo se conserva e apenas as distâncias são reescaladas, aproximando da região mais densa os pontos da periferia. O cálculo não muda, e eixos, inércia e contribuições permanecem os mesmos.
