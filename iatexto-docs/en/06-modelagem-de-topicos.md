---
label: "06 · Topic modeling"
kicker: "Step 06"
keywords: "hdbscan clustering min_cluster_size min_samples leaf_size eom leaf number of topics unclassified outliers noise supervised bertopic top n words per topic top_n_words weight by between-topic rarity between-topic idf n-tf-idf n-simi top2vec χ² chi-square characteristic words centroid semantic proximity centered cosine labels by chd reinert descending hierarchical classification iramuteq classes mincl minimum class size heterogeneity ratinaud topic numbering"
---

Groups the documents into categories from the vectors of [Step 05](05-representacao-semantica.md) and extracts the characteristic vocabulary of each topic. The method is set in **Clustering method**:

- **HDBSCAN** (*Hierarchical Density-Based Spatial Clustering of Applications with Noise*, default; Campello, Moulavi & Sander, 2013; McInnes, Healy & Astels, 2017): identifies dense regions of documents close to each other in the semantic space reduced by UMAP. The algorithm builds a hierarchy of clusters, from the densest to the least dense, and selects in it the groups that form the topics. The documents outside these groups remain unclassified.
- **CHD** (Descending Hierarchical Classification): reproduces the algorithm of the Reinert method as implemented in IRaMuTeQ.
- **Supervised**: each value of a topic-type variable ([Step 01](01-banco-de-dados.md)) defines the documents grouped in the same topic.

In all three methods, the characteristic vocabulary is extracted in the same way. The topics are numbered from 1 to K.

## HDBSCAN

The number of topics is not fixed, and the granularity of the results depends mainly on the **minimum topic size**, whose initial value is 1% of the documents. Smaller values tend to generate more topics and fewer unclassified documents, while larger values generate fewer topics and more unclassified documents.

| Parameter | What it does |
| --- | --- |
| `min_samples` | How many close neighbors a document needs to enter the core of a dense region. Larger values tend to produce more unclassified documents. Default 3. |
| Selection criterion | Defines how the topics are chosen in the hierarchy. EOM (*excess of mass*, default) selects the most stable groups, which favors larger topics. Leaf selects the leaves of the hierarchy, that is, the finest groups, and produces more topics, smaller and closer in size. |
| `leaf_size` | Points per node of the neighbor search tree. Default 15. Can change the topic of some documents. |

## Characteristic vocabulary

| List | Criterion |
| --- | --- |
| **N-TF-IDF** | Mean TF-IDF of the term in the documents of the topic, divided by the highest value in the topic. |
| **N-Simi** | Cosine similarity between the term vector and the topic centroid (Angelov, 2020). The terms present in more than 10% of the documents of the topic have priority, and the list is completed by those present in more than 5%, then 1%, and finally in at least 2 documents. |
| **χ²** | Overrepresentation of the term in the topic (Reinert, 1983); see [Associations (χ²)](08-resultados/08-associacoes.md). |

In all three lists, only the terms present in at least 2 documents of the topic are included.

| Parameter | What it does |
| --- | --- |
| Terms per topic (N-TF-IDF and N-Simi) | Maximum number of terms in the N-TF-IDF and N-Simi lists. Default 10. |
| Terms per topic (χ²) | Maximum number of terms in the χ² list of each topic. Default 100. |
| Weight by between-topic rarity | Multiplies N-TF-IDF by the between-topic IDF of BERTopic's C-TF-IDF (Grootendorst, 2022), which reduces the weight of the most frequent terms across the topics. Off by default. |

### Semantic similarity

N-Simi and other computations based on the similarity of document, term and topic vectors use the cosine between the centered original vectors, and not those reduced by UMAP. The document vectors and the centroids are centered on the mean of the documents, and the term vectors, on the mean of the terms. The cosine ranges from −1 to 1, and 0 is neutral. The topic centroid is the mean of the vectors of its documents.

### Automatic labels

The automatic label of each topic gathers the first seven terms of one of the three lists (default: N-TF-IDF). The **Labels by** selector switches the list without redoing the modeling; labels edited in Step 07 and masks take precedence over it.

## CHD (Reinert method)

Descending Hierarchical Classification (Reinert, 1983, 1990) follows the algorithm of IRaMuTeQ 0.8 alpha 7 (Ratinaud, 2014). The document × term matrix records the presence and absence of the terms from [Step 03](03-pre-processamento.md) with at least 3 occurrences in the corpus. Each partition splits a class in two, following three steps:

1. the documents of the class are ordered by their coordinate on the first factor of a Correspondence Analysis of the class matrix, and the cut chosen is the one that produces the highest χ² of the table that crosses the two groups with the terms;
2. the documents switch groups, one by one, as long as the switch increases the χ² value;
3. the terms significantly underrepresented in each group are no longer considered in the subsequent splits of that group.

When a class is split, only the terms present in more than three of its documents are considered. At the end, a terminal class below the minimum size is merged into its parent class when the parent reaches the minimum and none of its other descendants was kept. Otherwise, its documents remain unclassified.

| Parameter | What it does |
| --- | --- |
| Number of terminal classes | Default 10. The final number of topics is usually smaller. |
| Minimum class size | Automatic: total documents of [Step 02](02-unidade-de-analise.md) divided by the number of terminal classes, as in IRaMuTeQ. |
| Next split | Size (default): always splits the largest class. Heterogeneity: splits the one with the most heterogeneous vocabulary (Ratinaud, 2018). |

With CHD, the dendrogram can show the tree of splits, and the reduction of unclassified documents ([Step 07](07-refinamento.md)) does not apply.

## References

Angelov, D. (2020). *Top2Vec: Distributed representations of topics*
(arXiv:2008.09470). arXiv. https://doi.org/10.48550/arXiv.2008.09470

Campello, R. J. G. B., Moulavi, D., & Sander, J. (2013). Density-based
clustering based on hierarchical density estimates. In J. Pei, V. S. Tseng,
L. Cao, H. Motoda, & G. Xu (Eds.), *Advances in knowledge discovery and data
mining* (pp. 160-172). Springer. https://doi.org/10.1007/978-3-642-37456-2_14

Grootendorst, M. (2022). *BERTopic: Neural topic modeling with a class-based
TF-IDF procedure* (arXiv:2203.05794). arXiv.
https://doi.org/10.48550/arXiv.2203.05794

McInnes, L., Healy, J., & Astels, S. (2017). HDBSCAN: Hierarchical density
based clustering. *Journal of Open Source Software*, 2(11), 205.
https://doi.org/10.21105/joss.00205

Ratinaud, P. (2014). *IRAMUTEQ: Interface de R pour les Analyses
Multidimensionnelles de Textes et de Questionnaires* [Software].
http://www.iramuteq.org

Ratinaud, P. (2018). Amélioration de la précision et de la vitesse de
l'algorithme de classification de la méthode Reinert dans IRaMuTeQ. In D. F.
Iezzi, L. Celardo, & M. Misuraca (Eds.), *JADT' 18: Proceedings of the 14th
International Conference on Statistical Analysis of Textual Data* (Vol. 1,
pp. 616-625). UniversItalia.

Reinert, M. (1983). Une méthode de classification descendante hiérarchique:
Application à l'analyse lexicale par contexte. *Cahiers de l'Analyse des
Données*, 8(2), 187-198.

Reinert, M. (1990). Alceste, une méthodologie d'analyse des données
textuelles et une application: Aurelia de Gérard de Nerval. *Bulletin de
Méthodologie Sociologique*, 26(1), 24-54.
https://doi.org/10.1177/075910639002600103
