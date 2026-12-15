// afc.js — builder da figura da Análise de Correspondências (Etapa 08).
// Função pura: payload de GET /results/afc/figure (coordenadas já
// ajustadas pelo backend) → { data, layout, alvos, rotulos, legenda }. A cor do
// tópico vem de ``colorOf`` (topicos.js), a mesma dos outros gráficos. Os balões não são do Plotly (``hoverinfo: "none"``):
// ``alvos`` diz, por trace e por ponto, se o cursor está sobre um tópico,
// um termo ou uma categoria de metadado, e o app desenha o balão e trata
// o clique (``plot_tips.js``).
// A legenda "Exibir" é a de src/charts/legenda_exibir.js, comum ao mapa
// semântico dos resultados, que também reusa daqui os termos e as variáveis.
// Palavras e metadados são traces de PONTOS, com todos os itens; o texto
// não vai na figura: ``rotulos`` traz a especificação de cada grupo
// (metadados e palavras, sem prioridade) para src/charts/rotulos_na_tela.js
// escolher, na vista, quem ganha rótulo sem sobreposição. O peso é N
// (``count``, documentos classificados com o termo).

import TOPIC_PALETTE from "../../../iatexto/src/iatexto/config/topic_palette.json" with { type: "json" };
import { GIRO_DO_EIXO_X } from "./eixos.js";
import { formatarDecimal, legendaDeTopico } from "./legend.js";
import { comLegenda } from "./legenda_exibir.js";
import { COR_PONTO, LIMITE_VISIVEIS_PADRAO, MARCADOR_SEM_BOLHA, NOME_ANOTACAO_METADADO, NOME_ANOTACAO_TERMO, OPACIDADE_TERMO, FONTE_PADRAO, normalizarLog, tamanhosDosPontos } from "./rotulos.js";
import { FONT_BODY, FONT_LABEL, FONT_TITLE, MAP_AXIS_TICK_FONT, MAP_AXIS_TITLE_FONT, templateFor } from "./theme.js";

export const GRUPO_LEGENDA_TOPICOS = "topicos";
const GRUPO_LEGENDA_VOCABULARIO = "vocabulario";
const GRUPO_LEGENDA_METADADOS = "metadados";
const FAMILIA_ROTULOS = FONT_LABEL;
const COR_METADADOS = "#972931";
// O "x" da variável lembra o asterisco que acompanha o nome dela.
const SIMBOLO_METADADOS = "x";
// No tamanho de uma bolinha, o "x" do plano fica ilegível, e o da cena, que
// é um caractere, sai bem maior que ela.
const ESCALA_DO_X = { plano: 1.6, cena: 0.7 };
const EPSILON_ESCALA = 1e-9;

// Interpolação de valores na faixa [min, max] com compressão log1p. Com
// todos os valores iguais (as modalidades de uma variável binária
// equilibrada, por exemplo) não há faixa a interpolar, e o grupo sai no
// meio de [min, max]: no piso, o campo do máximo não teria efeito nenhum.
function escalar(valores, saidaMin, saidaMax) {
  const v = valores.map((x) => Math.log1p(x));
  const vMin = Math.min(...v);
  const vMax = Math.max(...v);
  if (vMax - vMin < EPSILON_ESCALA) return v.map(() => (saidaMin + saidaMax) / 2);
  return v.map((x) => saidaMin + ((saidaMax - saidaMin) * (x - vMin)) / (vMax - vMin));
}

// O texto de uma categoria de metadado com a máscara ativa. O payload já
// traz o "*" que marca a variável, e a máscara é chaveada pelo composto
// sem ele (o mesmo que a tabela de χ² e o balão fazem).
function textoDaVariavel(label, rotularMeta) {
  const bruto = String(label);
  return bruto.startsWith("*") ? `*${rotularMeta(bruto.slice(1))}` : rotularMeta(bruto);
}

// Scatter 2D/3D com as coordenadas do bloco — fonte única do ``if``. No
// 2D é ``scattergl``: o zoom da roda fica fluido com milhares de pontos, e
// a exportação volta a cópia para ``scatter`` (src/charts/exportar.js).
function scatter(nDim, bloco, extra) {
  const base = { type: nDim === 3 ? "scatter3d" : "scattergl", x: bloco.x, y: bloco.y };
  if (nDim === 3) base.z = bloco.z;
  return { ...base, ...extra };
}

