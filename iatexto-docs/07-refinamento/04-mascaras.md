---
label: "Máscaras"
kicker: "Etapa 07 · Refinamento"
keywords: "máscaras"
---

## Máscaras de rótulos

Uma **máscara** é um conjunto nomeado de rótulos alternativos para a mesma análise, por exemplo em outro idioma ou com outro sistema de categorias. Cada máscara é um botão na barra da aba Máscaras, e o botão **+** cria uma nova, vazia ou preenchida com os rótulos do Original.

Clicar no botão abre a máscara para edição sem alterar os resultados. O interruptor **exibir nos resultados** aplica a máscara aberta sobre os rótulos do Original em todo o aplicativo e nas exportações. O botão da máscara exibida leva um ícone de olho e, sem máscara exibida, os resultados usam o **Original**, que reúne os rótulos editados nas abas Tópicos e Fusão e os rótulos automáticos.

- **Escopos.** Tópicos, Tópicos pré-fusão (depois de uma fusão), Vocabulário e Variáveis são subabas, cada uma com a sua cobertura ("12/40"). A busca e o filtro **todos · pendentes · com rótulo** atuam na subaba aberta, e **Salvar** grava todas.
- **Campo vazio** herda o rótulo do Original. Nada é gravado antes de salvar.
- **Planilha.** Os ícones de envio e de download importam e exportam os rótulos, com uma linha por tópico, por termo do núcleo do vocabulário e por valor de variável, ao lado do rótulo automático. A importação aceita também termos fora do núcleo.
- **Menu ☰.** Reúne renomear, duplicar, preencher os tópicos vazios com o Original, **limpar** a subaba aberta e **limpar tudo**, com confirmação. A lixeira exclui a máscara, também com confirmação.
- **Nova execução da [Etapa 06](../06-modelagem-de-topicos.md).** As máscaras de tópico recebem a marca `⚠`, porque a modelagem renumera os tópicos. Os rótulos são mantidos, mas só voltam a ser aplicados depois de conferidos e salvos.

Na [Etapa 08](../08-resultados.md), uma pílula ao lado do menu de exportação mostra a máscara exibida e permite trocá-la.

### Máscara de variáveis

O escopo **Variáveis** separa as variáveis **categóricas**, que podem ser associadas aos tópicos, das **descritivas**, que aparecem na aba Corpus, na linha de variáveis e no balão do mapa semântico, mas não caracterizam tópicos.

Cada variável tem um campo para o **nome**, no cabeçalho, e um campo por **valor**. O nome se aplica a todos os valores sem rótulo próprio. Por exemplo, trocar "Gênero" por "Gender" produz "Gender: fem" e "Gender: masc". A variável booleana tem um único campo, o do valor verdadeiro, que é o testado pelo χ². O rodapé lista as variáveis que não aparecem em nenhum resultado, com o motivo (valor único ou todos os valores abaixo do piso de ocorrências).

A máscara é indexada pelo valor original, e não pelo texto abreviado na tela, de modo que mudar o limite de caracteres dos rótulos de variável na [Etapa 01](../01-banco-de-dados.md) não a altera. O filtro da aba Corpus, a busca de textos por variável e os dados exportados usam o rótulo de origem, que também aparece no balão. O relatório metodológico e o pacote de resultados seguem a máscara exibida no momento da exportação.

### Máscara de vocabulário

O escopo **Vocabulário** começa pelo **núcleo**, que reúne os termos característicos de algum tópico. O seletor ao lado da busca ordena a lista **por tópico** (padrão, com um bloco por tópico), em ordem **alfabética** ou **por N**, o número de documentos classificados em que o termo ocorre. Os termos fora do núcleo são incluídos pela busca, que os mostra como `+ termo`.

Dois termos podem receber o mesmo rótulo (a tela avisa a coincidência), mas eles continuam separados nos dados e nas contagens. O rótulo de um termo que deixa o vocabulário (por mudança de `min_df`, das palavras vazias ou da lematização) continua gravado e volta a ser aplicado quando o termo retorna. Um aviso no topo do escopo informa quantos rótulos estão nessa situação e oferece a limpeza. O painel de textos do termo, a busca e os dados exportados usam o termo de origem.

A nuvem, as redes de palavras e o plano da Análise de Correspondência informam no rodapé quantos dos termos desenhados têm tradução na máscara exibida.
