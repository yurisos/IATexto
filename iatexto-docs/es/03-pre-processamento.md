---
label: "03 · Preprocesamiento léxico"
kicker: "Etapa 03"
keywords: "palabras vacías palabras ignoradas stopwords lematización radicalización términos término con símbolo pol#tica tod@s números aislados covid19 emoji palabra de una letra palabras a preservar vista previa diacríticos tildes n-gramas min_df max_df max_features vocabulario tfidf sublinear_tf texto limpio sbert doc2vec lsa svd vectores de palabra n-simi stopwords-iso spacy universal dependencies simplemma iramuteq correcciones diccionario del usuario no reducir descartar multilingüe"
---

Define cuáles palabras del texto se tratan como términos del vocabulario, y cómo: qué se considera un término, la normalización ortográfica, la normalización léxica (lematización o radicalización) y las palabras vacías. Se aplica sobre el texto limpiado por la [Etapa 02](02-unidade-de-analise.md) y afecta la representación léxica del análisis.

## Alcance de las decisiones

| Resultado | Con SBERT o Qwen3 | Con Doc2Vec o LSA |
| --- | --- | --- |
| Qué tópicos se forman | No afectado | Afectado |
| Cómo se describen los tópicos (vocabulario característico, χ², etiquetas) | Afectado | Afectado |
| Estadísticas léxicas de la Etapa 04 | Afectado | Afectado |
| Redes de coocurrencia y NPMI | Afectado | Afectado |
| Mapa semántico y N-Simi (vectores de los términos) | Afectado | Afectado |

Con SBERT o Qwen3-Embedding, el agrupamiento parte del texto del documento tras la limpieza de la Etapa 02, sin el preprocesamiento de esta etapa. Con Doc2Vec o LSA, la representación semántica se aprende sobre el texto procesado y utiliza la representación léxica de los documentos, lo que interfiere en la formación de los tópicos por el agrupamiento de la Etapa 06.

## Controles

Los controles se organizan en cuatro secciones: **Normalización ortográfica** (mayúsculas y diacríticos), **Normalización léxica** (lematización, radicalización y diccionario personalizado), **Filtros del vocabulario** (palabras vacías y números) y **Tamaño del vocabulario**. Los n-gramas, los documentos válidos y los parámetros del TF-IDF están en las configuraciones avanzadas.

| Operación | Qué hace |
| --- | --- |
| Números | Elimina los números aislados (`2024`, `1º`). Los dígitos unidos a letras permanecen en el término (`covid19`). Activada por defecto. |
| Eliminación de diacríticos | 'café' → 'cafe'. Desactivada por defecto. |
| Lematización | Reduce a la forma canónica del diccionario: 'corriendo' → 'correr'. Activada por defecto. |
| Radicalización | Corta sufijos por reglas fijas: 'corriendo' → 'corr'. |
| Palabras vacías | Elimina las palabras de las listas del idioma y de la lista personalizada a filtrar, excepto las palabras a preservar. |

La vista previa muestra un fragmento del corpus antes y después del procesamiento, sin ejecutar la etapa: las palabras descartadas aparecen tachadas y las palabras normalizadas, subrayadas, con el motivo en el globo.

En un corpus multilingüe, las palabras vacías, el lematizador y el segmentador siguen el idioma de cada texto.

## Orden de las operaciones

| # | Operación |
| --- | --- |
| 1 | Limpieza y segmentación ([Etapa 02](02-unidade-de-analise.md)) |
| 2 | Sustitución de la puntuación por un espacio y eliminación de números aislados |
| 3 | Conversión a minúsculas |
| 4 | Normalización léxica |
| 5 | Eliminación de palabras vacías |
| 6 | Radicalización |
| 7 | Eliminación de diacríticos |

Consecuencias del orden:

- La eliminación de palabras vacías actúa sobre el término normalizado: una palabra de la lista elimina todo el grupo de formas con el mismo lema ('venir' elimina 'viene', 'vino', 'venido').
- En la lista personalizada a filtrar, un lema elimina el grupo entero ('escuela' elimina 'escuelas'); una forma original solo se elimina a sí misma.
- Las palabras a preservar son literales: preservar 'ser' no trae 'es' ni 'fue'.
- Las correcciones del diccionario personalizado definen el término final y no se radicalizan.

Las listas personalizadas se pueden importar y descargar en `.txt` (una palabra por línea) o `.csv` (primera columna).

