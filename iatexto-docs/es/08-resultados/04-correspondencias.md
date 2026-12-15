---
label: "Análisis de Correspondencias"
kicker: "Etapa 08 · Resultados"
keywords: "análisis de correspondencias ac afc plano factorial tópicos términos categorías presencia mínima del término elementos suplementarios ilustrativos activos inercia contribución top n contingencia 2d 3d comprimir extremos etiquetas visibles holgura benzécri"
---

El **Análisis de Correspondencias** (Benzécri, 1973) proyecta tópicos, términos y variables en un plano de pocas dimensiones a partir de la tabla de contingencia tópico × término, en la que cada celda es el número de documentos del tópico que contienen el término. Los tópicos cercanos entre sí tienen perfiles de vocabulario semejantes, y los términos cercanos entre sí se distribuyen de modo semejante entre los tópicos. Entre un tópico y un término, la proximidad indica asociación solo de forma aproximada, porque los dos conjuntos se superponen en el mismo mapa. Los porcentajes en los títulos de los ejes indican cuánto de la inercia total explica cada dimensión. El ajuste usa el paquete `prince`.

El **+** crea un análisis, y cada uno es un botón numerado, junto al título, con el número y la dimensión ("1 · 2D"), hasta 8 por proyecto. El formulario es el mismo del [mapa semántico](03-mapa-semantico.md). Solo la presencia mínima del término rehace el cálculo, y los demás campos recortan o alteran la apariencia de coordenadas ya calculadas.

## Presencia mínima del término

Número mínimo de documentos que deben contener el término para que se incluya como columna activa (predeterminado 3, de 1 a 100). Los términos por debajo de ese mínimo no participan en el cálculo de los ejes. El AC posiciona cada término por su **perfil** entre los tópicos. El máximo de términos mostrados oculta términos sin alterar los ejes, que ya se calcularon previamente.

## Variables suplementarias

Las variables se proyectan como **elementos suplementarios**, que reciben una posición en el plano, pero no participan en el cálculo de los ejes (Lebart, Morineau & Piron, 1995). Activar o desactivar "Variables" no mueve ningún término.

La opción "Variables" está desactivada por defecto, en el AC y en la red de tópicos, y, al activarse, marca todas las variables. La casilla de cada variable marca o limpia todos sus valores, y la flecha ▸ abre la lista de los valores con el número de documentos de cada uno, de mayor a menor. Por encima de diez valores, los demás quedan reunidos en "+ N valores", y una variable con parte de los valores marcados aparece con la casilla en estado intermedio. Solo se listan los valores que alcanzan el mínimo de ocurrencias del χ², y una variable booleana es un único punto, sin lista.

## 2D o 3D

El formulario elige entre el plano D1 × D2 y el espacio D1 × D2 × D3. El ajuste siempre guarda tres componentes, de modo que alternar entre 2D y 3D no recalcula nada. El 3D exige al menos 4 tópicos.

## Visualización

- **Términos característicos**: solo se muestran los términos característicos de algún tópico, como en las redes de palabras, pero los demás participan en el cálculo.
- **Máximo (0 = todos)**: recorte de la visualización por la **contingencia (N)**, el número de documentos clasificados en que el tópico, el término o la variable está presente. El predeterminado es 300 términos y todos los tópicos y variables. El N define también el tamaño y la prioridad de las etiquetas de los términos.
- **Comprimir extremos (log)**: la misma transformación descrita en [Mapa semántico](03-mapa-semantico.md). En el AC, la mediana y la desviación se calculan con todos los tópicos y términos activos del ajuste, y no solo con los mostrados.
- **Etiquetas**: los términos y las variables son puntos, y solo una parte de ellos recibe texto, por la regla de *Etiquetas sin superposición* de la vista previa del mapa semántico, en la [Etapa 05](../05-representacao-semantica.md). La elección sigue el N, se hace en la vista actual y se rehace en cada zoom o giro. En el ⚙, **Visibles** (predeterminado 200, 0 = sin límite aparte del espacio) define el número máximo de etiquetas por vista, por separado para términos y variables, y **Holgura** define el espacio entre ellas. La fuente va de 4 a 50 (predeterminado 7 a 14), y la etiqueta del tópico, de 6 a 50 (predeterminado 12).
- Los términos y las variables tienen la misma prioridad, de modo que las etiquetas alternan entre los dos grupos y el espacio que uno no usa queda para el otro. Las cajas de los tópicos siempre quedan visibles. Ocultar **Términos** o **Variables** en la leyenda oculta también las etiquetas del grupo.

Los globos, el clic y las etiquetas de tópico siguen el [mapa semántico](03-mapa-semantico.md). En 3D, el SVG trae la escena (puntos y rejilla) como imagen a 4× y las etiquetas, las cajas, la leyenda y los ejes como texto vectorial.

## Referencias

Benzécri, J.-P. (1973). *L'analyse des données: Tome 2. L'analyse des
correspondances*. Dunod.

Lebart, L., Morineau, A., & Piron, M. (1995). *Statistique exploratoire
multidimensionnelle*. Dunod.
