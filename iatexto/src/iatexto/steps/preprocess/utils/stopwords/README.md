# Fontes de palavras vazias do IATexto

Esta pasta guarda os dados de duas das quatro fontes de palavras vazias que a
Etapa 03 oferece:

| Fonte | Arquivos | Idiomas | O que é |
|---|---|---|---|
| **IATexto** | `<iso>_stopwords.json` | 28 | Formas de classe gramatical fechada, medidas nas treebanks Universal Dependencies. |
| **IRaMuTeQ** | `<iso>_iramuteq.json` | 13 | As formas que o IRaMuTeQ trata como suplementares por padrão. |
| stopwords-iso | `stopwords_iso.json` | 58 | Coleção [stopwords-iso](https://github.com/stopwords-iso/stopwords-iso), vendorizada. |
| spaCy | (lidas da instalação do spaCy) | 71 | As listas que acompanham o spaCy. |

As duas primeiras são **geradas por script** e não devem ser editadas à mão.
Mudar uma lista é mudar um critério no script e gerar de novo.

## Fonte IATexto

### O que a lista contém

A lista IATexto busca as palavras que **não têm valor semântico
independentemente do contexto**, e as aproxima pelas classes gramaticais
fechadas: pronomes, determinantes, preposições, conjunções, verbos auxiliares e
numerais por extenso entram; substantivos, adjetivos, advérbios e os demais
verbos ficam de fora.

O critério não é escolhido palavra por palavra. A classe de cada forma escrita
é medida em corpora anotados à mão, as treebanks do projeto
[Universal Dependencies](https://universaldependencies.org) (UD; de Marneffe
et al., 2021), e a forma entra quando é usada como classe fechada em
praticamente todas as suas ocorrências.

### Comparação com as outras fontes

A lista se define por um critério gramatical, **não por ser a menor**. Em
relação às coleções genéricas (stopwords-iso, spaCy), ela difere nos dois
sentidos:

- **deixa de fora** advérbios e palavras de conteúdo que elas incluem. No
  português, a stopwords-iso traz `agora`, `ainda`, `ano`, `coisa`, `dia` e
  `caminho`, que não estão aqui;
- **traz** flexões e contrações que elas omitem, porque cada forma de um
  pronome ou auxiliar entra por si: `alguém`, `disso`, `nele`, `estaria`,
  `haveria`, `iria`. No português são 127 formas da IATexto ausentes da
  stopwords-iso.

Por isso o tamanho varia. A IATexto é menor que todas as outras fontes
disponíveis em 15 dos 28 idiomas, e maior que alguma delas nos idiomas de
morfologia rica, onde pronomes e determinantes têm dezenas de formas: tcheco
(803 formas, contra 423 da stopwords-iso), latim, estoniano, finlandês. Com a
lematização ligada, a diferença diminui, porque cada entrada passa a valer
pelo grupo do lema (ver "Como a lista age na análise").

### Dados

- **Treebanks**: os repositórios `UD_<Idioma>-<Treebank>` do GitHub do UD, no
  estado de maio de 2026. O commit e a data de cada treebank usada estão em
  `ud_manifesto.json`.
- **Registro de auxiliares**: o `data.json` do validador oficial do UD
  (repositório `UniversalDependencies/tools`), que lista para cada idioma os
  lemas que podem ser anotados como auxiliares. O sha256 do arquivo usado está
  no manifesto.

### A regra

Para cada idioma:

1. **Treebanks usadas.** Todas as treebanks do idioma, inclusive as paralelas
   (PUD), exceto:
   - as distribuídas **sem o texto** (formas trocadas por `_` por licença);
   - aquelas cuja descrição no catálogo do UD declara **outra época, uma
     variedade regional ou língua de aprendiz** (tabela adiante).
2. **Formas como o app as vê.** Cada forma é passada para minúsculas e tem a
   pontuação trocada por espaço, como faz o pré-processamento: `qu'` vira `qu`.
   Uma forma que se parte em duas (`está-se`) é descartada, porque o app nunca
   produz esse token. Só contam formas de ao menos duas letras, sem dígitos.
3. **Contrações** (`do` = `de` + `o`) contam como uma forma só, e são de classe
   fechada quando todas as partes são.
4. **Classe de cada ocorrência.** São de classe fechada as etiquetas que o
   próprio UD define como fechadas: `ADP`, `AUX`, `CCONJ`, `SCONJ`, `DET`,
   `PART` e `PRON`. Além delas:
   - **numeral** (`NUM`) conta como fechado só quando escrito por extenso
     (`dois`, `mil`). Numerais romanos ou em dígitos não contam
     (`NumForm=Roman|Digit`);
   - **verbo cujo lema está no registro de auxiliares do UD** conta como
     auxiliar em toda ocorrência, qualquer que seja a função registrada
     (cópula, tempo, aspecto, voz ou modo). No português: `ser`, `estar`, `ir`,
     `ter`, `haver`, `vir`, `poder`, `dever`;
   - ocorrências etiquetadas `X` (sem classe atribuível) ou marcadas como
     estrangeirismo (`Foreign=Yes`) ficam **fora da conta**, nem a favor nem
     contra.
5. **Proporção por treebank.** Em cada treebank, a forma recebe a proporção das
   suas ocorrências que são de classe fechada.
6. **Nota da forma.** A média dessas proporções entre as treebanks, ponderada
   por `log(1 + n)`, sendo `n` o número de ocorrências da forma na treebank. O
   logaritmo impede que uma treebank volumosa decida sozinha.
   - Só entram na média as treebanks com **ao menos 20 ocorrências** da forma,
     porque proporções sobre duas ou três ocorrências não são confiáveis.
   - Se nenhuma treebank chega a 20 (forma rara em todas), entram todas. É o
     que permite incluir formas raras e próprias de um domínio, como as
     abreviações de internet `vc` e `pq`.
7. **Seleção.** Entram as formas com **nota ≥ 0,90** e ao menos **5 ocorrências**
   no total.

Os três números (20, 0,90 e 5) estão no início do script como `K`, `LIMIAR` e
`MIN_TOTAL`.

### Por que cada escolha

- **Ponderar, e não votar.** Uma forma pode ter anotação divergente numa
  treebank por convenção, não por uso. Uma média ponderada deixa cada treebank
  pesar sem precisar de contagem de votos ou de mediana.
- **Registro de auxiliares.** As treebanks divergem na anotação dos auxiliares:
  algumas marcam `estar` como verbo pleno, outras nunca marcam `ir` como
  auxiliar. O registro é a referência oficial do UD sobre quais verbos são
  auxiliares em cada idioma, e usá-lo uniformiza esses casos sem decisão
  palavra por palavra.
- **Ignorar `X`.** A diretriz do UD manda decompor as contrações. Uma treebank
  que deixa `disso` sem decompor e o etiqueta `X` não está dizendo que a forma
  é aberta: está deixando de classificar.
- **Excluir outras épocas e variedades.** Formas do francês do século XVI ou
  de um dialeto regional não ocorrem em corpora contemporâneos e só
  incharia a lista.

### Consequências conhecidas

A regra é a mesma para todos os idiomas. Algumas consequências não são as que
se escolheria palavra por palavra, e ficam registradas aqui:

- **A decisão é por forma.** Formas do mesmo paradigma podem ter destinos
  diferentes quando uma delas é homógrafa: `pode` entra, mas o infinitivo
  `poder` não, porque nas treebanks é sobretudo substantivo.
- **O registro de auxiliares varia por idioma.** O espanhol registra `saber`
  e `querer`; o francês, `faire` e `voir`; o hebraico, `אמר` ("dizer"); o
  indonésio, `ingin` ("querer"). Todas as formas desses verbos entram. O
  francês **não** registra `pouvoir` nem `devoir`, então `peut` e `doit` não
  entram.
- **Advérbios ficam de fora**, inclusive `não`, `mais`, `muito` e `já`, porque
  o UD os classifica como classe aberta. Formas de uso misto, como `como`
  (conjunção, advérbio, preposição), também ficam abaixo do limiar.
- **Formas de uma letra** entram pela mesma regra (`MIN_LETRAS = 1` no script):
  `a`, `o`, `e`, `é`, `q` no português; `l`, `d`, `j`, `s` no francês. Os
  fragmentos de apóstrofo que o UD não etiqueta como classe fechada ficam
  abaixo do limiar e **não** entram: `s` e `t` no inglês (de *John's*,
  *don't*; notas 0,58 e 0,49) e `d` no português (de *d'água*; 0,51).
- **Contrações do inglês** aparecem pelos pedaços que o app produz: `didn`,
  `isn`, `doesn` (de *didn't*, *isn't*, *doesn't*).

Quem precisa manter uma dessas palavras numa análise usa **palavras a
preservar** na Etapa 03.

### Referência

de Marneffe, M.-C., Manning, C. D., Nivre, J., & Zeman, D. (2021). Universal
Dependencies. *Computational Linguistics*, 47(2), 255-308.
https://doi.org/10.1162/coli_a_00402

### Treebanks usadas

Ocorrências contadas depois das exclusões (pontuação, símbolos e `X` não
entram).

| Idioma | Treebanks | Ocorrências | Formas na lista |
|---|---|---|---|
| cs | CAC, CLTT, FicTree, PDTC, PUD | 3.442.944 | 803 |
| de | GSD, HDT, PUD | 3.078.980 | 388 |
| el | GDT, GUD | 74.737 | 189 |
| en | Atis, CHILDES, CTeTex, EWT, GENTLE, GUM, LinES, LittlePrince, ParTUT, Pronouns, PUD | 898.142 | 202 |
| es | AnCora, GSD, PUD | 869.181 | 304 |
| et | EDT, EWT | 434.811 | 576 |
| fa | PerDT, Seraji | 540.510 | 295 |
| fi | FTB, OOD, PUD, TDT | 332.205 | 731 |
| fr | FQB, GSD, ParisStories, ParTUT, PUD, Rhapsodie, Sequoia | 530.341 | 223 |
| ga | IDT, TwittIrish | 140.486 | 216 |
| gl | CTG, PUD, TreeGal | 150.937 | 322 |
| he | HTB, IAHLTknesset, IAHLTwiki | 222.548 | 448 |
| hy | ArmTDP, BSUT | 119.844 | 267 |
| id | CSUI, GSD, PUD | 139.921 | 148 |
| is | GC, Modern, PUD | 181.417 | 292 |
| it | ISDT, KIParlaForest, MarkIT, ParlaMint, ParTUT, PoSTWITA, PUD, TWITTIRO, VIT | 717.053 | 495 |
| la | CIRCSE, ITTB, LLCT, Perseus, PROIEL, UDante | 898.082 | 739 |
| nb | Bokmaal | 269.967 | 184 |
| nl | Alpino, LassySmall | 437.008 | 265 |
| nn | Nynorsk | 264.377 | 180 |
| pl | LFG, PDB, PUD | 408.008 | 472 |
| pt | Bosque, CINTIL, DANTEStocks, GSD, PetroGold, Porttinari, PUD | 1.208.509 | 368 |
| ro | RRT, SiMoNERo, TueCL | 316.506 | 343 |
| ru | GSD, Poetry, PUD, SynTagRus, Taiga | 2.722.530 | 626 |
| sl | SSJ, SST | 299.767 | 489 |
| sv | LinES, PUD, Talbanken | 193.075 | 189 |
| tr | Atis, BOUN, FrameNet, GB, IMST, Kenet, Penn, PUD, Tourism, TueCL | 584.406 | 441 |
| uk | IU, ParlaMint | 186.193 | 390 |

Idiomas com morfologia rica (tcheco, finlandês, latim, estoniano, russo) têm
listas maiores porque pronomes e determinantes flexionam em muitos casos, e
cada forma conta.

### Treebanks excluídas

| Idioma | Treebank | Motivo, segundo o catálogo do UD |
|---|---|---|
| cs | Poetry | época: poesia do século XIX |
| de | LIT | época: fragmentos do primeiro Romantismo |
| el | Cretan, Lesbian, Messinian | variedade: dialetos regionais |
| el | GLCII | aprendiz: Greek Learner Corpus |
| en | ESLSpok | aprendiz: inglês falado como segunda língua |
| en | ESL, GUMReddit | distribuídas sem o texto |
| es | COSER | variedade: fala rural |
| fr | ALTS | época: francês jurídico do século XVI |
| fr | PoitevinDIVITAL | variedade: poitevin-saintongeais |
| fr | FTB | distribuída sem o texto |
| ga | Cadhan | época: irlandês pré-padrão |
| he | PostRab | época: hebraico pós-rabínico |
| is | IcePaHC | época: corpus histórico |
| it | Old | época: a *Comédia* de Dante |
| it | Valico | aprendiz |
| pl | MPDT | época: polonês médio (séculos XVII e XVIII) |
| ro | ArT, MolDoRo, Nonstandard | variedade: arromeno, moldavo em cirílico, romeno não padrão |
| sv | Old | época: sueco antigo |
| sv | SweLL | aprendiz |

O latim mantém todas as treebanks: não há variedade contemporânea a preferir.

### Idiomas sem lista

- **Japonês e chinês**: escritos sem espaços. O app não segmenta palavras
  nesses idiomas, então uma lista de palavras nunca coincidiria com os tokens.
- **Coreano**: o UD anota o bloco separado por espaço, que junta a palavra e a
  partícula, e a etiqueta reflete a partícula. Blocos com conteúdo
  (`저고리와`, "jaqueta e") receberiam classe fechada.
- **Demais idiomas do UD**: ainda não processados. A regra se aplica a eles sem
  mudança; basta acrescentá-los a `IDIOMAS` no script.

### Como a lista age na análise

As listas contêm **formas escritas**. Com a lematização desligada, cada entrada
remove só a própria forma. Com a lematização ligada, o app faz a **conversão
para o lema** de cada entrada antes de comparar, e a entrada passa a remover
todas as formas que o lematizador leva ao mesmo lema: `pode` leva junto
`podemos` e, se o lematizador o reduzir a `poder`, o substantivo *o poder*.
Para evitar isso numa análise, há duas saídas: preservar a forma ou corrigir o
lema no dicionário do projeto.

### Como são geradas

O script lê os repositórios das treebanks da Universal Dependencies e a lista
de auxiliares do validador.
Ele grava as listas e o `ud_manifesto.json`, com os parâmetros, as
treebanks usadas (commit e data) e as excluídas.

## Fonte IRaMuTeQ

As formas que o [IRaMuTeQ](http://www.iramuteq.org) 0.8a7 trata como
**suplementares** por padrão: as de classe com valor 2 no `key.cfg` da
instalação (artigos, preposições, pronomes, conjunções, auxiliares,
numerais, verbos e advérbios "suplementares" e a classe `sw`). É a fonte para
quem quer coerência com uma análise feita no IRaMuTeQ.

Os léxicos trazem classes que o `key.cfg` não lista. Nesses casos a classe
herda o valor daquela de que é variante evidente:

| Valor | Classes | Exemplo de origem |
|---|---|---|
| suplementar (2) | `conj`, `pro_int`, `prep`, `int`, `pronpers`, `pronindef`, `pronrel`, `pronrefl`, `pronposs`, `advabbr`, `det`, `abr`, `encl`, `pron`, `pron_dem`, `interj` | `conj` → `con`; `pronpers` → `pro_per` |
| ativa (1) | `npr`, `nomnom`, `t`, `adl`, `pe`, `symb`, `imot` | `npr` → `nom` |

| Idioma | Léxico | Formas | Lematiza | Palavras vazias |
|---|---|---|---|---|
| de | lexique_de.txt | 735 | não | 728 |
| el | lexique_gr.txt | 458 | não | 458 |
| en | lexique_en.txt | 97.894 | sim | 880 |
| es | lexique_sp.txt | 44.368 | sim | 561 |
| fr | lexique_fr.txt | 124.719 | sim | 1.236 |
| gl | lexique_gl.txt | 490.173 | sim | 405 |
| it | lexique_it.txt | 167.964 | sim | 2.146 |
| la | lexique_la.txt | 991.670 | sim | 2.510 |
| nl | lexique_nl.txt | 97.211 | sim | 966 |
| nn | lexique_nn.txt | 11.199 | sim | 359 |
| pt | lexique_pt.txt | 142.615 | sim | 1.348 |
| ro | lexique_ro.txt | 305.720 | sim | 30.203 |
| sv | lexique_sw.txt | 656.206 | sim | 13 |

Observações sobre fidelidade:

- Os dados saem dos léxicos tal como estão, inclusive com seus erros (o léxico
  sueco, por exemplo, classifica quase tudo como `nom`, por isso tem só 13
  palavras vazias). As únicas mudanças são o código de idioma (`gr` → `el`,
  `sp` → `es`, `sw` → `sv`) e a remoção de espaços nas pontas dos campos.
- No romeno, a classe `sw` inclui milhares de nomes de lugar e de pessoa, que
  por isso entram na lista.
- Os léxicos de alemão e grego não têm lemas e servem só como palavras vazias.
  Os dicionários de lematização dos outros 11 idiomas ficam em
  `../lemma_dicts/`.

Os mesmos léxicos geram os dicionários de lematização. A versão e o sha256 de
cada léxico estão em `../lemma_dicts/iramuteq_manifesto.json`.
