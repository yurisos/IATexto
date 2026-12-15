---
label: "Redes: interacción y filtros"
kicker: "Etapa 08 · Resultados"
keywords: "redes tarjetas papelera percentiles corte de base complementarios árbol máximo kruskal puentes mantener la red conectada componentes tamaño grosor comunidades louvain leiden greedy modularity modularidad resolución contraste de los enlaces menús filtros configuración exportar ajustar a la pantalla congelar posiciones seleccionar ctrl shift elipse tarjeta globo buscar nodo opacidad proporcional corte por puntuación ocultar nodos aislados peso mínimo reorganizar configuración compartida nombre de las comunidades posiciones recordadas centralidad grado fuerza grado-fuerza cercanía intermediación vector propio bruto escalado"
---

Esta página describe las reglas comunes a las tres redes, la [red de tópicos](01-rede-de-topicos.md), la [red de palabras del corpus](06-rede-de-palavras.md) y la [red de palabras del tópico](11-topico-em-detalhe.md). El visor del paquete de resultados sigue las mismas reglas de interacción.

## Redes en botones numerados

Cada red creada con el **+** se convierte en un botón numerado junto al título.

- **El número identifica la red** y no cambia cuando se elimina otra red, ni se reutiliza. Cuando se eliminan todas las redes de la pantalla, la numeración vuelve a empezar desde el 1.
- **El ⚙ configura la red en pantalla.**
- **La papelera, después del +, elimina la red en pantalla**, tras confirmación, con la configuración, las posiciones, los nombres de comunidad, los filtros y el resultado grabado. La red de la izquierda pasa a ser la red en pantalla.
- **Hasta 8 redes** en cada pantalla. En el límite, el + queda deshabilitado.
- **Las tres últimas redes vistas quedan abiertas**, y el cambio entre ellas es inmediato. Las demás vuelven con las posiciones, la congelación y el zoom en que quedaron.
- **Las redes se mantienen después de un modelo nuevo.** La lista permanece, y cada red se recalcula la primera vez que se abre.

## Construcción del grafo

**Percentiles.** Solo los pares con peso **positivo** (similitud, coocurrencia, NPMI o Jaccard mayor que 0) pueden formar enlaces. Entre ellos, el **corte de base** (predeterminado 0) define los pares incluidos en el grafo, y los **complementarios** (predeterminado 80) reintroducen, después del árbol máximo, el 20% de los pares más fuertes. Con el árbol máximo activado, el árbol dibujado es el mismo con cualquier corte de base que mantenga el grafo conectado, pero el corte altera las centralidades medidas sobre el grafo del corte. Con el árbol desactivado, el corte de base controla la densidad de la red.

**Árbol máximo.** El árbol de expansión de peso máximo se calcula con el algoritmo de Kruskal (1956). Con pesos distintos, es único y, en los empates, el algoritmo decide por el orden de los enlaces en el grafo, de forma determinista.

**Mantener la red conectada.** Como solo los pares positivos forman enlaces, la red puede quedar dividida en componentes incluso con el percentil en 0. La opción está desmarcada por defecto, y el encabezado informa "N componentes". Cuando está marcada, enlaza cada par de componentes por el enlace más fuerte entre ellos, buscado fuera del corte (los **puentes**), y el encabezado pasa a informar "N puentes". Se incluyen exactamente tantos puentes como el número de componentes menos uno, con o sin árbol máximo. Con el corte en 0, todo puente es negativo. El puente tiene el color y el grosor de los demás enlaces del mismo tipo, y solo el puente negativo se distingue, con trazo discontinuo largo. Los puentes no alteran el corte, ni el árbol, ni los complementarios. En las medidas sobre la red dibujada, que son las predeterminadas, el puente positivo se considera como cualquier enlace dibujado, y el negativo nunca se considera. En la coocurrencia, el NPMI y el Jaccard, solo un par que coocurre al menos una vez puede formar puente, de modo que un grupo sin coocurrencia con los demás sigue separado y el encabezado muestra los dos números ("1 puente · 2 componentes"). En la red semántica, un término sin vector no recibe puente.

**Tamaño y grosor.** Los nodos y los enlaces se escalan **por tipo** (tópico, término y variable, y tópico↔tópico, tópico↔término y tópico↔variable) por la fracción del mayor valor del tipo, con tamaño = mínimo + fracción × (máximo − mínimo). Con el mínimo igual al máximo, todos quedan iguales. En el punto y el círculo, el radio es lineal en la fracción, y la nube del tópico sigue la raíz cuadrada. El puente negativo usa la misma escala por el valor absoluto, con un mínimo para el trazo discontinuo.

