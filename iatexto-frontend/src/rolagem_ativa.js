// rolagem_ativa.js — a barra de rolagem que escurece é só a da área sob o
// cursor.
//
// Em CSS puro (``*:hover``) o :hover vale para o elemento e para todos os
// ancestrais, então passar o cursor numa lista escurecia também a barra do
// painel em volta; e o Chromium nem sempre repintava o polegar dos
// ``::-webkit-scrollbar`` ao mudar o :hover. Aqui um ouvinte marca com
// ``data-rolagem-ativa`` apenas o rolável mais interno sob o cursor, e o
// CSS escurece a ``scrollbar-color`` só dele.

const ATRIBUTO = "data-rolagem-ativa";
const ROLA = /(auto|scroll|overlay)/;

// Se o elemento rola de fato agora: overflow que permite rolagem e
// conteúdo maior que a caixa, em qualquer eixo.
function rolavel(el) {
  const estilo = getComputedStyle(el);
  const vertical = ROLA.test(estilo.overflowY) && el.scrollHeight > el.clientHeight;
  const horizontal = ROLA.test(estilo.overflowX) && el.scrollWidth > el.clientWidth;
  return vertical || horizontal;
}

// O rolável mais interno que contém ``alvo``, ou null.
function rolavelSobOCursor(alvo) {
  for (let el = alvo; el && el.nodeType === 1; el = el.parentElement) {
    if (rolavel(el)) return el;
  }
  return null;
}

// Liga o ouvinte uma vez, no início do app. Reavalia ao entrar num
// elemento e a cada giro da roda (o conteúdo pode ter passado a rolar
// depois que o cursor entrou), e apaga a marca quando o cursor sai da
// janela.
function installActiveScrollbar(doc = document) {
  let atual = null;
  const marcar = (el) => {
    if (el === atual) return;
    if (atual) atual.removeAttribute(ATRIBUTO);
    atual = el;
    if (el) el.setAttribute(ATRIBUTO, "");
  };
  const reavaliar = (e) => marcar(rolavelSobOCursor(e.target));
  doc.addEventListener("pointerover", reavaliar, { passive: true });
  doc.addEventListener("wheel", reavaliar, { passive: true });
  doc.documentElement.addEventListener("pointerleave", () => marcar(null));
}

export { installActiveScrollbar, rolavelSobOCursor };
