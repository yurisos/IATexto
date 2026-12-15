// exports/png_do_svg.js — o PNG de um SVG exportado, pintado num canvas.
//
// Serve aos gráficos Plotly (``charts/exportar.js``) e aos desenhados em
// SVG pelo app (``exports/imagem_svg.js``). O SVG chega com as fontes do
// app embutidas (``fontes_embutidas.js``): como imagem, ele não enxerga as
// ``@font-face`` da página.

import i18n from "../i18n/index.js";
import { pngComDpi } from "./png_dpi.js";

// PNG (Blob) do texto SVG de ``width`` × ``height``, pintado em ``escala``,
// com a densidade de exportação.
export async function pngDoSvg(texto, width, height, escala) {
  const imagem = new Image();
  await new Promise((pronto, falha) => {
    imagem.onload = pronto;
    imagem.onerror = () => falha(new Error(i18n.t("common:downloadMenu.noPlot")));
    imagem.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(texto)}`;
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * escala);
  canvas.height = Math.round(height * escala);
  const ctx = canvas.getContext("2d");
  ctx.scale(escala, escala);
  ctx.drawImage(imagem, 0, 0, width, height);
  return pngComDpi(await new Promise((pronto) => canvas.toBlob(pronto, "image/png")));
}
