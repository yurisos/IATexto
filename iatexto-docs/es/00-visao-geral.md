---
label: "IATexto"
kicker: "Comenzar"
keywords: "visión general iatexto flujo etapas asistente carril ejecutar avanzar volver desactualizado ejecución interrumpir bloqueado en ejecución procesamiento local versión"
---

**IATexto** es un sistema integrado de análisis de datos textuales que combina lexicometría y aprendizaje automático. La herramienta facilita la identificación de temas y de patrones de relación entre los contenidos y el vocabulario de un conjunto de textos. Sin usar IA generativa en ninguna etapa del análisis, los resultados ofrecen indicadores y visualizaciones que apoyan decisiones contextualizadas e interpretaciones fundamentadas en los datos.

Todo el procesamiento ocurre en la computadora en la que está instalada la aplicación, sin envío de datos a servidores externos ([Privacidad](13-privacidade.md)).

## Cómo funciona el flujo

La estructura de análisis de IATexto sigue 8 etapas integradas. Los botones de las etapas, en la parte superior, llevan a cualquier etapa disponible. A la derecha están el botón de ejecutar (▸ en la primera ejecución, ↻ para rehacer) y la flecha de avanzar, y a la izquierda, la flecha de volver. Mientras la etapa no se ha ejecutado, la flecha de avanzar es doble (≫) y ejecuta la etapa antes de avanzar.

Cambiar la configuración de una etapa marca con ⚠ las etapas desactualizadas, sin borrar resultados. Ejecutar rehace solo lo que depende del cambio.

Durante la ejecución, el botón de ejecutar pasa a ■ al pasar el ratón y permite interrumpir el procesamiento en un punto seguro. No siempre se puede interrumpir el modelado de la Etapa 06.

| Etapa | Qué hace |
| --- | --- |
| [01 · Base de datos](01-banco-de-dados.md) | Carga el archivo y define el tipo de cada variable: texto, categórica, descriptiva, temporal, lingüística o tópico. |
| [02 · Preparación del texto](02-unidade-de-analise.md) | Limpia el texto, define el idioma y segmenta el corpus en documentos. |
| [03 · Preprocesamiento](03-pre-processamento.md) | Define los términos del vocabulario, las palabras vacías (stopwords) y la normalización léxica. |
| [04 · Estadísticas léxicas](04-estatisticas-lexicais.md) | Presenta indicadores cuantitativos sobre el vocabulario resultante del preprocesamiento y permite ajustar las listas de palabras vacías. |
| [05 · Representación semántica](05-representacao-semantica.md) | Calcula representaciones numéricas en vectores densos que codifican propiedades semánticas de los documentos y de los términos del vocabulario. |
| [06 · Modelado de tópicos](06-modelagem-de-topicos.md) | Agrupa los documentos en tópicos y extrae el vocabulario característico de cada tópico. |
| [07 · Refinamiento](07-refinamento.md) | Fusiona, excluye o renombra tópicos y clasifica los no clasificados por similitud semántica. |
| [08 · Resultados](08-resultados.md) | Reúne resultados detallados y visualizaciones del modelo final y exporta informes y archivos complementarios. |

Esta documentación corresponde a IATexto **1.0.0-beta.1**.
