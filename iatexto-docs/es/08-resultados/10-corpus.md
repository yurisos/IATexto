---
label: "Corpus"
kicker: "Etapa 08 · Resultados"
keywords: "pestaña corpus corpus en colores lectura texto a texto orden original franja de color número del tópico barra de composición sin vocabulario fragmentos en gris ir al texto textos por página búsqueda filtro tópicos presentes diversidad variables de contexto"
---

La pestaña **Corpus** muestra los textos en el orden original, del primero al último. La unidad de la página es el **texto**, la fila original de la base, y cada texto presenta el número, las variables de contexto y, debajo, sus documentos en secuencia, cada uno con el color del tópico en que se clasificó.

Tres señales indican el tópico de cada fragmento:

| Señal | Qué muestra |
| --- | --- |
| **Franja de color** en el margen derecho | El color del tópico, incluso en fragmentos sin ningún término marcado. |
| **Número del tópico** junto al fragmento | Hacer clic en él abre el tópico en el carril de la izquierda. El fragmento no clasificado aparece como `-1`, sin enlace. |
| **Términos marcados** en el color del tópico | La [marca](11-topico-em-detalhe.md) de los documentos característicos, con cada fragmento marcado por el vocabulario de su tópico. |

**La barra en el encabezado** de cada texto muestra su composición, con una porción por tópico proporcional al número de fragmentos. Con el ratón sobre una porción, el porcentaje aparece sobre ella y el nombre del tópico, junto a la barra.

**Los fragmentos en gris** son los [documentos excluidos por falta de vocabulario](../04-estatisticas-lexicais.md), que no se incluyeron en el modelado. Aparecen sin color y sin número, con la etiqueta *sin vocabulario*. Un texto con todos los fragmentos excluidos aparece solo con el número, porque las variables del encabezado se obtienen del primer documento del texto.

**Textos por página.** La aplicación sugiere la cantidad por el tamaño medio de los textos, con diez por página hasta mil ocurrencias, cinco hasta cinco mil y uno por encima de eso. El selector del pie sustituye la sugerencia, y el campo **ir a**, junto a la paginación, lleva a un texto por su número.

**Búsqueda.** Un texto aparece en el resultado si algún fragmento suyo contiene el término, incluso un fragmento gris, y la página muestra el texto entero.

**Filtro.** El icono junto a la búsqueda abre un filtro de cuatro criterios, combinados entre sí y con la búsqueda.

- **Tópicos presentes.** Con más de un tópico marcado, el texto debe tener al menos un documento de cada uno. Los no clasificados también están en la lista.
- **Documentos del texto.** Un rango de cantidad de documentos.
- **Diversidad.** Solo textos de un único tópico o solo textos con más de un tópico.
- **Variables de contexto.** Dentro de una variable, basta con uno de los valores marcados y, entre variables, todas deben cumplirse.

Con el filtro activado, el icono muestra un punto, y la línea superior informa el número de textos del recorte. El recorte queda guardado por proyecto.

**Descarga.** El icono de descarga, en la parte superior, exporta los textos del recorte (búsqueda y filtro), en el orden del corpus, en HTML, Alceste/IRaMuTeQ, CSV o JSON. Sin búsqueda ni filtro, el archivo contiene el corpus entero (ver [Conjuntos de documentos](12-exportacao.md#conjuntos-de-documentos)).

La pestaña existe solo en la aplicación, porque el paquete de resultados no incluye el corpus.
