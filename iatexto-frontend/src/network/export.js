// export.js — exportação das redes vis.js como PNG em alta resolução.
//
// A ampliação é feita elevando o ``pixelRatio`` do canvas, não o seu
// tamanho em CSS. A diferença importa: o renderizador aplica
// ``setTransform(pixelRatio…)`` e só então ``scale(view.scale)``, de modo
// que subir o pixelRatio multiplica todo o desenho em pixels de
// dispositivo sem mexer no zoom da câmera. Ampliar via ``setSize`` faria o
// vis reescalar a câmera junto (``_setCameraState``), e aí os limiares de
// rótulo — que comparam ``fontSize × view.scale`` com
// ``scaling.label.maxVisible`` — passam a valer sobre um zoom que não é o
// da tela, e os rótulos somem da imagem. Pelo pixelRatio a exportação é,
// por construção, a mesma imagem da tela com mais pixels.

import { baixarBlob } from "../exports/arquivos.js";
import { pngDeDataUrlComDpi } from "../exports/png_dpi.js";
import { tamanhoImpresso } from "../exports/tamanho_impresso.js";
import i18n from "../i18n/index.js";

// Tetos de canvas com margem: a área é o limite que morde primeiro (~268
// Mpx no Chromium, que é o motor do Electron); o lado fica no menor teto
// entre os navegadores que rodam o app em dev (32767 no Firefox, 65535 no
// Chromium), e na prática nunca é o limite ativo.
const MAX_CANVAS_AREA = 250e6;
const MAX_CANVAS_SIDE = 32767;

// Fatores oferecidos na escolha de resolução. O efetivo pode ser menor,
// quando o pedido não cabe nos tetos acima.
const EXPORT_SCALES = [1, 2, 5, 10, 20, 40, 100];
const DEFAULT_EXPORT_SCALE = 20;

// Densidade que o vis já usa para desenhar; é por ela que o fator pedido é
// multiplicado, então entra no cálculo dos tetos.
function basePixelRatio(network) {
  const ratio = network?.canvas?.pixelRatio;
  if (ratio > 0) return ratio;
  return (typeof window !== "undefined" && window.devicePixelRatio) || 1;
}

// Tamanho em CSS do canvas de fato — não o do container, que ainda inclui
// o painel lateral de física quando ele está aberto.
function canvasCssSize(network) {
  const canvas = network?.canvas?.frame?.canvas;
  if (!canvas) return null;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  return width && height ? { width, height } : null;
}

// Redesenha sem passar pelo ``redraw()`` público: ele emite ``setSize``
// antes de desenhar, e ``Canvas.setSize`` reexecuta ``_setPixelRatio()``,
// devolvendo a densidade ao valor da tela — a ampliação seria desfeita
// justamente no desenho que deveria aplicá-la.
function redrawKeepingRatio(network) {
  const renderer = network?.renderer;
  if (typeof renderer?._redraw === "function") renderer._redraw();
  else network.redraw();
}

// Maior fator de ampliação que ainda cabe nos tetos do navegador.
function safeExportScale(width, height, desired, ratio = 1) {
  if (!width || !height) return 1;
  const bySide = MAX_CANVAS_SIDE / (Math.max(width, height) * ratio);
  const byArea = Math.sqrt(MAX_CANVAS_AREA / (width * height * ratio * ratio));
  return Math.max(1, Math.min(desired, Math.floor(Math.min(bySide, byArea))));
}

// Dimensões em pixels da imagem que será gerada, já com o fator efetivo.
// Deve ser chamada depois do layout (num efeito, não durante o render):
// com o painel de física aberto o canvas encolhe, e medir cedo demais
// devolve a largura anterior. Recebe ``network`` dos chamadores React já
// existentes, então a tradução vem direto do ``i18n`` do módulo — e o
// separador de milhar segue o idioma corrente da UI.
function describeExportSize(network, desired) {
  const size = canvasCssSize(network);
  if (!size) return "";
  const ratio = basePixelRatio(network);
  const factor = safeExportScale(size.width, size.height, desired, ratio);
  const limite = factor < desired ? ` · ${i18n.t("netui:export.limitedByBrowser")}` : "";
  return `${tamanhoImpresso(size.width * factor * ratio, size.height * factor * ratio)}${limite}`;
}

// Baixa a rede como PNG sobre fundo branco. ``overlay`` recebe
// ``(ctx, densidade)`` para desenhar cartões por cima na mesma escala do
// desenho — que pode ser menor que a pedida, se o navegador não comportar.
// ``enquadrarTudo`` exporta a rede inteira em vez do recorte na tela,
// devolvendo a câmera ao fim: o enquadramento é escolha da exportação, não
// uma navegação que o usuário pediu.
function exportNetworkPng(
  network,
  { filename, scale = DEFAULT_EXPORT_SCALE, overlay, enquadrarTudo = false } = {}
) {
  const canvasObj = network?.canvas;
  const canvas = canvasObj?.frame?.canvas;
  const size = canvasCssSize(network);
  if (!canvas || !size) return;

  const vista = enquadrarTudo
    ? { position: network.getViewPosition(), scale: network.getScale() }
    : null;
  if (vista) network.fit({ animation: false });

  const baseRatio = basePixelRatio(network);
  const factor = safeExportScale(size.width, size.height, scale, baseRatio);
  const prevRatio = canvasObj.pixelRatio;
  const prevWidth = canvas.width;
  const prevHeight = canvas.height;

  try {
    canvasObj.pixelRatio = baseRatio * factor;
    canvas.width = Math.round(size.width * canvasObj.pixelRatio);
    canvas.height = Math.round(size.height * canvasObj.pixelRatio);
    redrawKeepingRatio(network);

    const tmp = document.createElement("canvas");
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const ctx = tmp.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, tmp.width, tmp.height);
    ctx.drawImage(canvas, 0, 0);
    overlay?.(ctx, canvasObj.pixelRatio);

    pngDeDataUrlComDpi(tmp.toDataURL("image/png", 1.0)).then((blob) => baixarBlob(blob, filename));
  } finally {
    // A ordem importa: repondo densidade e dimensões antes do redraw, o
    // ``setSize`` que ele dispara não vê mudança de tamanho e portanto não
    // reescala a câmera — o zoom do usuário fica como estava.
    canvasObj.pixelRatio = prevRatio;
    canvas.width = prevWidth;
    canvas.height = prevHeight;
    network.redraw();
    if (vista) network.moveTo({ position: vista.position, scale: vista.scale });
  }
}

export {
  DEFAULT_EXPORT_SCALE,
  EXPORT_SCALES,
  describeExportSize,
  exportNetworkPng,
  safeExportScale,
};
