---
label: "08 · Resultados y exportación"
kicker: "Etapa 08"
keywords: "resultados visión general tópico en detalle pestañas carril renombrar etiqueta gestos ratón plotly zoom por área arrastrar doble clic 3d girar cámara nombre del tópico"
---

Reúne las visualizaciones del modelo final, después del refinamiento de la [Etapa 07](07-refinamento.md), y la exportación. El carril de tópicos a la izquierda alterna entre la **visión general**, con las visualizaciones del corpus y del modelo, y el **tópico en detalle**, con las pestañas de cada tópico.

Para renombrar un tópico, basta con hacer doble clic en su elemento del carril o hacer clic en el lápiz que aparece al pasar el ratón sobre el elemento. **Enter** confirma y **Esc** cancela. La etiqueta se graba en la máscara mostrada o, sin máscara, en las etiquetas del Original. Borrar el texto y confirmar restaura la etiqueta de base, que es la automática en el Original y la del Original en la máscara. Una máscara marcada con `⚠` no acepta renombrar en esta etapa.

## Pestañas

La barra muestra solo las pestañas abiertas. La visión general empieza con **Red de tópicos** y **Corpus**, y el tópico en detalle, con **Perfil** y **Documentos**. El **+**, al final de la barra, abre el catálogo de los resultados, con el nombre completo y una descripción de cada elemento. Un ojo en carmín indica la pestaña abierta, y un ojo tachado indica el resultado guardado en el proyecto sin pestaña. Corpus y Documentos quedan siempre al final.

El **×** de la pestaña la oculta después de una confirmación, pero el resultado sigue en el proyecto y se puede reabrir con el **+**. La opción **No volver a preguntar en esta sesión** omite la confirmación hasta que se cierre la aplicación.

Las pestañas abiertas y la pestaña activa quedan guardadas en el proyecto y son las mismas para todos los tópicos. Con un modelo nuevo, cada pestaña abierta mantiene la configuración y se recalcula al acceder a ella, mientras que una pestaña oculta vuelve sin resultado y pide una nueva configuración. Las redes, los mapas semánticos y los análisis de correspondencias son la excepción, porque sus configuraciones (los botones numerados junto al título) siguen guardadas y se recalculan al abrirlos.

Los elementos que no se aplican al corpus aparecen deshabilitados en el catálogo, con el motivo. Por ejemplo, la serie temporal exige una variable marcada como temporal en la [Etapa 01](01-banco-de-dados.md), y el Análisis de Correspondencias no se aplica a un corpus multilingüe.

| Pestaña | En el catálogo | Qué muestra |
| --- | --- | --- |
| Red de tópicos | [Red de tópicos](08-resultados/01-rede-de-topicos.md) | Tópicos, términos y variables asociadas en un solo grafo. |
| Dendrograma | [Dendrograma](08-resultados/02-dendrograma.md) | Árbol de proximidad entre los tópicos, final y previo a la fusión. |
| Mapa semántico | [Mapa semántico](08-resultados/03-mapa-semantico.md) | Documentos, tópicos, términos y variables en el mismo espacio semántico, en 2D o 3D. |
| AC | [Análisis de Correspondencias (AC)](08-resultados/04-correspondencias.md) | Tópicos, términos y variables proyectados en el mismo plano factorial. |
| Serie temporal | [Serie temporal](08-resultados/05-serie-temporal.md) | Frecuencia de los tópicos a lo largo del tiempo o de etiquetas ordenadas. |
| Red de palabras | [Red de palabras del corpus](08-resultados/06-rede-de-palavras.md) | Términos del corpus enlazados por NPMI, Jaccard, coocurrencia o similitud semántica. |
| χ² | [Asociaciones estadísticas (χ²)](08-resultados/08-associacoes.md) | Todas las asociaciones probadas entre tópicos y términos o variables. |
| Evaluación | [Coherencia y diversidad](08-resultados/09-coerencia-e-diversidade.md) | Coherencia y diversidad de los tópicos del modelo final. |
| Corpus | [Corpus textual](08-resultados/10-corpus.md) | El corpus entero en el orden original, con cada documento en el color de su tópico. |

La pestaña muestra el nombre corto. La interacción común a las tres redes está en [Redes: interacción y filtros](08-resultados/07-redes-interacao-e-filtros.md), las pestañas del tópico están en [Tópico en detalle](08-resultados/11-topico-em-detalhe.md) y el paquete de resultados está en [Exportación](08-resultados/12-exportacao.md).

El dendrograma, el mapa semántico y la serie temporal identifican el tópico de la misma forma, con el número, la etiqueta y la proporción del tópico entre los documentos clasificados (`3 · etiqueta · 18,3%`). En las leyendas del mapa y de la serie, la etiqueta se corta en 40 caracteres, y la etiqueta entera aparece en el carril de tópicos.

## Gestos en los gráficos

El ratón funciona de la misma forma en todos los gráficos que no son redes (mapa semántico, Análisis de Correspondencias, dendrograma, serie temporal y curva de coherencia):

| Gesto | 2D | 3D |
| --- | --- | --- |
| Rueda | Zoom (excepto en la curva de coherencia) | Acerca y aleja |
| Arrastrar | Mueve el plano, incluso desde un punto | Gira la escena |
| Arrastrar con el botón derecho | Mueve el plano | Mueve la escena |
| Ctrl + arrastrar | **Zoom por área**, con el rectángulo dibujado como nueva vista | Mueve la escena |
| Shift + arrastrar | Zoom por área, como el Ctrl | Gira la escena |
| Doble clic | Vuelve al encuadre inicial | Vuelve a la cámara inicial |

El cursor indica el efecto del gesto: mano abierta en el fondo, mano cerrada durante el arrastre, mano de clic sobre lo que abre un panel y mira con el Ctrl pulsado. Los gráficos no tienen barra de herramientas, y la imagen y los datos se exportan con el icono de descarga del encabezado (ver [Exportación](08-resultados/12-exportacao.md)). Los gestos de las redes están en [Redes: interacción y filtros](08-resultados/07-redes-interacao-e-filtros.md).
