// shortcuts.js — atalhos de teclado globais do app.
//
// Ctrl+F leva o foco ao campo de busca da tela (os campos marcados com
// ``data-find``), que busca no conjunto inteiro e não só no que está
// desenhado. Com mais de um na tela, vale o da área sob o cursor; repetir o
// atalho passa para o próximo. Sem campo, o atalho segue para o navegador
// (no Electron, não faz nada).
//
// Ctrl+Enter executa a etapa atual, o mesmo que o botão do rodapé.
//
// Enter, com o foco fora de qualquer controle, abre a configuração do que
// está na tela: o "configurar e gerar" de uma visualização ainda vazia ou
// o ⚙ de uma já desenhada (com mais de um, o da área sob o cursor). No
// popover que abre, Enter aplica.
//
// F1 com o foco num campo de formulário abre o balão de ajuda dele; fora
// de um campo, abre a wiki na página da etapa atual (quem escuta é o app,
// pelo evento ``HELP_EVENT``; sem ouvinte, a tecla segue para o navegador).
//
// Esc, quando ninguém mais o usou (camada aberta, menu, texto de busca,
// seleção), tira o foco do controle onde ele está. É o último degrau da
// escada do Esc. O degrau do texto de busca é ``limparComEsc``, que todo
// campo de busca usa no ``onKeyDown``.
//
// ↑ ↓ e Page Up/Down rolam a área sob o cursor (o leitor de textos, uma
// tabela longa), sem precisar clicar nela antes. Com o foco dentro dela,
// fica a rolagem nativa.
//
// Ctrl+← e Ctrl+→ passam para a etapa anterior ou a seguinte, entre as
// liberadas. Quem escuta é o assistente, pelo ``STEP_EVENT``. Num campo de
// texto ficam com o campo (pular palavra).
//
// Os atalhos só enxergam o que está na camada de cima: um campo ou botão
// coberto por um modal ou popover não conta. Assim nenhum deles age por
// baixo de um diálogo aberto, sem depender da classe de cada um.
//
// O Tab e as setas dentro dos formulários são de ``teclado_formularios.js``,
// instalado junto.

import { hasOpenLayer } from "./layers.js";
import { installTecladoFormularios } from "./teclado_formularios.js";

export const HELP_EVENT = "iatexto:help";
export const STEP_EVENT = "iatexto:etapa";
const RUN_BUTTON = ".rail-btn--run";
const CONFIG_TARGETS = ".config-trigger, [data-config]";
const CONTROLS = 'button, a[href], input, select, textarea, summary, [contenteditable="true"], [role="button"], [role="tab"], [role="separator"], [role="slider"], [role="option"]';
const TYPING = 'input, textarea, select, [contenteditable="true"], [role="separator"], [role="slider"]';
const SCROLL_KEYS = { ArrowUp: -1, ArrowDown: 1, PageUp: -1, PageDown: 1 };
const STEP_KEYS = { ArrowLeft: -1, ArrowRight: 1 };
const FIELD = ".field, .cfg-row";
const ARROW_STEP = 40;
const pointer = { x: -1, y: -1 };

// Verdadeiro se o elemento está visível e não coberto por outra camada.
function onTop(el) {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return !!hit && (hit === el || el.contains(hit));
}

// Campos de busca alcançáveis agora, na ordem do DOM.
function findFields() {
  return [...document.querySelectorAll("[data-find]")].filter((el) => !el.disabled && onTop(el));
}

// Profundidade do menor ancestral comum entre ``a`` e ``b``.
function sharedDepth(a, b) {
  let depth = 0;
  for (let node = a; node; node = node.parentElement) {
    if (node.contains(b)) {
      for (let up = node; up; up = up.parentElement) depth++;
      return depth;
    }
  }
  return depth;
}

// Campo da área sob o cursor: o que divide com ela o ancestral mais fundo.
function fieldNearPointer(fields) {
  const hovered = document.elementFromPoint(pointer.x, pointer.y);
  if (!hovered) return fields[0];
  return fields.reduce((best, el) => (sharedDepth(el, hovered) > sharedDepth(best, hovered) ? el : best));
}

// Ctrl+F: foco no campo de busca; repetido, no próximo. Um botão marcado
// (a lupa do trilho compacto) é clicado para abrir o campo. Falso sem campo.
function focusFind() {
  const fields = findFields();
  if (!fields.length) return false;
  const current = fields.indexOf(document.activeElement);
  const next = current >= 0 ? fields[(current + 1) % fields.length] : fieldNearPointer(fields);
  if (next.tagName !== "INPUT") openThenFocus(next);
  else {
    next.focus();
    next.select();
  }
  return true;
}

