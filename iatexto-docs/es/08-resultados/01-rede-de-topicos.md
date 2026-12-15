---
label: "Red de tópicos"
kicker: "Etapa 08 · Resultados"
keywords: "red de tópicos enriquecida grafo tópicos términos categorías variables χ² similitud entre tópicos enlaces bruto escalado nube en el nodo contraste de la nube comunidades tarjetas física filtros color del término"
---

La red de tópicos reúne, en un solo grafo, los tópicos, sus términos característicos y las variables asociadas a cada uno. Los enlaces entre tópicos indican la similitud entre los centroides (el coseno centrado descrito en la [Etapa 06](../06-modelagem-de-topicos.md)), los enlaces entre tópico y término indican el N-TF-IDF, el N-Simi y el χ², y los enlaces entre tópico y variable indican el χ² de la asociación.

## Crear y configurar

Las redes de tópicos se crean con el **+** junto al título y siguen las reglas de los botones numerados descritas en [Redes: interacción y filtros](07-redes-interacao-e-filtros.md). El botón de cada red muestra solo el número, y su globo resume la configuración. Cada red tiene física y filtros propios y no se graba en disco, así que, al reabrirse, se recalcula con las posiciones, la congelación y el zoom vigentes.

| Parámetro | Predeterminado | Qué hace |
| --- | --- | --- |
| Términos por tópico | 10 (0 a 50) | Número de términos de cada tópico incluidos como nodos, elegidos por la suma de N-TF-IDF, N-Simi y χ². |
| Variables por tópico | 5 (0 a 50) | Número de variables asociadas incluidas como nodos, con "Variables" activado. La elección de variables y valores es la misma del [Análisis de Correspondencias](04-correspondencias.md). |
| Conteo mínimo | tópicos 5, términos 3, variables 3 | Número mínimo de documentos para que el nodo se incluya. |
| Percentiles | corte de base 0, complementarios 80 | Ver [Redes: interacción y filtros](07-redes-interacao-e-filtros.md). |
| Árbol máximo | activado | Reduce los enlaces entre tópicos al árbol de expansión máximo. |
| Enlaces complementarios | desactivados | Reintroducen, después del árbol, los pares por encima del percentil. |
| Detección de comunidades | desactivada | Agrupa los nodos con los mismos métodos de las redes de palabras. |
| Forma del nodo del tópico | · | En la forma de nube, el nodo muestra de 5 a 30 términos (predeterminado 10). |
| Contraste de la nube | 0,4 (0 a 1) | Peso del N-TF-IDF en el tamaño de los términos de la nube del nodo. En 0, el tamaño no depende de la puntuación, y el término solo disminuye cuando falta espacio. En 1, el tamaño es proporcional a la puntuación. |

El globo del nodo de tópico presenta el vocabulario característico y las **variables asociadas**, en bloques separados. Esa lista incluye todas las variables significativas en el χ², no solo las dibujadas, ya que el límite de variables por tópico restringe solo los nodos.

## Color del término enlazado a varios tópicos

El término enlazado a más de un tópico recibe el color del tópico en el que tiene el mayor **N-TF-IDF bruto**, es decir, el TF-IDF medio en los documentos del tópico, multiplicado por el IDF entre tópicos cuando el modelo usa esa ponderación.

## Valor de los enlaces

| Enlace | Valor en el globo y en la tarjeta | Grosor |
| --- | --- | --- |
| Entre tópicos | Similitud entre los centroides (coseno de −1 a 1, del que solo los valores positivos forman enlaces). | Similitud dividida por la mayor del corte por percentil de la red. Cambia con el percentil, mientras la similitud permanece igual. |
| Tópico y término | Puntuación, la media de los tres criterios, cada uno dividido por el mayor valor del tópico. La tarjeta lista los criterios, y el N-Simi y el χ² aparecen como **bruto \| escalado**. | Puntuación. |
| Tópico y variable | χ² de la asociación. La tarjeta muestra **bruto \| escalado**, en el que el escalado es el χ² dividido por el mayor χ² de variable del tópico. | χ² escalado. |

Con la opción **Etiquetas en los enlaces**, el valor aparece también en el dibujo, en los enlaces entre tópicos y entre tópico y término. Los enlaces entre tópico y variable, discontinuos, no reciben esa etiqueta, y el grosor indica la fuerza relativa.

Las centralidades y las comunidades usan el valor bruto, y el árbol máximo es el mismo con los dos. Los puentes de "Mantener la red conectada" muestran solo el valor bruto.

En las exportaciones, `peso` es el peso del dibujo, y `peso_bruto` y `peso_escalado` son el valor original y el dividido por el mayor, que quedan en blanco en los enlaces entre tópico y término, cuyo peso suma los criterios.

## Exportación

El paquete de resultados incluye cada red de tópicos en un archivo y, en las redes que dibujan el tópico como nube, las nubes de los nodos (ver [Exportación](12-exportacao.md)).
