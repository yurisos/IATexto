---
label: "Coherencia y diversidad"
kicker: "Etapa 08 · Resultados"
keywords: "coherencia de los tópicos modelo definitivo refinamiento c_v c_npmi c_uci u_mass td irbo matriz curva por n tópicos externos etiqueta actual"
---

La pestaña aplica al **modelo final**, después de fusiones, exclusiones y reducción de los no clasificados, la misma evaluación de la [Etapa 06](../06-modelagem-de-topicos.md), que evalúa los tópicos del modelo inicial. Sin refinamiento, las dos evaluaciones miden el mismo modelo.

Los controles, las métricas, las subpestañas **Matriz** y **Curva por N**, los tópicos externos (icono de carga para importar y menú **⋯** para gestionar) y la descarga con la ficha de la evaluación se describen en [Coherencia y diversidad](../06-modelagem-de-topicos/01-coerencia-e-diversidade.md). Los tópicos externos importados en una etapa quedan disponibles en las dos.

Respecto a la Etapa 06, hay dos diferencias.

- **Identificación de los tópicos.** Cada fila del detalle se identifica por el título actual del tópico, incluidos los renombrados en la [Etapa 07](../07-refinamento.md), y no por los términos evaluados, que aparecen en el globo de la fila. Renombrar un tópico actualiza la pantalla sin nueva evaluación.
- **Tablas independientes.** Las dos etapas tienen tabla y selectores propios. La primera vez que se abre la pestaña, los selectores empiezan con los valores de la Etapa 06 y, a partir de la primera evaluación o del primer ajuste, pasan a ser independientes.

> Una fusión, exclusión o reducción de los no clasificados aplicada en la Etapa 07 descarta la matriz y la curva de esta pestaña, porque el modelo cambió, pero la evaluación de la Etapa 06 sigue siendo válida para el modelo inicial. Volver a ejecutar el modelado descarta las dos evaluaciones.
