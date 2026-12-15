# `load` · Etapa 01 (Banco de dados)

## O que esta etapa significa

É a **porta de entrada** da análise. Antes de qualquer modelagem, o IATexto
precisa transformar o arquivo que o pesquisador trouxe — uma planilha, um CSV,
um JSON, um TXT no formato Iramuteq, um Word — em uma estrutura tabular única e
confiável.

Conceitualmente, esta etapa responde a uma pergunta simples mas decisiva:
**"o que conta como um documento, e o que conta como metadado?"**. Toda a
análise downstream depende dessa separação. O IATexto adota a convenção de que:

- uma coluna contém os documentos a serem analisados e circula pelo pipeline
  sob o nome canônico `Texto`;
- todas as demais colunas são **variáveis de contexto** (sexo, data, fonte, categoria, etc.)
  que mais tarde alimentam o χ², a série temporal e os painéis por tópico.

### Qual coluna vira o corpus

A resolução tem três níveis de precedência, implementados em
`normalize.resolver_coluna_texto`:

1. **escolha do usuário** — a variável marcada como tipo `"texto"` no wizard,
   que chega como `cfg.load.coluna_texto`;
2. **`IATexto`** — a convenção do app; o casamento ignora caixa, acentos e
   espaços/underscores (`ia_texto`, `IA Texto`, `IATEXTO`);
3. **coluna com mais palavras** — conta as palavras das colunas textuais
   numa amostra fixa de até 2.000 linhas (custo constante); a última coluna
   só entra se nenhuma coluna tiver texto.

O nível 4 é um palpite e pode errar (uma coluna de observações longa, por
exemplo). A coluna escolhida aparece no topo da lista de variáveis da Etapa 01,
onde o usuário a troca. `LoadOutput` carrega `coluna_texto_origem` e
`coluna_texto_motivo` com a procedência da decisão.

A coluna escolhida é **movida** para `Texto`, não copiada: se ficasse nos dois
lugares, o texto integral reapareceria em `metadados` como "variável" de
milhares de modalidades. Quando o corpus vem de outra coluna e já existe uma
chamada `Texto`, esta é renomeada para `Texto (variável)` e segue como metadado.
O wizard continua chamando-a de `Texto`; o filtro de variáveis e os rótulos a
acham pelo nome novo com `coluna_normalizada`.

### O que conta como valor ausente

Só a **célula vazia**. `NA`, `N/A`, `null`, `None` e afins são lidos como
estão escritos (o padrão do pandas os apagava): um texto `NA` não some, e um
valor `NA` ("não se aplica") aparece na Etapa 01 e no χ², em vez de
desaparecer sem aviso. Recodificar é decisão de quem conhece os dados.

Coluna de inteiros com célula vazia, que o pandas promove a decimal, volta a
inteiro na forma de **texto** (`34`, não `34.0`), com o ausente preservado.
Sem isso o valor saía `idade_34.0`. Texto, e não o `Int64` do pandas,
porque o `pd.NA` dele não passa pelo JSON da API. Nomes de coluna também
saem sempre como texto (o xlsx devolve cabeçalho numérico como número).

Coluna que mistura texto com outros tipos (`2025` e `"2025"`, ou números e
`não informado`) vira toda texto, com o ausente preservado e o inteiro sem
`.0`. Misturada, o mesmo valor contaria duas vezes.

### Arquivos JSON

Uma lista de registros é achatada pelo formato de cada campo, sem depender
do esquema do arquivo:

- **objeto** (um valor por linha) vira subcoluna `pai.filho`, em qualquer
  profundidade: `{"local": {"cidade": "Belém"}}` dá a coluna `local.cidade`;
- **lista** (vários valores por linha) fica como o texto JSON dela, do jeito
  que veio: `["saúde", "gênero"]`. Separar os itens em colunas criaria uma
  coluna por posição, quase todas vazias.

Um campo que é objeto em umas linhas e vazio em outras não deixa a coluna
`pai` vazia para trás. Outras formas de JSON seguem para o `read_json` do
pandas.

### Arquivos do IRaMuTeQ

Três formas são aceitas: com cabeçalhos `**** *var_valor`; com linhas `****`
soltas separando textos; e texto puro, sem `****`, que vira um texto só. Nas
três, cada `-*código` abre um bloco. Quebras de linha do Windows são
normalizadas antes. Uma variável de cabeçalho com nome de coluna de texto
(`*texto_01`, `*IATexto_x`) ganha o sufixo ` (cabeçalho)`, senão a detecção
automática a tomaria pelo corpus. Arquivo sem texto algum falha com
`fileNoTexts`.

### Várias fontes de texto

