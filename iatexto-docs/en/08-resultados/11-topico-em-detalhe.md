---
label: "Topic in detail"
kicker: "Step 08 · Results"
keywords: "topic profile vocabulary associated variables f/F n/N n% n-tf-idf n-simi χ² significance union of the three lists double click characteristic documents representative texts inline marking mark highlight agreement bold italic underline representativeness score pivoted normalization sorting associated vocabulary chips term panel category specificities variable row topic word network local npmi jaccard co-occurrence semantic topic documents top-n shared settings word cloud wordcloud size n-tf-idf color agreement vector svg download fixed seed"
---

In the topic track, clicking a topic opens its tabs. **Profile** and **Documents** (titled Characteristic documents) start open, and Word network and Word cloud are opened through the **+**, like the overview tabs (see [Tabs](../08-resultados.md#tabs)). Documents always stays last. The open tabs are the same for all topics, so switching topics keeps the tab.

## Profile

The **Profile** tab shows what characterizes the topic, in three buttons next to the title, **Vocabulary**, **Associated variables** and **Underrepresented**. The second button only appears when the topic has some associated variable, and the third, when it has some underrepresented term or variable. The name follows IRaMuTeQ, which calls the first two lists the profile of a class.

### Vocabulary

The characteristic terms of the topic, with f/F, n/N, N-TF-IDF, N-Simi, χ² and significance, initially sorted by N-TF-IDF. The table is the **union** of the three lists of [Step 06](../06-modelagem-de-topicos.md), and a term included by one criterion appears even with no value in the others. For this reason, the number of rows can differ from "Terms per topic" of Step 06. Clicking a term opens the texts of the topic that contain it.

### Associated variables

The variables that χ² indicates as overrepresented in the topic, with n, N, n%, χ² and significance. The variable appears as in the Associations tab, in the format `*variable: value` or just `*variable` for a boolean variable. Clicking a row opens the texts of the topic with that variable. Variables have no frequency (f/F), N-TF-IDF or N-Simi, because they are attributes of the document and occur once per document.

### Underrepresented

The terms and variables with a **negative and significant** χ² in the topic, in a single table with term or variable, n, N, n%, **expected**, χ² and significance. A variable appears in bold and with the `*` of the Associations tab, and sorting by the first column separates the variables from the terms. When both types are present, the **All · Terms · Variables** buttons, next to the search, show only one group, and the sorting and the search apply within it. The download includes the whole table, in the order on screen. When switching topics, each table keeps its sorting, and this one also keeps the group.

The expected value is the n the topic would have with no association, computed as the N of the item multiplied by the proportion of the topic among the classified documents. There is no floor on n, so a frequent term that never appears in the topic (n = 0) is the strongest underrepresentation. The table starts with the most negative χ². Clicking a row opens the same panel as the topic cell in the Associations tab and, with n = 0, the topic tab is empty and the Whole corpus tab shows where the item appears.

### Common rules

The three tables have search, sorting by any column, a fixed header and a download icon. Vocabulary and Associated variables follow the same rule, with **a positive, significant association present in at least 2 documents of the topic** (see [Associations (χ²)](08-associacoes.md)). Non-significant associations appear only in the Associations (χ²) tab. F and N count the classified documents, for both terms and variables.

## Characteristic documents

The tab lists the documents of the topic, from most to least representative, with the characteristic vocabulary marked in the text. The tab and the text panels opened from the networks, charts and tables use the same screen, with the same search, pagination and marking. The ⚙ of the tab sets the number of documents displayed, which is the same as in the results package (see [Export](12-exportacao.md)). The download icon, next to the ⚙ and at the top of the topic panel, exports the documents on screen, with the search, as HTML, Alceste/IRaMuTeQ, CSV or JSON (see [Document sets](12-exportacao.md#document-sets)).

### Marking

Two controls stay fixed at the top of the list:

| Control | What it does |
| --- | --- |
| **Mark** | Turns each criterion on and off, with its typographic mark: **χ² in bold**, *similarity (N-Simi) in italics* and N-TF-IDF underlined. |
| **Highlight** | Colors the background by **agreement**, with a light shade for one mark and a strong shade for three. |

A criterion turned off in **Mark** also stops counting for the **Highlight** color.

In the panels opened from a **term** (texts with the term or texts of a link), the searched term gets an outline in the topic color when Highlight is on, dashed on links in which the other term is not close by. With Highlight off, the searched term gets a background.

The choice is one per project, applies to the tab and to the panels and is kept across sessions.

**Variable row.** Each text shows the variable values of the document, and those that χ² associated with the topic appear in bold. Only overrepresentation is marked.

### Associated vocabulary in the panels

The term and variable panels show in each tab the **Associated vocabulary**, with the button, the term strip and the filter described in [Time series](05-serie-temporal.md). The list gathers the terms overrepresented in the documents with the term or variable queried, compared with the other documents of the tab. In a topic tab, the comparison is made with the other documents of the topic and, in the Whole corpus tab, with the rest of the corpus, including the unclassified documents. For a variable, this last case corresponds to the specificity analysis of the variable, independent of the model. A document with no value in the variable is considered as not having the value. The test is the 2×2 χ², with the term present in at least 3 documents of the reference and 2 of the set. In the term panel, the term itself does not appear in the list. Clicking a term in the strip filters the documents by it, only in the tab in which it was chosen. The download icon at the end of the strip exports the whole list, with the underrepresented terms (see [Export](12-exportacao.md)). The strip does not exist in the results package.

### Document order

Every retained document receives a **representativeness score** in its topic, between 0 and 1. It is the same score in all text queries (texts of the topic, texts with a term, texts of a link and texts of a variable), so the term queried filters the documents but does not change the order.

Each criterion (N-TF-IDF, N-Simi and χ²) produces its score in three steps:

1. **Term weights.** The characteristic terms receive the weight assigned by the criterion, that is, the N-TF-IDF (already divided by the highest of the topic), the N-Simi (the cosine with the centroid) or the χ² divided by the highest χ² of the topic.
2. **Document affinity.** Product between the TF-IDF vector of the document and the weight vector.
3. **Length.** The division uses **pivoted normalization** (Singhal, Buckley & Mitra, 1996), with a slope of 0.3, intermediate between the cosine, which favors short documents, and the raw sum, which favors long ones.

The result of each criterion is divided by the highest value of the topic, and the final score is the **mean of the three**. A score of 1.000 is only reached by the document most representative by all three criteria at once. The scores are not comparable across topics, because the division by the highest value is made within each topic. The three columns per criterion appear next to the score.

An unclassified document receives no score, and the tabs of the unclassified documents and of the Whole corpus follow the corpus order.

## Word network

The topic word network links the terms of the documents of the topic, with the same metrics and the same form as the [corpus word network](06-rede-de-palavras.md), with the following differences.

- **The counting units are only the documents of the topic.** NPMI and Jaccard are local, so a term present in almost the whole topic stays close to 0 with all others. In a link between rare terms, the N of the link shows how many documents it rests on, and the minimum count excludes these terms.
- **Maximum terms.** The default is 50, up to 500.
- **The same network applies to all topics.** Switching topics keeps the network on screen, applied to the new topic.
- **All nodes have the topic color.**
- **Shared settings.** The network filters can be applied to all topics (see [Networks: interaction and filters](07-redes-interacao-e-filtros.md)).

The results package includes the topic networks for each exported topic.

## Word cloud

The cloud gathers the terms of the three lists of the topic. The size of each term is proportional to its **N-TF-IDF** in the topic, weighted by between-topic rarity when the option is on in [Step 06](../06-modelagem-de-topicos.md), and not to frequency. A term from the χ² list appears in the cloud and is only large if it also has a high N-TF-IDF. The color indicates the agreement among the three criteria (N-TF-IDF, N-Simi and χ²). The same criterion applies to the cloud of the node in the topic network.

### Image and data

The download icon in the header, next to the ⚙, exports the cloud as PNG, as it is on screen, or as SVG, with each term as text and the font embedded, editable in Inkscape or Illustrator. The layout of the words uses a fixed seed, so the file reproduces the cloud on screen. The data include all terms of the topic, with the N-TF-IDF, the number of criteria that agree and whether or not the term fit in the cloud (see [Export](12-exportacao.md)).

## References

Singhal, A., Buckley, C., & Mitra, M. (1996). Pivoted document length
normalization. *Proceedings of the 19th Annual International ACM SIGIR
Conference on Research and Development in Information Retrieval* (pp. 21-29).
https://doi.org/10.1145/243199.243206
