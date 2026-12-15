// scale.js — parâmetros de escala e visibilidade compartilhados pelas
// redes vis.js.

// Limiares de visibilidade de rótulo, aplicados a nós e arestas das três
// redes. Os defaults do vis (``drawThreshold: 5``, ``maxVisible: 30``)
// apagam rótulos cedo demais para os tamanhos de rede que o app produz.
//
// Os dois agem sobre a MESMA conta — a opacidade em ``Label._getColor``,
// ``1 - (drawThreshold - viewFontSize)`` —, não sobre o tamanho da fonte,
// que vem de ``block.font``:
//
//   * ``drawThreshold`` corta o zoom out: com ``fontSize × zoom`` entre 4
//     e 5 o rótulo esmaece, e abaixo de 4 o ``draw()`` retorna antes de
//     pintar. Numa rede grande, vista por inteiro, é o que fazia os
//     rótulos sumirem. Em 0 nada é escondido nem esmaecido por distância.
//   * ``maxVisible`` corta o zoom in: a partir de ``zoom ≥ 30/fontSize`` o
//     vis substitui ``viewFontSize`` por ``maxVisible / zoom``, que
//     encolhe conforme se aproxima até cruzar o ``drawThreshold`` — some
//     tudo a partir de zoom 7,5. Elevado, o corte deixa de existir.
//
// Se em zoom out extremo os rótulos virarem ruído visual, ``drawThreshold``
// de volta a 2 devolve um esmaecimento suave sem trazer o corte agressivo.
const LABEL_VISIBILITY = { drawThreshold: 0, maxVisible: 1e5 };

// Faixa de arrasto dos sliders de escala de nó e largura de aresta, igual
// nas três redes (tópicos, palavras do corpus, palavras por tópico) — o
// usuário pode escolher qualquer valor dentro dela. Nós nascem em 10–20. A
// largura das ligações nasce automática (``automaticos.js``); os pares de
// largura abaixo são os padrões de configurações gravadas antes disso, e a
// reserva de quem lê uma configuração incompleta. O mínimo do controle só
// faz diferença com o piso de tela baixo (``piso_das_ligacoes.js``).
const NODE_SCALE_SLIDER = { min: 1, max: 100 };
const NODE_SCALE_DEFAULT = { min: 10, max: 20 };
const EDGE_WIDTH_SLIDER = { min: 0.05, max: 10 };
const EDGE_WIDTH_STEP = 0.05;
const EDGE_WIDTH_TOPIC_DEFAULT = { min: 0.5, max: 2 };
const EDGE_WIDTH_OTHER_DEFAULT = { min: 0.2, max: 1 };

// Escala de exibição única das redes: o tamanho é ``mínimo + fração ×
// (máximo − mínimo)``, com a fração = valor ÷ maior do tipo (0 a 1). O
// mínimo do controle é o tamanho de um valor zero, não o do menor nó; com
// mínimo = máximo todos ficam iguais. Cada tipo de ligação tem a própria
// faixa; o vis.js, sozinho, normaliza ``value`` globalmente.

// Fração do maior para cada valor de uma lista, pelo valor absoluto e
// presa a 1. Ausente vale 0. Devolve a função, para não recalcular o maior
// a cada nó. O sinal da ponte negativa, quando importa, é reposto por
// ``fracaoComSinal`` (comprimento) ou tratado por ``fracaoDaLargura``.
function fracaoDoMaior(valores) {
  const maior = Math.max(0, ...valores.map((v) => Math.abs(Number(v) || 0)));
  return (valor) => (maior > 0 ? Math.min(1, Math.abs(Number(valor) || 0) / maior) : 0);
}

