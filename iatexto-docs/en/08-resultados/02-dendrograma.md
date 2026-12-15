---
label: "Dendrogram"
kicker: "Step 08 · Results"
keywords: "dendrogram hierarchical tree average linkage upgma cosine distance final pre-merge chd similarity splits χ²/T junction junction terms n-tf-idf"
---

The dendrogram shows the hierarchical proximity between the topics by **average linkage** (UPGMA) on the distance 1 − cosine between the centroids (the centered cosine described in [Step 06](../06-modelagem-de-topicos.md)). Each junction sits at the height of 1 − the mean similarity between the topics on the two sides, and the tooltip of the junction point shows both values.

## Final and pre-merge

Two buttons, above the tree, choose the tree displayed: **Final** shows the topics of the current model and **Pre-merge**, enabled only after a merge in [Step 07](../07-refinamento.md), shows the figure with the data and the labels of the initial model. In the pre-merge tree, the lines are gray and the bar of each topic takes the color of the final topic that gathered its documents.

The words of each junction are those with the highest mean TF-IDF in the documents of the grouped topics, the same criterion as N-TF-IDF.

## Click

Clicking the label, the bar or the point of a topic opens its documents. In the pre-merge tree, the click opens the documents of the initial topic, marked and sorted by the words of that topic (N-TF-IDF recomputed on its documents), each with the tag of the topic it is currently in. The subtitle indicates the topics the documents went to. "Unclassified" counts those that an exclusion after the merge removed from the topics.

## CHD tree

When the topics result from CHD, the **CHD · Similarity** buttons switch the tree. In the CHD tree, each step is a split, with the first at the top, and the point of each one shows the χ²/T between the resulting classes. Each χ²/T is computed on the submatrix of its split, so the values are not comparable as distances. Only the splits between retained classes appear and, after a merge that does not gather a whole branch, only the similarity tree is available.
