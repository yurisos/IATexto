// state.jsx — modelo de projeto + camada de persistência.
//
// Um "projeto" no frontend é um descritor fino apontando para um
// ``job_id`` do backend. Os metadados do projeto (nome, etapa atual,
// state do wizard) são espelhados no ``localStorage`` para carga
// instantânea ao abrir a página, mas o backend é a fonte da verdade —
// toda ação de CRUD dispara uma chamada de API e reconcilia a resposta
// de volta no state local.
//
// Mantemos o ``localStorage`` como um cache write-through para a
// workbench seguir usável entre reloads mesmo quando o backend está
// brevemente fora, ao custo de exibir dados levemente desatualizados
// até o próximo sync.
//
// O TTL da sessão do backend é 30 min; se o job_id de um projeto salvo
// sumiu (404 no fetch), o wizard oferece recriá-lo a partir do state em
// cache.

const STORAGE_KEY = "iatexto.projects.v5";

const STEP_DEFS = [
  // A modelagem ocupa DUAS etapas:
  //   05 Representação semântica (embeddings + UMAP — cara, pouca iteração)
  //   06 Modelo de tópicos (clusterização — rápida, várias iterações)
  // Permite re-rodar HDBSCAN/topic params sem refazer embeddings.
  //
  // ``labelKey`` é resolvido via i18next no ponto de render (o rótulo
  // precisa re-renderizar na troca de idioma, então nenhuma string
  // traduzida pode viver nesta constante de módulo). As etapas cujo nome
  // coincide com o glossário canônico apontam para ``common:steps.*``.
  { id: "corpus",      labelKey: "steps.corpus", icon: "01" },
  { id: "unit",        labelKey: "steps.unit",   icon: "02" },
  { id: "preproc",     labelKey: "common:steps.s3", icon: "03" },
  { id: "lexical",     labelKey: "common:steps.s4", icon: "04" },
  { id: "embed",       labelKey: "common:steps.s5", icon: "05" },
  { id: "topics",      labelKey: "common:steps.s6", icon: "06" },
  { id: "refine",      labelKey: "common:steps.s7", icon: "07" },
  { id: "results",     labelKey: "common:steps.s8", icon: "08" },
];

