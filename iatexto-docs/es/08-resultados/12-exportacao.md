---
label: "Exportación"
kicker: "Etapa 08 · Resultados"
keywords: "exportar paquete de resultados zip completo solo visualizaciones solo tablas avanzado viewer visualizador interactivo standalone informe metodológico informe.html config.json base clasificada vocabulario chi2 contingencia xlsx csv corpus iramuteq alceste bruto procesado graphml gephi cytoscape nodos enlaces peso_bruto peso_escalado imagen png svg plotly icono de descarga 4x 8x dpi 600 dpi tamaño impreso revista datos en el mapa en la figura en la nube top-n acerca de json zip contribución cos² coordenadas dibujadas visualizaciones omitidas ejecución reproducible semilla versión nombre del archivo guardar como carpeta descargas tablas de la pantalla vocabulario quitado vecinos perfil lista de tópicos antes de la fusión excluidos vocabulario asociado subrepresentados esperado nube de palabras pantalla"
---

El botón **Exportar paquete de resultados**, en el encabezado, abre la ventana **Paquete de resultados**, que genera un archivo `.zip`. El paquete sigue la máscara de etiquetas mostrada en el momento de la exportación.

## Contenido del paquete

El paquete siempre incluye el informe metodológico (`informe.html`) y la configuración del análisis (`config.json`). Los demás elementos se eligen.

