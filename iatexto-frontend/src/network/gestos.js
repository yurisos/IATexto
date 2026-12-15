// gestos.js — os gestos de mouse das redes que o vis não reconhece.
//
// O Hammer, que lê os gestos dentro do vis, só aceita o botão esquerdo.
// Aqui ficam os outros: arrastar com o botão direito (ou o do meio) move
// a vista em qualquer ponto da rede, como nos gráficos Plotly; o duplo
// clique direito no fundo; e o modo seleção.
//
// Sem tecla, o esquerdo é do vis: arrastar o fundo move a vista, arrastar
// um nó move o nó, clicar abre o modal. Segurar Ctrl (Cmd no Mac) liga o
// modo seleção: clicar num nó o acrescenta ou o retira, e arrastar, de
// qualquer ponto, abre uma elipse que ACRESCENTA à seleção os nós de
// dentro. Shift é sinônimo do Ctrl só para a elipse; o clique com Shift
// não faz nada. Nos dois casos o ``pointerdown`` é barrado antes do
// Hammer (o que também desliga a caixa nativa do vis no Shift), e o
// gesto é resolvido aqui. O cursor diz o que o modo faria: cruz no
// fundo, seta com + ou − sobre o nó.
//
// Nada é guardado em pixels de tela de um evento para o outro, porque o
// canvas pode mudar de tamanho ou de lugar no meio do gesto (divisor
// arrastado, painel aberto, zoom da interface). A vista anda pelo
// deslocamento entre dois eventos seguidos, o ponto é medido contra o
// canvas a cada evento, e a elipse vive em coordenadas da rede, pintada
// no ``afterDrawing`` do próprio vis, que aplica escala e translação
// correntes a cada quadro.

const LIMIAR = 4;
const ESPERA_DUPLO = 320;
const FOLGA_DUPLO = 8;
const RESIDUO = 100;
const COR_PADRAO = "#972931";
const CINZA_PADRAO = "#5a5154";
const ANIMACAO = { duration: 500, easingFunction: "easeInOutQuad" };
const VOLTA = { duration: 400, easingFunction: "easeInOutQuad" };

// Ponto do evento em px de CSS relativos ao canvas, medido na hora.
function pontoNoCanvas(canvas, e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

// Ctrl, ou Cmd no Mac, onde Ctrl + clique é o clique direito.
function comCtrl(e) {
  return Boolean(e.ctrlKey || e.metaKey);
}

// Nó que o vis está de fato pintando: o realce e os filtros apagam por
// ``hidden`` ou por opacidade zero, e o apagado não entra na área.
function noDesenhado(visNodes, id) {
  const n = visNodes.get(id);
  return Boolean(n) && !n.hidden && n.opacity !== 0;
}

// Nó pintado sob o ponto, ou ``null``. O vis acha também os apagados, que
// seguem no lugar com opacidade zero.
function noPintadoEm(network, visNodes, p) {
  const id = network.getNodeAt(p);
  return id != null && noDesenhado(visNodes, id) ? id : null;
}

// Cursor de seta com um selo de + ou −, desenhado em SVG: não há cursor
// nativo de "retirar". O nativo fica como reserva.
function cursorDeSinal(sinal) {
  const traco = sinal === "+" ? "M16.5 19h5M19 16.5v5" : "M16.5 19h5";
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">' +
    '<path d="M2 1v15l3.6-3.4 2.8 6 2.2-1-2.8-5.9H13z" fill="#000" stroke="#fff" stroke-width="1" stroke-linejoin="round"/>' +
    '<circle cx="19" cy="19" r="4.5" fill="#fff" stroke="#000" stroke-width="1"/>' +
    `<path d="${traco}" stroke="#000" stroke-width="1.6"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 2 1, ${sinal === "+" ? "copy" : "default"}`;
}

const CURSOR_SOMA = cursorDeSinal("+");
const CURSOR_TIRA = cursorDeSinal("-");

// Elipse inscrita no retângulo de cantos ``a`` e ``b`` (coordenadas da
// rede): centro e semieixos.
function elipseDe(a, b) {
  return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2 };
}

// Nós pintados cujo centro cai dentro da elipse de cantos ``a`` e ``b``.
function nosNaArea(network, visNodes, a, b) {
  const { cx, cy, rx, ry } = elipseDe(a, b);
  if (rx === 0 || ry === 0) return [];
  const ids = visNodes.getIds().filter((id) => noDesenhado(visNodes, id));
  const pos = network.getPositions(ids);
  return ids.filter((id) => {
    const p = pos[id];
    return p != null && ((p.x - cx) / rx) ** 2 + ((p.y - cy) / ry) ** 2 <= 1;
  });
}

