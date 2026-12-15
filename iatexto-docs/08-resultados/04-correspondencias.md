---
label: "Análise de Correspondência"
kicker: "Etapa 08 · Resultados"
keywords: "análise de correspondências ac afc plano fatorial tópicos termos categorias presença mínima do termo elementos suplementares ilustrativos ativos inércia contribuição top n contingência 2d 3d comprimir extremos rótulos visíveis folga benzécri"
---

A **Análise de Correspondência** (Benzécri, 1973) projeta tópicos, termos e variáveis em um plano de poucas dimensões a partir da tabela de contingência tópico × termo, em que cada célula é o número de documentos do tópico que contêm o termo. Tópicos próximos entre si têm perfis de vocabulário semelhantes e termos próximos entre si se distribuem de modo semelhante entre os tópicos. Entre um tópico e um termo, a proximidade indica associação apenas de forma aproximada, porque os dois conjuntos são sobrepostos no mesmo mapa. Os percentuais nos títulos dos eixos indicam quanto da inércia total cada dimensão explica. O ajuste usa o pacote `prince`.

O **+** cria uma análise, e cada uma é um botão numerado, ao lado do título, com o número e a dimensão ("1 · 2D"), até 8 por projeto. O formulário é o mesmo do [mapa semântico](03-mapa-semantico.md). Apenas a presença mínima do termo refaz o cálculo, e os demais campos recortam ou alteram a aparência de coordenadas já calculadas.

## Presença mínima do termo

Número mínimo de documentos que devem conter o termo para que ele seja incluído como coluna ativa (padrão 3, de 1 a 100). Os termos abaixo desse piso não participam do cálculo dos eixos. A AC posiciona cada termo pelo seu **perfil** entre os tópicos. O máximo de termos exibidos esconde termos sem alterar os eixos, que já foram previamente calculados.

## Variáveis suplementares

As variáveis são projetadas como **elementos suplementares**, que recebem posição no plano, mas não participam do cálculo dos eixos (Lebart, Morineau & Piron, 1995). Ligar ou desligar "Variáveis" não move nenhum termo.

A opção "Variáveis" é desligada por padrão, na AC e na rede de tópicos, e, ao ser ligada, marca todas as variáveis. A caixa de cada variável marca ou limpa todos os valores dela, e a seta ▸ abre a lista dos valores com o número de documentos de cada um, do maior para o menor. Acima de dez valores, os demais ficam reunidos em "+ N valores" e uma variável com parte dos valores marcados aparece com a caixa em estado intermediário. Apenas os valores que atingem o piso de ocorrências do χ² são listados, e uma variável booleana é um único ponto, sem lista.

## 2D ou 3D

O formulário escolhe entre o plano D1 × D2 e o espaço D1 × D2 × D3. O ajuste sempre guarda três componentes, de modo que alternar entre 2D e 3D não recalcula nada. O 3D exige ao menos 4 tópicos.

## Exibição

- **Termos característicos**: apenas os termos característicos de algum tópico são exibidos, como nas redes de palavras, mas os demais participam do cálculo.
- **Máximo (0 = todos)**: recorte da exibição pela **contingência (N)**, o número de documentos classificados em que o tópico, o termo ou a variável está presente. O padrão é 300 termos e todos os tópicos e variáveis. O N define também o tamanho e a prioridade dos rótulos dos termos.
- **Comprimir extremos (log)**: a mesma transformação descrita em [Mapa semântico](03-mapa-semantico.md). Na AC, a mediana e o desvio são calculados com todos os tópicos e termos ativos do ajuste, e não apenas com os exibidos.
- **Rótulos**: termos e variáveis são pontos, e apenas parte deles recebe texto, pela regra de *Rótulos sem sobreposição* da prévia do mapa semântico, na [Etapa 05](../05-representacao-semantica.md). A escolha segue o N, é feita na vista atual e é refeita a cada zoom ou giro. No ⚙, **Visíveis** (padrão 200, 0 = sem limite além do espaço) define o número máximo de rótulos por vista, separadamente para termos e variáveis, e **Folga** define o espaço entre eles. A fonte vai de 4 a 50 (padrão 7 a 14), e o rótulo do tópico, de 6 a 50 (padrão 12).
- Termos e variáveis têm a mesma prioridade, de modo que os rótulos alternam entre os dois grupos e o espaço não usado por um fica para o outro. As caixas dos tópicos ficam sempre visíveis. Esconder **Termos** ou **Variáveis** na legenda esconde também os rótulos do grupo.

Balões, clique e rótulos de tópico seguem o [mapa semântico](03-mapa-semantico.md). No 3D, o SVG traz a cena (pontos e grade) como imagem em 4× e os rótulos, as caixas, a legenda e os eixos como texto vetorial.

## Referências

Benzécri, J.-P. (1973). *L'analyse des données: Tome 2. L'analyse des
correspondances*. Dunod.

Lebart, L., Morineau, A., & Piron, M. (1995). *Statistique exploratoire
multidimensionnelle*. Dunod.