| Fila | Formatos | Contenido |
| --- | --- | --- |
| Visualizador interactivo | `.html` | El visualizador, con parte de los documentos característicos de cada tópico incrustados. El archivo se llama `Visualizador - <Proyecto> - <fecha y hora>.html`, y su encabezado muestra la misma fecha. |
| Vistas | · | Solo con el visualizador. Lista las vistas que se pueden incluir, con las pestañas abiertas en la aplicación ya marcadas. Las demás aparecen desmarcadas y se pueden incluir, y la vista con resultado guardado, pero sin pestaña, recibe la marca **oculta**. Perfil y Documentos siempre se incluyen. |
| Datos de los gráficos | `.csv` · `.json` | Solo con el visualizador, en las carpetas `datos/json` y `datos/csv`. Incluye los datos de cada gráfico del visualizador (dendrogramas, mapas semánticos, análisis de correspondencias y serie temporal), con el "Acerca de", con las mismas reglas de la descarga de cada gráfico y con la configuración con que se generó. Las redes no se incluyen, y su GraphML y sus hojas de cálculo se exportan con el icono de descarga de cada red. |
| Tablas | `.xlsx` · `.csv` | Ver [Tablas](#tablas). |
| Corpus Alceste/IRaMuTeQ | bruto · procesado | Ver [Tablas](#tablas). Con los dos marcados, se generan dos archivos. |
| Documentos característicos, todos | `.html` · `.txt` bruto · `.txt` procesado | En la carpeta `documentos`, un archivo por tópico y formato (`t01.html`, `t01.txt`, `t01-processado.txt`), como en la descarga de la pestaña (ver [Conjuntos de documentos](#conjuntos-de-documentos)). |

Los atajos de la parte superior (**Completo**, **Solo visualizaciones** y **Solo tablas**) rellenan el visualizador, las tablas y el corpus, y el atajo queda marcado mientras las opciones le corresponden.

| Atajo | Visualizador | Tablas | Corpus |
| --- | --- | --- | --- |
| **Completo** | sí | `.xlsx` y `.csv` | bruto |
| **Solo visualizaciones** | sí | · | · |
| **Solo tablas** | · | `.xlsx` y `.csv` | bruto |

| Campo | Predeterminado | Qué hace |
| --- | --- | --- |
| Documentos por tópico en el informe | 20 | Número de documentos característicos presentados en la sección de resultados del informe. El valor `0` omite el bloque. |
| Documentos por tópico (visualizador) | 100 | Número de documentos incrustados en el visualizador. Es el mismo valor del ⚙ de la pestaña Documentos característicos, y cambiarlo aquí afecta solo a esta descarga. |

## Informe metodológico

El `informe.html` describe la base de datos, la preparación del texto, el preprocesamiento, las estadísticas léxicas, la representación semántica, el modelado (modelo inicial, no clasificados y coherencia) y el refinamiento. La sección de resultados describe el **modelo final**, con una síntesis por tópico que reúne el vocabulario característico según los tres criterios, las variables sobrerrepresentadas y subrepresentadas y los documentos característicos, marcados como en la pestaña Documentos característicos. Siguen un apéndice con el Análisis de Correspondencias (inercia y términos extremos de cada eje), cuando se ha calculado, el entorno de ejecución y la forma de citar IATexto. El informe no incluye figuras.

El encabezado identifica la ejecución, con la **versión de IATexto**, el **nombre del modelo** de lenguaje, la **semilla aleatoria** y el campo *Ejecución reproducible (sin paralelismo)*, que indica **no** cuando alguna etapa se ejecutó en paralelo (UMAP con `n_jobs` distinto de 1, Doc2Vec con varios *workers* o SVD aleatorizado) y **sí** en los demás casos (ver [Etapa 05](../05-representacao-semantica.md)).

## Visualizador interactivo

El visualizador es un archivo HTML único e independiente, que se abre con doble clic, sin IATexto instalado y sin servidor. Reproduce las redes (de tópicos, de palabras del corpus y de palabras del tópico, todas las creadas con el +), el dendrograma, los mapas semánticos y los análisis de correspondencias, también en botones numerados, las nubes de palabras y el perfil de cada tópico, con los datos vistos en la aplicación. La vista previa de la Etapa 05, exploratoria, no se incluye.

Las visualizaciones se exportan con la **última configuración aplicada** en la aplicación (filtros de conteo, árbol máximo, comunidades, etiqueta en el nodo del tópico, presencia mínima del AC y 2D o 3D). Los mapas semánticos y los análisis de correspondencias se incluyen solo si ya se han calculado en el proyecto, y la red de tópicos, la red de palabras del corpus y la coherencia también son opcionales. El paquete incluye lo que se marcó en **Vistas**, y el visualizador no tiene **+**, de modo que sus pestañas son solo las que incluyó el paquete.

Dentro de un tópico, el clic en un nodo de término o en una fila de la tabla de vocabulario abre el panel de textos, con los documentos característicos incrustados de ese tópico que contienen el término. Respecto a la aplicación, el visualizador tiene las siguientes limitaciones.

- Los menús de configuración recalculan solo parámetros de apariencia (tamaño de la etiqueta y de la fuente, forma del nodo, ancho y alto de la figura).
- La búsqueda por término filtra por el texto del documento, y no por el lema.
- No hay panel de textos en el Corpus general, en los enlaces entre dos términos ni en las variables, porque el paquete no incluye el corpus entero.

### Descargas en el visualizador

El icono de descarga funciona en el visualizador y genera los archivos en el propio navegador, a partir del contenido del paquete.

- **Gráficos y redes.** Solo la imagen (`.png` y, en los gráficos que lo tienen en la aplicación, `.svg`). Los datos están en la carpeta `datos` del paquete, cuando se exporta con "Datos de los gráficos".
- **Tablas** (χ² y Perfil del tópico). `.csv` y `.json`, en el mismo formato de la aplicación, sin el `.xlsx`.
- **Documentos característicos.** `.html`, `.csv` y `.json`, con los documentos incrustados del tópico, hasta el número elegido en "Documentos por tópico (visualizador)". El `.txt` Alceste/IRaMuTeQ no está disponible, porque depende de la base clasificada, y en el CSV y en el JSON las variables quedan en una sola columna, como las etiquetas de la pantalla.

El "Acerca de" de estos archivos informa la fecha del paquete.

## Tablas

Las tablas (base clasificada, lista de tópicos, vocabulario, χ², contingencia y fragmentos excluidos) se exportan en una o en las dos formas, ambas dentro de la carpeta `tablas`.

- **Carpeta `tablas/xlsx`**, para Excel, en la que los números siguen siendo números con cualquier configuración regional y los textos como `=suma` o `1-2` no se convierten en fórmula ni en fecha.
- **Carpeta `tablas/csv`**, con coma como separador, punto decimal y UTF-8, como copia íntegra. Como la celda de Excel guarda hasta 32.767 caracteres y la hoja de cálculo, cerca de 1 millón de filas, la tabla que supera ese límite se exporta en CSV aunque solo se haya marcado el `.xlsx`.

La base clasificada trae las dos numeraciones de tópico, `Tópico`, con el número interno (0 a K-1), y `Tópico (n.º)`, con el número de la interfaz (1 a K). Los demás archivos, incluida la marca `*T_` del corpus Alceste/IRaMuTeQ y las columnas de tópico de las exportaciones de red, usan solo la numeración de la interfaz. Los documentos excluidos por falta de vocabulario aparecen en la base con el estado "Excluido (sin vocabulario válido)".

La base trae también las puntuaciones de cada documento en su tópico (N-TF-IDF, N-Simi, χ² y Puntuación) y la **Posición** dentro del tópico, de modo que ordenar el tópico por la posición reproduce el orden de la pestaña Documentos característicos. El documento no clasificado queda sin puntuación y sin posición.

La **lista de tópicos** se exporta solo en el paquete. La hoja de cálculo tiene las pestañas de abajo, y la carpeta `csv` tiene un archivo por pestaña (`lista-de-topicos-actuales.csv`, `lista-de-topicos-vocabulario.csv` etc.).

| Pestaña | Contenido |
| --- | --- |
| Actuales | N.º, etiqueta, documentos, %, los términos de cada criterio (N-TF-IDF, N-Simi y χ², de la mayor puntuación a la menor) y las variables asociadas |
| Similitud entre tópicos | La matriz completa de la similitud usada en la red de tópicos (coseno entre los centroides, de −1 a 1), sin el corte de la red |
| Vocabulario | El vocabulario de todos los tópicos con las columnas del Perfil, en una fila por término y tópico |
| Antes de la fusión | Cuando hubo fusión, cada tópico inicial con el tópico actual que recibió la mayor parte de sus documentos y la distribución completa |
| Excluidos | Cuando hubo exclusión en la Etapa 07, cada tópico excluido con el número, la etiqueta, los documentos y los términos que tenía en el momento de la exclusión, y si esta ocurrió antes o después de la fusión |

El **corpus Alceste/IRaMuTeQ** (`.txt`) queda en la raíz del `.zip`. La opción **bruto** graba el texto de cada documento tal como se segmentó, y **procesado** graba, en un archivo aparte (`corpus-iramuteq-procesado.txt`), el texto en minúsculas, sin palabras vacías, lematizado y sin los n-gramas. En la marca `*T_`, el tópico aparece con el número y las tres primeras palabras de la etiqueta, unidas por `_` y con hasta 30 caracteres (`*T_12_salud_familia_cuidado`), porque la etiqueta entera no cabe en las tablas de IRaMuTeQ.

El **`config.json`** trae el estado del asistente y los parámetros efectivos de cada etapa.

## Exportación de las redes

Cada red tiene un icono de descarga en el encabezado, junto al ⚙, que exporta la red en pantalla, con los parámetros del formulario. Los filtros de visualización no se aplican, y el archivo incluye la red entera.

| Formato | Contenido |
| --- | --- |
| Imagen `.png` | La red tal como está en la pantalla, en alta resolución. El menú define el encuadre (vista actual o red entera) y la ampliación. |
| `.graphml` | Para Gephi, Cytoscape, igraph, yEd o NetworkX, con la etiqueta, el tipo, las ocurrencias, la comunidad (número y nombre) y las seis centralidades de cada nodo, en valor bruto y escalado, y el peso de cada enlace. |
| `.xlsx` | Pestañas de nodos, de enlaces y "Acerca de", con los parámetros, la modularidad y el número de comunidades. |
| `.csv` | Un `.zip` con el CSV de nodos, el de enlaces y el `sobre.csv`. |
| `.json` | Formato node-link (NetworkX, D3), con `nodes`, `links` y `sobre`. |

La tabla de nodos trae etiqueta, tipo, ocurrencias, `comunidad`, `comunidad_etiqueta` y las centralidades. La columna `comunidad` trae el número, mientras que `comunidad_etiqueta` muestra el nombre en pantalla en el momento de la exportación, automático o escrito.

La opción **Pantalla** incluye los nodos y los enlaces del dibujo, en todos los formatos. La opción **Completo** incluye todos los nodos del ámbito de la red, incluidos los que quedaron sin enlace en el dibujo, y todos los pares de peso positivo entre ellos, con las medidas ya calculadas. Tres columnas identifican las capas. `en_dibujo` indica si el enlace está en el dibujo, `sobre_percentil` indica si supera el percentil mínimo de enlaces (el puente de "Mantener la red conectada" puede no superarlo) y `en_arbol` indica si el enlace pertenece al árbol máximo o a los complementarios. En la red de tópicos, `sobre_percentil` y `en_arbol` quedan en blanco en los enlaces entre tópico y término y entre tópico y variable, que no pasan por el percentil ni por el árbol. Cada enlace trae además `peso`, `peso_bruto` y `peso_escalado`. Con "Centralidades y comunidades sobre la red dibujada" activado, las centralidades son las del dibujo, y el "Acerca de" informa esa condición.

El ámbito de la red de palabras del corpus son los términos del vocabulario del modelo con más documentos (N), hasta el **Máximo de términos** del formulario (0 = todos, hasta 1000).

## Imagen y datos de los gráficos

Los gráficos que no son redes (vista previa del mapa semántico, mapa semántico, Análisis de Correspondencias, dendrograma y serie temporal) tienen un icono de descarga en el encabezado, junto al ⚙, con dos grupos de formatos:

| Grupo | Formatos |
| --- | --- |
| Imagen | PNG, tal como está en la pantalla, ampliado de 4× a 8× y grabado a 600 dpi · SVG vectorial, editable en Inkscape o Illustrator |
| Datos | `.xlsx` (una pestaña por tabla y la pestaña "Acerca de") · `.csv` (un archivo, o un `.zip` con un CSV por tabla y el `sobre.csv`) · `.json` (una clave por tabla y la clave `sobre`) |

La imagen reproduce el tamaño y el encuadre de la pantalla, con el zoom aplicado. En el SVG, los puntos dibujados en WebGL vuelven a ser vectoriales y se incluyen las etiquetas en pantalla. En los gráficos 3D, el SVG trae la escena como imagen a 4× y el texto como vector.

El PNG se amplía hasta que el lado mayor llega a unos 6000 px, entre 4× y 8× el tamaño de la pantalla. Por ejemplo, un gráfico de 1280 px de ancho se exporta con 5120 px, y uno de 700 px, con 5600 px. En los gráficos 3D, la ampliación es de 4×, la resolución en que se renderiza la escena. El archivo registra la densidad de **600 dpi**, el mínimo exigido por las revistas para figuras con texto, de modo que se abre en Word y en los sistemas de envío con el tamaño de impresión correcto. El menú muestra los píxeles y ese tamaño (por ejemplo, "5.120 × 3.200 px · ≈ 21,7 × 13,5 cm a 600 dpi"). El ancho y el alto de la figura, en el ⚙ de cada gráfico, alteran el diseño antes de la exportación. Las redes, las nubes de palabras y los demás gráficos dibujados por la aplicación también se exportan a 600 dpi.

Los datos incluyen todo lo que se usó en el cálculo, sin los cortes de visualización. Cuando la vista muestra solo una parte, una columna identifica lo que está en ella, y el recorte de la pantalla se puede recuperar con un filtro en la hoja de cálculo. El `.xlsx` queda deshabilitado por encima del límite de Excel (1.048.576 filas). La pestaña "Acerca de" registra proyecto, etapa, vista, máscara mostrada, fecha y parámetros de la vista.

| Vista | Datos | Qué está en la pantalla |
| --- | --- | --- |
| Vista previa del mapa semántico (Etapa 05) | Todos los términos con vector (término, F, N, TF-IDF medio y coordenadas) y, con la compresión de extremos, también las coordenadas dibujadas | Columna "En el mapa", con los términos que cumplen los filtros de N |
| Dendrograma | Hojas (orden, tópico, documentos) y fusiones (ramas, altura, tópicos, documentos) del árbol de todos los tópicos y, en el árbol de la CHD, también las divisiones | Con el máximo de tópicos, el árbol de esos tópicos se exporta en pestañas propias, "Hojas (top N)" y "Fusiones (top N)", porque se calcula solo con ellos |
| Mapa semántico | Una tabla por capa activada. Documentos con documento, tópico y coordenadas de todos, y Tópicos, Términos y Variables con etiqueta, conteos y coordenadas. Con la compresión de extremos, también las coordenadas dibujadas | Columna "En el mapa", con lo que cumple los filtros. La muestra no se incluye, porque se sortea en cada dibujo |
| Análisis de Correspondencias | Ejes (valor propio, % de la inercia), Puntos (tipo, papel, frecuencia, masa, coordenadas del ajuste y dibujadas, contribución y cos² por eje) y Tabla de contingencia, del ajuste completo | Columna "En la figura" en los Puntos |
| Serie temporal | Documentos del tópico por período, total del período y %, de todos los tópicos | La selección de tópicos se puede recuperar por la columna del tópico |

En el Análisis de Correspondencias, las coordenadas del ajuste son las del análisis, pero las coordenadas dibujadas incluyen la compresión de extremos y la separación de los puntos superpuestos. Las variables son puntos suplementarios, sin masa ni contribución, y el cos² mide la calidad de su proyección.

### Coherencia y diversidad

La pestaña de coherencia (Etapas 06 y 08) tiene el icono de descarga junto al menú **⋯**. Los datos son los de la subpestaña abierta, en `.xlsx`, `.csv` o `.json`, con la **ficha de la evaluación** en el "Acerca de" (modelo evaluado, métricas, N pedido y efectivo, ventana efectiva, corpus de referencia, aprovechamiento, fecha y versión):

| Subpestaña | Datos |
| --- | --- |
| Matriz | Matriz (vocabulario × métrica, TD, IRBO, aprovechamiento) y Por tópico (la puntuación de cada tópico en cada ronda) |
| Curva por N | Un punto por fila, con vocabulario, métrica, ventana, N pedido y efectivo, puntuación, TD e IRBO, de todas las ventanas guardadas. La ventana mostrada se puede recuperar por la columna de la ventana |

El menú ofrece además dos archivos `.zip`.

- **Todo**, en la curva, con los dos gráficos (coherencia y diversidad) en PNG y SVG, dibujados como en la pantalla, y la hoja de cálculo de la curva.
- **Vocabularios**, con las listas de términos de los tópicos, un CSV por vocabulario (N-TF-IDF, N-Simi, χ² y el C-TF-IDF de BERTopic), en el formato que lee la importación de tópicos externos. La opción no aparece en la Etapa 06 después del refinamiento, porque el modelo vigente ya es el refinado.

Cada gráfico de la curva tiene también su propio icono, solo de imagen. La nube de palabras se describe en [Imagen y datos](11-topico-em-detalhe.md).

### Histogramas y dendrograma de corte

El histograma de tamaño de la Etapa 02, el histograma de los no clasificados y el dendrograma de la fusión de la Etapa 07 tienen el mismo icono, en el encabezado de cada uno. La imagen reproduce la pantalla, en PNG (de 4× a 8×, a 600 dpi) o SVG, y el archivo indica la fuente de la aplicación, sustituida por la siguiente fuente de la lista cuando no está instalada. Los datos son los del dibujo:

| Gráfico | Datos | "Acerca de" |
| --- | --- | --- |
| Histograma de tamaño (Etapa 02) | La distribución de la vista abierta, con cada tamaño, en ocurrencias, el número de oraciones (antes y después del ajuste) y el rango respecto al mínimo y al máximo, o el número de documentos | Vista, mínimo, máximo y el tratamiento de las oraciones cortas y largas |
| No clasificados (Etapa 07) | La similitud de cada documento no clasificado con el tópico más cercano, el tópico y si el umbral actual lo clasifica | Umbral, referencia (percentil 20 de los clasificados) y total |
| Dendrograma de corte (Etapa 07) | Hojas (orden, tópico, etiqueta, documentos, %), Fusiones (ramas, distancia, tópicos debajo) y Grupos del corte (el grupo de cada tópico después de la fusión) | Árbol, corte y tópicos después de la fusión |

## Tablas de las vistas

Las tablas de la pantalla tienen el mismo icono de descarga en el encabezado, con `.xlsx` y `.csv`, y, cuando hay varias tablas, el CSV se exporta en un `.zip`. El archivo incluye la tabla entera, con todas las páginas y en el orden de la pantalla, y la búsqueda y el grupo se pueden recuperar con un filtro en la hoja de cálculo.

| Dónde | Tabla |
| --- | --- |
| Etapa 02 · Fragmentos excluidos | Texto, fragmento, motivo y ocurrencias y, después de la Etapa 03, los documentos sin vocabulario |
| Etapa 04 · Vocabulario del corpus | Término, formas originales (todas, con el conteo), F, N y TF-IDF medio |
| Etapa 04 · Vocabulario quitado | Forma y F |
| Etapa 05 · vecinos (panel de la vista previa) | Posición, término, coseno, F y, en el ámbito del vocabulario, si el término está en el mapa |
| Etapa 06 · tópicos | N.º, etiqueta, documentos, % de los clasificados y términos y, en la CHD, también las divisiones, con sus parámetros en el "Acerca de" |
| Etapa 08 · Perfil | Vocabulario, variables o subrepresentados del tópico, con todas las columnas de la pantalla |
| Etapa 08 · Asociaciones (χ²) | Pestañas "χ²" y "Contingencia", con las mismas filas |
| Paneles · vocabulario asociado | Sobrerrepresentados y subrepresentados, con n en el conjunto, N en la referencia, esperado, χ² y significación |

El icono del vocabulario asociado está justo después del botón "Vocabulario asociado" del panel. El esperado es el N del término multiplicado por la proporción del conjunto en la referencia, es decir, el valor que tendría el conjunto sin asociación.

## Conjuntos de documentos

Los documentos característicos, los documentos de un tópico inicial (hoja del dendrograma previo a la fusión) y la pestaña Corpus tienen un icono de descarga que exporta los documentos de la pantalla, en el mismo orden y con la misma búsqueda. En los documentos característicos, el icono está junto al ⚙ de la pestaña y en la parte superior del panel del tópico. En la pestaña Corpus, el icono está en la parte superior, y el archivo considera también el filtro.

| Formato | Uso | Contenido |
| --- | --- | --- |
| `.html` | Lectura, búsqueda con Ctrl+F e impresión (incluso en PDF, con la impresión del navegador) | El encabezado (proyecto, fecha, orden, cantidad y máscara, si la hay) y, para cada documento, posición, puntuaciones, variables y el texto con las marcas de la pantalla. En la pestaña Corpus, los textos en secuencia, con el tópico de cada fragmento |
| `.txt (Alceste/IRaMuTeQ)` | Nuevo análisis del subcorpus en IRaMuTeQ | El formato del corpus del paquete, con la línea `****` con las variables estrelladas y la marca `*T_`, y el texto tal como se segmentó |
| `.txt (Alceste/IRaMuTeQ, procesado)` | Nuevo análisis del subcorpus procesado | El texto procesado, como en el corpus procesado del paquete |
| `.csv` | Hojas de cálculo y scripts | Una fila por documento, con ID, texto de origen, tópico, posición, puntuaciones, variables y texto |
| `.json` | Código (pandas, `datasets`, spaCy) | `{sobre, documentos}`, cada documento con `id`, `texto_n`, `tópico`, `posto`, `escores`, `variáveis` y `texto` |

No hay `.xlsx`, porque la celda de Excel corta los textos de más de 32.767 caracteres.

En los documentos característicos, el menú pide la **cantidad** (100 por defecto) o **Todos**. Los documentos de un tópico inicial solo tienen el N-TF-IDF, y cada uno indica el tópico en que está actualmente. En la pestaña Corpus, el orden es el del corpus, sin puntuaciones, y el fragmento excluido por falta de vocabulario aparece en gris en el HTML y como "Excluido" en los demás formatos. A partir de **2000 documentos** (o textos, en la pestaña Corpus), el menú muestra el total y el tamaño estimado por el tamaño medio de los textos.

## Nombre y ubicación de los archivos

Todo archivo exportado sigue el mismo patrón de nombre:

```
<proyecto>_<vista>[_<recorte>]_<AAAAMMDD-HHMM>.<extensión>
ej.: entrevistas-salud_mapa-semantico-resultados-1-2d_20261115-1432.png
     entrevistas-salud_red-palabras_t03_npmi_20261115-1432.png
```

| Parte | Contenido |
| --- | --- |
| proyecto | Nombre del proyecto sin tildes, en minúsculas, con hasta 24 caracteres. |
| vista | Lo que se exportó (`dendrograma`, `base-clasificada`, `red-topicos` etc.). |
| recorte | Solo cuando es necesario para distinguir archivos, con el tópico por número (`t03`), la red, la máscara o `completo` (redes). |
| fecha y hora | Momento de la descarga, hasta el minuto. |

En la aplicación instalada, cada descarga abre la ventana **Guardar como** en la última carpeta elegida en el proyecto. En la primera descarga del proyecto, la ventana se abre en la carpeta del archivo original del corpus o, si esa carpeta ya no existe, en la última carpeta usada en cualquier proyecto y, a falta de ella, en Descargas. Después de guardar, el pie muestra **Guardado** con el nombre del archivo y dos botones, **Abrir**, que abre el archivo en el programa predeterminado del sistema, y **Mostrar en la carpeta**, que abre el Explorador (o el Finder) con el archivo seleccionado. El aviso desaparece después de unos segundos. El visualizador del paquete usa la descarga predeterminada del navegador.
