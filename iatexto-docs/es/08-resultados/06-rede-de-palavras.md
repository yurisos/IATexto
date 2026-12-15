---
label: "Red de palabras"
kicker: "Etapa 08 · Resultados"
keywords: "red de palabras corpus npmi jaccard coocurrencia semántica ventana de contexto documento ventana deslizante top-n conteo mínimo máximo hub n-gramas tópico de pertenencia color no clasificados pestaña grafito corpus general bouma"
---

La red de palabras del corpus enlaza los términos del vocabulario por una de cuatro métricas. Cada red se crea con el **+** junto al título, con la **métrica** elegida en la parte superior del formulario, y se convierte en un botón numerado, junto al título, con el número y la sigla de la métrica ("1 · NPMI", "2 · Cooc", "3 · Sem", "4 · Jacc"). El globo de ese botón informa la métrica, la ventana y el número de términos. El formulario de una red nueva parte de la configuración de la red en pantalla. Las reglas de los botones numerados, los gestos, los filtros y las centralidades son comunes a las tres redes y están en [Redes: interacción y filtros](07-redes-interacao-e-filtros.md).

## Formulario

| Parámetro | Predeterminado | Qué hace |
| --- | --- | --- |
| Métrica | elegida al crear | NPMI, Jaccard, coocurrencia o semántica. No se puede cambiar después de creada la red. |
| Ventana de contexto | 5 (0 a 20) | La unidad de conteo. En 0, es el documento entero, y a partir de 1 (k) es una ventana deslizante de k + 1 términos. |
| Máximo de términos | 200 (hasta 1000) | Número de términos incluidos en la red. |
| Conteo mínimo | 3 | Número mínimo de documentos para que el término se incluya. |
| Conteo máximo | 0 (sin límite) | Número máximo de documentos, que excluye los términos presentes en casi todos los documentos. |
| Árbol máximo, enlaces complementarios, percentiles, comunidades | · | Ver [Redes: interacción y filtros](07-redes-interacao-e-filtros.md). |
| Escala de los nodos, ancho y contraste de los enlaces, forma de los nodos | · | Alteran solo el dibujo. |

El algoritmo de la física se elige en el panel **Configuración** de la propia red.

## Métricas

### Coocurrencia

El peso se define por el número de **documentos** en que los dos términos aparecen a k términos o menos uno del otro o, con la ventana en 0, en el mismo documento. Cada documento se cuenta una vez, aunque el par se repita en él.

### NPMI

El NPMI (Bouma, 2009) compara cuántas veces aparecen juntos dos términos con cuántas aparecerían si fueran independientes. La **ventana de contexto** define la unidad de conteo, que es la misma en el conteo de cada término y en el del par.

- **Ventana 0.** Cada documento es una unidad.
- **Ventana k ≥ 1.** Una ventana de k + 1 términos recorre cada documento, un término a la vez y sin pasar de un documento a otro, y cada posición es una unidad. Un documento con hasta k + 1 términos cuenta como una sola ventana. Dos términos quedan en la misma ventana cuando aparecen a k términos o menos uno del otro, de modo que un par cercano aparece en más ventanas que un par distante.

El NPMI va de −1 a 1. El valor 1 indica términos que solo aparecen juntos, 0 indica coocurrencia igual a la esperada por azar, y los valores negativos indican términos que tienden a no aparecer juntos. Un par que nunca coocurre recibe 0 y no forma enlace. Por ejemplo, en 82.923 documentos, un término presente en 2.000 y otro en 1.500 coincidirían en unos 36 documentos por azar. Si aparecen juntos en 40, el NPMI es 0,01, y si aparecen juntos en 20, es −0,07.

### Jaccard

El índice de Jaccard (Jaccard, 1901) es la proporción de las unidades con alguno de los dos términos en que ambos aparecen juntos.

El índice usa las mismas unidades y conteos del NPMI y va de 0 a 1. A diferencia del NPMI, no descuenta el azar, de modo que todo par que coocurre tiene J mayor que 0, y penaliza las frecuencias desiguales. Por ejemplo, un término raro que siempre aparece junto a un término frecuente tiene J bajo y NPMI alto. Con la ventana en 0 y el documento como segmento de texto, el resultado es el índice de Jaccard del análisis de similitud de IRaMuTeQ.

### Semántica

La fuerza del enlace es el coseno centrado entre los vectores de los términos (ver [Similitud semántica](../06-modelagem-de-topicos.md)), y la ventana no se usa. En Doc2Vec, un término sin vector no tiene enlace semántico.

### Reglas comunes del conteo

- El conteo se hace en el **texto procesado**, después de la eliminación de las palabras vacías, de la lematización y de los demás procedimientos, de modo que la distancia se mide en los términos que quedaron y un n-grama ocupa la posición de su primera palabra.
- Un término repetido dentro de la ventana se cuenta una vez, porque la medida considera la presencia y no la frecuencia.
- El valor de un par no depende del número máximo de términos.
- Todo enlace muestra en la tarjeta y en la exportación los tres valores contados en el texto, es decir, la coocurrencia (N), el NPMI y el Jaccard del par, con la ventana de la red.
- **N-gramas y palabras que los componen.** En las cuatro métricas, el par formado por un término y otro contenido en él ("banco" y "banco central") no forma enlace ni puente y no se considera en las medidas, porque esos términos coocurren por construcción. En Doc2Vec, además, el vector del n-grama es la media de los vectores de sus palabras. Los demás enlaces del n-grama se mantienen, y la superposición parcial ("banco central" y "central europeo") se sigue contando.

## Color del término

Con el color por **tópico de pertenencia**, un término del vocabulario de más de un tópico recibe el color del tópico en el que tiene el mayor **N-TF-IDF bruto**, es decir, el TF-IDF medio en los documentos del tópico, multiplicado por el IDF entre tópicos cuando el modelo usa esa ponderación.

## Panel de textos y no clasificados

El clic en un término o enlace abre el panel de textos, con una pestaña por tópico de pertenencia. Cuando el modelo tiene no clasificados, la última pestaña, en grafito, es **No clasificados** y reúne los documentos con el término que el modelo dejó sin tópico. En esa pestaña, la lista sigue el orden del corpus, sin puntuación, vocabulario característico ni marcas de cursiva (N-Simi), subrayado (N-TF-IDF) y negrita (χ²). La línea de variables se mantiene entera, sin marca de asociación.

El término que no pertenece a ningún tópico mantiene la pestaña **Corpus general**, con todos los textos que lo contienen. El paquete de resultados incluye todas las redes del corpus.

## Referencias

Bouma, G. (2009). Normalized (pointwise) mutual information in collocation
extraction. *Proceedings of the Biennial GSCL Conference 2009* (pp. 31-40).
Gunter Narr.

Jaccard, P. (1901). Étude comparative de la distribution florale dans une
portion des Alpes et du Jura. *Bulletin de la Société Vaudoise des Sciences
Naturelles*, 37, 547-579.
