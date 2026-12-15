---
label: "Fusión"
kicker: "Etapa 07 · Refinamiento"
keywords: "fusión"
---

La pestaña **Fusión** une tópicos iniciales en categorías, por el dendrograma o por selección manual (botones **Dendrograma** y **Selección**, en la parte superior de la pestaña). La fusión se aplica una vez por modelado y **deshacer fusión** restaura el modelo anterior.

## Fusión por el dendrograma

La distancia de corte y el número de tópicos definen el mismo corte. Hacer clic o arrastrar el cursor en el árbol mueve el corte.

El árbol une los tópicos por enlace promedio (UPGMA) sobre la distancia 1 − coseno entre los centroides. La altura de cada unión es 1 − la similitud media entre los tópicos de los dos lados, de 0 (idénticos) a 2 (opuestos), con 1 neutro. Las uniones por debajo del corte reciben el color que tendrá el tópico fusionado en la Etapa 08.

Con la CHD, el árbol representa el orden de las divisiones jerárquicas, y el punto de corte deshace la división más reciente.

Si alguna máscara tiene etiquetas de tópico, la fusión las transfiere al ámbito previo a la fusión, tras confirmación.

## Fusión por selección

La lista de tópicos muestra número, etiqueta, tres términos y tamaño. Hacer clic en un tópico lo incluye en el grupo activo o lo retira, mientras que **+** crea otro grupo. Cada fila indica también el vecino más cercano en el dendrograma, que se puede incluir con un clic. Cada grupo necesita al menos dos tópicos, y el campo de cada grupo define la etiqueta del tópico fusionado. **Aplicar** fusiona todos los grupos a la vez.

## Etiquetas antes y después de la fusión

Los tópicos fusionados reciben numeración y etiqueta nuevas. Después de la fusión, esta pestaña edita las etiquetas del modelo inicial, mostradas en el dendrograma previo a la fusión de la Etapa 08, e indica en qué tópico se incluyó cada tópico inicial (`→ 4`).
