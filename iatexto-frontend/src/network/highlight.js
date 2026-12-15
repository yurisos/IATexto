// highlight.js — o que cada nó e cada ligação mostram, nas redes da
// Etapa 08 (Resultados).
//
// Três recursos disputam os mesmos campos (``opacity`` do nó,
// ``font.color``, ``color.opacity`` da aresta, ``hidden``): o destaque por
// vizinhança, o modo "só arestas" e os filtros de visualização. Quando
// cada um escrevia por conta própria, o último desfazia os anteriores.
// Aqui os três viram estado e uma única função de pintura deriva o visual
// dos três ao mesmo tempo.
//
// O destaque trabalha sobre um CONJUNTO de nós, não sobre um só: clicar
// equivale a selecionar apenas aquele, e marcar caixas na busca monta o
// conjunto. A rede se divide em três faixas — a vizinhança direta do
// conjunto fica como estava, a segunda vizinhança fica clara e o resto
// some. Some por ``opacity``, nunca tirando o nó da física: fora dela,
// a rede inteira se rearranjaria a cada clique, que é justamente o que
// atrapalha a leitura. Os FILTROS podem tirá-lo, mas só quando o usuário
// pede "reorganizar" — ali o rearranjo é o efeito desejado.
//
// Duas armadilhas do vis.js moldam o código. ``DataSet.update`` faz merge
// raso, então ``font`` precisa ser reescrito inteiro a cada atualização:
// mandar ``font: { color }`` sozinho descarta o tamanho e o contorno que
// o nó tinha. E ``Node.setValueRange`` recalcula ``font.size`` a partir
// de ``value`` sempre que ``scaling.label`` está ligado — nas redes de
// palavras, portanto, escrever um tamanho não adianta, e é por isso que
// ``labelSizeOf`` pode devolver ``null`` para dizer "deixa com a escala".

// Segunda faixa: visível o bastante para se ler o contorno da vizinhança
// indireta, apagada o bastante para não competir com a direta.
const NO_SEGUNDA = 0.3;
const ARESTA_SEGUNDA = 0.22;
const FONTE_SEGUNDA = 0.4;
const FONTE_OCULTA = "rgba(0,0,0,0)";

