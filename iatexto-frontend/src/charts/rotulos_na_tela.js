import { comEmoji } from "../fonte_emoji.js";
import {
  anotacoesDosRotulos,
  caixaDeAnotacao,
  COR_ROTULO,
  ehRotuloDePalavra,
  escolherRotulos,
  ESPERA_RECALCULO_MS,
  ESPESSURA_TRACO,
  FOLGA_ROTULO_PADRAO,
  HALO_ROTULO,
  LIMITE_VISIVEIS_PADRAO,
  medidorDeTexto,
  OPACIDADE_TRACO,
  opacidadeDoFundo,
  projetarIndices,
  projetor2d,
  projetor3d,
  ROTULO_NO_CENTRO,
  tamanhoDaCaixa,
  tracoDoRotulo,
} from "./rotulos.js";
// rotulos_na_tela.js — liga o motor de rótulos (rotulos.js) a um gráfico
// já desenhado. Escolhe os rótulos da vista atual, um de cada grupo por vez
// (termos e variáveis); as caixinhas de tópico entram como obstáculos, onde
// estão na tela, e grupo escondido pela legenda fica sem rótulos.
//
// Os rótulos NÃO são anotações do Plotly, nem no 2D nem no 3D. Vivem numa
// camada SVG própria, recortada à área de plotagem, entre o canvas WebGL e
// a camada de cima do Plotly, e são reposicionados a cada quadro em que a
// vista muda. Duas razões, ambas medidas:
// - no 3D, todo relayout numa cena ``turntable`` empurra o carimbo de
//   tempo da câmera 500 ms para o futuro, e nesse intervalo o Plotly
//   descarta a roda do mouse (o zoom "travava");
// - no 2D, o Plotly redesenha TODAS as anotações a cada giro da roda e a
//   cada pausa de 50 ms entre os giros; com dezenas de rótulos o zoom
//   engasgava, enquanto o 3D, já em camada própria, ficava fluido.
// A escolha é refeita depois de ``ESPERA_RECALCULO_MS`` com a vista
// parada. Para exportar, o gráfico expõe ``__rotulosParaExportar``: os
// rótulos escolhidos como anotações do Plotly, que a cópia da figura
// recebe (src/charts/exportar.js). E ``__rotuloSob`` diz de quem é o rótulo
// sob o ponteiro: o balão e o clique valem sobre o texto
// (src/plot_tips.js), que pode cobrir o marcador ou estar ao lado dele.

const SVG_NS = "http://www.w3.org/2000/svg";
const ALTURA_LINHA = 1.2;
const BORDA_HALO = 1;

// Candidatos de um grupo, com a largura do texto já medida.
function candidatosDoGrupo(grupo, medir) {
  return grupo.textos.map((texto, id) => ({
    id,
    peso: grupo.pesos[id],
    largura: medir(String(texto), grupo.tamanhos[id], grupo.familia),
    tamanho: grupo.tamanhos[id],
    raio: grupo.raios?.[id] ?? 0,
  }));
}

// Sem projeção (campos internos do Plotly ausentes), os mais pesados
// entram centrados, sem teste de colisão.
function rotulosSemProjecao(candidatos, limite) {
  return [...candidatos]
    .sort((a, b) => b.peso - a.peso || a.id - b.id)
    .slice(0, limite || LIMITE_VISIVEIS_PADRAO)
    .map((c) => ({ id: c.id, posicao: ROTULO_NO_CENTRO, fundo: 0 }));
}

// Anotações atuais do gráfico (as caixinhas de tópico).
function anotacoesAtuais(gd, em3d) {
  return (em3d ? gd.layout?.scene?.annotations : gd.layout?.annotations) || [];
}

// Grupo visível: sem ``legendgroup``, sempre; com ele, se algum trace do
// grupo não está escondido pela legenda.
function grupoVisivel(gd, grupo) {
  if (!grupo.legendgroup) return true;
  return (gd.data || []).some((tr) => tr.legendgroup === grupo.legendgroup && (tr.visible === undefined || tr.visible === true));
}

