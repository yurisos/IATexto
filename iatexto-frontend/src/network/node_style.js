// node_style.js — aparência da caixa de palavra, compartilhada pelas três
// redes vis.js.
//
// A mesma palavra aparece na rede de tópicos, na rede do corpus e na rede
// de um tópico. Enquanto cada arquivo derivava seus próprios cantos,
// margens, opacidade e tom de texto, o nó mudava de cara ao se trocar de
// aba — cantos de 3 num lado e de 10 no outro, texto 10% mais claro aqui
// que ali. Aqui a caixa é uma só; o que continua de cada rede é a COR, que
// vem da comunidade num caso e do tópico nos outros.
//
// Cantos e margens ficaram nos valores apertados que a rede de tópicos
// usava: a caixa de palavra é um rótulo, não um botão, e o respiro largo
// afastava as palavras umas das outras sem que a distância significasse
// nada.
//
// A caixa de palavra não tem contorno: com ``borderWidth: 0`` o vis pula o
// traço — ``performStroke`` só desenha com largura positiva. Quem marca o
// nó é o texto colorido, e o fundo branco o separa das arestas. Também
// na seleção a caixa fica sem contorno (com ele, ficava feia): a marca é
// o rótulo em negrito, que o próprio vis aplica, como no texto solto. O
// círculo, sem rótulo dentro, ganha contorno de 1 px na cor dele. A caixa de
// tópico, na rede de tópicos, divide o fundo branco mas inverte o resto: a
// cor vai para o contorno e o rótulo fica em preto.
//
// O círculo e o texto também moram aqui: a rede do corpus e a de um tópico
// divergiam no tom do disco, no contorno do rótulo e na opacidade do texto.

import { clarearCor, escurecerCor } from "./colors.js";
import { escalaPeloMaior } from "./scale.js";
import { comEmoji } from "../fonte_emoji.js";
import { FAMILIA_SANS } from "../fontes_do_app.js";

// Face dos rótulos das palavras, com a fonte de emoji para o termo-emoji.
const FACE = comEmoji(FAMILIA_SANS);

// Opacidade de toda caixa de palavra ou metadado. O metadado divide o
// valor com a palavra — atenuá-lo mais só o tornava difícil de ler.
const OPACIDADE_DA_CAIXA = 0.85;

// Estilo completo da caixa. ``fonte`` sobrepõe o que o chamador precisa
// mudar: o tamanho, quando a rede o calcula em vez de deixar com a escala,
// e a cor fixa em negrito do metadado, que o distingue da palavra.
function estiloDaCaixa(cor, fonte = {}) {
  return {
    margin: { top: 3, right: 3, bottom: 2, left: 3 },
    shapeProperties: { borderDashes: false, borderRadius: 3 },
    color: {
      background: "#ffffff",
      border: cor,
      highlight: { background: "#ffffff", border: cor },
      hover: { background: clarearCor(cor, 0.9), border: cor },
    },
    font: { color: escurecerCor(cor, 0.2), face: FACE, strokeWidth: 0, align: "center", ...fonte },
    borderWidth: 0,
    borderWidthSelected: 0,
    opacity: OPACIDADE_DA_CAIXA,
  };
}

// Círculo de palavra: disco claro na cor, sem contorno, com o rótulo por
// cima num contorno branco que o separa das arestas. No hover o disco puxa
// para a cor, como o fundo da caixa. O rótulo tem tamanho próprio porque
// quem carrega a magnitude é o diâmetro.
function estiloDoCirculo(cor, tamanhoDoRotulo) {
  const disco = clarearCor(cor, 0.3);
  const aceso = clarearCor(cor, 0.2);
  return {
    color: {
      background: disco,
      border: disco,
      highlight: { background: disco, border: cor },
      hover: { background: aceso, border: aceso },
    },
    font: { color: escurecerCor(cor, 0.2), face: FACE, size: tamanhoDoRotulo, strokeWidth: 4, strokeColor: "#ffffff", align: "center" },
    borderWidth: 0,
    borderWidthSelected: 1,
    opacity: 1,
  };
}

// Texto solto: o vis não desenha corpo nesse formato, então só a fonte
// conta, no mesmo tom da caixa.
function estiloDoTexto(cor) {
  return {
    color: { background: "#ffffff", border: cor, highlight: { background: "#ffffff", border: cor }, hover: { background: "#ffffff", border: cor } },
    font: { color: escurecerCor(cor, 0.2), face: FACE, strokeWidth: 0, align: "center" },
    borderWidth: 0,
    borderWidthSelected: 0,
    opacity: 1,
  };
}

// Estilo e escala do nó de palavra pelo formato, iguais na rede do corpus
// e na rede de um tópico. Em caixa e texto o rótulo É o nó e escala com a
// contagem; no círculo o rótulo fica fixo e escala o diâmetro. A escala é
// a fração da maior contagem (``escalaPeloMaior``), linear também no
// círculo: pela raiz os discos ficavam parecidos demais.
//
// Em caixa e texto a escala vira fonte em px vezes ``PX_POR_ESCALA_DO_ROTULO``:
// os números do controle seguem os de referência (10–20), mas 10 px de
// fonte num termo pequeno ficava ilegível.
const PX_POR_ESCALA_DO_ROTULO = 1.5;

function estiloDoNoDePalavra(formato, cor, { tamanhoDoRotulo, min, max, visibilidade }) {
  const ehCirculo = formato === "dot";
  const estilo = ehCirculo ? estiloDoCirculo(cor, tamanhoDoRotulo)
    : formato === "box" ? estiloDaCaixa(cor) : estiloDoTexto(cor);
  const f = PX_POR_ESCALA_DO_ROTULO;
  const rotulo = ehCirculo ? { enabled: false, ...visibilidade } : { enabled: true, min: min * f, max: max * f, ...visibilidade };
  return { ...estilo, scaling: { min, max, label: rotulo, customScalingFunction: escalaPeloMaior() } };
}

// Par mín./máx. do nó de palavra em cada formato. Caixa e texto dividem um
// par, porque nos dois a escala é o corpo de letra; o círculo tem o seu,
// porque ali ela é o raio. Assim trocar o formato não leva para um o
// tamanho ajustado para o outro.
const CAMPOS_DA_ESCALA_DA_PALAVRA = {
  box: ["min_scale", "max_scale"],
  text: ["min_scale", "max_scale"],
  dot: ["min_scale_circulo", "max_scale_circulo"],
};

function camposDaEscalaDaPalavra(formato) {
  return CAMPOS_DA_ESCALA_DA_PALAVRA[formato] ?? CAMPOS_DA_ESCALA_DA_PALAVRA.box;
}

// Tamanho típico do nó de palavra em px de rede: o corpo de letra médio na
// caixa e no texto, o diâmetro médio no círculo.
function tamanhoTipicoDaPalavra(formato, min, max) {
  const media = (Number(min) + Number(max)) / 2;
  return formato === "dot" ? 2 * media : media * PX_POR_ESCALA_DO_ROTULO;
}

export {
  CAMPOS_DA_ESCALA_DA_PALAVRA,
  OPACIDADE_DA_CAIXA,
  camposDaEscalaDaPalavra,
  estiloDaCaixa,
  estiloDoNoDePalavra,
  tamanhoTipicoDaPalavra,
};
