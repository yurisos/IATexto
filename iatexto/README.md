# IATexto

## English

IATexto is a computational tool for textual data analysis based on lexicometry and machine learning, developed by researcher Yuri Sousa (Orcid: [https://orcid.org/0000-0002-8713-5543](https://orcid.org/0000-0002-8713-5543)), to perform various textual analysis tasks in research contexts.

IATexto offers integrated analysis resources based on Natural Language Processing, including preprocessing steps, distributional text representation, dimensionality reduction, topic modeling through clustering, topic coherence evaluation, correspondence analysis, network visualization, interactive charts, and projections, among other tools.

### License
The IATexto backend (this directory) is free software, licensed under the **GNU General Public License, version 3 or (at your option) any later version** (`GPL-3.0-or-later`). See [LICENSE](LICENSE.md) for the full text and [NOTICE](NOTICE.md) for third-party components. The IATexto interface (`iatexto-frontend/`) is licensed separately, under the PolyForm Strict License 1.0.0 — see the [`LICENSE.md`](../LICENSE.md) in the repository root.

### Install
Dependencies are declared in `pyproject.toml`. PyTorch has a pinned version and goes first, as the CPU build, from the PyTorch index (PyPI would pick another build outside Windows):

```sh
pip install torch==2.12.1 --index-url https://download.pytorch.org/whl/cpu
```

Then IATexto in editable mode together with its runtime requirements:

```sh
pip install -e ".[api]"
```

This installs the API server, started with `iatexto-api` (http://127.0.0.1:8000). The executable shipped with the app is built by `packaging/build_backend.ps1`.

### How to Cite
If you use IATexto in your research or academic work, please cite it as follows:

Sousa, Y. S. O. (year). *IATexto - Textual Data Analysis with Lexicometry and Machine Learning* (Version X.Y.Z) [Computer software]. https://iatexto.com.br

The reference with the year and the version in use already filled in is in the app, under **Settings › How to cite**, and at the end of the methodological report.

### Website
For more information and updates, visit the official project website: [iatexto.com.br](https://iatexto.com.br)

## 📄 Credits
The lemmatization implemented in this project uses the dictionaries (lexiques) from [IRaMuTeQ](http://www.iramuteq.org), a tool developed by **Pierre Ratinaud** and distributed under the **GNU GPL license**.

- **IRaMuTeQ © 2008-2025 Pierre Ratinaud**

---

## Português

IATexto é uma ferramenta computacional de análise de dados textuais baseada em lexicometria e aprendizado de máquina, desenvolvida pelo pesquisador Yuri Sousa (Orcid: [https://orcid.org/0000-0002-8713-5543](https://orcid.org/0000-0002-8713-5543)), para realização de diversas tarefas de análise textual em contextos de pesquisa.

IATexto oferece fluxos integrados de recursos de análise baseados em Processamento de Linguagem Natural, incluindo etapas de pré-processamento, representação distribucional de textos, redução dimensional, modelagem de tópicos por agrupamentos, avaliação da coerência de tópicos, análise de correspondências, visualização em redes, gráficos e projeções interativas, entre outras ferramentas.

### Licença
O backend do IATexto (esta pasta) é software livre, licenciado sob a **GNU General Public License, versão 3 ou (a seu critério) qualquer versão posterior** (`GPL-3.0-or-later`). Consulte o [LICENSE](LICENSE.md) para o texto integral e o [NOTICE](NOTICE.md) para os componentes de terceiros. A interface do IATexto (`iatexto-frontend/`) tem licença própria, a PolyForm Strict License 1.0.0 — ver o [`LICENSE.md`](../LICENSE.md) da raiz do repositório.

### Instalação
As dependências estão declaradas em `pyproject.toml`. O PyTorch tem versão fixa e vem antes, na variante CPU, pelo índice do PyTorch (o PyPI daria outra variante fora do Windows):

```sh
pip install torch==2.12.1 --index-url https://download.pytorch.org/whl/cpu
```

Depois, o IATexto em modo editável com seus requisitos de runtime:

```sh
pip install -e ".[api]"
```

Isso instala o servidor da API, iniciado com `iatexto-api` (http://127.0.0.1:8000). O executável que acompanha o app é gerado por `packaging/build_backend.ps1`.

### Como Citar
Se você utilizar o IATexto em sua pesquisa ou trabalho acadêmico, por favor, cite-o da seguinte forma:

Sousa, Y. S. O. (ano). *IATexto - Análise de Dados Textuais com Lexicometria e Aprendizado de Máquina* (Versão X.Y.Z) [Software]. https://iatexto.com.br

A referência com o ano e a versão em uso já preenchidos está no app, em **Configurações › Como citar**, e no fim do relatório metodológico.

### Website
Para mais informações e atualizações, acesse o site oficial do projeto: [iatexto.com.br](https://iatexto.com.br)

## 📄 Créditos
A lematização implementada neste projeto utiliza os dicionários (lexiques) do [IRaMuTeQ](http://www.iramuteq.org), uma ferramenta desenvolvida por **Pierre Ratinaud** e distribuída sob a **licença GNU GPL**.

- **IRaMuTeQ © 2008-2025 Pierre Ratinaud**
