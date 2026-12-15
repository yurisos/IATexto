# `preprocess` · Etapas 02 (Preparação do texto) e 03 (Pré-processamento lexical)

> Na interface: **Etapa 02 · Preparação do texto** (limpeza e segmentação,
> `SegmentStage`) e **Etapa 03 · Pré-processamento lexical**
> (`PreprocessStage`). Critério: o que também serve ao modelo semântico é da
> 02; o que decide como contar as palavras é da 03.

## O que esta etapa significa

Aqui o texto cru vira **matéria-prima analisável**. Conceitualmente são duas
decisões interpretativas distintas, e por isso a etapa é dividida em **dois
stages independentes**:

### 1. Segmentação — "qual é a unidade de análise?"

Antes de limpar qualquer coisa, é preciso decidir o que será tratado como um
"documento" na modelagem. Um texto longo inteiro? Cada parágrafo? Janelas de
N frases deslizando sobre o texto? Essa escolha é **teórica**, não técnica —
ela reflete uma hipótese sobre *onde o significado se organiza* no corpus. Um
estudo sobre argumentação pode querer parágrafos; um sobre coocorrência fina
pode querer janelas curtas.

A segmentação tem seu próprio `SegmentStage` para que o pesquisador possa
**rodar e inspecionar** a segmentação (quantos documentos saíram, de que
tamanho, o que foi excluído) *antes* de pagar o custo da lematização. É também
onde a **língua de cada texto** é resolvida (modo multilíngue, validado contra
ISO 639-1).

### Como o IATexto delimita os documentos

Há três unidades possíveis: o **texto inteiro**, o **parágrafo** e a **janela
de sentenças**. O caminho de um texto até os seus documentos é este:

1. **Quebra de linha.** Um seletor de três estados decide o que uma quebra
   significa: *espaço* (o texto vira um fluxo contínuo; é o caso de PDF com
   quebra a cada linha), *fim de sentença* (fronteira branda: a janela pode
   reunir sentenças de linhas vizinhas) ou *fim de parágrafo* (fronteira
   dura: cada linha é um domínio fechado, que nem a janela nem a fusão de
   sentenças atravessam).
2. **Sentenças.** Com a janela ligada, cada domínio passa pelo *sentencizer*
   do spaCy do idioma do texto (fallback `xx`). Corpus de um idioma só usa o
   sentencizer daquele idioma, que conhece abreviações como "Sr." e "art.".
3. **Ajuste de tamanho** (`utils/tamanho_sentencas.py`). Cada sentença é
   medida em **ocorrências de palavras do texto original**, a mesma base dos
   ~40 do IRaMuTeQ: números e pontuação não contam, e palavras que o
   pré-processamento vai ignorar contam. Cada lado tem seu tratamento:
   - abaixo do mínimo: **fundir** na sentença anterior (na seguinte quando
     abre o trecho ou quando a anterior passaria do máximo), excluir ou
     manter. A anterior porque a curta quase sempre reage ao que veio antes:
     resposta, fecho de citação, resumo;
   - acima do máximo: **partir** perto do alvo, excluir ou manter. O corte
     prefere ponto e vírgula ou dois-pontos, depois vírgula, mas só quando o
     pedaço da esquerda fica entre 50% e 150% do alvo (uma vírgula logo depois
     do mínimo daria um pedaço mínimo); na falta delas, corta entre palavras.
     As longas são partidas antes da fusão, para que a sobra curta de um
     corte também seja absorvida.
4. **Janela.** As unidades ajustadas são agrupadas em janelas de N sentenças
   com passo P. A sobra do fim, que não completa uma janela, se junta à
   última, sem repetir sentenças.

**Exclusão é fronteira.** Toda sentença excluída fecha um bloco: a janela não
junta o que vinha antes e depois dela, porque tirar conteúdo e colar as
vizinhas criaria uma adjacência que o texto não tem.

