---
label: "Networks: interaction and filters"
kicker: "Step 08 · Results"
keywords: "networks cards trash can percentiles base cut complementary maximum tree kruskal bridges keep the network connected components size thickness communities louvain leiden greedy modularity resolution link contrast menus filters settings export fit to screen freeze positions select ctrl shift ellipse card tooltip search node proportional opacity score cut hide isolated nodes minimum weight rearrange shared settings community names remembered positions centrality degree strength degree-strength closeness betweenness eigenvector raw scaled"
---

This page describes the rules common to the three networks, the [topic network](01-rede-de-topicos.md), the [corpus word network](06-rede-de-palavras.md) and the [topic word network](11-topico-em-detalhe.md). The viewer of the results package follows the same interaction rules.

## Networks in numbered buttons

Each network created with the **+** becomes a numbered button next to the title.

- **The number identifies the network** and does not change when another network is deleted, nor is it reused. When all networks on the screen are deleted, the numbering starts again from 1.
- **The ⚙ configures the network on screen.**
- **The trash can, after the +, deletes the network on screen**, after confirmation, with its settings, positions, community names, filters and saved result. The network to the left becomes the network on screen.
- **Up to 8 networks** on each screen. At the limit, the + is disabled.
- **The last three networks viewed stay open**, and switching between them is immediate. The others come back with the positions, freeze and zoom they were left with.
- **Networks are kept after a new model.** The list remains, and each network is recomputed the first time it is opened.

## Building the graph

**Percentiles.** Only pairs with a **positive** weight (similarity, co-occurrence, NPMI or Jaccard above 0) can form links. Among them, the **base cut** (default 0) defines the pairs included in the graph, and the **complementary** ones (default 80) bring back, after the maximum tree, the 20% strongest pairs. With the maximum tree on, the tree drawn is the same with any base cut that keeps the graph connected, but the cut changes the centralities measured on the graph of the cut. With the tree off, the base cut controls the density of the network.

**Maximum tree.** The maximum-weight spanning tree is computed by Kruskal's algorithm (1956). With distinct weights, it is unique and, in ties, the algorithm decides by the order of the links in the graph, deterministically.

**Keep the network connected.** Since only positive pairs form links, the network can be split into components even with the percentile at 0. The option is unchecked by default, and the header reports "N components". When checked, it links each pair of components by the strongest link between them, searched outside the cut (the **bridges**), and the header then reports "N bridges". Exactly as many bridges as the number of components minus one are included, with or without the maximum tree. With the cut at 0, every bridge is negative. A bridge has the color and thickness of the other links of the same type, and only the negative bridge stands out, with long dashes. Bridges change neither the cut, nor the tree, nor the complementary links. In the measures on the drawn network, which are the default, a positive bridge is treated like any drawn link, and a negative one is never considered. In co-occurrence, NPMI and Jaccard, only a pair that co-occurs at least once can form a bridge, so a group with no co-occurrence with the others stays separate and the header shows both numbers ("1 bridge · 2 components"). In the semantic network, a term without a vector gets no bridge.

**Size and thickness.** Nodes and links are scaled **by type** (topic, term and variable, and topic↔topic, topic↔term and topic↔variable) by the fraction of the highest value of the type, with size = minimum + fraction × (maximum − minimum). With minimum equal to maximum, all are the same. In the dot and the circle, the radius is linear in the fraction, and the topic cloud follows the square root. The negative bridge uses the same scale by absolute value, with a floor for the dashes.

**Link contrast** (0 to 1) changes only the drawing. Links in the color of a topic or community are lightened toward white in the proportion 1 − contrast, and at 1 the link has the pure color. By default, the contrast is automatic and follows the density of the drawn network. It is 0.85 in a network with a mean degree of up to 2, like the maximum tree, and decreases by 0.12 each time the mean degree doubles, down to a minimum of 0.45. The link width is also automatic, proportional to the typical node size and thinner in denser networks. A typed value replaces the automatic one, and **reset** restores it. The fixed grays (topic–topic, topic–variable and the links of the corpus network without communities) lighten below the default and darken above it, down to half the lightness at 1.

## Communities

The three networks use the same methods on the weighted graph (in the topic network, by the raw similarity), with the same random seed (42):

| Method | How it groups |
| --- | --- |
| Louvain (default) | Maximizes modularity in two repeated phases, which move each node to the neighboring community that increases it the most and aggregate each community into a single node (Blondel et al., 2008). |
| Leiden | Adds to Louvain a refinement phase that guarantees connected communities (Traag, Waltman & van Eck, 2019). |
| Greedy Modularity | Agglomerative merging that starts from one node per community and joins, at each step, the pair that most increases modularity (Clauset, Newman & Moore, 2004). It is deterministic. |