// Fração da espessura das ligações, numa régua com sinal: o maior peso sem
// as pontes vai ao máximo do controle e o menor de todos, se negativo, ao
// mínimo. Sem negativas é a fração do maior. Assim a ponte negativa nunca
// fica mais grossa que uma positiva, e quanto mais negativa, mais fina. A
// régua conta todas as ligações da rede, e não só as visíveis: o filtro
// "Pontes" não muda a espessura das outras.
function fracaoDaLargura(ligacoes) {
  const pesos = ligacoes.map((e) => Number(e.weight) || 0);
  const maior = Math.max(0, ...ligacoes.filter((e) => !e.bridge).map((e) => Number(e.weight) || 0));
  const menor = Math.min(0, ...pesos);
  const amplitude = maior - menor;
  return (valor) => (amplitude > 0 ? Math.min(1, Math.max(0, ((Number(valor) || 0) - menor) / amplitude)) : 0);
}

// Tamanho na faixa do controle, linear na fração também no ponto: pela
// raiz (área proporcional) os pontos ficavam parecidos demais.
function tamanhoNaFaixa(fracao, min, max) {
  return min + fracao * (max - min);
}

// Teto do expoente da largura. Com 3, pesos 10% distantes saem no máximo
// ~27% distantes na largura (0,9³ = 0,73): os controles ganham contraste
// sem que valores quase iguais pareçam muito diferentes.
const EXPOENTE_MAXIMO_DA_LARGURA = 3;

// Expoente que leva a positiva mais fraca ao piso (o mínimo do controle,
// ou a largura do peso zero se há pontes negativas), preso ao teto. Com
// piso = máximo, ou com todas as ligações iguais, vale 0.
function expoenteDaLargura(maisFraca, min, max) {
  if (!(max > min) || !(maisFraca < 1)) return 0;
  return Math.min(EXPOENTE_MAXIMO_DA_LARGURA, Math.log(min / max) / Math.log(maisFraca));
}

// Largura das ligações de um tipo, pelo peso, na régua com sinal
// (``fracaoDaLargura``) partida no peso zero. As positivas seguem uma
// potência, ``máximo × fração^γ``, com γ tal que a mais fraca caia na
// largura do peso zero: a mais forte fica no máximo, a razão entre duas
// larguras depende só da razão entre os pesos e a distância entre mínimo e
// máximo regula o contraste; com o teto de γ agindo, a mais fraca fica
// acima. As pontes negativas ficam no trecho linear abaixo, do mínimo (a
// mais negativa) até a largura do peso zero, ocupando na largura a mesma
// proporção que na régua. Assim a ordem dos pesos é a das larguras: a mais
// negativa abaixo da menos negativa, e esta abaixo de qualquer positiva.
// Sem negativas o peso zero cai no mínimo.
function escalaDaLargura(ligacoes, min, max) {
  const fracao = fracaoDaLargura(ligacoes);
  const zero = fracao(0);
  const piso = tamanhoNaFaixa(zero, min, max);
  const positivas = ligacoes.map((e) => Number(e.weight) || 0).filter((p) => p > 0).map(fracao);
  const maisFraca = positivas.length ? Math.min(...positivas) : 1;
  const gama = expoenteDaLargura(maisFraca, piso, max);
  return (peso) => {
    const f = fracao(peso);
    return f > zero ? Math.max(piso, max * f ** gama) : tamanhoNaFaixa(f, min, max);
  };
}

// ``customScalingFunction`` do vis.js para nós escalados por ``value``: a
// fração do maior, em vez do MinMax de fábrica.
function escalaPeloMaior() {
  return (_min, max, _total, valor) => (max > 0 ? Math.max(0, valor) / max : 0);
}

export {
  escalaDaLargura,
  escalaPeloMaior,
  fracaoDaLargura,
  fracaoDoMaior,
  EXPOENTE_MAXIMO_DA_LARGURA,
  tamanhoNaFaixa,
  LABEL_VISIBILITY,
  NODE_SCALE_SLIDER,
  NODE_SCALE_DEFAULT,
  EDGE_WIDTH_SLIDER,
  EDGE_WIDTH_STEP,
  EDGE_WIDTH_TOPIC_DEFAULT,
  EDGE_WIDTH_OTHER_DEFAULT,
};
