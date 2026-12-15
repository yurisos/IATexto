// index.js — superfície pública dos componentes de rede.
//
// A Etapa 08 (Resultados) importa daqui. Os módulos internos — cards,
// modais, física, cores, vis — não são consumidos de fora desta pasta.

export { TopicNetworks } from "./topics.jsx";
export { esquecerNuvensDeTopico } from "./cards.jsx";
// A tabela de características do tópico (viz.jsx) reusa o modal de
// textos por metadado — mesmo gesto e mesma tela que a rede enriquecida.
export { DocumentTextModal, MetadataTextsModal, TopicTextsModal, WordTextsModal } from "./modals.jsx";
// Os gráficos da Etapa 08 abrem os documentos do tópico inicial do
// dendrograma pré-fusão e os de um ponto da série temporal.
export { PreFusionTopicModal, TimeSeriesPointModal } from "./modals.jsx";
// A moldura dos modais, para o dos termos mais próximos do mapa semântico
// (src/word_neighbors.jsx) ter o mesmo desenho.
export { TextsModal } from "./modals.jsx";
export { TotalWordNetworks } from "./words_corpus.jsx";
export { TopicWordNetworks } from "./words_topic.jsx";
