import { GIRO_DO_EIXO_X } from "./eixos.js";
import { COR_PONTO, FONTE_PADRAO, MARCADOR_SEM_BOLHA, OPACIDADE_TERMO, normalizarLog, tamanhosDosPontos } from "./rotulos.js";
import { FONT_LABEL, MAP_AXIS_TICK_FONT, MAP_AXIS_TITLE_FONT, templateFor } from "./theme.js";
// word_map.js — builder do mapa semântico de palavras (Etapa 05). Função
// pura: payload de GET /results/embed/word-map (arrays paralelos
// words/x/y[/z]/freq/tfidf/count/forms) → { data, layout, alvos, rotulos }.
// O peso de cada termo é N (``count``, documentos com o termo); pacote
// anterior ao campo cai em F. Um trace só, de pontos, com TODOS os termos:
// é dele que vem o balão do app (src/plot_tips.js), com
// ``hoverinfo: "none"`` e ``alvos`` dizendo qual termo está sob cada
// ponto. Os rótulos não vão na figura: ``rotulos`` é a especificação que
// src/charts/rotulos_na_tela.js usa para escolher, na vista, quais termos
// ganham texto sem sobreposição. No 2D os pontos são ``scattergl`` (zoom
// fluido); a exportação volta a cópia para ``scatter``.

// Alvo do balão e do clique de cada termo, na ordem do payload. ``label``
// é o termo BRUTO (a consulta de vizinhos e a máscara partem dele).
function alvosDosTermos(data) {
  return data.words.map((w, i) => ({
    tipo: "termo",
    label: w,
    count: data.count?.[i] ?? null,
    f: data.freq[i],
    tfidf: data.tfidf[i],
    forms: data.forms?.[i] ?? null,
    formsResto: data.forms_rest?.[i] ?? 0,
  }));
}

// Tamanho da fonte por termo: o peso normalizado na faixa pedida.
function tamanhosDaFonte(pesosNorm, fontSizeMin, fontSizeMax) {
  return pesosNorm.map((t) => fontSizeMin + t * (fontSizeMax - fontSizeMin));
}

// Layout do plano 2D.
function layoutPlano(axisTitle, width, height) {
  const axisStyle = { zeroline: false, showgrid: true, gridcolor: "snow", tickfont: MAP_AXIS_TICK_FONT };
  return {
    plot_bgcolor: "white",
    paper_bgcolor: "white",
    xaxis: { title: axisTitle("D1"), ...axisStyle, ...GIRO_DO_EIXO_X },
    yaxis: { title: axisTitle("D2"), ...axisStyle },
    showlegend: false,
    margin: { l: 10, r: 10, t: 10, b: 10 },
    dragmode: "pan",
    hovermode: "closest",
    width: width ?? 900,
    height: height ?? 560,
  };
}

// Layout da cena 3D.
function layoutEspaco(axisTitle, width, height) {
  const axis3 = {
    showbackground: true,
    backgroundcolor: "white",
    showgrid: true,
    gridcolor: "#E8E8E8",
    zeroline: false,
    tickfont: MAP_AXIS_TICK_FONT,
  };
  return {
    scene: {
      xaxis: { title: axisTitle("D1"), ...axis3 },
      yaxis: { title: axisTitle("D2"), ...axis3 },
      zaxis: { title: axisTitle("D3"), ...axis3 },
      bgcolor: "white",
    },
    showlegend: false,
    margin: { l: 0, r: 0, t: 0, b: 0 },
    dragmode: "turntable",
    hovermode: "closest",
    width: width ?? 900,
    height: height ?? 560,
  };
}

// Monta a figura do mapa semântico. ``opts``: fontSizeMin/Max (default
// ``FONTE_PADRAO``), escalaPontos, opacidadePontos e width/height (defaults 900/560). A máscara entra direto no
// texto do rótulo: o que posiciona o termo são as coordenadas, então dois
// termos com o mesmo rótulo continuam sendo dois pontos.
export function buildWordMapFigure(data, { rotularTermo = (bruto) => bruto, fontSizeMin = FONTE_PADRAO.min, fontSizeMax = FONTE_PADRAO.max, width = null, height = null, escalaPontos = 1, opacidadePontos = OPACIDADE_TERMO } = {}) {
  const is3d = data.dims === 3;
  const pesosNorm = normalizarLog(data.count ?? data.freq);
  const tamanhos = tamanhosDosPontos(pesosNorm, is3d, escalaPontos);
  const coords = { x: data.x, y: data.y, ...(is3d ? { z: data.z } : {}) };
  const pontos = {
    type: is3d ? "scatter3d" : "scattergl",
    ...coords,
    mode: "markers",
    hoverinfo: "none",
    marker: { ...MARCADOR_SEM_BOLHA, color: COR_PONTO, size: tamanhos, opacity: opacidadePontos },
  };
  const axisTitle = (text) => ({ text: `<b>${text}</b>`, font: MAP_AXIS_TITLE_FONT });
  const alvos = alvosDosTermos(data);
  const layout = is3d ? layoutEspaco(axisTitle, width, height) : layoutPlano(axisTitle, width, height);
  layout.template = templateFor(is3d ? "word-map-3d" : "word-map-2d");
  return {
    data: [pontos],
    layout,
    alvos: [alvos],
    rotulos: {
      em3d: is3d,
      coords,
      textos: data.words.map(rotularTermo),
      tamanhos: tamanhosDaFonte(pesosNorm, fontSizeMin, fontSizeMax),
      raios: tamanhos.map((s) => s / 2),
      pesos: pesosNorm,
      alvos,
      familia: FONT_LABEL,
    },
  };
}