**Número é conteúdo; símbolo não.** Uma sentença só com número ("2020.",
"12/03/2020") é tratada como qualquer outra: tem 0 ocorrências, cai no
tratamento das curtas e, no padrão, é fundida na anterior. Remover números é
decisão do pré-processamento, não da segmentação. Já o trecho sem nenhuma
letra nem algarismo ("***", "———", emoji solto) é excluído como uma sentença
excluída, inclusive como fronteira, mas fica fora da contagem de sentenças. No
modo parágrafo, a linha só com esses trechos não conta como parágrafo nem vira
documento; o texto inteiro sem conteúdo não gera documento em modo nenhum. Quem
quer `***` como divisão de seção escolhe "fim de parágrafo": é o seletor de
quebra de linha, e não o símbolo, que decide se uma linha separa partes.

Dentro de uma linha, a pontuação solta raramente sobra: o sentencizer cola
"(...)", "[...]" e "***" na sentença anterior. O fragmento isolado aparece
quase só no começo do texto ("!!! ??? Ok.") e numa linha própria.

**Registro do que saiu.** Tudo o que a segmentação exclui vai para
`trechos_excluidos`, uma linha por trecho com o índice do texto de origem, as
ocorrências e o motivo (`curta`, `longa`, `sem_conteudo`). A API junta a isso
os documentos que a retenção da Etapa 03 descartou sem vocabulário válido e
entrega um CSV com as variáveis de contexto, na Etapa 02 e nas tabelas do
pacote de resultados. A prévia da Etapa 02 usa a mesma `segmentar_texto` do
pipeline e marca no texto original o que foi excluído, fundido e partido.

### Por que por sentença, e não por número de ocorrências

Alceste e IRaMuTeQ cortam o texto a cada ~40 ocorrências, procurando um
caractere de pontuação próximo do alvo. Aquilo resolve um problema daquelas
ferramentas: os vetores de presença/ausência precisam ter tamanho parecido
para que a comparação entre linhas da matriz não seja enviesada pelo
comprimento. O custo é cortar frase longa na vírgula e partir enunciado em
abreviação ("Dra.").

Aqui a unidade continua sendo a **sentença**, e o corte por ocorrências só
entra onde ela falha. A comparação a jusante é entre vetores densos, que
toleram melhor a variação de tamanho, mas não a variação extrema: uma
"sentença" de 880 ocorrências (um menu raspado de site) ou um "Sim." isolado
viram documentos que a representação trata mal. O ajuste de tamanho existe
para esses extremos, não para igualar tudo.

**O limite do encoder a jusante importa na escolha do tamanho.** No perfil
`sbert` da Etapa 05, o documento maior que a janela do modelo é recortado em
pedaços de 500 caracteres com sobreposição, e o vetor é a média ponderada dos
pedaços. A média de vetores parciais não equivale a uma codificação
contextual única; daí a recomendação de janelas de 3 a 4 sentenças com o
SBERT. No perfil `qwen3` o documento é lido inteiro até 8192 tokens, e a
recomendação só vale acima disso.

### Limpeza e medida

A limpeza (links, #hashtags, @citações com e-mail, underlines e, com
"Emojis como conteúdo" desligada, os emojis) é configurada na Etapa 02 e
vale para todas as rotas. A segmentação MEDE sobre o texto limpo
(`tamanho_sentencas.Medida`: os trechos limpos viram espaços do mesmo
comprimento, para as posições valerem no original), mas guarda o documento
original. Texto ou sentença sem conteúdo depois da limpeza é excluído com o
motivo `sem_conteudo`.

### 2. Pré-processamento — "o que é ruído e o que é sinal?"

Com a unidade definida, contamos as palavras: decidimos o que é termo (regra
única em `iatexto/termos.py`: um ou mais caracteres, palavras com símbolo
entre letras sempre inteiras, emoji como termo quando ligado), tiramos
números soltos, pontuação, e sobretudo as **stopwords** (palavras
funcionais como "de", "que", "para"). Reduzimos flexões à raiz via
**lematização** (forma canônica: "correndo" → "correr") ou **stemização** (corte
mecânico). O resultado é um corpus de tokens limpos onde a frequência de uma
palavra passa a significar algo.

