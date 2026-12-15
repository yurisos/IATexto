// interaction.js — resolução dos cliques no canvas das redes da Etapa 08 (Resultados).
//
// O vis entrega ``click`` ANTES de ``doubleClick``, e duas vezes: o
// segundo toque de um duplo-clique também é um clique. Resolvendo o
// clique na hora, o duplo-clique abriria o cartão por cima do modal que o
// primeiro toque tinha acabado de abrir. Aqui o clique simples só é
// resolvido depois da janela do duplo-clique, e o duplo-clique a cancela.
//
// Arrastar também não é clique. O vis já exige um toque curto e parado
// (9px de folga), mas ``dragging`` fecha a porta para o caso de o
// ponteiro escorregar dentro dessa folga e o menu fechar sozinho. Os
// gestos que o vis não reconhece (botão direito, seleção por área) moram
// em ``gestos.js`` e respondem pela mesma regra através de ``ocupado``.
// Com Ctrl ou Shift (o modo seleção), o esquerdo nem chega ao vis:
// ``gestos.js`` o barra e resolve ele mesmo o clique e a elipse.
import { conectarGestos, fecharBalao, marcarSelecao } from "./gestos.js";

// 300ms é o intervalo entre toques que o Hammer — o reconhecedor de
// gestos dentro do vis — aceita como duplo-clique. A folga cobre o
// arredondamento do segundo toque.
const ESPERA_DUPLO = 320;

// Tempo depois de um arrasto em que um clique ainda é resíduo dele. Um
// carimbo em vez de um sinalizador: o sinalizador ficaria preso ligado
// quando o arrasto não produzisse clique nenhum — que é o caso comum — e
// engoliria o clique seguinte, esse legítimo.
const RESIDUO_DE_ARRASTO = 100;

// Nó ou ligação sob o ponteiro do evento. ``evt.nodes`` e ``evt.edges``
// não servem: o vis os tira da SELEÇÃO dele, que espelha a do app
// (``marcarSelecao``), e no ``doubleClick`` ele nem a atualiza pelo ponto.
// Lendo dali, o duplo clique no fundo abria o cartão do nó selecionado.
function itemSob(network, evt) {
  const p = evt?.pointer?.DOM;
  if (!p) return { no: null, aresta: null };
  const no = network.getNodeAt(p) ?? null;
  const aresta = no == null ? network.getEdgeAt(p) ?? null : null;
  return { no, aresta };
}

// Liga os cliques do vis e os gestos de ``gestos.js``. ``visNodes`` é o
// DataSet dos nós, que a área consulta para saber o que está pintado.
// Devolve a função que solta tudo, para o cleanup do efeito que monta a
// rede: sem ela, um clique dado no instante da troca de aba dispararia
// sobre componentes já desmontados.
function conectarCliques(network, acoes, visNodes) {
  let pendente = null;
  let arrastou = false;
  let fimDoArrasto = 0;
  const gestos = conectarGestos(network, visNodes, acoes);

  const cancelar = () => {
    if (pendente != null) clearTimeout(pendente);
    pendente = null;
  };

  // Sem nó arrastado, é o vis movendo a vista (esquerdo no fundo): conta
  // como o usuário mexer na vista, igual ao arraste com o direito.
  network.on("dragging", (evt) => {
    if (!arrastou && !evt?.nodes?.length) acoes.aoMoverVista?.();
    arrastou = true;
    cancelar();
  });

  network.on("dragEnd", () => {
    if (arrastou) fimDoArrasto = Date.now();
    arrastou = false;
  });

  network.on("click", (evt) => {
    cancelar();
    if (gestos.ocupado() || Date.now() - fimDoArrasto < RESIDUO_DE_ARRASTO) return;
    const { no, aresta } = itemSob(network, evt);
    pendente = setTimeout(() => {
      pendente = null;
      if (no != null || aresta != null) fecharBalao(network);
      if (no != null) acoes.aoNo?.(no);
      else if (aresta != null) acoes.aAresta?.(aresta);
      else acoes.aoFundo?.();
    }, ESPERA_DUPLO);
  });

  network.on("doubleClick", (evt) => {
    cancelar();
    if (gestos.ocupado()) return;
    fecharBalao(network);
    const { no, aresta } = itemSob(network, evt);
    if (no != null) acoes.aoDuploNo?.(no);
    else if (aresta != null) acoes.aoDuploAresta?.(aresta);
    else acoes.aoDuploFundo?.();
  });

  // O toque e o arraste trocam a seleção interna do vis pelo item tocado
  // (é dela que ``click`` tira ``nodes`` e ``edges``). Ligado por último,
  // para rodar depois dos handlers acima: a seleção do app volta a ser a
  // marcada.
  const remarcar = () => marcarSelecao(network, acoes.selecionados?.());
  const eventosQueSelecionam = ["click", "doubleClick", "hold", "dragEnd"];
  eventosQueSelecionam.forEach((ev) => network.on(ev, remarcar));

  return () => {
    cancelar();
    gestos.soltar();
    eventosQueSelecionam.forEach((ev) => network.off(ev, remarcar));
  };
}

export { conectarCliques };
