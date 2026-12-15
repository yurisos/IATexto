// gestos_plotly.js — os gestos de mouse comuns a todos os gráficos Plotly
// do app (UMAP, AC, mapa semântico, série temporal, dendrograma e curva de
// coerência), para que o mesmo gesto faça a mesma coisa em todos eles e
// nas redes:
//
// - arrastar move a vista (o modo "mover" é o padrão, ver ``plotlyView``);
// - no 2D, arrastar com o botão direito também move, como no 3D, onde o
//   Plotly já faz isso sozinho;
// - Ctrl (Cmd no Mac) + arrastar desenha o retângulo de zoom, no 2D
//   qualquer que seja o modo escolhido na barra (o Shift segue com o que
//   o Plotly já faz: alterna entre mover e zoom) e no 3D também;
// - o cursor diz o que o gesto faria: mão aberta no fundo, mão fechada
//   durante o arraste, mira com o Ctrl apertado. A mão de clique sobre o
//   que abre um modal é posta por ``attachPlotPoints`` (``plot_tips.js``),
//   que é quem sabe o que está sob o ponteiro.
//
// O cursor mora em classes no div do gráfico (``styles.css``), porque o
// Plotly põe o dele na camada de arraste e copia o cursor dela para a
// capa que cobre a tela durante o arraste: a classe precisa estar no
// lugar antes do ``mousedown`` chegar ao Plotly.
//
// No 3D o Plotly não tem retângulo de zoom (o "zoom" da barra é aproximar
// arrastando): o Ctrl + arrastar desenha um retângulo próprio e, ao
// soltar, leva a câmera ao centro dele e a aproxima na proporção do
// retângulo (``ligarZoomComCtrl3d``). Os outros modificadores ficam os
// nativos: Shift gira, Alt aproxima; mover fica com o botão direito.

import { importarPlotly } from "./plotly_emoji.js";

const LIMIAR_ARRASTE = 3;
const CLASSE_ARRASTANDO = "plot-arrastando";
const CLASSE_CTRL = "plot-com-ctrl";
const AREA_DO_GRAFICO = ".nsewdrag, .gl-container";
const FOVY_PADRAO_3D = Math.PI / 4;
const APROXIMACAO_MAXIMA_3D = 0.02;
const EVENTOS_RETIDOS_3D = ["mousemove", "mouseup", "pointermove", "pointerup"];

// Liga os gestos ao gráfico ``gd`` (depois do ``Plotly.react`` resolver)
// e devolve a função que desliga.
export function ligarGestosPlotly(gd) {
  const soltar = [ligarCursorDeArraste(gd), ligarCursorDoCtrl(gd)];
  if (gd.layout?.scene) soltar.push(ligarZoomComCtrl3d(gd), ligarReenquadreComDuploClique3d(gd));
  else soltar.push(ligarArrasteComDireito(gd), ligarZoomComCtrl(gd));
  return () => soltar.forEach((f) => f());
}

// Manda ao Plotly um ``mousedown`` de botão esquerdo no ponto ``x, y`` da
// camada de arraste ``alvo``. Ele segue o gesto pelos ``mousemove`` e
// ``mouseup`` reais e não volta a olhar botão nem tecla.
function apertarComEsquerdo(alvo, x, y, shiftKey = false) {
  alvo.dispatchEvent(new MouseEvent("mousedown", {
    bubbles: true, cancelable: true, view: window,
    clientX: x, clientY: y, button: 0, buttons: 1, shiftKey,
  }));
}

