// icons.jsx — ícones de ação compartilhados (download, upload e ↻).
//
// Desenho fixo, cor do contexto (``currentColor``) e traço de 1,5 no
// quadro 16×16, como os demais ícones de traço. Todo export
// usa ``IconDownload`` e todo import usa ``IconUpload``: o par é o mesmo
// desenho com a seta invertida, para ler como uma coisa só.

import React from "react";

const TRACO = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "1.5",
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

// Quadro de um ícone de traço: 16×16, cor do contexto. Para os ícones
// próprios de uma tela que ficam na mesma fileira destes.
function IconeDeTraco({ size = 16, children }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" {...TRACO} aria-hidden="true">
      {children}
    </svg>
  );
}

// Bandeja aberta comum aos dois ícones.
function Bandeja() {
  return <path d="M13.7,10 v2.4 a1.3,1.3 0 0 1 -1.3,1.3 H3.6 a1.3,1.3 0 0 1 -1.3,-1.3 V10" />;
}

// Seta descendo para a bandeja: baixar, exportar.
function IconDownload({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" {...TRACO} aria-hidden="true">
      <Bandeja />
      <polyline points="4.9,6.7 8,9.8 11.1,6.7" />
      <line x1="8" y1="9.8" x2="8" y2="2.1" />
    </svg>
  );
}

// Seta saindo da bandeja: enviar, importar.
function IconUpload({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" {...TRACO} aria-hidden="true">
      <Bandeja />
      <polyline points="4.9,5.2 8,2.1 11.1,5.2" />
      <line x1="8" y1="2.1" x2="8" y2="9.8" />
    </svg>
  );
}

// Setas circulares: refazer uma etapa e, girando, trabalho em andamento
// (etapa executando, arquivo sendo gerado). A rotação vem do CSS.
function IconRefresh({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" {...TRACO} aria-hidden="true">
      <path d="M14,8 A6,6 0 1 1 8,2 C9.68,2 11.29,2.67 12.49,3.83 L14,5.33" />
      <path d="M14,2 V5.33 H10.67" />
    </svg>
  );
}

export { IconDownload, IconRefresh, IconUpload, IconeDeTraco };
