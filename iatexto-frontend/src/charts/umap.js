// umap.js — documentos e tópicos do mapa semântico dos resultados (Etapa
// 08), em 2D ou 3D conforme ``data.n_dim``; termos e variáveis entram por
// cima, em src/charts/semantic_map.js. Função pura: payload de POST
// /results/semantic-map → { data, layout, alvos }. Por tópico: um trace
// de documentos, um marcador invisível de centroide e uma annotation com o
// número. Os balões não são do Plotly (``hoverinfo: "none"``): ``alvos``
// diz, por trace e por ponto, o que está sob o cursor — documento ou
// tópico —, e o app desenha o balão e trata o clique (``plot_tips.js``).
// Invariante: as annotations do layout (ou da cena, em 3D) são APENAS
// rótulos de tópico — o toggle de rótulos de viz.jsx troca o array
// inteiro. No 2D os pontos são ``scattergl``: com milhares de documentos,
// o SVG travava o zoom da roda. A exportação volta a cópia da figura para
// ``scatter`` (src/charts/exportar.js), e o SVG sai vetorial.
//
// No 2D os traces por tópico são FUNDIDOS (``fundirPlano``): o custo de
// redesenho do WebGL cresce com o número de traces, não de pontos, e com
// dois traces por tópico o zoom engasgava (medido: 101 traces, quadros de
// ~90 ms; um trace só, nenhum acima de 50 ms). O 3D, fluido com traces
// separados, fica como está. A legenda não é daqui: ``porTopico`` diz o que
// esconder de cada tópico, e src/charts/semantic_map.js a monta.

import { GIRO_DO_EIXO_X } from "./eixos.js";
import { legendaDeTopico } from "./legend.js";
import { MARCADOR_SEM_BOLHA, OPACIDADE_PONTO, tamanhoBaseDosPontos, tamanhoNo3d } from "./rotulos.js";
import { FONT_BODY, FONT_LABEL, FONT_TITLE, MAP_AXIS_TICK_FONT, MAP_AXIS_TITLE_FONT, templateFor } from "./theme.js";

const COR_OUTROS = "#CFD8DC";
// Tamanho do não classificado em relação ao documento classificado: o termo,
// maior e escuro, não se confunde com ele.
const PROPORCAO_OUTROS = 0.8;
const TRANSPARENTE = "rgba(0,0,0,0)";

function media(valores) {
  if (valores.length === 0) return null;
  return valores.reduce((a, b) => a + b, 0) / valores.length;
}

function mediana(ordenados) {
  const n = ordenados.length;
  if (n === 0) return 0;
  const meio = Math.floor(n / 2);
  return n % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

// Compressão de extremos de um eixo: a mesma ``sinal·log1p`` da AFC e do
// mapa semântico, mas sobre o desvio em relação à mediana e em unidades
// de desvio absoluto mediano. A AFC tem origem no centro do plano; o UMAP
// não, e aplicar o log à coordenada crua deformaria a nuvem pela posição
// dela no eixo. Só a vista muda: a ordem dos pontos em cada eixo fica.
function compressorDoEixo(valores) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const centro = mediana(ordenados);
  const desvios = ordenados.map((v) => Math.abs(v - centro)).sort((a, b) => a - b);
  const escala = mediana(desvios) || 1;
  return (v) => (v == null ? v : Math.sign(v - centro) * Math.log1p(Math.abs(v - centro) / escala));
}

// Um compressor por eixo, ou null quando a redução está desligada. A
// calibração vem no payload (``compression``), medida em todos os documentos
// do corpus: é a mesma para documentos, tópicos, termos e variáveis, e não
// muda com a amostra. Sem ela, sai dos documentos plotados.
export function compressores(data, eixos, reduzir) {
  if (!reduzir) return null;
  const saida = {};
  for (const [i, eixo] of eixos.entries()) {
    if (data.compression) {
      const centro = data.compression.center[i];
      const escala = data.compression.scale[i] || 1;
      saida[eixo] = (v) => (v == null ? v : Math.sign(v - centro) * Math.log1p(Math.abs(v - centro) / escala));
      continue;
    }
    const todos = [...data.outliers[eixo], ...data.topics.flatMap((tp) => tp[eixo])];
    saida[eixo] = compressorDoEixo(todos);
  }
  return saida;
}