// Arrastar com o botão direito move o plano 2D. O Plotly decide no
// ``mousedown`` se é clique direito e, se for, ignora o arraste: aqui o
// ``mousedown`` direito é retido e, se o ponteiro andar, vira um esquerdo
// no ponto inicial (o modo do Plotly faz o resto; no modo zoom, Shift o
// troca por mover). Clique direito sem arraste não vira clique esquerdo,
// para não abrir o que está sob o ponteiro, e o menu de contexto que viria
// depois do arraste é suprimido.
function ligarArrasteComDireito(gd) {
  let inicio = null;
  let arrastou = false;
  const aoMover = (e) => {
    if (!inicio || Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) < LIMIAR_ARRASTE) return;
    const { alvo, x, y } = inicio;
    inicio = null;
    arrastou = true;
    document.removeEventListener("mousemove", aoMover, true);
    apertarComEsquerdo(alvo, x, y, gd._fullLayout?.dragmode === "zoom");
  };
  const aoSoltar = () => {
    inicio = null;
    document.removeEventListener("mousemove", aoMover, true);
    document.removeEventListener("mouseup", aoSoltar, true);
  };
  const aoApertar = (e) => {
    const alvo = e.button === 2 ? e.target.closest?.(".nsewdrag") : null;
    if (!alvo) return;
    e.stopPropagation();
    e.preventDefault();
    inicio = { alvo, x: e.clientX, y: e.clientY };
    arrastou = false;
    document.addEventListener("mousemove", aoMover, true);
    document.addEventListener("mouseup", aoSoltar, true);
  };
  const aoMenu = (e) => {
    if (!arrastou) return;
    arrastou = false;
    e.preventDefault();
  };
  gd.addEventListener("mousedown", aoApertar, true);
  gd.addEventListener("contextmenu", aoMenu, true);
  return () => {
    aoSoltar();
    gd.removeEventListener("mousedown", aoApertar, true);
    gd.removeEventListener("contextmenu", aoMenu, true);
  };
}

// Ctrl + arrastar desenha o retângulo de zoom no 2D. O Plotly faz o
// contrário (Ctrl força mover) e decide o modo no ``mousedown``, então
// trocar o ``dragmode`` não basta: o ``mousedown`` com Ctrl é retido e
// reenviado sem ele. Como o Shift do Plotly alterna mover e zoom, o
// reenvio leva Shift no modo mover e vai sem nada no modo zoom. Em outros
// modos (seleção, laço) o Ctrl fica com o Plotly.
function ligarZoomComCtrl(gd) {
  const aoApertar = (e) => {
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return;
    const alvo = e.target.closest?.(".nsewdrag");
    const modo = gd._fullLayout?.dragmode;
    if (!alvo || (modo !== "pan" && modo !== "zoom")) return;
    e.stopPropagation();
    e.preventDefault();
    apertarComEsquerdo(alvo, e.clientX, e.clientY, modo === "pan");
  };
  gd.addEventListener("mousedown", aoApertar, true);
  return () => gd.removeEventListener("mousedown", aoApertar, true);
}

// Ctrl + arrastar no 3D desenha um retângulo sobre a cena; ao soltar, a
// câmera vai ao centro dele e se aproxima na proporção do retângulo. O
// ``mousedown`` com Ctrl não chega ao Plotly, e os eventos seguintes são
// retidos na janela enquanto o gesto dura, porque a câmera do Plotly lê o
// botão também nos ``mousemove`` e giraria junto. Na projeção ortográfica
// a distância não muda a escala, então o Ctrl fica com o Plotly.
function ligarZoomComCtrl3d(gd) {
  let gesto = null;
  const iniciar = (e) => {
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey) || !e.target.closest?.(".gl-container")) return;
    const cena = gd._fullLayout?.scene?._scene;
    if (!cena?.container || cena.getCamera().projection?.type === "orthographic") return;
    e.stopPropagation();
    if (e.type !== "mousedown") return;
    e.preventDefault();
    const area = cena.container.getBoundingClientRect();
    gesto = { cena, area, x0: e.clientX, y0: e.clientY, caixa: criarCaixaDeZoom(cena.container) };
  };
  const cancelar = () => {
    gesto?.caixa.remove();
    gesto = null;
  };
  const aoEvento = (e) => {
    if (!gesto) return;
    e.stopPropagation();
    if (e.type === "mousemove") desenharCaixaDeZoom(gesto, retanguloNaCena(gesto, e));
    if (e.type !== "mouseup") return;
    const { cena } = gesto;
    const retangulo = retanguloNaCena(gesto, e);
    cancelar();
    if (retangulo.larguraPx > LIMIAR_ARRASTE && retangulo.alturaPx > LIMIAR_ARRASTE) {
      aproximarCamera(gd, cena, retangulo);
    }
  };
  gd.addEventListener("pointerdown", iniciar, true);
  gd.addEventListener("mousedown", iniciar, true);
  EVENTOS_RETIDOS_3D.forEach((tipo) => window.addEventListener(tipo, aoEvento, true));
  window.addEventListener("blur", cancelar);
  return () => {
    cancelar();
    gd.removeEventListener("pointerdown", iniciar, true);
    gd.removeEventListener("mousedown", iniciar, true);
    EVENTOS_RETIDOS_3D.forEach((tipo) => window.removeEventListener(tipo, aoEvento, true));
    window.removeEventListener("blur", cancelar);
  };
}

