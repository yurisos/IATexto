---
label: "Redes: interação e filtros"
kicker: "Etapa 08 · Resultados"
keywords: "redes cards lixeira percentis corte de base complementares árvore máxima kruskal pontes manter a rede conectada componentes tamanho espessura comunidades louvain leiden greedy modularity modularidade resolução contraste das ligações menus filtros configurações exportar ajustar à tela congelar posições selecionar ctrl shift elipse cartão balão buscar nó opacidade proporcional corte por escore ocultar nós isolados peso mínimo reorganizar configuração compartilhada nome das comunidades posições lembradas centralidade grau força grau-força proximidade intermediação vetor próprio bruto escalado"
---

Esta página descreve as regras comuns às três redes, a [rede de tópicos](01-rede-de-topicos.md), a [rede de palavras do corpus](06-rede-de-palavras.md) e a [rede de palavras do tópico](11-topico-em-detalhe.md). O visualizador do pacote de resultados segue as mesmas regras de interação.

## Redes em botões numerados

Cada rede criada pelo **+** se torna um botão numerado ao lado do título.

- **O número identifica a rede** e não muda quando outra rede é excluída e não é reaproveitado. Quando todas as redes da tela são excluídas, a numeração recomeça do 1.
- **O ⚙ configura a rede em tela.**
- **A lixeira, depois do +, exclui a rede em tela**, depois de confirmação, com a configuração, as posições, os nomes de comunidade, os filtros e o resultado gravado. A rede à esquerda passa a ser a rede em tela.
- **Até 8 redes** em cada tela. No limite, o + fica desabilitado.
- **As três últimas redes visualizadas ficam abertas** e a troca entre elas é imediata. As demais voltam com as posições, o congelamento e o zoom em que ficaram.
- **As redes são mantidas depois de um modelo novo.** A lista permanece e cada rede é recalculada na primeira vez em que é aberta.

## Construção do grafo

**Percentis.** Apenas os pares com peso **positivo** (similaridade, coocorrência, NPMI ou Jaccard acima de 0) podem formar ligações. Entre eles, o **corte de base** (padrão 0) define os pares incluídos no grafo, e as **complementares** (padrão 80) reintroduzem, depois da árvore máxima, os 20% de pares mais fortes. Com a árvore máxima ligada, a árvore desenhada é a mesma com qualquer corte de base que mantenha o grafo conectado, mas o corte altera as centralidades medidas sobre o grafo do corte. Com a árvore desligada, o corte de base controla a densidade da rede.

**Árvore máxima.** A árvore geradora de peso máximo é calculada pelo algoritmo de Kruskal (1956). Com pesos distintos, ela é única e, nos empates, o algoritmo decide pela ordem das ligações no grafo, de forma determinística.

**Manter a rede conectada.** Como apenas pares positivos formam ligações, a rede pode ficar dividida em componentes mesmo com o percentil em 0. A opção é desmarcada por padrão, e o cabeçalho informa "N componentes". Quando marcada, ela liga cada par de componentes pela ligação mais forte entre eles, procurada fora do corte (as **pontes**), e o cabeçalho passa a informar "N pontes". São incluídas exatamente tantas pontes quanto o número de componentes menos um, com ou sem árvore máxima. Com o corte em 0, toda ponte é negativa. A ponte tem a cor e a espessura das demais ligações do mesmo tipo, e apenas a ponte negativa se distingue, em tracejado longo. As pontes não alteram o corte, a árvore nem as complementares. Nas medidas sobre a rede desenhada, que são o padrão, a ponte positiva é considerada como qualquer ligação desenhada, e a negativa nunca é considerada. Na coocorrência, no NPMI e no Jaccard, apenas um par que coocorre ao menos uma vez pode formar ponte, de modo que um grupo sem coocorrência com os demais continua separado e o cabeçalho mostra os dois números ("1 ponte · 2 componentes"). Na rede semântica, um termo sem vetor não recebe ponte.

**Tamanho e espessura.** Nós e ligações são escalados **por tipo** (tópico, termo e variável, e tópico↔tópico, tópico↔termo e tópico↔variável) pela fração do maior valor do tipo, com tamanho = mínimo + fração × (máximo − mínimo). Com mínimo igual ao máximo, todos ficam iguais. No ponto e no círculo, o raio é linear na fração, e a nuvem do tópico segue a raiz quadrada. A ponte negativa usa a mesma escala pelo valor absoluto, com um piso para o tracejado.

