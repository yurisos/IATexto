---
label: "Tópico em detalhe"
kicker: "Etapa 08 · Resultados"
keywords: "perfil do tópico vocabulário variáveis associadas f/F n/N n% n-tf-idf n-simi χ² significância união das três listas duplo clique documentos característicos textos representativos marcação inline marcar destacar convergência negrito itálico sublinhado escore de representatividade normalização pivotada ordenação vocabulário associado chips painel de termo categoria especificidades linha de variáveis rede de palavras do tópico npmi local jaccard coocorrência semântica documentos do tópico top-n configuração compartilhada nuvem de palavras wordcloud tamanho n-tf-idf cor convergência svg vetorial baixar semente fixa"
---

No trilho de tópicos, clicar em um tópico abre as suas abas. **Perfil** e **Documentos** (título Documentos característicos) começam abertas, e Rede de palavras e Nuvem de palavras são abertas pelo **+**, como as abas da visão geral (ver [Abas](../08-resultados.md#abas)). Documentos fica sempre por último. As abas abertas são as mesmas para todos os tópicos, de modo que trocar de tópico mantém a aba.

## Perfil

A aba **Perfil** mostra o que caracteriza o tópico, em três botões ao lado do título, **Vocabulário**, **Variáveis associadas** e **Sub-representados**. O segundo botão só aparece quando o tópico tem alguma variável associada, e o terceiro, quando tem algum termo ou variável sub-representado. O nome segue o IRaMuTeQ, que chama de perfil de uma classe as duas primeiras listas.

### Vocabulário

Os termos característicos do tópico, com f/F, n/N, N-TF-IDF, N-Simi, χ² e significância, inicialmente ordenados pelo N-TF-IDF. A tabela é a **união** das três listas da [Etapa 06](../06-modelagem-de-topicos.md), e o termo incluído por um critério aparece mesmo sem valor nos outros. Por isso, o número de linhas pode diferir de "Termos por tópico" da Etapa 06. Clicar em um termo abre os textos do tópico que o contêm.

### Variáveis associadas

As variáveis que o χ² indica como sobrerrepresentadas no tópico, com n, N, n%, χ² e significância. A variável aparece como na aba Associações, no formato `*variável: valor` ou apenas `*variável` na variável booleana. Clicar em uma linha abre os textos do tópico com aquela variável. As variáveis não têm frequência (f/F), N-TF-IDF nem N-Simi, porque são atributos do documento e ocorrem uma vez por documento.

### Sub-representados

Os termos e as variáveis com χ² **negativo e significativo** no tópico, em uma única tabela com termo ou variável, n, N, n%, **esperado**, χ² e significância. A variável aparece em negrito e com o `*` da aba Associações, e ordenar pela primeira coluna separa as variáveis dos termos. Quando há os dois tipos, os botões **Todos · Termos · Variáveis**, ao lado da busca, mostram apenas um grupo, e a ordem e a busca se aplicam dentro dele. O download inclui a tabela inteira, na ordem da tela. Ao trocar de tópico, cada tabela mantém a sua ordem, e esta mantém também o grupo.

O esperado é o n que o tópico teria sem associação, calculado como o N do item multiplicado pela proporção do tópico entre os documentos classificados. Não há piso de n, de modo que um termo frequente que nunca aparece no tópico (n = 0) é a sub-representação mais forte. A tabela começa pelo χ² mais negativo. Clicar em uma linha abre o mesmo painel da célula do tópico na aba Associações e, com n = 0, a aba do tópico fica vazia e a aba Corpus geral mostra onde o item aparece.

### Regras comuns

As três tabelas têm busca, ordenação por qualquer coluna, cabeçalho fixo e ícone de download. Vocabulário e Variáveis associadas seguem a mesma regra, com **associação positiva, significativa e presente em ao menos 2 documentos do tópico** (ver [Associações (χ²)](08-associacoes.md)). As associações não significativas aparecem apenas na aba Associações (χ²). F e N contam os documentos classificados, tanto nos termos quanto nas variáveis.

## Documentos característicos

A aba lista os documentos do tópico, do mais ao menos representativo, com o vocabulário característico marcado no texto. A aba e os painéis de textos abertos pelas redes, pelos gráficos e pelas tabelas usam a mesma tela, com a mesma busca, paginação e marcação. O ⚙ da aba define o número de documentos exibidos, que é o mesmo do pacote de resultados (ver [Exportação](12-exportacao.md)). O ícone de download, ao lado do ⚙ e no topo do painel do tópico, exporta os documentos da tela, com a busca, em HTML, Alceste/IRaMuTeQ, CSV ou JSON (ver [Conjuntos de documentos](12-exportacao.md#conjuntos-de-documentos)).

### Marcação

Dois controles ficam fixos no topo da lista:

| Controle | O que faz |
| --- | --- |
| **Marcar** | Liga e desliga cada critério, com a sua marca tipográfica: **χ² em negrito**, *similaridade (N-Simi) em itálico* e N-TF-IDF sublinhado. |
| **Destacar** | Colore o fundo conforme a **convergência**, com tom leve para uma marca e tom forte para três. |

Um critério desligado em **Marcar** deixa de contar também para a cor do **Destacar**.

Nos painéis abertos a partir de um **termo** (textos com o termo ou textos de uma ligação), o termo procurado recebe um contorno na cor do tópico quando o Destacar está ligado, tracejado nas ligações em que o outro termo não está próximo. Com o Destacar desligado, o termo procurado recebe fundo.

A escolha é única por projeto, aplica-se à aba e aos painéis e é mantida entre sessões.

**Linha de variáveis.** Cada texto mostra os valores de variável do documento, e os que o χ² associou ao tópico aparecem em negrito. Apenas a sobrerrepresentação é marcada.

### Vocabulário associado nos painéis

Os painéis de termo e de variável mostram em cada aba o **Vocabulário associado**, com o botão, a faixa de termos e o filtro descritos na [Série temporal](05-serie-temporal.md). A lista reúne os termos sobrerrepresentados nos documentos com o termo ou a variável consultados, em comparação com os demais documentos da aba. Em uma aba de tópico, a comparação é feita com os demais documentos do tópico e, na aba Corpus geral, com o restante do corpus, incluindo os não classificados. Para uma variável, esse último caso corresponde à análise de especificidades da variável, independente do modelo. O documento sem valor na variável é considerado sem o valor. O teste é o χ² 2×2, com o termo presente em ao menos 3 documentos da referência e 2 do conjunto. No painel de termo, o próprio termo não aparece na lista. Clicar em um termo da faixa filtra os documentos por ele, apenas na aba em que foi escolhido. O ícone de download no fim da faixa exporta a lista inteira, com os sub-representados (ver [Exportação](12-exportacao.md)). A faixa não existe no pacote de resultados.

### Ordem dos documentos

Todo documento retido recebe um **escore de representatividade** no seu tópico, entre 0 e 1. É o mesmo escore em todas as consultas de texto (textos do tópico, textos com um termo, textos de uma ligação e textos de uma variável), de modo que o termo consultado filtra os documentos, mas não altera a ordem.

Cada critério (N-TF-IDF, N-Simi e χ²) produz o seu escore em três passos:

1. **Pesos dos termos.** Os termos característicos recebem o peso atribuído pelo critério, isto é, o N-TF-IDF (já dividido pelo maior do tópico), o N-Simi (o cosseno com o centroide) ou o χ² dividido pelo maior χ² do tópico.
2. **Afinidade do documento.** Produto entre o vetor TF-IDF do documento e o vetor de pesos.
3. **Comprimento.** A divisão usa a **normalização pivotada** (Singhal, Buckley & Mitra, 1996), com inclinação 0,3, intermediária entre o cosseno, que favorece o documento curto, e a soma bruta, que favorece o longo.

O resultado de cada critério é dividido pelo maior valor do tópico, e o escore final é a **média dos três**. O escore 1,000 só é atingido pelo documento mais representativo pelos três critérios ao mesmo tempo. Os escores não são comparáveis entre tópicos, porque a divisão pelo maior valor é feita dentro de cada tópico. As três colunas por critério aparecem ao lado do escore.

O documento não classificado não recebe escore, e as abas dos não classificados e do Corpus geral seguem a ordem do corpus.

## Rede de palavras

A rede de palavras do tópico liga os termos dos documentos do tópico, com as mesmas métricas e o mesmo formulário da [rede de palavras do corpus](06-rede-de-palavras.md), com as seguintes diferenças.

- **As unidades de contagem são apenas os documentos do tópico.** O NPMI e o Jaccard são locais, de modo que um termo presente em quase todo o tópico fica próximo de 0 com todos os outros. Em uma ligação entre termos raros, o N da ligação mostra em quantos documentos ela se apoia, e a contagem mínima exclui esses termos.
- **Máximo de termos.** O padrão é 50, até 500.
- **A mesma rede se aplica a todos os tópicos.** Trocar de tópico mantém a rede em tela, aplicada ao novo tópico.
- **Todos os nós têm a cor do tópico.**
- **Configuração compartilhada.** Os filtros da rede podem ser aplicados a todos os tópicos (ver [Redes: interação e filtros](07-redes-interacao-e-filtros.md)).

O pacote de resultados inclui as redes do tópico para cada tópico exportado.

## Nuvem de palavras

A nuvem reúne os termos das três listas do tópico. O tamanho de cada termo é proporcional ao **N-TF-IDF** no tópico, ponderado pela raridade entre tópicos quando a opção está ligada na [Etapa 06](../06-modelagem-de-topicos.md), e não à frequência. Um termo da lista χ² aparece na nuvem e só fica grande se também tiver N-TF-IDF alto. A cor indica a convergência entre os três critérios (N-TF-IDF, N-Simi e χ²). O mesmo critério se aplica à nuvem do nó da rede de tópicos.

### Imagem e dados

O ícone de download do cabeçalho, ao lado do ⚙, exporta a nuvem em PNG, como está na tela, ou em SVG, com cada termo como texto e a fonte embutida, editável no Inkscape ou no Illustrator. A disposição das palavras usa semente fixa, de modo que o arquivo reproduz a nuvem da tela. Os dados incluem todos os termos do tópico, com o N-TF-IDF, o número de critérios que concordam e a indicação de que o termo coube ou não na nuvem (ver [Exportação](12-exportacao.md)).

## Referências

Singhal, A., Buckley, C., & Mitra, M. (1996). Pivoted document length
normalization. *Proceedings of the 19th Annual International ACM SIGIR
Conference on Research and Development in Information Retrieval* (pp. 21-29).
https://doi.org/10.1145/243199.243206
