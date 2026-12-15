// canvas_nitido.js — buffer do canvas da rede em pixels exatos da tela.
//
// O vis dimensiona o buffer como ``round(clientWidth × devicePixelRatio)``.
// Com DPR fracionário (zoom da interface em 110%, escala do Windows), o
// ``clientWidth`` já chega arredondado em px de CSS e a conta erra por um
// pixel de tela: a 110%, buffer de 598 px para um canvas de 599. O
// navegador estica o buffer para cobrir a diferença e a rede inteira sai
// borrada.
//
// O Chromium informa o tamanho exato (``devicePixelContentBoxSize``). Em
// vez de reescrever ``canvas.width`` depois do vis, o que o faria reescalar
// a câmera a cada ``redraw`` e o zoom derivaria, o ``clientWidth`` e o
// ``clientHeight`` do próprio elemento passam a devolver o tamanho exato
// em px de CSS (fracionário). Assim buffer, câmera e limpeza saem da mesma
// conta do vis, só que certa.

const NATIVO = {
  clientWidth: Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth"),
  clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"),
};

// Liga o ajuste ao canvas da rede; devolve a função que o solta.
function ajustarCanvasAosPixels(network) {
  const el = network?.canvas?.frame?.canvas;
  if (!el || typeof ResizeObserver === "undefined" || !NATIVO.clientWidth?.get) return () => {};
  let exato = null;
  const medida = (prop, eixo) => ({
    configurable: true,
    get() {
      const dpr = window.devicePixelRatio || 1;
      return exato ? exato[eixo] / dpr : NATIVO[prop].get.call(el);
    },
  });
  Object.defineProperty(el, "clientWidth", medida("clientWidth", "w"));
  Object.defineProperty(el, "clientHeight", medida("clientHeight", "h"));
  const ro = new ResizeObserver(([entrada]) => {
    const caixa = entrada.devicePixelContentBoxSize?.[0];
    const novo = caixa?.inlineSize && caixa?.blockSize ? { w: caixa.inlineSize, h: caixa.blockSize } : null;
    if (novo?.w === exato?.w && novo?.h === exato?.h) return;
    exato = novo;
    if (exato) network.redraw();
  });
  try {
    ro.observe(el, { box: "device-pixel-content-box" });
  } catch {
    delete el.clientWidth;
    delete el.clientHeight;
    return () => {};
  }
  return () => {
    ro.disconnect();
    delete el.clientWidth;
    delete el.clientHeight;
  };
}

export { ajustarCanvasAosPixels };
