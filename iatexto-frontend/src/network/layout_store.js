// layout_store.js — vista das redes em memória, gravada em lote.
//
// A "vista" de uma rede é o que o usuário fez com ela e que não é análise:
// a disposição dos nós (``layouts``), os nomes que deu às comunidades
// (``rotulos``) e a física (``fisica``, em escopos próprios como
// ``fisica.corpus``, porque é compartilhada por um grupo de redes). Ela
// mora na pasta do projeto (``layouts/`` no backend), para viajar no
// pacote leve e na duplicação. A seção ``config`` guarda config de figura
// que segue o mesmo contrato sem ser de rede: o escopo ``nuvem`` tem a
// das nuvens dos resultados por tópico.
//
// A tela nunca espera o disco: cada escopo é lido uma vez por sessão, e daí
// em diante ler e guardar são operações em memória. As mudanças acumulam e
// seguem num PATCH só, no máximo a cada ATRASO_DE_GRAVACAO_MS. Sair do
// projeto ou fechar o app descarrega o que estiver pendente
// (``descarregarLayouts``), então o atraso só custa algo num travamento.
//
// Cada rede guarda os últimos MAX_LAYOUTS_POR_REDE desenhos, do mais
// recente ao mais antigo, identificados pela impressão digital do
// conjunto de nós: voltar a um corte anterior traz aquele desenho de volta.
//
// Sem backend de vistas (o viewer standalone), o mesmo contrato grava no
// ``localStorage``. O que morava só no ``localStorage`` antes disto
// (posições e nomes de comunidade) é adotado na primeira leitura de um
// escopo que ainda não tem nada no projeto.

import React from "react";

const ATRASO_DE_GRAVACAO_MS = 10_000;
const MAX_LAYOUTS_POR_REDE = 5;
const MAX_REDES_POR_LOTE = 32;
const PREFIXO_LOCAL = "iatexto.netlayouts";
const PREFIXO_LEGADO_POSICOES = "iatexto.netpos";
const PREFIXO_LEGADO_ROTULOS = "iatexto.netrotulos";

// projectId → { api, redes: Map<escopo, rede>, sujas: Set<escopo> }
const projetos = new Map();
let temporizador = null;
let gravacaoEmCurso = Promise.resolve();

// No viewer exportado, rede com desenho salvo abre congelada nele. A
// física, solta, reassenta as posições e o leitor recebia um desenho
// diferente do que estava na tela na exportação. Descongelar segue
// possível pelo menu da física.
let vistasFixas = false;

function definirVistasFixas(ligado) {
  vistasFixas = Boolean(ligado);
}

function vistasSaoFixas() {
  return vistasFixas;
}

function temBackend(api) {
  return typeof api?.getNetworkView === "function";
}

function projetoDe(projectId, api) {
  let projeto = projetos.get(projectId);
  if (!projeto) {
    projeto = { api, redes: new Map(), sujas: new Set() };
    projetos.set(projectId, projeto);
  }
  if (api) projeto.api = api;
  return projeto;
}

function lerLocal(chave) {
  try {
    return JSON.parse(localStorage.getItem(chave));
  } catch {
    return null;
  }
}

function apagarLocal(chave) {
  try {
    localStorage.removeItem(chave);
  } catch {
    // Storage indisponível: a chave antiga só fica sem uso.
  }
}

function chaveLocal(projectId, escopo) {
  return `${PREFIXO_LOCAL}.${escopo}.${projectId}`;
}

function chavesLegadas(projectId, escopo) {
  return [`${PREFIXO_LEGADO_POSICOES}.${escopo}.${projectId}`, `${PREFIXO_LEGADO_ROTULOS}.${escopo}.${projectId}`];
}

// Vista com as quatro seções sempre presentes.
function vistaCompleta(bruta) {
  const v = bruta && typeof bruta === "object" ? bruta : {};
  return {
    layouts: Array.isArray(v.layouts) ? v.layouts : [],
    rotulos: v.rotulos && typeof v.rotulos === "object" ? v.rotulos : {},
    fisica: v.fisica && typeof v.fisica === "object" ? v.fisica : null,
    config: v.config && typeof v.config === "object" ? v.config : null,
  };
}

function vistaVazia(vista) {
  return !vista.layouts.length && !Object.keys(vista.rotulos).length && !vista.fisica && !vista.config;
}

// O que o formato anterior guardava no localStorage, como vista: um
// desenho só por rede, e os nomes de comunidade.
function lerLegado(projectId, escopo) {
  const [chavePos, chaveRot] = chavesLegadas(projectId, escopo);
  const posicoes = lerLocal(chavePos);
  const rotulos = lerLocal(chaveRot);
  return vistaCompleta({
    layouts: posicoes?.impressao && posicoes?.posicoes
      ? [{ impressao: posicoes.impressao, posicoes: posicoes.posicoes, congelado: false }]
      : [],
    rotulos,
  });
}

