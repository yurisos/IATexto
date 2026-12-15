---
label: "Rede de palavras"
kicker: "Etapa 08 · Resultados"
keywords: "rede de palavras corpus npmi jaccard coocorrência semântica janela de contexto documento janela deslizante top-n contagem mínima máxima hub n-gramas tópico de pertença cor não classificados aba grafite corpus geral bouma"
---

A rede de palavras do corpus liga os termos do vocabulário por uma de quatro métricas. Cada rede é criada pelo **+** ao lado do título, com a **métrica** escolhida no topo do formulário, e se torna um botão numerado, ao lado do título, com o número e a sigla da métrica ("1 · NPMI", "2 · Cooc", "3 · Sem", "4 · Jacc"). O balão desse botão informa a métrica, a janela e o número de termos. O formulário de uma rede nova parte da configuração da rede em tela. As regras dos botões numerados, os gestos, os filtros e as centralidades são comuns às três redes e estão em [Redes: interação e filtros](07-redes-interacao-e-filtros.md).

## Formulário

| Parâmetro | Padrão | O que faz |
| --- | --- | --- |
| Métrica | escolhida ao criar | NPMI, Jaccard, coocorrência ou semântica. Não pode ser alterada depois de criada a rede. |
| Janela de contexto | 5 (0 a 20) | A unidade de contagem. Em 0, é o documento inteiro, e a partir de 1 (k) é uma janela deslizante de k + 1 termos. |
| Máximo de termos | 200 (até 1000) | Número de termos incluídos na rede. |
| Contagem mínima | 3 | Número mínimo de documentos para que o termo seja incluído. |
| Contagem máxima | 0 (sem limite) | Número máximo de documentos, que exclui os termos presentes em quase todos os documentos. |
| Árvore máxima, ligações complementares, percentis, comunidades | · | Ver [Redes: interação e filtros](07-redes-interacao-e-filtros.md). |
| Escala dos nós, largura e contraste das ligações, formato dos nós | · | Alteram apenas o desenho. |

O algoritmo da física é escolhido no painel **Configurações** da própria rede.

## Métricas

### Coocorrência

O peso é definido pelo número de **documentos** em que os dois termos aparecem a até k termos um do outro ou, com a janela em 0, no mesmo documento. Cada documento é contado uma vez, ainda que o par se repita nele.

### NPMI

O NPMI (Bouma, 2009) compara quantas vezes dois termos aparecem juntos com quantas apareceriam se fossem independentes. A **janela de contexto** define a unidade de contagem, que é a mesma na contagem de cada termo e na do par.

- **Janela 0.** Cada documento é uma unidade.
- **Janela k ≥ 1.** Uma janela de k + 1 termos percorre cada documento, um termo por vez e sem passar de um documento para outro, e cada posição é uma unidade. Um documento com até k + 1 termos conta como uma única janela. Dois termos ficam na mesma janela quando aparecem a até k termos um do outro, de modo que um par próximo aparece em mais janelas que um par distante.

O NPMI vai de −1 a 1. O valor 1 indica termos que só aparecem juntos, 0 indica coocorrência igual à esperada ao acaso, e valores negativos indicam termos que tendem a não aparecer juntos. Um par que nunca coocorre recebe 0 e não forma ligação. Por exemplo, em 82.923 documentos, um termo presente em 2.000 e outro em 1.500 coincidiriam em cerca de 36 documentos ao acaso. Se aparecem juntos em 40, o NPMI é 0,01, e se aparecem juntos em 20, é −0,07.

### Jaccard

O índice de Jaccard (Jaccard, 1901) é a proporção das unidades com algum dos dois termos em que os dois aparecem juntos.

O índice usa as mesmas unidades e contagens do NPMI e vai de 0 a 1. Ao contrário do NPMI, não desconta o acaso, de modo que todo par que coocorre tem J acima de 0, e penaliza frequências desiguais. Por exemplo, um termo raro que sempre aparece junto de um termo frequente tem J baixo e NPMI alto. Com a janela em 0 e o documento como segmento de texto, o resultado é o índice de Jaccard da análise de similitude do IRaMuTeQ.

### Semântica

A força da ligação é o cosseno centralizado entre os vetores dos termos (ver [Similaridade semântica](../06-modelagem-de-topicos.md)), e a janela não é usada. No Doc2Vec, um termo sem vetor não tem ligação semântica.

### Regras comuns da contagem

- A contagem é feita no **texto processado**, depois da remoção das palavras vazias, da lematização e dos demais procedimentos, de modo que a distância é medida nos termos que restaram e um n-grama ocupa a posição da sua primeira palavra.
- Um termo repetido dentro da janela é contado uma vez, porque a medida considera a presença e não a frequência.
- O valor de um par não depende do número máximo de termos.
- Toda ligação mostra no cartão e na exportação os três valores contados no texto, isto é, a coocorrência (N), o NPMI e o Jaccard do par, com a janela da rede.
- **N-gramas e palavras que os compõem.** Nas quatro métricas, o par formado por um termo e outro contido nele ("banco" e "banco central") não forma ligação nem ponte e não é considerado nas medidas, porque esses termos coocorrem por construção. No Doc2Vec, além disso, o vetor do n-grama é a média dos vetores das suas palavras. As demais ligações do n-grama são mantidas, e a sobreposição parcial ("banco central" e "central europeu") continua sendo contada.

## Cor do termo

Com a cor por **tópico de pertença**, um termo do vocabulário de mais de um tópico recebe a cor do tópico em que tem o maior **N-TF-IDF bruto**, isto é, o TF-IDF médio nos documentos do tópico, multiplicado pelo IDF entre tópicos quando o modelo usa essa ponderação.

## Painel de textos e não classificados

O clique em um termo ou ligação abre o painel de textos, com uma aba por tópico de pertença. Quando o modelo tem não classificados, a última aba, em grafite, é **Não classificados** e reúne os documentos com o termo que o modelo deixou sem tópico. Nessa aba, a lista segue a ordem do corpus, sem escore, vocabulário característico ou marcas de itálico (N-Simi), sublinhado (N-TF-IDF) e negrito (χ²). A linha de variáveis é mantida inteira, sem marca de associação.

O termo que não pertence a nenhum tópico mantém a aba **Corpus geral**, com todos os textos que o contêm. O pacote de resultados inclui todas as redes do corpus.

## Referências

Bouma, G. (2009). Normalized (pointwise) mutual information in collocation
extraction. *Proceedings of the Biennial GSCL Conference 2009* (pp. 31-40).
Gunter Narr.

Jaccard, P. (1901). Étude comparative de la distribution florale dans une
portion des Alpes et du Jura. *Bulletin de la Société Vaudoise des Sciences
Naturelles*, 37, 547-579.