// Câmera que acompanha uma seleção: um nó recebe aproximação, vários
// recebem enquadramento. Serve à busca e à área.
function enquadrarSelecao(network, ids) {
  if (!network || !ids?.length) return;
  if (ids.length === 1) network.focus(ids[0], { scale: Math.max(network.getScale(), 1), animation: ANIMACAO });
  else network.fit({ nodes: ids, animation: ANIMACAO });
}

// Fecha o balão do hover do vis e cancela o que estava para abrir. O
// modal cobre o canvas, e sem movimento do mouse sobre ele o vis nunca
// recolheria o balão sozinho. Mexe no ``interactionHandler`` interno,
// por isso cada passo é condicional.
function fecharBalao(network) {
  const ih = network?.interactionHandler;
  if (!ih) return;
  if (ih.popupTimer != null) clearTimeout(ih.popupTimer);
  ih.popupTimer = undefined;
  ih.popupObj = undefined;
  ih.popup?.hide?.();
}

// Memória da vista de antes de uma seleção, para o "sair" em dois tempos
// devolvê-la. Mexer na vista (roda, arraste, ajustar à tela) a descarta:
// a vista é, então, escolha do usuário. ``moveTo``, ``focus`` e
// ``fit`` chamados pelo código não emitem ``zoom``; só a roda e o
// teclado do vis emitem.
function criarVoltaDaVista(network) {
  let antes = null;
  const esquecer = () => { antes = null; };
  const vistaAtual = () => ({ position: network.getViewPosition(), scale: network.getScale() });
  const mesma = (v, w) =>
    Math.abs(v.scale - w.scale) < 1e-6 &&
    Math.abs(v.position.x - w.position.x) < 0.5 &&
    Math.abs(v.position.y - w.position.y) < 0.5;
  network.on("zoom", esquecer);
  return {
    guardar() {
      if (!antes) antes = vistaAtual();
    },
    esquecer,
    voltar() {
      const alvo = antes;
      antes = null;
      if (!alvo || mesma(alvo, vistaAtual())) return false;
      network.moveTo({ ...alvo, animation: VOLTA });
      return true;
    },
    soltar() {
      network.off("zoom", esquecer);
    },
  };
}

// Cor do tema, lida no momento de pintar: ``--accent`` para o que entra
// na seleção, ``--ink-3`` (o cinza do app) para o que sai.
function corDoTema(el, token = "--accent") {
  return getComputedStyle(el).getPropertyValue(token).trim() || (token === "--accent" ? COR_PADRAO : CINZA_PADRAO);
}

// Pinta a elipse da área: preenchimento quase transparente e contorno
// pontilhado fino. Espessura e pontilhado são divididos pela escala para
// ficarem constantes na tela com qualquer zoom.
function desenharArea(ctx, a, b, escala, cor) {
  const { cx, cy, rx, ry } = elipseDe(a, b);
  if (rx === 0 || ry === 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI);
  ctx.fillStyle = cor;
  ctx.globalAlpha = 0.04;
  ctx.fill();
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = cor;
  ctx.lineWidth = 0.75 / escala;
  ctx.setLineDash([1.5 / escala, 3 / escala]);
  ctx.stroke();
  ctx.restore();
}

// "#rrggbb" com alfa, para o preenchimento e o esfumado do halo.
function rgba(hex, alfa) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex) ?? /^#?(..)(..)(..)$/.exec(COR_PADRAO);
  const [r, g, b] = m.slice(1, 4).map((h) => parseInt(h, 16));
  return `rgba(${r}, ${g}, ${b}, ${alfa})`;
}

