// redes_estado.js — lista de redes de cada tela (palavras do corpus,
// palavras do tópico e tópicos), criadas pelo "+" e mostradas em cards
// numerados.
//
// Cada lado de ``vizConfigs.redesPalavras`` e o ``vizConfigs.redesTopicos``
// são ``{ proximoId, ativa, redes: [{ id, config }] }``:
//
// - o id é a identidade da rede: nunca é renumerado nem reaproveitado,
//   e o próximo é sempre o maior já usado + 1. Vistas, física, filtros e
//   resultados gravados apontam para ele;
// - ``ativa`` é o id da rede em tela, ou ``null`` sem redes;
// - nas redes de palavras, a métrica é ``config.kind`` e não muda depois
//   de criada: o filtro compartilhado e as faixas de peso pressupõem uma
//   métrica só. A rede de tópicos não tem ``kind``.
//
// Tudo aqui é puro: recebe um lado e devolve outro, sem mexer no de
// entrada.

// Teto de redes por tela.
const MAX_REDES = 8;

const METRICAS = ["npmi", "coocorrencia", "semantica", "jaccard"];

function ladoVazio() {
  return { proximoId: 1, ativa: null, redes: [] };
}

// Lado com a forma esperada; o que vier torto vira lado vazio.
function ladoValido(lado) {
  if (!lado || !Array.isArray(lado.redes)) return ladoVazio();
  const redes = lado.redes.filter((r) => Number.isInteger(r?.id) && r.config);
  const maior = redes.reduce((m, r) => Math.max(m, r.id), 0);
  const proximoId = Math.max(Number.isInteger(lado.proximoId) ? lado.proximoId : 1, maior + 1);
  const ativa = redes.some((r) => r.id === lado.ativa) ? lado.ativa : (redes[0]?.id ?? null);
  return { proximoId, ativa, redes };
}

function noTeto(lado) {
  return lado.redes.length >= MAX_REDES;
}

// Cria a rede e a torna ativa. No teto, devolve o lado como estava.
function criarRede(lado, config) {
  if (noTeto(lado)) return lado;
  const id = lado.proximoId;
  return { proximoId: id + 1, ativa: id, redes: [...lado.redes, { id, config }] };
}

// Troca a config de uma rede, mantendo a métrica com que ela nasceu, se
// tiver uma.
function atualizarRede(lado, id, config) {
  const nova = (r) => (r.config.kind != null ? { ...config, kind: r.config.kind } : config);
  return {
    ...lado,
    redes: lado.redes.map((r) => (r.id === id ? { id, config: nova(r) } : r)),
  };
}

function ativarRede(lado, id) {
  return lado.redes.some((r) => r.id === id) ? { ...lado, ativa: id } : lado;
}

// Exclui a rede. Se era a ativa, passa a ativa a vizinha da esquerda, ou a
// da direita sem vizinha à esquerda. O próximo id não volta enquanto
// houver rede; sem nenhuma, a numeração recomeça do 1. Cada exclusão já
// apagou o que a rede gravou sob o seu número, então não sobra nada que
// uma rede nova com o mesmo número herdasse.
function excluirRede(lado, id) {
  const i = lado.redes.findIndex((r) => r.id === id);
  if (i < 0) return lado;
  const redes = lado.redes.filter((r) => r.id !== id);
  if (!redes.length) return ladoVazio();
  let ativa = lado.ativa;
  if (ativa === id) ativa = (redes[i - 1] ?? redes[i] ?? null)?.id ?? null;
  return { ...lado, ativa, redes };
}

function redeAtiva(lado) {
  return lado.redes.find((r) => r.id === lado.ativa) ?? null;
}

// Converte as configs de projetos salvos sem cards. No corpus, as redes já
// geradas de cada tipo viram 1, 2, 3 (na ordem NPMI, coocorrência,
// semântica), e a ativa é a do tipo que estava em tela; no tópico, a config
// aplicada vira a rede 1. Sem nada a converter, o lado nasce vazio.
function migrarRedes(vc) {
  const porTipo = vc?.totalNetByKind ?? (vc?.totalNet ? { [vc.totalNet.kind ?? "npmi"]: vc.totalNet } : {});
  let corpus = ladoVazio();
  let ativaCorpus = null;
  ["npmi", "coocorrencia", "semantica"].forEach((kind) => {
    if (!porTipo[kind]) return;
    corpus = criarRede(corpus, { ...porTipo[kind], kind });
    if (kind === (vc?.totalNetKind ?? vc?.totalNet?.kind)) ativaCorpus = corpus.ativa;
  });
  if (ativaCorpus != null) corpus = ativarRede(corpus, ativaCorpus);
  else if (corpus.redes.length) corpus = ativarRede(corpus, corpus.redes[0].id);
  let topico = ladoVazio();
  if (vc?.networkConfig && vc?.wordNetworkApplied) {
    topico = criarRede(topico, { kind: "npmi", ...vc.networkConfig });
  }
  return { corpus, topico };
}

