// time_series.js — builder da série temporal de tópicos (Etapa 08).
// Função pura: payload de GET /results/topics/time-series (todos os
// tópicos ≠ -1, contagem absoluta E relativa por bin) → { data, layout,
// alvos }. Seleção de tópicos, top-N e absoluto/relativo são recortes
// feitos aqui: mudá-los não refaz a requisição.
//
// Os balões não são do Plotly (``hoverinfo: "none"``): ``alvos`` diz, por
// trace e por ponto, o tópico, o período e as contagens daquele ponto, e o
// app desenha o balão e trata o clique (``plot_tips.js``).

import { ANGULO_DO_ROTULO_INCLINADO, GIRO_DO_EIXO_X } from "./eixos.js";
import { legendaDeTopico } from "./legend.js";
import { FONT_BODY, FONT_NUM, FONT_TITLE, templateFor } from "./theme.js";

// Folga de cada lado dos eixos, em fração da extensão dos dados: o
// bastante para o marcador da ponta não sair cortado.
const FOLGA = 0.02;

// Faixa do eixo y. Contagem e porcentagem nunca são negativas, e 0 é
// "nenhum documento": o eixo parte dele, não do menor valor (que colava a
// linha mais baixa no chão e fazia oscilação pequena parecer sumiço). A
// folga abaixo do 0 e acima do maior deixa os marcadores inteiros.
function faixaDoEixoY(traces) {
  const maior = Math.max(0, ...traces.flatMap((tr) => tr.y));
  if (!(maior > 0)) return { rangemode: "tozero" };
  const folga = maior * FOLGA;
  return { range: [-folga, maior + folga] };
}

// Faixa do eixo x por datas, com a mesma folga pequena. O autorange do
// Plotly sobrava demais nas pontas. Só no eixo de tempo; com um período
// só, fica o autorange.
function faixaDoEixoX(traces) {
  const ms = traces.flatMap((tr) => tr.x).map((x) => new Date(x).getTime()).filter(Number.isFinite);
  if (ms.length === 0) return {};
  const menor = Math.min(...ms);
  const maior = Math.max(...ms);
  if (maior === menor) return {};
  const folga = (maior - menor) * FOLGA;
  return { range: [new Date(menor - folga).toISOString(), new Date(maior + folga).toISOString()] };
}

// Todos os períodos da série, em ordem. O "anterior" de um ponto é o
// período anterior da série, não o último em que o tópico apareceu: o
// tópico ausente de um período tem zero documentos ali. Na série ordinal
// a ordem numérica vem do backend (``periodos``); nas datas, o ISO se
// ordena sozinho.
function periodosDaSerie(data) {
  const presentes = new Set(data.topics.flatMap((tp) => tp.x));
  if (Array.isArray(data.periodos)) return data.periodos.filter((p) => presentes.has(p));
  return [...presentes].sort();
}

// Ordem do eixo na série ordinal: a dos períodos, e não a de primeira
// aparição nos traços, que o Plotly usaria. As datas divididas por
// quantidade de documentos, cujos intervalos têm larguras desiguais, vão
// num eixo por categoria, igualmente espaçadas; as outras datas ficam na
// escala do tempo.
function ordemDoEixoX(data, periodos) {
  const ordem = { categoryorder: "array", categoryarray: periodos };
  if (data.mode !== "date") return ordem;
  return data.divisao === "documentos" ? { type: "category", ...ordem } : {};
}

// Formato do catálogo das datas lidas só pelo ano (``iatexto/datas.py``).
const FORMATO_SO_ANO = "aaaa";

// Datas lidas só pelo ano caem todas em 1º de janeiro, e o período mostra
// os anos que contém. O início de um intervalo de mesma duração cai no
// meio do ano: o 1º de janeiro daquele ano fica antes dele, e o primeiro
// ano contido é o seguinte. O fim sempre contém o próprio ano.
function anoDaData(iso, papel) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const virada = d.getMonth() === 0 && d.getDate() === 1;
  return String(papel === "inicio" && !virada ? d.getFullYear() + 1 : d.getFullYear());
}

// O período em anos: "1938 – 1978", ou um ano só.
function periodoEmAnos(x, xEnd) {
  const inicio = anoDaData(x, "inicio");
  const fim = xEnd ? anoDaData(xEnd, "fim") : null;
  return fim && fim !== inicio ? `${inicio} – ${fim}` : inicio;
}

// O período como se lê: o rótulo ordinal cru, ou o intervalo de datas do bin
// ("02/01/2020 – 15/03/2020"). Sem fim conhecido (pacote sem ele, série
// sem bins), só o início. Datas sem ano (o backend as põe num ano
// fictício) saem só com dia e mês; datas só com ano, só com os anos.
function rotuloDoPeriodo(x, xEnd, modo, locale, semAno = false, soAno = false) {
  if (modo !== "date") return String(x);
  if (soAno) return periodoEmAnos(x, xEnd);
  const opcoes = semAno ? { day: "2-digit", month: "2-digit" } : undefined;
  const data = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString(locale, opcoes);
  };
  return xEnd ? `${data(x)} – ${data(xEnd)}` : data(x);
}

