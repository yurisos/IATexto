// exports/imagem_svg.js — o grupo "Imagem" do menu de download para os
// gráficos desenhados em SVG pelo próprio app (histogramas das Etapas 02 e
// 07, dendrograma de corte).
//
// O SVG da tela usa variáveis CSS (``var(--ink-3)``) e classes, que não
// existem fora da página. A cópia exportada leva os estilos já resolvidos
// de cada elemento, um fundo com a cor da tela e o tamanho em que o
// gráfico está desenhado. O PNG sai dessa cópia, pintada num canvas na
// escala dos gráficos Plotly (``escalaDoPng``). As fontes do app vão
// embutidas no arquivo (``fontes_embutidas.js``): fora da página, e até como
// imagem dentro dela, o SVG não enxerga as ``@font-face`` do app.

import { escalaDoPng } from "../charts/exportar.js";
import i18n from "../i18n/index.js";
import { baixarBlob, nomeDeArquivo } from "./arquivos.js";
import { svgComFontes } from "./fontes_embutidas.js";
import { pngDoSvg } from "./png_do_svg.js";
import { tamanhoImpresso } from "./tamanho_impresso.js";

// Propriedades que a cópia leva resolvidas, elemento a elemento.
const PROPRIEDADES = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-opacity",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "visibility",
  "display",
];

const SVG_NS = "http://www.w3.org/2000/svg";

// Gráfico SVG do bloco em que ``ancora`` está: o ``svg[data-exportar]``
// do primeiro ancestral que casa com ``seletor``.
function svgDoBloco(ancora, seletor) {
  return ancora?.closest?.(seletor)?.querySelector("svg[data-exportar]") || null;
}

// Cor de fundo do primeiro ancestral que tem uma; branco na falta.
function fundoDe(el) {
  for (let atual = el; atual && atual.nodeType === 1; atual = atual.parentElement) {
    const cor = getComputedStyle(atual).backgroundColor;
    if (cor && cor !== "transparent" && !/rgba\(.*,\s*0\)$/.test(cor)) return cor;
  }
  return "#ffffff";
}

// Cópia autônoma do SVG: estilos resolvidos, sem ``var(...)`` nos
// atributos, tamanho da tela e fundo. Devolve o texto e o tamanho.
function svgAutonomo(svg) {
  const { width, height } = svg.getBoundingClientRect();
  const copia = svg.cloneNode(true);
  const originais = [svg, ...svg.querySelectorAll("*")];
  const copias = [copia, ...copia.querySelectorAll("*")];
  originais.forEach((el, i) => {
    const estilo = getComputedStyle(el);
    const alvo = copias[i];
    for (const atributo of [...alvo.attributes]) {
      if (atributo.value.includes("var(")) alvo.removeAttribute(atributo.name);
    }
    alvo.removeAttribute("class");
    alvo.setAttribute("style", PROPRIEDADES.map((p) => `${p}:${estilo.getPropertyValue(p)}`).join(";"));
  });
  copia.setAttribute("xmlns", SVG_NS);
  copia.setAttribute("width", String(Math.round(width)));
  copia.setAttribute("height", String(Math.round(height)));
  copia.removeAttribute("data-exportar");
  const fundo = document.createElementNS(SVG_NS, "rect");
  fundo.setAttribute("x", "0");
  fundo.setAttribute("y", "0");
  fundo.setAttribute("width", "100%");
  fundo.setAttribute("height", "100%");
  fundo.setAttribute("fill", fundoDe(svg.parentElement));
  copia.insertBefore(fundo, copia.firstChild);
  return { texto: new XMLSerializer().serializeToString(copia), width, height };
}

// Baixa ``svg`` como ``formato`` ("png" ou "svg"), com o nome da ``vista``.
async function baixarSvg(svg, formato, vista) {
  const autonomo = svgAutonomo(svg);
  const { width, height } = autonomo;
  const texto = await svgComFontes(autonomo.texto);
  const nome = nomeDeArquivo({ vista, ext: formato });
  if (formato === "svg") {
    baixarBlob(new Blob([texto], { type: "image/svg+xml;charset=utf-8" }), nome);
    return;
  }
  baixarBlob(await pngDoSvg(texto, width, height, escalaDoPng(width, height)), nome);
}

// Grupo "Imagem" (PNG e SVG) do gráfico SVG do bloco: o primeiro
// ancestral do ícone que casa com ``seletor``. ``vista`` é o código da
// vista no nome do arquivo.
function imagemDoSvg(vista, seletor) {
  return {
    formatos: ["png", "svg"],
    resumo: (ancora) => {
      const svg = svgDoBloco(ancora, seletor);
      if (!svg) return "";
      const { width, height } = svg.getBoundingClientRect();
      const escala = escalaDoPng(width, height);
      return width && height ? tamanhoImpresso(width * escala, height * escala) : "";
    },
    baixar: async (formato, ancora) => {
      const svg = svgDoBloco(ancora, seletor);
      if (!svg) throw new Error(i18n.t("common:downloadMenu.noPlot"));
      await baixarSvg(svg, formato, vista);
    },
  };
}

export { imagemDoSvg, svgAutonomo };
