---
label: "Privacidad"
kicker: "Acerca de"
keywords: "privacidad protección de datos lgpd rgpd datos personales confidencialidad local sin conexión sin internet red corpus entrevistas comité de ética telemetría rastreo recolección actualización descarga modelo servidor"
---

IATexto procesa todo **en su computadora**. El corpus, las variables, los
proyectos y los resultados nunca se envían a ningún servidor, ni al autor de
la aplicación ni a terceros. No hay cuenta, registro, telemetría ni
recolección de datos de uso.

## Resumen

| Qué | ¿Sale de su computadora? |
|---|---|
| Corpus, textos y variables | Nunca |
| Proyectos, modelos, tablas, gráficos y redes | Nunca, a menos que usted exporte los resultados y los comparta con otras personas |
| Uso de la aplicación (clics, etapas, tiempo de uso, errores) | Nunca: la aplicación no tiene telemetría |
| Registro de eventos y logs | Nunca: quedan en la carpeta de la aplicación |
| Solicitud de descarga de un modelo de lenguaje | Solo la primera vez que usa el modelo |
| Solicitud de descarga del soporte de GPU | Solo si activa la GPU |
| Consulta de versión nueva | Solo si la verificación está activada o cuando hace clic en verificar |

## Procesamiento local

Todas las etapas se ejecutan en su máquina: la lectura del corpus, el
preprocesamiento, las representaciones semánticas, el modelado de tópicos,
las estadísticas y las redes. El motor de análisis es un programa portátil
local que se comunica solo con la interfaz por una dirección interna de la
propia computadora (`127.0.0.1`). No es accesible por la red, ni siquiera
para otras computadoras de la misma red.

Los proyectos quedan en la carpeta que usted elija, o en la carpeta
`userdata` de la aplicación. No se hace ninguna copia en otro lugar.

## Cuándo la aplicación usa internet

Son solo tres situaciones y ninguna envía ningún dato o información de su
computadora o del corpus:

- **Modelo de lenguaje** (Etapa 05, SBERT o Qwen3-Embedding): la primera vez
  que se usa un modelo, la aplicación lo descarga de Hugging Face
  (`huggingface.co`). Después, queda guardado en la carpeta de la
  aplicación.
- **Soporte de GPU**: si activa la GPU en Configuración, la aplicación
  descarga PyTorch del servidor oficial (`download.pytorch.org`).
- **Actualizaciones**: la aplicación consulta el sitio de IATexto
  (`iatexto.com.br`) o GitHub al abrirse, si esa opción está activada, y
  cuando usted hace clic en verificar. La nueva versión se descarga de
  GitHub (`github.com`) solo después de su confirmación.

Como en cualquier descarga por internet, el sitio que entrega el archivo
(Hugging Face, PyTorch, GitHub o el sitio de IATexto) registra la dirección IP de la conexión.
GitHub también cuenta cuántas veces se descargó cada archivo, sin
identificar quién lo descargó.

Los enlaces al sitio web y a páginas externas se abren en su navegador y
siguen la política de privacidad de cada sitio.

## Usar sin internet

Con los modelos ya descargados, IATexto funciona completamente sin conexión.
Las representaciones LSA y Doc2Vec no descargan nada y la aplicación
funciona sin conexión desde el primer uso. La verificación de
actualizaciones puede desactivarse en Configuración › Actualizaciones.

## Datos sensibles

- **El paquete de resultados y los informes** exportados llevan fragmentos
  de los textos (los documentos característicos de cada tópico).
- **El Registro del proyecto**, copiado con el botón **Copiar**, puede
  contener fragmentos del corpus citados en avisos.
- **La protección de los archivos** (contraseña, cifrado del disco, copias
  de seguridad) es la del sistema: IATexto no añade ni quita protección.
