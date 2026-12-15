// positions.js — memória da disposição dos nós das redes da Etapa 08 (Resultados).
//
// Sem isto, cada volta à aba sorteia um layout novo: a física parte de
// posições aleatórias e chega a um arranjo equivalente, mas diferente. O
// usuário que já tinha lido a rede — "o aglomerado da direita é o tema X" —
// perde a leitura toda ao voltar.
//
// As coordenadas voltam como PONTO DE PARTIDA. Com a física ligada, ela
// re-estabiliza a partir delas: vindo de um layout já estabilizado com os
// mesmos parâmetros, praticamente não mexe; se o usuário trocou um
// parâmetro, mexe, que é o certo. Com a rede congelada, o congelamento é
// salvo junto e volta com ela, e o desenho reaparece exatamente como ficou.
//
// A impressão digital é o que impede repor coordenadas de OUTRA rede: um
// corte de percentil diferente devolve outro conjunto de nós, e as
// coordenadas antigas empilhariam nó sobre nó.
//
// Onde os layouts moram e quando vão para o disco é assunto de
// ``layout_store.js``; aqui só se lê e se guarda.

import { guardarLayout, lerLayout as lerDoArmazem } from "./layout_store.js";

// djb2 — barata e suficiente: o risco aqui é colisão entre dois conjuntos
// de nós do mesmo tamanho, não ataque.
function hashDeTexto(texto) {
  let h = 5381;
  for (let i = 0; i < texto.length; i += 1) h = ((h * 33) ^ texto.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// Identidade do desenho: quantos nós, quantas ligações e quais rótulos.
function impressaoDaRede(data, rotuloDe) {
  if (!data?.nodes?.length) return null;
  const rotulos = data.nodes.map((n, i) => rotuloDe(n, i)).join("");
  return `${data.nodes.length}-${data.edges?.length ?? 0}-${hashDeTexto(rotulos)}`;
}

// Layout guardado para esta rede — ``{ posicoes, congelado, camera }`` — ou
// ``null``. ``camera`` só existe nas redes que a gravam (as de palavras).
function lerLayout(escopo, projectId, impressao) {
  if (!projectId || !impressao) return null;
  return lerDoArmazem(projectId, escopo, impressao);
}

// Coordenadas em inteiros: meio pixel de precisão não muda desenho nenhum
// e o arredondamento corta o JSON quase pela metade.
//
// Os ids vão explícitos porque ``getPositions()`` sem argumento devolve só
// os nós VISÍVEIS. Nó oculto (termos desligados, filtro) segue na física,
// preso aos vizinhos por molas: sem posição salva, renascia no centro e
// arrastava a rede inteira para lá assim que a simulação rodava.
function posicoesDaRede(network) {
  const cruas = network.getPositions(Object.keys(network.body.nodes));
  const posicoes = {};
  Object.keys(cruas).forEach((id) => {
    posicoes[id] = { x: Math.round(cruas[id].x), y: Math.round(cruas[id].y) };
  });
  return posicoes;
}

const SEM_MEMORIA = { congelar: () => {}, soltar: () => {} };

// Espera depois do último zoom antes de gravar a câmera: o zoom dispara um
// evento por passo da roda.
const ATRASO_DA_CAMERA_MS = 400;

// Zoom e enquadramento, lidos só com a rede à vista: oculta, o vis mede o
// canvas com tamanho zero e a câmera sairia sem sentido.
function cameraDaRede(network) {
  const container = network.body?.container;
  if (!container?.offsetWidth || !container?.offsetHeight) return null;
  const { x, y } = network.getViewPosition();
  return { x: Math.round(x), y: Math.round(y), scale: Number(network.getScale().toFixed(4)) };
}

// Repõe a câmera salva logo depois de a rede nascer e de novo ao fim da
// estabilização, quando o vis enquadraria a rede inteira por conta própria.
function restaurarCamera(network, camera) {
  if (!network || !camera) return;
  const repor = () => network.moveTo({ position: { x: camera.x, y: camera.y }, scale: camera.scale, animation: false });
  repor();
  network.once("stabilizationIterationsDone", repor);
}

// Liga a gravação aos momentos em que a disposição para de mudar: a física
// assentar, o usuário soltar um nó e o congelamento mudar (``congelar``).
// ``soltar`` grava uma última vez e desliga.
//
// ``assentada`` diz que a rede já nasce num desenho firme (restaurado ou
// congelado). Sem isso, ``soltar`` só grava depois da primeira
// estabilização: sair no meio da simulação guardaria um desenho pela
// metade, que a próxima abertura trataria como definitivo.
//
// Com ``camera``, o zoom e o enquadramento vão junto (gravados também ao
// fim de um zoom); oculta, a rede repete a última câmera vista.
function conectarMemoriaDePosicoes(network, { escopo, projectId, impressao, congelado = false, assentada = false, camera = false, cameraInicial = null }) {
  if (!network || !projectId || !impressao) return SEM_MEMORIA;
  let congeladoAtual = congelado;
  let assentou = assentada || congelado;
  let ultimaCamera = cameraInicial;
  let relogio = null;
  const gravar = () => {
    if (camera) ultimaCamera = cameraDaRede(network) ?? ultimaCamera;
    guardarLayout(projectId, escopo, impressao, {
      posicoes: posicoesDaRede(network),
      congelado: congeladoAtual,
      ...(camera && ultimaCamera ? { camera: ultimaCamera } : {}),
    });
  };
  const aoAssentar = () => {
    assentou = true;
    gravar();
  };
  const aoZoom = () => {
    clearTimeout(relogio);
    relogio = setTimeout(() => { if (assentou) gravar(); }, ATRASO_DA_CAMERA_MS);
  };
  network.on("stabilized", aoAssentar);
  network.on("dragEnd", gravar);
  if (camera) network.on("zoom", aoZoom);
  return {
    congelar: (valor) => {
      if (valor === congeladoAtual) return;
      congeladoAtual = valor;
      gravar();
    },
    soltar: () => {
      clearTimeout(relogio);
      if (assentou) gravar();
      network.off("stabilized", aoAssentar);
      network.off("dragEnd", gravar);
      if (camera) network.off("zoom", aoZoom);
    },
  };
}

// Repõe as coordenadas no DataSet antes de a rede ser criada — depois
// disso o vis já sorteou as suas. Nó sem memória fica sem ``x``/``y`` e é
// posicionado normalmente.
function aplicarPosicoes(visNodes, posicoes) {
  if (!posicoes) return;
  visNodes.update(
    visNodes.getIds().map((id) => {
      const guardada = posicoes[id];
      return guardada ? { id, x: guardada.x, y: guardada.y } : { id };
    })
  );
}

export {
  aplicarPosicoes,
  conectarMemoriaDePosicoes,
  impressaoDaRede,
  lerLayout,
  restaurarCamera,
};