Modularity compares the weight of the internal links of each community with that expected in a random graph with the same strength distribution. The **resolution** γ (from 0.1 to 5, default 1) weights this expected value. Above 1, the partition favors smaller and more numerous communities and, below 1, larger and fewer communities (Reichardt & Bornholdt, 2006).

The network header shows the **modularity** Q of the partition (Newman & Girvan, 2004; Newman, 2006), always measured with γ = 1, which is the fraction of the link weight within the communities minus the fraction expected in a random graph with the same strengths. Q is measured on the graph in which the communities were searched, which gathers all positive links or only the drawn network, depending on the option.

## Menus

| Where | Menu | What it has |
| --- | --- | --- |
| Left side | **Filters** | Search and selection of nodes and cropping of what is displayed, without redoing the computation. The trash can next to the title restores the default. |
| Right side | **Settings** | **View**, with freeze positions and labels on links, and **Physics**, with the visualization mode (ForceAtlas2, BarnesHut, Repulsion) and its parameters. |
| ↙ corner | **Fit to screen** | Frames the whole network. |

The two side menus can be open at the same time and reduce the network area. The width of each one changes by dragging its border, and dragging past the minimum or double-clicking the border closes the menu. The chosen width applies to the three networks. The image and the data are exported through the download icon in the header, next to the ⚙ (see [Export](12-exportacao.md)).

The **settings form** (⚙ in the header) defines the network and recomputes it, **Settings** defines how it is drawn and **Filters** defines what of it is displayed.

**Freeze positions** turns the simulation off, and changing any physics parameter turns it back on. The freeze is saved with the network drawing.

## Selection and click

**A single click on a node opens the text panel, and a double click opens the card.** Neither changes the selection or moves the camera. The single click waits for the double-click interval before being applied, and the node tooltip collapses when the panel opens.

**Selecting a node highlights the network in three levels.** The direct neighborhood stays as it is, the second neighborhood becomes lighter and the other nodes become transparent. The nodes stay where they were, and the physics rearranges nothing.

**Selection uses Ctrl** (Cmd on Mac). **Ctrl + click** on a node adds the node to the selection or removes it, without opening the panel, and **Ctrl + drag**, from any point, draws an ellipse that, on release, adds to the selection the nodes with their center inside it and frames the set. **Shift + drag** draws the same ellipse, and Shift-clicking has no effect. The search also selects nodes, through the boxes of the list, and each selected node includes its direct neighborhood in the highlight.

The cursor indicates the effect of Ctrl, with a cross on the background, an arrow with **+** over a node outside the selection and an arrow with **−** over a selected node. Selected nodes have their label in bold and, in the circle and the cloud, a thin outline. With Ctrl pressed, the node under the cursor shows a **halo** in its shape, in the highlight color if it is going to be added and in gray if it is going to be removed, and, while the ellipse is being drawn, the nodes that will be added appear with the halo.

**Clicking the background** or pressing **Esc** undoes the interaction in two steps. The first closes the open card and, with **Esc**, also the side menus, which clicking the background keeps open. The second undoes the selection and restores the previous view, provided the view has not been changed since (wheel, drag or fit to screen). Dragging does not count as a click, even a short drag.

**Tooltip and card.** The tooltip shows the type, the label, the counts and the community of the node (by its current name) and, on a topic node, the characteristic vocabulary and the associated variables. The **centralities** appear only on the card.

### Mouse gestures

| Gesture | Effect |
| --- | --- |
| Left-drag from the background | Moves the view. |
| Right-drag (or middle-drag), at any point | Moves the view, even from a node, without moving the node. |
| Left-drag on a node | Moves the node. |
| Click on a node | Opens the text panel. |
| Double click on a node | Opens the card. |
| Ctrl + click on a node | Adds the node to the selection or removes it. |
| Ctrl (or Shift) + drag | **Area selection**, with an ellipse that adds to the selection the nodes inside it. An ellipse with no nodes changes nothing, and **Esc** cancels the gesture. Nodes dimmed by the highlight or by the filters are not included. |
| Left double click on the background | Fits to screen what is drawn, like the ↙ icon, or frames the highlight when there is a selection. |
| Right double click on the background | Hides or shows all nodes. |
| Wheel | Zoom. |

The ellipse is inscribed in the drag rectangle, so the starting point is a corner and a node at that point is left out. It follows the network if the area changes size or if the wheel zooms during the gesture.