// Projetor da vista atual, 2D ou 3D.
function projetorDaVista(gd, em3d) {
  return em3d ? projetor3d(gd) : projetor2d(gd);
}

// Caixas das anotações que não são rótulos de palavra e estão na vista:
// onde a camada das caixinhas as pôs (src/charts/caixas_na_tela.js), ou,
// sem ela, centradas no ponto da anotação.
function obstaculosDoGrafico(gd, em3d, projetor, medir) {
  if (typeof gd.__caixasNaTela === "function") return gd.__caixasNaTela();
  return anotacoesAtuais(gd, em3d)
    .filter((a) => !ehRotuloDePalavra(a))
    .map((a) => [a, projetor.ponto(a.x, a.y, a.z)])
    .filter(([, p]) => p)
    .map(([a, p]) => caixaDeAnotacao(a, p, medir));
}

// Escolha de todos os grupos visíveis, juntos, desviando das caixinhas.
// Devolve [{ grupo, rotulos }].
function escolherGrupos(gd, lista, candidatos, { em3d, limite, folga, medir }) {
  const projetor = projetorDaVista(gd, em3d);
  const visiveis = lista
    .map((grupo, i) => ({ grupo, candidatos: candidatos[i], limite: grupo.limite ?? limite }))
    .filter(({ grupo }) => grupoVisivel(gd, grupo));
  if (!projetor) return visiveis.map((g) => ({ grupo: g.grupo, rotulos: rotulosSemProjecao(g.candidatos, g.limite) }));
  const escolhidos = escolherRotulos({
    grupos: visiveis.map((g) => ({ ...g, projetar: projetarIndices(projetor, g.grupo.coords) })),
    area: projetor.area,
    folga,
    em3d,
    obstaculos: obstaculosDoGrafico(gd, em3d, projetor, medir),
  });
  return visiveis.map(({ grupo }, i) => ({ grupo, rotulos: escolhidos[i] }));
}

// Anotações do Plotly para as escolhas feitas (só para a exportação).
function anotacoesDasEscolhas(escolhas, em3d) {
  return escolhas.flatMap(({ grupo, rotulos }) => anotacoesDosRotulos(rotulos, { ...grupo, em3d }));
}

// Camada SVG dos rótulos, logo acima do canvas WebGL e abaixo da camada
// de cima do Plotly (legenda, balão, barra de ferramentas). O SVG cobre
// só a área de plotagem e recorta o que passa dela. As caixinhas dos
// tópicos (``caixas-camada``) ficam sempre por cima dos rótulos de
// palavras e variáveis, qualquer que seja a ordem em que as camadas
// nascem: sem isso, no 2D (sem ``.gl-container``) a camada criada depois
// ia para o fim e cobria as caixinhas.
export function criarCamada(gd, classe = "rotulos-camada") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", classe);
  Object.assign(svg.style, { position: "absolute", pointerEvents: "none", overflow: "hidden" });
  const pai = gd.querySelector(".svg-container") || gd;
  const gl = pai.querySelector(".gl-container");
  const depoisDoGl = gl ? gl.nextSibling : null;
  if (classe === "caixas-camada") {
    const rotulos = pai.querySelectorAll(":scope > .rotulos-camada");
    pai.insertBefore(svg, rotulos.length ? rotulos[rotulos.length - 1].nextSibling : depoisDoGl);
  } else {
    pai.insertBefore(svg, pai.querySelector(":scope > .caixas-camada") ?? depoisDoGl);
  }
  return svg;
}

