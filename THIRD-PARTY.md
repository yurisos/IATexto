# Componentes de terceiros

O IATexto é construído a partir de software, dados, fontes e modelos de terceiros,
cada um com a própria licença. Esta é a lista única desses componentes, para
o backend e a interface. A autoria do IATexto está em
[`AUTHORS.md`](AUTHORS.md); financiamento e colaborações, em
[`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md).

Usar esses componentes não muda a licença do IATexto (ver
[`LICENSE.md`](LICENSE.md)). Os textos integrais das licenças estão nos
repositórios de cada projeto; no aplicativo, os das bibliotecas Python estão
em `resources/backend/licencas-python/`.

## Método e dados do IRaMuTeQ

O IRaMuTeQ (© Pierre Ratinaud, <http://www.iramuteq.org>) é uma das
referências metodológicas do projeto. Dele vêm dois componentes:

- **CHD (método Reinert).** `iatexto/src/iatexto/steps/model/utils/chd.py`
  reimplementa em Python a Classificação Hierárquica Descendente do
  IRaMuTeQ 0.8 alpha 7 (`Rscripts/CHD.R`, `chdtxt.R` e `anacor.R`),
  reproduzindo as mesmas partições quando as matrizes termo x documento são as mesmas. Licença: GPL-2.0-or-later. O critério de
  heterogeneidade da próxima divisão segue Ratinaud (2018, JADT'18,
  p. 616-625), implementado a partir da descrição publicada.
- **Dicionários de lematização e palavras vazias**
  (`utils/lemma_dicts/*_dict.json`, `utils/stopwords/*_iramuteq.json`), dos
  léxicos do IRaMuTeQ 0.8a7. Versão e sha256 de cada léxico em
  `utils/lemma_dicts/iramuteq_manifesto.json`. Licença: GPL-2.0-or-later.

## Dados linguísticos embutidos

Em `iatexto/src/iatexto/steps/preprocess/utils/`:

| Recurso | Origem | Licença |
|---|---|---|
| stopwords-iso (`stopwords/stopwords_iso.json`, 58 idiomas) | pacote `stopwordsiso` 0.7.1, armazenado para congelar a versão e funcionar sem rede · <https://github.com/stopwords-iso/stopwords-iso> | MIT |
| Listas de palavras vazias do IATexto (`stopwords/<lang>_stopwords.json`) | derivadas por contagem das treebanks do [Universal Dependencies](https://universaldependencies.org) e do registro de auxiliares do [validador](https://github.com/UniversalDependencies/tools). Só listas de formas são distribuídas. Treebanks e commits em `stopwords/ud_manifesto.json`; critério em `stopwords/README.md` | a de cada treebank, no respectivo repositório |

Lidos da instalação do pacote, sem cópia:

- listas de palavras vazias do **spaCy** (MIT);
- dicionários de lematização do **simplemma** (MIT, 50 idiomas).

## Bibliotecas do backend (Python)

| Biblioteca | Uso | Licença |
|---|---|---|
| BERTopic | modelagem de tópicos | MIT |
| sentence-transformers | encoder SBERT | Apache-2.0 |
| PyTorch | execução dos modelos | BSD-3-Clause |
| Hugging Face Transformers (via sentence-transformers) | tokenizadores e modelos | Apache-2.0 |
| scikit-learn | vetorização, LSA, métricas | BSD-3-Clause |
| UMAP (umap-learn) | redução de dimensão | BSD-3-Clause |
| HDBSCAN | agrupamento | BSD-3-Clause |
| gensim | Doc2Vec | LGPL-2.1 |
| spaCy | segmentação em sentenças | MIT |
| NLTK | stemmer Snowball | Apache-2.0 |
| simplemma | lematização | MIT |
| prince | análise de correspondências | MIT |
| regex | classe Unicode dos emojis na regra de termo | Apache-2.0 e CNRI-Python |
| NetworkX | redes | BSD-3-Clause |
| igraph (python-igraph) | comunidades Leiden | GPL-2.0-or-later |
| NumPy | cálculo | BSD-3-Clause (com partes 0BSD, MIT, Zlib e CC0-1.0) |
| SciPy, pandas | cálculo e tabelas | BSD-3-Clause |
| PyArrow | artefatos em parquet | Apache-2.0 |
| pydantic | configuração | MIT |
| Plotly | gráficos | MIT |
| Matplotlib | gráficos | licença Matplotlib (estilo PSF) |
| wordcloud | arranjo das nuvens de palavras | MIT |
| fontTools | recorte das fontes embutidas no relatório, nos HTMLs e no pacote | MIT |
| Brotli (Google) | leitura das fontes .woff2 pelo fontTools | MIT |
| openpyxl | planilhas .xlsx | MIT |
| python-docx | relatório .docx | MIT |
| Jinja2 | modelos HTML | BSD-3-Clause |
| chardet | detecção de codificação | 0BSD (a partir da versão 7; antes LGPL-2.1) |
| Unidecode | nomes de colunas sem acento na carga | GPL-2.0-or-later |
| tqdm | progresso | MPL-2.0 e MIT |
| packaging | versões | Apache-2.0 ou BSD-2-Clause |
| nbformat, ipywidgets | compatibilidade com notebooks | BSD-3-Clause |
| FastAPI | API local | MIT |
| Uvicorn | servidor da API | BSD-3-Clause |
| python-multipart | envio de arquivos | Apache-2.0 |

## Interface (JavaScript) e aplicativo

| Componente | Uso | Licença |
|---|---|---|
| Electron (inclui o Chromium) | aplicativo de desktop | MIT (avisos do Chromium vão no pacote do Electron) |
| React, React DOM | interface | MIT |
| i18next, react-i18next | idiomas da interface | MIT |
| react-markdown, remark-gfm | wiki dentro do app | MIT |
| plotly.js | gráficos | MIT |
| vis-network | redes | Apache-2.0 ou MIT |
| 7-Zip (`7za.exe`, via 7zip-bin) | descompactar a versão nova no atualizador (Windows) | LGPL-2.1 (código em 7-zip.org) |

## Fontes

| Fonte | Uso | Licença |
|---|---|---|
| Inter (Rasmus Andersson) | interface, títulos, rótulos de redes e gráficos, nuvens de palavras | SIL OFL 1.1 |
| IBM Plex Sans (IBM) | texto do corpus | SIL OFL 1.1 |
| Source Serif 4 (Adobe) | nome do app | SIL OFL 1.1 |
| JetBrains Mono (JetBrains) | números e dados; zero sem o ponto central (contorno alterado pelo gerador) | SIL OFL 1.1 |
| Noto Sans Arabic, Hebrew, Armenian; Noto Naskh Arabic, Noto Serif Hebrew, Armenian (Google) | persa, hebraico e armênio | SIL OFL 1.1 |
| Droid Sans Mono (embarcada no `wordcloud`) | vem com a biblioteca; o app não a usa | Apache-2.0 |
| Noto Color Emoji 2.057 (Google, <https://github.com/googlefonts/noto-emoji>) | emojis em todo o app (versão vetorial COLRv1) e silhueta dos emojis na nuvem, no servidor (versão bitmap CBDT) | SIL OFL 1.1 (texto da licença junto de cada arquivo: `OFL-NotoColorEmoji.txt`) |

As fontes de texto são geradas a partir dos originais do repositório
<https://github.com/google/fonts>, num commit fixo: instância de peso, recorte de caracteres e,
na JetBrains Mono, o zero sem ponto. Por serem versões modificadas, os
arquivos levam nomes internos próprios (`IATexto Sans`, `IATexto Mono`
etc.), como a OFL exige; copyright e licença originais ficam dentro de
cada arquivo. As licenças OFL de cada uma ficam
junto dos arquivos, em `iatexto-frontend/src/assets/fonts/iatexto/`.

## Modelos baixados sob demanda

Não vêm no instalador: o app baixa o modelo escolhido na Etapa 05. Um
modelo indicado pelo usuário segue a licença de quem o publicou.

| Modelo | Licença |
|---|---|
| sentence-transformers: paraphrase-multilingual-MiniLM-L12-v2, paraphrase-multilingual-mpnet-base-v2, all-MiniLM-L6-v2, all-mpnet-base-v2 | Apache-2.0 |
| Qwen3-Embedding (Qwen) | Apache-2.0 |

## Manutenção

Ao acrescentar uma dependência, uma fonte, um dado ou um modelo, novas informações serão incluídas aqui.

As licenças são as declaradas nos metadados dos pacotes. Esta lista cobre as
dependências diretas. As indiretas do backend estão em `LISTA.md`, na pasta
`licencas-python` que acompanha o executável.
