// coherence_curve.js — builder dos gráficos da curva por N (coerência).
// Função pura: pontos de GET /coherence/curve → { data, layout }.
//
// Um painel por métrica na vista "Coerência" (com "Todas", 2×2, cada um
// com o seu eixo y: escalas de métricas diferentes não se misturam) e
// dois painéis lado a lado, TD | IRBO, na vista "Diversidade", com o
// mesmo eixo de 0 a 1. Uma linha por vocabulário, com a cor fixa da
// fonte; conjuntos externos em traço pontilhado. O ponto mora no N
// EFETIVO, que é onde a medição de fato aconteceu.
//
// As médias sobre N também moram aqui (``nsComuns``, ``mediaSobre``):
// só se calcula a média sobre os N que TODAS as linhas visíveis têm, porque
// a coerência varia sistematicamente com N e médias sobre conjuntos de N
// diferentes não se comparam.

import { GIRO_DO_EIXO_X } from "./eixos.js";
import { AXIS_TITLE_FONT, GRIDCOLOR, LEGEND_STYLE, PLOT_BGCOLOR, TICK_FONT } from "./theme.js";

// Séries pré-definidas de N. ``curta`` (3 a 10, de um em um, o padrão)
// cabe nos 10 termos por tópico que a Etapa 06 extrai por padrão e serve a
// corpus de tópicos pequenos; ``longa`` é a de Lau e Baldwin (2016), que
// pede ao menos 20 termos por tópico.
export const SERIES = {
  curta: [3, 4, 5, 6, 7, 8, 9, 10],
  longa: [5, 10, 15, 20],
};

// Campos de diversidade de um ponto, na ordem dos painéis.
export const CAMPOS_DIVERSIDADE = ["td", "irbo"];

// Pontos de uma linha (fonte × métrica, ou só fonte na diversidade) em
// ordem de N, como ``[[n, valor], ...]``. Na diversidade a métrica não
// importa: as listas são as mesmas, e o primeiro ponto de cada N serve.
export function serieDe(pontos, fonte, campo, metrica = null) {
  const porN = new Map();
  for (const p of pontos || []) {
    if (p.fonte !== fonte || (metrica && p.metrica !== metrica)) continue;
    const valor = p[campo];
    if (valor == null || porN.has(p.n_efetivo)) continue;
    porN.set(p.n_efetivo, valor);
  }
  return [...porN.entries()].sort((a, b) => a[0] - b[0]);
}

// N que todas as séries têm em comum, em ordem.
export function nsComuns(series) {
  if (!series.length) return [];
  const conjuntos = series.map((s) => new Set(s.map(([n]) => n)));
  return [...conjuntos[0]].filter((n) => conjuntos.every((c) => c.has(n))).sort((a, b) => a - b);
}

// Média de uma série sobre ``ns``; ``null`` sem N comum.
export function mediaSobre(serie, ns) {
  if (!ns.length) return null;
  const porN = new Map(serie);
  const valores = ns.map((n) => porN.get(n)).filter((v) => v != null);
  return valores.length === ns.length ? valores.reduce((a, b) => a + b, 0) / valores.length : null;
}

// Domínios dos painéis: 1 inteiro, 2 lado a lado, 3 ou 4 em 2×2. No 2×2
// o vão entre as linhas cabe o título do eixo N de cima e o título do
// painel de baixo sem que um encoste no outro.
function dominios(n) {
  if (n <= 1) return [{ x: [0, 1], y: [0, 1] }];
  if (n === 2) return [{ x: [0, 0.46], y: [0, 1] }, { x: [0.54, 1], y: [0, 1] }];
  const lin = [[0.62, 1], [0, 0.38]];
  const col = [[0, 0.46], [0.54, 1]];
  return [0, 1, 2, 3].slice(0, n).map((i) => ({ x: col[i % 2], y: lin[Math.floor(i / 2)] }));
}

// Sufixo do eixo do painel ``i`` (``""``, ``"2"``...), como o Plotly nomeia.
const sufixo = (i) => (i === 0 ? "" : String(i + 1));

