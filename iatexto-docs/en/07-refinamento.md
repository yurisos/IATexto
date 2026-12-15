---
label: "07 · Refinement"
kicker: "Step 07"
keywords: "merge merge topics unclassified outliers reduce classify reassign labels rename exclude exclusion dendrogram pre-merge cut selection masks variable mask vocabulary mask history undo restore threshold cosine chd tree"
---
Adjusts the topic solution in four tabs: [Topics](07-refinamento/01-topicos.md), [Merge](07-refinamento/02-fusao.md) and [Unclassified](07-refinamento/03-nao-classificados.md), which change the model, and [Masks](07-refinamento/04-mascaras.md), which changes only the labels displayed.

| Operation | What it does | Reversible? |
| --- | --- | --- |
| Labels | Renames topics in all visualizations and in the report. | Yes |
| Exclusion | Removes topics from the model, and their documents become unclassified. | Yes, as long as no merge or reduction of unclassified documents comes after. |
| Merge | Joins topics through the dendrogram or by selection. | Yes. Undoing the merge also undoes the later operations. |
| Reduction of unclassified documents | Assigns each unclassified document to the topic with the closest centroid, provided that the cosine meets the threshold set. | Yes, as long as no merge or exclusion comes after. Does not apply to CHD. |

> The merge and the reduction of unclassified documents are applied once per modeling.

## Operation history

The order of the operations changes the result. For example, documents classified before the merge are included in the merged topics. The right panel lists the operations applied, in the order in which they occurred. Edits not yet applied are kept when switching tabs. When an operation renumbers the topics, the edits made under the previous numbering are discarded, with a warning, because they would come to refer to other topics.
