// node_cloud.js — nó de tópico desenhado como nuvem de palavras, na rede
// de tópicos.
//
// O backend calcula o arranjo (termo, tamanho, origem, rotação e cor, as
// contas do ``to_svg`` da biblioteca ``wordcloud``) numa caixa de geração
// fixa, e aqui cada termo é desenhado com ``fillText``, escalado para a
// caixa do nó. Por ser texto, o nó fica nítido em qualquer fator de
// exportação; uma imagem por nó borrava. A fonte tem de ser a mesma do
// cálculo: a ``IATexto Nuvem`` do app, gerada junto com a TTF que o
// backend usa e sem kerning nem ligaduras, que o Pillow não aplica (com
// outra medida, os termos se sobrepõem). Até ela e o arranjo chegarem, o
// nó é um ponto.
//
// O vis não desenha rótulo em forma customizada, então o renderizador
// desenha o dele, e o esmaecimento do realce (``opacity``, em
// ``highlight.js``) entra pelo ``globalAlpha``.
//
// O emoji vem como ``[emoji, largura, cx, cy, 0, null, 1]``: o centro da
// caixa que o servidor reservou com a silhueta dele e a largura do desenho.
// Sai sempre na horizontal, nas cores dele, com a fonte de emoji do app.
// ``desenharTermos`` serve também à nuvem dos resultados
// (``nuvem_canvas.jsx``).

import { FAMILIA_EMOJI } from "../fonte_emoji.js";
import { FAMILIA_NUVEM, FAMILIA_ROTULO } from "../fontes_do_app.js";

const FAMILIA = FAMILIA_NUVEM;
const FAMILIA_DO_ROTULO = FAMILIA_ROTULO;

// O diâmetro sai do par de tamanho da nuvem (``min_scale_topico_nuvem`` e
// ``max_scale_topico_nuvem``) vezes este fator, preso entre um piso e um
// teto de leitura. Com o par padrão (8–12) dá 80–120 px no zoom 1.
const PX_POR_ESCALA = 10;
const DIAMETRO = { piso: 80, teto: 400 };

// Respiro entre o nó e o rótulo. O rótulo não cresce no hover: o
// contorno já avisa, e o rótulo maior sacudia o desenho.
const RESPIRO_DO_ROTULO = 4;

// Contorno do nó-nuvem selecionado, em px de rede: fino, a mesma marca
// de 1 px que o círculo ganha na seleção. O hover segue com o
// ``contorno`` mais grosso.
const CONTORNO_SELECIONADO = 1;

let _fonte = null;
const _arranjos = new Map();

// Esquece os arranjos guardados, pelo mesmo motivo das nuvens do card:
// o número do tópico muda de dono a cada modelo, fusão, exclusão e
// máscara. A fonte fica: não depende do projeto.
function esquecerNuvensDosNos() {
  _arranjos.clear();
}

// Garante a fonte do arranjo (embutida em ``fonts.css``) e a de emoji, que
// o CSS só baixa quando algum texto da página a usa. Falha não fica
// guardada: a próxima rede tenta de novo.
function carregarFonte() {
  if (!_fonte) {
    _fonte = document.fonts
      .load(`16px ${FAMILIA}`)
      .then((faces) => {
        if (!faces.length) throw new Error("fonte da nuvem indisponível");
        return document.fonts.load(`16px ${FAMILIA_EMOJI}`, "😀").catch(() => null);
      })
      .catch((erro) => { _fonte = null; throw erro; });
  }
  return _fonte;
}

// Fonte mínima dos termos na tela, em px no zoom 1. O backend a converte
// para a caixa de geração de cada nó, pela largura dele.
const FONTE_MINIMA_PX = 8;

// Arranjos dos tópicos pedidos, com a fonte já carregada. ``larguras`` é a
// largura de cada nó na tela, na ordem de ``topicos``. Devolve
// ``{ forma, porTopico }``: a forma é a da resposta, porque o pacote
// exportado traz uma só por rede, a da rede salva. ``rede`` é o id da rede
// de tópicos: o backend não usa, e o viewer lê por ele o arquivo da rede.
function carregarNuvensDosNos(backend, { topicos, larguras, forma, teto, contraste, rede = null }) {
  const projectId = backend?.project?.id;
  const chave = JSON.stringify([projectId, rede, forma, teto, contraste, topicos, larguras.map(Math.round)]);
  if (!_arranjos.has(chave)) {
    const pedido = Promise.all([
      backend.api.getTopicNodeClouds(projectId, {
        topics: topicos,
        forma,
        maxWords: teto,
        relativeScaling: contraste,
        widths: larguras,
        minFontPx: FONTE_MINIMA_PX,
        rede,
      }),
      carregarFonte(),
    ]).then(([res]) => ({
      forma: res.forma,
      porTopico: new Map(res.clouds.map((nuvem) => [nuvem.topic_n, nuvem])),
    }));
    pedido.catch(() => _arranjos.delete(chave));
    _arranjos.set(chave, pedido);
  }
  return _arranjos.get(chave);
}