const DEFAULT_PROJECT_STATE = () => ({
  corpus: {
    mode: "files",            // files | spreadsheet
    files: [],                // [{name, size, words, lang, ext}] — populado pela resposta do upload
    spreadsheetMeta: null,    // {filename, rows, textColumn, detectedCols}
    completed: false,
  },
  metadata: {
    variables: [],            // [{name, type}]
    completed: false,
  },
  unit: {
    // Projeto novo nasce na janela de sentenças, com a quebra de linha
    // como fim de sentença e o ajuste de tamanho nos dois lados.
    // ``lineBreak`` manda na quebra;
    // ``segmentParagraphs`` o acompanha (``= lineBreak === "paragraph"``)
    // porque o relatório ainda o lê. ``lineBreak`` nulo (projeto salvo
    // antes do controle) vale "sentence", aqui e no backend.
    lineBreak: "sentence",
    segmentParagraphs: false,
    applyWindow: true,
    windowSize: 3,
    windowStep: 3,
    shortSentences: "merge",
    longSentences: "split",
    sentenceMin: 3,
    sentenceCutTarget: 30,
    sentenceMax: 60,
    // Limpeza da Etapa 02 (Preparação do texto): vale para todas as
    // representações e para a medida da segmentação, por isso mora aqui e
    // mudá-la invalida desde a segmentação. ``emojisAsContent`` desligada
    // tira os emojis de todas as rotas.
    cleaning: { underlines: true, links: true, hashtags: false, references: true, emojisAsContent: false },
    completed: false,
  },
  preproc: {
    lowercase: true,
    // Só número solto sai (``covid19`` fica).
    removeNumbers: true,
    stripDiacritics: false,
    stopwords: true,
    stopwordsLang: "",
    // Fontes das listas de stopwords, unidas entre si para o idioma
    // escolhido. ``iatexto`` é o default do app: só as classes gramaticais
    // fechadas segundo o Universal Dependencies; ``iso`` é a de maior
    // cobertura, ``iramuteq`` as formas suplementares do IRaMuTeQ, e
    // ``spacy`` cobre idiomas que a iso não tem. Ver a matriz em
    // ``GET /api/languages``.
    stopwordsSources: ["iatexto"],
    languageColumn: "",
    customStopwords: [],
    // Palavras a MANTER mesmo se estiverem na lista de stopwords do
    // idioma: resgata termos específicos do domínio.
    customKeepwords: [],
    lemmatize: true,
    // Fonte do dicionário de lemas — UMA só, ao contrário de
    // ``stopwordsSources``, que são unidas: dois dicionários discordariam
    // sobre o lema do mesmo token. ``iatexto`` (IRaMuTeQ) é o default por
    // ser mais preciso e ~5x mais leve nos 6 idiomas que cobre;
    // ``simplemma`` cobre 50; ``outro`` usa o dicionário enviado no
    // projeto. Sem fallback: se a fonte não cobre o idioma, a Etapa 03
    // desabilita a lematização e diz qual fonte teria dicionário.
    lemmatizerSource: "iramuteq",
    stemming: false,
    // Idioma do Snowball para quando o corpus NÃO tem idioma definido — o
    // servidor ignora isto sempre que o corpus já sabe seu idioma.
    stemLanguage: "",
    // Decisões de unificação para as formas cujo token efetivo diverge
    // entre os idiomas do corpus (``{forma: token}``). Só os DESVIOS do
    // padrão: forma ausente significa "desconsiderar a divergência", que é
    // não reduzi-la em idioma algum. Escrito só pelo Confirmar do modal de
    // divergências — ver ``lemma_ties.jsx``.
    lemmaTies: {},
    minFreq: 3,
    // Vocabulário do CountVectorizer (``CountVectorizerConfig``).
    maxFeatures: 10000, // null na UI = "sem teto"; usamos 0 como sentinela
    // Faixa de n-gramas (CountVectorizer.ngram_range). 1–1 = só unigramas,
    // 1–2 = unigramas e bigramas, 2–2 = só bigramas. Os dois sliders da
    // Etapa 03 se empurram para manter mín ≤ máx; o servidor ordena o par
    // de qualquer jeito, então projeto antigo sem ``ngramMin`` cai em 1 e
    // reproduz exatamente o comportamento anterior.
    ngramMin: 1,
    ngramMax: 1,
    // Limite superior de frequência de documento (CountVectorizer.max_df).
    // 1.0 = mantém tudo; <1.0 descarta palavras presentes em documentos
    // demais (limpeza de anti-vocabulário).
    maxDf: 1.0,
    // Exclui os segmentos sem termo do vocabulário da análise. Desligar só
    // vale na abordagem SBERT; nas outras o backend mantém o filtro ligado.
    onlyValidDocuments: true,
    // TF-IDF (``TfidfVectorizerConfig``). Os defaults são os do Pydantic do
    // backend.
    tfidfNorm: "l2",            // "l1" | "l2" | "none"
    tfidfUseIdf: true,
    tfidfSmoothIdf: true,
    tfidfSublinearTf: false,
    // Opções internas do CountVectorizer, sem controle na tela.
    cvBinary: false,
    cvEncoding: "utf-8",
    completed: false,
  },
  lexical: {
    metric: "tfidf",          // freq | tfidf | specificity
    topN: 40,
    completed: false,
  },
  // Etapa 05 "Representação semântica". Tudo que pesa pra rodar (encoder +
  // UMAP) vive aqui; mudar nTopics / minClusterSize NÃO invalida
  // embeddings. ``approach`` é a fonte da verdade do backend.
  embed: {
    approach: "sbert",                   // "sbert" | "doc2vec" | "lsa"
    // SBERT — modelos canônicos multilíngues + custom.
    sbertModel: "paraphrase-multilingual-MiniLM-L12-v2",
    sbertCustom: "",                    // string livre quando sbertModel === "custom"
    // Só na família Qwen3-Embedding: tarefa da instrução (vazio = sem
    // prefixo) e dimensão Matryoshka (null = completa).
    sbertInstruction: "",
    sbertTruncateDim: null,
    // Vetores de palavra do SBERT/Qwen: "contextual" (média dos documentos
    // ponderada pelo TF-IDF) | "isolated" (cada termo codificado sozinho).
    // Projeto salvo antes da opção migra para "isolated"
    // (``_migrateSbertWordVectors``).
    sbertWordVectors: "contextual",
    // Doc2Vec. dbow_words + shrink_windows + seed ficam internos (não
    // exibidos).
    doc2vecVectorSize: 100,
    doc2vecWindow: 3,
    doc2vecMinCount: 5,
    doc2vecWorkers: 1,                  // teto: núcleos da máquina
    doc2vecEpochs: 40,
    doc2vecDm: 0,                       // 1 = PV-DM, 0 = PV-DBOW
    doc2vecHs: 0,                       // 1 = hierarchical softmax, 0 = negative sampling
    doc2vecMaxVocabSize: null,          // null = máximo (sem teto)
    // LSA/SVD. random_state + tol ficam internos.
    lsaMatrix: "tfidf",                 // "tfidf" | "counts" | "binary"
    svdNComponents: 100,
    svdNIter: 20,
    svdAlgorithm: "randomized",         // "randomized" | "arpack"
    svdSingularWeight: 1,               // expoente dos valores singulares: 1 | 0.5 | 0
    // UMAP: sempre visível, independente da abordagem.
    umapNNeighbors: 15,
    umapNComponents: 20,
    umapMinDist: 0.0,
    umapNJobs: 1,                       // teto: núcleos da máquina
    // metric=cosine e random_state=42 ficam internos.
    randomSeed: 42,
    completed: false,
  },
  // M1 — Etapa 06 "Modelo de tópicos" enxuta. Só clusterização +
  // params de extração de tópico. Mudar aqui invalida só ``model``;
  // embeddings (e UMAP) ficam em cache.
  topics: {
    // Método de agrupamento: "hdbscan" | "chd" | "supervisionado". O
    // supervisionado usa a coluna marcada como "tópico" em Banco de Dados.
    metodoAgrupamento: "hdbscan",
    topicosManuais: "",                 // nome da variável tópico
    // CHD (Reinert): classes da primeira etapa, mínimo por classe (0 = automático)
    // e critério da próxima divisão ("tamanho" | "heterogeneidade").
    chdNClasses: 10,
    chdMincl: 0,
    chdCriterio: "tamanho",
    // HDBSCAN
    minClusterSize: 15,
    // Enquanto true, ``minClusterSize`` acompanha 1% dos documentos (ver
    // ``limitesMinClusterSize``). Mexer no slider desliga.
    minClusterSizeAuto: true,
    minSamples: 3,
    hdbscanSelectionMethod: "eom",      // "eom" | "leaf"
    leafSize: 15,
    // Comuns (qualquer caminho)
    topNWords: 10,
    maxPalavrasChi2: 100,               // teto do vocabulário χ² por tópico
    ponderarIdf: false,                 // N-TF-IDF × IDF entre tópicos (só o N-TF-IDF)
    fonteRotulos: "ntfidf",             // vocabulário dos rótulos automáticos ("ntfidf" | "nsimi" | "chi2")
    // Internals HDBSCAN (proxiados via Internals — nem todos editáveis,
    // a maioria fica como default).
    hdbscanMetric: "euclidean",
    hdbscanAlgorithm: "best",
    hdbscanCoreDistNJobs: -1,
    completed: false,
  },
  refine: {
    // Knobs de UI locais — estes não fazem parte do IATextoConfig (em
    // vez disso, mapeiam para chamadas one-shot ``modelo.*``). Persiste-os
    // para que um reload do navegador restaure a última tentativa do
    // usuário.
    // τ dos outliers (cosseno V3 mínimo). null até o usuário escolher: a
    // aba parte da referência da prévia (o cosseno que 80% dos classificados alcançam).
    outlierThreshold: null,
    fusionMode: "dendro",     // "dendro" | "manual" (estados antigos: "distance" | "n_topics")
    fusionDistance: 0.5,
    fusionNTopics: 8,
    fusionDriver: "distance", // campo do corte mexido por último: "distance" | "n"
    labels: {},               // {topic_n: "Rótulo humano"}
    // Rascunhos que sobrevivem à troca de aba e de etapa (ver
    // steps/refine/drafts.js). ``draftSig`` é a numeração de tópicos em
    // que os rascunhos chaveados por tópico foram digitados.
    tab: "topics",
    excludeMode: false,       // aba Tópicos no modo exclusão
    excludeSelection: [],
    preFusionLabels: {},
    fusionGroups: [],         // [{topics: [n, ...], label: ""}]
    fusionActiveGroup: 0,
    maskEdits: {},            // {máscara: {escopo: {chave: valor}}}
    maskScope: "topics",      // subaba de escopo aberta na aba Máscaras
    maskFilter: "all",        // "all" | "pending" | "done"
    vocabOrder: "topic",      // ordem do vocabulário: "topic" | "alpha" | "n"
    draftSig: "",
    completed: false,
  },
  // Avaliação de coerência — a última combinação escolhida nos
  // seletores. Duas seções, uma por escopo: ``coherence`` é a da Etapa 06
  // (modelo saído da modelagem) e ``coherenceFinal`` a da Etapa 08
  // (modelo depois do refinamento). Independentes de propósito — com uma
  // só, mexer no top n de uma tela deixaria o formulário da outra em
  // desacordo com a matriz que ela mostra.
  //
  // Seções próprias, e não campos em ``topics``: aquela invalida o stage
  // ``model`` no backend, então guardar isso lá faria mexer no seletor
  // apagar o modelo que se quer avaliar.
  coherence: {
    fonte: "ntfidf",          // "ntfidf" | "nsimi" | "chi2" | "ext:<id>" | "*" (todos)
    metrica: "c_v",           // "c_v" | "c_npmi" | "c_uci" | "u_mass" | "*" (todas)
    topN: 5,
    janela: 0,                // 0 = padrão do gensim para cada métrica
    curvaModo: "curta",       // curva por N: "curta" (3 a 10) | "longa" (5 · 10 · 15 · 20) | "avulso"
    curvaTopN: 5,             // curva por N: o N do modo avulso
  },
  // ``null`` = a aba da Etapa 08 nunca foi usada; o formulário dela herda
  // os valores da Etapa 06 para as duas começarem iguais. A primeira
  // edição ou avaliação grava a seção aqui e a torna independente.
  coherenceFinal: null,
  results: {
    completed: false,
  },
});

