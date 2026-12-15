---
label: "Coherence and diversity"
kicker: "Step 06"
keywords: "topic coherence c_v c_npmi c_uci u_mass gensim top n terms context window evaluated vocabulary all matrix curve by n diversity td irbo rbo octis external topics import iramuteq chisqtable lda coverage classified share export vocabularies c-tf-idf evaluation sheet"
---

**Coherence** measures how much the terms of each topic appear together in the corpus.
**Diversity** measures how much the term lists of the topics differ from each other. The evaluation is done in the **Evaluation** tab, in two subtabs: **Matrix** and **Curve by N**. The same tab exists in Step 08, for the final model.

## Form

| Selector | What it sets |
| --- | --- |
| Evaluated vocabulary | N-TF-IDF, N-Simi, χ², external vocabularies or all. |
| Coherence metric | C_V (default), C_NPMI, C_UCI, U_MASS or all. |
| Terms per topic | Number of terms of each topic evaluated. Default 5. |
| Context window | Size of the term neighborhood used to evaluate co-occurrences. Metric default. |

Each round evaluates one combination of vocabulary and metric; with "All", it goes through several combinations.

## Metrics

The metrics follow the formulation of Röder, Both and Hinneburg (2015), implemented in gensim (Řehůřek & Sojka, 2010):

- **C_V**: sliding window of 110 terms, normalized mutual information and cosine similarity.
- **C_NPMI** and **C_UCI**: co-occurrence in a window of 10 terms; they can have negative values.
- **U_MASS**: co-occurrence in the whole document.

Values of different metrics are not comparable. The reference corpus is the preprocessed corpus itself.

## Matrix

Each round fills one cell of the vocabulary × metric matrix. The score is the mean of the evaluations of all topics. In each column, the best result appears in bold, and the intensity of the background indicates the fraction of the score relative to the highest value. An asterisk indicates that the evaluation used fewer terms than requested because at least one topic did not have enough terms.

Diversity has two measures:

- **TD** (Dieng, Ruiz & Blei, 2020): proportion of distinct terms among the first N of all topics, from 0 to 1, with N equal to **Terms per topic**.
- **IRBO** (Bianchi, Terragni & Hovy, 2021): 1 minus the mean overlap between the lists of each pair of topics, with more weight on the first terms, from 0 to 1.

## Curve by N

Evaluates the vocabularies at several values of N (terms per topic): from 3 to 10 (default), the series 5 · 10 · 15 · 20, used by Lau and Baldwin (2016), who recommend computing coherence at several values of N and taking the mean, and which requires 20 terms per topic in the modeling, or individual values. The chart shows coherence or diversity, and the table includes the mean over the N common to all rows. Each context window stores the data on its own points.

## External topics

Topics generated outside the app on the same database (the IRaMuTeQ classes, for example) can be imported through the **⋯** menu as one more evaluated vocabulary.

| Format | File |
| --- | --- |
| IRaMuTeQ | `chisqtable.csv` from the CHD, with the forms with χ² above 3.84. |
| Column CSV | One column per topic, with the name in the header. |
| Row CSV | Topic, term and, optionally, weight. |
| TXT | One topic per line, terms separated by comma, semicolon or space. |

The imported terms go through the preprocessing of the project. Those that become stopwords, do not occur in the corpus or have more than one word are not considered in the computation. **Coverage** reports the fraction of the terms used. The optional field **Classified share (%)** records the percentage of documents classified by the other program and goes into the report.

## Exporting

The download icon downloads the matrix or the curve, with an evaluation sheet (model, metrics, N, window, reference corpus and version), which is also recorded in the methodological report. The topic vocabularies can be downloaded as CSV, in the format accepted by the import of external topics.

## When the evaluation starts over

- Changing the number of terms or the window resets the matrix.
- Rerunning the modeling deletes the matrix and the curve, but the external vocabularies remain.
- After refinement (Step 07), the evaluation of the initial model becomes outdated, and the evaluation of the final model can be done in Step 08.

## References

Bianchi, F., Terragni, S., & Hovy, D. (2021). Pre-training is a hot topic: Contextualized document embeddings improve topic coherence. *Proceedings of the 59th Annual Meeting of the Association for Computational Linguistics and the 11th International Joint Conference on Natural Language Processing (Volume 2: Short Papers)* (pp. 759-766). Association for Computational Linguistics.

Dieng, A. B., Ruiz, F. J. R., & Blei, D. M. (2020). Topic modeling in embedding spaces. *Transactions of the Association for Computational Linguistics*, 8, 439-453. https://doi.org/10.1162/tacl_a_00325

Lau, J. H., & Baldwin, T. (2016). The sensitivity of topic coherence evaluation to topic cardinality. *Proceedings of the 2016 Conference of the North American Chapter of the Association for Computational Linguistics: Human Language Technologies* (pp. 483-487). Association for Computational Linguistics.

Řehůřek, R., & Sojka, P. (2010). Software framework for topic modelling with large corpora. *Proceedings of the LREC 2010 Workshop on New Challenges for NLP Frameworks* (pp. 45-50). ELRA.

Röder, M., Both, A., & Hinneburg, A. (2015). Exploring the space of topic coherence measures. *Proceedings of the Eighth ACM International Conference on Web Search and Data Mining* (pp. 399-408). https://doi.org/10.1145/2684822.2685324