// Layout só do plano 2D. ``barnorm`` não tem efeito (a figura não tem
// barras), mas faz parte do spec congelado em umap.golden.json:
// removê-lo quebra o gate de paridade.
function layoutPlano(annotations) {
  const eixo = {
    zeroline: false,
    showgrid: true,
    gridcolor: "snow",
    visible: true,
    tickfont: MAP_AXIS_TICK_FONT,
  };
  return {
    plot_bgcolor: "white",
    xaxis: { title: { text: "<b>D1</b>", font: MAP_AXIS_TITLE_FONT }, ...eixo, ...GIRO_DO_EIXO_X },
    yaxis: { title: { text: "<b>D2</b>", font: MAP_AXIS_TITLE_FONT }, ...eixo },
    dragmode: "pan",
    barnorm: "fraction",
    annotations,
  };
}

// Layout só do espaço 3D: os rótulos moram na cena, com os mesmos
// títulos de eixo do plano e a grade clara do mapa semântico 3D.
function layoutEspaco(annotations) {
  const eixo = (d) => ({
    title: { text: `<b>D${d}</b>`, font: MAP_AXIS_TITLE_FONT },
    tickfont: MAP_AXIS_TICK_FONT,
    zeroline: false,
    showgrid: true,
    gridcolor: "#E8E8E8",
    backgroundcolor: "white",
    showbackground: true,
  });
  return {
    scene: { annotations, xaxis: eixo(1), yaxis: eixo(2), zaxis: eixo(3), bgcolor: "white" },
    dragmode: "turntable",
  };
}

// Alvo de cada documento de um grupo, na ordem dos pontos: o que o balão
// e o clique precisam. Sem os dados do balão, um pacote exportado traz o
// HTML pronto em ``hover``, que segue como ``legado``; sem ``ids`` o ponto
// não abre nada.
function alvosDosDocumentos(grupo, topicN) {
  return grupo.x.map((_, i) => ({
    tipo: "documento",
    id: Array.isArray(grupo.ids) ? grupo.ids[i] : null,
    topicN,
    preview: grupo.preview?.[i] ?? null,
    meta: grupo.meta?.[i] ?? [],
    metaOcultos: grupo.meta_hidden?.[i] ?? 0,
    legado: grupo.hover?.[i] ?? null,
  }));
}