// Faixa [mín, máx] dos campos numéricos do estado, por seção. Espelha os
// ``ge``/``le`` de ``api/schemas.py`` (o teste de padrões confere). Tetos
// que dependem da máquina ou do corpus ficam em ``Infinity`` aqui: a tela
// os mostra e o backend os rebaixa na execução.
const FAIXAS_DO_ESTADO = {
  embed: {
    doc2vecVectorSize: [10, 500],
    doc2vecWindow: [1, 20],
    doc2vecMinCount: [3, 100],
    doc2vecWorkers: [1, Infinity],
    doc2vecEpochs: [10, 200],
    doc2vecMaxVocabSize: [100, Infinity],
    svdNComponents: [10, 500],
    svdNIter: [1, 200],
    svdSingularWeight: [0, 1],
    umapNNeighbors: [2, 100],
    umapNComponents: [3, 100],
    umapMinDist: [0, 1],
    umapNJobs: [1, Infinity],
  },
  topics: {
    minClusterSize: [3, Infinity],
    minSamples: [3, 100],
    leafSize: [1, 100],
    topNWords: [3, 30],
    chdNClasses: [2, 100],
    chdMincl: [0, Infinity],
    maxPalavrasChi2: [10, 500],
    hdbscanCoreDistNJobs: [-1, 64],
  },
  refine: {
    outlierThreshold: [0, 1],
    fusionDistance: [0, Infinity],
    fusionNTopics: [2, Infinity],
  },
  coherence: { topN: [2, 30], janela: [0, 200], curvaTopN: [2, 30] },
};
FAIXAS_DO_ESTADO.coherenceFinal = FAIXAS_DO_ESTADO.coherence;

