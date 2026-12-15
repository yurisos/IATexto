// colors.js — derivação de cor compartilhada pelas redes vis.js.
//
// Espelham as funções homônimas do Python: a partir da cor de um tópico
// ou de uma comunidade, produzem os tons de preenchimento, borda, fonte e
// aresta usados pelos três grafos.

// Clareia uma cor hexadecimal aproximando-a do branco (espelho do Python)
function clarearCor(hex, fator) {
  const r = parseInt(hex.slice(1, 3), 16) || 0;
  const g = parseInt(hex.slice(3, 5), 16) || 0;
  const b = parseInt(hex.slice(5, 7), 16) || 0;
  const nr = Math.min(255, Math.round(r + (255 - r) * fator));
  const ng = Math.min(255, Math.round(g + (255 - g) * fator));
  const nb = Math.min(255, Math.round(b + (255 - b) * fator));
  return `#${nr.toString(16).padStart(2, "0")}${ng.toString(16).padStart(2, "0")}${nb.toString(16).padStart(2, "0")}`;
}

// Escurece uma cor hexadecimal reduzindo seus valores RGB (espelho do Python)
function escurecerCor(hex, fator) {
  const r = parseInt(hex.slice(1, 3), 16) || 0;
  const g = parseInt(hex.slice(3, 5), 16) || 0;
  const b = parseInt(hex.slice(5, 7), 16) || 0;
  const nr = Math.max(0, Math.round(r * (1 - fator)));
  const ng = Math.max(0, Math.round(g * (1 - fator)));
  const nb = Math.max(0, Math.round(b * (1 - fator)));
  return `#${nr.toString(16).padStart(2, "0")}${ng.toString(16).padStart(2, "0")}${nb.toString(16).padStart(2, "0")}`;
}

// Contraste das ligações (0 a 1), um controle por rede com o mesmo padrão
// em todas. Até o padrão, a cor do tópico ou da comunidade é clareada rumo
// ao branco por 1 − contraste (branco em 0); do padrão a 1, o trilho
// atravessa a cor pura e escurece até ESCURECER_LIGACAO_MAX. A opacidade
// fica reservada ao esmaecimento do realce.
const CONTRASTE_LIGACOES_PADRAO = 0.85;
const ESCURECER_LIGACAO_MAX = 0.35;

// Cinzas fixos: tópico–tópico, tópico–metadado (tracejado) e rede do
// corpus sem comunidades.
const COR_ARESTA_TOPICO_TOPICO = "#444444";
const COR_ARESTA_TOPICO_METADADO = "#666666";
const COR_ARESTA_SEM_COMUNIDADE = "#aaaaaa";
const TRACO_ARESTA_TOPICO_METADADO = [6, 5];

// Ponte de "Manter a rede conectada". Cor e espessura são as que a rede
// daria a qualquer ligação do tipo; só a NEGATIVA (similaridade abaixo de
// zero) se distingue, em tracejado de traços longos e juntos, contra o
// tracejado curto das variáveis. Quais ligações são pontes, o filtro
// "Pontes" do visualizador mostra.
const TRACO_PONTE = [50, 7];

// Atributos vis.js que a ponte sobrepõe ao estilo comum: na negativa, só o
// tracejado. A espessura vem da régua com sinal (``fracaoDaLargura``), sem
// piso: um piso deixava a negativa mais grossa que as positivas fracas. A
// ponte entra na física como qualquer ligação, com o comprimento pelo peso
// (``comprimentoDaLigacao``): a distância entre os pedaços vem do dado, e
// a negativa os segura longe.
function estiloDaPonte(peso) {
  if (Number(peso) >= 0) return {};
  return { dashes: TRACO_PONTE };
}

// Contraste lido do formulário, preso a [0, 1]; inválido cai no padrão.
function _naFaixa(contraste) {
  const n = Number(contraste);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : CONTRASTE_LIGACOES_PADRAO;
}

// Ligação na cor de um tópico ou comunidade, no contraste pedido. Acima do
// padrão interpola linearmente entre o clareamento do padrão (1 − padrão) e
// o escurecimento máximo, passando pela cor pura no caminho (≈0,9).
function corDaLigacao(cor, contraste) {
  const padrao = CONTRASTE_LIGACOES_PADRAO;
  const c = _naFaixa(contraste);
  if (c <= padrao) return clarearCor(cor, 1 - c);
  const t = (c - padrao) / (1 - padrao);
  const ajuste = (1 - padrao) * (1 - t) - ESCURECER_LIGACAO_MAX * t;
  return ajuste >= 0 ? clarearCor(cor, ajuste) : escurecerCor(cor, -ajuste);
}

// Cinza fixo no contraste pedido, escalado a partir do próprio tom: no
// padrão é o tom de sempre; abaixo clareia rumo ao branco (branco em 0);
// acima escurece até a metade da luminosidade em 1 (#444 → #222, #666 →
// #333, #aaa → #555). Todos na mesma proporção, então tópico–tópico segue
// mais escuro que tópico–metadado em qualquer ponto do trilho.
function cinzaDaLigacao(base, contraste) {
  const padrao = CONTRASTE_LIGACOES_PADRAO;
  const c = _naFaixa(contraste);
  if (c <= padrao) return clarearCor(base, (padrao - c) / padrao);
  return escurecerCor(base, 0.5 * (c - padrao) / (1 - padrao));
}

export {
  CONTRASTE_LIGACOES_PADRAO,
  COR_ARESTA_SEM_COMUNIDADE, COR_ARESTA_TOPICO_METADADO, COR_ARESTA_TOPICO_TOPICO,
  TRACO_ARESTA_TOPICO_METADADO, TRACO_PONTE,
  cinzaDaLigacao, clarearCor, corDaLigacao, escurecerCor, estiloDaPonte,
};