## Display filters

The left panel crops the assembled network in two sections, **Nodes** and **Links**. No filter changes the data, and turning it off restores the whole drawing. While any filter is on, the panel icon shows a dot.

**Nodes**

| Filter | What it does |
| --- | --- |
| Search | Finds nodes by label, ignoring accents and case. Each result has a box that highlights it and, in the topic network, the row indicates whether it is a topic, term or variable. Highlighted nodes stay in the list, with or without a search. |
| Communities | Turns each detected community on and off and lets you name it. Nodes without a community are not hidden by this filter. |
| Proportional opacity | The opacity of each node and its links follows the centrality. **Intensity** sets the contrast. At 0, all nodes are opaque and, at 1, the least central one almost disappears. |
| Score cut | Hides the nodes below the cut in the chosen measure (0 to 1). |
| Hide isolated nodes | Hides the nodes left isolated after the other filters. On by default. |

The centrality measure is chosen once and applies to the two filters that use it. A node without this measure, such as terms and variables in the topic network, receives the mean of the neighbors that have it.

**Community names.** Each community receives an automatic label, formed by the numbers of the topics it gathers, in order (`1.2.6.8`), in the topic network, and by the first three letters of each term (`dru.fam.vic`) in the word networks. The terms are ordered by the **centrality** chosen in the filter, from highest to lowest, and the label has at most ten parts, with an ellipsis when there are more. Clicking the name opens the edit field, and the typed name replaces the automatic one and is stored per project and per network. The button next to it, or clearing the field, restores the automatic one. The **number** stays on the left and corresponds to the `community` column of the files.

The name given and the hidden state of a community apply to the community with **exactly the same members**, and not to the number. If the network is redone and the community only changes number, the name follows it, but if it gains or loses a node, it goes back to the automatic label and is displayed again. Redoing the modeling or refining the topics (merging, excluding, reducing unclassified documents and undoing each operation) deletes the names and hidden communities of all networks, but renaming topics does not.

**Links**

| Filter | What it does |
| --- | --- |
| Tree · Complementary · Bridges | One box per origin of the links between nodes of the same type, that is, the maximum tree, the complementary links and the bridges (without a tree, the box is "Links"). A hidden link counts as absent in "Hide isolated nodes". |
| Minimum weight | Hides the weakest links, with the cut set as a fraction of the strongest link of the type (0.30 = 30% of it). Also applies to the bridges, by the signed weight. |

In the topic network, the minimum weight has **one control per link type** (topic↔topic, topic↔term and topic↔variable), because similarity and χ² have different scales. In the word networks, there is a single type.

By default, the filter **does not rearrange** the network, and the remaining nodes stay where they were. The *Rearrange the network* option removes the hidden nodes from the simulation, and the physics recomposes the drawing with the remaining nodes. With the positions frozen, the rearrangement happens when the network is unfrozen.

**Shared settings.** In the topic word networks, the option at the top of the panel applies the filters on screen to **all topics** of the same network, that is, measure, proportional opacity and intensity, score cut, minimum weight, link origin, isolated nodes and rearrangement. Changing any of them in one topic changes them all. **Communities** are left out, because community 2 of one topic has no relation to community 2 of another, as is the **selection** of nodes. Sharing is done per network, so the "2 · NPMI" network shares its filters only with itself in the other topics, and the shared minimum weight is the same relative cut, and not the same absolute weight. Unchecking the option gives each network back the filters it had before and keeps the filters in use on the network on screen.

## Remembered positions

When you return to the tab or reopen the project, the network reappears with the layout it was left in. With the physics on, the coordinates serve as the starting point of the simulation and, with the positions frozen, the network comes back exactly as it was. Each network keeps its last five drawings, one per node set, so changing a form parameter produces another network, with a new drawing, and going back to the previous parameter recovers the drawing of that network.

The layout is saved in the project folder (in `layouts/`), with the community names and the physics adjustments of each network, and goes with the project when it is duplicated or exported as a project package.

## Node centrality

The card of a node presents six measures, each as **raw | 0–1**. The raw value is comparable across networks and across settings of the same network, and the scaled one is the measure divided by the highest measure of the network. A betweenness of 0 indicates that the node is never on a shortest path.

