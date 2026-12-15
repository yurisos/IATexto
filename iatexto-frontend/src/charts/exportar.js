// exportar.js — exportação PNG/SVG dos gráficos Plotly a partir de uma
// CÓPIA da figura, não do gráfico vivo. A cópia:
// - volta os pontos ``scattergl`` para ``scatter``: na tela o WebGL deixa
//   o zoom fluido, mas no arquivo o ponto WebGL viraria imagem; em SVG
//   puro ele sai vetorial (e nítido no PNG ampliado);
// - recebe as caixinhas de tópico e os rótulos de palavras como estão na
//   tela, nas camadas próprias (src/charts/caixas_na_tela.js e
//   src/charts/rotulos_na_tela.js), e não no layout: as caixinhas ficam
//   escondidas do Plotly, e as deslocadas viram anotação com seta;
// - leva a câmera atual do 3D, que a roda do mouse não grava no layout;
// - fixa largura e altura no tamanho em que o gráfico está na tela: é
//   para esse tamanho que os rótulos foram escolhidos;
// - pede o miolo WebGL do 3D em 4×, o teto do ``plotGlPixelRatio``.
//
// O PNG sai com a densidade de exportação gravada (``exports/png_dpi.js``).
// PNG e SVG saem do SVG do Plotly com as fontes do app embutidas
// (``exports/fontes_embutidas.js``): o ``toImage`` em PNG pinta o SVG como
// imagem, e imagem não enxerga as ``@font-face`` da página; o texto cairia
// numa fonte do sistema.

import { baixarBlob, nomeDeArquivo } from "../exports/arquivos.js";
import { svgComFontes } from "../exports/fontes_embutidas.js";
import { pngDoSvg } from "../exports/png_do_svg.js";
import { tamanhoImpresso } from "../exports/tamanho_impresso.js";

const PIXEL_RATIO_GL_EXPORTACAO = 4;
// O PNG vai de 4× a 8× o tamanho da tela: a escala sobe até o lado maior
// chegar a ``PNG_LADO_ALVO`` (cerca de 25 cm a 600 dpi). Um gráfico largo
// já passa do alvo em 4×; um estreito ganha os pixels que faltam para ser
// impresso na largura de uma página. Acima disso o arquivo só cresce.
const PNG_ESCALA_MIN = 4;
const PNG_ESCALA_MAX = 8;
const PNG_LADO_ALVO = 6000;
const CANVAS_MAX_LADO = 16384;

// Câmera da cena como está agora, ou null fora do 3D.
function cameraAtual(gd) {
  const cena = gd._fullLayout?.scene?._scene;
  return typeof cena?.getCamera === "function" ? cena.getCamera() : null;
}

// Anotações do arquivo: as caixinhas (da camada, ou as do layout, já
// visíveis) e depois os rótulos de palavras.
function anotacoesParaExportar(gd, atuais) {
  const caixas = typeof gd.__caixasParaExportar === "function"
    ? gd.__caixasParaExportar()
    : atuais.map((a) => (a.visible === false ? { ...a, visible: true } : a));
  const rotulos = typeof gd.__rotulosParaExportar === "function" ? gd.__rotulosParaExportar() : [];
  return [...caixas, ...rotulos];
}

// Trace da cópia: ``scattergl`` volta a ``scatter``; o resto passa igual.
function traceParaExportar(trace) {
  return trace.type === "scattergl" ? { ...trace, type: "scatter" } : { ...trace };
}

// Figura ({ data, layout, config }) que vai para o arquivo, montada do
// gráfico ``gd`` como ele está na tela.
export function figuraParaExportar(gd) {
  const layout = { ...gd.layout, width: gd._fullLayout?.width ?? gd.layout?.width, height: gd._fullLayout?.height ?? gd.layout?.height };
  if (layout.scene) {
    const camera = cameraAtual(gd);
    layout.scene = { ...layout.scene, annotations: anotacoesParaExportar(gd, layout.scene.annotations || []), ...(camera ? { camera } : {}) };
  } else {
    layout.annotations = anotacoesParaExportar(gd, layout.annotations || []);
  }
  return {
    data: (gd.data || []).map(traceParaExportar),
    layout,
    config: { plotGlPixelRatio: PIXEL_RATIO_GL_EXPORTACAO },
  };
}