Com duas ou mais colunas marcadas como texto (`cfg.load.colunas_texto`), o
`normalize` **empilha** os textos em formato longo: cada célula preenchida vira
uma linha, com as variáveis da linha original repetidas. A ordem é a das
linhas e, dentro de cada linha, a das colunas na planilha. Célula vazia sai
sozinha; a linha original só some quando todas as fontes estão vazias
(`descartados_por_fonte` conta por coluna). Cada fonte ganha uma coluna
**binária** em `metadados` (`coluna_da_binaria`), que diz de que fonte veio o
texto e entra no χ² e na AC.

O empilhamento acontece aqui, antes de tudo, de propósito: `metadados_ids` e
as séries de papel (temporal, linguística, tópico) são posicionais e se
alinham sozinhas se o empilhamento vier antes. Feito depois, cada série
precisaria ser reindexada à mão, e uma omissão viraria desalinhamento
silencioso entre texto e metadado.

Num arquivo do IRaMuTeQ, as fontes são os **códigos** `-*`: o loader grava o
código de cada bloco na coluna interna `COLUNA_CODIGO`, e o `normalize` faz dele
uma fonte (o bloco sem `-*` acima fica em `SEM_CODIGO`). Códigos em
`cfg.load.codigos_excluidos` não viram texto. O load publica
`colunas_texto_origem` (fontes ativas) e `codigos_texto` (todos os códigos).

A etapa também é o **primeiro validador** do estudo: detecta arquivo
inexistente, encoding quebrado, linhas sem texto, formato não suportado. Se o
dado entra errado aqui, todo o resto seria lixo — então falhamos cedo e de forma
explícita.

Por fim, ela materializa a **rastreabilidade**: cria uma pasta datada e
numerada por execução (`IATexto - <nome>/<nome>_<N>/`) onde todos os artefatos
do projeto serão escritos. Cada rodada de análise vira um registro próprio.

## Contrato (entradas e saídas)

**`LoadInput`**
- `input_path` — caminho do arquivo de corpus.
- `coluna_texto` — coluna escolhida pelo usuário como corpus; `None` deixa a
  detecção automática decidir.

**`LoadOutput`**
- `raw_df` — DataFrame completo como lido do disco, com a coluna `Texto` e o
  índice resetado. Preservado intacto: alguns consumidores leem
  colunas diretamente por nome a partir daqui.
- `textos` — a coluna `Texto` isolada (os documentos).
- `metadados` — todas as colunas exceto `Texto`.
- `output_folder` — a pasta de cache do projeto. Vale só para a sessão
  (`session_outputs`): não vai a disco, e ao reabrir o projeto o restore a
  recebe da pasta do projeto.
- `input_filename` — basename do arquivo, sem extensão (usado nos relatórios).
- `coluna_texto_origem` — nome ORIGINAL da coluna que virou corpus.
- `coluna_texto_motivo` — por que ela foi escolhida (`"escolha do usuário"`,
  `"nome IATexto"`, `"mais palavras"`, `"última coluna"`).
- `n_textos_descartados` — linhas ignoradas por não terem texto.

## Substeps

| Substep | Papel |
|---|---|
| `setup_folder` | Cria a pasta de saída numerada por execução; reaproveita a anterior se estiver vazia (não acumula lixo de runs que falharam). |
| `load_dataframe` | Despacha para o loader certo conforme a extensão (`.csv`, `.xlsx`, `.json`, `.txt`/Iramuteq, `.docx`). Extensão não suportada → erro tipado. |
| `normalize` | Resolve qual coluna é o corpus (ver acima), move-a para `Texto`, converte para string, compõe o texto em NFC, descarta linhas sem texto, reseta o índice e separa os metadados. A NFC junta o acento que veio como caractere à parte (texto de PDF, macOS, cópia da web), que a Etapa 03 descartava ("Não" virava "Na o"); ela só troca a representação, nunca a letra (não é a NFKC). |
| `report` | Monta o relatório legível: nome do arquivo, pasta, nº de textos e variáveis, a procedência da coluna de corpus, lista de colunas e um excerto do primeiro/último documento. |

## Notas técnicas

- **Multi-formato**: cada formato tem seu loader dedicado em
  `load.utils.loaders`.
- **Coluna de texto opcional**: a coluna `Texto` pode faltar na origem — sem ela
  (e sem `IATexto` nem escolha explícita), a coluna com mais palavras é promovida.
- **Limpeza conservadora**: linhas vazias são removidas **apenas** pela coluna
  de corpus; os metadados podem legitimamente conter vazios. O descarte roda
  ANTES do `astype(str)` — na ordem inversa, `NaN` já teria
  virado a string `"nan"` e a linha entraria no corpus como esse documento.
- **Padrão do pipeline**: como todas as etapas, expõe uma função pura
  (`load_corpus`) + um adapter de DAG (`LoadStage`). A função pura é testável
  isoladamente; o adapter conecta ao orquestrador.