**Contraste das ligações** (0 a 1) altera apenas o desenho. As ligações na cor de um tópico ou de uma comunidade são clareadas em direção ao branco na proporção 1 − contraste, e em 1 a ligação tem a cor pura. Por padrão, o contraste é automático e acompanha a densidade da rede desenhada. Ele é de 0,85 em uma rede com grau médio de até 2, como a árvore máxima, e diminui 0,12 a cada vez que o grau médio dobra, até o mínimo de 0,45. A largura das ligações também é automática, proporcional ao tamanho típico dos nós e mais fina nas redes mais densas. Um valor digitado substitui o automático, e **redefinir** o restaura. Os cinzas fixos (tópico–tópico, tópico–variável e as ligações da rede do corpus sem comunidades) clareiam abaixo do padrão e escurecem acima dele, até a metade da luminosidade em 1.

## Comunidades

As três redes usam os mesmos métodos sobre o grafo ponderado (na rede de tópicos, pela similaridade bruta), com a mesma semente aleatória (42):

| Método | Como agrupa |
| --- | --- |
| Louvain (padrão) | Maximiza a modularidade em duas fases repetidas, que movem cada nó para a comunidade vizinha que mais a aumenta e agregam cada comunidade em um único nó (Blondel et al., 2008). |
| Leiden | Acrescenta ao Louvain uma fase de refinamento que garante comunidades conexas (Traag, Waltman & van Eck, 2019). |
| Greedy Modularity | Fusão aglomerativa que parte de um nó por comunidade e une, a cada passo, o par que mais aumenta a modularidade (Clauset, Newman & Moore, 2004). É determinístico. |

A modularidade compara o peso das ligações internas de cada comunidade com o esperado em um grafo aleatório com a mesma distribuição de forças. A **resolução** γ (de 0,1 a 5, padrão 1) pondera esse valor esperado. Acima de 1, a partição favorece comunidades menores e mais numerosas e, abaixo de 1, comunidades maiores e menos numerosas (Reichardt & Bornholdt, 2006).

O cabeçalho da rede mostra a **modularidade** Q da partição (Newman & Girvan, 2004; Newman, 2006), sempre medida com γ = 1, que é a fração do peso das ligações dentro das comunidades menos a fração esperada em um grafo aleatório com as mesmas forças. Q é medida no grafo em que as comunidades foram buscadas, que reúne todas as ligações positivas ou apenas a rede desenhada, conforme a opção.

## Menus

| Onde | Menu | O que tem |
| --- | --- | --- |
| Lateral esquerda | **Filtros** | Busca e seleção de nós e recorte do que é exibido, sem refazer o cálculo. A lixeira ao lado do título restaura o padrão. |
| Lateral direita | **Configurações** | **Vista**, com congelar posições e rótulos nas ligações, e **Física**, com o modo de visualização (ForceAtlas2, BarnesHut, Repulsion) e os seus parâmetros. |
| Canto ↙ | **Ajustar à tela** | Enquadra a rede inteira. |

Os dois menus laterais podem ficar abertos ao mesmo tempo e reduzem a área da rede. A largura de cada um muda ao arrastar a sua borda, e arrastar além do mínimo ou dar duplo clique na borda fecha o menu. A largura escolhida vale para as três redes. A imagem e os dados são exportados pelo ícone de download do cabeçalho, ao lado do ⚙ (ver [Exportação](12-exportacao.md)).

O **formulário de configuração** (⚙ no cabeçalho) define a rede e a recalcula, **Configurações** define como ela é desenhada e **Filtros** define o que dela é exibido.

**Congelar posições** desliga a simulação, e alterar qualquer parâmetro de física volta a ligá-la. O congelamento fica salvo com o desenho da rede.

## Seleção e clique

**O clique simples em um nó abre o painel de textos, e o duplo clique abre o cartão.** Nenhum dos dois altera a seleção nem move a câmera. O clique simples aguarda o intervalo do duplo clique antes de ser aplicado, e o balão do nó se recolhe quando o painel abre.

**Selecionar um nó destaca a rede em três níveis.** A vizinhança direta fica como está, a segunda vizinhança fica mais clara e os demais nós ficam transparentes. Os nós permanecem onde estavam, e a física não rearranja nada.

**A seleção usa o Ctrl** (Cmd no Mac). **Ctrl + clique** em um nó acrescenta o nó à seleção ou o retira dela, sem abrir o painel, e **Ctrl + arrastar**, a partir de qualquer ponto, desenha uma elipse que, ao soltar, acrescenta à seleção os nós com o centro dentro dela e enquadra o conjunto. **Shift + arrastar** desenha a mesma elipse, e o clique com Shift não tem efeito. A busca também seleciona nós, pelas caixas da lista, e cada nó selecionado inclui a sua vizinhança direta no destaque.

