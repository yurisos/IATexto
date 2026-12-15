---
label: "07 · Refinamiento"
kicker: "Etapa 07"
keywords: "fusión fusionar tópicos no clasificados outliers reducir clasificar reasignar etiquetas renombrar excluir exclusión dendrograma previo a la fusión corte selección máscaras máscara de variables máscara de vocabulario historial deshacer restaurar umbral coseno chd árbol"
---
Ajusta la solución de tópicos en cuatro pestañas: [Tópicos](07-refinamento/01-topicos.md), [Fusión](07-refinamento/02-fusao.md) y [No clasificados](07-refinamento/03-nao-classificados.md), que alteran el modelo, y [Máscaras](07-refinamento/04-mascaras.md), que altera solo las etiquetas mostradas.

| Operación | Qué hace | ¿Reversible? |
| --- | --- | --- |
| Etiquetas | Renombra tópicos en todas las visualizaciones y en el informe. | Sí |
| Exclusión | Retira tópicos del modelo, y sus documentos quedan no clasificados. | Sí, mientras ninguna fusión ni reducción de los no clasificados venga después. |
| Fusión | Une tópicos por el dendrograma o por selección. | Sí. Deshacer la fusión deshace también las operaciones posteriores. |
| Reducción de los no clasificados | Asigna cada documento no clasificado al tópico de centroide más cercano, siempre que el coseno cumpla el umbral definido. | Sí, mientras ninguna fusión ni exclusión venga después. No se aplica a la CHD. |

> La fusión y la reducción de los no clasificados se aplican una vez por modelado.

## Historial de las operaciones

El orden de las operaciones altera el resultado. Por ejemplo, los documentos clasificados antes de la fusión se incluyen en los tópicos fusionados. El panel de la derecha lista las operaciones aplicadas, en el orden en que ocurrieron. Las ediciones aún no aplicadas se mantienen al cambiar de pestaña. Cuando una operación renumera los tópicos, las ediciones hechas con la numeración anterior se descartan, con aviso, porque pasarían a referirse a otros tópicos.