// Caixa do nó em px de rede. ``fracao`` é o N do tópico ÷ o maior N da
// rede (0 a 1); pela raiz, a área da nuvem fica proporcional ao N.
// No retângulo o diâmetro vira a largura, com altura de 3/4.
function caixaDaNuvem(forma, fracao, escala) {
  const valor = escala.min + Math.sqrt(fracao) * (escala.max - escala.min);
  const d = Math.min(DIAMETRO.teto, Math.max(DIAMETRO.piso, valor * PX_POR_ESCALA));
  return forma === "circulo" ? { w: d, h: d } : { w: d, h: (d * 3) / 4 };
}

function contornar(ctx, forma, x, y, w, h) {
  ctx.beginPath();
  if (forma === "circulo") ctx.arc(x, y, w / 2, 0, Math.PI * 2);
  else ctx.rect(x - w / 2, y - h / 2, w, h);
}

// Um emoji centrado em (cx, cy), com a tinta de ``largura`` px. A medida
// é feita a 100 px e escalada: a largura do glifo varia de emoji a emoji.
function desenharEmoji(ctx, emoji, largura, cx, cy) {
  ctx.font = `100px ${FAMILIA_EMOJI}`;
  const m = ctx.measureText(emoji);
  const tinta = (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || 0) || m.width || 100;
  const tamanho = (100 * largura) / tinta;
  ctx.font = `${tamanho}px ${FAMILIA_EMOJI}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#000";
  ctx.fillText(emoji, cx, cy);
}

// Termos do arranjo, da caixa de geração para a caixa (x, y é o centro).
function desenharTermos(ctx, nuvem, x, y, w, h) {
  const s = Math.min(w / nuvem.width, h / nuvem.height);
  ctx.translate(x - (nuvem.width * s) / 2, y - (nuvem.height * s) / 2);
  ctx.scale(s, s);
  for (const [termo, tamanho, tx, ty, girado, cor, emoji] of nuvem.terms) {
    ctx.save();
    if (emoji) {
      desenharEmoji(ctx, termo, tamanho, tx, ty);
      ctx.restore();
      continue;
    }
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
    ctx.translate(tx, ty);
    if (girado) ctx.rotate(-Math.PI / 2);
    ctx.font = `${tamanho}px ${FAMILIA}`;
    ctx.fontKerning = "none";
    ctx.fillStyle = cor;
    ctx.fillText(termo, 0, 0);
    ctx.restore();
  }
}

function desenharRotulo(ctx, texto, x, topo, tamanho) {
  ctx.font = `${tamanho}px ${FAMILIA_DO_ROTULO}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#fff";
  ctx.strokeText(texto, x, topo);
  ctx.fillStyle = "#000";
  ctx.fillText(texto, x, topo);
}

// ``ctxRenderer`` de um nó de tópico. ``obter()`` devolve
// ``{ forma, nuvem }`` quando o arranjo e a fonte já chegaram, ou
// ``null``; até lá o nó é um ponto de raio ``raioDoPonto``. ``caixa(forma)``
// dá as dimensões do nó; ``contorno`` é a espessura do realce.
function renderizadorDeNuvem({ obter, cor, caixa, raioDoPonto, rotulo, tamanhoDoRotulo, contorno }) {
  return ({ ctx, x, y, state: { selected, hover }, style }) => {
    const alfa = style.opacity ?? 1;
    const atual = obter();
    const { w, h } = atual ? caixa(atual.forma) : { w: raioDoPonto * 2, h: raioDoPonto * 2 };
    return {
      drawNode() {
        if (alfa <= 0) return;
        ctx.globalAlpha = alfa;
        if (!atual) {
          contornar(ctx, "circulo", x, y, w, h);
          ctx.fillStyle = cor;
          ctx.fill();
          return;
        }
        contornar(ctx, atual.forma, x, y, w, h);
        ctx.fillStyle = "#fff";
        ctx.fill();
        if (selected || hover) {
          ctx.lineWidth = hover ? contorno : CONTORNO_SELECIONADO;
          ctx.strokeStyle = cor;
          ctx.stroke();
        }
        ctx.clip();
        desenharTermos(ctx, atual.nuvem, x, y, w, h);
      },
      drawExternalLabel() {
        if (alfa <= 0 || !rotulo) return;
        ctx.globalAlpha = alfa;
        desenharRotulo(ctx, rotulo, x, y + h / 2 + RESPIRO_DO_ROTULO, tamanhoDoRotulo);
      },
      nodeDimensions: { width: w, height: h },
    };
  };
}

export { caixaDaNuvem, carregarFonte, carregarNuvensDosNos, desenharTermos, esquecerNuvensDosNos, renderizadorDeNuvem };
