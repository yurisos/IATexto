import { comEmoji } from "../fonte_emoji.js";
import { caixaDeAnotacao, corComOpacidade, ehRotuloDePalavra, fundosDaProfundidade, medidorDeTexto, opacidadeDoFundo, projetor2d, projetor3d } from "./rotulos.js";
import { assinaturaDaVista, criarCamada } from "./rotulos_na_tela.js";
// caixas_na_tela.js — caixinhas de tópico (UMAP e AFC, 2D e 3D) desenhadas
// numa camada SVG própria, como os rótulos de palavras
// (src/charts/rotulos_na_tela.js), e afastadas umas das outras para não se
// sobreporem. Duas razões para sair do Plotly, ambas medidas: no 2D ele
// redesenha TODAS as anotações a cada giro da roda (o zoom engasgava); no
// 3D afastar as caixas exigiria relayout, e todo relayout numa cena
// ``turntable`` descarta a roda por 500 ms.
//
// As caixinhas seguem no layout (o toggle da legenda lê e grava lá), mas
// com ``visible: false``: o Plotly as pula, e esta camada as desenha. A
// cada quadro em que a vista muda, as caixas partem do centroide e são
// afastadas até não se sobreporem (``separarCaixas``); a deslocada ganha
// uma linha fina até o seu centroide. Os rótulos de palavras desviam das
// caixas onde elas estão (``__caixasNaTela``), e a exportação as recebe
// como anotações com seta (``__caixasParaExportar``,
// src/charts/exportar.js).
//
// No 3D, a caixinha esmaece com a profundidade do centroide pela mesma
// regra dos rótulos de palavras (``fundosDaProfundidade``), na nuvem dos
// centroides: texto, borda, linha e ponto; o fundo branco fica cheio. O
// piso é mais alto que o das palavras, porque as caixinhas orientam a
// leitura do gráfico.

const SVG_NS = "http://www.w3.org/2000/svg";
const FOLGA_CAIXAS = 4;
const ITERACOES_SEPARACAO = 80;
const DESLOCAMENTO_MINIMO = 2;
const RAIO_CENTROIDE = 2;
export const OPACIDADE_FUNDO_CAIXAS_3D = 0.4;

// Layout com as caixinhas escondidas do Plotly (na cena, no 3D).
export function esconderCaixasDoPlotly(layout) {
  const esconder = (lista) => lista.map((a) => (ehRotuloDePalavra(a) ? a : { ...a, visible: false }));
  if (layout.scene?.annotations?.length) return { ...layout, scene: { ...layout.scene, annotations: esconder(layout.scene.annotations) } };
  if (layout.annotations?.length) return { ...layout, annotations: esconder(layout.annotations) };
  return layout;
}

// Empurra i e j para lados opostos no eixo de menor sobreposição. No
// empate de posição, i vai para trás e j para a frente (determinístico).
function empurrar(pos, i, j, ox, oy) {
  const eixo = ox < oy ? "x" : "y";
  const meio = (eixo === "x" ? ox : oy) / 2;
  const sinal = Math.sign(pos[j][eixo] - pos[i][eixo]) || 1;
  pos[i][eixo] -= sinal * meio;
  pos[j][eixo] += sinal * meio;
}

// Uma rodada de separação; diz se algum par ainda se sobrepunha.
function rodadaDeSeparacao(caixas, pos, folga) {
  let sobrepos = false;
  for (let i = 0; i < caixas.length; i++) {
    for (let j = i + 1; j < caixas.length; j++) {
      const ox = (caixas[i].w + caixas[j].w) / 2 + folga - Math.abs(pos[i].x - pos[j].x);
      const oy = (caixas[i].h + caixas[j].h) / 2 + folga - Math.abs(pos[i].y - pos[j].y);
      if (ox > 0 && oy > 0) {
        sobrepos = true;
        empurrar(pos, i, j, ox, oy);
      }
    }
  }
  return sobrepos;
}

// Mantém o centro da caixa dentro da área, com a caixa inteira à vista.
function prender(c, p, area) {
  p.x = Math.min(Math.max(p.x, c.w / 2), Math.max(c.w / 2, area.largura - c.w / 2));
  p.y = Math.min(Math.max(p.y, c.h / 2), Math.max(c.h / 2, area.altura - c.h / 2));
}

// Centros das caixas ``[{ x, y, w, h }]`` (centro no centroide, em pixels)
// depois de afastadas até não se sobreporem, dentro de ``area``. Parte
// sempre dos centroides, então o resultado só depende da vista.
export function separarCaixas(caixas, area, folga = FOLGA_CAIXAS) {
  const pos = caixas.map((c) => ({ x: c.x, y: c.y }));
  for (let k = 0; k < ITERACOES_SEPARACAO; k++) {
    const sobrepos = rodadaDeSeparacao(caixas, pos, folga);
    caixas.forEach((c, i) => prender(c, pos[i], area));
    if (!sobrepos) break;
  }
  return pos;
}