// Duplo clique na cena 3D volta à câmera com que a figura abriu, como o
// duplo clique no plano 2D devolve os eixos ao enquadramento original (o
// Plotly só faz isso no cartesiano). A câmera inicial é a ``viewInitial``
// que o Plotly guarda ao criar a cena (a do botão "última vista salva"),
// e não ``gd.layout``, que o componente pode reaproveitar num novo
// ``react`` já com a câmera do usuário. Sem ela, ``null`` devolve a padrão.
function ligarReenquadreComDuploClique3d(gd) {
  const aoDuploClique = (e) => {
    if (!e.target?.closest?.(".gl-container")) return;
    const inicial = gd._fullLayout?.scene?._scene?.viewInitial;
    const camera = inicial
      ? { "scene.camera": structuredClone(inicial) }
      : { "scene.camera.up": null, "scene.camera.eye": null, "scene.camera.center": null };
    importarPlotly().then((Plotly) => Plotly.relayout(gd, camera));
  };
  gd.addEventListener("dblclick", aoDuploClique);
  return () => gd.removeEventListener("dblclick", aoDuploClique);
}

// O retângulo de zoom do 3D, um div sem eventos dentro da cena.
function criarCaixaDeZoom(container) {
  const caixa = document.createElement("div");
  caixa.className = "plot-caixa-zoom-3d";
  container.appendChild(caixa);
  return caixa;
}

// Retângulo entre o ponto inicial do gesto e o ponteiro, limitado à cena:
// frações da área (0 a 1, origem no canto superior esquerdo) e tamanho em
// px. Frações, e não px, para valer sob qualquer escala da interface.
function retanguloNaCena({ area, x0, y0 }, e) {
  const fx = (x) => Math.min(1, Math.max(0, (x - area.left) / area.width));
  const fy = (y) => Math.min(1, Math.max(0, (y - area.top) / area.height));
  const [ax, bx] = [fx(x0), fx(e.clientX)].sort((p, q) => p - q);
  const [ay, by] = [fy(y0), fy(e.clientY)].sort((p, q) => p - q);
  return {
    x0: ax, x1: bx, y0: ay, y1: by,
    larguraPx: (bx - ax) * area.width, alturaPx: (by - ay) * area.height,
    aspecto: area.width / area.height,
  };
}

// Posiciona a caixa do gesto no retângulo, em porcentagem da cena.
function desenharCaixaDeZoom({ caixa }, r) {
  Object.assign(caixa.style, {
    left: `${r.x0 * 100}%`, top: `${r.y0 * 100}%`,
    width: `${(r.x1 - r.x0) * 100}%`, height: `${(r.y1 - r.y0) * 100}%`,
  });
}

// Aplica à cena a câmera que enquadra o retângulo.
function aproximarCamera(gd, cena, retangulo) {
  const fovy = cena.glplot?.fovy ?? FOVY_PADRAO_3D;
  const camera = cameraNoRetangulo(cena.getCamera(), retangulo, fovy);
  importarPlotly().then((Plotly) => Plotly.relayout(gd, { "scene.camera": camera }));
}

