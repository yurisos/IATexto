// teclado_formularios.js — teclado nos formulários de configuração.
//
// O Tab para uma vez por parâmetro. Ficam de fora as opções de um grupo
// (``.segmented``) que não são a marcada e o que leva ``data-tab-skip``
// (o "redefinir" das seções, o Cancelar dos menus, que o Esc já faz). Os
// títulos com balão saem pelo ``tabIndex`` do próprio ``HelpTip``. Dentro
// de um modal ou balão o Tab circula sem sair dele.
//
// Setas: num grupo de opções trocam a opção marcada; numa caixa de seleção
// ou num interruptor, qualquer seta marca ou desmarca, como o espaço.
//
// Num trilho de slider, digitar um algarismo abre a edição do número ao
// lado já com ele, sem precisar clicar no número.
//
// O ouvinte fica na captura da janela: decide antes dos atalhos globais
// (``shortcuts.js``) e dos ouvintes das telas, que respeitam o
// ``defaultPrevented``.

const TABBABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable="true"]';
const LAYER = '.popover, [role="dialog"]';
const OPTION = ".segmented > button";
const TOGGLES = 'input[type="checkbox"], [role="switch"]';
const ARROWS = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
const SELECTS_ON_TAB = new Set(["text", "number", "search", "email", "url", ""]);

// Verdadeiro se o Tab não deve parar em ``el``: pulado de propósito, ou
// opção não marcada de um grupo que tem uma marcada.
export function foraDoTab(el) {
  if (el.closest("[data-tab-skip]")) return true;
  if (!el.matches(OPTION) || el.classList.contains("active")) return false;
  return !!el.parentElement.querySelector(":scope > button.active:not(:disabled)");
}

// Verdadeiro se ``el`` recebe foco pelo Tab do navegador: habilitado, sem
// ``tabIndex`` negativo e desenhado.
function alcancavel(el) {
  if (el.disabled || el.tabIndex < 0 || el.closest("[inert]")) return false;
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
}

// Índice, em ``items``, de onde o Tab natural iria a partir de ``from``.
// Fora da lista (o corpo, um elemento pulado), vale a posição no documento.
function proximoNatural(items, from, dir) {
  const at = items.indexOf(from);
  if (at >= 0) return at + dir;
  if (!from || from === document.body) return dir > 0 ? 0 : items.length - 1;
  const depois = items.findIndex((el) => from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  if (dir > 0) return depois < 0 ? items.length : depois;
  return (depois < 0 ? items.length : depois) - 1;
}

// Primeira parada válida a partir de ``start`` na direção ``dir``. Com
// ``circular``, passa da ponta para o outro lado; sem, devolve ``null``.
function proximaParada(items, start, dir, circular) {
  const n = items.length;
  for (let k = 0; k < n; k++) {
    const bruto = start + dir * k;
    const i = circular ? ((bruto % n) + n) % n : bruto;
    if (i < 0 || i >= n) return null;
    if (!foraDoTab(items[i])) return items[i];
  }
  return null;
}

// Foco no campo, com o texto selecionado como o Tab do navegador faz.
function focar(el) {
  el.focus();
  if (el.tagName === "INPUT" && SELECTS_ON_TAB.has(el.type)) el.select?.();
}

// Tab: só intervém quando a parada natural é pulada, ou na ponta de uma
// camada (que o Tab não deixa). Verdadeiro se moveu o foco.
function tab(e) {
  const from = document.activeElement;
  const camada = from?.closest?.(LAYER) ?? null;
  const items = [...(camada || document.body).querySelectorAll(TABBABLE)].filter(alcancavel);
  if (!items.length) return false;
  const dir = e.shiftKey ? -1 : 1;
  const start = proximoNatural(items, from, dir);
  const natural = items[start];
  if (natural ? !foraDoTab(natural) : !camada) return false;
  const alvo = proximaParada(items, start, dir, !!camada);
  if (!alvo) return false;
  focar(alvo);
  return true;
}

// Seta numa opção de grupo: marca a vizinha e leva o foco a ela. Na ponta
// fica onde está, sem deixar a seta rolar a tela.
function setaNaOpcao(el, dir) {
  const opcoes = [...el.parentElement.children].filter((b) => b.tagName === "BUTTON" && !b.disabled);
  const vizinha = opcoes[opcoes.indexOf(el) + dir];
  if (vizinha) {
    vizinha.click();
    vizinha.focus();
  }
  return true;
}

// Seta: troca a opção do grupo ou marca/desmarca a caixa focada.
function seta(e) {
  const el = e.target;
  if (!el?.matches) return false;
  if (el.matches(TOGGLES)) {
    if (!el.disabled) el.click();
    return true;
  }
  if (el.matches(OPTION)) return setaNaOpcao(el, ARROWS[e.key]);
  return false;
}

// Algarismo num trilho de slider: abre a edição do número vizinho com o
// algarismo no lugar do valor. Ele vai no ``data-semente`` do número, que
// o ``EditableNumber`` lê ao abrir: o campo só nasce depois, num efeito.
function algarismoNoTrilho(e) {
  const trilho = e.target;
  if (!/^[0-9]$/.test(e.key) || !trilho?.matches?.("input.app-slider")) return false;
  const numero = trilho.parentElement?.querySelector(":scope > .val-editable");
  if (!numero) return false;
  numero.dataset.semente = e.key;
  numero.click();
  return true;
}

// Instala o ouvinte uma vez, no início do app.
export function installTecladoFormularios() {
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    let tratado = false;
    if (e.key === "Tab") tratado = tab(e);
    else if (!e.shiftKey && ARROWS[e.key]) tratado = seta(e);
    else if (!e.shiftKey) tratado = algarismoNoTrilho(e);
    if (tratado) e.preventDefault();
  }, true);
}