// As redes de palavras do vizConfigs, convertendo as antigas na primeira
// leitura.
function redesDoProjeto(vc) {
  const salvas = vc?.redesPalavras;
  if (!salvas) return migrarRedes(vc);
  return { corpus: ladoValido(salvas.corpus), topico: ladoValido(salvas.topico) };
}

// As redes de tópicos do vizConfigs. Sem lista, nenhuma rede: a config de
// antes dos cards não é convertida.
function redesTopicosDoProjeto(vc) {
  return ladoValido(vc?.redesTopicos);
}

// Escopos da rede ``id``: vista (posições e nomes de comunidade), física e
// grupo de filtros. No tópico a vista é por tópico (``topico.r<id>.<n>``)
// e a física e o filtro compartilhado valem para todos os tópicos da
// rede. O id vem antes do tópico para que tudo da rede saia por prefixo.
// O corpus e a rede de tópicos têm uma vista só, e nenhum grupo.
function escoposDaRede(lado, id, topicN = null) {
  if (lado === "topico") return { vista: `topico.r${id}.${topicN}`, fisica: `topico.r${id}`, grupo: `topico.r${id}` };
  return { vista: `${lado}.r${id}`, fisica: `${lado}.r${id}`, grupo: "" };
}

// Prefixo de tudo o que a rede grava (vistas e resultados): ``corpus``,
// ``topico`` ou ``topicos``, seguido do id.
function prefixoDaRede(lado, id) {
  return `${lado}.r${id}`;
}

// Ids montados depois de mostrar ``id``: as últimas ``max`` redes vistas,
// da mais recente à mais antiga.
function montarRecente(montadas, id, max = 3) {
  if (id == null) return montadas;
  return [id, ...montadas.filter((m) => m !== id)].slice(0, max);
}

// Peso de um nó no ``index.html`` do pacote, contando a ligação: ~0,9 KB
// em JSON comum, ~30% disso no formato colunar com 6 algarismos.
const KB_POR_NO_NO_PACOTE = 0.3;

// Limite do aviso de tamanho no modal de exportação.
const LIMITE_DO_AVISO_MB = 50;

// Nós de uma rede: o top-N, ou o teto da tela quando é 0 (todos).
function nosDaRede(config, teto) {
  const n = Number(config?.top_n_palavras);
  return n > 0 ? n : teto;
}

// Uma rede de tópicos padrão no ``index.html``: ~0,25 MB em JSON comum,
// ~30% disso no colunar.
const MB_POR_REDE_DE_TOPICOS = 0.08;

// Estimativa, em MB, do que as redes somam no ``index.html`` do pacote:
// cada rede do corpus uma vez, cada rede do tópico uma vez por tópico e
// cada rede de tópicos uma vez.
function estimarRedesNoPacoteMb(redes, nTopicos, redesTopicos = null) {
  const corpus = redes.corpus.redes.reduce((soma, r) => soma + nosDaRede(r.config, 1000), 0);
  const topico = redes.topico.redes.reduce((soma, r) => soma + nosDaRede(r.config, 500), 0) * nTopicos;
  const deTopicos = (redesTopicos?.redes.length ?? 0) * MB_POR_REDE_DE_TOPICOS;
  return ((corpus + topico) * KB_POR_NO_NO_PACOTE) / 1024 + deTopicos;
}

export {
  LIMITE_DO_AVISO_MB,
  MAX_REDES,
  METRICAS,
  ativarRede,
  atualizarRede,
  criarRede,
  escoposDaRede,
  estimarRedesNoPacoteMb,
  excluirRede,
  ladoValido,
  ladoVazio,
  migrarRedes,
  montarRecente,
  noTeto,
  prefixoDaRede,
  redeAtiva,
  redesDoProjeto,
  redesTopicosDoProjeto,
};
