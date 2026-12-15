---
label: "Associations (χ²)"
kicker: "Step 08 · Results"
keywords: "associations chi-square chi2 χ² significance p-value overrepresentation underrepresentation contingency 2×2 table classified corpus unclassified floors documents specificity representativeness terms categories variables"
---

The **Associations (χ²)** tab presents, in a paginated and searchable table, all the associations tested between topics and terms or variables. The same test defines the χ² vocabulary of each topic, the associated variables, the bold marking in the texts and the links between topic and term and between topic and variable in the topic network.

## The test

For each topic × term or topic × variable pair, χ² compares the **observed** frequency in a 2×2 contingency table (documents of the topic and of the other topics, with and without the term) with the **expected** frequency if the term were distributed by chance. The sign indicates the direction, with **positive** values for overrepresentation in the topic and **negative** values for underrepresentation. Significance is marked as *** p < 0.001 · ** p < 0.01 · * p < 0.05.

χ² measures **specificity**, that is, how much the distribution of the term in the topic departs from what is expected by chance, and not the number of documents of the topic in which the term appears.

**Basis.** The topic is compared with the other **classified** documents, and not with the whole corpus. Likewise, in IRaMuTeQ, the class is compared with the other text segments retained in the classification. Unclassified documents are left out of the contingency table and have no χ² vocabulary or associated variables. For this reason, excluding a topic or reducing the unclassified documents in [Step 07](../07-refinamento.md) changes the basis and the scores of the remaining topics.

**Floors.**

- **Test.** Every term or variable present in at least **3 classified documents** is tested, and the others do not appear in the table.
- **χ² vocabulary of the topic.** Gathers the **overrepresented** terms, significant and present in at least **2 documents of the topic itself**, from the highest χ² to the lowest, up to the **Terms per topic (χ²)** limit of [Step 06](../06-modelagem-de-topicos.md).
- **Associated variables.** Follow the same rules, and underrepresentation has no floor in the topic.

Terms that are not part of the χ² vocabulary are still evaluated by the other two criteria and, if they are relevant by N-TF-IDF or N-Simi, appear in the topic Profile with no value in the χ² column.

## The table

The table presents all associations tested, positive and negative, significant or not, without the limit of terms per topic. Significant values appear in bold, in dark blue for overrepresentation and in red for underrepresentation, both in the scores and in the contingency, and the other values are in black. Variables appear in bold, to distinguish them from terms.

Clicking a cell opens the texts of that topic with the term or the variable, with the direction and significance of the χ² at the top, and the panel shows only that topic and the Whole corpus. Clicking the term opens the Whole corpus.

The table is exported as a spreadsheet and as CSV in the results package (`chi2` and `contingency`, see [Export](12-exportacao.md)).