O cursor indica o efeito do Ctrl, com uma cruz no fundo, uma seta com **+** sobre um nó fora da seleção e uma seta com **−** sobre um nó selecionado. Os nós selecionados têm o rótulo em negrito e, no círculo e na nuvem, um contorno fino. Com o Ctrl pressionado, o nó sob o cursor mostra um **halo** no seu formato, na cor de destaque se vai ser incluído e em cinza se vai ser retirado, e, enquanto a elipse é desenhada, os nós que serão incluídos aparecem com o halo.

**Clicar no fundo** ou pressionar **Esc** desfaz a interação em duas etapas. A primeira fecha o cartão aberto e, com o **Esc**, também os menus laterais, que o clique no fundo mantém abertos. A segunda desfaz a seleção e restaura a vista anterior, desde que a vista não tenha sido alterada depois (roda, arraste ou ajustar à tela). Arrastar não conta como clique, mesmo em um arraste curto.

**Balão e cartão.** O balão mostra o tipo, o rótulo, as contagens e a comunidade do nó (pelo nome atual) e, no nó de tópico, o vocabulário característico e as variáveis associadas. As **centralidades** aparecem apenas no cartão.

### Gestos do mouse

| Gesto | Efeito |
| --- | --- |
| Arrastar com o botão esquerdo a partir do fundo | Move a vista. |
| Arrastar com o botão direito (ou o do meio), em qualquer ponto | Move a vista, também a partir de um nó, sem mover o nó. |
| Arrastar com o botão esquerdo sobre um nó | Move o nó. |
| Clique em um nó | Abre o painel de textos. |
| Duplo clique em um nó | Abre o cartão. |
| Ctrl + clique em um nó | Acrescenta o nó à seleção ou o retira dela. |
| Ctrl (ou Shift) + arrastar | **Seleção por área**, com uma elipse que acrescenta à seleção os nós dentro dela. Uma elipse sem nós não altera nada, e **Esc** cancela o gesto. Nós apagados pelo destaque ou pelos filtros não são incluídos. |
| Duplo clique esquerdo no fundo | Ajusta à tela o que está desenhado, como o ícone ↙, ou enquadra o destaque quando há seleção. |
| Duplo clique direito no fundo | Esconde ou mostra todos os nós. |
| Roda | Zoom. |

A elipse é inscrita no retângulo do arraste, de modo que o ponto inicial é um canto e um nó nesse ponto fica de fora. Ela acompanha a rede se a área mudar de tamanho ou se a roda aplicar zoom durante o gesto.

## Filtros de visualização

O painel esquerdo recorta a rede montada em duas seções, **Nós** e **Ligações**. Nenhum filtro altera os dados, e desligá-lo restaura o desenho inteiro. Enquanto algum filtro está ligado, o ícone do painel mostra um ponto.

**Nós**

| Filtro | O que faz |
| --- | --- |
| Buscar | Encontra nós pelo rótulo, sem distinguir acentos nem maiúsculas. Cada resultado tem uma caixa que o destaca e, na rede de tópicos, a linha indica se é tópico, termo ou variável. Os nós em destaque continuam na lista, com ou sem busca. |
| Comunidades | Liga e desliga cada comunidade detectada e permite nomeá-la. Os nós sem comunidade não são escondidos por este filtro. |
| Opacidade proporcional | A opacidade de cada nó e das suas ligações passa a seguir a centralidade. A **intensidade** define o contraste. Em 0, todos os nós ficam opacos e, em 1, o menos central quase desaparece. |
| Corte por escore | Esconde os nós abaixo do corte na medida escolhida (0 a 1). |
| Ocultar nós isolados | Esconde os nós que ficam isolados depois dos outros filtros. Vem ligado. |

A medida de centralidade é escolhida uma vez e se aplica aos dois filtros que a usam. O nó sem essa medida, como termos e variáveis na rede de tópicos, recebe a média dos vizinhos que a têm.