// Mesma cor, com alfa. Aceita ``#rgb``, ``#rrggbb`` e ``rgb()/rgba()``
// porque o contorno branco dos rótulos vem em ``rgb(255, 255, 255)`` e a
// cor da fonte em hexadecimal.
function comAlfa(cor, alfa) {
  if (typeof cor !== "string") return cor;
  if (cor[0] === "#") {
    const hex = cor.length === 4
      ? cor.slice(1).split("").map((c) => c + c).join("")
      : cor.slice(1, 7);
    const n = parseInt(hex, 16);
    if (Number.isNaN(n)) return cor;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alfa})`;
  }
  const numeros = cor.match(/[\d.]+/g);
  if (!numeros || numeros.length < 3) return cor;
  return `rgba(${numeros[0]},${numeros[1]},${numeros[2]},${alfa})`;
}

// Cor de fonte, contorno, opacidade, cor de aresta e adjacência como
// saíram da criação. É o que a restauração repõe: ler do DataSet na hora
// de restaurar devolveria o valor já atenuado. A opacidade entra aqui
// porque a rede de palavras por tópico usa uma por formato de nó (1 no
// círculo, 0,85 na caixa, 0,8 no texto) — repor 1 para todos achataria a
// distinção.
//
// A adjacência sai do próprio DataSet, e não de ``getConnectedNodes``: as
// três redes numeram nós e arestas a partir de zero, os dois espaços de id
// se sobrepõem, e a busca do vis resolve nós primeiro — perguntar pelos
// extremos de uma aresta devolveria os vizinhos do nó de mesmo número.
function capturarBase(visNodes, visEdges) {
  const fontColor = {};
  const fontStroke = {};
  const opacity = {};
  const vizinhos = {};
  const arestasDoNo = {};
  const edgeColor = {};
  const extremos = {};
  const idsDeNo = visNodes.getIds();
  const idsDeAresta = visEdges.getIds();
  idsDeNo.forEach((id) => {
    const no = visNodes.get(id);
    fontColor[id] = no?.font?.color;
    fontStroke[id] = no?.font?.strokeColor;
    opacity[id] = no?.opacity ?? 1;
    vizinhos[id] = new Set();
    arestasDoNo[id] = [];
  });
  idsDeAresta.forEach((id) => {
    const aresta = visEdges.get(id);
    edgeColor[id] = aresta?.color;
    extremos[id] = [aresta?.from, aresta?.to];
    vizinhos[aresta?.from]?.add(aresta?.to);
    vizinhos[aresta?.to]?.add(aresta?.from);
    arestasDoNo[aresta?.from]?.push(id);
    arestasDoNo[aresta?.to]?.push(id);
  });
  return {
    idsDeNo, idsDeAresta, fontColor, fontStroke, opacity,
    vizinhos, arestasDoNo, edgeColor, extremos,
  };
}

// Base nova depois de ``reestilizar``: o estilo dos nós e das arestas
// atualizados vem de ``nova``; os demais mantêm o da ``antiga``.
function baseReestilizada(antiga, nova, nos, arestas) {
  const idsDeNo = new Set(nos.map((n) => n.id));
  const idsDeAresta = new Set(arestas.map((a) => a.id));
  const mesclar = (campo, ids) => Object.fromEntries(
    Object.keys(nova[campo]).map((id) => [id, ids.has(Number(id)) || ids.has(id) ? nova[campo][id] : antiga[campo][id]]),
  );
  return {
    ...nova,
    fontColor: mesclar("fontColor", idsDeNo),
    fontStroke: mesclar("fontStroke", idsDeNo),
    opacity: mesclar("opacity", idsDeNo),
    edgeColor: mesclar("edgeColor", idsDeAresta),
  };
}

// As duas faixas de vizinhança do conjunto selecionado. A primeira inclui
// os próprios selecionados; a segunda, os vizinhos dos vizinhos que já não
// estão na primeira.
//
// A travessia só passa por nó visível: com as palavras desligadas na rede
// de tópicos, caminhar por elas mostraria dois tópicos como vizinhos por
// uma ligação que não está na tela.
function faixasDeVizinhanca(vizinhos, selecionados, visivel) {
  const primeira = new Set(selecionados);
  selecionados.forEach((id) => {
    vizinhos[id]?.forEach((v) => {
      if (visivel(v)) primeira.add(v);
    });
  });
  const segunda = new Set();
  primeira.forEach((id) => {
    vizinhos[id]?.forEach((v) => {
      if (visivel(v) && !primeira.has(v)) segunda.add(v);
    });
  });
  return { primeira, segunda };
}

// Destaque de uma rede já construída. Por padrão a opacidade normal de um
// nó é a que ele recebeu na criação; ``opacityOf`` existe para a rede de
// tópicos, onde ela é função do tipo e não do nó. ``labelSizeOf`` dá o
// tamanho de fonte da criação, ou ``null`` quando a escala cuida disso, e
// ``isVisible`` permite que a rede esconda categorias inteiras de nó por
// conta própria.
//
// Os ids do DataSet são a posição em ``data.nodes`` e ``data.edges``, e é
// por isso que o recorte dos filtros pode ser indexado por eles direto.
export function createHighlighter(network, visNodes, visEdges, opcoes = {}) {
  const { opacityOf, labelSizeOf = () => null, isVisible = () => true } = opcoes;
  let base = capturarBase(visNodes, visEdges);
  const opacidadeDe = opacityOf ?? ((id) => base.opacity[id]);
  let selecionados = [];
  let ocultos = false;
  let recorte = null;

  // Duas passadas, porque "nó sem ligação" depende das ligações e a
  // ligação depende dos nós: primeiro quem passa pelo próprio mérito,
  // depois quais ligações sobrevivem, e só então quem ficou solto.
  const resolverVisibilidade = () => {
    const passa = (id) => isVisible(id) && (recorte == null || recorte.noPassa(id));
    const arestasVivas = new Set();
    base.idsDeAresta.forEach((id) => {
      const [a, b] = base.extremos[id] ?? [];
      const filtrada = recorte != null && !recorte.arestaPassa(id);
      if (!filtrada && passa(a) && passa(b)) arestasVivas.add(id);
    });
    const soltos = new Set();
    if (recorte?.ocultarSoltos) {
      base.idsDeNo.forEach((id) => {
        if (!base.arestasDoNo[id]?.some((e) => arestasVivas.has(e))) soltos.add(id);
      });
    }
    const rearranja = Boolean(recorte?.reorganizar);
    const noVisivel = (id) => passa(id) && !soltos.has(id);
    return {
      noVisivel,
      arestaVisivel: (id) => arestasVivas.has(id),
      // Categoria desligada sai do layout como sempre saiu. Com
      // "reorganizar" ligado sai TUDO que sumiu — filtrado, solto ou
      // categoria —, porque a caixa quer dizer uma coisa só: o arranjo
      // responde ao que está escondido.
      noRemovido: (id) => (rearranja ? !noVisivel(id) : !isVisible(id)),
      // Nó que os filtros tiraram sai do DESENHO sempre (``hidden``), com
      // ou sem "reorganizar": só com opacidade 0 o vis ainda pintava o
      // contorno branco do rótulo e a caixa ficava como mancha branca sobre
      // as ligações. Escondido, ele segue na física (ver ``foraDaFisica``),
      // então o arranjo não se mexe enquanto "reorganizar" estiver
      // desligado.
      noFiltrado: (id) => !noVisivel(id),
      // Sair do layout é sair da FÍSICA, não do desenho: o vis monta a
      // lista da simulação filtrando por ``physics``, nunca por
      // ``hidden`` (``updatePhysicsData``). O nó escondido continuava
      // repelindo e puxando os que ficaram, o equilíbrio era o mesmo de
      // antes e a rede não se mexia um pixel — era isso que fazia
      // "reorganizar" parecer um botão morto.
      foraDaFisica: (id) => rearranja && !noVisivel(id),
    };
  };

  const invisivel = (id, fonteAtual, tamanho, removido, foraDaFisica) => ({
    id,
    hidden: Boolean(removido),
    physics: !foraDaFisica,
    opacity: 0,
    font: {
      ...fonteAtual,
      color: FONTE_OCULTA,
      ...(fonteAtual.strokeColor == null ? {} : { strokeColor: FONTE_OCULTA }),
      ...(tamanho == null ? {} : { size: 0 }),
    },
  });

  // O ``opacity`` do vis pinta o corpo do nó, não o rótulo. Em ``box`` o
  // corpo é só a moldura e em ``text`` não há corpo nenhum — sem levar o
  // mesmo alfa para a fonte e para o contorno dela, a marcação por
  // centralidade some justamente nesses dois formatos.
  const fonteComOpacidade = (id, fonteAtual, tamanho, alfa) => {
    const cor = base.fontColor[id];
    const contorno = base.fontStroke[id];
    return {
      ...fonteAtual,
      color: alfa == null ? cor : comAlfa(cor, alfa),
      ...(contorno == null ? {} : { strokeColor: alfa == null ? contorno : comAlfa(contorno, alfa) }),
      ...(tamanho == null ? {} : { size: tamanho }),
    };
  };

  const pintarNo = (nodesDS, id, faixas, vis) => {
    const fonteAtual = nodesDS.get(id)?.font || {};
    const tamanho = labelSizeOf(id);
    const faixa =
      faixas == null ? 1 : (faixas.primeira.has(id) && 1) || (faixas.segunda.has(id) && 2) || 3;
    if (ocultos || !vis.noVisivel(id) || faixa === 3) {
      return invisivel(id, fonteAtual, tamanho, vis.noRemovido(id) || vis.noFiltrado(id), vis.foraDaFisica(id));
    }
    if (faixa === 2) {
      return {
        id,
        hidden: false,
        physics: true,
        opacity: NO_SEGUNDA,
        font: fonteComOpacidade(id, fonteAtual, tamanho, FONTE_SEGUNDA),
      };
    }
    const proporcional = recorte?.opacidadeDoNo(id);
    return {
      id,
      hidden: false,
      physics: true,
      opacity: proporcional ?? opacidadeDe(id),
      font: fonteComOpacidade(id, fonteAtual, tamanho, proporcional),
    };
  };

  // Aresta ligada a um selecionado fica cheia; aresta que apenas toca a
  // primeira vizinhança fica clara; o resto some. Uma aresta entre dois
  // nós da segunda faixa não tem extremo na primeira e portanto some
  // junto. No modo proporcional a ligação vale o menor dos seus extremos
  // — ela não pode ser mais visível que a ponta mais fraca.
  const opacidadeDaAresta = (id, faixas) => {
    const [a, b] = base.extremos[id] ?? [];
    const opA = recorte?.opacidadeDoNo(a);
    const opB = recorte?.opacidadeDoNo(b);
    const cheia = opA == null && opB == null ? 1 : Math.min(opA ?? 1, opB ?? 1);
    if (faixas == null) return cheia;
    if (selecionados.includes(a) || selecionados.includes(b)) return cheia;
    if (faixas.primeira.has(a) || faixas.primeira.has(b)) return ARESTA_SEGUNDA;
    return 0;
  };

  const pintarAresta = (id, faixas, vis) => {
    const viva = vis.arestaVisivel(id);
    const [a, b] = base.extremos[id] ?? [];
    const removida = vis.noRemovido(a) || vis.noRemovido(b) || (recorte?.reorganizar && !viva);
    return {
      id,
      hidden: Boolean(removida),
      physics: !(recorte?.reorganizar && removida),
      color: {
        ...base.edgeColor[id],
        opacity: viva ? opacidadeDaAresta(id, faixas) : 0,
      },
    };
  };

  const pintar = () => {
    const nodesDS = network.body?.data?.nodes;
    const edgesDS = network.body?.data?.edges;
    if (!nodesDS || !edgesDS) return;
    const vis = resolverVisibilidade();
    const faixas = selecionados.length
      ? faixasDeVizinhanca(base.vizinhos, selecionados, (id) => vis.noVisivel(id))
      : null;
    nodesDS.update(nodesDS.getIds().map((id) => pintarNo(nodesDS, id, faixas, vis)));
    edgesDS.update(edgesDS.getIds().map((id) => pintarAresta(id, faixas, vis)));
  };

  return {
    // Recorta a rede em torno do conjunto; vazio devolve tudo ao normal.
    setSelecao(ids) {
      selecionados = ids || [];
      pintar();
    },
    // Alterna o modo "só arestas" preservando a seleção corrente.
    toggleHidden() {
      ocultos = !ocultos;
      pintar();
      return ocultos;
    },
    // Troca o recorte dos filtros. ``null`` mostra a rede inteira.
    //
    // Quem tira o nó da física é ``pintarNo``; aqui só se garante que a
    // simulação volte a rodar depois disso. Congelada ela não volta —
    // ``startSimulation`` não faz nada com ``physics.enabled`` em falso,
    // e congelado quer dizer congelado.
    setRecorte(novo) {
      const rearranja = Boolean(novo?.reorganizar);
      recorte = novo;
      pintar();
      if (rearranja) network.startSimulation();
    },
    // Repinta sem mudar o estado, para quando a rede mexer nos nós por
    // outro motivo e desfizer o destaque sem querer.
    repaint: pintar,
    // Troca a aparência de base (formato, tamanhos, cores) na rede viva e
    // repinta por cima dela o destaque, o "só arestas" e os filtros em
    // curso. ``nos`` e ``arestas`` são atualizações de DataSet com o
    // estilo inteiro: escrevem por cima da atenuação da pintura anterior,
    // e é desse estado limpo que a base nova é lida. Nó ou aresta fora da
    // atualização guarda a base que tinha: o DataSet dele ainda traz a
    // pintura atenuada.
    reestilizar(nos = [], arestas = []) {
      if (nos.length) visNodes.update(nos);
      if (arestas.length) visEdges.update(arestas);
      base = baseReestilizada(base, capturarBase(visNodes, visEdges), nos, arestas);
      pintar();
    },
  };
}