// Campos que saíram do estado e que projeto salvo antes ainda traz. Sem
// tirá-los, ``_mergeDefaults`` os manteria e o PATCH os mandaria de volta.
const CAMPOS_MORTOS = {
  topics: ["tipoRede", "janelaContextoRede"],
  results: ["afc", "redeTopicos"],
};

// Põe cada número salvo dentro da faixa atual, sem aviso: projeto feito
// com faixas mais largas reabre na ponta da faixa em vez de travar no 422.
// ``minSamples`` acima de ``minClusterSize`` desce até ele, como o slider
// faz. Espelha ``_ApertadoModel`` do backend.
function apertarNaFaixa(stateIn) {
  if (!stateIn || typeof stateIn !== "object") return stateIn;
  const out = { ...stateIn };
  for (const [secao, faixas] of Object.entries(FAIXAS_DO_ESTADO)) {
    if (!out[secao] || typeof out[secao] !== "object") continue;
    const s = { ...out[secao] };
    for (const [campo, [min, max]] of Object.entries(faixas)) {
      const v = s[campo];
      if (typeof v === "number" && Number.isFinite(v)) s[campo] = Math.min(Math.max(v, min), max);
    }
    out[secao] = s;
  }
  for (const [secao, campos] of Object.entries(CAMPOS_MORTOS)) {
    if (!out[secao]) continue;
    out[secao] = { ...out[secao] };
    for (const campo of campos) delete out[secao][campo];
  }
  const tp = out.topics;
  if (tp && tp.minSamples > tp.minClusterSize) out.topics = { ...tp, minSamples: Math.max(3, tp.minClusterSize) };
  return out;
}

// Faz merge recursivo dos defaults em ``cached`` para que projetos
// salvos sob versões de schema mais antigas adotem quaisquer campos
// recém-adicionados com seus defaults em vez de renderizar ``undefined``
// nos controles de formulário. ``cached`` vence para toda chave que ele
// já tem — só preenchemos as lacunas.
function _mergeDefaults(cached, defaults) {
  if (Array.isArray(defaults)) return Array.isArray(cached) ? cached : defaults;
  if (defaults && typeof defaults === "object") {
    const out = {};
    const keys = new Set([
      ...Object.keys(defaults),
      ...(cached && typeof cached === "object" ? Object.keys(cached) : []),
    ]);
    for (const k of keys) {
      const cv = cached && typeof cached === "object" ? cached[k] : undefined;
      const dv = defaults[k];
      out[k] = cv === undefined ? dv : _mergeDefaults(cv, dv);
    }
    return out;
  }
  return cached === undefined ? defaults : cached;
}