// Traça o contorno do nó alargado por ``folga``, no formato dele: círculo
// no ``dot`` (o raio real fica em ``shape.radius``, já com a escala por
// valor) e caixa arredondada no ``box`` e no ``text``. O nó-nuvem
// (``custom``) é círculo ou retângulo 4:3, e a caixa dele diz qual:
// quadrada vira círculo, retangular vira o retângulo com cantos de raio
// ``folga`` (o contorno exato de um retângulo alargado). Lê o nó interno
// do vis; sem ele, cai na caixa do ``getBoundingBox``.
function tracarNo(ctx, network, id, folga) {
  const no = network.body?.nodes?.[id];
  const forma = no?.options?.shape;
  if (forma === "dot" && no.shape?.radius != null) {
    ctx.arc(no.x, no.y, no.shape.radius + folga, 0, 2 * Math.PI);
    return true;
  }
  const caixa = network.getBoundingBox(id);
  if (!caixa) return false;
  const [x, y] = [caixa.left - folga, caixa.top - folga];
  const [w, h] = [caixa.right - caixa.left + 2 * folga, caixa.bottom - caixa.top + 2 * folga];
  const circular = forma === "custom" && Math.abs(w - h) < 1;
  if (circular) ctx.arc(x + w / 2, y + h / 2, w / 2, 0, 2 * Math.PI);
  else if (!ctx.roundRect || (forma === "custom" && folga === 0)) ctx.rect(x, y, w, h);
  else if (forma === "custom") ctx.roundRect(x, y, w, h, folga);
  else ctx.roundRect(x, y, w, h, (no?.options?.shapeProperties?.borderRadius ?? 6) + folga);
  return true;
}

// Intensidade do halo (folga em px de tela, alfa do preenchimento, alfa e
// raio do esfumado). O nó-nuvem (``custom``) já pesa na tela, e o fundo
// branco dele cobre o miolo do halo: sobra só a franja, mais leve ainda.
const HALO = { folga: 3, fundo: 0.16, sombra: 0.35, esfumado: 6 };
const HALO_NUVEM = { folga: 2, fundo: 0.08, sombra: 0.18, esfumado: 4 };

// Halo discreto atrás de um nó: o contorno dele alargado, preenchido de
// leve, com um esfumado curto. Pintado no ``beforeDrawing``, fica por
// baixo do nó e do rótulo. ``itens``: ``[{ id, cor }]``.
function desenharHalos(ctx, network, itens, escala) {
  itens.forEach(({ id, cor }) => {
    const h = network.body?.nodes?.[id]?.options?.shape === "custom" ? HALO_NUVEM : HALO;
    ctx.save();
    ctx.beginPath();
    if (!tracarNo(ctx, network, id, h.folga / escala)) {
      ctx.restore();
      return;
    }
    ctx.fillStyle = rgba(cor, h.fundo);
    ctx.shadowColor = rgba(cor, h.sombra);
    ctx.shadowBlur = h.esfumado;
    ctx.fill();
    ctx.restore();
  });
}

// Espelha a seleção do app na seleção do vis, que pinta o estilo de
// selecionado de cada formato: contorno de 1 px na caixa, no círculo e na
// nuvem, rótulo em negrito (o único sinal no nó de texto). É ela que
// distingue os selecionados da vizinhança que o realce acende junto. O
// vis mexe na própria seleção a cada toque e arraste, então quem chama
// remarca depois deles. Ids que a rede não tem mais ficam de fora.
function marcarSelecao(network, ids) {
  if (!network?.selectNodes) return;
  network.selectNodes((ids ?? []).filter((id) => network.body?.nodes?.[id]), false);
}

// Enquadra o que está desenhado: com seleção, o realce apaga o resto, e
// ajustar à rede inteira mostraria sobretudo vazio. Sem nada pintado
// (tudo oculto), enquadra a rede inteira.
function ajustarAoDesenhado(network, visNodes) {
  if (!network) return;
  const ids = visNodes ? visNodes.getIds().filter((id) => noDesenhado(visNodes, id)) : [];
  network.fit(ids.length ? { nodes: ids, animation: false } : { animation: false });
}

