---
label: "Máscaras"
kicker: "Etapa 07 · Refinamiento"
keywords: "máscaras"
---

## Máscaras de etiquetas

Una **máscara** es un conjunto con nombre de etiquetas alternativas para el mismo análisis, por ejemplo en otro idioma o con otro sistema de categorías. Cada máscara es un botón en la barra de la pestaña Máscaras, y el botón **+** crea una nueva, vacía o llena con las etiquetas del Original.

Hacer clic en el botón abre la máscara para edición sin alterar los resultados. El interruptor **mostrar en los resultados** aplica la máscara abierta sobre las etiquetas del Original en toda la aplicación y en las exportaciones. El botón de la máscara mostrada lleva un icono de ojo y, sin máscara mostrada, los resultados usan el **Original**, que reúne las etiquetas editadas en las pestañas Tópicos y Fusión y las etiquetas automáticas.

- **Ámbitos.** Tópicos, Tópicos previos a la fusión (después de una fusión), Vocabulario y Variables son subpestañas, cada una con su cobertura ("12/40"). La búsqueda y el filtro **todos · pendientes · con etiqueta** actúan en la subpestaña abierta, y **Guardar** las guarda todas.
- **El campo vacío** hereda la etiqueta del Original. Nada se graba antes de guardar.
- **Hoja de cálculo.** Los iconos de carga y de descarga importan y exportan las etiquetas, con una fila por tópico, por término del núcleo del vocabulario y por valor de variable, junto a la etiqueta automática. La importación acepta también términos fuera del núcleo.
- **Menú ☰.** Reúne renombrar, duplicar, llenar los tópicos vacíos con el Original, **limpiar** la subpestaña abierta y **limpiar todo**, con confirmación. La papelera elimina la máscara, también con confirmación.
- **Nueva ejecución de la [Etapa 06](../06-modelagem-de-topicos.md).** Las máscaras de tópico reciben la marca `⚠`, porque el modelado renumera los tópicos. Las etiquetas se mantienen, pero solo vuelven a aplicarse después de revisadas y guardadas.

En la [Etapa 08](../08-resultados.md), una píldora junto al menú de exportación muestra la máscara mostrada y permite cambiarla.

### Máscara de variables

El ámbito **Variables** separa las variables **categóricas**, que se pueden asociar a los tópicos, de las **descriptivas**, que aparecen en la pestaña Corpus, en la línea de variables y en el globo del mapa semántico, pero no caracterizan tópicos.

Cada variable tiene un campo para el **nombre**, en el encabezado, y un campo por **valor**. El nombre se aplica a todos los valores sin etiqueta propia. Por ejemplo, cambiar "Gênero" por "Género" produce "Género: fem" y "Género: masc". La variable booleana tiene un único campo, el del valor verdadero, que es el que se prueba con el χ². El pie lista las variables que no aparecen en ningún resultado, con el motivo (valor único o todos los valores por debajo del mínimo de ocurrencias).

La máscara se indexa por el valor original, y no por el texto abreviado en pantalla, de modo que cambiar el límite de caracteres de las etiquetas de variable en la [Etapa 01](../01-banco-de-dados.md) no la altera. El filtro de la pestaña Corpus, la búsqueda de textos por variable y los datos exportados usan la etiqueta de origen, que también aparece en el globo. El informe metodológico y el paquete de resultados siguen la máscara mostrada en el momento de la exportación.

### Máscara de vocabulario

El ámbito **Vocabulario** empieza por el **núcleo**, que reúne los términos característicos de algún tópico. El selector junto a la búsqueda ordena la lista **por tópico** (predeterminado, con un bloque por tópico), en orden **alfabético** o **por N**, el número de documentos clasificados en que aparece el término. Los términos fuera del núcleo se incluyen mediante la búsqueda, que los muestra como `+ término`.

Dos términos pueden recibir la misma etiqueta (la pantalla avisa de la coincidencia), pero siguen separados en los datos y en los conteos. La etiqueta de un término que sale del vocabulario (por un cambio de `min_df`, de las palabras vacías o de la lematización) sigue grabada y vuelve a aplicarse cuando el término regresa. Un aviso en la parte superior del ámbito informa cuántas etiquetas están en esa situación y ofrece limpiarlas. El panel de textos del término, la búsqueda y los datos exportados usan el término de origen.

La nube, las redes de palabras y el plano del Análisis de Correspondencias informan en el pie cuántos de los términos dibujados tienen traducción en la máscara mostrada.
