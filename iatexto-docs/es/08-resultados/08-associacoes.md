---
label: "Asociaciones (χ²)"
kicker: "Etapa 08 · Resultados"
keywords: "asociaciones chi-cuadrado chi2 χ² significación p-valor sobrerrepresentación subrepresentación contingencia tabla 2×2 corpus clasificado no clasificados mínimos documentos especificidad representatividad términos categorías variables"
---

La pestaña **Asociaciones (χ²)** presenta, en una tabla paginada y con búsqueda, todas las asociaciones probadas entre tópicos y términos o variables. La misma prueba define el vocabulario χ² de cada tópico, las variables asociadas, la marca en negrita en los textos y los enlaces entre tópico y término y entre tópico y variable en la red de tópicos.

## La prueba

Para cada par tópico × término o tópico × variable, el χ² compara la frecuencia **observada** en una tabla de contingencia 2×2 (documentos del tópico y de los demás tópicos, con y sin el término) con la frecuencia **esperada** si el término se distribuyera al azar. El signo indica la dirección, con valores **positivos** para la sobrerrepresentación en el tópico y **negativos** para la subrepresentación. La significación se marca como *** p < 0,001 · ** p < 0,01 · * p < 0,05.

El χ² mide la **especificidad**, es decir, cuánto se aleja la distribución del término en el tópico de lo esperado por azar, y no el número de documentos del tópico en que aparece el término.

**Base.** El tópico se compara con los demás documentos **clasificados**, y no con el corpus entero. Del mismo modo, en IRaMuTeQ, la clase se compara con los demás segmentos de texto retenidos en la clasificación. Los no clasificados quedan fuera de la tabla de contingencia y no tienen vocabulario χ² ni variables asociadas. Por eso, excluir un tópico o reducir los no clasificados en la [Etapa 07](../07-refinamento.md) altera la base y las puntuaciones de los tópicos restantes.

**Mínimos.**

- **Prueba.** Todo término o variable presente en al menos **3 documentos clasificados** se prueba, y los demás no aparecen en la tabla.
- **Vocabulario χ² del tópico.** Reúne los términos **sobrerrepresentados**, significativos y presentes en al menos **2 documentos del propio tópico**, del mayor χ² al menor, hasta el límite de **Términos por tópico (χ²)** de la [Etapa 06](../06-modelagem-de-topicos.md).
- **Variables asociadas.** Siguen las mismas reglas, y la subrepresentación no tiene mínimo en el tópico.

Los términos que no integran el vocabulario χ² se siguen evaluando con los otros dos criterios y, si son relevantes por el N-TF-IDF o por el N-Simi, aparecen en el Perfil del tópico sin valor en la columna χ².

## La tabla

La tabla presenta todas las asociaciones probadas, positivas y negativas, significativas o no, sin el límite de términos por tópico. Los valores significativos aparecen en negrita, en azul oscuro en la sobrerrepresentación y en rojo en la subrepresentación, tanto en las puntuaciones como en la contingencia, y los demás valores quedan en negro. Las variables aparecen en negrita, para que se distingan de los términos.

Hacer clic en una celda abre los textos de ese tópico con el término o la variable, con la dirección y la significación del χ² en la parte superior, y el panel muestra solo ese tópico y el Corpus general. Hacer clic en el término abre el Corpus general.

La tabla se exporta en hoja de cálculo y en CSV en el paquete de resultados (`chi2` y `contingencia`, ver [Exportación](12-exportacao.md)).