// Monta a figura. ``ctx``: t (i18n), labelOf/colorOf (de src/topicos.js),
// topicLabelSize (fonte das caixinhas, default 12), width/height
// (defaults 1024/600) e locale (o idioma do percentual da legenda, no
// formato de ``legend.js``). Em 3D os traces viram ``scatter3d`` com ``z``; o
// resto (cores, tamanhos, hover, centroide pela média) é o mesmo do 2D.
// ``reduzirExtremos`` comprime as posições depois de calculadas: o
// centroide é a média das coordenadas ORIGINAIS, e passa pela mesma
// transformação dos documentos. Ele vem no payload (``center``), medido em
// todos os documentos do tópico; sem isso, é a média dos plotados. Com
// ``show_topics`` falso as caixinhas e o balão do centroide ficam de fora.
export function buildUmapFigure(data, { t, labelOf, colorOf, topicLabelSize = 12, width = null, height = null, reduzirExtremos = false, escalaPontos = 1, opacidadePontos = OPACIDADE_PONTO, locale = "pt-BR" } = {}) {
  const em3d = data.n_dim === 3;
  const comp = compressores(data, em3d ? ["x", "y", "z"] : ["x", "y"], reduzirExtremos);
  const eixo = (nome, valores) => (comp ? valores.map(comp[nome]) : valores);
  const ponto = (nome, v) => (comp ? comp[nome](v) : v);
  const tipo = em3d ? "scatter3d" : "scattergl";
  // ``escalaPontos`` multiplica o tamanho automático (que já encolhe com o
  // número de documentos); o centroide, invisível, não muda. A opacidade do
  // não classificado é a metade da dos outros.
  // No 3D o tamanho passa por ``tamanhoNo3d`` (src/charts/rotulos.js),
  // que iguala o ponto 3D ao 2D na tela.
  const escala = Number(escalaPontos) > 0 ? Number(escalaPontos) : 1;
  const noModo = (s) => (em3d ? tamanhoNo3d(s) : s);
  // No scatter3d um ``size`` escalar sai com o dobro do diâmetro do mesmo
  // valor em array (no scattergl são iguais): no 3D o tamanho vai sempre
  // por ponto, como no mapa e na AFC.
  const porPonto = (xs, s) => (em3d ? xs.map(() => s) : s);
  const sizeBase = tamanhoBaseDosPontos(data.n_docs_plotted);
  const sizeMarker = noModo(sizeBase * escala);
  const sizeOutlier = noModo(sizeBase * escala * PROPORCAO_OUTROS);
  const sizeCentroide = noModo(12);

  // O trace dos não classificados carrega um ponto extra no fim, que é a
  // média e não é documento nenhum — daí o ``null`` na cauda dos alvos.
  const outros = {
    type: tipo,
    x: [...eixo("x", data.outliers.x), ponto("x", media(data.outliers.x))],
    y: [...eixo("y", data.outliers.y), ponto("y", media(data.outliers.y))],
    hoverinfo: "none",
    mode: "markers",
    name: "other",
    showlegend: false,
    marker: { ...MARCADOR_SEM_BOLHA, color: COR_OUTROS, size: sizeOutlier, opacity: opacidadePontos / 2 },
  };
  if (em3d) outros.marker.size = porPonto(outros.x, sizeOutlier);
  if (em3d) outros.z = [...eixo("z", data.outliers.z), ponto("z", media(data.outliers.z))];

  const traces = [outros];
  const alvos = [[...alvosDosDocumentos(data.outliers, null), null]];
  const annotations = [];
  const nomesDosTopicos = [];
  // Fatia de cada tópico entre os classificados: ``count`` é o tamanho do
  // tópico no modelo, não o de pontos plotados, então a amostra não a muda.
  const classificados = data.n_classified ?? data.topics.reduce((soma, tp) => soma + (tp.count || 0), 0);
  const comTopicos = data.show_topics !== false;
  for (const tp of data.topics) {
    const cor = colorOf(tp.n);
    const nome = legendaDeTopico({
      n: tp.n,
      rotulo: labelOf(tp.n),
      pct: classificados ? (tp.count / classificados) * 100 : null,
      locale,
    });
    nomesDosTopicos.push({ nome, cor });
    const centro = tp.center ?? [media(tp.x), media(tp.y), em3d ? media(tp.z) : null];
    const mx = ponto("x", centro[0]);
    const my = ponto("y", centro[1]);
    const mz = em3d ? ponto("z", centro[2]) : null;
    const zDocs = em3d ? { z: eixo("z", tp.z) } : {};
    const zCentro = em3d ? { z: [mz] } : {};
    traces.push({
      type: tipo,
      x: eixo("x", tp.x),
      y: eixo("y", tp.y),
      ...zDocs,
      hoverinfo: "none",
      showlegend: false,
      mode: "markers",
      name: nome,
      // Cor pura do tópico, com transparência só para as sobreposições.
      marker: { ...MARCADOR_SEM_BOLHA, size: porPonto(tp.x, sizeMarker), opacity: opacidadePontos, color: cor },
    });
    traces.push({
      type: tipo,
      x: [mx],
      y: [my],
      ...zCentro,
      mode: "markers",
      text: [nome],
      showlegend: false,
      hoverinfo: "none",
      marker: { size: sizeCentroide, opacity: 0 },
    });
    alvos.push(alvosDosDocumentos(tp, tp.n));
    alvos.push([!comTopicos ? null : {
      tipo: "topico",
      topicN: tp.n,
      count: tp.count,
      tfidf: tp.ntfidf_words || [],
      simi: tp.nsimi_words || [],
      chi2: tp.chi2_words || [],
      metadados: (tp.metadata || []).filter((m) => m.chi2 > 0),
    }]);
    if (comTopicos) annotations.push({
      x: mx,
      y: my,
      ...(em3d ? { z: mz } : {}),
      text: String(tp.n + 1),
      showarrow: false,
      font: { size: topicLabelSize, color: cor, family: FONT_LABEL },
      align: "center",
      bgcolor: "white",
      bordercolor: cor,
      borderwidth: 1,
      borderpad: 3,
    });
  }

  const layout = {
    ...(em3d ? layoutEspaco(annotations) : layoutPlano(annotations)),
    font: { size: 14, color: "#555555" },
    showlegend: true,
    legend: {
      title: {
        text: t("viz:charts.afc.show"),
        font: { size: 14, color: "#333", family: FONT_TITLE },
      },
      font: { size: 12, color: "#333", family: FONT_BODY },
    },
    autosize: true,
    width: width ?? 1024,
    height: height ?? 600,
    margin: { l: 0, r: 0, t: 20, b: 0 },
    hovermode: "closest",
    template: templateFor("umap"),
  };
  const fig = { data: traces, layout, alvos, nomesDosTopicos };
  return em3d ? { ...fig, porTopico: porTopicoNoEspaco } : fundirPlano(fig);
}

