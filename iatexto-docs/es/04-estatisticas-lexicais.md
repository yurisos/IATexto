---
label: "04 · Estadísticas léxicas"
kicker: "Etapa 04"
keywords: "vocabulario frecuencia contingencia tf-idf medio hápax formas originales vocabulario quitado matriz documento término dispersa documentos excluidos sin vocabulario válido marcar palabra vacía preservar aplicar descartar"
---

Presenta el vocabulario resultante de la [Etapa 03](03-pre-processamento.md) en tablas descriptivas, con estadísticas de la distribución de cada término en el corpus, calculadas sobre la representación léxica de los documentos (bolsa de palabras). Presenta también el vocabulario quitado.

## Columnas de la tabla

| Métrica | Qué mide |
| --- | --- |
| Frecuencia (F) | Ocurrencias del término en el corpus. |
| Contingencia (N) | Documentos en los que aparece el término. |
| TF-IDF medio | Media del TF-IDF del término en todos los documentos del corpus, dividida por la mayor media del vocabulario, de modo que el término de mayor media vale 1. |
| Formas originales | Formas del texto reducidas al término, con el conteo de ocurrencias de cada una. |

La tabla se exporta en el paquete de resultados de la Etapa 08.

## Documentos sin vocabulario

Los documentos que quedan sin ningún término tras el preprocesamiento se excluyen del análisis, y el resumen lateral muestra la cantidad. En la base clasificada exportada, estos documentos aparecen con el estado "Excluido (sin vocabulario válido)".

Con SBERT o Qwen3-Embedding, la exclusión se puede desactivar en las configuraciones avanzadas de la Etapa 03, ya que estos documentos se representan por el texto original y pueden formar un tópico sin vocabulario característico.

## Ajustar las listas desde las tablas

Las tablas de vocabulario retenido y quitado editan las listas de la Etapa 03:

- **⊘**, en el vocabulario retenido, marca el término como palabra vacía, con todas sus formas asociadas;
- **✓**, en el vocabulario quitado, marca la forma como palabra a preservar.

**Aplicar** graba las marcas en las listas de la Etapa 03, que queda desactualizada hasta la próxima ejecución; **descartar** deshace las marcas.
