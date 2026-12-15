// staticApi.js — API do viewer standalone (pacote de resultados exportado).
//
// Espera ``window.__IATEXTO_PACKAGE__ = { projeto, files: {...} }`` embutido
// no HTML pela montagem do pacote (backend, ``api/internal/package.py`` +
// a etapa que gera o .zip). Cada chave de ``files`` é o mesmo caminho que
// ``collect_export_payload`` usa no backend; entradas ``.json`` já chegam
// PARSEADAS (objetos/arrays JS) — o parsing inteiro acontece uma vez, ao
// avaliar o ``<script>`` inline que define ``window.__IATEXTO_PACKAGE__``,
// não aqui. Entradas ``.svg``/``.csv`` são strings.
//
// Contrato: cada método espelha nome e forma de retorno do método
// correspondente em ``api.js``, mas ignora todo parâmetro que mudaria o
// resultado ao vivo (largura/altura, sample, filtros de rede, config de
// AFC/UMAP/série temporal...) — o pacote tem UMA única captura de cada
// visualização, feita no momento da exportação. Onde o vivo pagina/filtra
// no servidor (χ², textos representativos), este shim faz o mesmo em
// memória sobre o conjunto completo já embutido, para que a tabela/painel
// continue funcionando (busca, ordenação, páginas) sem rede.
//
// Busca de texto por palavra (tabela de Vocabulário, rede de tópicos) e
// por metadado (aba Variáveis associadas, rede de tópicos) REAPROVEITAM
// os mesmos 100 textos representativos por tópico já embutidos quando o
// pacote foi exportado com "incluir textos" — ``data/topics/{n}/
// texts.json`` já traz ``spans`` (para achar a palavra no texto) e
// ``metadata`` (para achar a categoria, ver ``extract_highlighted_texts``
// no backend). É uma aproximação: só filtra entre os 100 já capturados,
// não o corpus inteiro como o vivo faz — mas é a mesma fonte de dados, e
// bate exatamente o que a aba "Textos representativos" já faz offline.
//
// O que NÃO tem equivalente offline (busca por coocorrência de um par de
// palavras, e as variantes sem recorte de tópico — corpus geral, que não
// tem um "texts.json" próprio embutido — além de recálculo de coerência
// e downloads que o vivo gera sob demanda) rejeita com uma mensagem
// clara — os componentes que os chamam (``texts_panel.jsx`` e afins) já
// tratam rejeição como um aviso inline, não como erro fatal (verificado
// em viz.jsx/network/*).

import { ApiError } from "../api.js";
import i18n from "../i18n/index.js";
import { numeroDeExibicao } from "../topicos.js";
import {
  baixarChi2,
  baixarDocumentos,
  baixarTabelasDoFront,
} from "./exports_offline.js";

// Pasta de um tópico dentro do pacote. Ela é nomeada pelo número de
// EXIBIÇÃO (ver ``package.py``), e os componentes passam o ``topic_n`` cru
// — esta é a única fronteira do viewer entre as duas numerações.
function pastaDoTopico(topicN) {
  return `data/topics/${numeroDeExibicao(topicN)}`;
}

function pacote() {
  return typeof window !== "undefined" ? window.__IATEXTO_PACKAGE__ : null;
}

// Marca do formato colunar com que o backend embute os JSONs
// (``colunar`` em ``package_zip.py``): uma lista de objetos com as mesmas
// chaves vem como ``{"__colunas__": [chaves], "valores": [[...], ...]}``.
const COLUNAS = "__colunas__";

// Desfaz o formato colunar, em profundidade. O inverso exato de
// ``colunar``: o resto passa como veio.
function deColunar(valor) {
  if (Array.isArray(valor)) return valor.map(deColunar);
  if (!valor || typeof valor !== "object") return valor;
  if (Array.isArray(valor[COLUNAS])) {
    const chaves = valor[COLUNAS];
    const colunas = valor.valores.map(deColunar);
    const n = colunas[0]?.length ?? 0;
    return Array.from({ length: n }, (_, i) => Object.fromEntries(chaves.map((chave, j) => [chave, colunas[j][i]])));
  }
  return Object.fromEntries(Object.entries(valor).map(([chave, item]) => [chave, deColunar(item)]));
}

