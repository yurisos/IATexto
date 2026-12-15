---
label: "IATexto"
kicker: "Get started"
keywords: "overview iatexto flow steps wizard track run advance back outdated run interrupt locked running local processing version"
---

**IATexto** is an integrated system for textual data analysis that combines lexicometry and machine learning. The tool makes it easier to identify themes and patterns of relation between the contents and the vocabulary of a set of texts. Without using generative AI at any step of the analysis, the results offer indicators and visualizations that support contextualized decisions and interpretations grounded in the data.

All processing takes place on the computer where the app is installed, with no data sent to external servers ([Privacy](13-privacidade.md)).

## How the flow works

The IATexto analysis structure follows 8 integrated steps. The step buttons, at the top, lead to any available step. On the right are the run button (▸ on the first run, ↻ to redo) and the forward arrow, and on the left, the back arrow. While the step has not been run, the forward arrow is double (≫) and runs the step before moving forward.

Changing the settings of a step marks the outdated steps with ⚠, without deleting results. Running redoes only what depends on the change.

During a run, the run button turns into ■ on mouse hover and lets you interrupt the processing at a safe point. The modeling of Step 06 cannot always be interrupted.

| Step | What it does |
| --- | --- |
| [01 · Database](01-banco-de-dados.md) | Loads the file and defines the type of each variable: text, categorical, descriptive, temporal, linguistic or topic. |
| [02 · Text preparation](02-unidade-de-analise.md) | Cleans the text, defines the language and segments the corpus into documents. |
| [03 · Preprocessing](03-pre-processamento.md) | Defines the vocabulary terms, the stopwords and the lexical normalization. |
| [04 · Lexical statistics](04-estatisticas-lexicais.md) | Presents quantitative indicators on the vocabulary resulting from preprocessing and lets you adjust the stopword lists. |
| [05 · Semantic representation](05-representacao-semantica.md) | Computes numerical representations as dense vectors that encode semantic properties of the documents and of the vocabulary terms. |
| [06 · Topic modeling](06-modelagem-de-topicos.md) | Groups the documents into topics and extracts the characteristic vocabulary of each topic. |
| [07 · Refinement](07-refinamento.md) | Merges, excludes or renames topics and classifies the unclassified documents by semantic similarity. |
| [08 · Results](08-resultados.md) | Brings together detailed results and visualizations of the final model and exports reports and complementary files. |

This documentation corresponds to IATexto **1.0.0-beta.1**.