Cada decisão aqui muda o resultado final — por isso o IATexto trata
pré-processamento como escolha documentável, não como passo automático.

## Contratos

### SegmentStage

**`SegmentInput`**: `textos`, `raw_df`, `output_folder`, `config`.

**`SegmentOutput`**:
- `df_segmentado` — DataFrame com uma linha por documento gerado (a retenção
  da Etapa 03 ainda pode descartar alguns).
- `foi_segmentado` — se parágrafo/janela foi de fato aplicado (mudou a contagem
  de linhas).
- `metadados_ids` — mapeia cada segmento de volta ao índice do texto original
  (essencial para reconectar metadados depois da segmentação).
- `bruto` — textos antes da limpeza regex (serão consumidos pelo PreprocessStage).
- `contagem_limpeza` — quanto a limpeza tirou do corpus, por tipo (`links`,
  `hashtags`, `references`, `emails`, `emojis`), contado sobre os textos
  originais. Alimenta o Resumo da Etapa 02 e o relatório.
- `lista_linguas_textos_df` — língua de cada linha (ISO 639-1); `None` em corpus
  monolíngue.
- `linguas_utilizadas` — línguas presentes, em ordem.
- `kwargs_processar_texto` — snapshot das flags de configuração.
- `n_paragrafos` — quantos parágrafos não vazios o split identificou, **antes**
  da janela deslizante; `0` quando a segmentação por parágrafo não foi pedida.
  Parágrafo de uma palavra conta e vira segmento: quem decide se um segmento
  entra na análise é a retenção do vectorize (ter termo do vocabulário), não
  a contagem de palavras do texto bruto. Linha sem letra nem algarismo não
  conta.
- `contagem_sentencas` — totais do ajuste: sentenças, curtas, longas,
  excluídas, ocorrências e ocorrências excluídas, trechos e textos sem
  conteúdo. Alimenta o Resumo da Etapa 02 e o relatório.
- `distribuicao_segmentacao` — distribuições em ocorrências para o histograma
  (documentos sempre; sentenças antes e depois do ajuste só com a janela).
- `trechos_excluidos` — uma linha por trecho excluído: `Índice` do texto,
  `Trecho`, `Ocorrências`, `Motivo`. Declarado em `transient_outputs`: vai a
  disco e sai da RAM, porque só é lido sob demanda (CSV, pacote).

### PreprocessStage

**`PreprocessInput`**: os campos do `SegmentInput` + os sete outputs do
`SegmentStage` que o pré-processamento consome (`n_paragrafos`, as contagens,
as distribuições e o registro de excluídos são só para a interface e o
relatório e não entram aqui).

**`PreprocessOutput`**:
- `processado` — os textos após o pipeline completo (o produto central).
- `tokens_mapper` — mapa token original → token processado.
- `dict_formas_associadas` — token processado → {forma original: contagem};
  permite expandir um lema de volta às suas formas ("Ocorrências" na Etapa 04).
- `stopwords_efetivas` — a **união** das listas de todos os idiomas da
  execução. Em corpus multilíngue a remoção é por idioma, então este conjunto
  superestima o que foi aplicado a qualquer texto individual; em corpus de um
  idioma só os dois coincidem.
- `stopwords_reconhecidas` — stopwords que de fato apareceram e foram removidas
  (com contagem).
- `corpus_relatorio`, `textos_df_original_processado`, `kwargs_processar_texto`.

`stopwords_efetivas` e `formas_divergentes` ficam só no `PreprocessOutput`:
descrevem a execução, mas nenhuma etapa nem tela as relê, então o stage não
as publica no contexto nem as grava.

## Substeps