// Arquivos já convertidos, para não refazer a conversão a cada leitura.
const convertidos = new Map();

// Um arquivo do pacote como o app o veria, ou ``undefined`` se o pacote
// não o traz.
function lerDoPacote(caminho) {
  if (convertidos.has(caminho)) return convertidos.get(caminho);
  const p = pacote();
  const bruto = p && p.files ? p.files[caminho] : undefined;
  const valor = bruto === undefined ? undefined : deColunar(bruto);
  convertidos.set(caminho, valor);
  return valor;
}

// Se o pacote traz algum arquivo que começa por ``prefixo``.
function temArquivoComPrefixo(prefixo) {
  const p = pacote();
  return Boolean(p?.files && Object.keys(p.files).some((caminho) => caminho.startsWith(prefixo)));
}

// Lê um arquivo do pacote; 404 (mesmo formato do ``ApiError`` do vivo) se
// o item não foi incluído nesta exportação.
function arquivo(caminho) {
  const valor = lerDoPacote(caminho);
  if (valor === undefined) {
    return Promise.reject(
      new ApiError(i18n.t("viz:api.packageMissing", { path: caminho }), 404, null),
    );
  }
  return Promise.resolve(valor);
}

function indisponivel(motivo) {
  return Promise.reject(new ApiError(motivo, 501, null));
}

// Um arquivo opcional do pacote, sem o 404: ausência aqui é o caso
// normal, não erro. É o que sustenta a máscara de metadado, que só é
// embutida quando havia uma ativa na exportação.
function arquivoOpcional(caminho, padrao) {
  const valor = lerDoPacote(caminho);
  return Promise.resolve(valor === undefined ? padrao : valor);
}

// Uma rede de palavras do pacote: a do card ``rede`` ou, em pacote de
// antes dos cards, o arquivo único daquela tela.
function redeDePalavras(caminhoDaRede, caminhoAntigo) {
  return lerDoPacote(caminhoDaRede) !== undefined ? arquivo(caminhoDaRede) : arquivo(caminhoAntigo);
}

