// ui_prefs.js — preferências de tela que são do app, não do projeto.
//
// Escala: quem manda é o Electron (``app-config.json``); aqui ela só é
// espelhada em ``--ui-zoom`` para o CSS que precisa compensar elementos
// nativos que não seguem o zoom (os botões da barra de título).
//
// Layout: larguras de colunas e painéis vivem no localStorage. Restaurar
// apaga essas chaves e avisa quem está montado pelo evento
// ``LAYOUT_RESET_EVENT``, para a troca valer na hora.

const LAYOUT_PREFIX = "iatexto.split.";
const LAYOUT_KEYS = ["iatexto.wizard.sideCollapsed"];
export const LAYOUT_RESET_EVENT = "iatexto:layout-reset";

// Espelha a escala do Electron em ``--ui-zoom`` no <html>; fora dele, nada.
export function followUiZoom() {
  const bridge = typeof window !== "undefined" ? window.iatexto : null;
  if (!bridge?.getUiZoom) return;
  const apply = (zoom) => document.documentElement.style.setProperty("--ui-zoom", String(zoom));
  bridge.getUiZoom().then((r) => apply(r.zoom)).catch(() => {});
  bridge.onUiZoom?.(apply);
}

// Chaves de layout gravadas no localStorage.
function layoutKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.startsWith(LAYOUT_PREFIX) || LAYOUT_KEYS.includes(key))) keys.push(key);
  }
  return keys;
}

// Apaga as chaves de layout; falso se o localStorage estiver bloqueado.
function clearLayoutKeys() {
  try {
    layoutKeys().forEach((key) => localStorage.removeItem(key));
    return true;
  } catch {
    return false;
  }
}

// Volta divisores e painéis ao padrão; a escala fica como está. Mesmo
// sem localStorage, o evento ainda reabre os painéis montados.
export function resetLayout() {
  clearLayoutKeys();
  window.dispatchEvent(new Event(LAYOUT_RESET_EVENT));
}
