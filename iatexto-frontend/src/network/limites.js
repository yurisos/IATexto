// limites.js — faixas dos campos dos menus ⚙ das três redes e o ajuste
// que as aplica.
//
// Espelham as rotas de ``routers/results.py`` (e o painel de desenho, que
// é só do navegador). O Aplicar passa a config por ``apertarConfigDaRede``:
// número fora da faixa vai para a ponta dela, sem aviso, e máximo abaixo
// do mínimo sobe até ele. A config salva passa pelo mesmo ajuste ao ser
// lida, e as queries da API também, para nenhum valor antigo virar 422.
// Campo vazio cujo padrão é vazio (largura e contraste das ligações,
// ``automaticos.js``) continua vazio: é o automático.

import { EDGE_WIDTH_SLIDER, NODE_SCALE_SLIDER } from "./scale.js";

// Métodos de comunidade das três redes (``networks/comunidades.py``).
const METODOS_COMUNIDADES = ["louvain", "greedy_modularity", "leiden"];
const RESOLUCAO = { min: 0.1, max: 5, padrao: 1 };

// Faixa [mín, máx, decimal?] por campo.
const PERCENTIL = [0, 100];
const CONTAGEM_MINIMA = [1, Infinity];
const ESCALA = [NODE_SCALE_SLIDER.min, NODE_SCALE_SLIDER.max];
const LARGURA = [EDGE_WIDTH_SLIDER.min, EDGE_WIDTH_SLIDER.max, true];
const FRACAO = [0, 1, true];
const ROTULO = [6, 100];

const FAIXAS_COMUNS = {
  percentil_min_ligacoes: PERCENTIL,
  percentil_min_complementares: PERCENTIL,
  resolucao: [RESOLUCAO.min, RESOLUCAO.max, true],
  contraste_ligacoes: FRACAO,
};

const FAIXAS_REDE_TOPICOS = {
  ...FAIXAS_COMUNS,
  max_palavras_por_topico: [0, 50],
  max_metadados_por_topico: [0, 50],
  min_count_topicos: CONTAGEM_MINIMA,
  min_count_palavras: CONTAGEM_MINIMA,
  min_count_metadados: CONTAGEM_MINIMA,
  max_termos_nuvem_topico: [5, 30],
  contraste_nuvem_topico: FRACAO,
  label_scale_topic: ROTULO,
  min_scale_topic: ESCALA, max_scale_topic: ESCALA,
  min_scale_topico_box: ESCALA, max_scale_topico_box: ESCALA,
  min_scale_topico_nuvem: ESCALA, max_scale_topico_nuvem: ESCALA,
  min_scale_word: ESCALA, max_scale_word: ESCALA,
  min_scale_metadata: ESCALA, max_scale_metadata: ESCALA,
  min_edge_tt: LARGURA, max_edge_tt: LARGURA,
  min_edge_tw: LARGURA, max_edge_tw: LARGURA,
  min_edge_tm: LARGURA, max_edge_tm: LARGURA,
};
const PARES_REDE_TOPICOS = [
  ["min_scale_topic", "max_scale_topic"], ["min_scale_topico_box", "max_scale_topico_box"],
  ["min_scale_topico_nuvem", "max_scale_topico_nuvem"],
  ["min_scale_word", "max_scale_word"], ["min_scale_metadata", "max_scale_metadata"],
  ["min_edge_tt", "max_edge_tt"], ["min_edge_tw", "max_edge_tw"], ["min_edge_tm", "max_edge_tm"],
];

const FAIXAS_REDE_PALAVRAS = {
  ...FAIXAS_COMUNS,
  min_count: CONTAGEM_MINIMA,
  max_count: [0, Infinity],
  label_scale: ROTULO,
  min_scale: ESCALA, max_scale: ESCALA,
  min_scale_circulo: ESCALA, max_scale_circulo: ESCALA,
  min_edge_width: LARGURA, max_edge_width: LARGURA,
};
const FAIXAS_REDE_CORPUS = { ...FAIXAS_REDE_PALAVRAS, janela_contexto: [0, 20], top_n_palavras: [0, 1000] };
const FAIXAS_REDE_TOPICO = { ...FAIXAS_REDE_PALAVRAS, janela_contexto_rede: [0, 20], top_n_palavras: [0, 500] };
const PARES_REDE_PALAVRAS = [["min_scale", "max_scale"], ["min_scale_circulo", "max_scale_circulo"], ["min_edge_width", "max_edge_width"]];

// Campos que saíram dos menus e que configs salvas ainda trazem.
const CAMPOS_MORTOS = [
  "metodo_mst", "max_count_topicos", "max_count_palavras", "max_count_metadados",
  "cor_manual", "layout",
];

// ``cfg`` com cada número dentro da faixa e os pares mín./máx. em ordem.
// Campo vazio ou ilegível volta ao padrão (``padroes``). Método de
// comunidade que saiu (Label Propagation) vira o padrão.
function apertarConfigDaRede(cfg, faixas, pares, padroes) {
  if (!cfg) return cfg;
  const out = { ...cfg };
  for (const campo of CAMPOS_MORTOS) delete out[campo];
  for (const [campo, [min, max, decimal]] of Object.entries(faixas)) {
    if (out[campo] === undefined) continue;
    const n = Number(String(out[campo] ?? "").replace(",", "."));
    if (out[campo] === null || out[campo] === "" || !Number.isFinite(n)) {
      out[campo] = padroes[campo];
      continue;
    }
    const v = Math.min(Math.max(n, min), max);
    out[campo] = decimal ? Math.round(v * 100) / 100 : Math.round(v);
  }
  for (const [a, b] of pares) {
    if (typeof out[a] === "number" && typeof out[b] === "number" && out[b] < out[a]) out[b] = out[a];
  }
  if (out.metodo_comunidades != null && !METODOS_COMUNIDADES.includes(out.metodo_comunidades)) {
    out.metodo_comunidades = padroes.metodo_comunidades ?? METODOS_COMUNIDADES[0];
  }
  return out;
}

export {
  FAIXAS_REDE_CORPUS,
  FAIXAS_REDE_TOPICO,
  FAIXAS_REDE_TOPICOS,
  METODOS_COMUNIDADES,
  PARES_REDE_PALAVRAS,
  PARES_REDE_TOPICOS,
  RESOLUCAO,
  apertarConfigDaRede,
};
