// StepIcons.jsx — ícones SVG das 8 etapas do wizard.
//
// Todos usam currentColor para herdar a cor do elemento pai:
// var(--ink-3) no estado padrão e var(--accent) na etapa ativa.

import React from "react";
import { BrandMark } from "./orchestration/wizard_ui.jsx";

// Etapa 01 — Banco de Dados: cilindro clássico com duas prateleiras
function IconCorpus({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <ellipse cx="8" cy="4.5" rx="5.5" ry="2" />
      <line x1="2.5" y1="4.5" x2="2.5" y2="11.5" />
      <line x1="13.5" y1="4.5" x2="13.5" y2="11.5" />
      <path d="M2.5,11.5 Q8,14 13.5,11.5" />
      <path d="M2.5,8 Q8,10 13.5,8" />
    </svg>
  );
}

// Etapa 02 — Corpus Textual: pilha de documentos (frente com dobra de canto)
function IconUnit({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <rect x="4.5" y="3.5" width="9" height="11" rx="0.5" strokeWidth="1" strokeOpacity="0.4" />
      <path d="M2,1.5 H9.5 L11.5,3.5 V14 H2 Z" strokeWidth="1.4" />
      <path d="M9.5,1.5 V3.5 H11.5" strokeWidth="1.2" />
    </svg>
  );
}

// Etapa 03 — Pré-processamento: funil de filtro
function IconPreproc({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <path d="M2,2 H14 L9.5,7.5 V13.5 H6.5 V7.5 Z" />
    </svg>
  );
}

// Etapa 04 — Estatísticas Lexicais: gráfico de barras com eixos
function IconLexical({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"
      aria-hidden="true">
      <line x1="2" y1="14.5" x2="14.5" y2="14.5" />
      <line x1="2" y1="14.5" x2="2" y2="2" />
      <rect x="3.5" y="9" width="2.5" height="5.5" fill="currentColor" stroke="none" />
      <rect x="7" y="4" width="2.5" height="10.5" fill="currentColor" stroke="none" />
      <rect x="10.5" y="6.5" width="2.5" height="8" fill="currentColor" stroke="none" />
    </svg>
  );
}

