// theme.js — tokens de estilo das figuras Plotly.
// Único lugar de src/charts/ com literal de cor, fonte ou margem; a paleta
// de tópicos NÃO mora aqui — vem de ../topicos.js, compartilhada com o
// backend.

import TEMPLATES from "./templates.json" with { type: "json" };

// Famílias do app (``fonts.css``): rótulos dentro do gráfico em
// ``FONT_LABEL`` (Inter 700), títulos de eixo e legendas em Inter,
// números e datas dos eixos em JetBrains Mono. Todas embutidas, iguais em
// qualquer máquina e no PNG/SVG exportado.
export const FONT_LABEL = "IATexto Rotulo";
export const FONT_TITLE = "IATexto Sans";
export const FONT_BODY = "IATexto Sans";
export const FONT_NUM = "IATexto Mono";

// Cores recorrentes em >= 3 figuras no relatório de derivação.
export const COLOR_AXIS_TITLE = "#666666";
export const COLOR_LEGEND = "#333";
export const PLOT_BGCOLOR = "white";
export const GRIDCOLOR = "snow";

// Blocos de layout compartilhados.
export const AXIS_TITLE_FONT = { family: FONT_TITLE, color: COLOR_AXIS_TITLE };
export const TICK_FONT = { family: FONT_NUM };

// Eixos dos mapas (UMAP, AFC, mapa semântico): título e ticks iguais.
export const MAP_AXIS_TITLE_FONT = { size: 12, color: COLOR_AXIS_TITLE, family: FONT_BODY };
export const MAP_AXIS_TICK_FONT = { size: 10, color: "#888888", family: FONT_NUM };
export const LEGEND_STYLE = {
  font: { family: FONT_BODY, size: 12, color: COLOR_LEGEND },
  title: { font: { family: FONT_TITLE, size: 14, color: COLOR_LEGEND } },
};

// Template Plotly por figura (ver templates.json:
// template_0 = default do plotly.py — UMAP/AFC/painel/mapa semântico;
// template_1 = plotly_white — dendrogramas; template_2 = simple_white —
// série temporal).
export function templateFor(figure) {
  for (const { figuras, template } of Object.values(TEMPLATES)) {
    if (figuras.some((f) => figure === f || f.startsWith(figure))) return template;
  }
  return undefined;
}

// Mistura a cor hex com branco pelo fator, truncando como o ``int()`` do
// Python, e devolve hex MAIÚSCULO. Tem de dar o mesmo resultado que
// ``clarear_cor`` do backend (steps/model/utils/cores.py).
export function clarearCor(cor, fator = 0.5) {
  const r = parseInt(cor.slice(1, 3), 16);
  const g = parseInt(cor.slice(3, 5), 16);
  const b = parseInt(cor.slice(5, 7), 16);
  const hex = (v) => Math.trunc(v + (255 - v) * fator).toString(16).padStart(2, "0").toUpperCase();
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}