**Contraste de los enlaces** (0 a 1) altera solo el dibujo. Los enlaces en el color de un tópico o de una comunidad se aclaran hacia el blanco en la proporción 1 − contraste, y en 1 el enlace tiene el color puro. Por defecto, el contraste es automático y acompaña la densidad de la red dibujada. Es de 0,85 en una red con grado medio de hasta 2, como el árbol máximo, y disminuye 0,12 cada vez que el grado medio se duplica, hasta el mínimo de 0,45. El ancho de los enlaces también es automático, proporcional al tamaño típico de los nodos y más fino en las redes más densas. Un valor escrito sustituye al automático, y **restablecer** lo restaura. Los grises fijos (tópico–tópico, tópico–variable y los enlaces de la red del corpus sin comunidades) se aclaran por debajo del predeterminado y se oscurecen por encima de él, hasta la mitad de la luminosidad en 1.

## Comunidades

Las tres redes usan los mismos métodos sobre el grafo ponderado (en la red de tópicos, por la similitud bruta), con la misma semilla aleatoria (42):

| Método | Cómo agrupa |
| --- | --- |
| Louvain (predeterminado) | Maximiza la modularidad en dos fases repetidas, que mueven cada nodo a la comunidad vecina que más la aumenta y agregan cada comunidad en un único nodo (Blondel et al., 2008). |
| Leiden | Añade a Louvain una fase de refinamiento que garantiza comunidades conexas (Traag, Waltman & van Eck, 2019). |
| Greedy Modularity | Fusión aglomerativa que parte de un nodo por comunidad y une, en cada paso, el par que más aumenta la modularidad (Clauset, Newman & Moore, 2004). Es determinista. |

La modularidad compara el peso de los enlaces internos de cada comunidad con el esperado en un grafo aleatorio con la misma distribución de fuerzas. La **resolución** γ (de 0,1 a 5, predeterminado 1) pondera ese valor esperado. Por encima de 1, la partición favorece comunidades menores y más numerosas y, por debajo de 1, comunidades mayores y menos numerosas (Reichardt & Bornholdt, 2006).

El encabezado de la red muestra la **modularidad** Q de la partición (Newman & Girvan, 2004; Newman, 2006), siempre medida con γ = 1, que es la fracción del peso de los enlaces dentro de las comunidades menos la fracción esperada en un grafo aleatorio con las mismas fuerzas. Q se mide en el grafo en que se buscaron las comunidades, que reúne todos los enlaces positivos o solo la red dibujada, según la opción.

## Menús

| Dónde | Menú | Qué contiene |
| --- | --- | --- |
| Lateral izquierdo | **Filtros** | Búsqueda y selección de nodos y recorte de lo que se muestra, sin rehacer el cálculo. La papelera junto al título restaura el predeterminado. |
| Lateral derecho | **Configuración** | **Vista**, con congelar posiciones y etiquetas en los enlaces, y **Física**, con el modo de visualización (ForceAtlas2, BarnesHut, Repulsion) y sus parámetros. |
| Esquina ↙ | **Ajustar a la pantalla** | Encuadra la red entera. |

Los dos menús laterales pueden estar abiertos al mismo tiempo y reducen el área de la red. El ancho de cada uno cambia al arrastrar su borde, y arrastrar más allá del mínimo o hacer doble clic en el borde cierra el menú. El ancho elegido vale para las tres redes. La imagen y los datos se exportan con el icono de descarga del encabezado, junto al ⚙ (ver [Exportación](12-exportacao.md)).

El **formulario de configuración** (⚙ en el encabezado) define la red y la recalcula, **Configuración** define cómo se dibuja y **Filtros** define qué se muestra de ella.

**Congelar posiciones** desactiva la simulación, y cambiar cualquier parámetro de física la vuelve a activar. La congelación queda guardada con el dibujo de la red.

## Selección y clic

**El clic simple en un nodo abre el panel de textos, y el doble clic abre la tarjeta.** Ninguno de los dos altera la selección ni mueve la cámara. El clic simple espera el intervalo del doble clic antes de aplicarse, y el globo del nodo se recoge cuando se abre el panel.

**Seleccionar un nodo resalta la red en tres niveles.** La vecindad directa queda como está, la segunda vecindad se aclara y los demás nodos quedan transparentes. Los nodos permanecen donde estaban, y la física no reorganiza nada.

