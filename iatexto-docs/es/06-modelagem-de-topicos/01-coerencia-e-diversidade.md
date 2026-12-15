---
label: "Coherencia y diversidad"
kicker: "Etapa 06"
keywords: "coherencia de los tópicos c_v c_npmi c_uci u_mass gensim top n términos ventana de contexto vocabulario evaluado todos todas matriz curva por n diversidad td irbo rbo octis tópicos externos importar iramuteq chisqtable lda cobertura aprovechamiento exportar vocabularios c-tf-idf ficha de la evaluación"
---

La **coherencia** mide cuánto aparecen juntos en el corpus los términos de cada tópico.
La **diversidad** mide cuánto difieren entre sí las listas de términos de los tópicos. La evaluación se hace en la pestaña **Evaluación**, en dos subpestañas: **Matriz** y **Curva por N**. La misma pestaña existe en la Etapa 08, para el modelo final.

## Formulario

| Selector | Qué define |
| --- | --- |
| Vocabulario evaluado | N-TF-IDF, N-Simi, χ², vocabularios externos o todos. |
| Métrica de coherencia | C_V (predeterminada), C_NPMI, C_UCI, U_MASS o todas. |
| Términos por tópico | Número de términos de cada tópico evaluados. Predeterminado 5. |
| Ventana de contexto | Tamaño de la vecindad de términos usada para evaluar las coocurrencias. Predeterminado de la métrica. |

Cada ronda evalúa una combinación de vocabulario y métrica; con "Todos" o "Todas", recorre varias combinaciones.

## Métricas

Las métricas siguen la formulación de Röder, Both y Hinneburg (2015), implementada en gensim (Řehůřek & Sojka, 2010):

- **C_V**: ventana deslizante de 110 términos, información mutua normalizada y similitud por coseno.
- **C_NPMI** y **C_UCI**: coocurrencia en una ventana de 10 términos; pueden presentar valores negativos.
- **U_MASS**: coocurrencia en el documento entero.

Los valores de métricas diferentes no son comparables. El corpus de referencia es el propio corpus preprocesado.

## Matriz

Cada ronda llena una celda de la matriz vocabulario × métrica. La puntuación es la media de las evaluaciones de todos los tópicos. En cada columna, el mejor resultado aparece en negrita, y la intensidad del fondo indica la fracción de la puntuación respecto al mayor valor. Un asterisco indica que la evaluación usó menos términos de los pedidos porque al menos un tópico no tenía términos suficientes.

La diversidad tiene dos medidas:

- **TD** (Dieng, Ruiz & Blei, 2020): proporción de términos distintos entre los N primeros de todos los tópicos, de 0 a 1, con N igual a **Términos por tópico**.
- **IRBO** (Bianchi, Terragni & Hovy, 2021): 1 menos la superposición media entre las listas de cada par de tópicos, con más peso para los primeros términos, de 0 a 1.

## Curva por N

Evalúa los vocabularios en varios valores de N (términos por tópico): de 3 a 10 (predeterminado), la serie 5 · 10 · 15 · 20, usada por Lau y Baldwin (2016), que recomiendan calcular la coherencia en varios valores de N y tomar la media, y que exige 20 términos por tópico en el modelado, o valores sueltos. El gráfico muestra la coherencia o la diversidad, y la tabla incluye la media sobre los N comunes a todas las filas. Cada ventana de contexto almacena los datos sobre sus propios puntos.

## Tópicos externos

Los tópicos generados fuera de la aplicación sobre la misma base (las clases de IRaMuTeQ, por ejemplo) se pueden importar desde el menú **⋯** como un vocabulario evaluado más.

| Formato | Archivo |
| --- | --- |
| IRaMuTeQ | `chisqtable.csv` de la CHD, con las formas con χ² superior a 3,84. |
| CSV de columnas | Una columna por tópico, con el nombre en el encabezado. |
| CSV de filas | Tópico, término y, opcionalmente, peso. |
| TXT | Un tópico por línea, términos separados por coma, punto y coma o espacio. |

Los términos importados pasan por el preprocesamiento del proyecto. Los que se convierten en palabras vacías, no aparecen en el corpus o tienen más de una palabra no se consideran en el cálculo. La **cobertura** informa la fracción de los términos aprovechada. El campo opcional **Aprovechamiento (%)** registra el porcentaje de documentos clasificados por el otro programa y acompaña al informe.

## Exportar

El icono de descarga descarga la matriz o la curva, con una ficha de la evaluación (modelo, métricas, N, ventana, corpus de referencia y versión), que también se registra en el informe metodológico. Los vocabularios de los tópicos se pueden descargar en CSV, en el formato aceptado por la importación de tópicos externos.

## Cuándo se reinicia la evaluación

- Cambiar el número de términos o la ventana reinicia la matriz.
- Volver a ejecutar el modelado borra la matriz y la curva, pero los vocabularios externos permanecen.
- Tras el refinamiento (Etapa 07), la evaluación del modelo inicial queda desactualizada y la evaluación del modelo final se puede hacer en la Etapa 08.

## Referencias

Bianchi, F., Terragni, S., & Hovy, D. (2021). Pre-training is a hot topic: Contextualized document embeddings improve topic coherence. *Proceedings of the 59th Annual Meeting of the Association for Computational Linguistics and the 11th International Joint Conference on Natural Language Processing (Volume 2: Short Papers)* (pp. 759-766). Association for Computational Linguistics.

Dieng, A. B., Ruiz, F. J. R., & Blei, D. M. (2020). Topic modeling in embedding spaces. *Transactions of the Association for Computational Linguistics*, 8, 439-453. https://doi.org/10.1162/tacl_a_00325

Lau, J. H., & Baldwin, T. (2016). The sensitivity of topic coherence evaluation to topic cardinality. *Proceedings of the 2016 Conference of the North American Chapter of the Association for Computational Linguistics: Human Language Technologies* (pp. 483-487). Association for Computational Linguistics.

Řehůřek, R., & Sojka, P. (2010). Software framework for topic modelling with large corpora. *Proceedings of the LREC 2010 Workshop on New Challenges for NLP Frameworks* (pp. 45-50). ELRA.

Röder, M., Both, A., & Hinneburg, A. (2015). Exploring the space of topic coherence measures. *Proceedings of the Eighth ACM International Conference on Web Search and Data Mining* (pp. 399-408). https://doi.org/10.1145/2684822.2685324
