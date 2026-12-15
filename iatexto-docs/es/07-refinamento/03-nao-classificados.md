---
label: "No clasificados"
kicker: "Etapa 07 · Refinamiento"
keywords: "no clasificados"
---

La pestaña **No clasificados** permite clasificar en los tópicos del modelo vigente los documentos que el modelado dejó sin tópico. El enlace **restaurar** deshace esta reducción mientras no haya una fusión o exclusión posterior. La reducción de los no clasificados no se aplica a la CHD.

## Reducir los no clasificados

Cada documento no clasificado se asigna al tópico de centroide más cercano, siempre que el coseno entre ellos sea mayor o igual al **umbral**. El umbral va de 0 a 1 y es el mismo para todos los tópicos. El coseno va de −1 a 1, y 0 indica proximidad neutra (ver [Similitud semántica](../06-modelagem-de-topicos.md)).

El histograma muestra el coseno entre cada documento y el tópico más cercano y se puede ajustar: hacer clic o arrastrar sobre el gráfico mueve el umbral. Las barras a la derecha de la línea corresponden a los documentos que se clasificarán, y los cosenos negativos quedan en la primera barra y no se pueden clasificar. La etiqueta de la línea informa el umbral (`cos ≥ 0,30`) y el porcentaje de los documentos clasificados que están menos cerca de su propio tópico que ese valor. El umbral empieza en el percentil 20 de esos cosenos. El icono de descarga, junto al título, exporta la imagen y la similitud de cada documento (ver [Exportación](../08-resultados/12-exportacao.md)).

El documento clasificado pasa a formar parte del centroide y del vocabulario del tópico que lo recibe. En el mapa semántico, que resulta de otra proyección, puede aparecer lejos de los demás documentos del tópico.

Mientras la reducción se puede deshacer, la pestaña muestra el umbral aplicado, el total de documentos clasificados y cuántos recibió cada tópico. Después de una fusión o exclusión, los tópicos se renumeran y solo permanece el conteo de no clasificados.
