---
label: "Série temporal"
kicker: "Etapa 08 · Resultados"
keywords: "série temporal datas modo categórico rótulos agrupamento automático unidade de calendário intervalos de mesma duração intervalos com a mesma quantidade de documentos formato de data automático dia primeiro mês primeiro DD/MM MM/DD documentos sem data balão por ponto balão por período vocabulário associado chips χ² período"
---

Mostra a frequência de cada tópico ao longo do tempo. O eixo usa a variável marcada como **temporal** na [Etapa 01](../01-banco-de-dados.md).

## Datas ou números

A série usa a variável marcada como **temporal** na [Etapa 01](../01-banco-de-dados.md). Com o formato **Ordinal (números em ordem crescente)**, os valores são lidos como números, como anos ou ondas de coleta, e a série segue a ordem numérica. Nos demais formatos, os valores são lidos como datas.

O formato **Automático** distingue `DD/MM/AAAA` de `MM/DD/AAAA`, lendo a coluna nas duas ordens e adotando a que reconhece mais valores. No empate, como em datas ISO ou em uma coluna em que todo dia é menor ou igual a 12, prevalece a ordem com o mês primeiro. O seletor de formato, na configuração da série, define um formato explícito.

## Agrupamento

- **Automático** (padrão): agrupa por unidade de calendário, escolhida pelo intervalo coberto pelas datas. Até 2 meses, o agrupamento é por dia, até 1 ano, por semana, até 5 anos, por mês, até 20 anos, por trimestre e, acima disso, por ano. Cada período começa e termina em uma fronteira do calendário, como o mês inteiro ou a semana de segunda a domingo.
- **Intervalos de mesma duração**: divide o período coberto em *n* intervalos de mesma duração (de 1 a 200), com fronteiras que não coincidem com o calendário. O valor 0 cria um ponto por data distinta. Intervalos sem documentos não aparecem.
- **Intervalos com a mesma quantidade de documentos**: divide os documentos em *n* intervalos com quantidades parecidas de documentos (de 1 a 200). Onde as datas são raras, o intervalo cobre um período longo, e onde são frequentes, um período curto. Os pontos ficam igualmente espaçados no eixo, e cada um leva o rótulo da primeira e da última data que contém. Documentos com a mesma data ficam sempre no mesmo intervalo, e por isso a série pode ter menos intervalos que o pedido, o que é indicado acima do gráfico.

O documento sem data reconhecível é excluído apenas da série e continua no seu tópico e nas outras abas. Quando há documentos excluídos da série, o Registro do projeto recebe um aviso com a contagem. A proporção ao lado de cada tópico na legenda se refere ao corpus inteiro e, por isso, pode ser maior que a soma da curva, enquanto as frequências relativas usam o total de cada período.

## Balão

O balão de um ponto mostra o período (o intervalo de datas ou o rótulo), o tópico, o número de documentos do tópico no período, a proporção que eles representam no período e no tópico ao longo da série, a variação em relação ao período anterior e os termos **sobrerrepresentados** e **sub-representados** no período dentro do tópico, com a marca de significância.

O teste é o χ² 2×2 do vocabulário do tópico, que compara os documentos do tópico no período com os documentos do tópico fora dele. Os documentos do tópico sem data ou sem valor são contados como fora do período. Todo o vocabulário do tópico é testado, com os pisos do χ² do aplicativo. O termo precisa estar em ao menos 3 documentos do tópico e, para ser considerado sobrerrepresentado, em ao menos 2 documentos do período, enquanto o sub-representado não tem piso no período. Apenas os resultados significativos (p < 0,05) são exibidos. Um tópico concentrado inteiramente em um período não tem base de comparação, então o balão não apresenta termos.

Os botões **Balão por ponto** e **Balão por período**, à direita do título, alternam para um balão que reúne todos os tópicos do período sob o cursor, do maior para o menor. No balão por período, cada tópico mostra também a variação da proporção em relação ao período anterior, em pontos percentuais (`20,1% (+2,2)`).

## Clique

Clicar em um ponto abre os documentos do tópico naquele período no painel de documentos do tópico, com a mesma ordem pelo escore, as mesmas marcas e a mesma cor por convergência. No balão por período, o clique abre os documentos da linha mais próxima do cursor.

À esquerda do **Destacar**, o botão **Vocabulário associado · N** indica quantos termos se destacam no período e mostra ou esconde, abaixo dele, uma faixa com esses termos, do maior ao menor χ², na cor do tópico. Quanto mais forte a cor, maior a significância (p < 0,05, 0,01 e 0,001). A faixa ocupa uma linha, e o `+N` no fim indica quantos termos não couberam e expande a faixa para três linhas com rolagem interna, enquanto "menos" volta a uma linha.

O balão de cada termo mostra os asteriscos e a razão n/N, isto é, quantos dos documentos do tópico com o termo estão no período, ao lado do valor esperado sem associação. Clicar em um termo filtra os documentos por ele, que aparece no texto com o realce de termo procurado. No pacote de resultados, há apenas o balão.
