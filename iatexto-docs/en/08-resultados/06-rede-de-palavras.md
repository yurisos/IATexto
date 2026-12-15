---
label: "Word network"
kicker: "Step 08 · Results"
keywords: "word network corpus npmi jaccard co-occurrence semantic context window document sliding window top-n minimum count maximum count hub n-grams membership topic color unclassified graphite tab whole corpus bouma"
---

The corpus word network links the vocabulary terms by one of four metrics. Each network is created with the **+** next to the title, with the **metric** chosen at the top of the form, and becomes a numbered button, next to the title, with the number and the abbreviation of the metric ("1 · NPMI", "2 · Cooc", "3 · Sem", "4 · Jacc"). The tooltip of this button gives the metric, the window and the number of terms. The form of a new network starts from the settings of the network on screen. The rules of the numbered buttons, the gestures, the filters and the centralities are common to the three networks and are in [Networks: interaction and filters](07-redes-interacao-e-filtros.md).

## Form

| Parameter | Default | What it does |
| --- | --- | --- |
| Metric | chosen when creating | NPMI, Jaccard, co-occurrence or semantic. Cannot be changed after the network is created. |
| Context window | 5 (0 to 20) | The counting unit. At 0, it is the whole document, and from 1 (k) it is a sliding window of k + 1 terms. |
| Maximum terms | 200 (up to 1000) | Number of terms included in the network. |
| Minimum count | 3 | Minimum number of documents for the term to be included. |
| Maximum count | 0 (no limit) | Maximum number of documents, which excludes the terms present in almost all documents. |
| Maximum tree, complementary links, percentiles, communities | · | See [Networks: interaction and filters](07-redes-interacao-e-filtros.md). |
| Node scale, link width and contrast, node shape | · | Change only the drawing. |

The physics algorithm is chosen in the **Settings** panel of the network itself.

## Metrics

### Co-occurrence

The weight is defined by the number of **documents** in which the two terms appear within k terms of each other or, with the window at 0, in the same document. Each document is counted once, even if the pair repeats in it.

### NPMI

NPMI (Bouma, 2009) compares how many times two terms appear together with how many times they would appear if they were independent. The **context window** defines the counting unit, which is the same in the count of each term and in that of the pair.

- **Window 0.** Each document is a unit.
- **Window k ≥ 1.** A window of k + 1 terms runs through each document, one term at a time and without passing from one document to another, and each position is a unit. A document with up to k + 1 terms counts as a single window. Two terms are in the same window when they appear within k terms of each other, so a close pair appears in more windows than a distant pair.

NPMI ranges from −1 to 1. The value 1 indicates terms that only appear together, 0 indicates co-occurrence equal to that expected by chance, and negative values indicate terms that tend not to appear together. A pair that never co-occurs receives 0 and forms no link. For example, in 82,923 documents, a term present in 2,000 and another in 1,500 would coincide in about 36 documents by chance. If they appear together in 40, NPMI is 0.01, and if they appear together in 20, it is −0.07.

### Jaccard

The Jaccard index (Jaccard, 1901) is the proportion of the units with either of the two terms in which both appear together.

The index uses the same units and counts as NPMI and ranges from 0 to 1. Unlike NPMI, it does not discount chance, so every pair that co-occurs has J above 0, and it penalizes unequal frequencies. For example, a rare term that always appears together with a frequent term has a low J and a high NPMI. With the window at 0 and the document as a text segment, the result is the Jaccard index of the IRaMuTeQ similarity analysis.

### Semantic

The link strength is the centered cosine between the term vectors (see [Semantic similarity](../06-modelagem-de-topicos.md)), and the window is not used. In Doc2Vec, a term without a vector has no semantic link.

### Common counting rules

- The count is made on the **processed text**, after the removal of stopwords, lemmatization and the other procedures, so the distance is measured in the remaining terms and an n-gram occupies the position of its first word.
- A term repeated within the window is counted once, because the measure considers presence and not frequency.
- The value of a pair does not depend on the maximum number of terms.
- Every link shows on its card and in the export the three values counted in the text, that is, the co-occurrence (N), the NPMI and the Jaccard of the pair, with the network's window.
- **N-grams and the words that compose them.** In all four metrics, the pair formed by a term and another contained in it ("central" and "central bank") forms no link or bridge and is not considered in the measures, because these terms co-occur by construction. In Doc2Vec, in addition, the n-gram vector is the mean of the vectors of its words. The other links of the n-gram are kept, and partial overlap ("central bank" and "bank account") is still counted.

## Term color

With the color by **membership topic**, a term in the vocabulary of more than one topic takes the color of the topic in which it has the highest **raw N-TF-IDF**, that is, the mean TF-IDF in the documents of the topic, multiplied by the between-topic IDF when the model uses this weighting.

## Text panel and unclassified documents

Clicking a term or link opens the text panel, with one tab per membership topic. When the model has unclassified documents, the last tab, in graphite, is **Unclassified** and gathers the documents with the term that the model left without a topic. In this tab, the list follows the corpus order, without score, characteristic vocabulary or italic (N-Simi), underline (N-TF-IDF) and bold (χ²) marks. The variable row is kept whole, without association marks.

A term that belongs to no topic keeps the **Whole corpus** tab, with all the texts that contain it. The results package includes all the corpus networks.

## References

Bouma, G. (2009). Normalized (pointwise) mutual information in collocation
extraction. *Proceedings of the Biennial GSCL Conference 2009* (pp. 31-40).
Gunter Narr.

Jaccard, P. (1901). Étude comparative de la distribution florale dans une
portion des Alpes et du Jura. *Bulletin de la Société Vaudoise des Sciences
Naturelles*, 37, 547-579.