// Elemento SVG de uma caixinha: linha até o centroide, ponto no centroide,
// retângulo com borda e texto centrado.
function elementoDaCaixa(a) {
  const cor = a.bordercolor ?? a.font?.color ?? "#444";
  const el = document.createElementNS(SVG_NS, "g");
  const linha = document.createElementNS(SVG_NS, "line");
  linha.setAttribute("stroke", cor);
  linha.setAttribute("stroke-width", "1");
  const ponto = document.createElementNS(SVG_NS, "circle");
  ponto.setAttribute("r", String(RAIO_CENTROIDE));
  ponto.setAttribute("fill", cor);
  const rect = document.createElementNS(SVG_NS, "rect");
  rect.setAttribute("fill", a.bgcolor ?? "white");
  rect.setAttribute("stroke", a.bordercolor ?? "none");
  rect.setAttribute("stroke-width", String(a.borderwidth ?? 1));
  const t = document.createElementNS(SVG_NS, "text");
  t.textContent = String(a.text ?? "");
  t.setAttribute("font-size", String(a.font?.size ?? 12));
  if (a.font?.family) t.setAttribute("font-family", comEmoji(a.font.family));
  t.setAttribute("fill", a.font?.color ?? "#444");
  t.setAttribute("text-anchor", "middle");
  t.setAttribute("dominant-baseline", "central");
  el.append(linha, ponto, rect, t);
  return { el, linha, ponto, rect, t, a, ancora: null, centro: null, caixa: null };
}

// Põe uma caixinha na tela: centro já separado, linha se deslocada.
function desenhar(item) {
  const { ancora, centro, caixa } = item;
  item.el.style.display = ancora ? "" : "none";
  if (!ancora) return;
  const deslocada = Math.hypot(centro.x - ancora[0], centro.y - ancora[1]) > DESLOCAMENTO_MINIMO;
  const [x0, y0] = [centro.x - caixa.w / 2, centro.y - caixa.h / 2];
  item.rect.setAttribute("x", String(x0));
  item.rect.setAttribute("y", String(y0));
  item.rect.setAttribute("width", String(caixa.w));
  item.rect.setAttribute("height", String(caixa.h));
  item.t.setAttribute("x", String(centro.x));
  item.t.setAttribute("y", String(centro.y));
  item.linha.style.display = deslocada ? "" : "none";
  item.ponto.style.display = deslocada ? "" : "none";
  item.linha.setAttribute("x1", String(ancora[0]));
  item.linha.setAttribute("y1", String(ancora[1]));
  item.linha.setAttribute("x2", String(centro.x));
  item.linha.setAttribute("y2", String(centro.y));
  item.ponto.setAttribute("cx", String(ancora[0]));
  item.ponto.setAttribute("cy", String(ancora[1]));
  aplicarOpacidade(item);
}

// Opacidade da caixinha pela profundidade: texto, borda, linha e ponto.
function aplicarOpacidade(item) {
  const alfa = String(opacidadeDaCaixa(item));
  item.t.setAttribute("fill-opacity", alfa);
  item.rect.setAttribute("stroke-opacity", alfa);
  item.linha.setAttribute("stroke-opacity", alfa);
  item.ponto.setAttribute("fill-opacity", alfa);
}

// Opacidade de uma caixinha pelo ``fundo`` do centroide (0 no 2D).
function opacidadeDaCaixa(item) {
  return opacidadeDoFundo(item.fundo ?? 0, OPACIDADE_FUNDO_CAIXAS_3D);
}

// Cor "#RRGGBB" com a opacidade dada; outro formato passa intacto.
function corEsmaecida(cor, alfa) {
  return alfa < 1 && /^#[0-9a-f]{6}$/i.test(cor ?? "") ? corComOpacidade(cor, alfa) : cor;
}

// Centroide dentro da área de plotagem.
function dentroDaArea(p, area) {
  return !!p && p[0] >= 0 && p[0] <= area.largura && p[1] >= 0 && p[1] <= area.altura;
}

// ``fundo`` de cada item pela profundidade do centroide, na nuvem dos
// centroides projetados; 0 no 2D ou atrás da câmera.
function marcarFundos(itens, projecoes, em3d) {
  const comPonto = itens.map((_, i) => i).filter((i) => projecoes[i]);
  const fundos = em3d ? fundosDaProfundidade(comPonto.map((i) => projecoes[i]), comPonto.map((i) => !!itens[i].ancora)) : [];
  itens.forEach((item) => { item.fundo = 0; });
  comPonto.forEach((i, k) => { itens[i].fundo = fundos[k] ?? 0; });
}

