# Version history

What changes in each version of IATexto, for those who use the application. The
newest one comes first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## How to read

Each version lists only the sections that apply:

| Section | Contents |
| --- | --- |
| **Changes in results** | Calculations that changed and in which stage. Running the stage again may give a different result; a result already computed does not change by itself. |
| **Projects** | What to expect when opening projects from previous versions. |
| **Added** | New features. |
| **Changed** | Features that work differently, with no effect on the results. |
| **Fixed** | Errors corrected. Those that affected results go under "Changes in results". |
| **Removed** | Features that were taken out. |
| **Security** | Security and privacy fixes. |

The number follows [semantic versioning](https://semver.org/), read from the
standpoint of saved projects. In `1.2.3`:

- the **third** number changes when there are only fixes;
- the **second**, when there are new features, and previous projects still open;
- the **first**, when a previous project cannot be opened as it is.

Projects created from the first public version on, including in the `beta`
versions that precede 1.0.0, open in all later versions up to 2.0.0.

When citing IATexto, state the version used in the analysis: it appears under
**Settings › How to cite** and in the methodological report.

## [1.0.0-beta.1] - 2026-12-15

First public version of IATexto.

### Projects

- Projects created in this version open in 1.0.0 and in later versions up to
  2.0.0.

### Added

- **Database.** Import of spreadsheets (`.xlsx`), CSV, JSON, Word (`.docx`) and
  texts in the Alceste/IRaMuTeQ format. One or more text columns and variables
  with their own roles (categorical, descriptive, temporal, linguistic, topic).
- **Preparation and preprocessing.** Text cleaning, segmentation by paragraphs
  or by sentence window, lemmatization, stemming, stopword lists by language and
  multilingual corpora.
- **Lexical statistics.** Retained and removed vocabulary, with frequencies and
  document × term matrices.
- **Semantic representation.** SBERT, Qwen3-Embedding, Doc2Vec and LSA, run on
  your own computer, with a preview of the semantic map.
- **Topic modeling.** Grouping by HDBSCAN, by Descending Hierarchical
  Classification (Reinert method) or by a database variable. Coherence and
  diversity evaluation.
- **Refinement.** Merging, exclusion and renaming of topics, reduction of the
  unclassified documents and label masks. The operations can be undone, with the
  caveats described in the documentation.
- **Results.** Topic network, dendrogram, semantic map, Correspondence Analysis,
  time series, word networks and word clouds, χ² associations and detailed
  reading of the corpus.
- **Export.** Methodological report, interactive viewer that opens without the
  application, tables in `.xlsx` and `.csv`, networks in `.graphml`, images and
  corpus in the Alceste/IRaMuTeQ format.
- **Application.** Interface, methodological report and documentation in
  Portuguese, English, Spanish and French, project export and import, optional
  use of a graphics card and updating from within the application.

### Known limitations

- The application does not have a digital signature: the first time it is
  opened, the system may ask for confirmation.
- The English, Spanish and French translations were made with AI and have not
  been reviewed.

[1.0.0-beta.1]: https://github.com/yurisos/IATexto/releases/tag/v1.0.0-beta.1
