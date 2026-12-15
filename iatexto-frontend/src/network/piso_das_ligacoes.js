// piso_das_ligacoes.js — espessura mínima das ligações na tela.
//
// O vis-network nunca desenha uma ligação com menos de 0,3 px na tela
// (``Math.max(largura, 0.3 / escala)`` em ``getFormattingValues`` da
// ligação). Com a rede inteira enquadrada o zoom fica bem abaixo de 1, e a
// maior parte das ligações cai nesse piso: saem todas iguais, e a diferença
// de peso some. Abaixo de um pixel o próprio canvas troca espessura por
// transparência, então um piso menor devolve a diferença como ligações mais
// claras, e ela acompanha o zoom sem nenhum recálculo.
//
// O vis não exporta a classe da ligação: ela é lida da primeira ligação
// de uma rede montada, e o método é trocado uma vez, para todas as redes.
// Se o método deixar de existir numa versão nova, nada é trocado e o piso
// de fábrica continua valendo.

// Espessura mínima na tela, em px.
const PISO_PX = 0.05;

const TROCADO = Symbol.for("iatexto.pisoDasLigacoes");

// Largura sob seleção ou hover, com o ajuste do vis (função ou acréscimo).
function larguraRealcada(base, ajuste) {
  if (typeof ajuste === "function") return ajuste(base);
  if (typeof ajuste === "number") return base + ajuste;
  return base;
}

// Largura que o vis desenharia sem o piso de fábrica, no estado da ligação.
function larguraSemPiso(ligacao) {
  const { width, selectionWidth, hoverWidth } = ligacao.options;
  if (ligacao.selected) return larguraRealcada(width, selectionWidth);
  if (ligacao.hover) return larguraRealcada(width, hoverWidth);
  return width;
}

// Troca o piso no método da classe da ligação do vis (``proto``). Com
// ``chosen`` próprio na seleção ou no hover o vis não aplica piso, e o
// valor fica como veio. Devolve se o método está trocado.
function baixarPisoNoPrototipo(proto) {
  const original = proto?.getFormattingValues;
  if (typeof original !== "function") return false;
  if (proto[TROCADO]) return true;
  proto.getFormattingValues = function getFormattingValues(...args) {
    const valores = original.apply(this, args);
    if ((this.selected || this.hover) && this.chooser !== true) return valores;
    valores.width = Math.max(larguraSemPiso(this), PISO_PX / this.body.view.scale);
    return valores;
  };
  proto[TROCADO] = true;
  return true;
}

// Baixa o piso a partir de uma rede montada; sem ligações, não há de onde
// ler a classe, e a próxima rede tenta de novo.
function baixarPisoDasLigacoes(network) {
  const ligacao = Object.values(network?.body?.edges ?? {})[0];
  return ligacao ? baixarPisoNoPrototipo(Object.getPrototypeOf(ligacao)) : false;
}

export { PISO_PX, baixarPisoDasLigacoes, baixarPisoNoPrototipo };
