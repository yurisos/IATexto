---
label: "05 · Semantic representation"
kicker: "Step 05"
keywords: "embeddings sbert doc2vec lsa svd umap normalization dense vectors semantics representation semantic map word map min_dist n_neighbors n_components n_jobs minilm mpnet models dimensions 128 tokens maximum sequence length determinism reproducible qwen qwen3 instruction matryoshka word vectors contextual isolated singular value dimension weight latent dimensions run interrupt progress phases time gpu cuda cpu nearest terms non-overlapping labels"
---

Projects documents and terms into a multidimensional vector space, in which the proximity between vectors indicates semantic proximity. [Step 06](06-modelagem-de-topicos.md) clusters the documents based on this space.

## The three approaches

| Approach | How it works |
| --- | --- |
| SBERT (default) | A pretrained language model encodes each document (Reimers & Gurevych, 2019). Includes Qwen3-Embedding (Zhang et al., 2025). |
| Doc2Vec | A neural network trained on the corpus itself learns the vectors of the documents and of the terms (Le & Mikolov, 2014). |
| LSA | Singular value decomposition (SVD) of a term-document matrix from [Step 04](04-estatisticas-lexicais.md) (Deerwester et al., 1990). |

In a multilingual corpus, only the SBERT approach is available.

### SBERT models

| Model | Dimensions | Maximum length |
| --- | --- | --- |
| `paraphrase-multilingual-MiniLM-L12-v2` (default) | 384 | 128 tokens |
| `paraphrase-multilingual-mpnet-base-v2` | 768 | 128 tokens |
| `Qwen/Qwen3-Embedding-0.6B` | 1024 | 8192 tokens |

The *custom* field accepts another Hugging Face model. MiniLM and mpnet split long documents into overlapping chunks of about 80 words and compute the weighted mean of the vectors; Qwen3-Embedding reads up to 8,192 tokens at once. The model infers semantic representations from the text cleaned by [Step 02](02-unidade-de-analise.md). Emojis the model does not recognize are read as the same unknown symbol, and the screen reports the proportion.

With Qwen3-Embedding:

- **Instruction** (optional): describes the task, and the document vectors are oriented by the criterion described (theme, stance, emotion) instead of general content similarity.
- **Dimension**: number of dimensions kept, by Matryoshka truncation (Kusupati et al., 2022).

### Term vectors

- **Contextual** (default): mean of the vectors of the documents in which the term occurs, weighted by the TF-IDF of the term in the document.
- **Isolated**: the model encodes, without the context of the documents, the most frequent original forms of the term (up to five) and computes the mean of the vectors, weighted by the frequency of each form in the corpus. Default in a multilingual corpus.

The choice does not change the clustering; it changes the semantic map, N-Simi and the networks.

### LSA

| Parameter | What it does |
| --- | --- |
| Matrix | TF-IDF (default), counts or binary. |
| Latent dimensions | From 10 to 500 (default 100). |
| Algorithm | *randomized* (default) or *arpack*. |
| Dimension weight | Full (default): each dimension is weighted by its singular value, as in classic LSA. Attenuated: weighted by the square root of the singular value. None: all are weighted equally. |

### Doc2Vec

Default: PV-DBOW with word vectors trained jointly, 100 dimensions, window 3, minimum frequency 5, 40 epochs and negative sampling. Terms below the minimum frequency get no vector and are left out of N-Simi, the semantic map and the semantic network, but remain in N-TF-IDF and χ². In all approaches, the document and term vectors are normalized (L2).

## UMAP

UMAP (*Uniform Manifold Approximation and Projection*; McInnes, Healy & Melville, 2020) reduces the document vectors to a semantic space of reduced dimensionality, preserving both local and global neighborhood. The reduction serves the clustering with HDBSCAN and the 2D and 3D maps, while the similarity measures use the original vectors, normalized (L2) and centered on the mean of the documents or on the mean of the terms.

| Parameter | What it does |
| --- | --- |
| `n_components` | Dimensions of the reduced space. Default 20. |
| `n_neighbors` | Neighborhood size: larger values favor the global structure. Default 15. |
| `min_dist` | Minimum distance between points: smaller values produce more compact groups. Default 0. |
| `n_jobs` | CPU processing cores. Default 1. |

With `n_jobs` equal to 1, the projection is reproducible, but with more cores runs may generate different topics.

## Following and interrupting the run

During the run, the right column shows the phases of the chosen approach (preparation, documents, vocabulary and reduction), with the elapsed time and, when possible, the estimated remaining time. The first run with a new model includes the download.

On mouse hover, the run button turns into ■ and interrupts at the next safe point.

> Running the step discards, from the start, the representation, the topic model and the refinement. Interrupting does not restore the previous result.

## CPU or GPU

With an NVIDIA card (Turing generation or later, if compatible), SBERT and Qwen3-Embedding can run on the GPU. Support is installed in **Settings › Storage and processing** (about 2.8 GB on disk). Doc2Vec, LSA, UMAP and the clustering remain on the CPU. The device used is recorded in the step summary, in the Log and in the report.

CPU and GPU do not produce identical vectors, and subtle differences can change the topic solution found. Each device is reproducible with itself.

## Semantic map preview

After the run, the right column shows the semantic map preview, a 2D or 3D UMAP projection of the vocabulary terms in which nearby terms indicate proximity of usage contexts. The preview is exploratory. The [semantic map](08-resultados/03-mapa-semantico.md) with the topics, the documents and the variables is generated in [Step 08](08-resultados.md).

The ⚙ sets filters by N (documents with the term), maximum number of terms, font size and labels. The labels are laid out without overlap, with priority for the terms with the highest N.

The tooltip of each term shows N, F, mean TF-IDF and the forms in the corpus. Clicking opens the nearest terms, by the cosine between the centered original vectors (the same criterion as N-Simi). Since the map is a projection, a neighbor in the list may appear far away on the map.

## References

Deerwester, S., Dumais, S. T., Furnas, G. W., Landauer, T. K., & Harshman, R.
(1990). Indexing by latent semantic analysis. *Journal of the American
Society for Information Science*, 41(6), 391-407.

Kusupati, A., Bhatt, G., Rege, A., Wallingford, M., Sinha, A., Ramanujan, V.,
Howard-Snyder, W., Chen, K., Kakade, S., Jain, P., & Farhadi, A. (2022).
Matryoshka representation learning. *Advances in Neural Information
Processing Systems*, 35.

Le, Q., & Mikolov, T. (2014). Distributed representations of sentences and
documents. *Proceedings of the 31st International Conference on Machine
Learning*, 32, 1188-1196.

McInnes, L., Healy, J., & Melville, J. (2020). *UMAP: Uniform manifold
approximation and projection for dimension reduction* (arXiv:1802.03426).
arXiv. https://doi.org/10.48550/arXiv.1802.03426

Reimers, N., & Gurevych, I. (2019). Sentence-BERT: Sentence embeddings using
siamese BERT-networks. *Proceedings of the 2019 Conference on Empirical
Methods in Natural Language Processing (EMNLP-IJCNLP)*, 3982-3992.
https://doi.org/10.18653/v1/D19-1410

Zhang, Y., Li, M., Long, D., Zhang, X., Lin, H., Yang, B., Xie, P., Yang, A.,
Liu, D., Lin, J., Huang, F., & Zhou, J. (2025). *Qwen3 Embedding: Advancing
text embedding and reranking through foundation models* (arXiv:2506.05176).
arXiv. https://doi.org/10.48550/arXiv.2506.05176
