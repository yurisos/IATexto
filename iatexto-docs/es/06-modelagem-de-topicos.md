---
label: "06 · Modelado de tópicos"
kicker: "Etapa 06"
keywords: "hdbscan agrupamiento min_cluster_size min_samples leaf_size eom leaf número de tópicos no clasificados outliers ruido supervisado bertopic top n palabras por tópico top_n_words ponderar por la rareza entre tópicos idf entre tópicos n-tf-idf n-simi top2vec χ² chi-cuadrado palabras características centroide proximidad semántica coseno centrado etiquetas por chd reinert clasificación jerárquica descendente iramuteq clases mincl tamaño mínimo de la clase heterogeneidad ratinaud numeración de los tópicos"
---

Agrupa los documentos en categorías a partir de los vectores de la [Etapa 05](05-representacao-semantica.md) y extrae el vocabulario característico de cada tópico. El método se define en **Método de agrupamiento**:

- **HDBSCAN** (*Hierarchical Density-Based Spatial Clustering of Applications with Noise*, predeterminado; Campello, Moulavi & Sander, 2013; McInnes, Healy & Astels, 2017): identifica regiones densas de documentos cercanos entre sí en el espacio semántico reducido por el UMAP. El algoritmo construye una jerarquía de agrupamientos, de los más densos a los menos densos, y selecciona en ella los grupos que forman los tópicos. Los documentos fuera de esos grupos quedan no clasificados.
- **CHD** (Clasificación Jerárquica Descendente): reproduce el algoritmo del método Reinert implementado en IRaMuTeQ.
- **Supervisado**: cada valor de una variable de tipo tópico ([Etapa 01](01-banco-de-dados.md)) define los documentos agrupados en el mismo tópico.

En los tres métodos, el vocabulario característico se extrae de la misma forma. Los tópicos se numeran de 1 a K.

## HDBSCAN

El número de tópicos no es fijo, y la granularidad de los resultados depende, principalmente, del **tamaño mínimo del tópico**, cuyo valor inicial es el 1% de los documentos. Los valores menores tienden a generar más tópicos y menos documentos no clasificados, mientras que los valores mayores generan menos tópicos y más documentos no clasificados.

| Parámetro | Qué hace |
| --- | --- |
| `min_samples` | Cuántos vecinos cercanos necesita un documento para entrar en el núcleo de una región densa. Los valores mayores tienden a producir más documentos no clasificados. Predeterminado 3. |
| Criterio de selección | Define cómo se eligen los tópicos en la jerarquía. EOM (*excess of mass*, predeterminado) selecciona los grupos más estables, lo que favorece tópicos mayores. Leaf selecciona las hojas de la jerarquía, es decir, los grupos más finos, y produce más tópicos, menores y de tamaños más parecidos. |
| `leaf_size` | Puntos por nodo del árbol de búsqueda de vecinos. Predeterminado 15. Puede alterar el tópico de algunos documentos. |

## Vocabulario característico

| Lista | Criterio |
| --- | --- |
| **N-TF-IDF** | TF-IDF medio del término en los documentos del tópico, dividido por el mayor valor en el tópico. |
| **N-Simi** | Similitud de coseno entre el vector del término y el centroide del tópico (Angelov, 2020). Tienen prioridad los términos presentes en más del 10% de los documentos del tópico, y la lista se completa con los presentes en más del 5%, luego el 1%, y por último en al menos 2 documentos. |
| **χ²** | Sobrerrepresentación del término en el tópico (Reinert, 1983); ver [Asociaciones (χ²)](08-resultados/08-associacoes.md). |

En las tres listas, solo se incluyen los términos presentes en al menos 2 documentos del tópico.

| Parámetro | Qué hace |
| --- | --- |
| Términos por tópico (N-TF-IDF y N-Simi) | Número máximo de términos de las listas N-TF-IDF y N-Simi. Predeterminado 10. |
| Términos por tópico (χ²) | Número máximo de términos de la lista χ² de cada tópico. Predeterminado 100. |
| Ponderar por la rareza entre tópicos | Multiplica el N-TF-IDF por el IDF entre tópicos del C-TF-IDF de BERTopic (Grootendorst, 2022), que reduce el peso de los términos más frecuentes en el conjunto de los tópicos. Desactivada por defecto. |

### Similitud semántica