| Substep | Papel |
|---|---|
| `segment` | Resolve as línguas e segmenta: texto inteiro, por parágrafo, ou janela de N sentenças (sentencizer spaCy por idioma, fallback `xx`) com ajuste de tamanho (`utils/tamanho_sentencas.py`). Registra os trechos excluídos. |
| `clean_regex` | Limpezas regex sobre o texto bruto, nesta ordem: links (`http(s)://` e `www.`), #hashtags, @citações (com e-mail), emojis (quando "Emojis como conteúdo" está desligada; a chave `remover_emojis` é derivada de `emojis_como_conteudo`) e, por último, underlines (antes partiriam `@joao_silva` ao meio). Os padrões são a fonte única de `PADROES_LIMPEZA`, reaplicada pela medida da segmentação, pelas prévias, pela contagem de formas por tópico e pelo encoder da Etapa 05, que lê esse texto intermediário. `contar_limpeza` conta o que cada padrão tira. |
| `stopwords` | Aritmética das stopwords: normaliza as listas do usuário e aplica adições/remoções (keepwords) sobre um conjunto. |
| `tokenize` | Pipeline token-level na ordem certa: só-letras (preservando termos com símbolo e emojis, sem seletor FE0F) → tom de pele unificado (fora da passagem que extrai as formas) → números soltos → lowercase → normalização lexical (correções do usuário + lema) → stopwords → stemização → acentos. Produz `tokens_mapper` e `dict_formas_associadas`. A regra de termo vem de `iatexto.termos.padrao_termo`. |
| `report` | Relatório: nº de textos vs. segmentos e as 50 stopwords mais frequentes reconhecidas. |

## Fontes de stopwords

Não existe uma lista de stopwords normativa: as coleções publicadas discordam
bastante entre si, inclusive sobre incluir ou não palavras de conteúdo. Por isso
a lista não é fixa — o usuário escolhe a fonte, e pode marcar mais de uma.

| Fonte | Idiomas | Origem |
|---|---|---|
| `iatexto` | 28 | classes fechadas segundo as treebanks Universal Dependencies (`utils/stopwords/<lang>_stopwords.json`) |
| `iramuteq` | 13 | formas suplementares dos léxicos do IRaMuTeQ 0.8a7 (`utils/stopwords/<lang>_iramuteq.json`) |
| `iso` | 58 | `stopwords_iso.json`, vendorizado do pacote `stopwordsiso` 0.7.1 |
| `spacy` | 71 | `spacy.lang.<lang>.stop_words.STOP_WORDS`, do spaCy já instalado |

As duas primeiras são geradas por script, e o critério de cada uma está em
[`utils/stopwords/README.md`](utils/stopwords/README.md). A `iatexto` se
define por um critério gramatical (só classes fechadas), não por tamanho: nos
idiomas de morfologia rica ela é maior que as coleções genéricas.

O default do app é `iatexto`, por remover só classes gramaticais fechadas. Ao todo são **82
idiomas** com stopwords em pelo menos uma fonte — só códigos ISO 639-1, que é o
que a coluna linguística aceita (isso descarta cinco listas do spaCy em 639-3:
`dsb`, `grc`, `hsb`, `kmr`, `lij`).

Nenhuma fonte baixa dados em tempo de execução — requisito do empacotamento
Electron/PyInstaller. Foi por isso que o **nltk** ficou de fora: seu corpus de
stopwords exige `nltk.download` (o nltk entra no projeto só pelo
`SnowballStemmer`, que não usa dados baixados). O **SMART** ficou de fora por
cobrir só o inglês.

O registry vive em [`utils/stopword_sources.py`](utils/stopword_sources.py), que
também expõe a matriz de capacidade por idioma (fontes disponíveis, se há
dicionário de lemas, se há stemmer Snowball) servida em `GET /api/languages`. É
o que permite à interface desabilitar uma opção **com o motivo à mostra**, em vez
de aceitá-la e não surtir efeito.

