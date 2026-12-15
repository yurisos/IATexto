---
label: "05 · Representación semántica"
kicker: "Etapa 05"
keywords: "embeddings sbert doc2vec lsa svd umap normalización vectores densos semántica representación mapa semántico word map min_dist n_neighbors n_components n_jobs minilm mpnet modelos dimensiones 128 tokens longitud máxima de secuencia determinismo reproducible qwen qwen3 instrucción matryoshka vectores de palabra contextuales aislados valor singular peso de las dimensiones dimensiones latentes ejecución interrumpir progreso fases tiempo gpu cuda cpu términos más cercanos etiquetas sin superposición"
---

Proyecta documentos y términos en un espacio vectorial multidimensional, en el que la proximidad entre vectores es indicativa de proximidad semántica. La [Etapa 06](06-modelagem-de-topicos.md) agrupa los documentos con base en ese espacio.

## Los tres enfoques

| Enfoque | Cómo funciona |
| --- | --- |
| SBERT (predeterminado) | Un modelo de lenguaje preentrenado codifica cada documento (Reimers & Gurevych, 2019). Incluye Qwen3-Embedding (Zhang et al., 2025). |
| Doc2Vec | Una red neuronal entrenada sobre el propio corpus aprende los vectores de los documentos y de los términos (Le & Mikolov, 2014). |
| LSA | Descomposición en valores singulares (SVD) de una matriz término-documento de la [Etapa 04](04-estatisticas-lexicais.md) (Deerwester et al., 1990). |

En un corpus multilingüe, solo está disponible el enfoque SBERT.

### Modelos SBERT

| Modelo | Dimensiones | Longitud máxima |
| --- | --- | --- |
| `paraphrase-multilingual-MiniLM-L12-v2` (predeterminado) | 384 | 128 tokens |
| `paraphrase-multilingual-mpnet-base-v2` | 768 | 128 tokens |
| `Qwen/Qwen3-Embedding-0.6B` | 1024 | 8192 tokens |

El campo *custom* acepta otro modelo de Hugging Face. MiniLM y mpnet dividen los documentos largos en fragmentos superpuestos de unas 80 palabras y calculan la media ponderada de los vectores; Qwen3-Embedding lee hasta 8.192 tokens de una vez. El modelo infiere representaciones semánticas a partir del texto limpiado por la [Etapa 02](02-unidade-de-analise.md). Los emojis que el modelo no reconoce se leen como un mismo símbolo desconocido, y la pantalla informa la proporción.

Con Qwen3-Embedding:

- **Instrucción** (opcional): describe la tarea, y los vectores de los documentos se orientan por el criterio descrito (tema, posición, emoción) en lugar de la similitud general de contenido.
- **Dimensión**: número de dimensiones mantenidas, por corte Matryoshka (Kusupati et al., 2022).

### Vectores de los términos

- **Contextuales** (predeterminado): media de los vectores de los documentos en que aparece el término, ponderada por el TF-IDF del término en el documento.
- **Aislados**: el modelo codifica, sin el contexto de los documentos, las formas originales más frecuentes del término (hasta cinco) y calcula la media de los vectores, ponderada por la frecuencia de cada forma en el corpus. Predeterminado en un corpus multilingüe.

La elección no altera el agrupamiento; altera el mapa semántico, el N-Simi y las redes.

### LSA

| Parámetro | Qué hace |
| --- | --- |
| Matriz | TF-IDF (predeterminada), conteos o binaria. |
| Dimensiones latentes | De 10 a 500 (predeterminado 100). |
| Algoritmo | *randomized* (predeterminado) o *arpack*. |
| Peso de las dimensiones | Íntegro (predeterminado): cada dimensión pesa por su valor singular, como en el LSA clásico. Atenuado: pesa por la raíz del valor singular. Ninguno: todas pesan igual. |

### Doc2Vec

Predeterminado: PV-DBOW con vectores de palabra entrenados en conjunto, 100 dimensiones, ventana 3, frecuencia mínima 5, 40 épocas y muestreo negativo. Los términos por debajo de la frecuencia mínima quedan sin vector y fuera del N-Simi, del mapa semántico y de la red semántica, pero permanecen en el N-TF-IDF y en el χ². En todos los enfoques, los vectores de documentos y términos se normalizan (L2).

## UMAP

UMAP (*Uniform Manifold Approximation and Projection*; McInnes, Healy & Melville, 2020) reduce los vectores de los documentos a un espacio semántico de dimensionalidad reducida, preservando tanto la vecindad local como la global. La reducción sirve al agrupamiento con HDBSCAN y a los mapas 2D y 3D, mientras que las medidas de similitud usan los vectores originales, normalizados (L2) y centrados en la media de los documentos o en la media de los términos.

| Parámetro | Qué hace |
| --- | --- |
| `n_components` | Dimensiones del espacio reducido. Predeterminado 20. |
| `n_neighbors` | Tamaño de la vecindad: los valores mayores privilegian la estructura global. Predeterminado 15. |
| `min_dist` | Distancia mínima entre puntos: los valores menores producen grupos más compactos. Predeterminado 0. |
| `n_jobs` | Núcleos de procesamiento de la CPU. Predeterminado 1. |

Con `n_jobs` igual a 1, la proyección es reproducible, pero con más núcleos las ejecuciones pueden generar tópicos diferentes.

## Seguir e interrumpir la ejecución

Durante la ejecución, la columna de la derecha muestra las fases del enfoque elegido (preparación, documentos, vocabulario y reducción), con el tiempo transcurrido y, cuando es posible, la estimación del tiempo restante. La primera ejecución con un modelo nuevo incluye la descarga.

Al pasar el ratón, el botón de ejecutar pasa a ■ e interrumpe en el próximo punto seguro.

> Ejecutar la etapa descarta, desde el inicio, la representación, el modelo de tópicos y el refinamiento. Interrumpir no restaura el resultado anterior.

## CPU o GPU

Con una tarjeta NVIDIA (generación Turing o posterior, si es compatible), SBERT y Qwen3-Embedding pueden ejecutarse en la GPU. El soporte se instala en **Configuración › Almacenamiento y procesamiento** (unos 2,8 GB en disco). Doc2Vec, LSA, UMAP y el agrupamiento siguen en la CPU. El dispositivo usado se registra en el resumen de la etapa, en el Registro y en el informe.

La CPU y la GPU no producen vectores idénticos, y diferencias sutiles pueden alterar la solución de tópicos encontrada. Cada dispositivo es reproducible consigo mismo.

## Vista previa del mapa semántico

Tras la ejecución, la columna de la derecha muestra la vista previa del mapa semántico, una proyección UMAP 2D o 3D de los términos del vocabulario en la que los términos cercanos indican proximidad de contextos de uso. La vista previa tiene carácter exploratorio. El [mapa semántico](08-resultados/03-mapa-semantico.md) con los tópicos, los documentos y las variables se genera en la [Etapa 08](08-resultados.md).

El ⚙ define filtros por N (documentos con el término), número máximo de términos, tamaño de la fuente y etiquetas. Las etiquetas se distribuyen sin superposición, con prioridad para los términos de mayor N.

El globo de cada término muestra N, F, TF-IDF medio y las formas en el corpus. El clic abre los términos más cercanos, por el coseno entre los vectores originales centrados (el mismo criterio del N-Simi). Como el mapa es una proyección, un vecino de la lista puede aparecer lejos en el mapa.

## Referencias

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