**Nome das comunidades.** Cada comunidade recebe um rótulo automático, formado pelos números dos tópicos que ela reúne, em ordem (`1.2.6.8`), na rede de tópicos, e pelas três primeiras letras de cada termo (`dro.fam.vic`) nas redes de palavras. Os termos são ordenados pela **centralidade** escolhida no filtro, da mais alta para a mais baixa, e o rótulo tem no máximo dez partes, com reticências quando há mais. Clicar no nome abre o campo de edição, e o nome digitado substitui o automático e fica guardado por projeto e por rede. O botão ao lado, ou apagar o campo, restaura o automático. O **número** continua à esquerda e corresponde à coluna `comunidade` dos arquivos.

O nome dado e a condição de comunidade escondida se aplicam à comunidade com **exatamente os mesmos membros**, e não ao número. Se a rede for refeita e a comunidade só mudar de número, o nome a acompanha, mas, se ela ganhar ou perder um nó, volta ao rótulo automático e é exibida de novo. Refazer a modelagem ou refinar os tópicos (fundir, excluir, reduzir não classificados e desfazer cada operação) apaga os nomes e as comunidades escondidas de todas as redes, mas renomear tópicos não os apaga.

**Ligações**

| Filtro | O que faz |
| --- | --- |
| Árvore · Complementares · Pontes | Uma caixa por origem das ligações entre nós do mesmo tipo, isto é, a árvore máxima, as complementares e as pontes (sem árvore, a caixa é "Ligações"). A ligação escondida é considerada ausente em "Ocultar nós isolados". |
| Peso mínimo | Esconde as ligações mais fracas, com o corte definido como fração da ligação mais forte do tipo (0,30 = 30% dela). Também se aplica às pontes, pelo peso com sinal. |

Na rede de tópicos, o peso mínimo tem **um controle por tipo de ligação** (tópico↔tópico, tópico↔termo e tópico↔variável), porque similaridade e χ² têm escalas diferentes. Nas redes de palavras, há um único tipo.

Por padrão, o filtro **não reorganiza** a rede, e os nós restantes ficam onde estavam. A opção *Reorganizar a rede* retira da simulação os nós ocultos, e a física recompõe o desenho com os nós restantes. Com as posições congeladas, a reorganização ocorre quando a rede é descongelada.

**Configuração compartilhada.** Nas redes de palavras do tópico, a opção no topo do painel aplica os filtros em tela a **todos os tópicos** da mesma rede, isto é, medida, opacidade proporcional e intensidade, corte por escore, peso mínimo, origem das ligações, nós isolados e reorganização. Alterar qualquer um deles em um tópico altera todos. As **comunidades** ficam de fora, porque a comunidade 2 de um tópico não tem relação com a comunidade 2 de outro, assim como a **seleção** de nós. O compartilhamento é feito por rede, de modo que a rede "2 · NPMI" compartilha os filtros apenas consigo mesma nos outros tópicos, e o peso mínimo compartilhado é o mesmo corte relativo, e não o mesmo peso absoluto. Desmarcar a opção devolve a cada rede os filtros que ela tinha antes e mantém na rede em tela os filtros em uso.

## Posições lembradas

Ao voltar à aba ou reabrir o projeto, a rede reaparece com a disposição em que ficou. Com a física ligada, as coordenadas servem de ponto de partida para a simulação e, com as posições congeladas, a rede volta exatamente como estava. Cada rede guarda os seus últimos cinco desenhos, um por conjunto de nós, de modo que alterar um parâmetro do formulário produz outra rede, com desenho novo, e voltar ao parâmetro anterior recupera o desenho daquela rede.

A disposição fica gravada na pasta do projeto (em `layouts/`), com os nomes das comunidades e os ajustes de física de cada rede, e acompanha o projeto quando ele é duplicado ou exportado como pacote de projeto.

## Centralidade dos nós

O cartão de um nó apresenta seis medidas, cada uma em **bruto | 0–1**. O valor bruto é comparável entre redes e entre configurações da mesma rede, e o escalado é a medida dividida pela maior medida da rede. A intermediação 0 indica que o nó nunca está em um caminho mínimo.

| Medida | Definição | Interpretação |
| --- | --- | --- |
| Grau | fração dos demais nós com que o nó se liga | com quantos nós o nó se liga |
| Força | soma dos pesos das ligações do nó (Barrat et al., 2004) | com que intensidade o nó se liga |
| Grau-força | combinação do grau e da força, com o mesmo peso para os dois (Opsahl, Agneessens & Skvoretz, 2010) | as duas medidas combinadas |
| Proximidade | inverso da distância média aos demais nós | quão perto o nó está do restante da rede |
| Intermediação | fração dos caminhos mínimos entre outros nós que passam pelo nó, pelo algoritmo de Brandes (2001) | quanto o nó liga partes da rede |
| Vetor próprio | peso do nó no autovetor principal da matriz de pesos | ligação a nós também centrais |