// Os eixos de um painel e o título dele como anotação.
function eixosDoPainel(i, dominio, painel, ns, rotuloEixoN) {
  const s = sufixo(i);
  return {
    eixos: {
      [`xaxis${s}`]: {
        domain: dominio.x,
        anchor: `y${s}`,
        title: { text: rotuloEixoN, font: { ...AXIS_TITLE_FONT, size: 11 } },
        tickfont: { ...TICK_FONT, size: 10 },
        tickvals: ns,
        gridcolor: GRIDCOLOR,
        zeroline: false,
        ...GIRO_DO_EIXO_X,
      },
      [`yaxis${s}`]: {
        domain: dominio.y,
        anchor: `x${s}`,
        tickfont: { ...TICK_FONT, size: 10 },
        gridcolor: GRIDCOLOR,
        zeroline: false,
        ...(painel.intervalo ? { range: painel.intervalo } : {}),
      },
    },
    titulo: {
      text: painel.titulo,
      xref: "paper",
      yref: "paper",
      x: (dominio.x[0] + dominio.x[1]) / 2,
      y: dominio.y[1],
      yanchor: "bottom",
      showarrow: false,
      font: { ...AXIS_TITLE_FONT, size: 12 },
    },
  };
}

// Painéis de uma vista.
function paineisDe(vista, metricas, rotuloMetrica, rotulosDiversidade) {
  if (vista === "diversidade") {
    return CAMPOS_DIVERSIDADE.map((campo) => ({
      titulo: rotulosDiversidade[campo],
      campo,
      metrica: null,
      intervalo: [0, 1.02],
    }));
  }
  return metricas.map((m) => ({ titulo: rotuloMetrica(m), campo: "score", metrica: m }));
}

// Figura da curva. ``fontes`` são os vocabulários visíveis (``{id, label,
// externo}``), ``metricas`` as métricas da vista Coerência e ``corDe`` a
// cor fixa de cada fonte. ``legenda`` falso tira a legenda do Plotly, para
// quem a desenha fora da figura.
export function buildCurveFigure(
  pontos,
  {
    vista = "coerencia",
    fontes = [],
    metricas = [],
    corDe = () => undefined,
    rotuloMetrica = (m) => m,
    rotuloEixoN = "N",
    rotulosDiversidade = { td: "TD", irbo: "IRBO" },
    legenda = true,
    height = 420,
  } = {},
) {
  const paineis = paineisDe(vista, metricas, rotuloMetrica, rotulosDiversidade);
  const doms = dominios(paineis.length);
  const data = [];
  const layout = {
    height,
    margin: { l: 56, r: 16, t: 34, b: 48 },
    plot_bgcolor: PLOT_BGCOLOR,
    paper_bgcolor: PLOT_BGCOLOR,
    showlegend: legenda,
    legend: { ...LEGEND_STYLE, orientation: "h", x: 0, y: -0.16 },
    hovermode: "closest",
    annotations: [],
  };
  paineis.forEach((painel, i) => {
    const series = fontes.map((f) => [f, serieDe(pontos, f.id, painel.campo, painel.metrica)]);
    const ns = [...new Set(series.flatMap(([, s]) => s.map(([n]) => n)))].sort((a, b) => a - b);
    const { eixos, titulo } = eixosDoPainel(i, doms[i], painel, ns, rotuloEixoN);
    Object.assign(layout, eixos);
    layout.annotations.push(titulo);
    for (const [fonte, serie] of series) {
      if (!serie.length) continue;
      data.push({
        type: "scatter",
        mode: "lines+markers",
        name: fonte.label,
        legendgroup: fonte.id,
        showlegend: i === 0,
        x: serie.map(([n]) => n),
        y: serie.map(([, v]) => v),
        xaxis: `x${sufixo(i)}`,
        yaxis: `y${sufixo(i)}`,
        line: { color: corDe(fonte.id), width: 2, dash: fonte.externo ? "dot" : "solid" },
        marker: { color: corDe(fonte.id), size: 7 },
        hovertemplate: `${fonte.label}<br>${painel.titulo}<br>N %{x} · %{y:.3f}<extra></extra>`,
      });
    }
  });
  return { data, layout };
}
