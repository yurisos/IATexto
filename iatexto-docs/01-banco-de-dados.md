---
label: "01 · Banco de dados"
kicker: "Etapa 01"
keywords: "corpus upload planilha csv xlsx json txt iramuteq docx texto metadados variáveis temporal linguística tópico papel coluna de texto IATexto várias colunas questionário perguntas abertas código sem código binária renomear remover recarregar descritiva categórica excluído booleana"
---

Carrega o arquivo com o banco de dados do projeto (planilha, CSV, JSON, Word, TXT ou corpus no formato Alceste/IRaMuTeQ). O arquivo é convertido em uma tabela em que cada linha é um texto de entrada e cada coluna armazena textos, variáveis de contexto, informação temporal, idioma ou tópicos pré-definidos.

## Coluna de texto

A coluna de texto é identificada automaticamente pelo nome `IATexto` (sem distinção de caixa, acentos, espaços e underscores). Sem ela, é escolhida a coluna com mais palavras. Para trocá-la ou acrescentar outra, basta marcar como **texto** o tipo das variáveis que armazenam conteúdo textual relevante para a análise.

Linhas com a coluna de texto vazia são descartadas.

## Várias colunas de texto

Com mais de uma coluna marcada como **texto**, cada célula preenchida se torna um texto, com as variáveis da sua linha, na ordem de entrada. Cada coluna de texto gera uma variável binária com o nome da coluna, o que permite indicar o contexto de origem dos documentos na análise.

## Tipos de variável

| Tipo | Uso |
| --- | --- |
| categórica | χ², Análise de Correspondência e perfil do tópico. Tipo padrão. |
| descritiva | Acompanha o documento na leitura, no filtro e na exportação, mas não é incluída na análise. |
| temporal | Série temporal ([Etapa 08](08-resultados/05-serie-temporal.md)). Os valores são lidos como datas ou, no formato ordinal da série, como números. |
| linguística | Idioma de cada texto (códigos ISO 639-1), para corpus multilíngue. |
| tópico | Seus valores definem os tópicos no modo supervisionado ([Etapa 06](06-modelagem-de-topicos.md)). |
| texto | Coluna textual incluída no corpus. |

Um valor de variável categórica só é avaliado no teste de qui-quadrado (χ²) quando ocorre em ao menos três documentos classificados. Na Análise de Correspondência, o valor precisa estar presente em ao menos cinco documentos classificados e ausente em ao menos outros cinco. Variáveis com valores `1`/`0` ou `True`/`False` são lidas como booleanas, e no χ² e na Análise de Correspondência aparece apenas o valor verdadeiro, com o nome da variável.

## Renomear uma variável

O nome na lista é um rótulo usado em todas as etapas, no relatório e nas exportações, enquanto o cálculo usa a coluna original. Renomear não refaz etapas, ao contrário de alterar o tipo ou remover uma variável.

## Remover e recarregar o arquivo

**×** remove o corpus, as variáveis e as etapas executadas, mas as configurações são mantidas. **↻** lê novamente o arquivo do disco e descarta as etapas já executadas.

## Formatos aceitos

- `.csv`, `.xlsx`, `.json`: cada linha é um texto de entrada.
- `.txt` no formato Alceste/IRaMuTeQ: linhas `**** *Var_valor` separam os textos e definem as variáveis.
- `.txt` ou `.docx` sem linhas `****`: o arquivo inteiro é um texto, que pode ser dividido na segmentação da [Etapa 02](02-unidade-de-analise.md).

Nos arquivos de texto com formato Alceste/IRaMuTeQ, uma linha `-*nome` abre um bloco marcado pelo código `nome`, que vai até o próximo `-*` ou `****`. Cada código aparece na lista de variáveis como fonte de texto, com o tipo **texto** ou **excluído**, e funciona como uma coluna de texto de uma planilha. O trecho sem código fica em **Sem código**.