Grau, força e grau-força usam o grafo de **similaridades**, e proximidade e intermediação usam o grafo de **custos**, com custo = 1 / peso (Newman, 2001), de modo que uma ligação forte corresponde a um caminho curto. Na rede de tópicos, as medidas usam a similaridade bruta entre os tópicos. Proximidade, intermediação e vetor próprio são calculados com o igraph (Csárdi & Nepusz, 2006), e grau, força e grau-força, com o NetworkX (Hagberg, Schult & Swart, 2008).

**Grafo das medidas.** Por padrão, as medidas e as comunidades descrevem a **rede desenhada** (o corte, a árvore máxima, as complementares e as pontes positivas), com a opção *Centralidades e comunidades sobre a rede desenhada*, no formulário, ligada. Com a opção desligada, elas descrevem **todos os pares de similaridade positiva** (o grafo do percentil 0), e percentil, árvore máxima, complementares e pontes passam a alterar o desenho, mas não os valores. Similaridades negativas nunca são consideradas, e o cartão informa a base usada.

Em uma rede dividida em componentes, a proximidade é calculada dentro do componente e multiplicada pela fração da rede que o nó alcança (Wasserman & Faust, 1994), a intermediação considera apenas os caminhos dentro do componente e o vetor próprio se concentra no componente dominante. Grau, força e comunidades não são afetados.

## Referências

Barrat, A., Barthélemy, M., Pastor-Satorras, R., & Vespignani, A. (2004). The
architecture of complex weighted networks. *Proceedings of the National
Academy of Sciences*, 101(11), 3747-3752.
https://doi.org/10.1073/pnas.0400087101

Blondel, V. D., Guillaume, J.-L., Lambiotte, R., & Lefebvre, E. (2008). Fast
unfolding of communities in large networks. *Journal of Statistical
Mechanics: Theory and Experiment*, 2008(10), P10008.
https://doi.org/10.1088/1742-5468/2008/10/P10008

Brandes, U. (2001). A faster algorithm for betweenness centrality. *Journal of
Mathematical Sociology*, 25(2), 163-177.
https://doi.org/10.1080/0022250X.2001.9990249

Clauset, A., Newman, M. E. J., & Moore, C. (2004). Finding community
structure in very large networks. *Physical Review E*, 70(6), 066111.
https://doi.org/10.1103/PhysRevE.70.066111

Csárdi, G., & Nepusz, T. (2006). The igraph software package for complex
network research. *InterJournal, Complex Systems*, 1695.

Hagberg, A. A., Schult, D. A., & Swart, P. J. (2008). Exploring network
structure, dynamics, and function using NetworkX. *Proceedings of the 7th
Python in Science Conference* (pp. 11-15).

Kruskal, J. B. (1956). On the shortest spanning subtree of a graph and the
traveling salesman problem. *Proceedings of the American Mathematical
Society*, 7(1), 48-50. https://doi.org/10.1090/S0002-9939-1956-0078686-7

Newman, M. E. J. (2001). Scientific collaboration networks. II. Shortest
paths, weighted networks, and centrality. *Physical Review E*, 64(1), 016132.
https://doi.org/10.1103/PhysRevE.64.016132

Newman, M. E. J. (2006). Modularity and community structure in networks.
*Proceedings of the National Academy of Sciences*, 103(23), 8577-8582.
https://doi.org/10.1073/pnas.0601602103

Newman, M. E. J., & Girvan, M. (2004). Finding and evaluating community
structure in networks. *Physical Review E*, 69(2), 026113.
https://doi.org/10.1103/PhysRevE.69.026113

Opsahl, T., Agneessens, F., & Skvoretz, J. (2010). Node centrality in weighted
networks: Generalizing degree and shortest paths. *Social Networks*, 32(3),
245-251. https://doi.org/10.1016/j.socnet.2010.03.006

Reichardt, J., & Bornholdt, S. (2006). Statistical mechanics of community
detection. *Physical Review E*, 74(1), 016110.
https://doi.org/10.1103/PhysRevE.74.016110

Traag, V. A., Waltman, L., & van Eck, N. J. (2019). From Louvain to Leiden:
Guaranteeing well-connected communities. *Scientific Reports*, 9, 5233.
https://doi.org/10.1038/s41598-019-41695-z

Wasserman, S., & Faust, K. (1994). *Social network analysis: Methods and
applications*. Cambridge University Press.