// Câmera que põe o centro do retângulo no meio da tela e o faz ocupar a
// cena: o centro e o olho andam juntos no plano da tela (na profundidade
// do centro atual, onde a meia altura visível é ``d·tan(fovy/2)``) e a
// distância encolhe pela maior fração do retângulo. Pontos mais perto ou
// mais longe que o centro ficam um pouco fora do enquadramento exato.
function cameraNoRetangulo(camera, r, fovy) {
  const vetor = (p) => [p.x, p.y, p.z];
  const ponto = ([x, y, z]) => ({ x, y, z });
  const centro = vetor(camera.center);
  const visada = subtrair(vetor(camera.eye), centro);
  const distancia = norma(visada);
  const frente = escalar(visada, -1 / distancia);
  const cima = normalizar(subtrair(vetor(camera.up), escalar(frente, produtoEscalar(vetor(camera.up), frente))));
  const direita = produtoVetorial(frente, cima);
  const meiaAltura = distancia * Math.tan(fovy / 2);
  const dx = ((r.x0 + r.x1) / 2 - 0.5) * 2 * meiaAltura * r.aspecto;
  const dy = -((r.y0 + r.y1) / 2 - 0.5) * 2 * meiaAltura;
  const novoCentro = somar(centro, somar(escalar(direita, dx), escalar(cima, dy)));
  const fator = Math.max(r.x1 - r.x0, r.y1 - r.y0, APROXIMACAO_MAXIMA_3D);
  return {
    ...camera,
    center: ponto(novoCentro),
    eye: ponto(somar(novoCentro, escalar(visada, fator))),
  };
}

// Operações de vetor 3D usadas pela câmera.
const somar = (a, b) => a.map((v, i) => v + b[i]);
const subtrair = (a, b) => a.map((v, i) => v - b[i]);
const escalar = (a, k) => a.map((v) => v * k);
const produtoEscalar = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const norma = (a) => Math.sqrt(produtoEscalar(a, a));
const normalizar = (a) => escalar(a, 1 / norma(a));
const produtoVetorial = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// Põe a mira no cursor enquanto o Ctrl (ou o Cmd) está apertado com o
// ponteiro sobre o gráfico. A tecla pode ter sido apertada fora dele ou
// fora da janela, por isso o estado também é relido a cada movimento.
function ligarCursorDoCtrl(gd) {
  let dentro = false;
  let apertado = false;
  const marcar = () => gd.classList.toggle(CLASSE_CTRL, dentro && apertado);
  const aoEntrar = (e) => {
    dentro = true;
    apertado = e.ctrlKey || e.metaKey;
    marcar();
  };
  const aoSair = () => {
    dentro = false;
    marcar();
  };
  const aoTecla = (e) => {
    if (e.key !== "Control" && e.key !== "Meta") return;
    apertado = e.type === "keydown";
    marcar();
  };
  const aoPerderFoco = () => {
    apertado = false;
    marcar();
  };
  gd.addEventListener("pointerenter", aoEntrar);
  gd.addEventListener("pointermove", aoEntrar);
  gd.addEventListener("pointerleave", aoSair);
  window.addEventListener("keydown", aoTecla, true);
  window.addEventListener("keyup", aoTecla, true);
  window.addEventListener("blur", aoPerderFoco);
  return () => {
    gd.removeEventListener("pointerenter", aoEntrar);
    gd.removeEventListener("pointermove", aoEntrar);
    gd.removeEventListener("pointerleave", aoSair);
    window.removeEventListener("keydown", aoTecla, true);
    window.removeEventListener("keyup", aoTecla, true);
    window.removeEventListener("blur", aoPerderFoco);
    gd.classList.remove(CLASSE_CTRL);
  };
}

// Mão fechada do apertar ao soltar, no 2D e no 3D. O ``pointerdown`` chega
// antes do ``mousedown`` que o Plotly escuta, e é aí que ele lê o cursor
// para a capa do arraste. O soltar é ouvido na janela, porque o arraste
// pode terminar fora do gráfico.
function ligarCursorDeArraste(gd) {
  const soltar = () => gd.classList.remove(CLASSE_ARRASTANDO);
  const aoApertar = (e) => {
    if ((e.button === 0 || e.button === 2) && e.target.closest?.(AREA_DO_GRAFICO)) {
      gd.classList.add(CLASSE_ARRASTANDO);
    }
  };
  gd.addEventListener("pointerdown", aoApertar, true);
  window.addEventListener("pointerup", soltar, true);
  window.addEventListener("blur", soltar);
  return () => {
    gd.removeEventListener("pointerdown", aoApertar, true);
    window.removeEventListener("pointerup", soltar, true);
    window.removeEventListener("blur", soltar);
    soltar();
  };
}
