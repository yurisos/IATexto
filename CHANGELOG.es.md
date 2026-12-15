# Historial de versiones

Lo que cambia en cada versión de IATexto, para quien usa la aplicación. La más
nueva aparece primero. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).

## Cómo leer

Cada versión informa solo las secciones que se aplican:

| Sección | Contenido |
| --- | --- |
| **Cambios en los resultados** | Cálculos que cambiaron y en qué etapa. Ejecutar la etapa de nuevo puede dar un resultado distinto; un resultado ya calculado no cambia por sí solo. |
| **Proyectos** | Qué esperar al abrir proyectos de versiones anteriores. |
| **Nuevo** | Funciones añadidas. |
| **Modificado** | Funciones que actúan de otro modo, sin efecto en los resultados. |
| **Corregido** | Errores corregidos. Los que afectaban a los resultados van en "Cambios en los resultados". |
| **Eliminado** | Funciones que se quitaron. |
| **Seguridad** | Correcciones de seguridad y de privacidad. |

El número sigue el [versionado semántico](https://semver.org/lang/es/), leído a
partir de los proyectos guardados. En `1.2.3`:

- el **tercer** número cambia cuando solo hay correcciones;
- el **segundo**, cuando hay funciones nuevas, y los proyectos anteriores siguen
  abriéndose;
- el **primero**, cuando un proyecto anterior no pueda abrirse tal como está.

Los proyectos creados a partir de la primera versión pública, incluidas las
versiones `beta` que preceden a la 1.0.0, se abren en todas las versiones
siguientes hasta la 2.0.0.

Al citar IATexto, indique la versión usada en el análisis: aparece en
**Configuración › Cómo citar** y en el informe metodológico.

## [1.0.0-beta.1] - 2026-12-15

Primera versión pública de IATexto.

### Proyectos

- Los proyectos creados en esta versión se abren en la 1.0.0 y en las versiones
  siguientes hasta la 2.0.0.

### Nuevo

- **Base de datos.** Importación de hojas de cálculo (`.xlsx`), CSV, JSON, Word
  (`.docx`) y textos en el formato Alceste/IRaMuTeQ. Una o más columnas de texto
  y variables con roles propios (categórica, descriptiva, temporal, lingüística,
  tópico).
- **Preparación y preprocesamiento.** Limpieza del texto, segmentación por
  párrafos o por ventana de oraciones, lematización, radicalización, listas de
  palabras vacías por idioma y corpus multilingüe.
- **Estadísticas léxicas.** Vocabulario retenido y quitado, con frecuencias y
  matrices documento × término.
- **Representación semántica.** SBERT, Qwen3-Embedding, Doc2Vec y LSA,
  ejecutados en el propio ordenador, con vista previa del mapa semántico.
- **Modelado de tópicos.** Agrupamiento por HDBSCAN, por la Clasificación
  Jerárquica Descendente (método Reinert) o por una variable de la base de
  datos. Evaluación de coherencia y diversidad.
- **Refinamiento.** Fusión, exclusión y cambio de nombre de tópicos, reducción
  de los no clasificados y máscaras de etiquetas. Las operaciones pueden
  deshacerse, con las salvedades descritas en la documentación.
- **Resultados.** Red de tópicos, dendrograma, mapa semántico, Análisis de
  Correspondencias, serie temporal, redes y nubes de palabras, asociaciones por
  χ² y lectura detallada del corpus.
- **Exportación.** Informe metodológico, visor interactivo que se abre sin la
  aplicación, tablas en `.xlsx` y `.csv`, redes en `.graphml`, imágenes y corpus
  en el formato Alceste/IRaMuTeQ.
- **Aplicación.** Interfaz, informe metodológico y documentación en portugués,
  inglés, español y francés, exportación e importación de proyectos, uso
  opcional de tarjeta gráfica y actualización desde la propia aplicación.

### Limitaciones conocidas

- La aplicación no tiene firma digital: al abrirla por primera vez, el sistema
  puede pedir confirmación.
- Las traducciones al inglés, español y francés se hicieron con IA y no han
  pasado por revisión.

[1.0.0-beta.1]: https://github.com/yurisos/IATexto/releases/tag/v1.0.0-beta.1
