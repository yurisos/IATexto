// fonte_emoji.js — a fonte de emoji do app.
//
// A Noto Color Emoji (versão vetorial COLRv1) vai embarcada e é declarada
// em ``fonts.css`` com ``unicode-range`` só de emoji: entra no fim das
// pilhas de fonte e nunca troca o desenho das letras. A do Windows (Segoe
// UI Emoji) não tem bandeiras de país, e a silhueta que o servidor reserva
// na nuvem é medida com a mesma arte.
//
// No DOM basta a família nas variáveis ``--sans``/``--mono``/``--serif``. O
// canvas (vis, nuvem), o Plotly e as camadas SVG dos rótulos só usam as
// famílias que nomeiam, então recebem a face por ``comEmoji``.

const FAMILIA_EMOJI = '"IATexto Emoji"';
const GENERICAS = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|emoji|math|ui-[a-z-]+)$/i;

// A lista de famílias com a de emoji no fim, antes da genérica final (a
// genérica já resolve para uma fonte do sistema). Idempotente.
function comEmoji(face) {
  if (!face) return FAMILIA_EMOJI;
  if (face.includes("IATexto Emoji")) return face;
  const partes = face.split(",").map((p) => p.trim()).filter(Boolean);
  const ultima = partes[partes.length - 1] || "";
  if (partes.length > 1 && GENERICAS.test(ultima.replace(/["']/g, ""))) {
    partes.splice(partes.length - 1, 0, FAMILIA_EMOJI);
    return partes.join(", ");
  }
  return `${face}, ${FAMILIA_EMOJI}`;
}

export { FAMILIA_EMOJI, comEmoji };