**La selección usa el Ctrl** (Cmd en Mac). **Ctrl + clic** en un nodo añade el nodo a la selección o lo retira, sin abrir el panel, y **Ctrl + arrastrar**, desde cualquier punto, dibuja una elipse que, al soltar, añade a la selección los nodos con el centro dentro de ella y encuadra el conjunto. **Shift + arrastrar** dibuja la misma elipse, y el clic con Shift no tiene efecto. La búsqueda también selecciona nodos, con las casillas de la lista, y cada nodo seleccionado incluye su vecindad directa en el resaltado.

El cursor indica el efecto del Ctrl, con una cruz en el fondo, una flecha con **+** sobre un nodo fuera de la selección y una flecha con **−** sobre un nodo seleccionado. Los nodos seleccionados tienen la etiqueta en negrita y, en el círculo y en la nube, un contorno fino. Con el Ctrl pulsado, el nodo bajo el cursor muestra un **halo** con su forma, en el color de resaltado si se va a incluir y en gris si se va a retirar, y, mientras se dibuja la elipse, los nodos que se incluirán aparecen con el halo.

**Hacer clic en el fondo** o pulsar **Esc** deshace la interacción en dos pasos. El primero cierra la tarjeta abierta y, con **Esc**, también los menús laterales, que el clic en el fondo mantiene abiertos. El segundo deshace la selección y restaura la vista anterior, siempre que la vista no se haya alterado después (rueda, arrastre o ajustar a la pantalla). Arrastrar no cuenta como clic, ni siquiera en un arrastre corto.

**Globo y tarjeta.** El globo muestra el tipo, la etiqueta, los conteos y la comunidad del nodo (por su nombre actual) y, en el nodo de tópico, el vocabulario característico y las variables asociadas. Las **centralidades** aparecen solo en la tarjeta.

### Gestos del ratón

| Gesto | Efecto |
| --- | --- |
| Arrastrar con el botón izquierdo desde el fondo | Mueve la vista. |
| Arrastrar con el botón derecho (o el central), en cualquier punto | Mueve la vista, incluso desde un nodo, sin mover el nodo. |
| Arrastrar con el botón izquierdo sobre un nodo | Mueve el nodo. |
| Clic en un nodo | Abre el panel de textos. |
| Doble clic en un nodo | Abre la tarjeta. |
| Ctrl + clic en un nodo | Añade el nodo a la selección o lo retira. |
| Ctrl (o Shift) + arrastrar | **Selección por área**, con una elipse que añade a la selección los nodos dentro de ella. Una elipse sin nodos no altera nada, y **Esc** cancela el gesto. Los nodos atenuados por el resaltado o por los filtros no se incluyen. |
| Doble clic izquierdo en el fondo | Ajusta a la pantalla lo que está dibujado, como el icono ↙, o encuadra el resaltado cuando hay selección. |
| Doble clic derecho en el fondo | Oculta o muestra todos los nodos. |
| Rueda | Zoom. |

La elipse se inscribe en el rectángulo del arrastre, de modo que el punto inicial es una esquina y un nodo en ese punto queda fuera. Acompaña a la red si el área cambia de tamaño o si la rueda aplica zoom durante el gesto.

## Filtros de visualización

El panel izquierdo recorta la red montada en dos secciones, **Nodos** y **Enlaces**. Ningún filtro altera los datos, y desactivarlo restaura el dibujo entero. Mientras algún filtro está activado, el icono del panel muestra un punto.

**Nodos**

| Filtro | Qué hace |
| --- | --- |
| Buscar | Encuentra nodos por la etiqueta, sin distinguir tildes ni mayúsculas. Cada resultado tiene una casilla que lo resalta y, en la red de tópicos, la fila indica si es tópico, término o variable. Los nodos resaltados siguen en la lista, con o sin búsqueda. |
| Comunidades | Activa y desactiva cada comunidad detectada y permite nombrarla. Los nodos sin comunidad no se ocultan con este filtro. |
| Opacidad proporcional | La opacidad de cada nodo y de sus enlaces pasa a seguir la centralidad. La **intensidad** define el contraste. En 0, todos los nodos quedan opacos y, en 1, el menos central casi desaparece. |
| Corte por puntuación | Oculta los nodos por debajo del corte en la medida elegida (0 a 1). |
| Ocultar nodos aislados | Oculta los nodos que quedan aislados después de los otros filtros. Viene activado. |

La medida de centralidad se elige una vez y se aplica a los dos filtros que la usan. El nodo sin esa medida, como los términos y las variables en la red de tópicos, recibe la media de los vecinos que la tienen.

