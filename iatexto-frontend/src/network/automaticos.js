// automaticos.js — valores automáticos da aparência das redes.
//
// Largura e contraste das ligações ficam vazios (``null``) na configuração
// até o usuário escolher um número: vazio é automático, calculado pela rede
// que está na tela. O formulário mostra o valor calculado, e "Redefinir"
// devolve o campo ao automático.
//
// A largura acompanha o tamanho típico do nó (uma fração dele), e não o
// zoom: assim a proporção entre rótulos e ligações é a mesma em qualquer
// zoom, e a diferença entre ligações fracas e fortes com a rede inteira na
// tela vem do piso baixo (``piso_das_ligacoes.js``). A densidade afina as
// ligações e as clareia: centenas de linhas no mesmo tom viram uma massa
// cinza. A mola da física segue o tamanho dos nós pela mesma razão: mudar o
// tamanho não deve pedir um ajuste da física.

import { CONTRASTE_LIGACOES_PADRAO } from "./colors.js";
import { camposDaEscalaDaPalavra, tamanhoTipicoDaPalavra } from "./node_style.js";
import { EDGE_WIDTH_OTHER_DEFAULT, EDGE_WIDTH_SLIDER, EDGE_WIDTH_TOPIC_DEFAULT, NODE_SCALE_DEFAULT } from "./scale.js";

// Grau médio a partir do qual a rede afina e clareia as ligações. Uma
// árvore máxima tem grau médio perto de 2.
const GRAU_DE_REFERENCIA = 2;

// Largura da ligação mais forte como fração do tamanho típico do nó, numa
// rede com o grau de referência.
const LARGURA_POR_TAMANHO = 0.06;

// Passo dos valores calculados, o mesmo dos controles de largura.
const PASSO_DA_LARGURA = 0.05;

// Clareamento por duplicação do grau médio, e o contraste mais baixo a que
// a densidade leva.
const CONTRASTE_POR_DOBRO = 0.12;
const CONTRASTE_MINIMO = 0.45;

// Faixa da escala da mola pelo tamanho dos nós.
const ESCALA_DA_MOLA = { min: 0.5, max: 3 };

// Grau médio da rede: duas pontas por ligação, divididas pelos nós. Sem
// rede na tela (``null``), 0: a rede é tratada como esparsa.
function grauMedio(resumo) {
  const nos = resumo?.nos ?? 0;
  return nos > 0 ? (2 * (resumo.ligacoes ?? 0)) / nos : 0;
}

// Quantas vezes a rede é mais densa que a de referência (1 no mínimo).
function densidadeRelativa(grau) {
  return Math.max(1, grau / GRAU_DE_REFERENCIA);
}

function arredondarLargura(valor) {
  const passos = Math.round(valor / PASSO_DA_LARGURA) * PASSO_DA_LARGURA;
  return Math.round(Math.min(EDGE_WIDTH_SLIDER.max, Math.max(EDGE_WIDTH_SLIDER.min, passos)) * 100) / 100;
}

// Par mín./máx. da largura para nós de ``tamanho`` típico. ``razao`` é o
// mínimo como fração do máximo: ela fixa o contraste entre a ligação mais
// fraca e a mais forte.
function larguraAutomatica(grau, tamanho, razao) {
  const max = arredondarLargura((LARGURA_POR_TAMANHO * tamanho) / Math.sqrt(densidadeRelativa(grau)));
  return { min: arredondarLargura(max * razao), max };
}

// Contraste das ligações: o padrão numa rede esparsa, mais claro a cada
// duplicação do grau médio.
function contrasteAutomatico(grau) {
  const c = CONTRASTE_LIGACOES_PADRAO - CONTRASTE_POR_DOBRO * Math.log2(densidadeRelativa(grau));
  return Math.round(Math.max(CONTRASTE_MINIMO, c) * 100) / 100;
}

// Escala da mola: tamanho típico atual ÷ o do padrão do formato, presa à
// faixa. Com os tamanhos padrão vale 1, e a física fica como está.
function escalaDaMola(tamanho, tamanhoPadrao) {
  if (!(tamanho > 0) || !(tamanhoPadrao > 0)) return 1;
  return Math.min(ESCALA_DA_MOLA.max, Math.max(ESCALA_DA_MOLA.min, tamanho / tamanhoPadrao));
}

// ``cfg`` com cada campo vazio trocado pelo automático de ``automaticos``.
// Num par em que só o mínimo foi escolhido, o máximo automático sobe até ele.
function comAutomaticos(cfg, automaticos, pares = []) {
  const out = { ...cfg };
  for (const [campo, valor] of Object.entries(automaticos)) {
    if (out[campo] == null || out[campo] === "") out[campo] = valor;
  }
  for (const [a, b] of pares) {
    if (typeof out[a] === "number" && typeof out[b] === "number" && out[b] < out[a]) out[b] = out[a];
  }
  return out;
}

// Mínimo da largura como fração do máximo: nas redes de palavras, entre
// tópico e palavra e entre tópico e variável; entre dois tópicos a faixa é
// mais estreita e a ligação, mais grossa (é ela que desenha a estrutura).
const RAZAO_DA_LARGURA = 0.2;
const RAZAO_ENTRE_TOPICOS = 0.25;
const LARGURA_ENTRE_TOPICOS = 1.5;