// Remove acentos e caixa para busca/ordenação — mesmo critério usado no
// front para outras buscas (``semAcento`` em viz.jsx), replicado aqui
// para não criar uma dependência cruzada com aquele módulo.
function normalizar(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

// Dispara o download de um conteúdo textual já embutido — usado pelo
// botão "baixar como SVG" da nuvem de palavras. ``URL.createObjectURL``
// funciona em qualquer contexto (inclusive ``file://``), diferente de
// ``fetch``.
function baixarTexto(nomeArquivo, conteudo, mime) {
  const blob = new Blob([conteudo], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return Promise.resolve();
}

// ---------------------------------------------------------------------
// Paginação em memória — χ² e textos representativos
// ---------------------------------------------------------------------

// Replica ``chi2_ordenado`` (api/internal/results.py): busca por
// substring em ``caracteristica``, ordenação por coluna/"Total"/
// "caracteristica"/padrão (máximo absoluto entre tópicos). ``null`` se o
// pacote não traz o χ².
function linhasDoChi2({ q = "", sortBy = "", sortDir = "desc" } = {}) {
  const tabela = lerDoPacote("data/chi2-full.json");
  if (!tabela) return null;
  let linhas = tabela.rows;
  if (q) {
    const termo = normalizar(q);
    linhas = linhas.filter((r) => normalizar(r.caracteristica).includes(termo));
  }
  const asc = sortDir === "asc";
  const colunasTopico = tabela.topic_columns.filter((c) => c !== "Total");

  const chaveDeOrdenacao = (r) => {
    if (sortBy === "caracteristica") return normalizar(r.caracteristica);
    if (sortBy === "Total") return r.contingencia?.Total ?? null;
    if (tabela.topic_columns.includes(sortBy)) return r.chi2?.[sortBy] ?? null;
    // Padrão do backend quando ``sortBy`` não é nenhuma coluna real:
    // máximo absoluto de χ² entre os tópicos.
    return Math.max(0, ...colunasTopico.map((c) => Math.abs(r.chi2?.[c] ?? 0)));
  };

  linhas = [...linhas].sort((a, b) => {
    const va = chaveDeOrdenacao(a);
    const vb = chaveDeOrdenacao(b);
    if (va == null && vb == null) return 0;
    if (va == null) return 1; // nulls-last, como o backend (na_position="last")
    if (vb == null) return -1;
    if (va < vb) return asc ? -1 : 1;
    if (va > vb) return asc ? 1 : -1;
    return 0;
  });
  return { linhas, colunas: tabela.topic_columns };
}

// Uma página do χ², como ``extract_chi2_stats``.
function paginarChi2({ page = 0, pageSize = 50, ...ordem } = {}) {
  const res = linhasDoChi2(ordem);
  if (!res) return Promise.reject(new ApiError(i18n.t("viz:api.chi2NotIncluded"), 404, null));
  const start = Math.max(0, page) * pageSize;
  return Promise.resolve({
    rows: res.linhas.slice(start, start + pageSize),
    topic_columns: res.colunas,
    page,
    page_size: pageSize,
    total: res.linhas.length,
  });
}

// Projeto, data e máscara do pacote, para o nome e o "Sobre" dos exports.
function dadosDoPacote() {
  const p = pacote() || {};
  const mascara = lerDoPacote("data/metadata-mask.json")?.name || lerDoPacote("data/vocabulary-mask.json")?.name || null;
  return { projeto: p.projeto || "", data: p.data || "", mascara };
}

// Replica a paginação de ``texts_panel.jsx``/``HighlightedTextsResult``
// sobre a lista já embutida (``limit=100`` no momento da exportação —
// ver ``package.py``). ``predicado`` filtra ANTES da busca livre (é o
// que distingue "textos do tópico" de "textos do tópico com esta
// palavra/metadado" — mesmos dois estágios do vivo, só que em memória).
// Busca livre por substring em qualquer span de texto. Quando o pacote
// embutiu só parte do tópico, ``amostra`` leva quantos documentos vieram e
// quantos o tópico tem (o ``total`` da exportação), para o painel dizer
// que as contagens são da amostra, não do tópico.
function filtrarTextos(caminho, predicado, { search = "", offset = 0, limit = 10 } = {}) {
  return arquivo(caminho).then((base) => {
    const embutidos = base.items || [];
    let itens = embutidos.filter(predicado);
    if (search) {
      const termo = normalizar(search);
      itens = itens.filter((it) =>
        (it.spans || []).some((s) => normalizar(s.text).includes(termo)),
      );
    }
    const parcial = Number(base.total) > embutidos.length;
    return {
      ...base,
      items: itens.slice(offset, offset + limit),
      total: itens.length,
      offset,
      amostra: parcial ? { incluidos: embutidos.length, total: Number(base.total) } : null,
    };
  });
}

function paginarTextos(caminho, opts) {
  return filtrarTextos(caminho, () => true, opts);
}

// A palavra aparece em algum span do texto — mesmo critério de
// substring (normalizado) que a busca livre já usa acima, só que contra
// a palavra alvo em vez do termo digitado.
function textoContemPalavra(item, termoNormalizado) {
  return (item.spans || []).some((s) => normalizar(s.text).includes(termoNormalizado));
}

// A categoria de metadado está anexada a este documento — mesmo
// critério de igualdade exata que ``metadata_matcher`` usa no backend
// (``api/internal/texts.py``), sobre ``item.metadata`` já embutido.
function textoTemMetadado(item, valor) {
  return (item.metadata || []).some((m) => m.value === valor);
}

// Envelope de textos sem item nenhum — o painel mostra o ``emptyLabel``
// do chamador, que diz que o documento não veio no pacote.
function envelopeVazio() {
  return { topic_n: null, topic_label: "", topic_color: null, items: [], total: 0, offset: 0 };
}

const COERENCIA_VAZIA = { top_n: null, janela: 0, runs: [], current_refined: false, externos: [] };
const CURVA_VAZIA = { janela: 0, pontos: [], externos: [], current_refined: false };

const staticApi = {
  getTopics: () => arquivo("data/topics.json"),

  // Contagens da segmentação, que alimentam o itinerário da dica do
  // cabeçalho. O pacote não as embute: ``null`` é o mesmo "sem números"
  // de um projeto que ainda não segmentou, e a dica segue sem esse passo.
  getSegmentStats: () => Promise.resolve(null),

  // A árvore da CHD tem arquivo próprio quando o método foi a CHD; sem ele,
  // vale a de similaridade, como no app.
  getDendrogramFigureData: (id, topN, arvore) =>
    arvore === "chd" && pacote()?.files?.["data/dendrogram-chd.json"] !== undefined
      ? arquivo("data/dendrogram-chd.json")
      : arquivo("data/dendrogram.json"),
  getDendrogramPreFusionFigureData: (id, arvore) =>
    arvore === "chd" && pacote()?.files?.["data/dendrogram-pre-fusion-chd.json"] !== undefined
      ? arquivo("data/dendrogram-pre-fusion-chd.json")
      : arquivo("data/dendrogram-pre-fusion.json"),
  // Um mapa semântico por card.
  getSemanticMapData: (id, calculo, mapId) => arquivo(`data/semantic-maps/r${mapId}.json`),
  // Uma AC por card.
  getAfcFigureData: (id, calculo, acId) => arquivo(`data/afc/r${acId}.json`),
  getTimeSeriesData: () => arquivo("data/time-series.json"),

  getTopicVocabulary: (id, topicN) => arquivo(`${pastaDoTopico(topicN)}/vocabulary.json`),
  getTopicMetadata: (id, topicN) => arquivo(`${pastaDoTopico(topicN)}/metadata.json`),
  getTopicUnderrepresented: (id, topicN) => arquivo(`${pastaDoTopico(topicN)}/underrepresented.json`),
  getProfileCards: () => arquivo("data/profile-cards.json"),
  getTopicWordcloud: (id, topicN) => arquivo(`${pastaDoTopico(topicN)}/wordcloud.json`),
  downloadTopicWordcloudSvg: (id, topicN) =>
    arquivo(`${pastaDoTopico(topicN)}/wordcloud.svg`).then((svg) =>
      baixarTexto(
        `${i18n.t("exports:files.wordcloud", { n: numeroDeExibicao(topicN) })}.svg`,
        svg,
        "image/svg+xml",
      ),
    ),

  // Máscaras de metadado e de vocabulário. Os rótulos de TÓPICO já vêm
  // mascarados no payload (o backend os aplica no modelo antes de
  // extrair); os outros dois se resolvem na exibição, então o viewer usa o
  // mesmo caminho do app — ``metadata_mask.jsx`` e ``vocabulary_mask.jsx``
  // — sobre estes arquivos. Sem máscara ativa na exportação eles não
  // existem e tudo cai na identidade, que é o comportamento de todo pacote
  // anterior.
  getMasks: () =>
    Promise.all([
      arquivoOpcional("data/metadata-mask.json", null),
      arquivoOpcional("data/vocabulary-mask.json", null),
    ]).then(([meta, vocab]) => ({
      active: (meta && meta.name) || (vocab && vocab.name) || null,
      masks: [],
    })),
  getMetadataLabels: () => arquivoOpcional("data/metadata-labels.json", { variables: [], excluded: [] }),
  getMaskScope: (id, name, scope) => {
    if (scope !== "metadata" && scope !== "vocabulary") {
      return Promise.resolve({ name, scope, labels: {} });
    }
    return arquivoOpcional(`data/${scope}-mask.json`, null).then((m) => ({
      name,
      scope,
      labels: (m && m.labels) || {},
    }));
  },

  // Vista das redes (disposição, congelamento, nomes de comunidade e
  // física) como estava no projeto na exportação. O que o leitor mexe aqui
  // vale só para esta abertura: gravar é no-op, como o resto do viewer.
  getNetworkView: (id, escopo) => arquivoOpcional(`data/views/${escopo}.json`, {}),
  patchNetworkViews: () => Promise.resolve(),

  // Uma rede de tópicos por card.
  getEnrichedTopicsNetwork: (id, config, rede) => arquivo(`data/topic-networks/r${rede}.json`),
  // Nós de tópico em nuvem: só existem quando a rede exportada usava esse
  // formato, e com a forma e o teto dela (a resposta diz qual forma é).
  getTopicNodeClouds: (id, { rede } = {}) => arquivo(`data/topic-networks/r${rede}.clouds.json`),
  // Uma rede por card.
  getTopicWordNetwork: (id, topicN, config, rede) =>
    redeDePalavras(`${pastaDoTopico(topicN)}/word-networks/r${rede}.json`, `${pastaDoTopico(topicN)}/word-network.json`),
  getGlobalWordNetwork: (id, config, rede) =>
    redeDePalavras(`data/word-networks/corpus.r${rede}.json`, "data/word-network.json"),

  getChi2Stats: (id, opts) => paginarChi2(opts),
  getHighlightedTexts: (id, topicN, opts) =>
    paginarTextos(`${pastaDoTopico(topicN)}/texts.json`, opts),

  // O documento clicado no mapa UMAP, procurado entre os ~100 textos
  // representativos embutidos do tópico dele. Clicar num ponto que ficou
  // de fora da amostra devolve o envelope vazio, e o painel diz que não
  // há texto — é o que o pacote pode prometer sem levar o corpus junto.
  // O tópico vem do chamador: no pacote não há quem responda "de que
  // tópico é este documento?".
  getDocumentText: (id, docIndex, opts) => {
    const topicN = opts?.topicN;
    // Não classificado não tem pasta no pacote: a amostra embutida é por
    // tópico, e o -1 não é um tópico.
    if (topicN == null || Number(topicN) < 0) {
      return Promise.resolve(envelopeVazio());
    }
    return filtrarTextos(
      `${pastaDoTopico(topicN)}/texts.json`,
      (item) => String(item.doc_id) === String(docIndex),
      { offset: 0, limit: 1 },
    ).then((res) => ({ ...res, amostra: null }));
  },

  // Leitura de coerência já computada é segura offline (mesmo padrão do
  // vivo: sem rodada registrada, devolve o estado vazio, não erro).
  getCoherence: () =>
    Promise.resolve(lerDoPacote("data/coherence-final.json") ?? COERENCIA_VAZIA),
  runCoherence: () => indisponivel(i18n.t("viz:api.coherenceNeedsInstall")),
  clearCoherence: () => indisponivel(i18n.t("viz:api.coherenceNothingToClear")),
  // A curva por N vai no pacote como a matriz, só para leitura. Os
  // conjuntos externos chegam pelo ``externos`` dos dois estados: o viewer
  // não tem o registro.
  getCoherenceCurve: () =>
    Promise.resolve(lerDoPacote("data/coherence-curve-final.json") ?? CURVA_VAZIA),
  runCoherenceCurve: () => indisponivel(i18n.t("viz:api.coherenceNeedsInstall")),
  clearCoherenceCurve: () => indisponivel(i18n.t("viz:api.coherenceNothingToClear")),
  listExternalTopics: () => Promise.resolve([]),

  // Busca de texto por palavra/metadado clicado num tópico filtra os
  // mesmos 100 textos representativos já embutidos (ver comentário no
  // topo do arquivo) — só existe quando o pacote foi exportado com
  // "incluir textos" (``arquivo()`` rejeita com 404 e mensagem clara
  // quando ``texts.json`` não foi incluído).
  getWordTexts: (id, topicN, word, opts) =>
    filtrarTextos(
      `${pastaDoTopico(topicN)}/texts.json`,
      (item) => textoContemPalavra(item, normalizar(word)),
      opts,
    ),
  getMetadataTexts: (id, topicN, value, opts) =>
    filtrarTextos(
      `${pastaDoTopico(topicN)}/texts.json`,
      (item) => textoTemMetadado(item, value),
      opts,
    ),

  // Sem recorte de tópico (aba "Corpus geral") não há um "texts.json"
  // embutido pra filtrar — só as coocorrências de par (aresta) seguem
  // sempre live: não cabem num snapshot de 100 textos por tópico.
  getWordTextsGlobal: () => indisponivel(i18n.t("viz:api.wordSearchNotIncluded")),
  getEdgeTexts: () => indisponivel(i18n.t("viz:api.edgeSearchNotIncluded")),
  getEdgeTextsGlobal: () => indisponivel(i18n.t("viz:api.edgeSearchNotIncluded")),
  // Os modais de texto chamam ``fetchPage`` dentro de um efeito: método
  // ausente aqui é TypeError síncrono e derruba o viewer inteiro, não
  // vira aviso. Toda busca que o pacote não cobre precisa rejeitar.
  getMetadataTextsGlobal: () => indisponivel(i18n.t("viz:api.textSearchNotIncluded")),
  getTimeSeriesTexts: () => indisponivel(i18n.t("viz:api.textSearchNotIncluded")),
  getTimeSeriesTerms: () => indisponivel(i18n.t("viz:api.textSearchNotIncluded")),
  getSpecificities: () => indisponivel(i18n.t("viz:api.textSearchNotIncluded")),
  getPreFusionTexts: () => indisponivel(i18n.t("viz:api.textSearchNotIncluded")),

  // Downloads de dados gerados no navegador (``exports_offline.js``): as
  // tabelas que o front monta, o χ² e os documentos característicos
  // embutidos.
  downloadTables: (id, pedido, formato) => baixarTabelasDoFront(dadosDoPacote(), pedido, formato),
  downloadChi2Data: (id, { sortBy, sortDir } = {}, formato) => {
    const res = linhasDoChi2({ sortBy, sortDir });
    if (!res) return Promise.reject(new ApiError(i18n.t("viz:api.chi2NotIncluded"), 404, null));
    return baixarChi2(dadosDoPacote(), { linhas: res.linhas, colunas: res.colunas }, formato);
  },
  downloadDocumentSet: (id, { conjunto, topicN, busca = "", quantidade = null }, formato) => {
    if (conjunto !== "topic") return indisponivel(i18n.t("viz:api.exportNeedsInstall"));
    return filtrarTextos(`${pastaDoTopico(topicN)}/texts.json`, () => true, {
      search: busca,
      offset: 0,
      limit: quantidade ?? Number.MAX_SAFE_INTEGER,
    }).then((res) => baixarDocumentos(dadosDoPacote(), { topicN, base: res, itens: res.items, busca }, formato));
  },

  // Exports de rede (GraphML/CSV) são gerados sob demanda pelo vivo;
  // sem backend não há como remontá-los aqui.
  downloadGlobalWordNetworkData: () => indisponivel(i18n.t("viz:api.networkExportNeedsInstall")),
  downloadTopicWordNetworkData: () => indisponivel(i18n.t("viz:api.networkExportNeedsInstall")),
  downloadEnrichedTopicsNetworkData: () => indisponivel(i18n.t("viz:api.networkExportNeedsInstall")),
};

export { deColunar, lerDoPacote, staticApi, temArquivoComPrefixo };
