// fontes_do_app.js — as famílias que o canvas e os gráficos nomeiam.
//
// No DOM as famílias vêm das variáveis de ``styles.css``. O canvas (redes
// do vis.js, nuvens, cartões das redes) e o Plotly recebem o nome da
// família em texto; os nomes ficam aqui, num lugar só. As fontes são as
// embutidas de ``fonts.css``.
//
// O canvas não espera a fonte: desenhado antes de ela carregar, sai com a
// de reserva e mede os rótulos com ela (o vis.js não refaz a medida). Por
// isso ``carregarFontesDoApp`` roda antes da primeira renderização: custa
// cerca de 20 ms, uma vez por sessão.

// Rótulos de redes e gráficos (Inter 700, com peso único).
export const FAMILIA_ROTULO = '"IATexto Rotulo"';
// Nuvens de palavras (Inter 600, com peso único).
export const FAMILIA_NUVEM = '"IATexto Nuvem"';
// Texto da interface e títulos (Inter). O corpus usa ``--serif``
// (IATexto Leitura) só no DOM; o canvas não o desenha.
export const FAMILIA_SANS = '"IATexto Sans"';
// Dados e números (JetBrains Mono, zero liso).
export const FAMILIA_MONO = '"IATexto Mono"';

// Faces que o canvas usa e que precisam estar prontas antes do desenho.
const FACES_DO_CANVAS = [
  `400 12px ${FAMILIA_ROTULO}`,
  `400 12px ${FAMILIA_NUVEM}`,
  `400 12px ${FAMILIA_SANS}`,
  `700 12px ${FAMILIA_SANS}`,
  `400 12px ${FAMILIA_MONO}`,
  `italic 400 12px ${FAMILIA_MONO}`,
];

// Espera as faces do canvas, com teto de ``limiteMs``: arquivo que não
// carrega não segura o app (o desenho sai na fonte de reserva).
export function carregarFontesDoApp(limiteMs = 3000) {
  if (typeof document === "undefined" || !document.fonts?.load) return Promise.resolve();
  const todas = Promise.all(FACES_DO_CANVAS.map((f) => document.fonts.load(f).catch(() => [])));
  return Promise.race([todas, new Promise((pronto) => setTimeout(pronto, limiteMs))]);
}
