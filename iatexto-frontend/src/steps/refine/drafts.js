// refine/drafts.js — rascunhos da Etapa 07 que sobrevivem à navegação
//
// Tudo que o usuário digitou e ainda não gravou mora em ``state.refine``,
// não em ``useState`` de componente: ele pode ir à Etapa 08 conferir um
// resultado no meio de uma tradução de máscara ou de uma fila de fusão, e
// a volta não pode custar o trabalho.
//
// As máscaras vivem em disco, então o rascunho delas é uma SOBREPOSIÇÃO
// ao que está gravado: ``maskEdits[nome][escopo][chave] = valor``, com
// string vazia significando "apagar". A tela mostra o gravado com as
// edições por cima, e gravar com sucesso esvazia a sobreposição.
//
// O que é chaveado por número de tópico só vale para a numeração em que
// foi digitado. ``assinaturaDosTopicos`` resume essa numeração, e
// ``descartarRascunhosDeTopico`` limpa o que ela invalidou.

const ESCOPOS = ["topics", "pre_fusion", "vocabulary", "metadata"];

// Resumo da numeração atual: número e tamanho de cada tópico. Muda a
// cada refit (exclusão, outliers, fusão, restauração, novo /run) e não
// muda ao renomear.
function assinaturaDosTopicos(topicList) {
  return (topicList || []).map((tp) => `${tp.n}:${tp.n_documents}`).join(",");
}

// As edições de uma máscara, com os quatro escopos sempre presentes.
function edicoesDa(maskEdits, nome) {
  const salvas = (maskEdits && nome && maskEdits[nome]) || {};
  return Object.fromEntries(ESCOPOS.map((e) => [e, salvas[e] || {}]));
}

// ``maskEdits`` com uma edição a mais.
function comEdicao(maskEdits, nome, escopo, chave, valor) {
  const atuais = edicoesDa(maskEdits, nome);
  return {
    ...(maskEdits || {}),
    [nome]: { ...atuais, [escopo]: { ...atuais[escopo], [chave]: valor } },
  };
}

// ``maskEdits`` com vários campos de um escopo trocados de uma vez.
function comEdicoes(maskEdits, nome, escopo, campos) {
  const atuais = edicoesDa(maskEdits, nome);
  return {
    ...(maskEdits || {}),
    [nome]: { ...atuais, [escopo]: { ...atuais[escopo], ...campos } },
  };
}

// ``maskEdits`` sem as edições dos escopos dados (todos, se omitidos).
// Máscara sem edição nenhuma sai do mapa.
function semEdicoes(maskEdits, nome, escopos = ESCOPOS) {
  if (!maskEdits || !maskEdits[nome]) return maskEdits || {};
  const restantes = { ...maskEdits[nome] };
  for (const e of escopos) delete restantes[e];
  const copia = { ...maskEdits };
  if (Object.values(restantes).some((v) => v && Object.keys(v).length)) copia[nome] = restantes;
  else delete copia[nome];
  return copia;
}

// ``maskEdits`` com as edições de uma máscara passadas para outro nome.
function renomearEdicoes(maskEdits, antigo, novo) {
  if (!maskEdits || !maskEdits[antigo]) return maskEdits || {};
  const copia = { ...maskEdits, [novo]: maskEdits[antigo] };
  delete copia[antigo];
  return copia;
}

// Patch de ``state.refine`` sem o rascunho de UM tópico, no alvo em que a
// Etapa 08 acabou de gravar: os rótulos do Original (``mask`` nulo) ou o
// escopo ``topics`` da máscara. O rascunho é uma sobreposição ao gravado,
// e sem isso a volta à Etapa 07 mostraria o texto antigo por cima do novo
// e gravá-lo desfaria a edição. ``null`` quando não havia o que descartar.
function semRascunhoDoTopico(refine, mask, n) {
  const chave = String(n);
  if (!mask) {
    const labels = (refine && refine.labels) || {};
    if (!(chave in labels)) return null;
    const { [chave]: _descartado, ...resto } = labels;
    return { labels: resto };
  }
  const edicoes = edicoesDa(refine && refine.maskEdits, mask);
  if (!(chave in edicoes.topics)) return null;
  const { [chave]: _descartado, ...topics } = edicoes.topics;
  const semTopicos = semEdicoes(refine.maskEdits, mask, ["topics"]);
  if (!Object.keys(topics).length) return { maskEdits: semTopicos };
  const atuais = edicoesDa(semTopicos, mask);
  return { maskEdits: { ...semTopicos, [mask]: { ...atuais, topics } } };
}

// O gravado com as edições por cima, escopo a escopo.
function mesclar(salvo, edicoes) {
  return Object.fromEntries(
    ESCOPOS.map((e) => [e, { ...((salvo && salvo[e]) || {}), ...((edicoes && edicoes[e]) || {}) }]),
  );
}

// Quantas edições diferem do gravado. Apagar um campo que já estava
// vazio não conta.
function contarEdicoes(salvo, edicoes) {
  let n = 0;
  for (const e of ESCOPOS) {
    const base = (salvo && salvo[e]) || {};
    for (const [chave, valor] of Object.entries((edicoes && edicoes[e]) || {})) {
      if ((base[chave] || "").trim() !== (valor || "").trim()) n++;
    }
  }
  return n;
}

// Campos que a numeração nova invalidou, zerados. ``fusaoAplicada``
// preserva os rótulos pré-fusão: depois da fusão eles são chaveados pela
// numeração congelada no snapshot, que nenhum refit posterior mexe.
// Devolve o patch e se algo foi de fato descartado.
function descartarRascunhosDeTopico(refine, fusaoAplicada) {
  const edicoes = refine.maskEdits || {};
  const escopos = fusaoAplicada ? ["topics"] : ["topics", "pre_fusion"];
  let maskEdits = edicoes;
  for (const nome of Object.keys(edicoes)) maskEdits = semEdicoes(maskEdits, nome, escopos);
  const tinha = (v) => (Array.isArray(v) ? v.length > 0 : v && Object.keys(v).length > 0);
  const descartou =
    tinha(refine.labels) ||
    tinha(refine.excludeSelection) ||
    (refine.fusionGroups || []).some((g) => g.topics.length) ||
    (!fusaoAplicada && tinha(refine.preFusionLabels)) ||
    Object.keys(edicoes).some((nome) => escopos.some((e) => tinha(edicoes[nome][e])));
  const patch = {
    labels: {},
    excludeSelection: [],
    fusionGroups: [],
    fusionActiveGroup: 0,
    maskEdits,
  };
  if (!fusaoAplicada) patch.preFusionLabels = {};
  return { patch, descartou };
}

export {
  ESCOPOS,
  assinaturaDosTopicos,
  comEdicao,
  comEdicoes,
  contarEdicoes,
  descartarRascunhosDeTopico,
  edicoesDa,
  mesclar,
  renomearEdicoes,
  semEdicoes,
  semRascunhoDoTopico,
};