El N-Simi y otros cálculos basados en la similitud de vectores de documentos, términos y tópicos usan el coseno entre los vectores originales centrados, y no los reducidos por el UMAP. Los vectores de los documentos y los centroides se centran en la media de los documentos, y los vectores de los términos, en la media de los términos. El coseno va de −1 a 1, y 0 es neutro. El centroide del tópico es la media de los vectores de sus documentos.

### Etiquetas automáticas

La etiqueta automática de cada tópico reúne los siete primeros términos de una de las tres listas (predeterminada: N-TF-IDF). El selector **Etiquetas por** cambia la lista sin rehacer el modelado; las etiquetas editadas en la Etapa 07 y las máscaras se superponen a ella.

## CHD (método Reinert)

La Clasificación Jerárquica Descendente (Reinert, 1983, 1990) sigue el algoritmo de IRaMuTeQ 0.8 alpha 7 (Ratinaud, 2014). La matriz documento × término registra la presencia y la ausencia de los términos de la [Etapa 03](03-pre-processamento.md) con al menos 3 ocurrencias en el corpus. Cada partición divide una clase en dos, siguiendo tres pasos:

1. los documentos de la clase se ordenan por su coordenada en el primer factor de un Análisis de Correspondencias de la matriz de la clase, y el corte elegido es el que produce el mayor χ² de la tabla que cruza los dos grupos con los términos;
2. los documentos cambian de grupo, uno a uno, mientras el cambio aumente el valor de χ²;
3. los términos significativamente subrepresentados en cada grupo dejan de considerarse en las divisiones siguientes de ese grupo.

En la división de una clase, solo se consideran los términos presentes en más de tres de sus documentos. Al final, una clase terminal por debajo del tamaño mínimo se reúne con su clase de origen cuando esta alcanza el mínimo y ninguna otra de sus descendientes se mantuvo. Si no, sus documentos quedan no clasificados.

| Parámetro | Qué hace |
| --- | --- |
| Número de clases terminales | Predeterminado 10. El número final de tópicos suele ser menor. |
| Tamaño mínimo de la clase | Automático: total de documentos de la [Etapa 02](02-unidade-de-analise.md) dividido por el número de clases terminales, como en IRaMuTeQ. |
| Próxima división | Tamaño (predeterminado): divide siempre la clase mayor. Heterogeneidad: divide la de vocabulario más heterogéneo (Ratinaud, 2018). |

Con la CHD, el dendrograma puede mostrar el árbol de las divisiones, y la reducción de los no clasificados ([Etapa 07](07-refinamento.md)) no se aplica.

## Referencias

Angelov, D. (2020). *Top2Vec: Distributed representations of topics*
(arXiv:2008.09470). arXiv. https://doi.org/10.48550/arXiv.2008.09470

Campello, R. J. G. B., Moulavi, D., & Sander, J. (2013). Density-based
clustering based on hierarchical density estimates. In J. Pei, V. S. Tseng,
L. Cao, H. Motoda, & G. Xu (Eds.), *Advances in knowledge discovery and data
mining* (pp. 160-172). Springer. https://doi.org/10.1007/978-3-642-37456-2_14

Grootendorst, M. (2022). *BERTopic: Neural topic modeling with a class-based
TF-IDF procedure* (arXiv:2203.05794). arXiv.
https://doi.org/10.48550/arXiv.2203.05794

McInnes, L., Healy, J., & Astels, S. (2017). HDBSCAN: Hierarchical density
based clustering. *Journal of Open Source Software*, 2(11), 205.
https://doi.org/10.21105/joss.00205

Ratinaud, P. (2014). *IRAMUTEQ: Interface de R pour les Analyses
Multidimensionnelles de Textes et de Questionnaires* [Software].
http://www.iramuteq.org

Ratinaud, P. (2018). Amélioration de la précision et de la vitesse de
l'algorithme de classification de la méthode Reinert dans IRaMuTeQ. In D. F.
Iezzi, L. Celardo, & M. Misuraca (Eds.), *JADT' 18: Proceedings of the 14th
International Conference on Statistical Analysis of Textual Data* (Vol. 1,
pp. 616-625). UniversItalia.

Reinert, M. (1983). Une méthode de classification descendante hiérarchique:
Application à l'analyse lexicale par contexte. *Cahiers de l'Analyse des
Données*, 8(2), 187-198.

Reinert, M. (1990). Alceste, une méthodologie d'analyse des données
textuelles et une application: Aurelia de Gérard de Nerval. *Bulletin de
Méthodologie Sociologique*, 26(1), 24-54.
https://doi.org/10.1177/075910639002600103