// Etapa 05 — Representação Semântica: nuvem de pontos em espaço 2D (UMAP)
function IconEmbed({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeLinecap="round"
      aria-hidden="true">
      <line x1="1.5" y1="14.5" x2="1.5" y2="1.5" strokeWidth="0.8" />
      <line x1="1.5" y1="14.5" x2="14.5" y2="14.5" strokeWidth="0.8" />
      <circle cx="4"   cy="12"  r="1.2" fill="currentColor" stroke="none" />
      <circle cx="6"   cy="9"   r="1.2" fill="currentColor" stroke="none" />
      <circle cx="8"   cy="11"  r="1.2" fill="currentColor" stroke="none" />
      <circle cx="7"   cy="6"   r="1.2" fill="currentColor" stroke="none" />
      <circle cx="10"  cy="8"   r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12"  cy="4.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="13.5" cy="7" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

// Etapa 06 — Modelagem de Tópicos: três clusters de pontos diferenciados por opacidade
function IconTopics({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      stroke="none" aria-hidden="true">
      {/* Cluster A — opacidade plena, canto superior esquerdo */}
      <circle cx="2.5" cy="4.5" r="1.6" fill="currentColor" />
      <circle cx="5"   cy="6"   r="1.6" fill="currentColor" />
      <circle cx="3"   cy="8"   r="1.4" fill="currentColor" />
      {/* Cluster B — opacidade média, canto superior direito */}
      <circle cx="11"   cy="3.5" r="1.6" fill="currentColor" fillOpacity="0.52" />
      <circle cx="13.5" cy="5.5" r="1.6" fill="currentColor" fillOpacity="0.52" />
      <circle cx="11.5" cy="7.5" r="1.4" fill="currentColor" fillOpacity="0.52" />
      {/* Cluster C — opacidade baixa, região inferior */}
      <circle cx="7"    cy="13"  r="1.6" fill="currentColor" fillOpacity="0.25" />
      <circle cx="10"   cy="14"  r="1.6" fill="currentColor" fillOpacity="0.25" />
      <circle cx="12.5" cy="12"  r="1.4" fill="currentColor" fillOpacity="0.25" />
    </svg>
  );
}

// Etapa 07 — Refinamento: dendrograma horizontal de 5 folhas com linha de
// corte, que produz os três grupos à esquerda da linha.
//
// Os tons são SÓLIDOS, misturados a partir do ``currentColor`` em vez de
// aplicados como alfa: com transparência, as linhas clareavam umas às
// outras onde se cruzam e o conjunto ficava lavado. A mistura mantém o
// ícone adaptativo — herda o cinza no estado normal e o carmim no ativo.
//
// A hierarquia vem de duas pistas, não só do tom: os três clusters usam
// traço grosso numa rampa larga (100 / 76 / 54%), e as fusões que o corte
// descarta usam traço fino num tom único. Assim a parte direita recua sem
// precisar quase desaparecer.
const refineTone = (pct) => `color-mix(in srgb, currentColor ${pct}%, var(--surface))`;

const REFINE_CLUSTERS = [
  // tom + arestas de cada subárvore à esquerda do corte + posição das folhas
  { t: 100, edges: [[1.5, 2, 5.5, 2], [1.5, 5, 5.5, 5], [5.5, 2, 5.5, 5], [5.5, 3.5, 7.5, 3.5]], leaves: [2, 5] },
  { t: 76, edges: [[1.5, 8, 5.5, 8], [1.5, 11, 5.5, 11], [5.5, 8, 5.5, 11], [5.5, 9.5, 7.5, 9.5]], leaves: [8, 11] },
  { t: 54, edges: [[1.5, 13.5, 7.5, 13.5]], leaves: [13.5] },
];

const REFINE_MERGED = [
  [7.5, 3.5, 9.5, 3.5], [7.5, 9.5, 9.5, 9.5], [9.5, 3.5, 9.5, 9.5],
  [9.5, 6.5, 12.5, 6.5], [7.5, 13.5, 12.5, 13.5], [12.5, 6.5, 12.5, 13.5],
  [12.5, 10, 14.5, 10],
];

function IconRefine({ size = 14 }) {
  const merged = refineTone(40);
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      strokeLinecap="round" aria-hidden="true">
      <g style={{ stroke: merged }} strokeWidth="1.1">
        {REFINE_MERGED.map(([x1, y1, x2, y2], i) => (
          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
        ))}
        <circle cx="14.5" cy="10" r="1.3" style={{ fill: merged }} stroke="none" />
      </g>

      {REFINE_CLUSTERS.map(({ t, edges, leaves }, ci) => (
        <g key={ci} style={{ stroke: refineTone(t) }} strokeWidth="1.7">
          {edges.map(([x1, y1, x2, y2], i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
          ))}
          {leaves.map((cy) => (
            <circle key={cy} cx="1.5" cy={cy} r="1.1" style={{ fill: refineTone(t) }} stroke="none" />
          ))}
        </g>
      ))}

      <line x1="7.5" y1="0.8" x2="7.5" y2="15.2"
        style={{ stroke: refineTone(70) }} strokeWidth="1" strokeLinecap="butt"
        strokeDasharray="1.7 1.3" />
    </svg>
  );
}

// Etapa 08 — Resultados: a marca do app, chapada em currentColor
function IconResults({ size = 14 }) {
  return <BrandMark size={size} />;
}

const STEP_ICONS = {
  corpus:  IconCorpus,
  unit:    IconUnit,
  preproc: IconPreproc,
  lexical: IconLexical,
  embed:   IconEmbed,
  topics:  IconTopics,
  refine:  IconRefine,
  results: IconResults,
};

function StepIcon({ id, size = 14 }) {
  const Icon = STEP_ICONS[id];
  return Icon ? <Icon size={size} /> : null;
}

export { StepIcon };