| Measure | Definition | Interpretation |
| --- | --- | --- |
| Degree | fraction of the other nodes to which the node is linked | how many nodes the node is linked to |
| Strength | sum of the weights of the node's links (Barrat et al., 2004) | how intensely the node is linked |
| Degree-strength | combination of degree and strength, with equal weight for both (Opsahl, Agneessens & Skvoretz, 2010) | the two measures combined |
| Closeness | inverse of the mean distance to the other nodes | how close the node is to the rest of the network |
| Betweenness | fraction of the shortest paths between other nodes that pass through the node, by Brandes' algorithm (2001) | how much the node links parts of the network |
| Eigenvector | weight of the node in the principal eigenvector of the weight matrix | linkage to nodes that are also central |

Degree, strength and degree-strength use the graph of **similarities**, and closeness and betweenness use the graph of **costs**, with cost = 1 / weight (Newman, 2001), so a strong link corresponds to a short path. In the topic network, the measures use the raw similarity between the topics. Closeness, betweenness and eigenvector are computed with igraph (Csárdi & Nepusz, 2006), and degree, strength and degree-strength, with NetworkX (Hagberg, Schult & Swart, 2008).

**Graph of the measures.** By default, the measures and the communities describe the **drawn network** (the cut, the maximum tree, the complementary links and the positive bridges), with the *Centralities and communities over the drawn network* option, in the form, on. With the option off, they describe **all pairs with positive similarity** (the graph of percentile 0), and percentile, maximum tree, complementary links and bridges then change the drawing, but not the values. Negative similarities are never considered, and the card reports the basis used.

In a network split into components, closeness is computed within the component and multiplied by the fraction of the network the node reaches (Wasserman & Faust, 1994), betweenness considers only the paths within the component and the eigenvector concentrates on the dominant component. Degree, strength and communities are not affected.

## References

Barrat, A., Barthélemy, M., Pastor-Satorras, R., & Vespignani, A. (2004). The
architecture of complex weighted networks. *Proceedings of the National
Academy of Sciences*, 101(11), 3747-3752.
https://doi.org/10.1073/pnas.0400087101

Blondel, V. D., Guillaume, J.-L., Lambiotte, R., & Lefebvre, E. (2008). Fast
unfolding of communities in large networks. *Journal of Statistical
Mechanics: Theory and Experiment*, 2008(10), P10008.
https://doi.org/10.1088/1742-5468/2008/10/P10008

Brandes, U. (2001). A faster algorithm for betweenness centrality. *Journal of
Mathematical Sociology*, 25(2), 163-177.
https://doi.org/10.1080/0022250X.2001.9990249

Clauset, A., Newman, M. E. J., & Moore, C. (2004). Finding community
structure in very large networks. *Physical Review E*, 70(6), 066111.
https://doi.org/10.1103/PhysRevE.70.066111

Csárdi, G., & Nepusz, T. (2006). The igraph software package for complex
network research. *InterJournal, Complex Systems*, 1695.

Hagberg, A. A., Schult, D. A., & Swart, P. J. (2008). Exploring network
structure, dynamics, and function using NetworkX. *Proceedings of the 7th
Python in Science Conference* (pp. 11-15).

Kruskal, J. B. (1956). On the shortest spanning subtree of a graph and the
traveling salesman problem. *Proceedings of the American Mathematical
Society*, 7(1), 48-50. https://doi.org/10.1090/S0002-9939-1956-0078686-7

Newman, M. E. J. (2001). Scientific collaboration networks. II. Shortest
paths, weighted networks, and centrality. *Physical Review E*, 64(1), 016132.
https://doi.org/10.1103/PhysRevE.64.016132

Newman, M. E. J. (2006). Modularity and community structure in networks.
*Proceedings of the National Academy of Sciences*, 103(23), 8577-8582.
https://doi.org/10.1073/pnas.0601602103

Newman, M. E. J., & Girvan, M. (2004). Finding and evaluating community
structure in networks. *Physical Review E*, 69(2), 026113.
https://doi.org/10.1103/PhysRevE.69.026113

Opsahl, T., Agneessens, F., & Skvoretz, J. (2010). Node centrality in weighted
networks: Generalizing degree and shortest paths. *Social Networks*, 32(3),
245-251. https://doi.org/10.1016/j.socnet.2010.03.006

Reichardt, J., & Bornholdt, S. (2006). Statistical mechanics of community
detection. *Physical Review E*, 74(1), 016110.
https://doi.org/10.1103/PhysRevE.74.016110

Traag, V. A., Waltman, L., & van Eck, N. J. (2019). From Louvain to Leiden:
Guaranteeing well-connected communities. *Scientific Reports*, 9, 5233.
https://doi.org/10.1038/s41598-019-41695-z

Wasserman, S., & Faust, K. (1994). *Social network analysis: Methods and
applications*. Cambridge University Press.