// Média de um par mín./máx., com o padrão no lugar do que faltar.
function mediaDoPar(min, max) {
  return ((min ?? NODE_SCALE_DEFAULT.min) + (max ?? NODE_SCALE_DEFAULT.max)) / 2;
}

// Tamanho típico do nó numa rede de palavras, no formato escolhido.
function tamanhoDaPalavra(cfg) {
  const [kMin, kMax] = camposDaEscalaDaPalavra(cfg.formato_nodes);
  const media = mediaDoPar(cfg[kMin], cfg[kMax]);
  return tamanhoTipicoDaPalavra(cfg.formato_nodes, media, media);
}

// Automáticos de uma rede de palavras (do corpus ou de um tópico).
// ``resumo`` é ``{ nos, ligacoes }`` da rede desenhada.
function automaticosDasPalavras(cfg, resumo) {
  const grau = grauMedio(resumo);
  const { min, max } = larguraAutomatica(grau, tamanhoDaPalavra(cfg), RAZAO_DA_LARGURA);
  return { min_edge_width: min, max_edge_width: max, contraste_ligacoes: contrasteAutomatico(grau) };
}

// Escala da mola de uma rede de palavras.
function escalaDaMolaDasPalavras(cfg) {
  const media = mediaDoPar(null, null);
  return escalaDaMola(tamanhoDaPalavra(cfg), tamanhoTipicoDaPalavra(cfg.formato_nodes, media, media));
}

// Automáticos da rede de tópicos. A régua é o corpo de letra médio da
// palavra, o nó mais numeroso; a variável divide a faixa com a palavra.
function automaticosDosTopicos(cfg, resumo) {
  const grau = grauMedio(resumo);
  const tamanho = mediaDoPar(cfg.min_scale_word, cfg.max_scale_word);
  const entreTopicos = larguraAutomatica(grau, tamanho * LARGURA_ENTRE_TOPICOS, RAZAO_ENTRE_TOPICOS);
  const comTopico = larguraAutomatica(grau, tamanho, RAZAO_DA_LARGURA);
  return {
    min_edge_tt: entreTopicos.min, max_edge_tt: entreTopicos.max,
    min_edge_tw: comTopico.min, max_edge_tw: comTopico.max,
    min_edge_tm: comTopico.min, max_edge_tm: comTopico.max,
    contraste_ligacoes: contrasteAutomatico(grau),
  };
}

// Escala da mola da rede de tópicos: a maior entre a da palavra e a do
// tópico no formato dele. O tópico em nuvem fica de fora: a ligação já
// ganha no comprimento o raio da nuvem.
function escalaDaMolaDosTopicos(cfg) {
  const padrao = mediaDoPar(null, null);
  const palavra = escalaDaMola(mediaDoPar(cfg.min_scale_word, cfg.max_scale_word), padrao);
  const formato = cfg.formato_topico ?? "dot";
  if (formato === "nuvem") return palavra;
  const topico = formato === "box"
    ? escalaDaMola(mediaDoPar(cfg.min_scale_topico_box, cfg.max_scale_topico_box), padrao)
    : escalaDaMola(mediaDoPar(cfg.min_scale_topic, cfg.max_scale_topic), padrao);
  return Math.max(palavra, topico);
}

// Configurações gravadas antes do automático trazem os padrões antigos
// escritos: cada grupo que ainda está todo neles volta ao automático.
function semPadroesAntigos(cfg, grupos) {
  const out = { ...cfg };
  for (const grupo of grupos) {
    if (Object.entries(grupo).every(([campo, valor]) => out[campo] === valor)) {
      Object.keys(grupo).forEach((campo) => { out[campo] = null; });
    }
  }
  return out;
}

// Padrões antigos das redes de palavras e da rede de tópicos.
const PADROES_ANTIGOS_DAS_PALAVRAS = [
  { min_edge_width: EDGE_WIDTH_OTHER_DEFAULT.min, max_edge_width: EDGE_WIDTH_OTHER_DEFAULT.max },
  { contraste_ligacoes: CONTRASTE_LIGACOES_PADRAO },
];
const PADROES_ANTIGOS_DOS_TOPICOS = [
  { min_edge_tt: EDGE_WIDTH_TOPIC_DEFAULT.min, max_edge_tt: EDGE_WIDTH_TOPIC_DEFAULT.max },
  { min_edge_tw: EDGE_WIDTH_OTHER_DEFAULT.min, max_edge_tw: EDGE_WIDTH_OTHER_DEFAULT.max },
  { min_edge_tm: EDGE_WIDTH_OTHER_DEFAULT.min, max_edge_tm: EDGE_WIDTH_OTHER_DEFAULT.max },
  { contraste_ligacoes: CONTRASTE_LIGACOES_PADRAO },
];

export {
  PADROES_ANTIGOS_DAS_PALAVRAS,
  PADROES_ANTIGOS_DOS_TOPICOS,
  automaticosDasPalavras,
  automaticosDosTopicos,
  comAutomaticos,
  contrasteAutomatico,
  escalaDaMola,
  escalaDaMolaDasPalavras,
  escalaDaMolaDosTopicos,
  grauMedio,
  larguraAutomatica,
  semPadroesAntigos,
};