// O que esconder no 3D: o trace de documentos (1 + 2k) e o do centroide
// (2 + 2k) de cada tópico, e o dos não classificados (0) com a camada.
// ``docs`` e ``centros`` dizem quais tópicos mostram cada um.
function porTopicoNoEspaco(docs, centros, comDocumentos) {
  const visiveis = new Map([[0, comDocumentos]]);
  docs.forEach((v, k) => { visiveis.set(1 + 2 * k, v); visiveis.set(2 + 2 * k, centros[k]); });
  return { visiveis, restyles: [] };
}

// O que esconder no plano: os traces são fundidos, então o documento do
// tópico desligado fica transparente, e ele e o centroide perdem o balão (os
// ``alvos`` são compartilhados por referência com o app).
function porTopicoNoPlano(alvos, cores, grupoDoPonto) {
  const alvosDocs = [...alvos[0]];
  const alvosCentros = [...alvos[1]];
  return (docs, centros, comDocumentos) => {
    const aVista = (i) => grupoDoPonto[i] < 0 || docs[grupoDoPonto[i]];
    alvosDocs.forEach((a, i) => { alvos[0][i] = aVista(i) ? a : null; });
    alvosCentros.forEach((a, k) => { alvos[1][k] = centros[k] ? a : null; });
    return {
      visiveis: new Map([[0, comDocumentos], [1, centros.some(Boolean)]]),
      restyles: comDocumentos ? [[{ "marker.color": [cores.map((c, i) => (aVista(i) ? c : TRANSPARENTE))] }, 0]] : [],
    };
  };
}

// "#RRGGBB" com opacidade, em rgba: no trace fundido cada ponto leva a
// opacidade na cor, e a do marcador fica em 1.
function comAlfa(cor, alfa) {
  const v = (i) => parseInt(cor.slice(i, i + 2), 16);
  return `rgba(${v(1)},${v(3)},${v(5)},${alfa})`;
}

// Funde os traces do plano 2D: um com todos os documentos (cor, tamanho
// e opacidade por ponto) e um com todos os centroides (invisíveis, para o
// balão do tópico). Os ``alvos`` seguem a mesma ordem.
function fundirPlano({ data, layout, alvos, nomesDosTopicos }) {
  const [outros, ...resto] = data;
  const docs = { x: [...outros.x], y: [...outros.y], cor: outros.x.map(() => comAlfa(outros.marker.color, outros.marker.opacity)), tam: outros.x.map(() => outros.marker.size), grupo: outros.x.map(() => -1), alvos: [...alvos[0]] };
  const centros = { x: [], y: [], text: [], alvos: [] };
  for (let k = 0; k * 2 < resto.length; k++) {
    const tp = resto[2 * k];
    const ct = resto[2 * k + 1];
    docs.x.push(...tp.x);
    docs.y.push(...tp.y);
    docs.cor.push(...tp.x.map(() => comAlfa(tp.marker.color, tp.marker.opacity)));
    docs.tam.push(...tp.x.map(() => tp.marker.size));
    docs.grupo.push(...tp.x.map(() => k));
    docs.alvos.push(...alvos[1 + 2 * k]);
    centros.x.push(ct.x[0]);
    centros.y.push(ct.y[0]);
    centros.text.push(ct.text[0]);
    centros.alvos.push(alvos[2 + 2 * k][0]);
  }
  const traceDocs = { type: "scattergl", x: docs.x, y: docs.y, mode: "markers", hoverinfo: "none", showlegend: false, marker: { ...MARCADOR_SEM_BOLHA, color: docs.cor, size: docs.tam, opacity: 1 } };
  const traceCentros = { type: "scattergl", x: centros.x, y: centros.y, text: centros.text, mode: "markers", hoverinfo: "none", showlegend: false, marker: { size: resto[1]?.marker.size ?? 12, opacity: 0 } };
  const fundidos = [docs.alvos, centros.alvos];
  return {
    data: [traceDocs, traceCentros],
    layout,
    alvos: fundidos,
    nomesDosTopicos,
    porTopico: porTopicoNoPlano(fundidos, docs.cor, docs.grupo),
  };
}