// Fator do PNG, dado o tamanho do gráfico na tela: de ``PNG_ESCALA_MIN`` a
// ``PNG_ESCALA_MAX``, pelo ``PNG_LADO_ALVO``, reduzido quando o lado
// passaria de ``CANVAS_MAX_LADO``. Acima desse teto o Chrome (e o Electron
// junto) devolve um bitmap vazio em vez de erro, e o download
// "funcionaria" com um PNG em branco. No 3D o teto é 4×: o miolo WebGL é
// pintado em 4× (``plotGlPixelRatio``), e ampliar mais só o esticaria.
export function escalaDoPng(width, height, { com3d = false } = {}) {
  const lado = Math.max(width || 0, height || 0);
  const teto = com3d ? PNG_ESCALA_MIN : PNG_ESCALA_MAX;
  if (!lado) return PNG_ESCALA_MIN;
  const pelaMeta = Math.min(teto, Math.max(PNG_ESCALA_MIN, Math.ceil(PNG_LADO_ALVO / lado)));
  return Math.max(1, Math.min(pelaMeta, Math.floor(CANVAS_MAX_LADO / lado)));
}

// Escala do PNG da figura de exportação.
function escalaDaFigura(figura) {
  const { width, height } = figura.layout;
  return escalaDoPng(width, height, { com3d: Boolean(figura.layout.scene) });
}

// "5.120 × 3.200 px · ≈ 21,7 × 13,5 cm a 600 dpi" do PNG do gráfico ``gd``,
// para o menu de download.
export function tamanhoDoPng(gd) {
  const figura = figuraParaExportar(gd);
  const { width, height } = figura.layout;
  if (!width || !height) return "";
  const escala = escalaDaFigura(figura);
  return tamanhoImpresso(width * escala, height * escala);
}

// Data URL de um Blob.
function dataUrlDe(blob) {
  return new Promise((pronto, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => pronto(leitor.result);
    leitor.onerror = () => falha(leitor.error);
    leitor.readAsDataURL(blob);
  });
}

// O SVG (texto) da figura, com as fontes do app embutidas.
async function svgDaFigura(Plotly, figura) {
  const { width, height } = figura.layout;
  const svg = await Plotly.toImage(figura, { format: "svg", width, height, scale: 1, imageDataOnly: true });
  return svgComFontes(svg);
}

// O PNG da figura como Blob, com a densidade de exportação.
async function pngDaFigura(Plotly, figura) {
  const { width, height } = figura.layout;
  return pngDoSvg(await svgDaFigura(Plotly, figura), width, height, escalaDaFigura(figura));
}

// Data URL da imagem do gráfico ``gd`` em ``format``, com o tamanho e a
// escala de ``exportarFigura``, sem baixar (o "Tudo .zip" da curva).
export async function imagemDaFigura(Plotly, gd, format) {
  const figura = figuraParaExportar(gd);
  if (format === "png") return dataUrlDe(await pngDaFigura(Plotly, figura));
  return `data:image/svg+xml,${encodeURIComponent(await svgDaFigura(Plotly, figura))}`;
}

// Baixa o gráfico como ``format`` ("png" ou "svg"), no tamanho em que está
// na tela; o PNG sai na escala de ``escalaDoPng`` e com a densidade de
// exportação (o SVG não tem resolução). ``vista`` é o código da vista no
// nome do arquivo; o nome inteiro (projeto e hora) é montado aqui, na
// hora do clique.
export async function exportarFigura(Plotly, gd, { format, vista }) {
  const figura = figuraParaExportar(gd);
  if (format === "png") {
    baixarBlob(await pngDaFigura(Plotly, figura), nomeDeArquivo({ vista, ext: "png" }));
    return;
  }
  const svg = await svgDaFigura(Plotly, figura);
  baixarBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), nomeDeArquivo({ vista, ext: "svg" }));
}
