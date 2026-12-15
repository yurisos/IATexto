---
label: "Serie temporal"
kicker: "Etapa 08 · Resultados"
keywords: "serie temporal fechas modo categórico etiquetas agrupamiento automático unidad de calendario intervalos de igual duración intervalos con la misma cantidad de documentos formato de fecha automático día primero mes primero DD/MM MM/DD documentos sin fecha globo por punto globo por período vocabulario asociado chips χ² período"
---

Muestra la frecuencia de cada tópico a lo largo del tiempo. El eje usa la variable marcada como **temporal** en la [Etapa 01](../01-banco-de-dados.md).

## Fechas o números

La serie usa la variable marcada como **temporal** en la [Etapa 01](../01-banco-de-dados.md). Con el formato **Ordinal (números en orden creciente)**, los valores se leen como números, como años u olas de recolección, y la serie sigue el orden numérico. En los demás formatos, los valores se leen como fechas.

El formato **Automático** distingue `DD/MM/AAAA` de `MM/DD/AAAA` leyendo la columna en los dos órdenes y adoptando el que reconoce más valores. En caso de empate, como en las fechas ISO o en una columna en la que todo día es menor o igual a 12, prevalece el orden con el mes primero. El selector de formato, en la configuración de la serie, define un formato explícito.

## Agrupamiento

- **Automático** (predeterminado): agrupa por unidad de calendario, elegida por el intervalo que cubren las fechas. Hasta 2 meses, el agrupamiento es por día, hasta 1 año, por semana, hasta 5 años, por mes, hasta 20 años, por trimestre y, por encima de eso, por año. Cada período empieza y termina en una frontera del calendario, como el mes entero o la semana de lunes a domingo.
- **Intervalos de igual duración**: divide el período cubierto en *n* intervalos de igual duración (de 1 a 200), con fronteras que no coinciden con el calendario. El valor 0 crea un punto por fecha distinta. Los intervalos sin documentos no aparecen.
- **Intervalos con la misma cantidad de documentos**: divide los documentos en *n* intervalos con cantidades parecidas de documentos (de 1 a 200). Donde las fechas son escasas, el intervalo cubre un período largo, y donde son frecuentes, uno corto. Los puntos quedan igualmente espaciados en el eje, y cada uno lleva la etiqueta de la primera y la última fecha que contiene. Los documentos con la misma fecha quedan siempre en el mismo intervalo, por lo que la serie puede tener menos intervalos que los pedidos, lo que se indica encima del gráfico.

El documento sin fecha reconocible se excluye solo de la serie y sigue en su tópico y en las otras pestañas. Cuando hay documentos excluidos de la serie, el Registro del proyecto recibe un aviso con el conteo. La proporción junto a cada tópico en la leyenda se refiere al corpus entero y, por eso, puede ser mayor que la suma de la curva, mientras que las frecuencias relativas usan el total de cada período.

## Globo

El globo de un punto muestra el período (el intervalo de fechas o la etiqueta), el tópico, el número de documentos del tópico en el período, la proporción que representan en el período y en el tópico a lo largo de la serie, la variación respecto al período anterior y los términos **sobrerrepresentados** y **subrepresentados** en el período dentro del tópico, con la marca de significación.

La prueba es el χ² 2×2 del vocabulario del tópico, que compara los documentos del tópico en el período con los documentos del tópico fuera de él. Los documentos del tópico sin fecha o sin valor se cuentan como fuera del período. Se prueba todo el vocabulario del tópico, con los mínimos del χ² de la aplicación. El término debe estar en al menos 3 documentos del tópico y, para considerarse sobrerrepresentado, en al menos 2 documentos del período, mientras que el subrepresentado no tiene mínimo en el período. Solo se muestran los resultados significativos (p < 0,05). Un tópico concentrado enteramente en un período no tiene base de comparación, así que el globo no presenta términos.

Los botones **Globo por punto** y **Globo por período**, a la derecha del título, cambian a un globo que reúne todos los tópicos del período bajo el cursor, del mayor al menor. En el globo por período, cada tópico muestra también la variación de la proporción respecto al período anterior, en puntos porcentuales (`20,1% (+2,2)`).

## Clic

Hacer clic en un punto abre los documentos del tópico en ese período en el panel de documentos del tópico, con el mismo orden por puntuación, las mismas marcas y el mismo color por convergencia. En el globo por período, el clic abre los documentos de la línea más cercana al cursor.

A la izquierda de **Destacar**, el botón **Vocabulario asociado · N** indica cuántos términos destacan en el período y muestra u oculta, debajo de él, una franja con esos términos, del mayor al menor χ², en el color del tópico. Cuanto más intenso el color, mayor la significación (p < 0,05, 0,01 y 0,001). La franja ocupa una línea, y el `+N` al final indica cuántos términos no cupieron y expande la franja a tres líneas con desplazamiento interno, mientras que "menos" vuelve a una línea.

El globo de cada término muestra los asteriscos y la razón n/N, es decir, cuántos de los documentos del tópico con el término están en el período, junto al valor esperado sin asociación. Hacer clic en un término filtra los documentos por él, que aparece en el texto con el resaltado de término buscado. En el paquete de resultados, solo está el globo.
