// semantic_map.js — builder do mapa semântico dos resultados (Etapa 08):
// documentos, tópicos, termos e variáveis no mesmo plano, em 2D ou 3D.
// Função pura: payload de POST /results/semantic-map →
// { data, layout, alvos, rotulos, legenda }.
//
// É o par da AC: termos, variáveis, caixinhas e legenda são os dela
// (src/charts/afc.js, src/charts/legenda_exibir.js); documentos e tópicos
// vêm de src/charts/umap.js. Documento é bolinha na cor do tópico, ou
// cinza-clara e menor quando não classificado.

import { itemDeTermos, itemDeTopicos, itemDeVariaveis, metadados, vocabulario } from "./afc.js";
import { comLegenda } from "./legenda_exibir.js";
import { LIMITE_VISIVEIS_PADRAO, OPACIDADE_PONTO, OPACIDADE_TERMO } from "./rotulos.js";
import { buildUmapFigure, compressores } from "./umap.js";

const COR_DE_DOCUMENTOS = "#B0BEC5";

// O bloco com as coordenadas já comprimidas (ou como veio, sem redução).
function naVista(bloco, comp) {
  if (!comp) return bloco;
  const coords = {};
  for (const [eixo, comprimir] of Object.entries(comp)) coords[eixo] = bloco[eixo].map(comprimir);
  return { ...bloco, ...coords };
}

// O que cada item da legenda esconde. Desligar "Tópicos" tira as caixinhas;
// os documentos seguem o item deles, e um tópico desligado leva a caixinha e
// os documentos. ``traces``: { classe: posição } de termos e variáveis.
function visibilidadeDoMapa({ porTopico, traces, comTopicos }) {
  return ({ classes, topicos }) => {
    const comDocumentos = classes.documentos ?? false;
    const caixas = topicos.map((v) => Boolean(comTopicos && classes.topicos && v));
    const { visiveis, restyles } = porTopico(topicos.map((v) => comDocumentos && v), caixas, comDocumentos);
    for (const [classe, i] of Object.entries(traces)) visiveis.set(i, classes[classe]);
    return { visiveis, restyles, caixas };
  };
}

// Monta a figura. ``ctx`` é o de ``buildUmapFigure`` mais o das camadas da
// AC: ``rotularMeta``/``rotularTermo``, ``fontSizeMin``/``fontSizeMax`` dos
// rótulos e ``limiteVariaveis``. ``escalaPontos``/``opacidadePontos`` são dos
// termos e variáveis, e ``escalaDocumentos``/``opacidadeDocumentos``, dos
// documentos. ``rotulos`` é a especificação que
// src/charts/rotulos_na_tela.js usa. Os tópicos
// ficam na legenda sempre que há caixinhas ou documentos, porque a cor é
// deles; sem a classe "Tópicos", saem sob "Documentos".
export function buildSemanticMapFigure(data, ctx = {}) {
  const { t, rotularMeta = (bruto) => bruto, rotularTermo = (bruto) => bruto, fontSizeMin = null, fontSizeMax = null, limiteVariaveis = LIMITE_VISIVEIS_PADRAO, escalaPontos = 1, opacidadePontos = OPACIDADE_TERMO, escalaDocumentos = 1, opacidadeDocumentos = OPACIDADE_PONTO, reduzirExtremos = false } = ctx;
  const em3d = data.n_dim === 3;
  const comDocumentos = data.n_docs_plotted > 0;
  const comTopicos = data.show_topics !== false;
  const naLegenda = comDocumentos || comTopicos;
  const { porTopico, nomesDosTopicos, ...fig } = buildUmapFigure(naLegenda ? data : { ...data, topics: [] }, { ...ctx, escalaPontos: escalaDocumentos, opacidadePontos: opacidadeDocumentos });
  const comp = compressores(data, em3d ? ["x", "y", "z"] : ["x", "y"], reduzirExtremos);
  const opcoes = { t, rotularMeta, rotularTermo, fontSizeMin, fontSizeMax, limiteVariaveis, escalaPontos, opacidadePontos };
  const rotulos = [];
  const traces = {};
  for (const [classe, bloco, montar] of [["variaveis", data.variables, metadados], ["termos", data.words, vocabulario]]) {
    if (!bloco) continue;
    const camada = montar(naVista(bloco, comp), data.n_dim, opcoes);
    traces[classe] = fig.data.length;
    fig.data.push(camada.trace);
    fig.alvos.push(camada.alvos);
    rotulos.push(camada.rotulos);
  }
  return comLegenda({ ...fig, rotulos }, {
    em3d,
    classes: [
      comDocumentos && { chave: "documentos", nome: t("common:terms.documents"), marker: { color: COR_DE_DOCUMENTOS } },
      data.words && itemDeTermos(t),
      data.variables && itemDeVariaveis(t),
      comTopicos && itemDeTopicos(t),
    ].filter(Boolean),
    topicos: nomesDosTopicos,
    pai: comTopicos ? "topicos" : "documentos",
    visibilidade: visibilidadeDoMapa({ porTopico, traces, comTopicos }),
  });
}
