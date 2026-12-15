---
label: "Rede de tópicos"
kicker: "Etapa 08 · Resultados"
keywords: "rede de tópicos enriquecida grafo tópicos termos categorias variáveis χ² similaridade entre tópicos ligações bruto escalado nuvem no nó contraste da nuvem comunidades cards física filtros cor do termo"
---

A rede de tópicos comporta, em um só grafo, os tópicos, os seus termos característicos e as variáveis associadas a cada um. As ligações entre tópicos indicam a similaridade entre os centroides (o cosseno centralizado descrito na [Etapa 06](../06-modelagem-de-topicos.md)), as ligações entre tópico e termo indicam o N-TF-IDF, o N-Simi e o χ², e as ligações entre tópico e variável indicam o χ² da associação.

## Criar e configurar

As redes de tópicos são criadas pelo **+** ao lado do título e seguem as regras dos botões numerados descritas em [Redes: interação e filtros](07-redes-interacao-e-filtros.md). O botão de cada rede mostra apenas o número, e o seu balão resume a configuração. Cada rede tem física e filtros próprios e não é gravada em disco, então, ao ser reaberta, é recalculada com as posições, o congelamento e o zoom vigentes.

| Parâmetro | Padrão | O que faz |
| --- | --- | --- |
| Termos por tópico | 10 (0 a 50) | Número de termos de cada tópico incluídos como nós, escolhidos pela soma de N-TF-IDF, N-Simi e χ². |
| Variáveis por tópico | 5 (0 a 50) | Número de variáveis associadas incluídas como nós, com "Variáveis" ligado. A escolha de variáveis e valores é a mesma da [Análise de Correspondência](04-correspondencias.md). |
| Contagem mínima | tópicos 5, termos 3, variáveis 3 | Número mínimo de documentos para que o nó seja incluído. |
| Percentis | corte de base 0, complementares 80 | Ver [Redes: interação e filtros](07-redes-interacao-e-filtros.md). |
| Árvore máxima | ligada | Reduz as ligações entre tópicos à árvore geradora máxima. |
| Ligações complementares | desligadas | Reintroduzem, depois da árvore, os pares acima do percentil. |
| Detecção de comunidades | desligada | Agrupa os nós pelos mesmos métodos das redes de palavras. |
| Formato do nó do tópico | · | No formato nuvem, o nó exibe de 5 a 30 termos (padrão 10). |
| Contraste da nuvem | 0,4 (0 a 1) | Peso do N-TF-IDF no tamanho dos termos da nuvem do nó. Em 0, o tamanho não depende do escore, e o termo só diminui quando falta espaço. Em 1, o tamanho é proporcional ao escore. |

O balão do nó de tópico apresenta o vocabulário característico e as **variáveis associadas**, em blocos separados. Essa lista inclui todas as variáveis significativas no χ², não apenas as desenhadas, já que o limite de variáveis por tópico restringe somente os nós.

## Cor do termo ligado a vários tópicos

O termo ligado a mais de um tópico recebe a cor do tópico em que tem o maior **N-TF-IDF bruto**, isto é, o TF-IDF médio nos documentos do tópico, multiplicado pelo IDF entre tópicos quando o modelo usa essa ponderação.

## Valor das ligações

| Ligação | Valor no balão e no cartão | Espessura |
| --- | --- | --- |
| Entre tópicos | Similaridade entre os centroides (cosseno de −1 a 1, do qual apenas os valores positivos formam ligações). | Similaridade dividida pela maior do corte por percentil da rede. Muda com o percentil, enquanto a similaridade permanece a mesma. |
| Tópico e termo | Escore, a média dos três critérios, cada um dividido pelo maior valor do tópico. O cartão lista os critérios, e o N-Simi e o χ² aparecem como **bruto \| escalado**. | Escore. |
| Tópico e variável | χ² da associação. O cartão mostra **bruto \| escalado**, em que o escalado é o χ² dividido pelo maior χ² de variável do tópico. | χ² escalado. |

Com a opção **Rótulos nas ligações**, o valor aparece também no desenho, nas ligações entre tópicos e entre tópico e termo. As ligações entre tópico e variável, tracejadas, não recebem esse rótulo, e a espessura indica a força relativa.

Centralidades e comunidades usam o valor bruto, e a árvore máxima é a mesma com os dois. As pontes de "Manter a rede conectada" mostram apenas o valor bruto.

Nas exportações, `peso` é o peso do desenho, e `peso_bruto` e `peso_escalado` são o valor original e o dividido pelo maior, que ficam em branco nas ligações entre tópico e termo, cujo peso soma os critérios.

## Exportação

O pacote de resultados inclui cada rede de tópicos em um arquivo e, nas redes que desenham o tópico como nuvem, as nuvens dos nós (ver [Exportação](12-exportacao.md)).
