// filtros_armazem.js — onde os filtros de visualização das redes moram.
//
// No app, no ``localStorage``, uma chave por rede e por projeto, sempre
// terminada em ``.<projectId>`` (as chaves em si são de ``filters.jsx``).
// No viewer exportado, numa memória da sessão semeada com os filtros que
// estavam na tela na exportação: o ``localStorage`` de ``file://`` é um só
// para todos os pacotes abertos na máquina, e o filtro de um pacote
// vazaria para a rede de mesmo nome de outro.
//
// Módulo sem React, para que ``api.js`` junte os filtros ao pedido do
// pacote sem importar o painel de filtros.

const PREFIXOS_DE_FILTRO = ["iatexto.netfiltros.", "iatexto.netcompartilhar."];

let memoriaDaSessao = null;

// Liga a memória da sessão com os filtros do pacote, ``{chave sem o id do
// projeto: valor}``, para o projeto ``projectId``.
function definirFiltrosDaSessao(filtros, projectId) {
  memoriaDaSessao = new Map(
    Object.entries(filtros || {}).map(([chave, valor]) => [`${chave}.${projectId}`, valor]),
  );
}

// Os filtros das redes de um projeto, ``{chave sem o id do projeto:
// valor}``, para irem no pacote de resultados.
function filtrosParaExportar(projectId) {
  const sufixo = `.${projectId}`;
  const filtros = {};
  try {
    Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
      .filter((c) => c && c.endsWith(sufixo) && PREFIXOS_DE_FILTRO.some((p) => c.startsWith(p)))
      .forEach((c) => { filtros[c.slice(0, -sufixo.length)] = localStorage.getItem(c); });
  } catch {
    // Storage indisponível: o pacote sai sem filtros, como antes.
  }
  return filtros;
}

// Valor guardado numa chave, ou ``null``. Pode lançar, como o
// ``localStorage``.
function lerItem(chave) {
  if (memoriaDaSessao) return memoriaDaSessao.get(chave) ?? null;
  return localStorage.getItem(chave);
}

// Grava o texto numa chave. Pode lançar, como o ``localStorage``.
function gravarItem(chave, texto) {
  if (memoriaDaSessao) {
    memoriaDaSessao.set(chave, texto);
    return;
  }
  localStorage.setItem(chave, texto);
}

export { definirFiltrosDaSessao, filtrosParaExportar, gravarItem, lerItem };
