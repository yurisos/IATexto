---
label: "Dendrograma"
kicker: "Etapa 08 · Resultados"
keywords: "dendrograma árbol jerárquico enlace promedio upgma coseno distancia final previo a la fusión chd similitud divisiones χ²/T unión términos de la unión n-tf-idf"
---

El dendrograma muestra la proximidad jerárquica entre los tópicos por el **enlace promedio** (UPGMA) sobre la distancia 1 − coseno entre los centroides (el coseno centrado descrito en la [Etapa 06](../06-modelagem-de-topicos.md)). Cada unión queda a la altura de 1 − la similitud media entre los tópicos de los dos lados, y el globo del punto de la unión muestra los dos valores.

## Final y previo a la fusión

Dos botones, encima del árbol, eligen el árbol mostrado: **Final** muestra los tópicos del modelo actual y **Previo a la fusión**, habilitado solo después de una fusión en la [Etapa 07](../07-refinamento.md), muestra la figura con los datos y las etiquetas del modelo inicial. En el árbol previo a la fusión, las líneas quedan en gris y la barra de cada tópico recibe el color del tópico final que reunió sus documentos.

Las palabras de cada unión son las de mayor TF-IDF medio en los documentos de los tópicos agrupados, el mismo criterio del N-TF-IDF.

## Clic

Hacer clic en la etiqueta, en la barra o en el punto de un tópico abre sus documentos. En el árbol previo a la fusión, el clic abre los documentos del tópico inicial, marcados y ordenados por las palabras de ese tópico (el N-TF-IDF recalculado sobre sus documentos), cada uno con la marca del tópico en el que está actualmente. El subtítulo indica los tópicos a los que fueron los documentos. "No clasificado" cuenta los que una exclusión posterior a la fusión retiró de los tópicos.

## Árbol de la CHD

Cuando los tópicos resultan de la CHD, los botones **CHD · Similitud** alternan el árbol. En el árbol de la CHD, cada escalón es una división, con la primera arriba, y el punto de cada una muestra el χ²/T entre las clases resultantes. Cada χ²/T se calcula en la submatriz de su división, de modo que los valores no son comparables como distancias. Solo aparecen las divisiones entre clases retenidas y, después de una fusión que no reúne una rama entera, solo queda disponible el árbol de similitud.
