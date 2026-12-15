// view_guard.js — a vista da rede sobrevive à troca de aba.
//
// As redes seguem montadas com ``display: none`` quando a aba sai de
// cena, e às vezes nascem assim (reabrir o projeto, trocar de tópico com
// a aba oculta). O vis mede o canvas com tamanho zero nesse estado: ao
// redesenhar, recentra a câmera para um canvas vazio, e o enquadramento
// inicial sai calculado para ele. Ao voltar, a rede aparecia arrastada
// para um canto ou fora de escala.
//
// Aqui a vista é anotada a cada desenho feito com a rede à vista. Quando o
// container reaparece, o primeiro desenho absorve a mudança de tamanho e
// só então a vista anotada volta; se a rede nunca foi vista (nasceu
// oculta), ela é enquadrada inteira.
import { ajustarCanvasAosPixels } from "./canvas_nitido.js";

// Liga a guarda; devolve a função que a solta, para o cleanup do efeito
// que monta a rede. Liga junto o buffer em pixels exatos da tela
// (``canvas_nitido.js``): as três redes passam por aqui. ``camera`` é a
// câmera salva com o layout: a rede que nasce oculta volta a ela, e não à
// rede inteira, quando aparece.
function guardarVista(network, container, camera = null) {
  if (!container || typeof ResizeObserver === "undefined") return () => {};
  const soltarNitidez = ajustarCanvasAosPixels(network);
  const visivel = () => container.offsetWidth > 0 && container.offsetHeight > 0;
  let vista = camera ? { position: { x: camera.x, y: camera.y }, scale: camera.scale } : null;
  let oculta = !visivel();
  const anotar = () => {
    if (!oculta && visivel()) vista = { position: network.getViewPosition(), scale: network.getScale() };
  };
  network.on("afterDrawing", anotar);
  const ro = new ResizeObserver(() => {
    if (!visivel()) {
      oculta = true;
      return;
    }
    if (!oculta) {
      network.redraw();
      return;
    }
    const alvo = vista;
    network.redraw();
    oculta = false;
    if (alvo) network.moveTo({ ...alvo, animation: false });
    else network.fit({ animation: false });
  });
  ro.observe(container);
  return () => {
    ro.disconnect();
    network.off("afterDrawing", anotar);
    soltarNitidez();
  };
}

export { guardarVista };