// Formato do eixo para datas sem ano: dia e mês na ordem do idioma
// ("%d/%m" em pt, "%m/%d" em en-US), sem o ano fictício.
function formatoDiaMes(locale) {
  const partes = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" }).formatToParts(new Date(2000, 7, 17));
  const ordem = partes.filter((p) => p.type === "day" || p.type === "month").map((p) => p.type);
  return ordem[0] === "month" ? "%m/%d" : "%d/%m";
}

// Até quantos períodos o eixo de datas leva um rótulo em cada ponto. Acima
// disso, os rótulos automáticos do Plotly, para o eixo não amontoar texto.
const MAX_ROTULOS_POR_PONTO = 20;

// Rótulo do eixo de datas por padrão: o início do período.
export const ROTULO_DO_EIXO_PADRAO = "inicio";

// Rótulo de um ponto no eixo, pela unidade do período: dia e semana em
// dia/mês, mês em mês/ano, trimestre e ano pelo ano; intervalos manuais
// (sem unidade) com a data inteira. Sem ano, sempre dia/mês.
function rotuloDoTick(iso, unidade, locale, semAno, t) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  if (semAno || unidade === "dia" || unidade === "semana") {
    return d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" });
  }
  if (unidade === "mes") return d.toLocaleDateString(locale, { month: "short", year: "2-digit" });
  if (unidade === "trimestre") {
    return t("viz:charts.timeSeries.quarter", { ano: d.getFullYear(), n: Math.floor(d.getMonth() / 3) + 1 });
  }
  if (unidade === "ano") return String(d.getFullYear());
  return d.toLocaleDateString(locale);
}

// Rótulos do eixo de datas, um por ponto, quando há poucos períodos: só o
// início (``modo`` "inicio") ou o intervalo "início – fim", inclinado
// (``modo`` "intervalo"). O intervalo só aparece onde o período tem mais
// de um rótulo possível (semana e intervalos manuais); mês, trimestre,
// ano e dia ficam no início. Com muitos períodos, nada: o Plotly escolhe.
// No eixo por categoria o Plotly mostraria o ISO cru: lá o rótulo vai em
// um ponto a cada tantos, até ``MAX_ROTULOS_POR_PONTO``. A inclinação é a
// de ``ANGULO_DO_ROTULO_INCLINADO`` (eixos.js).
function rotulosDoEixoX(data, periodos, { locale, semAno, soAno, t, modo, categorias }) {
  if (data.mode !== "date" || periodos.length === 0) return {};
  if (!categorias && periodos.length > MAX_ROTULOS_POR_PONTO) return {};
  const passo = Math.ceil(periodos.length / MAX_ROTULOS_POR_PONTO);
  const marcados = periodos.filter((_, i) => i % passo === 0);
  const fimDe = new Map();
  for (const tp of data.topics) tp.x.forEach((x, i) => fimDe.set(x, tp.x_end?.[i] ?? null));
  const unidade = data.unidade ?? null;
  const rotulo = (iso, papel) => (soAno ? anoDaData(iso, papel) : rotuloDoTick(iso, unidade, locale, semAno, t));
  const comIntervalo = modo === "intervalo" && (unidade === "semana" || unidade == null);
  const texto = marcados.map((p) => {
    const fim = comIntervalo ? fimDe.get(p) : null;
    const inicio = rotulo(p, "inicio");
    const final = fim ? rotulo(fim, "fim") : null;
    return final && final !== inicio ? `${inicio} – ${final}` : inicio;
  });
  return {
    tickmode: "array",
    tickvals: marcados,
    ticktext: texto,
    ...(comIntervalo ? { tickangle: ANGULO_DO_ROTULO_INCLINADO } : {}),
  };
}

// Total de documentos classificados de cada período. É o mesmo em todo
// tópico que aparece no período, e serve à fatia do período anterior de um
// tópico que faltou nele.
function totaisDosPeriodos(topics) {
  const totais = new Map();
  for (const tp of topics) tp.x.forEach((x, i) => totais.set(x, tp.freq_total[i]));
  return totais;
}

