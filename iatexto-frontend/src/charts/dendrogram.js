// dendrogram.js — builder da figura do dendrograma (final e pré-fusão).
// Função pura: payload de GET /results/dendrogram[/pre-fusion]/figure
// (segmentos já posicionados pelo backend, folhas na ordem dos ticks) →
// { data, layout }. ``ctx.labelOf`` dá o rótulo corrente no dendrograma
// FINAL; nulo (pré-fusão), vale o rótulo que o payload já traz.

import { inicioDoEixo } from "../dendrograma_corte.js";
import TOPIC_PALETTE from "../../../iatexto/src/iatexto/config/topic_palette.json" with { type: "json" };
import { GIRO_DO_EIXO_X } from "./eixos.js";
import { MAX_ROTULO_NO_DENDROGRAMA, cortarRotulo, formatarDecimal, formatarPct } from "./legend.js";
import { FONT_BODY, FONT_NUM, FONT_TITLE, clarearCor, templateFor } from "./theme.js";

const COR_NEUTRA = "#999999";
const COR_HOVER = "#555";
// Barra do maior tópico e folgas, em pixels. A barra mora na margem, entre
// o rótulo e o eixo: medida em fração da área do gráfico, ela crescia com
// a largura do gráfico e invadia o rótulo quando os rótulos eram curtos.
const BARRA_MAX_PX = 44;
const FOLGA_EIXO_PX = 2;
const FOLGA_ROTULO_PX = 8;

// Escala de cores dos clusters: neutro + paleta ciclada clareada (fator
// 0.3) em ordem invertida. O ``color_index`` de cada segmento indexa
// esta lista.
function escalaDeCores(nLeaves) {
  const cores = [];
  for (let i = 0; i < nLeaves; i++) {
    cores.push(clarearCor(TOPIC_PALETTE[i % TOPIC_PALETTE.length], 0.3));
  }
  cores.reverse();
  return [COR_NEUTRA, ...cores];
}

// Tick de uma folha no formato das legendas (``legend.js``), "3 · rótulo ·
// 18,3%", com o número em negrito e a fatia em itálico. O rótulo é cortado
// no teto dos dendrogramas: inteiro, ele tomava a largura da árvore.
function tickDaFolha(leaf, labelOf, locale) {
  const rotulo = cortarRotulo(labelOf ? labelOf(leaf.n) : leaf.label, MAX_ROTULO_NO_DENDROGRAMA);
  return `<b>${leaf.n + 1}</b> · ${rotulo} · <i>${formatarPct(leaf.pct, locale)}</i>`;
}

// Marcadores das divisões da CHD: no meio do traço vertical de cada
// junção (x = degrau), com o balão da divisão.
function marcadoresDasDivisoes(data, t, locale) {
  const porAltura = new Map(data.divisoes.map((d) => [d.altura, d]));
  const xs = [];
  const ys = [];
  const textos = [];
  for (const link of data.links) {
    const divisao = porAltura.get(Math.round(link.x[1]));
    if (!divisao || link.x[1] <= 0) continue;
    xs.push(link.x[1]);
    ys.push((link.y[1] + link.y[2]) / 2);
    textos.push(t("viz:charts.dendrogram.chdDivision", {
      ordem: divisao.ordem,
      inercia: formatarDecimal(divisao.inercia, 3, locale),
      a: divisao.tamanhos[0].toLocaleString(locale),
      b: divisao.tamanhos[1].toLocaleString(locale),
    }));
  }
  return {
    type: "scatter",
    x: xs,
    y: ys,
    marker: { color: COR_HOVER, symbol: "diamond", size: 7 },
    hovertext: textos,
    hoverinfo: "text",
    mode: "markers",
    showlegend: false,
  };
}

// Faixa do eixo x. Na árvore de similaridade, ele começa um pouco antes
// da junção mais baixa (``inicioDoEixo``), e os traços das folhas, que o
// layout traz desde o 0, saem da borda; a da CHD começa no 0.
function faixaDoEixoX(data, chd) {
  const alturas = data.links.map((l) => l.x[1]).filter((x) => x > 0);
  if (chd || !alturas.length) return { rangemode: "tozero" };
  const topo = Math.max(...alturas);
  const inicio = inicioDoEixo(Math.min(...alturas));
  return { range: [inicio, topo + (topo - inicio) * 0.03] };
}