// Converte um ``state.topics`` monolítico em ``state.embed`` +
// ``state.topics``. Idempotente: com ``state.embed`` populado, não faz nada.
function _migrateEmbedSplit(stateIn) {
  if (!stateIn || typeof stateIn !== "object") return stateIn;
  // Já migrado? sai.
  if (stateIn.embed && stateIn.embed.approach) return stateIn;
  const oldTopics = stateIn.topics || {};
  // Deriva ``approach`` a partir do par {model, embeddingModel}.
  let approach = "sbert";
  if (oldTopics.model === "lsa") approach = "lsa";
  else if (oldTopics.embeddingModel === "Doc2Vec") approach = "doc2vec";
  const newEmbed = {
    approach,
    sbertModel:
      approach === "sbert" && oldTopics.embeddingModel && oldTopics.embeddingModel !== "Doc2Vec"
        ? oldTopics.embeddingModel
        : "paraphrase-multilingual-MiniLM-L12-v2",
    sbertCustom: "",
    sbertWordVectors: "isolated",
    doc2vecVectorSize: oldTopics.doc2vecVectorSize ?? 10,
    doc2vecWindow: oldTopics.doc2vecWindow ?? 2,
    doc2vecMinCount: oldTopics.doc2vecMinCount ?? 4,
    doc2vecWorkers: oldTopics.doc2vecWorkers ?? 1,
    doc2vecEpochs: oldTopics.doc2vecEpochs ?? 40,
    doc2vecDm: oldTopics.doc2vecDm ?? 1,
    doc2vecHs: oldTopics.doc2vecHs ?? 1,
    doc2vecMaxVocabSize: oldTopics.doc2vecMaxVocabSize ?? null,
    lsaMatrix: oldTopics.lsaMatrix || "tfidf",
    svdNComponents: oldTopics.nTopics ?? 12,
    svdNIter: oldTopics.svdNIter ?? 20,
    svdAlgorithm: oldTopics.svdAlgorithm || "randomized",
    svdSingularWeight: 1,
    umapNNeighbors: oldTopics.umapNNeighbors ?? 5,
    umapNComponents: oldTopics.umapNComponents ?? 30,
    umapMinDist: oldTopics.umapMinDist ?? 0.0,
    umapNJobs: oldTopics.umapNJobs ?? 1,
    randomSeed: oldTopics.randomSeed ?? 42,
    completed: false,
  };
  const newTopics = {
    metodoAgrupamento: oldTopics.topicosManuais && oldTopics.topicosManuais.length > 0 ? "supervisionado" : "hdbscan",
    topicosManuais: oldTopics.topicosManuais || "",
    minClusterSize: oldTopics.minClusterSize ?? 15,
    minClusterSizeAuto: oldTopics.minClusterSizeAuto ?? false,
    minSamples: oldTopics.minSamples ?? 3,
    hdbscanSelectionMethod: oldTopics.hdbscanSelectionMethod || "eom",
    leafSize: oldTopics.leafSize ?? 5,
    topNWords: oldTopics.topNWords ?? 10,
    ponderarIdf: !!oldTopics.penalizarPalavrasFrequentes,
    fonteRotulos: "ntfidf",
    hdbscanMetric: oldTopics.hdbscanMetric || "euclidean",
    hdbscanAlgorithm: oldTopics.hdbscanAlgorithm || "best",
    hdbscanCoreDistNJobs: oldTopics.hdbscanCoreDistNJobs ?? -1,
    completed: !!oldTopics.completed,
  };
  return { ...stateIn, embed: newEmbed, topics: newTopics };
}


// State de antes da opção de vetores de palavra do SBERT: eram sempre
// isolados. Roda ANTES do merge com os defaults, que o marcariam como
// "contextual" e defasariam os embeddings ao reabrir. O backend aplica a
// mesma regra (``EmbedInput._vetores_de_palavra_legados``).
function _migrateSbertWordVectors(stateIn) {
  if (!stateIn || !stateIn.embed || stateIn.embed.sbertWordVectors != null) return stateIn;
  return { ...stateIn, embed: { ...stateIn.embed, sbertWordVectors: "isolated" } };
}


// Chaves de ``topics`` que mudaram de nome. Sem renomear, a chave antiga
// seguiria no PATCH ao lado da nova e o backend (``extra="forbid"``)
// ficaria com o default. Espelha ``TopicsInput._chaves_legadas``.
const _CHAVES_LEGADAS_TOPICS = { penalizarPalavrasFrequentes: "ponderarIdf" };

function _migrateTopicsKeys(stateIn) {
  const topics = stateIn && stateIn.topics;
  if (!topics) return stateIn;
  const antigas = Object.keys(_CHAVES_LEGADAS_TOPICS).filter((k) => k in topics);
  const rotulosCtfidf = topics.fonteRotulos === "ctfidf";
  if (antigas.length === 0 && !("usarBertopic" in topics) && !("supervised" in topics) && !rotulosCtfidf) {
    return stateIn;
  }
  const novo = { ...topics };
  // O C-TF-IDF saiu dos rótulos; quem o tinha escolhido volta ao N-TF-IDF.
  if (rotulosCtfidf) novo.fonteRotulos = "ntfidf";
  for (const antiga of antigas) {
    const nova = _CHAVES_LEGADAS_TOPICS[antiga];
    if (!(nova in novo)) novo[nova] = novo[antiga];
    delete novo[antiga];
  }
  if ("usarBertopic" in novo) {
    delete novo.usarBertopic;
  }
  if ("supervised" in novo) {
    if (!("metodoAgrupamento" in novo)) novo.metodoAgrupamento = novo.supervised ? "supervisionado" : "hdbscan";
    delete novo.supervised;
  }
  return { ...stateIn, topics: novo };
}