// Liga os gestos ao canvas da rede. ``acoes``: ``aoArea(ids)``,
// ``aoDuploDireitoFundo()``, ``aoMoverVista()`` (o usuário começou a
// mover a vista), ``aoCtrlNo(id)``, ``selecionado(id)`` (escolhe o
// cursor de + ou −).
//
// O halo é só prévia: no hover com Ctrl, do que vai entrar (ou, em
// cinza, sair) e, durante a elipse, do que vai entrar. A marca do nó já
// selecionado é outra, o estilo de seleção do próprio vis
// (``marcarSelecao``).
//
// Devolve ``soltar`` (para o cleanup) e ``ocupado``, que diz ao resolvedor de
// cliques se o botão solto ainda é deste gesto: o toque do Hammer chega
// antes do ``mouseup``, e um arraste curto, dentro da folga dele, ainda
// viraria clique.
function conectarGestos(network, visNodes, acoes = {}) {
  const canvas = network?.canvas?.frame?.canvas;
  const frame = network?.canvas?.frame;
  if (!canvas || !frame || !visNodes) return { soltar: () => {}, ocupado: () => false };
  let gesto = null;
  let fim = 0;
  let ultimoDireito = null;
  let quadro = null;
  let ponteiro = null;
  let alvo = null;
  const modoSelecao = (e) => e.button === 0 && (comCtrl(e) || e.shiftKey);

  const redesenhar = () => {
    if (quadro != null) return;
    quadro = requestAnimationFrame(() => {
      quadro = null;
      network.redraw();
    });
  };

  const mudarAlvo = (novo) => {
    if (novo?.id === alvo?.id && novo?.retirar === alvo?.retirar) return;
    alvo = novo;
    redesenhar();
  };

  const cursorDoCtrl = () => {
    const no = noPintadoEm(network, visNodes, pontoNoCanvas(canvas, ponteiro));
    if (no == null) {
      mudarAlvo(null);
      return "crosshair";
    }
    const retirar = Boolean(acoes.selecionado?.(no));
    mudarAlvo({ id: no, retirar });
    return retirar ? CURSOR_TIRA : CURSOR_SOMA;
  };

  const cursorEmRepouso = (e) => {
    if (gesto) return;
    if (ponteiro && comCtrl(e)) {
      canvas.style.cursor = cursorDoCtrl();
      return;
    }
    mudarAlvo(null);
    canvas.style.cursor = ponteiro && e.shiftKey ? "crosshair" : "";
  };

  const encerrar = () => {
    if (!gesto) return;
    if (gesto.ativo) fim = Date.now();
    const pintava = gesto.tipo === "selecao" && gesto.ativo;
    gesto = null;
    canvas.style.cursor = "";
    window.removeEventListener("mousemove", aoMover, true);
    window.removeEventListener("mouseup", aoSoltar, true);
    window.removeEventListener("blur", encerrar);
    if (pintava) redesenhar();
  };

  const moverVista = (e) => {
    const escala = network.getScale();
    const centro = network.getViewPosition();
    const dx = (e.clientX - gesto.ultimo.x) / escala;
    const dy = (e.clientY - gesto.ultimo.y) / escala;
    gesto.ultimo = { x: e.clientX, y: e.clientY };
    network.moveTo({ position: { x: centro.x - dx, y: centro.y - dy }, scale: escala, animation: false });
  };

  const esticarArea = (e) => {
    gesto.b = network.DOMtoCanvas(pontoNoCanvas(canvas, e));
    gesto.candidatos = nosNaArea(network, visNodes, gesto.a, gesto.b);
    redesenhar();
  };

  const ativar = () => {
    gesto.ativo = true;
    canvas.style.cursor = gesto.tipo === "vista" ? "grabbing" : "crosshair";
    if (gesto.tipo === "vista") acoes.aoMoverVista?.();
    else {
      fecharBalao(network);
      mudarAlvo(null);
    }
  };

  const aoMover = (e) => {
    if (!gesto) return;
    if (!gesto.ativo) {
      if (Math.hypot(e.clientX - gesto.inicio.x, e.clientY - gesto.inicio.y) < LIMIAR) return;
      ativar();
    }
    if (gesto.tipo === "vista") moverVista(e);
    else esticarArea(e);
  };

  const cliqueDireito = (e) => {
    const p = pontoNoCanvas(canvas, e);
    const fundo = network.getNodeAt(p) == null && network.getEdgeAt(p) == null;
    const agora = Date.now();
    const duplo =
      fundo &&
      ultimoDireito != null &&
      agora - ultimoDireito.t < ESPERA_DUPLO &&
      Math.hypot(e.clientX - ultimoDireito.x, e.clientY - ultimoDireito.y) < FOLGA_DUPLO;
    ultimoDireito = fundo && !duplo ? { t: agora, x: e.clientX, y: e.clientY } : null;
    if (duplo) acoes.aoDuploDireitoFundo?.();
  };

  const aoSoltar = (e) => {
    if (!gesto || e.button !== gesto.botao) return;
    const g = gesto;
    encerrar();
    if (g.tipo === "selecao" && g.ativo) {
      const ids = nosNaArea(network, visNodes, g.a, network.DOMtoCanvas(pontoNoCanvas(canvas, e)));
      if (ids.length) acoes.aoArea?.(ids);
    } else if (g.tipo === "vista" && !g.ativo && g.botao === 2) cliqueDireito(e);
    else if (g.tipo === "selecao" && !g.ativo && g.ctrl && cliqueComCtrl(e)) return;
    cursorEmRepouso(e);
  };

  const cliqueComCtrl = (e) => {
    const no = noPintadoEm(network, visNodes, pontoNoCanvas(canvas, e));
    if (no == null) return false;
    const estava = Boolean(acoes.selecionado?.(no));
    acoes.aoCtrlNo?.(no);
    canvas.style.cursor = estava ? CURSOR_SOMA : CURSOR_TIRA;
    mudarAlvo({ id: no, retirar: !estava });
    return true;
  };

  const aoTecla = (e) => {
    if (e.key === "Escape" && gesto?.ativo) {
      e.stopPropagation();
      e.preventDefault();
      encerrar();
      return;
    }
    if (e.key === "Control" || e.key === "Meta" || e.key === "Shift") cursorEmRepouso(e);
  };

  const iniciar = (dados, e) => {
    const ponto = { x: e.clientX, y: e.clientY };
    gesto = { ...dados, ativo: false, inicio: ponto, ultimo: ponto, candidatos: [] };
    window.addEventListener("mousemove", aoMover, true);
    window.addEventListener("mouseup", aoSoltar, true);
    window.addEventListener("blur", encerrar);
  };

  const aoApertar = (e) => {
    if (gesto) return;
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      iniciar({ tipo: "vista", botao: e.button }, e);
      return;
    }
    if (!modoSelecao(e)) return;
    e.preventDefault();
    const a = network.DOMtoCanvas(pontoNoCanvas(canvas, e));
    iniciar({ tipo: "selecao", botao: 0, a, b: null, ctrl: comCtrl(e) }, e);
  };

  const barrarHammer = (e) => {
    if (modoSelecao(e)) e.stopPropagation();
  };

  const aoPassar = (e) => {
    ponteiro = { clientX: e.clientX, clientY: e.clientY };
    cursorEmRepouso(e);
  };

  const aoSair = () => {
    ponteiro = null;
    mudarAlvo(null);
    if (!gesto) canvas.style.cursor = "";
  };

  const aoMenu = (e) => e.preventDefault();

  const areaNaTela = () => gesto?.tipo === "selecao" && gesto.ativo && gesto.b;

  const destacados = () => {
    if (areaNaTela()) return gesto.candidatos.map((id) => ({ id, cor: corDoTema(canvas) }));
    if (alvo) return [{ id: alvo.id, cor: corDoTema(canvas, alvo.retirar ? "--ink-3" : "--accent") }];
    return [];
  };

  const aoDesenharAntes = (ctx) => {
    const itens = destacados();
    if (itens.length) desenharHalos(ctx, network, itens, network.getScale());
  };

  const aoDesenhar = (ctx) => {
    if (areaNaTela()) desenharArea(ctx, gesto.a, gesto.b, network.getScale(), corDoTema(canvas));
  };

  frame.addEventListener("pointerdown", barrarHammer, true);
  canvas.addEventListener("mousedown", aoApertar);
  canvas.addEventListener("mousemove", aoPassar);
  canvas.addEventListener("mouseleave", aoSair);
  canvas.addEventListener("contextmenu", aoMenu);
  window.addEventListener("keydown", aoTecla, true);
  window.addEventListener("keyup", aoTecla, true);
  network.on("beforeDrawing", aoDesenharAntes);
  network.on("afterDrawing", aoDesenhar);

  const soltar = () => {
    encerrar();
    if (quadro != null) cancelAnimationFrame(quadro);
    quadro = null;
    frame.removeEventListener("pointerdown", barrarHammer, true);
    canvas.removeEventListener("mousedown", aoApertar);
    canvas.removeEventListener("mousemove", aoPassar);
    canvas.removeEventListener("mouseleave", aoSair);
    canvas.removeEventListener("contextmenu", aoMenu);
    window.removeEventListener("keydown", aoTecla, true);
    window.removeEventListener("keyup", aoTecla, true);
    network.off("beforeDrawing", aoDesenharAntes);
    network.off("afterDrawing", aoDesenhar);
  };
  const ocupado = () => Boolean(gesto?.ativo) || Date.now() - fim < RESIDUO;
  return { soltar, ocupado };
}

export { ajustarAoDesenhado, comCtrl, conectarGestos, criarVoltaDaVista, enquadrarSelecao, fecharBalao, marcarSelecao };
