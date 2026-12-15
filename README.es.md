# IATexto: Análisis de Datos Textuales con Lexicometría y Aprendizaje Automático

[Português](README.md) · [English](README.en.md) · Español · [Français](README.fr.md)

**IATexto** es un sistema integrado de análisis de datos textuales que combina
lexicometría y aprendizaje automático. La herramienta facilita la
identificación de temas y de patrones de relación entre los contenidos y el
vocabulario de un conjunto de textos. Sin usar IA generativa en ninguna etapa
del análisis, los resultados ofrecen indicadores y visualizaciones que apoyan
decisiones contextualizadas e interpretaciones fundamentadas en los datos.

Todo el procesamiento ocurre en el ordenador en el que está instalada la
aplicación, sin envío de datos a servidores externos.

[Descargar](https://github.com/yurisos/IATexto/releases) ·
[Documentación](iatexto-docs/es/00-visao-geral.md) ·
[Historial de versiones](CHANGELOG.es.md) · [Sitio web](https://iatexto.com.br)

## Etapas

La estructura de análisis de IATexto sigue 8 etapas integradas:

| Etapa | Qué hace |
| --- | --- |
| [01 · Base de datos](iatexto-docs/es/01-banco-de-dados.md) | Carga el archivo y define el tipo de cada variable: texto, categórica, descriptiva, temporal, lingüística o tópico. |
| [02 · Preparación del texto](iatexto-docs/es/02-unidade-de-analise.md) | Limpia el texto, define el idioma y segmenta el corpus en documentos. |
| [03 · Preprocesamiento léxico](iatexto-docs/es/03-pre-processamento.md) | Define los términos del vocabulario, las palabras vacías (stopwords) y la normalización léxica. |
| [04 · Estadísticas léxicas](iatexto-docs/es/04-estatisticas-lexicais.md) | Presenta indicadores cuantitativos sobre el vocabulario resultante del preprocesamiento y permite ajustar las listas de palabras vacías. |
| [05 · Representación semántica](iatexto-docs/es/05-representacao-semantica.md) | Calcula representaciones numéricas en vectores densos que codifican propiedades semánticas de los documentos y de los términos del vocabulario. |
| [06 · Modelado de tópicos](iatexto-docs/es/06-modelagem-de-topicos.md) | Agrupa los documentos en tópicos y extrae el vocabulario característico de cada tópico. |
| [07 · Refinamiento](iatexto-docs/es/07-refinamento.md) | Fusiona, excluye o renombra tópicos y clasifica los no clasificados por similitud semántica. |
| [08 · Resultados y exportación](iatexto-docs/es/08-resultados.md) | Reúne resultados detallados y visualizaciones del modelo final y exporta informes y archivos complementarios. |

La interfaz, la documentación y el informe metodológico están en portugués,
inglés, español y francés.

## Instalación

| Elemento | Mínimo | Recomendado |
| --- | --- | --- |
| Sistema | Windows 10 u 11, 64 bits | Windows 11 |
| Sistema (Mac) | macOS 12 o posterior, con chip Apple (M1 o posterior) | · |
| Memoria (RAM) | 8 GB | 16 GB |
| Espacio libre en disco | 4 GB | 6 GB o más |
| Tarjeta gráfica | No es necesaria | · |

### Windows

IATexto es una aplicación portátil: no tiene instalador y no escribe nada fuera
de su propia carpeta.

1. Descargue `IATexto-<versión>-win-x64.7z` desde
   [Releases](https://github.com/yurisos/IATexto/releases) o desde
   [iatexto.com.br](https://iatexto.com.br).
2. Extraiga el archivo en una carpeta con permiso de escritura, como
   *Documentos*.
3. Abra **IATexto.exe** en la carpeta extraída.
4. Si Windows muestra “Windows protegió su PC”, use *Más información* ›
   *Ejecutar de todas formas*, porque la aplicación todavía no tiene firma
   digital.

### macOS

1. Descargue `IATexto-<versión>-mac-arm64.zip` desde
   [Releases](https://github.com/yurisos/IATexto/releases) o desde
   [iatexto.com.br](https://iatexto.com.br).
2. Abra el `.zip` y arrastre **IATexto** a la carpeta *Aplicaciones*.
3. En la primera apertura, macOS bloquea la aplicación, porque todavía no
   tiene firma de Apple. Vaya a *Ajustes del Sistema* › *Privacidad y
   seguridad* › *Abrir igualmente*.
4. Si macOS indica que la aplicación está dañada, ejecute en la Terminal
   `xattr -dr com.apple.quarantine /Applications/IATexto.app` y ábrala de
   nuevo.

En macOS, los proyectos, los modelos y las preferencias quedan en
`~/Library/Application Support/IATexto`, fuera de la aplicación.

Los modelos de lenguaje de la Etapa 05 se descargan una sola vez, en la primera
ejecución con cada uno. Detalles en
[Instalación y datos](iatexto-docs/es/00-visao-geral/01-instalacao-e-dados.md).

## Documentación

La [documentación](iatexto-docs/es/00-visao-geral.md) es la misma que se muestra
dentro de la aplicación, en español, y también en
[portugués](iatexto-docs/), [inglés](iatexto-docs/en/) y
[francés](iatexto-docs/fr/). Describe cada etapa, cada parámetro y sus efectos
en los resultados.

## Privacidad

El corpus, las variables, los proyectos y los resultados nunca se envían a
ningún servidor. No hay cuenta, registro, telemetría ni recogida de datos de
uso. Internet solo se usa para descargar los modelos de lenguaje, el soporte de
GPU y las versiones nuevas. Detalles en
[Privacidad](iatexto-docs/es/13-privacidade.md).

## Cómo citar

Al informar un análisis, cite el software con la versión usada: los parámetros y
los procedimientos cambian entre versiones.

> Sousa, Y. S. O. (año). *IATexto: Análisis de Datos Textuales con
> Lexicometría y Aprendizaje Automático* (Versión X.Y.Z) [Software].
> https://iatexto.com.br

La referencia con el año y la versión en uso ya completados está en la
aplicación, en **Configuración › Cómo citar**, y al final del informe
metodológico. Los datos para gestores de referencias están en
[`CITATION.cff`](CITATION.cff).

## Soporte

Las dudas y los informes de problemas van a <contato@iatexto.com.br> o a las
[Issues](https://github.com/yurisos/IATexto/issues), que son públicas.
**Nunca adjunte el corpus ni datos de investigación.**

Este repositorio publica el código fuente de cada versión para su lectura. No es
un entorno de desarrollo y no acepta contribuciones de código.

## Código fuente

| Carpeta | Contenido |
| --- | --- |
| [`iatexto/`](iatexto/) | Motor de análisis en Python (API FastAPI y pipeline), con un README por etapa en `src/iatexto/steps/` |
| [`iatexto-frontend/`](iatexto-frontend/) | Interfaz (React y Electron) y visor del paquete de resultados |
| [`iatexto-docs/`](iatexto-docs/) | Documentación de la aplicación |

La organización del código está en [`ARQUITETURA.md`](ARQUITETURA.md) (en
portugués).

### Generar el ejecutable del motor de análisis

El motor de análisis es software libre (GPL-3.0-or-later). Para generar el
ejecutable `iatexto-api` a partir de este código, en Windows con PowerShell y
Python 3.11+:

```powershell
cd iatexto
python -m venv .venv
.\.venv\Scripts\pip install torch==<versión> --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\pip install -e ".[api]" pyinstaller
cd ..
.\iatexto\packaging\build_backend.ps1
```

La versión de torch es la fijada en
[`iatexto/pyproject.toml`](iatexto/pyproject.toml); el script rechaza cualquier
otra. La salida queda en `iatexto/packaging/dist/iatexto-api/`, con
`versoes-python.txt`, la lista exacta de los paquetes usados en el build, y
`licencas-python/`, sus licencias. El ejecutable distribuido en cada versión
incluye ambos.

Para ejecutar la API directamente desde el código, sin generar el ejecutable:

```powershell
cd iatexto
.\.venv\Scripts\iatexto-api            # arranca en http://127.0.0.1:8000
```

Variables de entorno: `IATEXTO_API_HOST` (por defecto `127.0.0.1`),
`IATEXTO_API_PORT` (`8000`) e `IATEXTO_WORKSPACE` (carpeta de proyectos; por
defecto `~/.iatexto/projects`).

## Uso de IA en el desarrollo

El código y la documentación técnica se escriben con asistencia de IA
generativa, bajo la especificación del autor, y pueden contener errores. Las
decisiones metodológicas son del autor. Lo que se hace con IA y cómo se verifica
está en [`USO-DE-IA.md`](USO-DE-IA.md) (en portugués).

## Licencia

IATexto tiene licencias distintas para cada parte (resumen en
[`LICENSE.md`](LICENSE.md)):

| Parte | Licencia | Qué permite |
|---|---|---|
| `iatexto/` (motor de análisis, incluido el build en `packaging/`) | [GPL-3.0-or-later](iatexto/LICENSE.md), software libre | Usar para cualquier fin, estudiar, modificar y redistribuir; los derivados distribuidos siguen siendo GPL, con código fuente |
| `iatexto-frontend/` (interfaz, aplicación de escritorio, visor del paquete de resultados) y este léame | [PolyForm Strict 1.0.0](iatexto-frontend/LICENSE.md), código disponible, **no** es open source | Solo uso no comercial (personal, investigación, enseñanza, instituciones sin ánimo de lucro y públicas); sin modificación y sin redistribución |
| `iatexto-docs/` (documentación) | [CC BY-NC 4.0](iatexto-docs/LICENSE.md) | Copiar, redistribuir, traducir y adaptar, con crédito y sin fines comerciales |

Las bibliotecas y los datos de terceros (incluidos los diccionarios de IRaMuTeQ,
bajo GNU GPL) conservan sus propias licencias: ver
[`THIRD-PARTY.md`](THIRD-PARTY.md). La explicación para quien usa la aplicación
está en [Licencia](iatexto-docs/es/12-licenca.md).

## Autoría

Titular de los derechos: Yuri Sá Oliveira Sousa
([`AUTHORS.md`](AUTHORS.md)). Financiación y colaboraciones:
[`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md).