// Busca a vista de um escopo no backend ou, sem ele, no localStorage.
function buscarVista(projectId, escopo, api) {
  if (temBackend(api)) return api.getNetworkView(projectId, escopo).then(vistaCompleta);
  const local = lerLocal(chaveLocal(projectId, escopo));
  return Promise.resolve(vistaCompleta(Array.isArray(local) ? { layouts: local } : local));
}

// Lê um escopo uma vez por sessão. Falha de leitura deixa o escopo sem
// gravação: gravar por cima de um arquivo que não se conseguiu ler
// apagaria o que ele guardava, e os nomes de comunidade não se refazem.
function carregarRede(projectId, escopo, api) {
  const projeto = projetoDe(projectId, api);
  const existente = projeto.redes.get(escopo);
  if (existente) return existente.carga;
  const rede = { ...vistaCompleta(null), pronta: false, falhou: false, legado: false, carga: null };
  projeto.redes.set(escopo, rede);
  rede.carga = buscarVista(projectId, escopo, projeto.api)
    .then((vista) => {
      if (!vistaVazia(vista)) return vista;
      const legado = lerLegado(projectId, escopo);
      if (!vistaVazia(legado)) {
        rede.legado = true;
        projeto.sujas.add(escopo);
        agendarGravacao();
      }
      return legado;
    })
    .catch((erro) => {
      console.warn(`[vista] leitura de ${escopo} falhou; o escopo fica sem gravação nesta sessão.`, erro);
      rede.falhou = true;
      return vistaCompleta(null);
    })
    .then((vista) => {
      Object.assign(rede, vista, { pronta: true });
    });
  return rede.carga;
}

function redePronta(projectId, escopo) {
  return Boolean(projetos.get(projectId)?.redes.get(escopo)?.pronta);
}

function redeGravavel(projectId, escopo) {
  const rede = projetos.get(projectId)?.redes.get(escopo);
  return rede?.pronta && !rede.falhou ? rede : null;
}

function marcarSuja(projectId, escopo) {
  projetos.get(projectId).sujas.add(escopo);
  agendarGravacao();
}

// Layout salvo para este conjunto de nós, ou ``null``.
function lerLayout(projectId, escopo, impressao) {
  const rede = projetos.get(projectId)?.redes.get(escopo);
  return rede?.layouts.find((l) => l.impressao === impressao) ?? null;
}