Uma advertência que a interface repete ao usuário: **a união só sabe somar**.
Uma lista construída por critério codifica tanto o que ela inclui quanto o que
ela deliberadamente deixou de fora; unir outra fonte pode reintroduzir o que
foi excluído de propósito (negações, por exemplo).

### A lista é convertida para o lema (o espaço do TOKEN)

A remoção roda **depois** da normalização lexical (ver a ordem do `tokenize`),
então quem é comparado com a lista é o token. As listas publicadas, porém, são
escritas em formas de superfície, e o descasamento aparecia dos dois lados:

- **Entrada inerte** — `vem` está na lista, mas vira `vir` antes do teste, e
  `vir` não está na lista: a palavra sobrevivia. Num corpus pt/fr de 665
  tokens, 20 das 245 entradas que ocorrem no corpus eram inertes assim.
- **Remoção colateral** — `vir` não está na lista, mas o dicionário o leva a
  `ver` (homógrafo legítimo: "quando eu vir" é futuro do subjuntivo de *ver*),
  que está: a palavra sumia. No mesmo corpus, 85 formas eram removidas sem
  estarem na lista.

`PreProcessadorTexto._stopwords_no_espaco_do_token` fecha o descasamento na
construção: cada entrada passa pela mesma `normalizar_token` que o texto
passará. As palavras do usuário seguem regra própria (seção adiante). Roda no
construtor porque é lá que o dicionário do idioma já está carregado: custa a
conversão de ~900 entradas por instância e **nenhuma carga extra de dicionário**.
Com a normalização desligada é identidade.

Testar os dois lados (forma e token) foi considerado e descartado: produziria
**grupo de lema meio removido**, com metade das flexões no vocabulário e
metade fora, conforme a lista tivesse ou não aquela flexão específica.

**O preço**, que a documentação do usuário explicita: listar uma flexão passa
a remover as outras. A stopwords-iso do português traz `pessoas` e não traz
`pessoa` — o grupo inteiro sai. Há duas saídas: "palavras a preservar", uma
forma por vez (`pessoa` e `pessoas`), porque a preservação é literal (abaixo),
ou corrigir o lema no dicionário do projeto quando a lematização erra.

### Palavras do usuário: nunca convertidas para o lema

As **stopwords personalizadas** e as **palavras a preservar** não passam pela
conversão da lista: entram como foram escritas e nunca agem sobre o que o
dicionário faz DELAS. `vir` é lema de `vem`/`veio` e também forma de `ver`
("quando eu vir"); convertida, a palavra alcançava o grupo de `ver` inteiro.

**Stopword personalizada** age sobre a própria forma escrita (comparada
**antes** da normalização) e sobre o token igual a ela:

- **lema remove o grupo** · `escola` remove `escola`, `escolas` e
  `escolinha`, porque esse é o token delas;
- **forma remove só a si** · `escolas` remove só `escolas`, porque nenhuma
  forma reduz a ela.

**Palavra a preservar é literal**: poupa só a forma escrita, mesmo quando é
um lema. Preservar `ser` não traz `é` e `foi` de volta; cada forma é
resgatada à parte. É o que a tabela de stopwords reconhecidas da Etapa 04
oferece (as linhas são formas), e evita trazer junto flexões que o usuário
não viu. A forma preservada escapa do teste e segue a normalização normal:
preservar `vir` mantém a ocorrência, que vira o token `ver`.

A remoção e a preservação pela forma acontecem num passo único
(`PreProcessadorTexto._normalizacao_e_remocao_stopwords`), porque depois de
normalizar já não se sabe de qual forma o token veio.

- **Só vale para as palavras do usuário.** As listas publicadas seguem por
  grupo; aplicar a regra a elas traria de volta as entradas inertes descritas
  acima.
- **Personalizada que também está na lista segue a lista**, para não encolher
  o que a lista já removia. **Preservada que está na lista volta a ela antes
  da conversão para o lema**: quem chama a subtrai literalmente, e sem isso preservar a
  forma `escola` pouparia `escolas` também.
