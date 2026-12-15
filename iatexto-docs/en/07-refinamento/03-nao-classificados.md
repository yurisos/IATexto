---
label: "Unclassified"
kicker: "Step 07 · Refinement"
keywords: "unclassified"
---

The **Unclassified** tab makes it possible to classify into the topics of the current model the documents that the modeling left without a topic. The **restore** link undoes this reduction as long as there is no later merge or exclusion. The reduction of unclassified documents does not apply to CHD.

## Reducing unclassified documents

Each unclassified document is assigned to the topic with the closest centroid, provided that the cosine between them is greater than or equal to the **threshold**. The threshold ranges from 0 to 1 and is the same for all topics. The cosine ranges from −1 to 1, and 0 indicates neutral proximity (see [Semantic similarity](../06-modelagem-de-topicos.md)).

The histogram shows the cosine between each document and the closest topic and can be adjusted: clicking or dragging on the chart moves the threshold. The bars to the right of the line correspond to the documents that will be classified, and negative cosines fall in the first bar and cannot be classified. The line label gives the threshold (`cos ≥ 0.30`) and the percentage of classified documents that are less close to their own topic than this value. The threshold starts at the 20th percentile of these cosines. The download icon, next to the title, exports the image and the similarity of each document (see [Export](../08-resultados/12-exportacao.md)).

The classified document becomes part of the centroid and the vocabulary of the topic that receives it. On the semantic map, which results from another projection, it may appear far from the other documents of the topic.

While the reduction can be undone, the tab shows the threshold applied, the total of classified documents and how many each topic received. After a merge or exclusion, the topics are renumbered and only the count of unclassified documents remains.