function mesmaCamera(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function mesmasPosicoes(a, b) {
  const ids = Object.keys(a);
  if (ids.length !== Object.keys(b).length) return false;
  return ids.every((id) => b[id] && a[id].x === b[id].x && a[id].y === b[id].y);
}

// Guarda o layout em memória e agenda a gravação. Layout idêntico ao
// guardado não agenda nada: é o caso de toda reabertura, em que a física
// reassenta sobre as posições restauradas. ``camera`` (zoom e
// enquadramento) só vem das redes que a gravam.
function guardarLayout(projectId, escopo, impressao, { posicoes, congelado, camera }) {
  const rede = redeGravavel(projectId, escopo);
  if (!rede) return;
  const atual = rede.layouts.find((l) => l.impressao === impressao);
  if (atual && atual.congelado === congelado && mesmaCamera(atual.camera, camera) && mesmasPosicoes(atual.posicoes, posicoes)) return;
  rede.layouts = [
    { impressao, posicoes, congelado, ...(camera ? { camera } : {}) },
    ...rede.layouts.filter((l) => l.impressao !== impressao),
  ].slice(0, MAX_LAYOUTS_POR_REDE);
  marcarSuja(projectId, escopo);
}

// Nomes de comunidade que o usuário deu, ``{id: nome}``.
function lerRotulos(projectId, escopo) {
  return projetos.get(projectId)?.redes.get(escopo)?.rotulos ?? {};
}

function guardarRotulos(projectId, escopo, rotulos) {
  const rede = redeGravavel(projectId, escopo);
  if (!rede || JSON.stringify(rede.rotulos) === JSON.stringify(rotulos)) return;
  rede.rotulos = rotulos;
  marcarSuja(projectId, escopo);
}

// Física salva do escopo, ou ``null`` se nunca foi gravada.
function lerFisica(projectId, escopo) {
  return projetos.get(projectId)?.redes.get(escopo)?.fisica ?? null;
}

function guardarFisica(projectId, escopo, fisica) {
  const rede = redeGravavel(projectId, escopo);
  if (!rede || JSON.stringify(rede.fisica) === JSON.stringify(fisica)) return;
  rede.fisica = fisica;
  marcarSuja(projectId, escopo);
}

// Config de figura salva no escopo, ou ``null`` se nunca foi gravada.
function lerConfig(projectId, escopo) {
  return projetos.get(projectId)?.redes.get(escopo)?.config ?? null;
}

function guardarConfig(projectId, escopo, config) {
  const rede = redeGravavel(projectId, escopo);
  if (!rede || JSON.stringify(rede.config) === JSON.stringify(config)) return;
  rede.config = config;
  marcarSuja(projectId, escopo);
}

// Tira da memória as vistas da rede excluída: os escopos iguais a um dos
// ``prefixos`` ou que começam por ele seguido de ponto. Uma gravação
// tardia desses escopos não acha mais a vista e não recria o arquivo, que
// o backend apaga (``deleteWordNetwork``).
function esquecerVistas(projectId, prefixos) {
  const projeto = projetos.get(projectId);
  if (!projeto) return;
  const daRede = (escopo) => prefixos.some((p) => escopo === p || escopo.startsWith(`${p}.`));
  [...projeto.redes.keys()].filter(daRede).forEach((escopo) => {
    projeto.redes.delete(escopo);
    projeto.sujas.delete(escopo);
  });
}

// O primeiro pendente arma o relógio e os seguintes pegam carona: mexer
// sem parar ainda grava a cada ATRASO_DE_GRAVACAO_MS, em vez de adiar a
// gravação para sempre.
function agendarGravacao() {
  if (temporizador) return;
  temporizador = setTimeout(() => {
    temporizador = null;
    descarregarLayouts();
  }, ATRASO_DE_GRAVACAO_MS);
}

function vistaParaGravar(rede) {
  return { layouts: rede.layouts, rotulos: rede.rotulos, fisica: rede.fisica, config: rede.config };
}

function apagarLegado(projectId, escopo, rede) {
  if (rede.legado) chavesLegadas(projectId, escopo).forEach(apagarLocal);
  rede.legado = false;
}

function gravarNoLocal(projectId, projeto, escopos) {
  escopos.forEach((escopo) => {
    const rede = projeto.redes.get(escopo);
    try {
      localStorage.setItem(chaveLocal(projectId, escopo), JSON.stringify(vistaParaGravar(rede)));
      apagarLegado(projectId, escopo, rede);
    } catch {
      // Cota estourada: o escopo segue com memória só nesta sessão.
    }
  });
}

// Envia um lote. Falha devolve os escopos à fila sem reagendar: a próxima
// mudança ou a saída tentam de novo. Projeto sumido (404) é descartado.
async function enviarLote(projectId, projeto, escopos, keepalive) {
  const corpo = Object.fromEntries(escopos.map((e) => [e, vistaParaGravar(projeto.redes.get(e))]));
  try {
    await projeto.api.patchNetworkViews(projectId, corpo, { keepalive });
    escopos.forEach((e) => apagarLegado(projectId, e, projeto.redes.get(e)));
  } catch (erro) {
    if (erro?.status === 404) {
      projetos.delete(projectId);
      return;
    }
    console.warn("[vista] gravação falhou; fica pendente.", erro);
    escopos.forEach((e) => projeto.sujas.add(e));
  }
}

async function gravarProjeto(projectId, projeto, keepalive) {
  const escopos = [...projeto.sujas].filter((e) => !projeto.redes.get(e)?.falhou);
  projeto.sujas.clear();
  if (!escopos.length) return;
  if (!temBackend(projeto.api)) {
    gravarNoLocal(projectId, projeto, escopos);
    return;
  }
  for (let i = 0; i < escopos.length; i += MAX_REDES_POR_LOTE) {
    await enviarLote(projectId, projeto, escopos.slice(i, i + MAX_REDES_POR_LOTE), keepalive);
  }
}

// Grava já tudo o que está pendente, em todos os projetos. As gravações
// entram em fila, para duas descargas seguidas não correrem em paralelo.
// ``keepalive`` é para a página que está fechando.
function descarregarLayouts({ keepalive = false } = {}) {
  if (temporizador) {
    clearTimeout(temporizador);
    temporizador = null;
  }
  gravacaoEmCurso = gravacaoEmCurso.then(() =>
    Promise.all([...projetos].map(([id, projeto]) => gravarProjeto(id, projeto, keepalive))),
  );
  return gravacaoEmCurso;
}

// Diz se a vista do escopo já está em memória, e dispara a leitura se não
// está. A rede só deve ser montada com ``true``: montada antes, sortearia
// um desenho e o gravaria por cima do salvo.
function useLayoutsDaRede(backend, escopo) {
  const projectId = backend?.project?.id;
  const api = backend?.api;
  const [, setVersao] = React.useState(0);
  const pronta = !projectId || redePronta(projectId, escopo);
  React.useEffect(() => {
    if (pronta) return undefined;
    let viva = true;
    carregarRede(projectId, escopo, api).then(() => {
      if (viva) setVersao((v) => v + 1);
    });
    return () => {
      viva = false;
    };
  }, [projectId, escopo, api, pronta]);
  return pronta;
}

export {
  ATRASO_DE_GRAVACAO_MS,
  definirVistasFixas,
  descarregarLayouts,
  esquecerVistas,
  guardarConfig,
  guardarFisica,
  guardarLayout,
  guardarRotulos,
  lerConfig,
  lerFisica,
  lerLayout,
  lerRotulos,
  useLayoutsDaRede,
  vistasSaoFixas,
};
