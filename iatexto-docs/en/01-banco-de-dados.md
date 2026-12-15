---
label: "01 · Database"
kicker: "Step 01"
keywords: "corpus upload spreadsheet csv xlsx json txt iramuteq docx text metadata variables temporal linguistic topic role text column IATexto multiple columns questionnaire open-ended questions code no code binary rename remove reload descriptive categorical excluded boolean"
---

Loads the file with the project database (spreadsheet, CSV, JSON, Word, TXT or corpus in the Alceste/IRaMuTeQ format). The file is converted into a table in which each row is an input text and each column stores texts, context variables, temporal information, language or predefined topics.

## Text column

The text column is identified automatically by the name `IATexto` (ignoring case, accents, spaces and underscores). Without it, the column with the most words is chosen. To change it or add another, just set to **text** the type of the variables that store textual content relevant to the analysis.

Rows with an empty text column are discarded.

## Multiple text columns

With more than one column set to **text**, each filled cell becomes a text, with the variables of its row, in input order. Each text column generates a binary variable with the column name, which makes it possible to indicate the source context of the documents in the analysis.

## Variable types

| Type | Use |
| --- | --- |
| categorical | χ², Correspondence Analysis and topic profile. Default type. |
| descriptive | Accompanies the document in reading, filtering and export, but is not included in the analysis. |
| temporal | Time series ([Step 08](08-resultados/05-serie-temporal.md)). The values are read as dates or, in the ordinal format of the series, as numbers. |
| linguistic | Language of each text (ISO 639-1 codes), for a multilingual corpus. |
| topic | Its values define the topics in supervised mode ([Step 06](06-modelagem-de-topicos.md)). |
| text | Textual column included in the corpus. |

A categorical variable value is only evaluated in the chi-square test (χ²) when it occurs in at least three classified documents. In Correspondence Analysis, the value must be present in at least five classified documents and absent from at least another five. Variables with `1`/`0` or `True`/`False` values are read as booleans, and in χ² and Correspondence Analysis only the true value appears, with the variable name.

## Renaming a variable

The name in the list is a label used in all steps, in the report and in the exports, while the computation uses the original column. Renaming does not redo steps, unlike changing the type or removing a variable.

## Removing and reloading the file

**×** removes the corpus, the variables and the steps already run, but the settings are kept. **↻** reads the file from disk again and discards the steps already run.

## Accepted formats

- `.csv`, `.xlsx`, `.json`: each row is an input text.
- `.txt` in the Alceste/IRaMuTeQ format: `**** *Var_value` lines separate the texts and define the variables.
- `.txt` or `.docx` without `****` lines: the whole file is one text, which can be split in the segmentation of [Step 02](02-unidade-de-analise.md).

In text files in the Alceste/IRaMuTeQ format, a `-*name` line opens a block marked by the code `name`, which runs until the next `-*` or `****`. Each code appears in the variable list as a text source, with the type **text** or **excluded**, and works like a text column of a spreadsheet. The passage without a code goes to **No code**.