// Monta a figura. ``ctx``: t (i18n), labelOf (final) ou null
// (pré-fusão), width (default 1024), ``corDoDestino`` e locale (o
// idioma do percentual).
//
// ``corDoDestino`` (folha → cor ou nulo) é do pré-fusão: as cores do
// corte não são as dos tópicos finais. Com ela as linhas ficam todas
// neutras e só a barra de cada folha ganha cor, a do tópico final para onde
// os documentos dela foram.
export function buildDendrogramFigure(data, { t, labelOf = null, width = null, corDoDestino = null, locale = "pt-BR" } = {}) {
  const escala = escalaDeCores(data.leaves.length);
  const temCorte = data.color_threshold != null;

  const traces = data.links.map((link) => {
    const trace = {
      type: "scatter",
      mode: "lines",
      x: link.x,
      y: link.y,
      marker: { color: corDoDestino ? COR_NEUTRA : (escala[link.color_index] ?? COR_NEUTRA) },
      hoverinfo: "text",
      xaxis: "x",
      yaxis: "y",
    };
    if (link.text != null) trace.text = link.text;
    return trace;
  });

  const ticktext = data.leaves.map((leaf) => tickDaFolha(leaf, labelOf, locale));
  const tickvals = data.leaves.map((leaf) => leaf.tickval);

  // Barras proporcionais ao tamanho do tópico, entre o rótulo e o eixo,
  // em pixels a partir da borda da área do gráfico; o rótulo recua o
  // comprimento da maior barra mais a folga. A cor é a do cluster sob o
  // corte, ou a paleta crua pelo id do tópico quando não há corte.
  const maxCount = Math.max(...data.leaves.map((leaf) => leaf.count));
  const corDaFolha = (leaf) => {
    if (corDoDestino) return corDoDestino(leaf) ?? COR_NEUTRA;
    if (!temCorte) return TOPIC_PALETTE[leaf.n % TOPIC_PALETTE.length];
    const link = data.links.find((l) => l.y.includes(leaf.tickval));
    return link ? (escala[link.color_index] ?? COR_NEUTRA) : COR_NEUTRA;
  };
  const shapes = data.leaves.map((leaf) => {
    const cor = corDaFolha(leaf);
    return {
      type: "rect",
      xref: "paper",
      yref: "y",
      xsizemode: "pixel",
      xanchor: 0,
      x0: -FOLGA_EIXO_PX,
      x1: -(FOLGA_EIXO_PX + Math.max(1, (leaf.count / maxCount) * BARRA_MAX_PX)),
      y0: leaf.tickval - 2.7,
      y1: leaf.tickval + 2.7,
      fillcolor: cor,
      line: { color: cor },
    };
  });

  // Árvore da CHD: um marcador no meio de cada junção, com a divisão
  // (ordem original, χ²/T, tamanhos das filhas).
  const chd = data.arvore === "chd";
  if (chd && data.divisoes) traces.push(marcadoresDasDivisoes(data, t, locale));

  // Traces de hover das junções: os pontos [0] e [3] de cada segmento
  // com texto e distância > 0 viram marcadores discretos com o nome do
  // agrupamento pai. Na árvore de similaridade (UPGMA sobre 1 − cos), o
  // balão traz também a altura da junção e a similaridade média que ela
  // representa.
  const textoDaJuncao = (l, index) =>
    chd
      ? l.text[index]
      : t("viz:charts.dendrogram.joinHover", {
          name: l.text[index],
          distance: formatarDecimal(l.x[index], 2, locale),
          similarity: formatarDecimal(1 - l.x[index], 2, locale),
        });
  for (const index of [0, 3]) {
    const comTexto = data.links.filter((l) => l.text && l.x[index] > 0);
    traces.push({
      type: "scatter",
      x: comTexto.map((l) => l.x[index]),
      y: comTexto.map((l) => l.y[index]),
      marker: { color: COR_HOVER },
      hovertext: comTexto.map((l) => textoDaJuncao(l, index)),
      hoverinfo: "text",
      mode: "markers",
      showlegend: false,
    });
  }

  const xTitle = chd
    ? t("viz:charts.dendrogram.xTitleChd")
    : temCorte
      ? t("viz:charts.dendrogram.xTitleCut", { cut: formatarDecimal(data.color_threshold, 2, locale) })
      : t("viz:charts.dendrogram.xTitle");
  const tituloEixo = { size: 14, family: FONT_TITLE, color: "#666666" };
  const layout = {
    height: 150 + 25 * data.leaves.length,
    width: width ?? 1024,
    autosize: false,
    showlegend: false,
    shapes,
    plot_bgcolor: "white",
    template: templateFor("dendrogram"),
    xaxis: {
      showline: false,
      showgrid: false,
      showticklabels: true,
      zeroline: false,
      tickmode: "linear",
      dtick: chd ? 1 : 0.1,
      ticks: "outside",
      mirror: "allticks",
      ...faixaDoEixoX(data, chd),
      type: "linear",
      title: { text: xTitle, font: tituloEixo },
      tickfont: { size: 10, family: FONT_NUM, color: "#444444" },
      ...GIRO_DO_EIXO_X,
    },
    yaxis: {
      showline: false,
      showgrid: false,
      showticklabels: true,
      zeroline: false,
      tickmode: "array",
      ticktext,
      tickvals,
      tickfont: { size: 12, family: FONT_BODY, color: "#444444" },
      ticks: "",
      ticklabelposition: "outside",
      ticklabelstandoff: FOLGA_EIXO_PX + BARRA_MAX_PX + FOLGA_ROTULO_PX,
      mirror: "allticks",
      rangemode: "tozero",
      type: "linear",
      title: { text: t("common:terms.topics"), font: tituloEixo, standoff: 30 },
    },
    hoverlabel: { bgcolor: "white", font: { size: 12, family: FONT_BODY } },
    hovermode: "closest",
    margin: { b: 30, t: 20, l: 0, r: 20 },
  };
  return { data: traces, layout };
}
