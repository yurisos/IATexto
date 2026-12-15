---
label: "Coherence and diversity"
kicker: "Step 08 · Results"
keywords: "topic coherence final model refinement c_v c_npmi c_uci u_mass td irbo matrix curve by n external topics current label"
---

The tab applies to the **final model**, after merges, exclusions and reduction of unclassified documents, the same evaluation as [Step 06](../06-modelagem-de-topicos.md), which evaluates the topics of the initial model. Without refinement, the two evaluations measure the same model.

The controls, the metrics, the **Matrix** and **Curve by N** subtabs, the external topics (upload icon to import and **⋯** menu to manage) and the download with the evaluation sheet are described in [Coherence and diversity](../06-modelagem-de-topicos/01-coerencia-e-diversidade.md). External topics imported in one step are available in both.

Compared with Step 06, there are two differences.

- **Topic identification.** Each detail row is identified by the current title of the topic, including those renamed in [Step 07](../07-refinamento.md), and not by the terms evaluated, which appear in the row tooltip. Renaming a topic updates the screen without a new evaluation.
- **Independent tables.** The two steps have their own table and selectors. The first time the tab is opened, the selectors start with the values of Step 06 and, from the first evaluation or the first adjustment on, become independent.

> A merge, exclusion or reduction of unclassified documents applied in Step 07 discards the matrix and the curve of this tab, because the model changed, but the evaluation of Step 06 remains valid for the initial model. Running the modeling again discards both evaluations.