// Estado em que a limpeza mora em ``preproc.removals``, junto com os
// números, e o padrão de termo é ``cvTokenPattern``. Roda antes do merge com
// os defaults. Espelha ``FrontendState._limpeza_legada``.
function _migrateLimpeza(stateIn) {
  const preproc = stateIn && stateIn.preproc;
  if (!preproc || (!("removals" in preproc) && !("cvTokenPattern" in preproc))) return stateIn;
  const { removals, cvTokenPattern: _padrao, ...resto } = preproc;
  const novo = { ...stateIn, preproc: resto };
  if (!removals || typeof removals !== "object") return novo;
  const { numbers, ...limpeza } = removals;
  if (numbers != null && resto.removeNumbers == null) resto.removeNumbers = !!numbers;
  const unit = { ...(stateIn.unit || {}) };
  if (!unit.cleaning) unit.cleaning = limpeza;
  novo.unit = unit;
  return novo;
}


// Converte ``state.unit`` com o enum único ``granularity``
// (``text``/``paragraph``/``sentence``/``window``) para o modelo de dois
// flags e descarta o campo, para que os saves seguintes não o carreguem.
// Idempotente.
function _migrateUnit(unit) {
  if (!unit || typeof unit !== "object") return unit;
  if (unit.granularity == null) return unit;
  const migrated = { ...unit };
  switch (unit.granularity) {
    case "text":
      migrated.segmentParagraphs = false;
      migrated.applyWindow = false;
      break;
    case "paragraph":
      migrated.segmentParagraphs = true;
      migrated.applyWindow = false;
      break;
    case "sentence":
      migrated.segmentParagraphs = false;
      migrated.applyWindow = true;
      migrated.windowSize = 1;
      migrated.windowStep = 1;
      break;
    case "window":
      migrated.segmentParagraphs = false;
      migrated.applyWindow = true;
      break;
    default:
      break;
  }
  delete migrated.granularity;
  return migrated;
}

function loadCachedProjects() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Faz merge do ``state`` de cada projeto com o schema default atual,
    // para que campos ausentes recebam defaults sensatos em vez de quebrar
    // os controles de formulário com ``undefined``.
    const defaultState = DEFAULT_PROJECT_STATE();
    return parsed.map((p) => {
      if (!p || !p.state) return p;
      // M1 — split state.topics → state.embed + state.topics ANTES do
      // merge com defaults para que campos antigos sejam transferidos
      // ao novo bloco antes do mergeDefaults sobrescrever com defaults.
      const migrated = _migrateLimpeza(
        _migrateTopicsKeys(_migrateSbertWordVectors(_migrateEmbedSplit(p.state))),
      );
      const merged = apertarNaFaixa(_mergeDefaults(migrated, defaultState));
      // Colapsa o enum ``granularity`` no modelo de segmentação de dois
      // flags.
      merged.unit = _migrateUnit(merged.unit);
      return { ...p, state: merged };
    });
  } catch {
    return [];
  }
}

function saveCachedProjects(projects) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // O localStorage pode estar cheio ou desabilitado — ignora. O
    // backend é a fonte da verdade de qualquer forma.
  }
}