// Elementos SVG de um rótulo: halo (retângulo) e texto, na opacidade do
// fundo, e o traço, se ele está afastado do marcador. A posição vem depois, em
// ``posicionar``.
function elementoDoRotulo(grupo, rotulo, medir) {
  const tamanho = grupo.tamanhos[rotulo.id];
  const raio = grupo.raios?.[rotulo.id] ?? 0;
  const texto = String(grupo.textos[rotulo.id]);
  const cor = grupo.cor ?? COR_ROTULO;
  const el = document.createElementNS(SVG_NS, "g");
  const rect = document.createElementNS(SVG_NS, "rect");
  rect.setAttribute("fill", HALO_ROTULO);
  const t = document.createElementNS(SVG_NS, "text");
  t.textContent = texto;
  t.setAttribute("font-size", String(tamanho));
  if (grupo.familia) t.setAttribute("font-family", comEmoji(grupo.familia));
  t.setAttribute("fill", cor);
  t.setAttribute("fill-opacity", String(opacidadeDoFundo(rotulo.fundo)));
  t.setAttribute("dominant-baseline", "central");
  el.append(rect, t);
  const largura = medir(texto, tamanho, grupo.familia);
  const altura = tamanho * ALTURA_LINHA;
  const traco = tracoDoRotulo(rotulo.posicao, largura, altura, raio);
  let linha = null;
  if (traco) {
    linha = document.createElementNS(SVG_NS, "line");
    linha.setAttribute("stroke", cor);
    linha.setAttribute("stroke-width", String(ESPESSURA_TRACO));
    linha.setAttribute("stroke-opacity", String(OPACIDADE_TRACO * opacidadeDoFundo(rotulo.fundo)));
  }
  return { el, rect, t, linha, traco, grupo, rotulo, largura, caixa: tamanhoDaCaixa(largura, altura, raio, rotulo.posicao) };
}

// Põe um rótulo na tela, pela projeção atual do seu ponto.
function posicionar(item, projetor) {
  const { el, rect, t, linha, traco, grupo, rotulo, largura, caixa: [w, h] } = item;
  const c = grupo.coords;
  const p = projetor.ponto(c.x[rotulo.id], c.y[rotulo.id], c.z?.[rotulo.id]);
  el.style.display = p ? "" : "none";
  if (linha) linha.style.display = p ? "" : "none";
  item.naTela = null;
  if (!p) return;
  const [cx, cy] = [p[0] + rotulo.posicao.dx, p[1] + rotulo.posicao.dy];
  item.naTela = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
  rect.setAttribute("x", String(cx - w / 2 - BORDA_HALO));
  rect.setAttribute("y", String(cy - h / 2 - BORDA_HALO));
  rect.setAttribute("width", String(w + 2 * BORDA_HALO));
  rect.setAttribute("height", String(h + 2 * BORDA_HALO));
  t.setAttribute("x", String(cx - largura / 2));
  t.setAttribute("y", String(cy));
  if (linha) ["x1", "y1", "x2", "y2"].forEach((nome, i) => linha.setAttribute(nome, String(p[i % 2] + traco[i])));
}

