---
label: "Instalación y datos"
kicker: "IATexto"
keywords: "requisitos instalación windows portátil 7z memoria ram disco descarga modelo de lenguaje userdata carpeta de la aplicación proyectos exportar importar versión nueva hf_cache torch liberar espacio reabrir proyecto carpeta del proyecto"
---

## Requisitos

| Ítem | Mínimo | Recomendado |
| --- | --- | --- |
| Sistema | Windows 10 u 11, 64 bits | Windows 11 |
| Memoria (RAM) | 8 GB | 16 GB |
| Espacio libre en disco | 4 GB | 6 GB o más |
| Tarjeta de video | No es necesaria | · |
| Internet | Para descargar la aplicación y los modelos de lenguaje y, si la opción está activada, para buscar nuevas versiones | · |

La aplicación ocupa cerca de 1,6 GB tras la extracción. Los modelos SBERT (0,5 a 1,4 GB) y Qwen3-Embedding (cerca de 1,2 GB) se descargan una sola vez, en la primera ejecución de la Etapa 05 con cada uno. LSA y Doc2Vec no requieren descarga.

## Instalación (Windows)

IATexto es una aplicación portátil: no tiene instalador y no graba nada fuera de su propia carpeta.

1. Descargue `IATexto-<versión>-win-x64.7z` en www.iatexto.com.br.
2. Extraiga el archivo en una carpeta con permiso de escritura, como *Documentos*. En carpetas protegidas, como *Archivos de programa*, los proyectos no se pueden grabar.
3. Abra **IATexto.exe** en la carpeta extraída.
4. Si Windows muestra “Windows protegió su PC”, use *Más información* › *Ejecutar de todas formas*, porque la aplicación aún no tiene firma digital.

## Dónde quedan los datos

Los proyectos, los modelos descargados y las preferencias quedan en la carpeta `userdata`, dentro de la carpeta de la aplicación, de modo que mover o borrar la carpeta de la aplicación mueve o borra los proyectos. La actualización desde la propia aplicación (**Configuración › Actualizaciones**) lleva proyectos, modelos descargados, soporte de GPU y preferencias a la nueva versión. **Exportar proyecto** e **Importar**, en la pantalla de proyectos, transfieren un proyecto a otra carpeta u otra computadora. La carpeta de proyectos se puede cambiar en **Configuración**.

**Liberar espacio**, en la pantalla de proyectos, borra los resultados procesados de un proyecto y mantiene el corpus y la configuración.

## Reabrir un proyecto

Al reabrir un proyecto, las etapas concluidas se restauran desde el disco, sin reprocesamiento. El botón 📁 junto al nombre del proyecto abre su carpeta.