// O que está sob cada ponto de um tópico: período, contagens, a fatia do
// período e a do tópico ao longo da série, o ponto do período anterior
// (documentos e fatia) e as palavras do ponto, com o nível de cada uma
// (``strong``/``mild``/``none``, do backend; nulo em pacote antigo). ``y``
// é o valor desenhado (absoluto ou relativo), que o clique no balão por
// período usa para achar a linha mais próxima.
function alvosDoTopico(tp, periodos, totais, modo, locale, y, semAno, soAno) {
  const somaDoTopico = tp.freq.reduce((a, b) => a + b, 0);
  const nPorPeriodo = new Map(tp.x.map((x, i) => [x, tp.freq[i]]));
  return tp.x.map((x, i) => {
    const k = periodos.indexOf(x);
    const xAnterior = k > 0 ? periodos[k - 1] : null;
    const anterior = xAnterior == null ? null : (nPorPeriodo.get(xAnterior) ?? 0);
    const totalAnterior = xAnterior == null ? 0 : (totais.get(xAnterior) ?? 0);
    return {
      tipo: "ponto",
      topicN: tp.n,
      x,
      periodo: rotuloDoPeriodo(x, tp.x_end?.[i], modo, locale, semAno, soAno),
      n: tp.freq[i],
      total: tp.freq_total[i],
      fatiaPeriodo: tp.freq_total[i] ? tp.freq[i] / tp.freq_total[i] : 0,
      totalDoTopico: somaDoTopico,
      fatiaTopico: somaDoTopico ? tp.freq[i] / somaDoTopico : 0,
      anterior,
      fatiaPeriodoAnterior: anterior == null || !totalAnterior ? null : anterior / totalAnterior,
      sobre: tp.over?.[i] ?? [],
      sub: tp.under?.[i] ?? [],
      y: y[i],
    };
  });
}

// Monta a figura. ``ctx``: t (i18n), labelOf(n) e colorOf(n) (de
// src/topicos.js), relative (absoluto × relativo), topics (lista
// explícita) ou topNTopics (N mais frequentes), width/height (defaults
// 1024/600), porPeriodo (o balão reúne todos os tópicos do período sob
// o cursor, em vez de um ponto só), locale (datas e percentuais) e
// rotuloDoEixo ("inicio" ou "intervalo"; ver ``rotulosDoEixoX``).
export function buildTimeSeriesFigure(data, ctx = {}) {
  const {
    t,
    labelOf,
    colorOf,
    relative = false,
    topics = null,
    topNTopics = null,
    width = null,
    height = null,
    porPeriodo = false,
    locale = "pt-BR",
    rotuloDoEixo = ROTULO_DO_EIXO_PADRAO,
  } = ctx;

  let selected = data.topics;
  if (topics && topics.length > 0) {
    const set = new Set(topics.map(Number));
    selected = selected.filter((tp) => set.has(tp.n));
  } else if (topNTopics && topNTopics > 0) {
    const porFrequencia = [...selected].sort((a, b) => b.count - a.count).slice(0, topNTopics);
    const set = new Set(porFrequencia.map((tp) => tp.n));
    selected = selected.filter((tp) => set.has(tp.n));
  }
  selected = [...selected].sort((a, b) => a.n - b.n);

  const periodos = periodosDaSerie(data);
  const totais = totaisDosPeriodos(data.topics);
  const semAno = data.mode === "date" && data.sem_ano === true;
  const soAno = data.mode === "date" && data.formato === FORMATO_SO_ANO;
  const categorias = data.mode !== "date" || data.divisao === "documentos";
  const alvos = [];
  const traces = selected.map((tp) => {
    const cor = colorOf(tp.n);
    const y = relative ? tp.freq_relativa : tp.freq;
    alvos.push(alvosDoTopico(tp, periodos, totais, data.mode, locale, y, semAno, soAno));
    return {
      type: "scatter",
      x: tp.x,
      y,
      mode: "lines+markers",
      marker: { color: cor, size: 5 },
      hoverinfo: "none",
      name: legendaDeTopico({
        n: tp.n,
        rotulo: labelOf(tp.n),
        pct: tp.count > 0 ? tp.pct : null,
        locale,
      }),
      line: { width: 2, color: cor },
    };
  });

  const eixo = {
    zeroline: false,
    showgrid: true,
    gridcolor: "snow",
    tickfont: { family: FONT_NUM, size: 10, color: "#444" },
    linecolor: "#888888",
    tickcolor: "#888888",
    showline: false,
  };
  const tituloEixo = { size: 12, family: FONT_TITLE, color: "#666666" };
  const layout = {
    yaxis: {
      title: {
        text: relative ? t("viz:charts.timeSeries.yRelative") : t("viz:charts.timeSeries.yAbsolute"),
        font: tituloEixo,
      },
      ...faixaDoEixoY(traces),
      ...eixo,
    },
    xaxis: {
      title: { text: t("viz:charts.timeSeries.xTitle"), font: tituloEixo },
      ...(categorias ? {} : faixaDoEixoX(traces)),
      ...(semAno && !categorias ? { tickformat: formatoDiaMes(locale) } : {}),
      ...ordemDoEixoX(data, periodos),
      ...GIRO_DO_EIXO_X,
      ...rotulosDoEixoX(data, periodos, { locale, semAno, soAno, t, modo: rotuloDoEixo, categorias }),
      ...eixo,
    },
    template: templateFor("time-series-categorical"),
    width: width ?? 1024,
    height: height ?? 600,
    legend: {
      title: {
        text: t("viz:charts.timeSeries.legendTitle"),
        font: { size: 14, color: "#333", family: FONT_TITLE },
      },
      font: { size: 12, color: "#333", family: FONT_BODY },
    },
    autosize: true,
    hovermode: porPeriodo ? "x" : "closest",
  };
  return { data: traces, layout, alvos, topicos: selected.map((tp) => tp.n) };
}
