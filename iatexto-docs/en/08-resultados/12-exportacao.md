---
label: "Export"
kicker: "Step 08 · Results"
keywords: "export results package zip full visualizations only tables only advanced viewer interactive viewer standalone methodological report report.html config.json classified base vocabulary chi2 contingency xlsx csv corpus iramuteq alceste raw processed graphml gephi cytoscape nodes links raw_weight scaled_weight image png svg plotly download icon 4x 8x dpi 600 dpi print size journal data on the map in the figure in the cloud top-n about json zip contribution cos² drawn coordinates omitted visualizations reproducible run seed version file name save as downloads folder screen tables removed vocabulary neighbors profile topic list before merging excluded associated vocabulary underrepresented expected word cloud screen"
---

The **Export results package** button, in the header, opens the **Results package** window, which generates a `.zip` file. The package follows the label mask displayed at the time of export.

## Package contents

The package always includes the methodological report (`report.html`) and the analysis settings (`config.json`). The other items are chosen.

| Row | Formats | Contents |
| --- | --- | --- |
| Interactive viewer | `.html` | The viewer, with part of the characteristic documents of each topic embedded. The file is named `Viewer - <Project> - <date and time>.html`, and its header shows the same date. |
| Views | · | Only with the viewer. Lists the views that can be included, with the tabs open in the app already checked. The others appear unchecked and can be included, and a view with a stored result but no tab gets the **hidden** mark. Profile and Documents are always included. |
| Chart data | `.csv` · `.json` | Only with the viewer, in the `data/json` and `data/csv` folders. Includes the data of each chart of the viewer (dendrograms, semantic maps, correspondence analyses and time series), with the "About", by the same rules as the download of each chart and with the settings with which it was generated. Networks are not included, and their GraphML and spreadsheets are exported through the download icon of each network. |
| Tables | `.xlsx` · `.csv` | See [Tables](#tables). |
| Alceste/IRaMuTeQ corpus | raw · processed | See [Tables](#tables). With both checked, two files are generated. |
| Characteristic documents, all | `.html` · raw `.txt` · processed `.txt` | In the `documents` folder, one file per topic and format (`t01.html`, `t01.txt`, `t01-processado.txt`), as in the download of the tab (see [Document sets](#document-sets)). |

The shortcuts at the top (**Full**, **Visualizations only** and **Tables only**) fill in the viewer, the tables and the corpus, and the shortcut stays checked while the options match it.

| Shortcut | Viewer | Tables | Corpus |
| --- | --- | --- | --- |
| **Full** | yes | `.xlsx` and `.csv` | raw |
| **Visualizations only** | yes | · | · |
| **Tables only** | · | `.xlsx` and `.csv` | raw |

| Field | Default | What it does |
| --- | --- | --- |
| Documents per topic in the report | 20 | Number of characteristic documents presented in the results section of the report. The value `0` omits the block. |
| Documents per topic (viewer) | 100 | Number of documents embedded in the viewer. It is the same value as the ⚙ of the Characteristic documents tab, and changing it here affects only this download. |

## Methodological report

The `report.html` describes the database, the text preparation, the preprocessing, the lexical statistics, the semantic representation, the modeling (initial model, unclassified documents and coherence) and the refinement. The results section describes the **final model**, with a summary per topic that gathers the characteristic vocabulary by the three criteria, the overrepresented and underrepresented variables and the characteristic documents, marked as in the Characteristic documents tab. Then come an appendix with the Correspondence Analysis (inertia and extreme terms of each axis), when computed, the runtime environment and how to cite IATexto. The report includes no figures.

The header identifies the run, with the **IATexto version**, the **name of the language model**, the **random seed** and the field *Reproducible run (no parallelism)*, which reads **no** when some step was run in parallel (UMAP with `n_jobs` other than 1, Doc2Vec with several *workers* or randomized SVD) and **yes** otherwise (see [Step 05](../05-representacao-semantica.md)).

## Interactive viewer

The viewer is a single, self-contained HTML file, which opens with a double click, without IATexto installed and without a server. It reproduces the networks (topic, corpus word and topic word networks, all those created with the +), the dendrogram, the semantic maps and the correspondence analyses, also in numbered buttons, the word clouds and the profile of each topic, with the data seen in the app. The preview of Step 05, which is exploratory, is not included.

The visualizations are exported with the **last settings applied** in the app (count filters, maximum tree, communities, label on the topic node, minimum presence of the CA and 2D or 3D). Semantic maps and correspondence analyses are included only if they have already been computed in the project, and the topic network, the corpus word network and coherence are also optional. The package includes what was checked in **Views**, and the viewer has no **+**, so its tabs are only those the package included.

Within a topic, clicking a term node or a row of the vocabulary table opens the text panel, with the embedded characteristic documents of that topic that contain the term. Compared with the app, the viewer has the following limitations.

- The settings menus recompute only appearance parameters (label and font size, node shape, figure width and height).
- The term search filters by the text of the document, and not by the lemma.
- There is no text panel in the Whole corpus, on the links between two terms or on the variables, because the package does not include the whole corpus.

### Downloads in the viewer

The download icon works in the viewer and generates the files in the browser itself, from the contents of the package.

- **Charts and networks.** Only the image (`.png` and, in the charts that have it in the app, `.svg`). The data are in the `data` folder of the package, when exported with "Chart data".
- **Tables** (χ² and topic Profile). `.csv` and `.json`, in the same format as in the app, without the `.xlsx`.
- **Characteristic documents.** `.html`, `.csv` and `.json`, with the embedded documents of the topic, up to the number chosen in "Documents per topic (viewer)". The Alceste/IRaMuTeQ `.txt` is not available, because it depends on the classified base, and in CSV and JSON the variables are in a single column, like the labels on screen.

The "About" of these files gives the date of the package.

## Tables

The tables (classified base, topic list, vocabulary, χ², contingency and excluded passages) are exported in one or both forms, both inside the `tables` folder.

- **`tables/xlsx` folder**, for Excel, in which numbers remain numbers in any regional setting and texts such as `=sum` or `1-2` are not converted into a formula or a date.
- **`tables/csv` folder**, with comma as separator, decimal point and UTF-8, as a complete copy. Since an Excel cell holds up to 32,767 characters and a spreadsheet about 1 million rows, a table that exceeds this limit is exported as CSV even when only `.xlsx` was checked.

The classified base carries both topic numberings, `Topic`, with the internal number (0 to K-1), and `Topic (no.)`, with the interface number (1 to K). The other files, including the `*T_` mark of the Alceste/IRaMuTeQ corpus and the topic columns of the network exports, use only the interface numbering. Documents excluded for lack of vocabulary appear in the base with the status "Excluded (no valid vocabulary)".

The base also carries the scores of each document in its topic (N-TF-IDF, N-Simi, χ² and Score) and the **Rank** within the topic, so sorting the topic by rank reproduces the order of the Characteristic documents tab. An unclassified document has no score and no rank.

The **topic list** is exported only in the package. The spreadsheet has the tabs below, and the `csv` folder has one file per tab (`topic-list-current.csv`, `topic-list-vocabulary.csv` etc.).

| Tab | Contents |
| --- | --- |
| Current | No., label, documents, %, the terms of each criterion (N-TF-IDF, N-Simi and χ², from highest score to lowest) and the associated variables |
| Similarity between topics | The full matrix of the similarity used in the topic network (cosine between the centroids, from −1 to 1), without the network cut |
| Vocabulary | The vocabulary of all topics with the columns of the Profile, in one row per term and topic |
| Before merging | When there was a merge, each initial topic with the current topic that received most of its documents and the full distribution |
| Excluded | When there was an exclusion in Step 07, each excluded topic with the number, the label, the documents and the terms it had at the time of exclusion, and whether it happened before or after the merge |

The **Alceste/IRaMuTeQ corpus** (`.txt`) is at the root of the `.zip`. The **raw** option writes the text of each document as it was segmented, and **processed** writes, in a separate file (`iramuteq-corpus-processed.txt`), the text in lowercase, without stopwords, lemmatized and without the n-grams. In the `*T_` mark, the topic appears with its number and the first three words of its label, joined by `_` and with up to 30 characters (`*T_12_health_family_care`), because the full label does not fit in the IRaMuTeQ tables.

The **`config.json`** carries the state of the wizard and the effective parameters of each step.

## Network export

Each network has a download icon in the header, next to the ⚙, which exports the network on screen, with the form parameters. The display filters are not applied, and the file includes the whole network.

| Format | Contents |
| --- | --- |
| `.png` image | The network as it is on screen, in high resolution. The menu sets the framing (current view or whole network) and the magnification. |
| `.graphml` | For Gephi, Cytoscape, igraph, yEd or NetworkX, with the label, the type, the occurrences, the community (number and name) and the six centralities of each node, in raw and scaled value, and the weight of each link. |
| `.xlsx` | Tabs of nodes, of links and "About", with the parameters, the modularity and the number of communities. |
| `.csv` | A `.zip` with the nodes CSV, the links CSV and `sobre.csv`. |
| `.json` | Node-link format (NetworkX, D3), with `nodes`, `links` and `sobre`. |

The nodes table carries label, type, occurrences, `community`, `community_label` and the centralities. The `community` column carries the number, while `community_label` shows the name on screen at the time of export, automatic or typed.

The **Screen** option includes the nodes and links of the drawing, in all formats. The **Full** option includes all the nodes in the scope of the network, including those left without links in the drawing, and all pairs with positive weight between them, with the measures already computed. Three columns identify the layers. `drawn` indicates whether the link is in the drawing, `above_percentile` indicates whether it exceeds the minimum link percentile (the bridge of "Keep the network connected" may not exceed it) and `in_tree` indicates whether the link belongs to the maximum tree or to the complementary links. In the topic network, `above_percentile` and `in_tree` are blank in the links between topic and term and between topic and variable, which go through neither the percentile nor the tree. Each link also carries `weight`, `raw_weight` and `scaled_weight`. With "Centralities and communities over the drawn network" on, the centralities are those of the drawing, and the "About" reports this condition.

The scope of the corpus word network is the terms of the model vocabulary with the most documents (N), up to the **Maximum terms** of the form (0 = all, up to 1000).

## Chart image and data

Charts that are not networks (semantic map preview, semantic map, Correspondence Analysis, dendrogram and time series) have a download icon in the header, next to the ⚙, with two groups of formats:

| Group | Formats |
| --- | --- |
| Image | PNG, as it is on screen, magnified 4× to 8× and saved at 600 dpi · vector SVG, editable in Inkscape or Illustrator |
| Data | `.xlsx` (one tab per table and the "About" tab) · `.csv` (one file, or a `.zip` with one CSV per table and `sobre.csv`) · `.json` (one key per table and the `sobre` key) |

The image reproduces the size and framing of the screen, with the zoom applied. In SVG, the points drawn in WebGL become vector again and the labels on screen are included. In 3D charts, the SVG carries the scene as a 4× image and the text as vector.

The PNG is magnified until its longer side reaches about 6000 px, between 4× and 8× the screen size. For example, a chart 1280 px wide is exported at 5120 px, and one 700 px wide, at 5600 px. In 3D charts, the magnification is 4×, the resolution at which the scene is rendered. The file records a density of **600 dpi**, the minimum required by journals for figures with text, so it opens in Word and in submission systems at the correct print size. The menu shows the pixels and this size (for example, "5,120 × 3,200 px · ≈ 21.7 × 13.5 cm at 600 dpi"). The figure width and height, in the ⚙ of each chart, change the layout before export. Networks, word clouds and the other charts drawn by the app are also exported at 600 dpi.

The data include everything used in the computation, without the display cuts. When the view shows only a part, a column identifies what is in it, and the selection on screen can be recovered with a filter in the spreadsheet. The `.xlsx` is disabled above the Excel limit (1,048,576 rows). The "About" tab records project, step, view, displayed mask, date and view parameters.

| View | Data | What is on screen |
| --- | --- | --- |
| Semantic map preview (Step 05) | All terms with a vector (term, F, N, mean TF-IDF and coordinates) and, with the compression of extremes, also the drawn coordinates | "On the map" column, with the terms that meet the N filters |
| Dendrogram | Leaves (order, topic, documents) and merges (branches, height, topics, documents) of the tree of all topics and, in the CHD tree, also the splits | With the maximum number of topics, the tree of these topics is exported in its own tabs, "Leaves (top N)" and "Merges (top N)", because it is computed only with them |
| Semantic map | One table per layer turned on. Documents with document, topic and coordinates of all, and Topics, Terms and Variables with label, counts and coordinates. With the compression of extremes, also the drawn coordinates | "On the map" column, with what meets the filters. The sample is not included, because it is drawn at random at each rendering |
| Correspondence Analysis | Axes (eigenvalue, % of inertia), Points (type, role, frequency, mass, fit and drawn coordinates, contribution and cos² per axis) and Contingency table, from the complete fit | "In the figure" column in the Points |
| Time series | Documents of the topic per period, total of the period and %, for all topics | The selection of topics can be recovered through the topic column |

In Correspondence Analysis, the fit coordinates are those of the analysis, but the drawn coordinates include the compression of extremes and the spreading of overlapping points. The variables are supplementary points, without mass or contribution, and cos² measures the quality of their projection.

### Coherence and diversity

The coherence tab (Steps 06 and 08) has the download icon next to the **⋯** menu. The data are those of the open subtab, as `.xlsx`, `.csv` or `.json`, with the **evaluation sheet** in the "About" (evaluated model, metrics, requested and effective N, effective window, reference corpus, classified share, date and version):

| Subtab | Data |
| --- | --- |
| Matrix | Matrix (vocabulary × metric, TD, IRBO, classified share) and By topic (the score of each topic in each round) |
| Curve by N | One point per row, with vocabulary, metric, window, requested and effective N, score, TD and IRBO, for all stored windows. The window displayed can be recovered through the window column |

The menu also offers two `.zip` files.

- **All**, in the curve, with the two charts (coherence and diversity) as PNG and SVG, drawn as on screen, and the spreadsheet of the curve.
- **Vocabularies**, with the term lists of the topics, one CSV per vocabulary (N-TF-IDF, N-Simi, χ² and BERTopic's C-TF-IDF), in the format read by the import of external topics. The option does not appear in Step 06 after refinement, because the current model is already the refined one.

Each chart of the curve also has its own icon, for the image only. The word cloud is described in [Image and data](11-topico-em-detalhe.md).

### Histograms and cut dendrogram

The size histogram of Step 02, the histogram of the unclassified documents and the merge dendrogram of Step 07 have the same icon, in the header of each one. The image reproduces the screen, as PNG (from 4× to 8×, at 600 dpi) or SVG, and the file indicates the app font, replaced by the next font in the list when it is not installed. The data are those of the drawing:

| Chart | Data | "About" |
| --- | --- | --- |
| Size histogram (Step 02) | The distribution of the open view, with each size, in occurrences, the number of sentences (before and after the adjustment) and the range relative to the minimum and maximum, or the number of documents | View, minimum, maximum and the handling of short and long sentences |
| Unclassified (Step 07) | The similarity of each unclassified document to the closest topic, the topic and whether the current threshold classifies it | Threshold, reference (20th percentile of the classified documents) and total |
| Cut dendrogram (Step 07) | Leaves (order, topic, label, documents, %), Merges (branches, distance, topics below) and Cut groups (the group of each topic after the merge) | Tree, cut and topics after the merge |

## View tables

The tables on screen have the same download icon in the header, with `.xlsx` and `.csv`, and, when there are several tables, the CSV is exported in a `.zip`. The file includes the whole table, with all pages and in the order on screen, and the search and the group can be recovered with a filter in the spreadsheet.

| Where | Table |
| --- | --- |
| Step 02 · Excluded passages | Text, passage, reason and occurrences and, after Step 03, the documents without vocabulary |
| Step 04 · Corpus vocabulary | Term, original forms (all, with the count), F, N and mean TF-IDF |
| Step 04 · Removed vocabulary | Form and F |
| Step 05 · neighbors (preview panel) | Position, term, cosine, F and, in the vocabulary scope, whether the term is on the map |
| Step 06 · topics | No., label, documents, % of the classified and terms and, in CHD, also the splits, with its parameters in the "About" |
| Step 08 · Profile | Vocabulary, variables or underrepresented items of the topic, with all the columns on screen |
| Step 08 · Associations (χ²) | "χ²" and "Contingency" tabs, with the same rows |
| Panels · associated vocabulary | Overrepresented and underrepresented, with n in the set, N in the reference, expected, χ² and significance |

The icon of the associated vocabulary is right after the "Associated vocabulary" button of the panel. The expected value is the N of the term multiplied by the proportion of the set in the reference, that is, the value the set would have with no association.

## Document sets

The characteristic documents, the documents of an initial topic (leaf of the pre-merge dendrogram) and the Corpus tab have a download icon that exports the documents on screen, in the same order and with the same search. In the characteristic documents, the icon is next to the ⚙ of the tab and at the top of the topic panel. In the Corpus tab, the icon is at the top, and the file also takes the filter into account.

| Format | Use | Contents |
| --- | --- | --- |
| `.html` | Reading, searching with Ctrl+F and printing (including to PDF, through the browser's print) | The header (project, date, order, count and mask, if any) and, for each document, rank, scores, variables and the text with the marks on screen. In the Corpus tab, the texts in sequence, with the topic of each passage |
| `.txt (Alceste/IRaMuTeQ)` | New analysis of the subcorpus in IRaMuTeQ | The corpus format of the package, with the `****` line with the starred variables and the `*T_` mark, and the text as it was segmented |
| `.txt (Alceste/IRaMuTeQ, processed)` | New analysis of the processed subcorpus | The processed text, as in the processed corpus of the package |
| `.csv` | Spreadsheets and scripts | One row per document, with ID, source text, topic, rank, scores, variables and text |
| `.json` | Code (pandas, `datasets`, spaCy) | `{sobre, documentos}`, each document with `id`, `texto_n`, `tópico`, `posto`, `escores`, `variáveis` and `texto` |

There is no `.xlsx`, because an Excel cell cuts texts above 32,767 characters.

In the characteristic documents, the menu asks for the **number** (100 by default) or **All**. The documents of an initial topic have only N-TF-IDF, and each one indicates the topic it is currently in. In the Corpus tab, the order is that of the corpus, without scores, and a passage excluded for lack of vocabulary appears in gray in the HTML and as "Excluded" in the other formats. From **2000 documents** (or texts, in the Corpus tab) on, the menu shows the total and the size estimated from the mean size of the texts.

## File name and location

Every exported file follows the same name pattern:

```
<project>_<view>[_<selection>]_<YYYYMMDD-HHMM>.<extension>
e.g.: health-interviews_semantic-map-results-1-2d_20261115-1432.png
      health-interviews_word-network_t03_npmi_20261115-1432.png
```

| Part | Contents |
| --- | --- |
| project | Project name without accents, in lowercase, with up to 24 characters. |
| view | What was exported (`dendrogram`, `classified-base`, `topic-network` etc.). |
| selection | Only when needed to distinguish files, with the topic by number (`t03`), the network, the mask or `full` (networks). |
| date and time | Moment of the download, to the minute. |

In the installed app, each download opens the **Save as** window in the last folder chosen in the project. On the first download of the project, the window opens in the folder of the original corpus file or, if that folder no longer exists, in the last folder used in any project and, failing that, in Downloads. After saving, the footer shows **Saved** with the file name and two buttons, **Open**, which opens the file in the system's default program, and **Show in folder**, which opens Explorer (or Finder) with the file selected. The notice disappears after a few seconds. The package viewer uses the browser's default download.