- **Forma preservada escapa de um lema removido.** A mesma palavra nas duas
  listas não se anula: a forma escrita fica e o grupo da personalizada sai.
- **No multilíngue** isso impede uma palavra de alcançar um grupo alheio.
  `son` é lema em inglês e forma de `ser` em espanhol: removê-la (ou
  preservá-la) pensando no inglês não mexe em `fue`, `era` e o resto do
  grupo de `ser`.
- Sem lematização nem correções do usuário a normalização é identidade, e a
  comparação continua literal.

Também é possível ligar a remoção sem fonte nenhuma (`stopwords_fontes = []`):
só as personalizadas são removidas. `None` continua caindo no `FONTE_PADRAO`.

## Fontes de lematização

Mesma ideia, **semântica diferente**: aqui vale **uma fonte só**, não a união.
Somar dois dicionários de lema não significaria nada — eles discordariam sobre o
mesmo token e o desempate seria arbitrário.

| Fonte | Idiomas | Origem |
|---|---|---|
| `iramuteq` | 6 | dicts do IRaMuTeQ em `utils/lemma_dicts/` (GPL) |
| `simplemma` | 50 | pacote [`simplemma`](https://github.com/adbar/simplemma) (MIT) |
| `outro` | qualquer | dicionário `{forma: lema}` enviado pelo usuário, por projeto |

Entre as embarcadas, **45 dos 86 idiomas lematizam**. O default é `iramuteq`, e a
escolha não é arbitrária:

- **Qualidade**: numa amostra de português o IRaMuTeQ empata ou ganha — o
  simplemma lematiza "melhores" como "melhorar", tratando o adjetivo como verbo.
- **Memória**: o dicionário de português do simplemma tem 927 mil entradas
  (~86 MB residentes) contra 143 mil (~19 MB) do IRaMuTeQ; o russo chega a 1,36
  milhão (~125 MB).

**Não há fallback silencioso.** Se a fonte escolhida não cobre o idioma, a
lematização é desligada e a interface diz qual fonte teria dicionário, para o
usuário trocar sabendo o que está escolhendo. Um corpus em russo com a fonte
`iatexto` não lematiza — e o aviso na Etapa 03 aponta o `simplemma`.

### O lema como termo

O lema da fonte passa por `lema_da_fonte` (`utils/lemma_sources.py`) antes de
virar token, e sai sempre como **um termo só, em caixa baixa**:

- **Rótulo com alternativas ou separador** vira uma unidade com `_`. No
  IRaMuTeQ o lema é um rótulo opaco: `accaniamo → accanare|accanirsi` agrupa as
  formas ambíguas entre os dois verbos sem escolher um. Aqui sai
  `accanare_accanirsi`. O mesmo vale para `-`, `/` e `+` (`auto-estrada` →
  `auto_estrada`). O ponto final de abreviatura sai (`ap.` → `ap`).
- **Rótulo com espaço é expressão** (`airways → british airways`) e não reduz:
  o IATexto não usa expressões, e a forma fica como está.
- **Maiúscula do dicionário** (`Alpes`, `Achilleus`) não vaza para o
  vocabulário: a caixa do token é a da forma no texto.
- **Busca em caixa baixa, sempre**: com a minusculização ligada ou não, a
  forma é procurada em caixa baixa e o token recebe de volta a caixa da forma
  (`Casas → Casa`).
- **Busca capitalizada, só no simplemma**: sem resultado em caixa baixa, a
  forma é procurada capitalizada, como o próprio simplemma faz. O dicionário
  alemão grava os substantivos com maiúscula (`Häuser → Haus`), e sem essa
  segunda busca nenhum deles era lematizado. Nos léxicos do IRaMuTeQ ela fica
  desligada, como no próprio IRaMuTeQ: lá a maiúscula da chave quer dizer "só
  escrita assim", e a busca capitalizada levaria a preposição romena `cu` ao
  símbolo químico (`Cu → cupru`).

### Idiomas e regra de termo

A palavra é o que fica entre espaços e pontuação, e as **marcas combinantes**
(sinais vocálicos do devanágari, do tâmil, do bengali, do árabe e do hebraico
vocalizados) são parte dela (`iatexto.termos.CARACTERE_DE_PALAVRA`). O `\w` do
módulo `re` não as inclui, e sem isso `भारत` virava `रत`.

Chinês, japonês, tailandês e tibetano são escritos **sem espaço entre as
palavras** e ficam fora da lista de idiomas: cada frase inteira viraria um termo
só. Oferecê-los exigiria um segmentador de palavras próprio.

O İ turco é minusculizado sem o ponto combinante (`iatexto.termos.minusculas`):
`İstanbul` e `istanbul` dão o mesmo termo.

Na coluna linguística, além do código de duas letras, vale a etiqueta com
região ou escrita (`pt-BR`, `en_US`), cuja primeira parte é o código. Outros
valores (`português`, `por`) viram `xx`, sem palavras vazias nem lema, com um
aviso único no registro.

O dicionário do usuário (`outro`) é normalizado para `{forma: lema}` no upload,
em `POST /api/jobs/{id}/lemma-dict`, e gravado em
`<projeto>/usuario/lemma_dict/user_dict.json`. Aceita JSON ou tabela de duas colunas
(CSV/TSV). Fica na pasta do projeto porque o vocabulário que justifica um
dicionário próprio costuma ser do corpus específico; o wizard nunca manda
caminho de arquivo, quem resolve é o servidor.

Sobre memória e tempo de carga, quatro decisões de desenho valem ser registradas
porque não são óbvias:

1. **Restringir os idiomas empacotados não ajudaria.** Os dados do simplemma são
   lidos por idioma, sob demanda: idioma que não se usa já não custa RAM alguma —
   custa só os 19 MB de disco do pacote inteiro.
2. **O custo é transitório.** `pre_processador_texto` não é output do stage, então
   o dicionário é liberado quando o preprocess termina.
3. **O `DefaultDictionaryFactory` é instanciado com `cache_max_size=1`** (o default
   do pacote é 8): reter oito dicionários custaria centenas de MB num corpus
   multilíngue.
4. **`_obter_lemmatizador` só carrega se `lematizacao` está ligada.** O
   construtor de `PreProcessadorTexto` chamava o loader incondicionalmente, o que
   carregava o dicionário duas vezes por execução — inclusive na passagem de
   vocabulário, que desliga a lematização de propósito, e inclusive para quem
   tinha desligado o recurso. Num corpus de 400 textos isso era 70% do tempo do
   stage com o IRaMuTeQ e 95% com o simplemma, além de dobrar o pico de memória
   (os dois processadores coexistem). Hoje são zero cargas com a lematização
   desligada e uma por idioma quando ligada; o stage caiu de 2,32 s para 0,56 s
   com o simplemma, e de 2,31 s para 0,03 s quando a lematização está off.

## Notas técnicas

- **Multilíngue real**: cada texto pode ter uma língua própria. O sentencizer e
  o stemmer/lematizador são roteados por idioma; quando a língua não está
  disponível ou o corpus é heterogêneo, cai no modelo `xx` (blank) do spaCy.
- **Stopwords não vazam entre idiomas**: cada língua resolve o seu próprio
  conjunto (`corpus.stopwords_por_lingua`). Antes, `corpus.stopwords` era a
  união de todas as línguas e essa união se aplicava a todo texto — "son", que
  é stopword em espanhol e substantivo em inglês, sumia dos dois. Com 58
  idiomas disponíveis a união passaria de 21 mil tokens e o efeito deixaria de
  ser tolerável. `corpus.stopwords` sobrevive como a união, mas só para o
  relatório e para o caminho monolíngue (onde os dois coincidem).
- **Ordem importa em 2d**: a lematização roda *antes* da remoção de stopwords,
  para que formas flexionadas de um lema sejam capturadas corretamente. O
  stemmer roda *depois* das duas — é ele, quando ligado, que decide o token
  final.
- **Dicionário de lemas do projeto**: as correções do usuário são um **overlay**
  sobre a fonte escolhida, não uma fonte concorrente. O que ele escreve ganha; o
  resto continua vindo do IRaMuTeQ ou do simplemma. Antes o dicionário do
  usuário era uma terceira fonte que SUBSTITUÍA a embarcada, o que tornava
  impossível "corrigir vinte palavras" sem descartar as outras 143 mil. Isso não
  fere a regra de fonte única — o overlay não é uma segunda fonte a desempatar,
  é uma correção do projeto. O arquivo é `{lingua: {forma: lema}}`, com uma
  seção por idioma; a forma plana dos projetos antigos ainda é lida e vale para
  todos os idiomas. Um idioma sem dicionário embarcado passa a ser lematizável se
  tiver entradas do usuário.

  A correção **não depende do flag `lematizacao`**. Ela vivia dentro do
  lematizador, e desligar a lematização a descartava em silêncio: com só o
  stemmer ligado, o Snowball reduzia a forma original e a correção não valia
  nada. Ela é uma decisão sobre o **token final**, não uma sugestão de lema —
  vale em qualquer combinação de lema e stem, e o stemmer não a toca
  (`tokens_fixados`). Nas duas passagens internas que colhem o vocabulário cru
  (`calcular_divergencias` e `construir_dict_formas_associadas`) o caminho do
  dicionário é anulado de propósito: são elas que produzem as CHAVES do mapper,
  e uma forma corrigida ali deixaria de existir como chave.
- **Caixa**: a normalização lexical casa em **caixa baixa** e devolve o token
  com a caixa da forma. Os dicionários de lema e o overlay são gravados em
  minúscula, e o casamento era por string exata: com a minusculização
  desligada, `Interessante` escapava da normalização enquanto `interessante`
  não, e a mesma palavra saía com dois tokens conforme a posição na frase (o
  `stem()` do Snowball minusculiza sozinho, o dicionário não). Agora o token é
  função só da forma, e "caixa preservada" segue distinguindo `Estado` de
  `estado` — que é para isso que o toggle existe.
- **Divergências entre idiomas**: a mesma forma de superfície pode virar tokens
  diferentes em cada idioma ("genes" reduz a "gene" em português e permanece
  "genes" em francês). O mapper global precisa afirmar um token só, e afirmar o
  errado quebra a marcação inline no idioma contrariado. Por padrão a forma em
  conflito **não é reduzida em idioma algum**, o que faz todos concordarem; o
  modal da Etapa 03 permite unificar forma a forma, e o que é gravado em
  `lemas_unificados` são só os desvios desse padrão.

  A comparação é do **token efetivo** (lema + stem), e não dos dicionários de
  lema. Comparar só os lemas erraria nos dois sentidos com a stemização ligada:
  acusaria formas cujos lemas divergem mas cujos stems convergem, e deixaria
  passar formas cujos lemas concordam e cujos dois Snowball produzem raízes
  diferentes — este segundo caso é o pior, porque unificar o lema não o
  resolveria. Token vazio (stopword naquele idioma) fica fora da comparação: a
  marcação já roteia pelo idioma do documento, então divergência de stopword
  não pede decisão do usuário.
- **Merge multilíngue de `tokens_mapper`**: quando um token é stopword em uma
  língua mas token válido em outra, a regra resolve
  para vazio — vazio em qualquer língua vence. Isso evita inconsistências no
  vocabulário que quebrariam o embed downstream.
- **Por que dois stages**: além da inspeção, a separação permite invalidação
  granular — mudar config de pré-proc não força refazer a segmentação.