// Itens da legenda "Exibir", com o marcador de cada classe.
export const itemDeTermos = (t) => ({ chave: "termos", nome: t("common:terms.words"), marker: { color: COR_PONTO } });
export const itemDeVariaveis = (t) => ({ chave: "variaveis", nome: t("common:terms.variables"), marker: { color: COR_METADADOS, symbol: SIMBOLO_METADADOS } });
export const itemDeTopicos = (t) => ({ chave: "topicos", nome: t("common:terms.topics"), marker: { color: "white", line: { color: "#555555", width: 2 } } });

// Trace de pontos e especificação dos rótulos do vocabulário. A máscara
// entra direto no texto: o que posiciona o ponto são as coordenadas, então
// dois termos com o mesmo rótulo continuam sendo dois pontos. As formas do
// balão ficam intactas (``forms_html`` é o formato dos pacotes exportados
// antes das formas em dados).
export function vocabulario(w, nDim, { t, fontSizeMin, fontSizeMax, rotularTermo, escalaPontos, opacidadePontos = OPACIDADE_TERMO }) {
  const pesos = normalizarLog(w.count);
  const tamanhos = tamanhosDosPontos(pesos, nDim === 3, escalaPontos);
  const trace = scatter(nDim, w, {
    mode: "markers",
    marker: { ...MARCADOR_SEM_BOLHA, size: tamanhos, color: COR_PONTO, opacity: opacidadePontos },
    name: t("common:terms.words"),
    showlegend: false,
    legendgroup: GRUPO_LEGENDA_VOCABULARIO,
    hoverinfo: "none",
  });
  const alvos = w.labels.map((label, i) => ({
    tipo: "termo",
    label,
    count: w.count[i],
    f: w.freq?.[i] ?? null,
    forms: w.forms?.[i] ?? null,
    formsLegado: w.forms_html?.[i] ?? null,
    contrib: w.contrib_axes?.[i] ?? null,
  }));
  const rotulos = {
    em3d: nDim === 3,
    coords: { x: w.x, y: w.y, z: w.z },
    textos: w.labels.map(rotularTermo),
    tamanhos: escalar(w.count, fontSizeMin ?? FONTE_PADRAO.min, fontSizeMax ?? FONTE_PADRAO.max),
    raios: tamanhos.map((s) => s / 2),
    pesos,
    alvos,
    familia: FAMILIA_ROTULOS,
    nome: NOME_ANOTACAO_TERMO,
    legendgroup: GRUPO_LEGENDA_VOCABULARIO,
  };
  return { trace, alvos, rotulos };
}

// Trace de pontos e especificação dos rótulos das variáveis, na cor delas e
// com limite próprio; com 0, só o espaço limita.
export function metadados(m, nDim, { t, fontSizeMin, fontSizeMax, rotularMeta, escalaPontos, opacidadePontos = OPACIDADE_TERMO, limiteVariaveis }) {
  const pesos = normalizarLog(m.count);
  const bolinhas = tamanhosDosPontos(pesos, nDim === 3, escalaPontos);
  const tamanhos = bolinhas.map((s) => s * (nDim === 3 ? ESCALA_DO_X.cena : ESCALA_DO_X.plano));
  const trace = scatter(nDim, m, {
    mode: "markers",
    marker: { ...MARCADOR_SEM_BOLHA, size: tamanhos, color: COR_METADADOS, symbol: SIMBOLO_METADADOS, opacity: opacidadePontos },
    name: t("common:terms.variables"),
    showlegend: false,
    legendgroup: GRUPO_LEGENDA_METADADOS,
    hoverinfo: "none",
  });
  const alvos = m.labels.map((label, i) => ({ tipo: "metadado", label, count: m.count[i] }));
  const rotulos = {
    em3d: nDim === 3,
    coords: { x: m.x, y: m.y, z: m.z },
    textos: m.labels.map((label) => textoDaVariavel(label, rotularMeta)),
    tamanhos: escalar(m.count, fontSizeMin ?? FONTE_PADRAO.min, fontSizeMax ?? FONTE_PADRAO.max),
    // Na cena o "x" aparece do tamanho da bolinha de que partiu.
    raios: (nDim === 3 ? bolinhas : tamanhos).map((s) => s / 2),
    pesos,
    alvos,
    familia: FAMILIA_ROTULOS,
    cor: COR_METADADOS,
    nome: NOME_ANOTACAO_METADADO,
    legendgroup: GRUPO_LEGENDA_METADADOS,
    limite: limiteVariaveis,
  };
  return { trace, alvos, rotulos };
}

