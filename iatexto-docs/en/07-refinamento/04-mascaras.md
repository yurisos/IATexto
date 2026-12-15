---
label: "Masks"
kicker: "Step 07 · Refinement"
keywords: "masks"
---

## Label masks

A **mask** is a named set of alternative labels for the same analysis, for example in another language or with another category system. Each mask is a button on the bar of the Masks tab, and the **+** button creates a new one, empty or filled with the labels of the Original.

Clicking the button opens the mask for editing without changing the results. The **show in results** switch applies the open mask over the labels of the Original throughout the app and in the exports. The button of the displayed mask carries an eye icon and, with no mask displayed, the results use the **Original**, which gathers the labels edited in the Topics and Merge tabs and the automatic labels.

- **Scopes.** Topics, Pre-merge topics (after a merge), Vocabulary and Variables are subtabs, each with its coverage ("12/40"). The search and the **all · pending · labeled** filter act on the open subtab, and **Save** saves them all.
- **An empty field** inherits the label of the Original. Nothing is saved before saving.
- **Spreadsheet.** The upload and download icons import and export the labels, with one row per topic, per term of the vocabulary core and per variable value, next to the automatic label. The import also accepts terms outside the core.
- **☰ menu.** Gathers rename, duplicate, fill the empty topics with the Original, **clear** the open subtab and **clear all**, with confirmation. The trash can deletes the mask, also with confirmation.
- **New run of [Step 06](../06-modelagem-de-topicos.md).** The topic masks receive the `⚠` mark, because the modeling renumbers the topics. The labels are kept, but are only applied again after being checked and saved.

In [Step 08](../08-resultados.md), a pill next to the export menu shows the displayed mask and lets you switch it.

### Variable mask

The **Variables** scope separates the **categorical** variables, which can be associated with the topics, from the **descriptive** ones, which appear in the Corpus tab, in the variable row and in the tooltip of the semantic map, but do not characterize topics.

Each variable has a field for the **name**, in the header, and one field per **value**. The name applies to all values without a label of their own. For example, replacing "Gênero" with "Gender" produces "Gender: fem" and "Gender: masc". A boolean variable has a single field, that of the true value, which is the one tested by χ². The footer lists the variables that do not appear in any result, with the reason (single value or all values below the occurrence floor).

The mask is indexed by the original value, and not by the abbreviated text on screen, so changing the character limit of variable labels in [Step 01](../01-banco-de-dados.md) does not alter it. The filter of the Corpus tab, the text search by variable and the exported data use the source label, which also appears in the tooltip. The methodological report and the results package follow the mask displayed at the time of export.

### Vocabulary mask

The **Vocabulary** scope starts with the **core**, which gathers the characteristic terms of some topic. The selector next to the search sorts the list **by topic** (default, with one block per topic), in **alphabetical** order or **by N**, the number of classified documents in which the term occurs. Terms outside the core are added through the search, which shows them as `+ term`.

Two terms can receive the same label (the screen warns about the coincidence), but they remain separate in the data and in the counts. The label of a term that leaves the vocabulary (due to a change in `min_df`, in the stopwords or in the lemmatization) remains saved and is applied again when the term returns. A warning at the top of the scope reports how many labels are in this situation and offers to clear them. The term's text panel, the search and the exported data use the source term.

The word cloud, the word networks and the Correspondence Analysis plane report in the footer how many of the terms drawn have a translation in the displayed mask.
