// plotly_emoji.js — o Plotly com a fonte de emoji do app.
//
// O Plotly escreve cada texto (eixos, legendas, anotações, balões) com a
// ``font-family`` que a figura nomeia, e o navegador só recorre à fonte de
// emoji do app (``fonte_emoji.js``) se ela estiver na lista. Sem isso os
// gráficos mostravam os emojis da Segoe UI Emoji (sem bandeiras), e o resto
// do app, os da Noto.
//
// A família entra AQUI, na entrega da figura ao Plotly, e não nos
// construtores de ``charts/``: o ``theme.js`` e os construtores são
// conferidos contra figuras de referência, e a fonte
// de emoji é decisão de desenho, não da figura. Vale para a tela e para a
// exportação (``downloadImage``, ``toImage``), que passam por este mesmo módulo.

import { comEmoji } from "../fonte_emoji.js";

// Família de todo texto que a figura não nomeia (no lugar do "Open Sans"
// do Plotly, que não vem embutida e caía numa fonte do sistema).
const FAMILIA_PADRAO_DO_PLOTLY = '"IATexto Sans", sans-serif';

// Acrescenta a fonte de emoji a toda ``family`` de ``alvo``, no próprio
// objeto (quem guardou a referência do layout continua com ela). Vetores
// de números ou textos (as coordenadas dos pontos) não são percorridos.
function comEmojiNaFigura(alvo) {
  if (Array.isArray(alvo)) {
    if (alvo.length && alvo[0] && typeof alvo[0] === "object") alvo.forEach(comEmojiNaFigura);
    return alvo;
  }
  if (!alvo || typeof alvo !== "object" || ArrayBuffer.isView(alvo)) return alvo;
  for (const [chave, valor] of Object.entries(alvo)) {
    if ((chave === "family" || chave.endsWith(".family")) && typeof valor === "string") {
      alvo[chave] = comEmoji(valor);
    } else if (valor && typeof valor === "object") {
      comEmojiNaFigura(valor);
    }
  }
  return alvo;
}

// O layout com a fonte de emoji, inclusive na família padrão do gráfico.
function layoutComEmoji(layout) {
  const alvo = layout || {};
  comEmojiNaFigura(alvo);
  alvo.font = { ...(alvo.font || {}), family: comEmoji(alvo.font?.family || FAMILIA_PADRAO_DO_PLOTLY) };
  return alvo;
}

// O módulo do Plotly com as chamadas que recebem fonte passando por aqui.
function envolver(Plotly) {
  return {
    ...Plotly,
    react: (gd, data, layout, config) =>
      Plotly.react(gd, comEmojiNaFigura(data), layoutComEmoji(layout), config),
    newPlot: (gd, data, layout, config) =>
      Plotly.newPlot(gd, comEmojiNaFigura(data), layoutComEmoji(layout), config),
    relayout: (gd, atualizacao) => Plotly.relayout(gd, comEmojiNaFigura(atualizacao)),
    restyle: (gd, atualizacao, indices) => Plotly.restyle(gd, comEmojiNaFigura(atualizacao), indices),
    update: (gd, traces, layout, indices) =>
      Plotly.update(gd, comEmojiNaFigura(traces), comEmojiNaFigura(layout), indices),
    downloadImage: (figura, opcoes) =>
      Plotly.downloadImage(
        { ...figura, data: comEmojiNaFigura(figura.data), layout: layoutComEmoji(figura.layout) },
        opcoes,
      ),
    toImage: (figura, opcoes) =>
      Plotly.toImage(
        { ...figura, data: comEmojiNaFigura(figura.data), layout: layoutComEmoji(figura.layout) },
        opcoes,
      ),
  };
}

let _plotly = null;

// O Plotly (chunk à parte, carregado sob demanda) já envolvido.
function importarPlotly() {
  if (!_plotly) _plotly = import("plotly.js-dist-min").then(envolver);
  return _plotly;
}

export { comEmojiNaFigura, importarPlotly, layoutComEmoji };