// Projeta as âncoras, separa as caixas visíveis e guarda o resultado em
// cada item (``ancora``, ``centro``, ``caixa``, ``fundo``). Caixa cujo
// centroide saiu da vista some, em vez de ficar presa na borda.
function posicionarTodas(itens, projetor, medir, em3d) {
  const projecoes = itens.map((item) => projetor.ponto(item.a.x, item.a.y, item.a.z));
  itens.forEach((item, i) => {
    const p = projecoes[i];
    item.ancora = dentroDaArea(p, projetor.area) ? p : null;
    if (!item.ancora) return;
    const [x0, y0, x1, y1] = caixaDeAnotacao(item.a, item.ancora, medir);
    item.caixa = { x: item.ancora[0], y: item.ancora[1], w: x1 - x0, h: y1 - y0 };
  });
  const visiveis = itens.filter((i) => i.ancora);
  const centros = separarCaixas(visiveis.map((i) => i.caixa), projetor.area);
  visiveis.forEach((item, k) => { item.centro = centros[k]; });
  marcarFundos(itens, projecoes, em3d);
}

// Anotação de exportação de uma caixinha: visível, esmaecida como na tela
// e, se deslocada, com seta do centroide até a caixa (``ax``/``ay`` em
// pixels).
function anotacaoParaExportar(item) {
  const alfa = opacidadeDaCaixa(item);
  const a = {
    ...item.a,
    visible: true,
    bordercolor: corEsmaecida(item.a.bordercolor, alfa),
    ...(item.a.font ? { font: { ...item.a.font, color: corEsmaecida(item.a.font.color, alfa) } } : {}),
  };
  if (!item.ancora) return { ...a, visible: false };
  const dx = item.centro.x - item.ancora[0];
  const dy = item.centro.y - item.ancora[1];
  if (Math.hypot(dx, dy) <= DESLOCAMENTO_MINIMO) return a;
  return { ...a, showarrow: true, arrowhead: 0, arrowwidth: 1, arrowcolor: a.bordercolor, standoff: 0, ax: dx, ay: dy };
}

// Liga a camada das caixinhas ao gráfico ``gd`` (2D ou 3D) e devolve a
// função que desliga.
export function ligarCaixas(gd) {
  const em3d = !!gd.layout?.scene;
  const lerAtuais = () => (em3d ? gd.layout?.scene?.annotations : gd.layout?.annotations) || [];
  const projetorDaVista = () => (em3d ? projetor3d(gd) : projetor2d(gd));
  const medir = medidorDeTexto();
  const svg = criarCamada(gd, "caixas-camada");
  let itens = [];
  let quadro = null;
  let ultima = "";
  const reposicionar = () => {
    const projetor = projetorDaVista();
    if (!projetor) return;
    Object.assign(svg.style, { left: `${projetor.origem.x}px`, top: `${projetor.origem.y}px` });
    svg.setAttribute("width", String(projetor.area.largura));
    svg.setAttribute("height", String(projetor.area.altura));
    posicionarTodas(itens, projetor, medir, em3d);
    itens.forEach(desenhar);
  };
  const montar = () => {
    itens = lerAtuais().filter((a) => !ehRotuloDePalavra(a)).map(elementoDaCaixa);
    svg.replaceChildren(...itens.map((i) => i.el));
    reposicionar();
  };
  const aCadaQuadro = () => {
    const assinatura = assinaturaDaVista(gd, em3d);
    if (assinatura && assinatura !== ultima) {
      ultima = assinatura;
      reposicionar();
    }
    quadro = requestAnimationFrame(aCadaQuadro);
  };
  const aoRelayout = (ev) => {
    if (Object.keys(ev || {}).some((k) => /annotations/.test(k))) montar();
  };
  // A legenda muda traces e layout numa chamada só, que avisa por aqui.
  const aoUpdate = (ev) => aoRelayout(ev?.layout);
  gd.on("plotly_relayout", aoRelayout);
  gd.on("plotly_update", aoUpdate);
  gd.__caixasNaTela = () => itens.filter((i) => i.ancora).map(({ centro: c, caixa: b }) => [c.x - b.w / 2, c.y - b.h / 2, c.x + b.w / 2, c.y + b.h / 2]);
  gd.__caixasParaExportar = () => itens.map(anotacaoParaExportar);
  montar();
  ultima = assinaturaDaVista(gd, em3d);
  quadro = requestAnimationFrame(aCadaQuadro);
  return () => {
    cancelAnimationFrame(quadro);
    svg.remove();
    delete gd.__caixasNaTela;
    delete gd.__caixasParaExportar;
    gd.removeListener?.("plotly_relayout", aoRelayout);
    gd.removeListener?.("plotly_update", aoUpdate);
  };
}
