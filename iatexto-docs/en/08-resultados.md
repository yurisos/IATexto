---
label: "08 · Results and export"
kicker: "Step 08"
keywords: "results overview topic in detail tabs track rename label gestures mouse plotly zoom by area drag double click 3d rotate camera topic name"
---

Brings together the visualizations of the final model, after the refinement of [Step 07](07-refinamento.md), and the export. The topic track on the left switches between the **overview**, with the visualizations of the corpus and of the model, and the **topic in detail**, with the tabs of each topic.

To rename a topic, just double-click its item in the track or click the pencil that appears when hovering over the item. **Enter** confirms and **Esc** cancels. The label is saved in the displayed mask or, with no mask, in the labels of the Original. Deleting the text and confirming restores the base label, which is the automatic one in the Original and the Original's in the mask. A mask marked with `⚠` does not accept renaming in this step.

## Tabs

The bar shows only the open tabs. The overview starts with **Topic network** and **Corpus**, and the topic in detail, with **Profile** and **Documents**. The **+**, at the end of the bar, opens the catalog of results, with the full name and a description of each item. A crimson eye indicates the open tab, and a crossed-out eye indicates a result stored in the project without a tab. Corpus and Documents always stay last.

The **×** of a tab hides the tab after a confirmation, but the result remains in the project and can be reopened through the **+**. The option **Do not ask again in this session** skips the confirmation until the app is closed.

The open tabs and the active tab are saved in the project and are the same for all topics. With a new model, each open tab keeps its settings and is recomputed when accessed, while a hidden tab comes back with no result and asks for new settings. Networks, semantic maps and correspondence analyses are the exception, because their settings (the numbered buttons next to the title) remain stored and they are recomputed on opening.

Items that do not apply to the corpus appear disabled in the catalog, with the reason. For example, the time series requires a variable marked as temporal in [Step 01](01-banco-de-dados.md), and Correspondence Analysis does not apply to a multilingual corpus.

| Tab | In the catalog | What it shows |
| --- | --- | --- |
| Topic network | [Topic network](08-resultados/01-rede-de-topicos.md) | Topics, terms and associated variables in a single graph. |
| Dendrogram | [Dendrogram](08-resultados/02-dendrograma.md) | Tree of proximity between the topics, final and pre-merge. |
| Semantic map | [Semantic map](08-resultados/03-mapa-semantico.md) | Documents, topics, terms and variables in the same semantic space, in 2D or 3D. |
| CA | [Correspondence Analysis (CA)](08-resultados/04-correspondencias.md) | Topics, terms and variables projected on the same factorial plane. |
| Time series | [Time series](08-resultados/05-serie-temporal.md) | Frequency of the topics over time or over ordered labels. |
| Word network | [Corpus word network](08-resultados/06-rede-de-palavras.md) | Corpus terms linked by NPMI, Jaccard, co-occurrence or semantic similarity. |
| χ² | [Statistical associations (χ²)](08-resultados/08-associacoes.md) | All associations tested between topics and terms or variables. |
| Evaluation | [Coherence and diversity](08-resultados/09-coerencia-e-diversidade.md) | Coherence and diversity of the topics of the final model. |
| Corpus | [Textual corpus](08-resultados/10-corpus.md) | The whole corpus in its original order, with each document in the color of its topic. |

The tab shows the short name. The interaction common to the three networks is in [Networks: interaction and filters](08-resultados/07-redes-interacao-e-filtros.md), the topic tabs are in [Topic in detail](08-resultados/11-topico-em-detalhe.md) and the results package is in [Export](08-resultados/12-exportacao.md).

The dendrogram, the semantic map and the time series identify the topic in the same way, with the number, the label and the proportion of the topic among the classified documents (`3 · label · 18.3%`). In the legends of the map and of the series, the label is cut at 40 characters, and the full label appears in the topic track.

## Gestures on the charts

The mouse works the same way in all charts that are not networks (semantic map, Correspondence Analysis, dendrogram, time series and coherence curve):

| Gesture | 2D | 3D |
| --- | --- | --- |
| Wheel | Zoom (except on the coherence curve) | Zooms in and out |
| Drag | Moves the plane, even from a point | Rotates the scene |
| Right-drag | Moves the plane | Moves the scene |
| Ctrl + drag | **Zoom by area**, with the rectangle drawn as the new view | Moves the scene |
| Shift + drag | Zoom by area, like Ctrl | Rotates the scene |
| Double click | Returns to the initial framing | Returns to the initial camera |

The cursor indicates the effect of the gesture: open hand on the background, closed hand while dragging, pointing hand over what opens a panel and crosshair with Ctrl pressed. The charts have no toolbar, and the image and the data are exported through the download icon in the header (see [Export](08-resultados/12-exportacao.md)). The network gestures are in [Networks: interaction and filters](08-resultados/07-redes-interacao-e-filtros.md).