**Nombre de las comunidades.** Cada comunidad recibe una etiqueta automática, formada por los números de los tópicos que reúne, en orden (`1.2.6.8`), en la red de tópicos, y por las tres primeras letras de cada término (`dro.fam.vic`) en las redes de palabras. Los términos se ordenan por la **centralidad** elegida en el filtro, de la más alta a la más baja, y la etiqueta tiene como máximo diez partes, con puntos suspensivos cuando hay más. Hacer clic en el nombre abre el campo de edición, y el nombre escrito sustituye al automático y queda guardado por proyecto y por red. El botón de al lado, o borrar el campo, restaura el automático. El **número** sigue a la izquierda y corresponde a la columna `comunidad` de los archivos.

El nombre dado y la condición de comunidad oculta se aplican a la comunidad con **exactamente los mismos miembros**, y no al número. Si la red se rehace y la comunidad solo cambia de número, el nombre la acompaña, pero, si gana o pierde un nodo, vuelve a la etiqueta automática y se muestra de nuevo. Rehacer el modelado o refinar los tópicos (fusionar, excluir, reducir los no clasificados y deshacer cada operación) borra los nombres y las comunidades ocultas de todas las redes, pero renombrar tópicos no los borra.

**Enlaces**

| Filtro | Qué hace |
| --- | --- |
| Árbol · Complementarios · Puentes | Una casilla por origen de los enlaces entre nodos del mismo tipo, es decir, el árbol máximo, los complementarios y los puentes (sin árbol, la casilla es "Enlaces"). El enlace oculto se considera ausente en "Ocultar nodos aislados". |
| Peso mínimo | Oculta los enlaces más débiles, con el corte definido como fracción del enlace más fuerte del tipo (0,30 = 30% de él). También se aplica a los puentes, por el peso con signo. |

En la red de tópicos, el peso mínimo tiene **un control por tipo de enlace** (tópico↔tópico, tópico↔término y tópico↔variable), porque la similitud y el χ² tienen escalas diferentes. En las redes de palabras, hay un único tipo.

Por defecto, el filtro **no reorganiza** la red, y los nodos restantes quedan donde estaban. La opción *Reorganizar la red* retira de la simulación los nodos ocultos, y la física recompone el dibujo con los nodos restantes. Con las posiciones congeladas, la reorganización ocurre cuando la red se descongela.

**Configuración compartida.** En las redes de palabras del tópico, la opción en la parte superior del panel aplica los filtros en pantalla a **todos los tópicos** de la misma red, es decir, medida, opacidad proporcional e intensidad, corte por puntuación, peso mínimo, origen de los enlaces, nodos aislados y reorganización. Cambiar cualquiera de ellos en un tópico los cambia en todos. Las **comunidades** quedan fuera, porque la comunidad 2 de un tópico no tiene relación con la comunidad 2 de otro, así como la **selección** de nodos. El compartir se hace por red, de modo que la red "2 · NPMI" comparte los filtros solo consigo misma en los otros tópicos, y el peso mínimo compartido es el mismo corte relativo, y no el mismo peso absoluto. Desmarcar la opción devuelve a cada red los filtros que tenía antes y mantiene en la red en pantalla los filtros en uso.

## Posiciones recordadas

Al volver a la pestaña o reabrir el proyecto, la red reaparece con la disposición en que quedó. Con la física activada, las coordenadas sirven de punto de partida para la simulación y, con las posiciones congeladas, la red vuelve exactamente como estaba. Cada red guarda sus últimos cinco dibujos, uno por conjunto de nodos, de modo que cambiar un parámetro del formulario produce otra red, con un dibujo nuevo, y volver al parámetro anterior recupera el dibujo de esa red.

La disposición queda grabada en la carpeta del proyecto (en `layouts/`), con los nombres de las comunidades y los ajustes de física de cada red, y acompaña al proyecto cuando se duplica o se exporta como paquete de proyecto.

## Centralidad de los nodos

La tarjeta de un nodo presenta seis medidas, cada una en **bruto | 0–1**. El valor bruto es comparable entre redes y entre configuraciones de la misma red, y el escalado es la medida dividida por la mayor medida de la red. La intermediación 0 indica que el nodo nunca está en un camino mínimo.

| Medida | Definición | Interpretación |
| --- | --- | --- |
| Grado | fracción de los demás nodos con los que el nodo se enlaza | con cuántos nodos se enlaza el nodo |
| Fuerza | suma de los pesos de los enlaces del nodo (Barrat et al., 2004) | con qué intensidad se enlaza el nodo |
| Grado-fuerza | combinación del grado y la fuerza, con el mismo peso para los dos (Opsahl, Agneessens & Skvoretz, 2010) | las dos medidas combinadas |
| Cercanía | inverso de la distancia media a los demás nodos | qué tan cerca está el nodo del resto de la red |
| Intermediación | fracción de los caminos mínimos entre otros nodos que pasan por el nodo, por el algoritmo de Brandes (2001) | cuánto enlaza el nodo partes de la red |
| Vector propio | peso del nodo en el autovector principal de la matriz de pesos | enlace con nodos también centrales |

