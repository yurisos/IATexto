// dendrograma_corte.js — o corte horizontal do dendrograma de fusão
//
// A fusão pelo dendrograma é uma operação só vista de dois lados: a
// distância em que a árvore é cortada e o número de tópicos que sobra.
// Este módulo faz as duas conversões sobre os dados de
// ``/results/dendrogram`` (folhas + junções do linkage do scipy), para que
// a figura e os campos da aba Fusão contem a mesma coisa.
//
// O UPGMA (``average``) é monotônico na distância e as junções vêm em ordem
// crescente, então unir as que ficam abaixo do corte, na ordem recebida,
// basta.

// Folhas (índices) sob cada nó: as ``n`` primeiras entradas são as folhas,
// as seguintes as junções, na numeração do scipy.
function folhasPorNo(dados) {
  const nFolhas = dados.leaves.length;
  const nos = dados.leaves.map((_, i) => [i]);
  dados.joins.forEach((j, idx) => {
    nos[nFolhas + idx] = [...nos[j.a], ...nos[j.b]];
  });
  return nos;
}

// Posição que cada grupo terá na lista de tópicos depois da fusão. O
// BERTopic renumera por tamanho, e a cor de um tópico é a da posição dele
// (``TOPIC_PALETTE[i]``): é ela que diz de que cor o grupo vai sair. Em
// empate de tamanho fica à frente o grupo com o menor número de tópico; o
// BERTopic não promete ordem nesse caso, então a prévia pode trocar as
// cores de dois grupos do mesmo tamanho.
function posicaoFinalDosGrupos(dados, grupoDaFolha) {
  const total = new Map();
  const menor = new Map();
  dados.leaves.forEach((folha, i) => {
    const g = grupoDaFolha[i];
    total.set(g, (total.get(g) || 0) + (folha.n_documents || 0));
    menor.set(g, Math.min(menor.has(g) ? menor.get(g) : Infinity, folha.n));
  });
  const ordem = [...total.keys()].sort((a, b) => total.get(b) - total.get(a) || menor.get(a) - menor.get(b));
  return new Map(ordem.map((g, i) => [g, i]));
}

// O que o corte em ``distancia`` produz: o grupo de cada folha (ids na
// ordem das folhas), o número de grupos, por junção o grupo em que ela
// caiu (``null`` acima do corte) e a posição final de cada grupo (ver
// ``posicaoFinalDosGrupos``). Distância zero ou nula não funde nada.
function agrupar(dados, distancia) {
  const nFolhas = dados.leaves.length;
  const pai = dados.leaves.map((_, i) => i);
  const raiz = (x) => {
    while (pai[x] !== x) {
      pai[x] = pai[pai[x]];
      x = pai[x];
    }
    return x;
  };
  const nos = folhasPorNo(dados);
  const corta = typeof distancia === "number" && distancia > 0;
  if (corta) {
    for (const j of dados.joins) {
      if (j.distance <= distancia) pai[raiz(nos[j.a][0])] = raiz(nos[j.b][0]);
    }
  }
  const idPorRaiz = new Map();
  const grupoDaFolha = new Array(nFolhas);
  const ordem = nos[nos.length - 1] || [];
  for (const folha of ordem) {
    const r = raiz(folha);
    if (!idPorRaiz.has(r)) idPorRaiz.set(r, idPorRaiz.size);
    grupoDaFolha[folha] = idPorRaiz.get(r);
  }
  const grupoDaJuncao = dados.joins.map((j) =>
    corta && j.distance <= distancia ? grupoDaFolha[nos[j.a][0]] : null,
  );
  return {
    grupoDaFolha,
    grupoDaJuncao,
    n: idPorRaiz.size || nFolhas,
    posicaoFinal: posicaoFinalDosGrupos(dados, grupoDaFolha),
  };
}

// A distância que deixa exatamente ``alvo`` tópicos: o meio do intervalo
// entre a junção que precisa entrar e a que não pode. Assim o corte fica
// longe das duas e a figura não oscila no limite.
function distanciaParaAlvo(dados, alvo) {
  const nFolhas = dados.leaves.length;
  const distancias = dados.joins.map((j) => j.distance).sort((a, b) => a - b);
  if (!distancias.length || alvo >= nFolhas) return 0;
  if (alvo <= 1) return distancias[distancias.length - 1] + 0.001;
  const ultima = nFolhas - alvo - 1;
  if (ultima >= distancias.length - 1) return distancias[distancias.length - 1] + 0.001;
  return (distancias[ultima] + distancias[ultima + 1]) / 2;
}

// Os grupos com mais de um tópico, na ordem das folhas: ``id`` identifica
// o grupo, ``posicao`` é a posição final que dá a cor dele (a mesma das
// junções na figura) e ``topicos`` são os números do modelo (não índices
// de folha).
function gruposDoCorte(dados, distancia) {
  const { grupoDaFolha, posicaoFinal } = agrupar(dados, distancia);
  const porGrupo = new Map();
  const ordem = folhasPorNo(dados)[dados.leaves.length + dados.joins.length - 1] || [];
  for (const folha of ordem) {
    const g = grupoDaFolha[folha];
    if (!porGrupo.has(g)) porGrupo.set(g, []);
    porGrupo.get(g).push(dados.leaves[folha].n);
  }
  return [...porGrupo.entries()]
    .filter(([, ns]) => ns.length > 1)
    .map(([id, topicos]) => ({ id, posicao: posicaoFinal.get(id), topicos }));
}

// A maior distância de junção, que é onde o eixo da figura termina.
function distanciaMaxima(dados) {
  return dados.joins.length ? Math.max(...dados.joins.map((j) => j.distance)) : 1;
}

// Onde o eixo da árvore de similaridade começa: 0,1 antes da junção mais
// baixa, arredondado para baixo a 0,05, nunca abaixo de 0. Na escala
// 1 − similaridade média, nem os tópicos mais parecidos se juntam perto
// de 0 (a 1ª junção fica em 0,4–0,6), e começar no 0 gastava quase metade
// da largura numa faixa vazia, onde um corte não funde nada.
function inicioDoEixo(menorJuncao) {
  if (!Number.isFinite(menorJuncao)) return 0;
  return Math.max(0, Math.floor((menorJuncao - 0.1) * 20 + 1e-9) / 20);
}

// A menor distância de junção dos dados do dendrograma.
function distanciaMinima(dados) {
  return dados.joins.length ? Math.min(...dados.joins.map((j) => j.distance)) : 0;
}

export { agrupar, distanciaMaxima, distanciaMinima, distanciaParaAlvo, folhasPorNo, gruposDoCorte, inicioDoEixo };
