---
label: "01 · Base de datos"
kicker: "Etapa 01"
keywords: "corpus carga hoja de cálculo csv xlsx json txt iramuteq docx texto metadatos variables temporal lingüística tópico papel columna de texto IATexto varias columnas cuestionario preguntas abiertas código sin código binaria renombrar quitar recargar descriptiva categórica excluido booleana"
---

Carga el archivo con la base de datos del proyecto (hoja de cálculo, CSV, JSON, Word, TXT o corpus en el formato Alceste/IRaMuTeQ). El archivo se convierte en una tabla en la que cada fila es un texto de entrada y cada columna almacena textos, variables de contexto, información temporal, idioma o tópicos predefinidos.

## Columna de texto

La columna de texto se identifica automáticamente por el nombre `IATexto` (sin distinguir mayúsculas, tildes, espacios ni guiones bajos). Sin ella, se elige la columna con más palabras. Para cambiarla o añadir otra, basta con marcar como **texto** el tipo de las variables que almacenan contenido textual relevante para el análisis.

Las filas con la columna de texto vacía se descartan.

## Varias columnas de texto

Con más de una columna marcada como **texto**, cada celda llena se convierte en un texto, con las variables de su fila, en el orden de entrada. Cada columna de texto genera una variable binaria con el nombre de la columna, lo que permite indicar el contexto de origen de los documentos en el análisis.

## Tipos de variable

| Tipo | Uso |
| --- | --- |
| categórica | χ², Análisis de Correspondencias y perfil del tópico. Tipo predeterminado. |
| descriptiva | Acompaña al documento en la lectura, el filtro y la exportación, pero no se incluye en el análisis. |
| temporal | Serie temporal ([Etapa 08](08-resultados/05-serie-temporal.md)). Los valores se leen como fechas o, en el formato ordinal de la serie, como números. |
| lingüística | Idioma de cada texto (códigos ISO 639-1), para corpus multilingüe. |
| tópico | Sus valores definen los tópicos en el modo supervisado ([Etapa 06](06-modelagem-de-topicos.md)). |
| texto | Columna textual incluida en el corpus. |

Un valor de variable categórica solo se evalúa en la prueba de chi-cuadrado (χ²) cuando aparece en al menos tres documentos clasificados. En el Análisis de Correspondencias, el valor debe estar presente en al menos cinco documentos clasificados y ausente en al menos otros cinco. Las variables con valores `1`/`0` o `True`/`False` se leen como booleanas, y en el χ² y en el Análisis de Correspondencias solo aparece el valor verdadero, con el nombre de la variable.

## Renombrar una variable

El nombre en la lista es una etiqueta usada en todas las etapas, en el informe y en las exportaciones, mientras que el cálculo usa la columna original. Renombrar no rehace etapas, a diferencia de cambiar el tipo o quitar una variable.

## Quitar y recargar el archivo

**×** quita el corpus, las variables y las etapas ejecutadas, pero las configuraciones se mantienen. **↻** vuelve a leer el archivo del disco y descarta las etapas ya ejecutadas.

## Formatos aceptados

- `.csv`, `.xlsx`, `.json`: cada fila es un texto de entrada.
- `.txt` en el formato Alceste/IRaMuTeQ: las líneas `**** *Var_valor` separan los textos y definen las variables.
- `.txt` o `.docx` sin líneas `****`: el archivo entero es un texto, que se puede dividir en la segmentación de la [Etapa 02](02-unidade-de-analise.md).

En los archivos de texto con formato Alceste/IRaMuTeQ, una línea `-*nombre` abre un bloque marcado por el código `nombre`, que llega hasta el próximo `-*` o `****`. Cada código aparece en la lista de variables como fuente de texto, con el tipo **texto** o **excluido**, y funciona como una columna de texto de una hoja de cálculo. El fragmento sin código queda en **Sin código**.
