# IATexto: Textual Data Analysis with Lexicometry and Machine Learning

[Português](README.md) · English · [Español](README.es.md) · [Français](README.fr.md)

**IATexto** is an integrated system for textual data analysis that combines
lexicometry and machine learning. The tool makes it easier to identify themes
and patterns of relationship between the contents and the vocabulary of a set
of texts. Without using generative AI at any stage of the analysis, the results
offer indicators and visualizations that support contextualized decisions and
data-grounded interpretations.

All processing takes place on the computer where the application is installed,
with no data sent to external servers.

[Download](https://github.com/yurisos/IATexto/releases) ·
[Documentation](iatexto-docs/en/00-visao-geral.md) ·
[Version history](CHANGELOG.en.md) · [Website](https://iatexto.com.br)

## Stages

The IATexto analysis structure follows 8 integrated stages:

| Stage | What it does |
| --- | --- |
| [01 · Database](iatexto-docs/en/01-banco-de-dados.md) | Loads the file and defines the type of each variable: text, categorical, descriptive, temporal, linguistic or topic. |
| [02 · Text preparation](iatexto-docs/en/02-unidade-de-analise.md) | Cleans the text, defines the language and segments the corpus into documents. |
| [03 · Lexical preprocessing](iatexto-docs/en/03-pre-processamento.md) | Defines the vocabulary terms, the stopwords and the lexical normalization. |
| [04 · Lexical statistics](iatexto-docs/en/04-estatisticas-lexicais.md) | Presents quantitative indicators about the vocabulary resulting from preprocessing and allows the stopword lists to be adjusted. |
| [05 · Semantic representation](iatexto-docs/en/05-representacao-semantica.md) | Computes numerical representations in dense vectors that encode semantic properties of the documents and of the vocabulary terms. |
| [06 · Topic modeling](iatexto-docs/en/06-modelagem-de-topicos.md) | Groups the documents into topics and extracts the characteristic vocabulary of each topic. |
| [07 · Refinement](iatexto-docs/en/07-refinamento.md) | Merges, excludes or renames topics and classifies the unclassified documents by semantic similarity. |
| [08 · Results and export](iatexto-docs/en/08-resultados.md) | Gathers detailed results and visualizations of the final model and exports reports and supplementary files. |

The interface, the documentation and the methodological report are available in
Portuguese, English, Spanish and French.

## Installation

| Item | Minimum | Recommended |
| --- | --- | --- |
| System | Windows 10 or 11, 64-bit | Windows 11 |
| System (Mac) | macOS 12 or later, with Apple silicon (M1 or later) | · |
| Memory (RAM) | 8 GB | 16 GB |
| Free disk space | 4 GB | 6 GB or more |
| Graphics card | Not required | · |

### Windows

IATexto is a portable application: it has no installer and writes nothing
outside its own folder.

1. Download `IATexto-<version>-win-x64.7z` from
   [Releases](https://github.com/yurisos/IATexto/releases) or from
   [iatexto.com.br](https://iatexto.com.br).
2. Extract the file into a folder with write permission, such as *Documents*.
3. Open **IATexto.exe** in the extracted folder.
4. If Windows shows “Windows protected your PC”, use *More info* ›
   *Run anyway*, because the application does not have a digital signature yet.

### macOS

1. Download `IATexto-<version>-mac-arm64.zip` from
   [Releases](https://github.com/yurisos/IATexto/releases) or from
   [iatexto.com.br](https://iatexto.com.br).
2. Open the `.zip` and drag **IATexto** to the *Applications* folder.
3. On first launch, macOS blocks the application, because it does not have
   an Apple signature yet. Go to *System Settings* › *Privacy & Security* ›
   *Open Anyway*.
4. If macOS says the application is damaged, run
   `xattr -dr com.apple.quarantine /Applications/IATexto.app` in Terminal and
   open it again.

On macOS, projects, models and preferences are kept in
`~/Library/Application Support/IATexto`, outside the application.

The Stage 05 language models are downloaded only once, the first time each one
is run. Details in
[Installation and data](iatexto-docs/en/00-visao-geral/01-instalacao-e-dados.md).

## Documentation

The [documentation](iatexto-docs/en/00-visao-geral.md) is the same one shown
inside the application, in English, and also in
[Portuguese](iatexto-docs/), [Spanish](iatexto-docs/es/) and
[French](iatexto-docs/fr/). It describes each stage, each parameter and their
effects on the results.

## Privacy

The corpus, the variables, the projects and the results are never sent to any
server. There is no account, registration, telemetry or collection of usage
data. The internet is used only to download the language models, GPU support
and new versions. Details in [Privacy](iatexto-docs/en/13-privacidade.md).

## How to cite

When reporting an analysis, cite the software with the version used: parameters
and procedures change between versions.

> Sousa, Y. S. O. (year). *IATexto: Textual Data Analysis with Lexicometry and
> Machine Learning* (Version X.Y.Z) [Computer software].
> https://iatexto.com.br

The reference with the year and the version in use already filled in is in the
application, under **Settings › How to cite**, and at the end of the
methodological report. The data for reference managers are in
[`CITATION.cff`](CITATION.cff).

## Support

Questions and problem reports go to <contato@iatexto.com.br> or to the
[Issues](https://github.com/yurisos/IATexto/issues), which are public.
**Never attach the corpus or research data.**

This repository publishes the source code of each version for reading. It is
not a development environment and does not accept code contributions.

## Source code

| Folder | Contents |
| --- | --- |
| [`iatexto/`](iatexto/) | Analysis engine in Python (FastAPI API and pipeline), with a README for each stage in `src/iatexto/steps/` |
| [`iatexto-frontend/`](iatexto-frontend/) | Interface (React and Electron) and results package viewer |
| [`iatexto-docs/`](iatexto-docs/) | Application documentation |

The code organization is described in [`ARQUITETURA.md`](ARQUITETURA.md) (in
Portuguese).

### Building the analysis engine executable

The analysis engine is free software (GPL-3.0-or-later). To build the
`iatexto-api` executable from this code, on Windows with PowerShell and
Python 3.11+:

```powershell
cd iatexto
python -m venv .venv
.\.venv\Scripts\pip install torch==<version> --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\pip install -e ".[api]" pyinstaller
cd ..
.\iatexto\packaging\build_backend.ps1
```

The torch version is the one pinned in
[`iatexto/pyproject.toml`](iatexto/pyproject.toml); the script rejects any
other. The output goes to `iatexto/packaging/dist/iatexto-api/`, with
`versoes-python.txt`, the exact list of the packages used in the build, and
`licencas-python/`, their licenses. The executable distributed with each version
includes both.

To run the API directly from the code, without building the executable:

```powershell
cd iatexto
.\.venv\Scripts\iatexto-api            # starts at http://127.0.0.1:8000
```

Environment variables: `IATEXTO_API_HOST` (default `127.0.0.1`),
`IATEXTO_API_PORT` (`8000`) and `IATEXTO_WORKSPACE` (projects folder; default
`~/.iatexto/projects`).

## Use of AI in development

The code and the technical documentation are written with the assistance of
generative AI, according to the author's specification, and may contain errors.
The methodological decisions are the author's own. What is done with AI and how
it is checked is described in [`USO-DE-IA.md`](USO-DE-IA.md) (in Portuguese).

## License

IATexto has a different license for each part (summary in
[`LICENSE.md`](LICENSE.md)):

| Part | License | What it allows |
|---|---|---|
| `iatexto/` (analysis engine, including the build in `packaging/`) | [GPL-3.0-or-later](iatexto/LICENSE.md), free software | Use for any purpose, study, modify and redistribute; distributed derivatives remain GPL, with source code |
| `iatexto-frontend/` (interface, desktop application, results package viewer) and this readme | [PolyForm Strict 1.0.0](iatexto-frontend/LICENSE.md), source available, **not** open source | Noncommercial use only (personal, research, teaching, nonprofit and public institutions); no modification and no redistribution |
| `iatexto-docs/` (documentation) | [CC BY-NC 4.0](iatexto-docs/LICENSE.md) | Copy, redistribute, translate and adapt, with attribution and for noncommercial purposes |

Third-party libraries and data (including the IRaMuTeQ dictionaries, under the
GNU GPL) keep their own licenses: see [`THIRD-PARTY.md`](THIRD-PARTY.md). The
explanation for users of the application is in
[License](iatexto-docs/en/12-licenca.md).

## Authorship

Rights holder: Yuri Sá Oliveira Sousa ([`AUTHORS.md`](AUTHORS.md)). Funding and
collaborations: [`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md).
