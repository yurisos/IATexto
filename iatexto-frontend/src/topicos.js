// topicos.js — numeração e rótulo de EXIBIÇÃO dos tópicos.
//
// O backend numera como o BERTopic numera: ``-1`` para os não
// classificados e ``0..K-1`` para os tópicos. O app mostra ``1..K``, e os
// não classificados aparecem por nome, sem número. A conversão acontece
// exclusivamente no instante em que o número vira caractere na tela.
//
// O que NÃO passa por aqui: o campo ``n`` de um payload, o ``topic_n`` que
// abre um modal, o parâmetro de uma rota e as chaves ``"Tópico N"`` da
// tabela de χ². Esses são o dado, e o dado é cru: renumerá-los quebra em
// silêncio quem os consulta.
//
// ``indiceDeTopicos`` é a única fonte de rótulo do app: resolve por
// ``topic_n`` contra a lista viva de ``/results/topics``, de modo que um
// rename na Etapa 07 aparece em toda tela na releitura seguinte — sem
// depender de a rede ou a figura terem sido remontadas.

// FONTE ÚNICA da paleta categórica: o mesmo JSON que o backend lê como
// ``CORES_CLASSES``. Reexportada por ``wizard_ui.jsx``, que era onde ela
// morava antes de o índice de tópicos precisar dela aqui.
import TOPIC_PALETTE from "../../iatexto/src/iatexto/config/topic_palette.json";
import i18n from "./i18n/index.js";

const TOPICO_OUTLIER = -1;
const COR_OUTLIER = "#5c636e";

// Rótulo dos não classificados, via i18n no instante da chamada (render) —
// módulo não-React, mesmo padrão do api.js; constante congelaria o idioma.
function rotuloOutlier() {
  return i18n.t("common:topics.unclassified");
}


// O número que o analista lê. ``null`` para os não classificados, que não
// têm número — quem exibe decide entre o rótulo e um traço.
function numeroDeExibicao(n) {
  if (n == null) return null;
  const numero = Number(n);
  return numero === TOPICO_OUTLIER ? null : numero + 1;
}

// O número já formatado, com o nome dos não classificados no lugar do
// número que eles não têm. Sem zero à esquerda: o tópico 7 é "7", não
// "07" — quem precisa de coluna alinhada resolve no CSS, não no texto.
function numeroFormatado(n, { outlier } = {}) {
  const numero = numeroDeExibicao(n);
  return numero == null ? (outlier ?? rotuloOutlier()) : String(numero);
}

// "Tópico 3" — o fallback de todo lugar que compunha `Tópico ${n}`.
function nomeDeTopico(n) {
  const numero = numeroDeExibicao(n);
  return numero == null ? rotuloOutlier() : i18n.t("common:topics.topicN", { n: numero });
}

// Cor de cada tópico, na mesma convenção do resto do app: a paleta
// categórica indexada pela POSIÇÃO do tópico na lista, não pelo seu
// número. Um tópico excluído desloca os números mas não a posição na
// lista — indexar por ``tp.n`` faria a cor pular a cada exclusão; a
// posição é o que faz a barra de coerência, a rede, os cards e o UMAP
// baterem na mesma cor para o mesmo tópico.
function mapaDeCoresDeTopico(topics) {
  const mapa = {};
  (topics || []).forEach((tp, i) => { mapa[tp.n] = TOPIC_PALETTE[i % TOPIC_PALETTE.length]; });
  return mapa;
}

// Índice de exibição a partir da lista viva de tópicos: número, rótulo,
// título (número + rótulo), cor, o ``TopicSummary`` inteiro e a tag por
// documento. É o que rail, abas, cards, tooltips, modais, redes e
// coerência consultam — nenhum deles resolve rótulo por conta própria.
function indiceDeTopicos(availableTopics) {
  const cores = mapaDeCoresDeTopico(availableTopics);
  const porNumero = {};
  (availableTopics || []).forEach((tp) => { porNumero[tp.n] = tp; });

  const cor = (n) => (Number(n) === TOPICO_OUTLIER ? COR_OUTLIER : cores[n] || "#5a7a8c");
  const rotulo = (n) => (
    Number(n) === TOPICO_OUTLIER ? rotuloOutlier() : (porNumero[n]?.label || nomeDeTopico(n))
  );

  return {
    cor,
    rotulo,
    numero: numeroDeExibicao,
    numeroFormatado,
    info: (n) => porNumero[n] || null,
    // "3 · saúde - hospital" — o número e o nome numa linha só, para
    // subtítulo de modal e legenda.
    titulo: (n) => (
      Number(n) === TOPICO_OUTLIER ? rotuloOutlier() : `${numeroDeExibicao(n)} · ${rotulo(n)}`
    ),
    // Só o número (ou o nome dos não classificados) — a tag do item na
    // aba "Corpus geral" ocupa o lugar estreito da linha de escore, e o
    // rótulo completo já está na aba e no subtítulo do modal.
    tag: (n) => ({ label: numeroFormatado(n), color: cor(n) }),
  };
}

// Mapa ``topic_n -> rótulo corrente``, para os pontos que precisam de um
// dicionário simples em vez do índice inteiro (legenda de rede colorida
// por tópico de pertença, títulos da matriz de coerência).
function mapaDeTitulosDeTopico(availableTopics) {
  const mapa = {};
  (availableTopics || []).forEach((tp) => { mapa[tp.n] = tp.label; });
  return mapa;
}

export {
  COR_OUTLIER,
  TOPICO_OUTLIER,
  TOPIC_PALETTE,
  indiceDeTopicos,
  mapaDeCoresDeTopico,
  mapaDeTitulosDeTopico,
  nomeDeTopico,
  numeroDeExibicao,
  numeroFormatado,
  rotuloOutlier,
};