// Data ISO do backend em ms, ou ``null`` quando ausente ou ilegível.
function _ms(iso) {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

// Converte um JobInfo do backend (de /api/jobs) para o nosso formato
// local de projeto. O backend não armazena currentStep/state — esses
// ficam no localStorage entre os mounts.
function jobInfoToProjectStub(job) {
  return {
    id: job.job_id,
    name: job.name,
    state: DEFAULT_PROJECT_STATE(),
    currentStep: 0,
    backend: {
      status: job.status,
      // Datas da tela de projetos (ms, ou ``null`` antes de acontecer).
      // ``last_accessed`` fica de fora: muda em toda requisição.
      createdAt: _ms(job.created_at),
      analyzedAt: _ms(job.analyzed_at),
      openedAt: _ms(job.opened_at),
      completedStages: job.completed_stages || [],
      // Stages com artefatos que os parâmetros atuais defasaram. O
      // próximo /run os refaz; voltar os parâmetros os traz de volta.
      staleStages: job.stale_stages || [],
      currentStage: job.current_stage,
      // Fase em curso do run ({stage, phase, done, total, elapsed_s,
      // phase_elapsed_s, remaining_s}), o pedido de interrompê-lo ainda
      // não atendido e onde o último run parou a pedido do usuário.
      progress: job.progress || null,
      cancelRequested: !!job.cancel_requested,
      interrupted: job.interrupted || null,
      hasCorpus: !!job.has_corpus,
      hasResults: !!job.has_results,
      error: job.error || null,
      // Último erro do Registro ainda não resolvido ({ts, etapa}) · acende
      // o ponto vermelho no link "Registro" enquanto não for visto.
      pendingError: job.pending_error || null,
      expiresAt: job.expires_at,
      // Caminho do projeto no filesystem do backend. ``null`` quando a
      // sessão é só em memória ou quando o backend é remoto (fora do
      // Electron).
      folderPath: job.folder_path || null,
      // Total de docs pós-segmentação — ``null`` até o stage ``embed``
      // completar. Alimenta o teto dinâmico do slider de
      // ``min_cluster_size`` na Etapa 06.
      nDocs: job.n_docs ?? null,
      // Documentos da Etapa 02, antes da retenção da Etapa 03: N do mínimo
      // automático da CHD.
      nSegments: job.n_segments ?? null,
      // Coluna de corpus + colunas de contexto atuais. Chegam a cada
      // PATCH /state porque trocar qual variável é o corpus re-roda o
      // load: a Etapa 01 monta a lista de variáveis a partir das duas,
      // com ``textColumn`` encabeçando-a como tipo "texto".
      textColumn: job.text_column || null,
      // Todas as fontes de texto (com duas ou mais, os textos são
      // empilhados) e as células vazias de cada uma.
      textColumns: job.text_columns || null,
      // Por que o backend escolheu essas fontes ("escolha do usuário",
      // "mais palavras", "última coluna", "códigos -*"). A Etapa 01 só
      // reconcilia a lista quando NÃO foi a escolha do usuário.
      textColumnReason: job.text_column_reason || null,
      nDiscardedBySource: job.n_discarded_by_source || null,
      // Códigos ``-*`` de um corpus do IRaMuTeQ, ativos e excluídos.
      textCodes: job.text_codes || null,
      nTextos: job.n_textos ?? null,
      nTextosDescartados: job.n_textos_descartados ?? null,
      metadataColumns: job.metadata_columns || null,
      // Projeto vindo de um pacote (.zip) de outra máquina.
      // ``needsRebuild`` é a leitura útil: veio de um pacote leve e ainda
      // não teve o pipeline reconstruído.
      imported: !!job.imported,
      needsRebuild: !!job.needs_rebuild,
      // Resumo do último replay do diário de refino, quando houve.
      refineReplay: job.refine_replay || null,
      // Tamanho da pasta do projeto, cacheado pelo backend — não
      // recalculado a cada poll. ``null`` até o primeiro corpus subir.
      sizeBytes: job.size_bytes ?? null,
      // Resumo do modelo vivo — documentos, classificados, tópicos —
      // cacheado pelo backend. ``null`` até o stage ``model`` completar,
      // ou depois que ele é invalidado.
      topicStats: job.topic_stats || null,
      // Abordagem da Etapa 05 e método da Etapa 06 com que cada uma
      // rodou · ``null`` antes de rodar ou com a etapa defasada.
      embedApproach: job.embed_approach || null,
      clusteringMethod: job.clustering_method || null,
      // Posto de lado pelo usuário — some da grade padrão, mas continua
      // em disco e funcional.
      archived: !!job.archived,
    },
    // O ``state`` acima é só o default — o do backend chega no
    // ``openProject``, que busca ``GET /jobs/{id}/state``. Enquanto isso
    // não acontece, nada pode disparar um PATCH: gravaria os defaults
    // por cima da configuração real e invalidaria o pipeline.
    stateHydrated: false,
  };
}

// Reconstrói o ``state`` do projeto a partir do ``state.json`` do
// backend, aplicando as mesmas migrações de schema que o cache local
// recebe.
//
// ``refine`` é a exceção: o backend o descarta de propósito (é memória
// de UI do wizard — posições de slider), então a cópia local sobrevive.
function hydrateProjectState(project, remoteState) {
  if (!remoteState || typeof remoteState !== "object") return project;
  const defaults = DEFAULT_PROJECT_STATE();
  const merged = apertarNaFaixa(_mergeDefaults(
    _migrateLimpeza(_migrateTopicsKeys(_migrateSbertWordVectors(_migrateEmbedSplit(remoteState)))),
    defaults,
  ));
  merged.unit = _migrateUnit(merged.unit);
  merged.refine = (project.state && project.state.refine) || defaults.refine;
  return Object.assign({}, project, { state: merged, stateHydrated: true });
}

// Limites do slider de ``min_cluster_size`` para um corpus de ``nDocs``
// documentos: piso de 0,1% do corpus (nunca abaixo de 3), teto de 25% e
// valor inicial de 1%, dentro dos limites. Sem ``nDocs`` (vectorize ainda
// não rodou), teto de 60 e o inicial fica indefinido.
function limitesMinClusterSize(nDocs) {
  if (!nDocs) return { min: 3, max: 60, inicial: null };
  const min = Math.max(3, Math.ceil(nDocs * 0.001));
  const max = Math.max(min, Math.floor(nDocs * 0.25));
  const inicial = Math.min(max, Math.max(min, Math.round(nDocs * 0.01)));
  return { min, max, inicial };
}

// Reconcilia os projetos em cache com a lista autoritativa do backend.
// Retorna um array fresco de projetos adequado para ``setProjects``.
function reconcileProjects(cached, backendJobs) {
  const cachedById = {};
  cached.forEach((p) => {
    if (p && p.id) cachedById[p.id] = p;
  });
  return backendJobs.map((job) => {
    const stub = jobInfoToProjectStub(job);
    const local = cachedById[job.job_id];
    if (local) {
      // job.name === job.job_id indica que o backend usou o job_id como
      // fallback de nome (meta.json ausente ou criado por versão antiga
      // sem campo 'name'). Nesse caso preservamos o nome cacheado
      // localmente, que pode ser o nome real atribuído pelo usuário.
      const name = job.name !== job.job_id ? job.name : (local.name || job.name);
      // Mantém os campos só-do-frontend; atualiza o snapshot do backend.
      return Object.assign({}, local, {
        name,
        backend: stub.backend,
      });
    }
    return stub;
  });
}

// Etapa do wizard → stage do backend que a dá por cumprida.
//
// Refinamento e Resultados não têm stage próprio — acontecem sobre o
// modelo já treinado — e por isso apontam ambas para ``model``: quando
// ele existe, existe o que essas duas etapas mostram.
//
// Fonte única de propósito. O card da lista e a trilha de etapas do
// wizard liam mapas separados, e o da lista não tinha as duas últimas
// linhas: a trilha pintava 8 de 8 concluídas enquanto o card do mesmo
// projeto dizia 7/8.
const STEP_BACKEND_STAGE = {
  corpus: "load",
  unit: "segment",
  preproc: "preprocess",
  lexical: "vectorize",
  embed: "embed",
  topics: "model",
  refine: "model",
  results: "model",
};

// Progresso do projeto, contando uma etapa como feita quando o flag
// local de navegação diz isso OU quando o backend confirma o stage
// correspondente.
//
// A metade do backend não é redundante, e em duas frentes. ``state
// .refine`` nunca é persistido (é memória de UI), então um projeto
// reaberto sem cache local — outra máquina, dados limpos — chegaria
// aqui com os flags zerados mesmo tendo o pipeline inteiro em disco. E
// ``state.results.completed`` nunca chega a ser true em projeto nenhum:
// quem o marcaria é o ``markComplete`` do avançar, e Resultados é a
// última etapa, de onde não se avança. Sem a leitura do backend, 7/8
// era o teto de qualquer projeto.
function computeProgress(project) {
  const stages = (project.backend && project.backend.completedStages) || [];
  let done = 0;
  STEP_DEFS.forEach((s) => {
    const local = project.state[s.id] && project.state[s.id].completed;
    const stage = STEP_BACKEND_STAGE[s.id];
    if (local || (stage && stages.indexOf(stage) >= 0)) done++;
  });
  return { done, total: STEP_DEFS.length, pct: Math.round((done / STEP_DEFS.length) * 100) };
}

// Data da tela de projetos, sempre absoluta: "hoje 14:32", "ontem 09:15",
// "14 out" e, de outro ano, "03 ago 2025". Relativo ("há 3 meses") perde
// precisão com o tempo e pedia regra de plural. Recebe o ``t`` do chamador
// (namespace "app") pelo mesmo motivo do re-render na troca de idioma.
function formatarData(ts, t, locale, agora = Date.now()) {
  if (ts == null) return "·";
  const d = new Date(ts);
  const hoje = new Date(agora);
  const ontem = new Date(agora - 86400000);
  const mesmoDia = (a, b) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const hora = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (mesmoDia(d, hoje)) return t("projectList.today", { hora });
  if (mesmoDia(d, ontem)) return t("projectList.yesterday", { hora });
  const dia = String(d.getDate()).padStart(2, "0");
  const mes = d.toLocaleDateString(locale, { month: "short" }).replace(".", "");
  return d.getFullYear() === hoje.getFullYear() ? `${dia} ${mes}` : `${dia} ${mes} ${d.getFullYear()}`;
}

// Data e hora completas, para o balão da célula de data.
function formatarDataCompleta(ts, locale) {
  if (ts == null) return null;
  return new Date(ts).toLocaleString(locale, {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

// Tamanho de pasta legível — usado pelo card na tela de projetos. Casas
// decimais só acima de 1: "840 KB", "3,4 MB", "1,2 GB".
function formatBytes(bytes) {
  if (bytes == null) return null;
  if (bytes < 1024) return `${bytes} B`;
  const unidades = ["KB", "MB", "GB", "TB"];
  let valor = bytes / 1024;
  let i = 0;
  while (valor >= 1024 && i < unidades.length - 1) {
    valor /= 1024;
    i++;
  }
  const casas = valor < 10 ? 1 : 0;
  return `${valor.toFixed(casas).replace(".", ",")} ${unidades[i]}`;
}

// Debounce leve — usado pelo wizard para coalescer mudanças rápidas de
// state (ex.: arrastar um slider) em uma única chamada PATCH /state.
function debounce(fn, ms) {
  let timer = null;
  const debounced = function (...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, ms);
  };
  debounced.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return debounced;
}

export {
  STORAGE_KEY,
  STEP_DEFS,
  STEP_BACKEND_STAGE,
  DEFAULT_PROJECT_STATE,
  FAIXAS_DO_ESTADO,
  apertarNaFaixa,
  loadCachedProjects,
  saveCachedProjects,
  jobInfoToProjectStub,
  hydrateProjectState,
  reconcileProjects,
  computeProgress,
  limitesMinClusterSize,
  formatarData,
  formatarDataCompleta,
  formatBytes,
  debounce,
};
