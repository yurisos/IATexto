---
label: "02 · Preparación del texto"
kicker: "Etapa 02"
keywords: "limpieza enlaces urls hashtags menciones correo electrónico guion bajo emojis emoji como contenido tono de piel segmentación párrafo ventana deslizante oraciones documentos segmentos lengua idioma multilingüe unidad de análisis superposición paso stride salto de línea ajuste de longitud mínimo máximo objetivo fusionar partir excluir fragmentos excluidos números símbolos alceste iramuteq ocurrencias UCE segmento de texto corpus pre-segmentado"
---

Define el idioma del corpus, lo que se retira en la limpieza y la unidad de análisis (**documento**), que puede ser el texto entero, cada párrafo o ventanas de N oraciones, según las configuraciones. Cada documento mantiene el vínculo con el texto de origen y hereda sus variables. Las decisiones de esta etapa afectan el vocabulario y la representación semántica de la [Etapa 05](05-representacao-semantica.md).

## Limpieza

| Control | Qué se retira |
| --- | --- |
| enlaces | direcciones `http(s)://` y `www.` |
| #hashtags | la hashtag entera (`#` al inicio de la palabra, seguido de letras) |
| @menciones | perfiles (`@nombre`) y direcciones de correo electrónico |
| guiones bajos | `_` se sustituye por un espacio |
| Emojis | eliminados (predeterminado) o considerados como contenido |

El texto mostrado sigue siendo el original. El texto u oración que queda vacío tras la limpieza no genera documento y entra en la lista de fragmentos excluidos.

Considerados como contenido, los emojis se tratan como términos del vocabulario. Las variaciones de tono de piel de un mismo emoji son ocurrencias del mismo término, y las correcciones de palabras vacías y de normalización léxica también se les aplican. Los modelos SBERT no reconocen todos los emojis, y la Etapa 05 informa la proporción no reconocida.

## Documento

| Salto de línea | Ventana deslizante | Documento |
| --- | --- | --- |
| ignorar o fin de oración | desactivada | el texto entero |
| fin de párrafo | desactivada | cada párrafo (línea) |
| ignorar o fin de oración | activada | N oraciones consecutivas |
| fin de párrafo | activada | N oraciones consecutivas, dentro de cada párrafo |

La ventana deslizante se define por el tamaño (oraciones por documento) y por el paso (oraciones que avanza cada documento), y un paso menor que el tamaño produce superposición. La oración se reconoce por las reglas de puntuación del idioma, y cada documento hereda las variables del texto de origen.

## Salto de línea

En las configuraciones avanzadas:

- **Ignorar**: el salto se trata como un espacio.
- **Fin de oración** (predeterminado): cada línea cierra una oración y la ventana puede reunir líneas vecinas.
- **Fin de párrafo**: ninguna ventana ni fusión atraviesa el límite entre líneas.

## Ajuste de longitud de las oraciones

Con la ventana activada, cada oración se mide en ocurrencias de palabras del texto limpio, sin contar números ni puntuación. Los valores predeterminados son mínimo 3, objetivo 30 y máximo 60.

- **Por debajo del mínimo**: fusionar con la oración anterior (predeterminado), excluir o mantener.
- **Por encima del máximo**: partir cerca del objetivo (predeterminado), de preferencia en punto y coma o dos puntos y, a continuación, en coma, excluir o mantener.

La oración larga excluida funciona como frontera, de modo que la ventana no junta lo que viene antes y lo que viene después de ella. La oración corta excluida solo se retira, sin interrumpir la ventana. Los fragmentos sin letras ni dígitos tras la limpieza siempre se excluyen y tampoco interrumpen la ventana.

## Fragmentos excluidos

Los fragmentos excluidos aparecen tachados en la vista previa, con el motivo en el globo de ayuda. Tras la ejecución, el número de excluidos, en la pestaña **Distribución**, abre la lista con texto, fragmento, motivo y ocurrencias, que se puede descargar en `.xlsx` o CSV. Después de la Etapa 03, la hoja de cálculo incluye también los documentos excluidos por falta de vocabulario. El informe metodológico describe cada regla de exclusión y su peso.

## Idioma del corpus

El idioma define el reconocimiento de las oraciones, las listas de palabras vacías, los lematizadores y las reglas de radicalización de la [Etapa 03](03-pre-processamento.md). Son 82 idiomas, que no incluyen aquellos que no separan las palabras con espacios, como el chino, el japonés, el tailandés y el tibetano. En un corpus multilingüe, el idioma de cada texto lo informa la variable lingüística de la [Etapa 01](01-banco-de-dados.md).

> Cambiar la limpieza o la segmentación invalida las etapas siguientes.