// Alvo (``grupo.alvos``) do rótulo que está em ``clientX, clientY``, ou null.
// A razão entre o tamanho na tela e o do SVG desfaz a escala da interface.
function alvoDoRotulo(svg, itens, clientX, clientY) {
  const r = svg.getBoundingClientRect();
  const x = (clientX - r.left) * (Number(svg.getAttribute("width")) / r.width);
  const y = (clientY - r.top) * (Number(svg.getAttribute("height")) / r.height);
  const item = itens.findLast(({ naTela: b }) => b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
  return item?.grupo.alvos?.[item.rotulo.id] ?? null;
}

// Assinatura da vista (eixos ou câmera, e tamanho), para saber se algo
// mudou desde o último quadro.
export function assinaturaDaVista(gd, em3d) {
  const fl = gd._fullLayout;
  if (!fl) return "";
  const tamanho = `${fl.width}x${fl.height}`;
  if (!em3d) return `${fl.xaxis?.range?.join(",")}|${fl.yaxis?.range?.join(",")}|${tamanho}`;
  const cp = fl.scene?._scene?.glplot?.cameraParams;
  if (!cp?.view) return "";
  return `${Array.from(cp.view, (v) => v.toFixed(5)).join(",")}|${tamanho}`;
}

// Liga os rótulos ao gráfico ``gd`` e devolve a função que desliga.
// ``grupos``: especificações do builder ({ em3d, coords, textos,
// tamanhos, raios, pesos, alvos, familia, cor, nome, legendgroup?, limite? }).
// ``opts``: limite (0 = só a colisão; vale para o
// grupo sem limite próprio) e folga.
export function ligarRotulos(Plotly, gd, grupos, { limite = LIMITE_VISIVEIS_PADRAO, folga = FOLGA_ROTULO_PADRAO } = {}) {
  const lista = (Array.isArray(grupos) ? grupos : [grupos]).filter(Boolean);
  if (!lista.length) return () => {};
  const medir = medidorDeTexto();
  const em3d = !!lista[0].em3d;
  const ctx = { lista, candidatos: lista.map((g) => candidatosDoGrupo(g, medir)), em3d, limite, folga, medir };
  return ligarCamada(gd, ctx);
}

// Camada própria: reposiciona a cada quadro em que a vista muda e refaz a
// escolha depois da pausa. Nenhum relayout.
function ligarCamada(gd, { lista, candidatos, em3d, limite, folga, medir }) {
  const svg = criarCamada(gd);
  let itens = [];
  let escolhas = [];
  let timer = null;
  let quadro = null;
  let ultima = "";
  const reposicionar = () => {
    const projetor = projetorDaVista(gd, em3d);
    if (!projetor) return;
    Object.assign(svg.style, { left: `${projetor.origem.x}px`, top: `${projetor.origem.y}px` });
    svg.setAttribute("width", String(projetor.area.largura));
    svg.setAttribute("height", String(projetor.area.altura));
    itens.forEach((item) => posicionar(item, projetor));
  };
  const escolher = () => {
    if (!gd._fullLayout) return;
    escolhas = escolherGrupos(gd, lista, candidatos, { em3d, limite, folga, medir });
    itens = escolhas.flatMap(({ grupo, rotulos }) => rotulos.map((r) => elementoDoRotulo(grupo, r, medir)));
    // Os traços por baixo de todos os textos.
    svg.replaceChildren(...itens.flatMap((i) => i.linha ?? []), ...itens.map((i) => i.el));
    reposicionar();
  };
  const agendar = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(escolher, ms);
  };
  const aCadaQuadro = () => {
    const assinatura = assinaturaDaVista(gd, em3d);
    if (assinatura && assinatura !== ultima) {
      ultima = assinatura;
      reposicionar();
      agendar(ESPERA_RECALCULO_MS);
    }
    quadro = requestAnimationFrame(aCadaQuadro);
  };
  const aoMudar = () => agendar(0);
  const aoRelayout = (ev) => {
    if (Object.keys(ev || {}).some((k) => /annotations/.test(k))) aoMudar();
  };
  gd.on("plotly_restyle", aoMudar);
  gd.on("plotly_update", aoMudar);
  gd.on("plotly_relayout", aoRelayout);
  gd.__rotulosParaExportar = () => anotacoesDasEscolhas(escolhas, em3d);
  gd.__rotuloSob = (x, y) => alvoDoRotulo(svg, itens, x, y);
  escolher();
  ultima = assinaturaDaVista(gd, em3d);
  quadro = requestAnimationFrame(aCadaQuadro);
  return () => {
    clearTimeout(timer);
    cancelAnimationFrame(quadro);
    svg.remove();
    delete gd.__rotulosParaExportar;
    delete gd.__rotuloSob;
    gd.removeListener?.("plotly_restyle", aoMudar);
    gd.removeListener?.("plotly_update", aoMudar);
    gd.removeListener?.("plotly_relayout", aoRelayout);
  };
}