El grado, la fuerza y el grado-fuerza usan el grafo de **similitudes**, y la cercanía y la intermediación usan el grafo de **costos**, con costo = 1 / peso (Newman, 2001), de modo que un enlace fuerte corresponde a un camino corto. En la red de tópicos, las medidas usan la similitud bruta entre los tópicos. La cercanía, la intermediación y el vector propio se calculan con igraph (Csárdi & Nepusz, 2006), y el grado, la fuerza y el grado-fuerza, con NetworkX (Hagberg, Schult & Swart, 2008).

**Grafo de las medidas.** Por defecto, las medidas y las comunidades describen la **red dibujada** (el corte, el árbol máximo, los complementarios y los puentes positivos), con la opción *Centralidades y comunidades sobre la red dibujada*, en el formulario, activada. Con la opción desactivada, describen **todos los pares de similitud positiva** (el grafo del percentil 0), y el percentil, el árbol máximo, los complementarios y los puentes pasan a alterar el dibujo, pero no los valores. Las similitudes negativas nunca se consideran, y la tarjeta informa la base usada.

En una red dividida en componentes, la cercanía se calcula dentro del componente y se multiplica por la fracción de la red que alcanza el nodo (Wasserman & Faust, 1994), la intermediación considera solo los caminos dentro del componente y el vector propio se concentra en el componente dominante. El grado, la fuerza y las comunidades no se ven afectados.

## Referencias

Barrat, A., Barthélemy, M., Pastor-Satorras, R., & Vespignani, A. (2004). The
architecture of complex weighted networks. *Proceedings of the National
Academy of Sciences*, 101(11), 3747-3752.
https://doi.org/10.1073/pnas.0400087101

Blondel, V. D., Guillaume, J.-L., Lambiotte, R., & Lefebvre, E. (2008). Fast
unfolding of communities in large networks. *Journal of Statistical
Mechanics: Theory and Experiment*, 2008(10), P10008.
https://doi.org/10.1088/1742-5468/2008/10/P10008

Brandes, U. (2001). A faster algorithm for betweenness centrality. *Journal of
Mathematical Sociology*, 25(2), 163-177.
https://doi.org/10.1080/0022250X.2001.9990249

Clauset, A., Newman, M. E. J., & Moore, C. (2004). Finding community
structure in very large networks. *Physical Review E*, 70(6), 066111.
https://doi.org/10.1103/PhysRevE.70.066111

Csárdi, G., & Nepusz, T. (2006). The igraph software package for complex
network research. *InterJournal, Complex Systems*, 1695.

Hagberg, A. A., Schult, D. A., & Swart, P. J. (2008). Exploring network
structure, dynamics, and function using NetworkX. *Proceedings of the 7th
Python in Science Conference* (pp. 11-15).

Kruskal, J. B. (1956). On the shortest spanning subtree of a graph and the
traveling salesman problem. *Proceedings of the American Mathematical
Society*, 7(1), 48-50. https://doi.org/10.1090/S0002-9939-1956-0078686-7

Newman, M. E. J. (2001). Scientific collaboration networks. II. Shortest
paths, weighted networks, and centrality. *Physical Review E*, 64(1), 016132.
https://doi.org/10.1103/PhysRevE.64.016132

Newman, M. E. J. (2006). Modularity and community structure in networks.
*Proceedings of the National Academy of Sciences*, 103(23), 8577-8582.
https://doi.org/10.1073/pnas.0601602103

Newman, M. E. J., & Girvan, M. (2004). Finding and evaluating community
structure in networks. *Physical Review E*, 69(2), 026113.
https://doi.org/10.1103/PhysRevE.69.026113

Opsahl, T., Agneessens, F., & Skvoretz, J. (2010). Node centrality in weighted
networks: Generalizing degree and shortest paths. *Social Networks*, 32(3),
245-251. https://doi.org/10.1016/j.socnet.2010.03.006

Reichardt, J., & Bornholdt, S. (2006). Statistical mechanics of community
detection. *Physical Review E*, 74(1), 016110.
https://doi.org/10.1103/PhysRevE.74.016110

Traag, V. A., Waltman, L., & van Eck, N. J. (2019). From Louvain to Leiden:
Guaranteeing well-connected communities. *Scientific Reports*, 9, 5233.
https://doi.org/10.1038/s41598-019-41695-z

Wasserman, S., & Faust, K. (1994). *Social network analysis: Methods and
applications*. Cambridge University Press.
