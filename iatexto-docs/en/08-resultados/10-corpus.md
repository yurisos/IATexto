---
label: "Corpus"
kicker: "Step 08 · Results"
keywords: "corpus tab corpus in colors reading text by text original order colored strip topic number composition bar without vocabulary gray passages go to text texts per page search filter topics present diversity context variables"
---

The **Corpus** tab shows the texts in their original order, from first to last. The page unit is the **text**, the original row of the database, and each text presents its number, its context variables and, below, its documents in sequence, each in the color of the topic in which it was classified.

Three signs indicate the topic of each passage:

| Sign | What it shows |
| --- | --- |
| **Colored strip** in the right margin | The topic color, including in passages without any marked term. |
| **Topic number** next to the passage | Clicking it opens the topic in the track on the left. An unclassified passage appears as `-1`, without a link. |
| **Marked terms** in the topic color | The [marking](11-topico-em-detalhe.md) of the characteristic documents, with each passage marked by the vocabulary of its topic. |

**The bar in the header** of each text shows its composition, with one slice per topic proportional to the number of passages. With the mouse over a slice, the percentage appears over it and the topic name, next to the bar.

**Gray passages** are the [documents excluded for lack of vocabulary](../04-estatisticas-lexicais.md), which were not included in the modeling. They appear without color and without a number, with the label *no vocabulary*. A text with all its passages excluded appears with only its number, because the header variables are taken from the first document of the text.

**Texts per page.** The app suggests the number from the mean size of the texts, with ten per page up to a thousand occurrences, five up to five thousand and one above that. The selector in the footer replaces the suggestion, and the **go to** field, next to the pagination, takes you to a text by its number.

**Search.** A text appears in the result if any of its passages contains the term, including a gray passage, and the page shows the whole text.

**Filter.** The icon next to the search opens a filter of four criteria, combined with each other and with the search.

- **Topics present.** With more than one topic checked, the text must have at least one document of each. The unclassified documents are also in the list.
- **Documents of the text.** A range of number of documents.
- **Diversity.** Only texts of a single topic or only texts with more than one topic.
- **Context variables.** Within a variable, one of the checked values is enough and, across variables, all must be met.

With the filter on, the icon shows a dot, and the top line reports the number of texts in the selection. The selection is stored per project.

**Download.** The download icon, at the top, exports the texts of the selection (search and filter), in corpus order, as HTML, Alceste/IRaMuTeQ, CSV or JSON. With no search or filter, the file contains the whole corpus (see [Document sets](12-exportacao.md#document-sets)).

The tab exists only in the app, because the results package does not include the corpus.
