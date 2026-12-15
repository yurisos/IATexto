---
label: "Topic network"
kicker: "Step 08 · Results"
keywords: "topic network enriched graph topics terms categories variables χ² similarity between topics links raw scaled cloud in the node cloud contrast communities cards physics filters term color"
---

The topic network holds, in a single graph, the topics, their characteristic terms and the variables associated with each one. The links between topics indicate the similarity between the centroids (the centered cosine described in [Step 06](../06-modelagem-de-topicos.md)), the links between topic and term indicate N-TF-IDF, N-Simi and χ², and the links between topic and variable indicate the χ² of the association.

## Creating and configuring

Topic networks are created with the **+** next to the title and follow the rules of the numbered buttons described in [Networks: interaction and filters](07-redes-interacao-e-filtros.md). The button of each network shows only the number, and its tooltip summarizes the settings. Each network has its own physics and filters and is not saved to disk, so, when reopened, it is recomputed with the current positions, freeze and zoom.

| Parameter | Default | What it does |
| --- | --- | --- |
| Terms per topic | 10 (0 to 50) | Number of terms of each topic included as nodes, chosen by the sum of N-TF-IDF, N-Simi and χ². |
| Variables per topic | 5 (0 to 50) | Number of associated variables included as nodes, with "Variables" on. The choice of variables and values is the same as in [Correspondence Analysis](04-correspondencias.md). |
| Minimum count | topics 5, terms 3, variables 3 | Minimum number of documents for the node to be included. |
| Percentiles | base cut 0, complementary 80 | See [Networks: interaction and filters](07-redes-interacao-e-filtros.md). |
| Maximum tree | on | Reduces the links between topics to the maximum spanning tree. |
| Complementary links | off | Bring back, after the tree, the pairs above the percentile. |
| Community detection | off | Groups the nodes by the same methods as the word networks. |
| Topic node shape | · | In the cloud shape, the node displays from 5 to 30 terms (default 10). |
| Cloud contrast | 0.4 (0 to 1) | Weight of N-TF-IDF in the size of the terms of the node cloud. At 0, the size does not depend on the score, and the term only shrinks when space runs out. At 1, the size is proportional to the score. |

The tooltip of the topic node presents the characteristic vocabulary and the **associated variables**, in separate blocks. This list includes all variables significant in χ², not only those drawn, since the limit of variables per topic restricts only the nodes.

## Color of a term linked to several topics

A term linked to more than one topic takes the color of the topic in which it has the highest **raw N-TF-IDF**, that is, the mean TF-IDF in the documents of the topic, multiplied by the between-topic IDF when the model uses this weighting.

## Link values

| Link | Value in the tooltip and on the card | Thickness |
| --- | --- | --- |
| Between topics | Similarity between the centroids (cosine from −1 to 1, of which only positive values form links). | Similarity divided by the highest one in the network's percentile cut. Changes with the percentile, while the similarity stays the same. |
| Topic and term | Score, the mean of the three criteria, each divided by the highest value of the topic. The card lists the criteria, and N-Simi and χ² appear as **raw \| scaled**. | Score. |
| Topic and variable | χ² of the association. The card shows **raw \| scaled**, where scaled is the χ² divided by the highest variable χ² of the topic. | Scaled χ². |

With the **Labels on links** option, the value also appears in the drawing, on the links between topics and between topic and term. The dashed links between topic and variable do not get this label, and their thickness indicates the relative strength.

Centralities and communities use the raw value, and the maximum tree is the same with both. The bridges of "Keep the network connected" show only the raw value.

In the exports, `weight` is the drawing weight, and `raw_weight` and `scaled_weight` are the original value and the one divided by the highest, which are blank in the links between topic and term, whose weight sums the criteria.

## Export

The results package includes each topic network in a file and, in the networks that draw the topic as a cloud, the node clouds (see [Export](12-exportacao.md)).