// Clica num gatilho marcado (botão que abre o painel da busca) e, quando o
// painel aparece, leva o foco ao campo de busca mais perto dele. O gatilho
// some ao abrir, por isso a referência é o pai. Se o próprio painel já
// pôs o foco num campo (o popover da lupa), fica como está.
function openThenFocus(trigger) {
  const scope = trigger.parentElement || document.body;
  trigger.click();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const fields = findFields().filter((el) => el.tagName === "INPUT");
    if (!fields.length || fields.includes(document.activeElement)) return;
    const near = fields.reduce((best, el) => (sharedDepth(el, scope) > sharedDepth(best, scope) ? el : best));
    near.focus();
    near.select();
  }));
}

// Ctrl+Enter: clica no botão de executar, se estiver livre e à vista.
// Durante uma execução o botão interrompe (``data-stop``), e o atalho de
// executar não pode fazer isso.
function runStep() {
  const button = document.querySelector(RUN_BUTTON);
  if (!button || button.disabled || button.dataset.stop || !onTop(button)) return false;
  button.click();
  return true;
}

// Enter: abre a configuração da visualização sob o cursor (ou a única).
// Falso com o foco num controle, que já tem o Enter para si.
function openConfig(target) {
  if (target?.closest?.(CONTROLS) || hasOpenLayer()) return false;
  const targets = [...document.querySelectorAll(CONFIG_TARGETS)].filter((el) => !el.disabled && onTop(el));
  if (!targets.length) return false;
  fieldNearPointer(targets).click();
  return true;
}

// F1 num campo: abre (ou fecha) o balão do título do campo focado.
// Falso fora de um campo, ou num campo sem balão.
function openFieldHelp() {
  const label = document.activeElement?.closest?.(FIELD)?.querySelector(".help-tip-label");
  if (!label) return false;
  label.click();
  return true;
}

// F1: o balão do campo focado ou, fora de um campo, a ajuda da tela;
// verdadeiro se alguém a abriu. Com camada aberta (um modal, a própria
// wiki) a ajuda da tela não abre.
function openHelp() {
  if (openFieldHelp()) return true;
  if (hasOpenLayer()) return false;
  return !window.dispatchEvent(new Event(HELP_EVENT, { cancelable: true }));
}

// Esc que sobrou: tira o foco do controle, se houver um focado.
function dropFocus() {
  const el = document.activeElement;
  if (hasOpenLayer() || !el || el === document.body) return false;
  el.blur();
  return true;
}

// Área com rolagem vertical própria sob o cursor, ou ``null``.
function scrollerNearPointer() {
  for (let el = document.elementFromPoint(pointer.x, pointer.y); el && el !== document.body; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1) return el;
  }
  return null;
}

// ↑ ↓ / Page Up/Down: rola a área sob o cursor. Falso quando a tecla é de
// um campo, quando não há área ou quando o foco já está nela.
function scrollUnderPointer(e) {
  const dir = SCROLL_KEYS[e.key];
  if (!dir || e.target?.closest?.(TYPING)) return false;
  const area = scrollerNearPointer();
  if (!area || area.contains(document.activeElement)) return false;
  const step = e.key.startsWith("Page") ? area.clientHeight * 0.9 : ARROW_STEP;
  area.scrollBy({ top: dir * step, behavior: e.repeat ? "auto" : "smooth" });
  return true;
}

// Ctrl+← / Ctrl+→: pede a etapa vizinha; verdadeiro se alguém trocou.
// Fica de fora com camada aberta e num campo de texto.
function switchStep(e) {
  if (hasOpenLayer() || e.target?.closest?.(TYPING)) return false;
  return !window.dispatchEvent(new CustomEvent(STEP_EVENT, { detail: STEP_KEYS[e.key], cancelable: true }));
}

// Teclas sem modificador: Enter, F1 e Esc.
function plainKey(e) {
  if (e.key === "Enter") return openConfig(e.target);
  if (e.key === "F1") return openHelp();
  if (e.key === "Escape") return dropFocus();
  return false;
}

// ``onKeyDown`` de um campo de busca: com texto digitado, Esc limpa o
// campo e para ali; vazio, segue a escada (fecha a camada, tira o foco).
// Barra a propagação além do ``preventDefault`` porque há ouvintes de Esc
// que não consultam ``defaultPrevented``.
export function limparComEsc(valor, limpar) {
  return (e) => {
    if (e.key !== "Escape" || !valor) return;
    e.preventDefault();
    e.stopPropagation();
    limpar();
  };
}

// Instala os atalhos uma vez, no início do app. Tecla já tratada por quem
// tem o foco (o Enter de um popover, por exemplo) não dispara nada aqui.
export function installShortcuts() {
  installTecladoFormularios();
  window.addEventListener("pointermove", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  }, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.shiftKey) return;
    if (!e.ctrlKey && !e.metaKey && scrollUnderPointer(e)) {
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    const handled = (e.ctrlKey || e.metaKey)
      ? (e.code === "KeyF" && focusFind()) || (e.key === "Enter" && runStep()) || (STEP_KEYS[e.key] && switchStep(e))
      : plainKey(e);
    if (handled) e.preventDefault();
  });
}
