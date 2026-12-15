---
label: "Fusão"
kicker: "Etapa 07 · Refinamento"
keywords: "fusão"
---

A aba **Fusão** une tópicos iniciais em categorias, pelo dendrograma ou por seleção manual (botões **Dendrograma** e **Seleção**, no topo da aba). A fusão é aplicada uma vez por modelagem e **desfazer fusão** restaura o modelo anterior.

## Fusão pelo dendrograma

A distância de corte e o número de tópicos definem o mesmo corte. Clicar ou arrastar o cursor na árvore move o corte.

A árvore une os tópicos por ligação média (UPGMA) sobre a distância 1 − cosseno entre os centroides. A altura de cada junção é 1 − a similaridade média entre os tópicos dos dois lados, de 0 (idênticos) a 2 (opostos), com 1 neutro. As junções abaixo do corte recebem a cor que o tópico fundido terá na Etapa 08.

Com a CHD, a árvore representa a ordem das divisões hierárquicas e o ponto de corte desfaz a divisão mais recente.

Se alguma máscara tem rótulos de tópico, a fusão os transfere para o escopo pré-fusão, após confirmação.

## Fusão por seleção

A lista de tópicos mostra número, rótulo, três termos e tamanho. Clicar em um tópico o inclui no grupo ativo ou o retira, enquanto **+** cria outro grupo. Cada linha indica também o vizinho mais próximo no dendrograma, que pode ser incluído com um clique. Cada grupo precisa de ao menos dois tópicos e o campo de cada grupo define o rótulo do tópico fundido. **Aplicar** funde todos os grupos de uma vez.

## Rótulos antes e depois da fusão

Os tópicos fundidos recebem numeração e rótulo novos. Depois da fusão, esta aba edita os rótulos do modelo inicial, exibidos no dendrograma pré-fusão da Etapa 08, e indica em que tópico foi incluído cada tópico inicial (`→ 4`).
