---
label: "Licencia"
kicker: "Acerca de"
keywords: "licencia gpl polyform strict creative commons cc by-nc documentación uso comercial derechos de autor copyright redistribución código fuente terceros iramuteq autores permisos adicionales paquete de resultados servicios"
---

IATexto tiene tres partes, cada una con su propia licencia. El **motor de análisis (backend)** es software libre, la **interfaz gráfica (frontend)** es *source-available*, con el código público para lectura y uso restringido, y la **documentación** (esta wiki) tiene licencia Creative Commons. Los textos íntegros están en las subpáginas de esta sección.

## Resumen

| Parte | Qué es | Licencia |
|---|---|---|
| Motor de análisis (backend) | Lectura del corpus, preprocesamiento, modelos, estadísticas y la API que consulta la interfaz gráfica | GNU GPL, versión 3 o posterior (software libre) |
| Interfaz gráfica (frontend) | Las pantallas de la aplicación (web y escritorio) y el visualizador de los paquetes de resultados exportados | PolyForm Strict 1.0.0 (*source-available*, no es *open source*) |
| Documentación | Esta wiki | Creative Commons Atribución-NoComercial 4.0 (CC BY-NC 4.0) |

El motor de análisis y la interfaz gráfica son programas separados, que se comunican por HTTP. Se distribuyen juntos, pero la licencia de uno no se extiende al otro.

## Qué está permitido

| Situación | ¿Permitido? |
|---|---|
| Usar la aplicación para investigación, estudio, enseñanza o uso personal | Sí |
| Usar la aplicación en una universidad, institución pública de investigación, organización sin fines de lucro u organismo de gobierno | Sí, cualquiera que sea la fuente de financiación |
| Publicar las figuras, tablas y textos generados con la aplicación | Sí, porque la licencia trata del software, y no de los resultados producidos con él |
| Compartir el paquete de resultados exportado (`.zip`) | Sí, entero y sin modificación |
| Prestar servicios usando la aplicación (consultoría, asesoría metodológica, análisis bajo contrato) | Sí, porque lo que se cobra es el trabajo realizado, no el software |
| Vender, alquilar u ofrecer la aplicación como producto o servicio (incluso alojado), o incorporarla a un producto comercial | Solo con una licencia específica concedida por el autor |
| Modificar o redistribuir la interfaz gráfica, incluido el paquete de instalación | No |
| Usar, estudiar, modificar y redistribuir el motor de análisis | Sí, en los términos de la GPL, y los derivados distribuidos siguen bajo la GPL y con el código fuente disponible |
| Copiar, traducir o adaptar fragmentos de esta wiki en clases, tutoriales o material de estudio | Sí, con crédito y sin fines comerciales |
| Usar fragmentos de esta wiki en material que se vende (curso de pago, libro) | Solo con autorización del autor |

## Permisos adicionales de la interfaz

Además de la PolyForm Strict, el autor concede dos permisos (texto en el archivo
`iatexto-frontend/PERMISSOES-ADICIONAIS.md` del repositorio):

- **Compartir el paquete de resultados** (`.zip`), entero y sin
  modificación, con los avisos de licencia.
- **Prestar servicios usando IATexto**, incluso de forma remunerada,
  siempre que lo que se cobre sea el trabajo realizado, no el software. Sigue sin
  estar permitido vender, alquilar, alojar como servicio o incorporar IATexto a
  un producto comercial.

## Componentes de terceros

IATexto usa bibliotecas, datos, fuentes tipográficas y modelos de terceros,
cada uno con su propia licencia, listados en el archivo `THIRD-PARTY.md` de la raíz del
repositorio. Entre ellos están los diccionarios de lematización y las listas de
palabras vacías de **IRaMuTeQ** (© Pierre Ratinaud), distribuidos con la
aplicación, y la CHD, reimplementada a partir del código de IRaMuTeQ, ambos bajo la
GNU GPL versión 2 o posterior.

## Uso comercial

Los usos que estas licencias y los permisos adicionales no cubren, en especial
vender o incorporar la interfaz a un producto comercial, dependen de la
autorización del autor, a través del sitio [iatexto.com.br](https://iatexto.com.br).

## Textos íntegros

- **Backend · GPL-3.0** e **Interfaz · PolyForm Strict**: subpáginas de esta
  sección, con el mismo texto de los archivos `iatexto/LICENSE.md` e
  `iatexto-frontend/LICENSE.md` del repositorio.
- **Documentación · CC BY-NC 4.0**: subpágina de esta sección y
  [texto legal](https://creativecommons.org/licenses/by-nc/4.0/legalcode).
- Visión general de las tres: archivo `LICENSE.md` de la raíz del repositorio. El
  titular del copyright está en `AUTHORS.md`, y la financiación y las
  colaboraciones, en `ACKNOWLEDGEMENTS.md`.
