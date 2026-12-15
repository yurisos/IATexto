---
label: "Mapa semántico"
kicker: "Etapa 08 · Resultados"
keywords: "mapa semántico umap 2d 3d documentos tópicos términos variables puntos bolita x círculo proyección tarjetas crear mapa globo clic etiquetas de tópico ocultar leyenda mostrar doble clic comprimir extremos log mediana desviación absoluta mediana"
---

El mapa semántico muestra documentos, tópicos, términos y variables en un espacio reducido, bidimensional (2D) o tridimensional (3D). La proyección la hace el UMAP sobre los vectores de la [Etapa 05](../05-representacao-semantica.md), con documentos y términos proyectados juntos.

| Forma | Elemento | Posición |
| --- | --- | --- |
| Círculo en el color del tópico | Documento | De la proyección |
| Círculo gris claro, más pequeño | Documento no clasificado | De la proyección |
| Círculo oscuro, con tamaño según el N | Término | De la proyección |
| Caja numerada | Tópico | Media de las posiciones de los documentos del tópico |
| "x" rojo | Variable | Media de las posiciones de los documentos clasificados con la variable |

Solo se muestran los términos característicos de algún tópico, como en el [Análisis de Correspondencias](04-correspondencias.md). N, F y las formas de cada término consideran solo los documentos clasificados. Las posiciones medias no dependen de la muestra ni de los filtros del mapa, y las variables con menos de 5 documentos clasificados no se muestran.

## Crear mapas

El **+** abre el formulario de un mapa nuevo. Cada mapa es un botón numerado, junto al título, con el número y la dimensión ("1 · 2D"), hasta 8 por proyecto. El ⚙ cambia el mapa en pantalla, y la papelera lo elimina. El formulario es el mismo del Análisis de Correspondencias:

- **Ajuste del mapa**: 2D o 3D y la compresión de los extremos.
- **Mostrar**: los elementos mostrados. Un mapa nuevo empieza con tópicos, términos y documentos, y los documentos no clasificados siempre se muestran con los demás.
- **Máximo (0 = todos)**: el número de tópicos, términos y variables mostrados, elegidos por el mayor número de documentos clasificados. El predeterminado es 300 términos y todos los tópicos y variables, y el límite de tópicos se aplica también a sus documentos. Cada campo aparece solo con el elemento marcado en **Mostrar**.
- **% documentos por tópico**: la proporción de los documentos de cada tópico dibujada en el mapa.
- **Variables**: con la opción marcada, la selección de las variables y de los valores mostrados.
- **Marcadores**: la escala y la opacidad, con valores propios para los documentos. Los no clasificados tienen la mitad de la opacidad de los demás.

Las etiquetas de términos y variables siguen la regla de *Etiquetas sin superposición* de la [Etapa 05](../05-representacao-semantica.md), alternando un término y una variable, del mayor N al menor.

## 2D o 3D

El formulario elige entre el plano (D1 × D2) y el espacio (D1 × D2 × D3). En 3D, arrastrar gira la escena, y el doble clic en un espacio vacío vuelve a la cámara inicial. El plano y el espacio vienen de dos proyecciones UMAP distintas sobre los mismos vectores, diferentes también de la reducción usada en el agrupamiento. Cada una se calcula una vez por proyecto y la reaprovechan los otros mapas y la vista previa de la [Etapa 05](../05-representacao-semantica.md).

## Leyenda

La leyenda **Mostrar**, en el mapa y en el Análisis de Correspondencias, tiene un elemento por tipo y, sangrados bajo **Tópicos**, los tópicos. Un clic oculta o muestra el elemento. **Tópicos** oculta las cajas y pliega la lista, pero los documentos siguen visibles. Un tópico de la lista oculta la caja y los documentos de ese tópico.

El doble clic deja visible solo el elemento, entre los del mismo nivel, y un nuevo doble clic los muestra todos. Lo que se ocultó no se graba, y el gráfico vuelve completo al reabrirse. Ocultar o mostrar elementos no altera el encuadre.

## Globos y clic

Un clic sobre los puntos del mapa semántico y del Análisis de Correspondencias muestra detalles.

| Punto | Globo | Clic |
| --- | --- | --- |
| Documento | tópico, inicio del texto y variables, con las variables asociadas al tópico en negrita | el documento entero, marcado |
| Tópico | el mismo del nodo de tópico de la red de tópicos: N, términos característicos con la marca de cada criterio y variables asociadas | los documentos característicos del tópico |
| Término | N (documentos), F (ocurrencias), las formas y, en el AC, la contribución a cada eje mostrado, siempre entre los documentos clasificados | los documentos con el término, a partir del Corpus general |
| Variable | N | los documentos con la variable, a partir del Corpus general |

La proximidad en el mapa es aproximada. La lista de términos más cercanos, calculada con la similitud entre los vectores originales, se encuentra en la vista previa de la [Etapa 05](../05-representacao-semantica.md).

En el paquete de resultados, los términos y las variables solo tienen el globo, porque el paquete no incluye el corpus. Cada mapa se exporta como se generó, y el ⚙ altera solo la apariencia. La vista previa de la Etapa 05 es exploratoria y no se incluye en el paquete (ver [Exportación](12-exportacao.md)).

## Etiquetas de tópico

En el mapa semántico y en el Análisis de Correspondencias, cada tópico se marca con una caja blanca con su número. Cuando dos cajas se superpondrían, se separan, y la que salió de su lugar recibe una línea fina hasta el centro de su tópico. La separación se rehace en cada zoom o giro, y la imagen exportada reproduce la pantalla.

## Comprimir extremos (log)

La opción está desactivada por defecto y existe también en el Análisis de Correspondencias y en la vista previa de la Etapa 05. En cada eje, la coordenada *x* se sustituye por signo(*x* − *m*) · log(1 + |*x* − *m*| / *d*), en el que *m* es la mediana y *d* la desviación absoluta mediana de las coordenadas de ese eje. En el mapa semántico de los resultados, *m* y *d* se calculan con todos los documentos y se aplican a todas las capas. La transformación es monótona, de modo que el orden de los puntos en cada eje se conserva y solo se reescalan las distancias, acercando a la región más densa los puntos de la periferia. El cálculo no cambia, y los ejes, la inercia y las contribuciones siguen siendo los mismos.
