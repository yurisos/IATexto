// layers.js — pilha das camadas abertas (modais, popovers, wiki).
//
// O Esc é de quem está em cima: cada camada se registra ao montar, e um
// único ouvinte fecha só a do topo. Antes cada modal escutava o Esc por
// conta própria, e duas camadas empilhadas (a confirmação sobre o editor)
// fechavam juntas. Tecla já tratada por quem tem o foco (o Esc que cancela
// a edição de um número) não fecha nada.
//
// Ao sair, a camada devolve o foco a quem estava com ele quando ela abriu
// (o botão que abriu o modal), a menos que o foco já tenha ido para outro
// lugar.

import { useEffect, useRef } from "react";

const stack = [];

// Fecha a camada do topo no Esc.
function onKeyDown(e) {
  if (e.key !== "Escape" || e.defaultPrevented || !stack.length) return;
  e.preventDefault();
  stack[stack.length - 1].current.onClose();
}

// Verdadeiro com alguma camada aberta: os atalhos da tela por baixo ficam
// quietos.
export function hasOpenLayer() {
  return stack.length > 0;
}

// Registra a camada enquanto ``open``; ``restoreFocus: false`` para quem
// já cuida do próprio foco (o popover devolve ao gatilho).
export function useLayer(onClose, { open = true, restoreFocus = true } = {}) {
  const entry = useRef(null);
  entry.current = { onClose };
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    if (!stack.length) window.addEventListener("keydown", onKeyDown);
    stack.push(entry);
    return () => {
      stack.splice(stack.indexOf(entry), 1);
      if (!stack.length) window.removeEventListener("keydown", onKeyDown);
      const lost = !document.activeElement || document.activeElement === document.body;
      if (restoreFocus && lost && opener && opener !== document.body && document.body.contains(opener)) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open, restoreFocus]);
}
