---
label: "Merge"
kicker: "Step 07 · Refinement"
keywords: "merge"
---

The **Merge** tab joins initial topics into categories, through the dendrogram or by manual selection (**Dendrogram** and **Selection** buttons, at the top of the tab). The merge is applied once per modeling, and **undo merge** restores the previous model.

## Merging through the dendrogram

The cut distance and the number of topics define the same cut. Clicking or dragging the cursor on the tree moves the cut.

The tree joins the topics by average linkage (UPGMA) on the distance 1 − cosine between the centroids. The height of each junction is 1 − the mean similarity between the topics on the two sides, from 0 (identical) to 2 (opposite), with 1 neutral. The junctions below the cut take the color the merged topic will have in Step 08.

With CHD, the tree represents the order of the hierarchical splits, and the cut point undoes the most recent split.

If any mask has topic labels, the merge transfers them to the pre-merge scope, after confirmation.

## Merging by selection

The topic list shows number, label, three terms and size. Clicking a topic adds it to the active group or removes it, while **+** creates another group. Each row also indicates the nearest neighbor in the dendrogram, which can be added with a click. Each group needs at least two topics, and the field of each group sets the label of the merged topic. **Apply** merges all groups at once.

## Labels before and after the merge

The merged topics receive new numbering and labels. After the merge, this tab edits the labels of the initial model, displayed in the pre-merge dendrogram of Step 08, and indicates which topic each initial topic was included in (`→ 4`).