En un corpus multilingüe, la secuencia se aplica por idioma, y los resultados forman un vocabulario único. Cuando la misma forma recibe términos diferentes en idiomas diferentes, la etapa muestra el conflicto; por defecto, el término final es la forma original encontrada en el texto.

## Qué es un término

Un término es una secuencia de uno o más caracteres de palabra (letras y dígitos). Las palabras con los símbolos `*`, `#`, `@` o `&` entre letras (`pol#tica`, `tod@s`) forman un único término, tal como se escribieron. Los demás signos, como `$`, `%`, guion, apóstrofo, barra y punto, separan palabras. Las direcciones de correo electrónico no forman términos. Con los emojis considerados como contenido ([Etapa 02](02-unidade-de-analise.md)), cada emoji es un término.

## Fuentes de las palabras vacías

| Fuente | Idiomas | Qué es |
| --- | --- | --- |
| IATexto | 28 | Clases gramaticales cerradas (pronombres, determinantes, preposiciones, conjunciones, auxiliares y numerales escritos con letras), extraídas de los treebanks de Universal Dependencies (de Marneffe et al., 2021). Predeterminada. |
| IRaMuTeQ | 13 | Formas tratadas como suplementarias por IRaMuTeQ. |
| stopwords-iso | 58 | Colección stopwords-iso, que reúne listas de varias fuentes publicadas, con palabras funcionales y también palabras de contenido. |
| spaCy | 71 | Listas de la biblioteca spaCy. |

Con más de una fuente marcada, las listas se unen. Las fuentes sin lista para el idioma quedan deshabilitadas.

Una forma entra en la lista IATexto cuando se usa como clase cerrada en al menos el 90% de sus ocurrencias en los treebanks del idioma. Los adverbios no se incluyen.

## Fuentes de la lematización

| Fuente | Idiomas | Qué es |
| --- | --- | --- |
| IRaMuTeQ | 11 | Diccionarios de IRaMuTeQ 0.8a7, sin alteración. Predeterminada. |
| simplemma | 50 | Paquete simplemma. |

Se elige una única fuente, sin combinación ni cambio automático. En los idiomas sin lematizador, la radicalización (Snowball) puede estar disponible.

### Diccionario personalizado

El diccionario personalizado se superpone a la fuente elegida, por idioma: cada par fija el término final de una forma, que la radicalización no altera. Dos destinos tienen botón propio:

- **no reducir**: mantiene la forma como término propio, fuera del grupo en que la colocó la fuente de la normalización léxica;
- **descartar** (`∅`): elimina la forma en ese idioma.

Las correcciones se pueden escribir o importar en CSV/TSV (columnas `forma` y `lema`) o JSON (`{"forma": "lema"}`). La normalización aplica un único paso del diccionario: una forma intermedia que permanezca en el vocabulario necesita su propia corrección.

## Tamaño del vocabulario

| Parámetro | Qué hace |
| --- | --- |
| Frecuencia mínima (`min_df`) | Descarta los términos presentes en menos documentos que el valor definido. Predeterminado 3. |
| Frecuencia máxima (`max_df`) | Descarta los términos presentes en más de la proporción definida de documentos. Predeterminado 1,00 (sin corte). |
| Tamaño máximo del vocabulario (`max_features`) | Mantiene solo los términos más frecuentes hasta el límite. Predeterminado 10.000; cero desactiva el límite. |

## Configuraciones avanzadas

| Parámetro | Qué hace |
| --- | --- |
| N-gramas | Rango de tamaño de los términos, en palabras vecinas (1 a 5). Predeterminado 1 a 1. |
| TF-IDF | Parámetros de scikit-learn. Predeterminado: normalización L2, `use_idf` y `smooth_idf` activados, `sublinear_tf` desactivado. |
| Solo documentos con vocabulario válido | Excluye los documentos sin ningún término ([Etapa 04](04-estatisticas-lexicais.md)). Solo se puede desactivar con SBERT o Qwen3-Embedding. |

Los n-gramas se identifican en el texto procesado, después de la eliminación de palabras vacías y de la normalización léxica. Las métricas de coherencia consideran solo unigramas, de modo que los n-gramas de la lista de un tópico quedan fuera de la medida, y la aplicación avisa cuando esto ocurre. En las redes, los n-gramas no se enlazan con las palabras que los componen.

## Referencias

de Marneffe, M.-C., Manning, C. D., Nivre, J., & Zeman, D. (2021). Universal
Dependencies. *Computational Linguistics*, 47(2), 255-308.
https://doi.org/10.1162/coli_a_00402