// O que cada item da legenda esconde. Um tópico desligado perde a caixinha e
// o balão (``alvos`` é compartilhado por referência com o app) e, no 3D, o
// ponto: tamanho zero, que não mexe no enquadramento.
function visibilidadeDaAfc({ trace, alvos, tamanhoDoTopico, em3d }) {
  const doTopico = trace.topicos == null ? [] : [...alvos[trace.topicos]];
  return ({ classes, topicos }) => {
    const visiveis = new Map(Object.entries(trace).map(([classe, i]) => [i, classes[classe]]));
    const caixas = topicos.map((v) => classes.topicos && v);
    doTopico.forEach((alvo, k) => { alvos[trace.topicos][k] = caixas[k] ? alvo : null; });
    const restyles = em3d && doTopico.length ? [[{ "marker.size": [topicos.map((v) => (v ? tamanhoDoTopico : 0))] }, trace.topicos]] : [];
    return { visiveis, restyles, caixas };
  };
}

// Monta a figura da AFC. ``ctx``: t (i18n), labelOf/colorOf (de src/topicos.js),
// fontSizeMin/Max (null = ``FONTE_PADRAO`` / base 12 do marcador de tópico),
// topicLabelSize, escalaPontos e opacidadePontos, limiteVariaveis e
// width/height (defaults 1280/720).
export function buildAfcFigure(data, { t, labelOf, colorOf = null, rotularMeta = (bruto) => bruto, rotularTermo = (bruto) => bruto, fontSizeMin = null, fontSizeMax = null, topicLabelSize = 12, width = null, height = null, escalaPontos = 1, opacidadePontos = OPACIDADE_TERMO, limiteVariaveis = LIMITE_VISIVEIS_PADRAO, locale = "pt-BR" } = {}) {
  const nDim = data.n_dim;
  const traces = [];
  const alvos = [];
  const annotations = [];
  const rotulos = [];
  const classes = [];
  const trace = {};

  const opcoes = { t, fontSizeMin, fontSizeMax, rotularMeta, rotularTermo, escalaPontos, opacidadePontos, limiteVariaveis };
  for (const [bloco, montar] of [[data.metadata, metadados], [data.words, vocabulario]]) {
    if (!bloco) continue;
    const grupo = montar(bloco, nDim, opcoes);
    trace[bloco === data.words ? "termos" : "variaveis"] = traces.length;
    traces.push(grupo.trace);
    alvos.push(grupo.alvos);
    rotulos.push(grupo.rotulos);
  }

  if (data.words) classes.push(itemDeTermos(t));
  if (data.metadata) classes.push(itemDeVariaveis(t));
  if (data.topics) classes.push(itemDeTopicos(t));

  const tp = data.topics;
  const cores = (tp?.n ?? []).map((n, i) => colorOf?.(n) ?? TOPIC_PALETTE[i % TOPIC_PALETTE.length]);
  const tamanhoDoTopico = nDim === 3 ? Math.max((fontSizeMin ?? 12) * 0.35, 3) : (fontSizeMin ?? 12) * 0.8;
  if (tp) {
    const rotulos = tp.n.map((n) => `${n + 1} - ${labelOf(n)}`);
    trace.topicos = traces.length;
    traces.push(
      scatter(nDim, tp, {
        mode: "markers",
        marker: { size: tamanhoDoTopico, color: cores, opacity: nDim === 3 ? 0.9 : 0 },
        text: rotulos,
        name: t("common:terms.topics"),
        legendgroup: GRUPO_LEGENDA_TOPICOS,
        showlegend: false,
        hoverinfo: "none",
      }),
    );
    alvos.push(tp.n.map((n, i) => ({
      tipo: "topico",
      topicN: n,
      cor: cores[i],
      count: tp.count[i],
      tfidf: tp.ntfidf_words[i] || [],
      simi: tp.nsimi_words[i] || [],
      chi2: tp.chi2_words[i] || [],
      metadados: (tp.sig_metadata[i] || []).filter((m) => m.chi2 > 0),
    })));
    tp.n.forEach((n, i) => {
      const caixa = {
        name: GRUPO_LEGENDA_TOPICOS,
        x: tp.x[i],
        y: tp.y[i],
        text: String(n + 1),
        showarrow: false,
        font: { size: topicLabelSize, family: FONT_LABEL, color: cores[i] },
        align: "center",
        bgcolor: "white",
        bordercolor: cores[i],
        borderwidth: 1,
        borderpad: 3,
      };
      if (nDim === 3) caixa.z = tp.z[i];
      annotations.push(caixa);
    });
  }

  const tituloEixo = (d) => ({
    text: t("viz:charts.afc.axisTitle", { d: d + 1, pct: formatarDecimal(data.variance_pct[d], 1, locale) }).replace(
      /^D\d+/,
      (m) => `<b>${m}</b>`,
    ),
    font: MAP_AXIS_TITLE_FONT,
  });
  let layout;
  if (nDim === 3) {
    const eixo3 = (d) => ({
      title: tituloEixo(d),
      gridcolor: "#E8E8E8",
      zerolinecolor: "#CCCCCC",
      backgroundcolor: "white",
      showbackground: true,
      tickfont: MAP_AXIS_TICK_FONT,
    });
    // Câmera mais afastada que o padrão do Plotly (1,25): os títulos dos
    // eixos da AC são longos ("D2 · 16,6% da variância") e saíam cortados
    // nas bordas da cena.
    layout = {
      scene: {
        annotations, xaxis: eixo3(0), yaxis: eixo3(1), zaxis: eixo3(2), dragmode: "turntable",
        camera: { eye: { x: 1.6, y: 1.6, z: 1.6 } },
      },
    };
  } else {
    const eixo2 = (d) => ({
      title: tituloEixo(d),
      dtick: 0.15,
      gridcolor: "snow",
      tickfont: MAP_AXIS_TICK_FONT,
    });
    // Arrastar move o plano, como no mapa semântico e no UMAP (o padrão do
    // Plotly seria zoom por caixa).
    layout = { annotations, plot_bgcolor: "white", xaxis: { ...eixo2(0), ...GIRO_DO_EIXO_X }, yaxis: eixo2(1), dragmode: "pan" };
  }
  Object.assign(layout, {
    hovermode: "closest",
    showlegend: true,
    legend: {
      title: {
        text: t("viz:charts.afc.show"),
        font: { size: 14, color: "#333", family: FONT_TITLE },
      },
      font: { size: 12, color: "#333", family: FONT_BODY },
    },
    width: width ?? 1280,
    height: height ?? 720,
    autosize: true,
    // No 3D, sem as margens de 80 px que o Plotly põe por padrão: a cena
    // ocupa o painel inteiro, como no UMAP e no mapa semântico.
    margin: nDim === 3 ? { l: 0, r: 0, t: 20, b: 0 } : { t: 20 },
    template: templateFor(nDim === 3 ? "afc-3d" : "afc-2d"),
  });
  const classificados = data.n_classified ?? (tp?.count ?? []).reduce((soma, n) => soma + n, 0);
  return comLegenda({ data: traces, layout, alvos, rotulos }, {
    em3d: nDim === 3,
    classes,
    topicos: (tp?.n ?? []).map((n, i) => ({
      nome: legendaDeTopico({ n, rotulo: labelOf(n), pct: classificados ? (tp.count[i] / classificados) * 100 : null, locale }),
      cor: cores[i],
    })),
    pai: "topicos",
    visibilidade: visibilidadeDaAfc({ trace, alvos, tamanhoDoTopico, em3d: nDim === 3 }),
  });
}
