// planos_estado.js — os mapas semânticos dos resultados e as análises de
// correspondências (AC), criados pelo "+" e mostrados em cards numerados.
// As listas moram em
// ``vizConfigs.mapasSemanticos`` e ``vizConfigs.analisesAc``, no mesmo
// formato das redes (``{ proximoId, ativa, redes: [{ id, config }] }``), e
// usam as mesmas funções (``network/redes_estado.js``).
//
// A config é plana, em snake_case, com os parâmetros do backend, que refazem
// a requisição, e os de aparência, resolvidos no cliente. ``MAPA`` e ``AC``
// descrevem os dois tipos: o formulário (``plano_config.jsx``) e a aba
// (``planos_em_cards.jsx``) são os mesmos e só leem o descritor.

import { criarRede, ladoValido, ladoVazio } from "./network/redes_estado.js";

// ``padrao``: os parâmetros do backend de um plano novo. ``camadas``: as
// caixas de "Exibir", na ordem, com o campo da config, o rótulo e o campo do
// Top N. ``variaveis``: o campo que liga as variáveis.
export const MAPA = {
  chave: "mapasSemanticos",
  textos: "mapas",
  padrao: {
    n_dim: 2,
    documentos: true,
    amostra: 1,
    topicos: true,
    termos: true,
    variaveis: false,
    metadados_selecionados: null,
    categorias_excluidas: null,
    top_n_topicos: 0,
    top_n_termos: 300,
    top_n_variaveis: 0,
  },
  camadas: [
    { campo: "topicos", rotulo: "common:terms.topics", topN: "top_n_topicos" },
    { campo: "termos", rotulo: "common:terms.words", topN: "top_n_termos" },
    { campo: "documentos", rotulo: "common:terms.documents" },
    { campo: "variaveis", rotulo: "common:terms.variables", topN: "top_n_variaveis" },
  ],
  variaveis: "variaveis",
};

export const AC = {
  chave: "analisesAc",
  textos: "acs",
  padrao: {
    n_dim: 2,
    exibir_topicos: true,
    exibir_palavras: true,
    exibir_metadados: false,
    metadados_selecionados: null,
    categorias_excluidas: null,
    min_presenca_palavra: 3,
    top_n_cont_topicos: 0,
    top_n_cont_palavras: 300,
    top_n_cont_metadados: 0,
    reduzir_extremos: false,
  },
  camadas: [
    { campo: "exibir_topicos", rotulo: "common:terms.topics", topN: "top_n_cont_topicos" },
    { campo: "exibir_palavras", rotulo: "common:terms.words", topN: "top_n_cont_palavras" },
    { campo: "exibir_metadados", rotulo: "common:terms.variables", topN: "top_n_cont_metadados" },
  ],
  variaveis: "exibir_metadados",
};

// Só os parâmetros do backend, com o padrão nos que faltam.
export function calculoDoPlano(tipo, config) {
  return Object.fromEntries(Object.entries(tipo.padrao).map(([k, padrao]) => [k, config?.[k] ?? padrao]));
}

// Os mapas do projeto. Projeto de antes dos cards tem a config do UMAP, que
// vira o mapa 1, com documentos e tópicos (``mapas_semanticos`` em
// package.py faz a mesma leitura).
export function mapasDoProjeto(vc) {
  if (vc?.mapasSemanticos) return ladoValido(vc.mapasSemanticos);
  if (!vc?.umap) return ladoVazio();
  const { sample, ...resto } = vc.umap;
  return criarRede(ladoVazio(), { ...MAPA.padrao, termos: false, ...resto, amostra: sample ?? 1 });
}

// As AC do projeto. A config única de antes dos cards vira a AC 1
// (``analises_ac`` em package.py faz a mesma leitura).
export function acsDoProjeto(vc) {
  if (vc?.analisesAc) return ladoValido(vc.analisesAc);
  return vc?.afc ? criarRede(ladoVazio(), vc.afc) : ladoVazio();
}

// Quantos de uma camada entram: "termos (até 300)", ou só o nome, sem teto.
const NOMES_DA_DICA = {
  "common:terms.topics": ["mapas.hintTopics", "mapas.hintTopicsTop"],
  "common:terms.words": ["redes.topNAllHint", "redes.hintWords"],
  "common:terms.documents": ["mapas.hintDocuments"],
  "common:terms.variables": ["mapas.hintVariables", "redes.hintVariables"],
};

// Balão do card: a dimensão e as camadas ligadas, com o teto de cada uma.
// ``t`` é o do namespace ``network``.
export function dicaDoPlano(tipo, plano, t) {
  const c = calculoDoPlano(tipo, plano.config);
  const camadas = tipo.camadas.filter(({ campo }) => c[campo]).map(({ rotulo, topN }) => {
    const [semTeto, comTeto] = NOMES_DA_DICA[rotulo];
    if (rotulo === "common:terms.documents" && c.amostra < 1) return t("mapas.hintDocumentsSample", { p: Math.round(c.amostra * 100) });
    return c[topN] > 0 ? t(comTeto, { n: c[topN] }) : t(semTeto);
  });
  return [`${c.n_dim}D`, ...camadas].join(" · ");
}
