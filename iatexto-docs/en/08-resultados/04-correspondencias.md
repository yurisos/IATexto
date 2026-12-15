---
label: "Correspondence Analysis"
kicker: "Step 08 · Results"
keywords: "correspondence analysis ca factorial plane topics terms categories minimum term presence supplementary illustrative active elements inertia contribution top n contingency 2d 3d compress extremes visible labels spacing benzécri"
---

**Correspondence Analysis** (Benzécri, 1973) projects topics, terms and variables on a low-dimensional plane from the topic × term contingency table, in which each cell is the number of documents of the topic that contain the term. Topics close to each other have similar vocabulary profiles, and terms close to each other are distributed similarly among the topics. Between a topic and a term, proximity indicates association only approximately, because the two sets are overlaid on the same map. The percentages in the axis titles indicate how much of the total inertia each dimension explains. The fit uses the `prince` package.

The **+** creates an analysis, and each one is a numbered button, next to the title, with the number and the dimension ("1 · 2D"), up to 8 per project. The form is the same as the [semantic map](03-mapa-semantico.md). Only the minimum term presence redoes the computation, and the other fields crop or change the appearance of coordinates already computed.

## Minimum term presence

Minimum number of documents that must contain the term for it to be included as an active column (default 3, from 1 to 100). Terms below this floor do not take part in the computation of the axes. CA positions each term by its **profile** among the topics. The maximum number of terms displayed hides terms without changing the axes, which have already been computed.

## Supplementary variables

The variables are projected as **supplementary elements**, which receive a position on the plane but do not take part in the computation of the axes (Lebart, Morineau & Piron, 1995). Turning "Variables" on or off does not move any term.

The "Variables" option is off by default, in CA and in the topic network, and, when turned on, checks all variables. The box of each variable checks or clears all its values, and the ▸ arrow opens the list of values with the number of documents of each one, from highest to lowest. Above ten values, the others are gathered in "+ N values", and a variable with some of its values checked shows its box in an intermediate state. Only the values that reach the χ² occurrence floor are listed, and a boolean variable is a single point, with no list.

## 2D or 3D

The form chooses between the D1 × D2 plane and the D1 × D2 × D3 space. The fit always stores three components, so switching between 2D and 3D recomputes nothing. 3D requires at least 4 topics.

## Display

- **Characteristic terms**: only the characteristic terms of some topic are displayed, as in the word networks, but the others take part in the computation.
- **Maximum (0 = all)**: cropping of the display by **contingency (N)**, the number of classified documents in which the topic, the term or the variable is present. The default is 300 terms and all topics and variables. N also defines the size and the priority of the term labels.
- **Compress extremes (log)**: the same transformation described in [Semantic map](03-mapa-semantico.md). In CA, the median and the deviation are computed with all the active topics and terms of the fit, and not only with those displayed.
- **Labels**: terms and variables are points, and only some of them receive text, by the *Non-overlapping labels* rule of the semantic map preview, in [Step 05](../05-representacao-semantica.md). The choice follows N, is made in the current view and is redone at each zoom or rotation. In the ⚙, **Visible** (default 200, 0 = no limit other than space) sets the maximum number of labels per view, separately for terms and variables, and **Spacing** sets the space between them. The font ranges from 4 to 50 (default 7 to 14), and the topic label, from 6 to 50 (default 12).
- Terms and variables have the same priority, so the labels alternate between the two groups and the space not used by one goes to the other. The topic boxes always remain visible. Hiding **Terms** or **Variables** in the legend also hides the labels of the group.

Tooltips, click and topic labels follow the [semantic map](03-mapa-semantico.md). In 3D, the SVG carries the scene (points and grid) as a 4× image and the labels, boxes, legend and axes as vector text.

## References

Benzécri, J.-P. (1973). *L'analyse des données: Tome 2. L'analyse des
correspondances*. Dunod.

Lebart, L., Morineau, A., & Piron, M. (1995). *Statistique exploratoire
multidimensionnelle*. Dunod.
