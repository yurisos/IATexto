---
label: "Semantic map"
kicker: "Step 08 · Results"
keywords: "semantic map umap 2d 3d documents topics terms variables points dot x circle projection cards create map tooltip click topic labels hide legend show double click compress extremes log median median absolute deviation"
---

The semantic map displays documents, topics, terms and variables in a reduced space, two-dimensional (2D) or three-dimensional (3D). The projection is done by UMAP on the vectors of [Step 05](../05-representacao-semantica.md), with documents and terms projected together.

| Shape | Element | Position |
| --- | --- | --- |
| Circle in the topic color | Document | From the projection |
| Smaller light-gray circle | Unclassified document | From the projection |
| Dark circle, sized by N | Term | From the projection |
| Numbered box | Topic | Mean of the positions of the documents of the topic |
| Red "x" | Variable | Mean of the positions of the classified documents with the variable |

Only the characteristic terms of some topic are displayed, as in [Correspondence Analysis](04-correspondencias.md). N, F and the forms of each term consider only the classified documents. The mean positions do not depend on the sample or on the map filters, and variables with fewer than 5 classified documents are not displayed.

## Creating maps

The **+** opens the form of a new map. Each map is a numbered button, next to the title, with the number and the dimension ("1 · 2D"), up to 8 per project. The ⚙ changes the map on screen, and the trash can deletes it. The form is the same as in Correspondence Analysis:

- **Map fit**: 2D or 3D and the compression of extremes.
- **Show**: the elements displayed. A new map starts with topics, terms and documents, and the unclassified documents are always displayed with the others.
- **Maximum (0 = all)**: the number of topics, terms and variables displayed, chosen by the highest number of classified documents. The default is 300 terms and all topics and variables, and the topic limit also applies to their documents. Each field appears only with the element checked in **Show**.
- **% documents per topic**: the proportion of the documents of each topic drawn on the map.
- **Variables**: with the option checked, the selection of the variables and values displayed.
- **Markers**: the scale and the opacity, with their own values for the documents. The unclassified ones have half the opacity of the others.

The labels of terms and variables follow the *Non-overlapping labels* rule of [Step 05](../05-representacao-semantica.md), alternating one term and one variable, from the highest N to the lowest.

## 2D or 3D

The form chooses between the plane (D1 × D2) and the space (D1 × D2 × D3). In 3D, dragging rotates the scene, and double-clicking on empty space returns to the initial camera. The plane and the space come from two distinct UMAP projections on the same vectors, which also differ from the reduction used in the clustering. Each one is computed once per project and reused by the other maps and by the preview of [Step 05](../05-representacao-semantica.md).

## Legend

The **Show** legend, on the map and in Correspondence Analysis, has one item per element type and, indented under **Topics**, the topics. A click hides or shows the item. **Topics** hides the boxes and collapses the list, but the documents remain visible. A topic in the list hides the box and the documents of that topic.

Double-clicking leaves only the item visible, among those of the same level, and another double click shows them all. What was hidden is not saved, and the chart comes back complete when reopened. Hiding or showing items does not change the framing.

## Tooltips and click

A click on the points of the semantic map and of Correspondence Analysis displays details.

| Point | Tooltip | Click |
| --- | --- | --- |
| Document | topic, beginning of the text and variables, with the variables associated with the topic in bold | the whole document, marked |
| Topic | the same as the topic node of the topic network: N, characteristic terms with the mark of each criterion and associated variables | the characteristic documents of the topic |
| Term | N (documents), F (occurrences), the forms and, in CA, the contribution to each axis displayed, always among the classified documents | the documents with the term, from the general Corpus |
| Variable | N | the documents with the variable, from the general Corpus |

Proximity on the map is approximate. The list of nearest terms, computed with the similarity between the original vectors, is found in the preview of [Step 05](../05-representacao-semantica.md).

In the results package, terms and variables have only the tooltip, because the package does not include the corpus. Each map is exported as it was generated, and the ⚙ changes only the appearance. The preview of Step 05 is exploratory and is not included in the package (see [Export](12-exportacao.md)).

## Topic labels

On the semantic map and in Correspondence Analysis, each topic is marked by a white box with its number. When two boxes would overlap, they are moved apart, and the one that left its place gets a thin line to the center of its topic. The separation is redone at each zoom or rotation, and the exported image reproduces the screen.

## Compress extremes (log)

The option is off by default and also exists in Correspondence Analysis and in the preview of Step 05. On each axis, the coordinate *x* is replaced by sign(*x* − *m*) · log(1 + |*x* − *m*| / *d*), where *m* is the median and *d* the median absolute deviation of the coordinates of that axis. On the semantic map of the results, *m* and *d* are computed with all documents and applied to all layers. The transformation is monotonic, so the order of the points on each axis is preserved and only the distances are rescaled, bringing the peripheral points closer to the densest region. The computation does not change, and axes, inertia and contributions remain the same.
