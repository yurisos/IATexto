---
label: "Tópico en detalle"
kicker: "Etapa 08 · Resultados"
keywords: "perfil del tópico vocabulario variables asociadas f/F n/N n% n-tf-idf n-simi χ² significación unión de las tres listas doble clic documentos característicos textos representativos marca en línea marcar destacar convergencia negrita cursiva subrayado puntuación de representatividad normalización pivotada ordenación vocabulario asociado chips panel de término categoría especificidades línea de variables red de palabras del tópico npmi local jaccard coocurrencia semántica documentos del tópico top-n configuración compartida nube de palabras wordcloud tamaño n-tf-idf color convergencia svg vectorial descargar semilla fija"
---

En el carril de tópicos, hacer clic en un tópico abre sus pestañas. **Perfil** y **Documentos** (título Documentos característicos) empiezan abiertas, y Red de palabras y Nube de palabras se abren con el **+**, como las pestañas de la visión general (ver [Pestañas](../08-resultados.md#pestanas)). Documentos queda siempre al final. Las pestañas abiertas son las mismas para todos los tópicos, de modo que cambiar de tópico mantiene la pestaña.

## Perfil

La pestaña **Perfil** muestra lo que caracteriza al tópico, en tres botones junto al título, **Vocabulario**, **Variables asociadas** y **Subrepresentados**. El segundo botón solo aparece cuando el tópico tiene alguna variable asociada, y el tercero, cuando tiene algún término o variable subrepresentado. El nombre sigue a IRaMuTeQ, que llama perfil de una clase a las dos primeras listas.

### Vocabulario

Los términos característicos del tópico, con f/F, n/N, N-TF-IDF, N-Simi, χ² y significación, inicialmente ordenados por el N-TF-IDF. La tabla es la **unión** de las tres listas de la [Etapa 06](../06-modelagem-de-topicos.md), y el término incluido por un criterio aparece aunque no tenga valor en los otros. Por eso, el número de filas puede diferir de "Términos por tópico" de la Etapa 06. Hacer clic en un término abre los textos del tópico que lo contienen.

### Variables asociadas

Las variables que el χ² indica como sobrerrepresentadas en el tópico, con n, N, n%, χ² y significación. La variable aparece como en la pestaña Asociaciones, en el formato `*variable: valor` o solo `*variable` en la variable booleana. Hacer clic en una fila abre los textos del tópico con esa variable. Las variables no tienen frecuencia (f/F), N-TF-IDF ni N-Simi, porque son atributos del documento y aparecen una vez por documento.

### Subrepresentados

Los términos y las variables con χ² **negativo y significativo** en el tópico, en una única tabla con término o variable, n, N, n%, **esperado**, χ² y significación. La variable aparece en negrita y con el `*` de la pestaña Asociaciones, y ordenar por la primera columna separa las variables de los términos. Cuando hay los dos tipos, los botones **Todos · Términos · Variables**, junto a la búsqueda, muestran solo un grupo, y el orden y la búsqueda se aplican dentro de él. La descarga incluye la tabla entera, en el orden de la pantalla. Al cambiar de tópico, cada tabla mantiene su orden, y esta mantiene también el grupo.

El esperado es el n que tendría el tópico sin asociación, calculado como el N del elemento multiplicado por la proporción del tópico entre los documentos clasificados. No hay mínimo de n, de modo que un término frecuente que nunca aparece en el tópico (n = 0) es la subrepresentación más fuerte. La tabla empieza por el χ² más negativo. Hacer clic en una fila abre el mismo panel de la celda del tópico en la pestaña Asociaciones y, con n = 0, la pestaña del tópico queda vacía y la pestaña Corpus general muestra dónde aparece el elemento.

### Reglas comunes

Las tres tablas tienen búsqueda, ordenación por cualquier columna, encabezado fijo e icono de descarga. Vocabulario y Variables asociadas siguen la misma regla, con **asociación positiva, significativa y presente en al menos 2 documentos del tópico** (ver [Asociaciones (χ²)](08-associacoes.md)). Las asociaciones no significativas aparecen solo en la pestaña Asociaciones (χ²). F y N cuentan los documentos clasificados, tanto en los términos como en las variables.

## Documentos característicos

La pestaña lista los documentos del tópico, del más al menos representativo, con el vocabulario característico marcado en el texto. La pestaña y los paneles de textos abiertos desde las redes, los gráficos y las tablas usan la misma pantalla, con la misma búsqueda, paginación y marca. El ⚙ de la pestaña define el número de documentos mostrados, que es el mismo del paquete de resultados (ver [Exportación](12-exportacao.md)). El icono de descarga, junto al ⚙ y en la parte superior del panel del tópico, exporta los documentos de la pantalla, con la búsqueda, en HTML, Alceste/IRaMuTeQ, CSV o JSON (ver [Conjuntos de documentos](12-exportacao.md#conjuntos-de-documentos)).

### Marca

Dos controles quedan fijos en la parte superior de la lista:

| Control | Qué hace |
| --- | --- |
| **Marcar** | Activa y desactiva cada criterio, con su marca tipográfica: **χ² en negrita**, *similitud (N-Simi) en cursiva* y N-TF-IDF subrayado. |
| **Destacar** | Colorea el fondo según la **convergencia**, con un tono suave para una marca y un tono fuerte para tres. |

Un criterio desactivado en **Marcar** deja de contar también para el color de **Destacar**.

En los paneles abiertos desde un **término** (textos con el término o textos de un enlace), el término buscado recibe un contorno en el color del tópico cuando Destacar está activado, discontinuo en los enlaces en que el otro término no está cerca. Con Destacar desactivado, el término buscado recibe fondo.

La elección es única por proyecto, se aplica a la pestaña y a los paneles y se mantiene entre sesiones.

**Línea de variables.** Cada texto muestra los valores de variable del documento, y los que el χ² asoció al tópico aparecen en negrita. Solo se marca la sobrerrepresentación.

### Vocabulario asociado en los paneles

Los paneles de término y de variable muestran en cada pestaña el **Vocabulario asociado**, con el botón, la franja de términos y el filtro descritos en [Serie temporal](05-serie-temporal.md). La lista reúne los términos sobrerrepresentados en los documentos con el término o la variable consultados, en comparación con los demás documentos de la pestaña. En una pestaña de tópico, la comparación se hace con los demás documentos del tópico y, en la pestaña Corpus general, con el resto del corpus, incluidos los no clasificados. Para una variable, este último caso corresponde al análisis de especificidades de la variable, independiente del modelo. El documento sin valor en la variable se considera sin el valor. La prueba es el χ² 2×2, con el término presente en al menos 3 documentos de la referencia y 2 del conjunto. En el panel de término, el propio término no aparece en la lista. Hacer clic en un término de la franja filtra los documentos por él, solo en la pestaña en que se eligió. El icono de descarga al final de la franja exporta la lista entera, con los subrepresentados (ver [Exportación](12-exportacao.md)). La franja no existe en el paquete de resultados.

### Orden de los documentos

Todo documento retenido recibe una **puntuación de representatividad** en su tópico, entre 0 y 1. Es la misma puntuación en todas las consultas de texto (textos del tópico, textos con un término, textos de un enlace y textos de una variable), de modo que el término consultado filtra los documentos, pero no altera el orden.

Cada criterio (N-TF-IDF, N-Simi y χ²) produce su puntuación en tres pasos:

1. **Pesos de los términos.** Los términos característicos reciben el peso atribuido por el criterio, es decir, el N-TF-IDF (ya dividido por el mayor del tópico), el N-Simi (el coseno con el centroide) o el χ² dividido por el mayor χ² del tópico.
2. **Afinidad del documento.** Producto entre el vector TF-IDF del documento y el vector de pesos.
3. **Longitud.** La división usa la **normalización pivotada** (Singhal, Buckley & Mitra, 1996), con pendiente 0,3, intermedia entre el coseno, que favorece el documento corto, y la suma bruta, que favorece el largo.

El resultado de cada criterio se divide por el mayor valor del tópico, y la puntuación final es la **media de los tres**. La puntuación 1,000 solo la alcanza el documento más representativo por los tres criterios a la vez. Las puntuaciones no son comparables entre tópicos, porque la división por el mayor valor se hace dentro de cada tópico. Las tres columnas por criterio aparecen junto a la puntuación.

El documento no clasificado no recibe puntuación, y las pestañas de los no clasificados y del Corpus general siguen el orden del corpus.

## Red de palabras

La red de palabras del tópico enlaza los términos de los documentos del tópico, con las mismas métricas y el mismo formulario de la [red de palabras del corpus](06-rede-de-palavras.md), con las siguientes diferencias.

- **Las unidades de conteo son solo los documentos del tópico.** El NPMI y el Jaccard son locales, de modo que un término presente en casi todo el tópico queda cerca de 0 con todos los demás. En un enlace entre términos raros, el N del enlace muestra en cuántos documentos se apoya, y el conteo mínimo excluye esos términos.
- **Máximo de términos.** El predeterminado es 50, hasta 500.
- **La misma red se aplica a todos los tópicos.** Cambiar de tópico mantiene la red en pantalla, aplicada al nuevo tópico.
- **Todos los nodos tienen el color del tópico.**
- **Configuración compartida.** Los filtros de la red se pueden aplicar a todos los tópicos (ver [Redes: interacción y filtros](07-redes-interacao-e-filtros.md)).

El paquete de resultados incluye las redes del tópico para cada tópico exportado.

## Nube de palabras

La nube reúne los términos de las tres listas del tópico. El tamaño de cada término es proporcional al **N-TF-IDF** en el tópico, ponderado por la rareza entre tópicos cuando la opción está activada en la [Etapa 06](../06-modelagem-de-topicos.md), y no a la frecuencia. Un término de la lista χ² aparece en la nube y solo queda grande si también tiene un N-TF-IDF alto. El color indica la convergencia entre los tres criterios (N-TF-IDF, N-Simi y χ²). El mismo criterio se aplica a la nube del nodo de la red de tópicos.

### Imagen y datos

El icono de descarga del encabezado, junto al ⚙, exporta la nube en PNG, tal como está en la pantalla, o en SVG, con cada término como texto y la fuente incrustada, editable en Inkscape o Illustrator. La disposición de las palabras usa una semilla fija, de modo que el archivo reproduce la nube de la pantalla. Los datos incluyen todos los términos del tópico, con el N-TF-IDF, el número de criterios que coinciden y la indicación de si el término cupo o no en la nube (ver [Exportación](12-exportacao.md)).

## Referencias

Singhal, A., Buckley, C., & Mitra, M. (1996). Pivoted document length
normalization. *Proceedings of the 19th Annual International ACM SIGIR
Conference on Research and Development in Information Retrieval* (pp. 21-29).
https://doi.org/10.1145/243199.243206
