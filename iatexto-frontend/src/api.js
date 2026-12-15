// api.js — cliente HTTP para o backend FastAPI do IATexto.
//
// Entrada de módulo ES consumida por todo componente de etapa. Os
// endpoints retornam promises que resolvem para JSON parseado ou
// rejeitam com um ``ApiError`` (código de status + corpo parseado
// quando disponível).
//
// Resolução da base URL (em ordem de preferência):
//   1. ``window.IATEXTO_API_BASE`` definido inline em ``index.html`` —
//      prático para overrides pontuais sem rebuild.
//   2. ``import.meta.env.VITE_IATEXTO_API_BASE`` — o controle canônico
//      para builds de produção (ex.: quando a API vive em outra origem
//      atrás de um reverse proxy).
//   3. A string vazia — URLs relativas. Usada pelo dev server do Vite
//      (``vite.config.js`` faz proxy de ``/api`` e ``/health`` para o
//      backend FastAPI) e por deployments de produção na mesma origem.

// Ordem de resolução da base da API por padrão:
//   1. ``window.IATEXTO_API_BASE`` (definido inline em index.html ou
//      pelo preload do Electron) — override explícito.
//   2. ``VITE_IATEXTO_API_BASE`` env de build-time.
//   3. Se estamos rodando dentro do Electron via ``file://`` (sem
//      origem útil), aponta para o backend embarcado em 127.0.0.1:8000.
//   4. String vazia para deployments de produção na mesma origem atrás
//      de um reverse proxy.

// Módulo não-React: mensagens de erro fabricadas aqui usam ``i18n.t``
// direto, avaliado no instante do erro (são efêmeras — toasts/banners).
import { baixarBlob, nomeDeArquivo } from "./exports/arquivos.js";
import i18n from "./i18n/index.js";
import { mensagemDeErro } from "./i18n/errors.js";
import { filtrosParaExportar } from "./network/filtros_armazem.js";
import { descarregarLayouts } from "./network/layout_store.js";
import { numeroDeExibicao } from "./topicos.js";

function _resolveApiBase() {
  if (typeof window !== "undefined" && window.IATEXTO_API_BASE) {
    return window.IATEXTO_API_BASE;
  }
  if (import.meta.env.VITE_IATEXTO_API_BASE) {
    return import.meta.env.VITE_IATEXTO_API_BASE;
  }
  // Origem ``file://`` significa que estamos no caminho loadFile do
  // Electron — URLs relativas resolveriam para o filesystem local, não
  // HTTP. Cai de volta para o backend embarcado.
  if (typeof window !== "undefined" && window.location?.protocol === "file:") {
    return "http://127.0.0.1:8000";
  }
  return "";
}
const DEFAULT_API_BASE = _resolveApiBase();

export class ApiError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

// Texto de erro de uma resposta HTTP: o código traduzido quando o backend
// o manda; senão o texto cru dentro do molde "API <status>: …".
function mensagemDaResposta(body, status, statusText, molde, falha) {
  const d = body && typeof body === "object" ? body.detail : body;
  if (d && typeof d === "object" && d.code) return mensagemDeErro(d);
  const cru = typeof d === "string" ? d : d ? d.message || JSON.stringify(d) : statusText || i18n.t(falha);
  return i18n.t(molde, { status, message: cru });
}

async function parseError(res) {
  let detail;
  try {
    detail = await res.json();
  } catch {
    try {
      detail = await res.text();
    } catch {
      detail = null;
    }
  }
  const msg = mensagemDaResposta(detail, res.status, res.statusText, "viz:api.httpError", "viz:api.requestFailed");
  if (res.status >= 500) avisarFalhaNoProjeto(res.url);
  return new ApiError(msg, res.status, detail);
}

// Falha inesperada (5xx) numa ação de projeto (refino, exportação...)
// grava erro no Registro; avisa o App para reler o projeto e acender o
// ponto vermelho já. A rota do próprio projeto (`/api/jobs/<id>`, que o
// App relê) fica de fora para não entrar em laço.
function avisarFalhaNoProjeto(url) {
  const m = /\/api\/jobs\/([^/?#]+)\/[^?#]/.exec(url || "");
  if (!m || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENTO_FALHA_NO_PROJETO, { detail: { jobId: decodeURIComponent(m[1]) } }));
}

export const EVENTO_FALHA_NO_PROJETO = "iatexto:project-action-failed";

// Idioma da UI para o backend: é o que decide a língua de relatório,
// tabelas e nomes de arquivo dos exports. Sem isto o navegador mandaria o
// idioma DELE, não o escolhido no app.
function idiomaDaUi() {
  return { "Accept-Language": i18n.language || "pt" };
}

async function jsonFetch(path, options) {
  options = options || {};
  const url = path.startsWith("http") ? path : `${DEFAULT_API_BASE}${path}`;
  const headers = Object.assign(
    { Accept: "application/json" },
    idiomaDaUi(),
    options.body && !(options.body instanceof FormData)
      ? { "Content-Type": "application/json" }
      : {},
    options.headers || {},
  );
  const res = await fetch(url, Object.assign({}, options, { headers }));
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return null;
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return await res.json();
  return await res.text();
}

// O upload multipart usa XHR para obtermos eventos de progresso; só o
// fetch não consegue observar progresso de upload nos navegadores.
function uploadFile(path, file, onProgress, campos = null) {
  return new Promise((resolve, reject) => {
    const url = path.startsWith("http") ? path : `${DEFAULT_API_BASE}${path}`;
    const xhr = new XMLHttpRequest();
    const fd = new FormData();
    fd.append("file", file);
    for (const [chave, valor] of Object.entries(campos || {})) fd.append(chave, valor);
    xhr.open("POST", url, true);
    xhr.setRequestHeader("Accept-Language", idiomaDaUi()["Accept-Language"]);
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(e.loaded / e.total);
      };
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new ApiError(i18n.t("viz:api.parseJsonFailed"), xhr.status, xhr.responseText));
        }
      } else {
        let detail;
        try {
          detail = JSON.parse(xhr.responseText);
        } catch {
          detail = xhr.responseText;
        }
        const msg = mensagemDaResposta(detail, xhr.status, xhr.statusText, "viz:api.uploadHttpError", "viz:api.uploadFailed");
        reject(new ApiError(msg, xhr.status, detail));
      }
    };
    xhr.onerror = () => reject(new ApiError(i18n.t("viz:api.uploadNetworkError"), 0, null));
    xhr.send(fd);
  });
}

// Nome de reserva de um download no padrão único (``exports/arquivos.js``):
// a vista é a chave de i18n ``chave``. O backend manda o mesmo padrão pelo
// ``Content-Disposition``; este só vale se o cabeçalho não chegar.
function nomeDeReserva(chave, ext, { valores, recorte } = {}) {
  return nomeDeArquivo({ vista: i18n.t(chave, valores), recorte, ext });
}

// Downloader compartilhado usado por todas as exportações binárias.
// Parseia o ``Content-Disposition`` para recuperar o nome de arquivo
// que o backend escolheu, e cai de volta para ``defaultName`` quando o
// header está ausente ou não parseável. A entrega é a de ``baixarBlob``
// (no Electron, a janela "Salvar como").
async function downloadAsFile(path, defaultName, { method = "GET", json } = {}) {
  const url = path.startsWith("http") ? path : `${DEFAULT_API_BASE}${path}`;
  const res = await fetch(url, {
    method,
    headers: { Accept: "*/*", ...idiomaDaUi(), ...(json ? { "Content-Type": "application/json" } : {}) },
    ...(json ? { body: JSON.stringify(json) } : {}),
  });
  if (!res.ok) throw await parseError(res);

  const cd = res.headers.get("content-disposition") || "";
  const match = /filename="?([^"]+)"?/i.exec(cd);
  const filename = (match && match[1]) || defaultName;

  const blob = await res.blob();
  baixarBlob(blob, filename);
  return { blob, filename };
}

// Extensão do arquivo de cada formato de exportação de rede. Só serve de
// reserva: o nome de verdade vem do ``Content-Disposition`` do backend.
// O CSV de rede sai em ``.zip`` (nós e ligações).
function extensaoDeRede(formato) {
  return formato === "csv" ? "zip" : formato;
}

// Formato, modo e card na query de exportação de uma rede.
function aplicarExportDeRede(qs, formato, { modo = "tela", rede = null } = {}) {
  qs.set("formato", formato);
  qs.set("modo", modo);
  if (rede != null) qs.set("rede", String(rede));
}

// Recorte do nome de reserva de uma rede: o card (``r2``) e o resto.
function recorteDeRede(rede, ...resto) {
  return [rede != null ? `r${rede}` : null, ...resto].filter(Boolean);
}

// Query da AC (sem a seleção de variáveis, que vai no corpo do POST). Fora
// do objeto ``api`` porque a figura e o export de dados usam a mesma: o
// arquivo tem de descrever a AC da tela.
function afcQuery(cfg = {}) {
  const params = new URLSearchParams();
  const campos = [
    "exibir_topicos", "exibir_palavras", "exibir_metadados", "n_dim", "min_presenca_palavra",
    "top_n_cont_topicos", "top_n_cont_palavras", "top_n_cont_metadados", "reduzir_extremos",
  ];
  campos.forEach((campo) => {
    if (cfg[campo] != null) params.set(campo, String(cfg[campo]));
  });
  return params;
}

// Query da rede de palavras do corpus. Mora fora do objeto ``api`` porque
// o desenho e as duas exportações precisam produzir exatamente a mesma —
// o arquivo baixado tem de descrever a rede que está na tela.
function globalWordNetworkQuery(config = {}) {
  const qs = new URLSearchParams({ kind: config.kind ?? "npmi" });
  const bandeiras = [
    "arvore_maxima",
    "ligacoes_complementares",
    "identificar_comunidades",
    "centralidade_pos_mst",
    "manter_conectada",
  ];
  const diretos = [
    "janela_contexto",
    "min_count",
    "max_count",
    "percentil_min_ligacoes",
    "percentil_min_complementares",
    "metodo_comunidades",
    "resolucao",
    "top_n_palavras",
    "metodo_cor",
  ];
  bandeiras.forEach((campo) => {
    if (config[campo] != null) qs.set(campo, config[campo] ? 1 : 0);
  });
  diretos.forEach((campo) => {
    if (config[campo] != null) qs.set(campo, config[campo]);
  });
  return qs;
}

// Query da rede de palavras de um tópico. Aqui todos os campos têm
// default — o formulário sempre manda os catorze.
function topicWordNetworkQuery(config = {}) {
  const {
    kind = "npmi",
    janela_contexto_rede = 5,
    arvore_maxima = 1,
    ligacoes_complementares = 0,
    min_count = 3,
    max_count = 0,
    percentil_min_ligacoes = 0,
    percentil_min_complementares = 80,
    identificar_comunidades = 1,
    metodo_comunidades = "louvain",
    resolucao = 1,
    top_n_palavras = 50,
    centralidade_pos_mst = true,
    manter_conectada = true,
  } = config;
  return new URLSearchParams({
    kind,
    janela_contexto_rede,
    arvore_maxima: arvore_maxima ? 1 : 0,
    ligacoes_complementares: ligacoes_complementares ? 1 : 0,
    min_count,
    max_count,
    percentil_min_ligacoes,
    percentil_min_complementares,
    identificar_comunidades: identificar_comunidades ? 1 : 0,
    metodo_comunidades,
    resolucao,
    top_n_palavras,
    centralidade_pos_mst: centralidade_pos_mst ? 1 : 0,
    manter_conectada: manter_conectada ? 1 : 0,
  });
}

// Os nomes das comunidades vão para o arquivo como um mapa JSON de id
// para rótulo. Quem os calcula é o navegador — automáticos a partir dos
// nós, ou digitados pelo usuário —, e o backend só os escreve: recalculá-
// los lá daria dois nomes possíveis para a mesma comunidade, e o do
// arquivo não seria o que está na tela.
function aplicarRotulos(params, rotulos) {
  if (rotulos && Object.keys(rotulos).length) {
    params.set("rotulos_comunidade", JSON.stringify(rotulos));
  }
}

// Seleção de variáveis e categorias, que vai no CORPO de um POST (AC e rede
// de tópicos). As listas não têm teto — uma variável identificadora tem
// milhares de categorias — e, na URL, passavam do limite de cabeçalho do
// proxy do Vite (431). Os demais parâmetros seguem na query string.
function selecaoNoCorpo(metadados, excluidas) {
  return { metadados_selecionados: metadados || [], categorias_excluidas: excluidas || [] };
}

// Query da rede de tópicos enriquecida. Os nomes chegam em camelCase do
// formulário e saem em snake_case para a API. As listas de seleção vão no
// corpo (``selecaoNoCorpo``).
function enrichedTopicsNetworkQuery(config = {}) {
  const params = new URLSearchParams();
  const porNome = {
    max_palavras_por_topico: config.maxPalavrasPorTopico,
    max_metadados_por_topico: config.maxMetadadosPorTopico,
    arvore_maxima: config.arvorMaxima,
    ligacoes_complementares: config.ligacoesComplementares,
    percentil_min_ligacoes: config.percentilMinLigacoes,
    percentil_min_complementares: config.percentilMinComplementares,
    identificar_comunidades: config.identificarComunidades,
    metodo_comunidades: config.metodoComunidades,
    resolucao: config.resolucao,
    eliminar_palavras_repetidas: config.eliminarPalavrasRepetidas,
    min_count_topicos: config.minCountTopicos,
    min_count_palavras: config.minCountPalavras,
    min_count_metadados: config.minCountMetadados,
    rotulo_do_topico: config.rotulodoTopico,
    centralidade_pos_mst: config.centralidadePosMst,
    manter_conectada: config.manterConectada,
    exibir_metadados: config.exibirMetadados,
  };
  Object.entries(porNome).forEach(([campo, valor]) => {
    if (valor != null) params.set(campo, String(valor));
  });
  return params;
}

// Campos sob ``state`` que existem puramente como memória de UI local
// do wizard (posições de slider, rótulos em digitação) e não têm
// influência sobre o pipeline do backend. O PATCH /state é
// *destrutivo* — o backend zera ``completed_stages`` a cada atualização
// de state, então o próximo /run reconstrói do zero. Enviar esses
// campos só-de-UI invalidaria o modelo treinado a cada tecla durante a
// Etapa 07. Remove-os de qualquer payload de state enviado;
// ``state.refine`` é reconstruído localmente a partir dos defaults no
// reload, o que é a UX correta (o usuário não esperaria que os sliders
// de refinamento sobrevivessem a um refresh da página, de qualquer
// forma).
const UI_ONLY_STATE_FIELDS = ["refine"];
function stripUiOnlyFields(state) {
  if (!state || typeof state !== "object") return state;
  const out = {};
  for (const k of Object.keys(state)) {
    if (UI_ONLY_STATE_FIELDS.indexOf(k) >= 0) continue;
    out[k] = state[k];
  }
  return out;
}

// Query string comum dos endpoints de texto: busca livre + janela de
// paginação. Os cinco modais paginam do mesmo jeito, sobre o ``total``
// exato que a resposta traz.
// ``term`` é o chip de especificidade ativo: restringe aos documentos com
// o termo e o realça como termo procurado.
function textQuery({ search, term, offset = 0, limit = 10 } = {}, extra = {}) {
  const params = { ...extra, offset, limit };
  if (search && search.trim()) params.search = search.trim();
  if (term) params.term = term;
  return new URLSearchParams(params).toString();
}

// Especificidades (``{ part, reference, terms }``) dos documentos com um
// termo ou uma categoria: no tópico, ou no corpus inteiro com ``topicN``
// nulo. ``tipo`` é "word" ou "metadata"; ``alvo``, o termo ou a categoria.
function caminhoDeEspecificidades(id, topicN, tipo, alvo) {
  const base = `/api/jobs/${encodeURIComponent(id)}/results`;
  const chave = tipo === "metadata" ? "value" : "word";
  const rota = topicN == null
    ? `${tipo === "metadata" ? "metadata" : "words"}/${tipo}-specificities`
    : `topic/${topicN}/${tipo}-specificities`;
  return `${base}/${rota}?${new URLSearchParams({ [chave]: alvo })}`;
}

// Janela do modal de coocorrência na query: só os documentos com o par a
// até ``janela`` termos, e ``todos`` acrescenta os demais. Sem janela, a
// lista é a de sempre (os dois termos em qualquer posição).
function janelaDoPar(opts) {
  if (!opts?.janela) return {};
  return { janela: opts.janela, todos: opts.todos ? "true" : "false" };
}

// Query da nuvem de um tópico, igual para o PNG e o SVG: com parâmetros
// diferentes o arranjo muda, e o arquivo baixado não seria a figura da tela.
function sufixoDaNuvem(opts) {
  const qs = new URLSearchParams();
  if (opts?.width) qs.set("width", opts.width);
  if (opts?.height) qs.set("height", opts.height);
  if (opts?.maxWords) qs.set("max_words", opts.maxWords);
  if (opts?.forma) qs.set("forma", opts.forma);
  // Os dois aceitam 0, então a checagem é por presença, não por valor.
  if (opts?.relativeScaling != null) qs.set("relative_scaling", opts.relativeScaling);
  if (opts?.preferHorizontal != null) qs.set("prefer_horizontal", opts.preferHorizontal);
  if (opts?.minFontSize) qs.set("min_font_size", opts.minFontSize);
  return qs.toString() ? `?${qs}` : "";
}

// Um ponto da série temporal na query: o período e os parâmetros de
// cálculo da série, sem os nulos (que iriam como o texto "null").
function parametrosDoPonto(period, cfg) {
  const params = { period, date_column: cfg.date_column };
  if (cfg.n_bins != null) params.n_bins = String(cfg.n_bins);
  if (cfg.date_format) params.date_format = cfg.date_format;
  if (cfg.divisao) params.divisao = cfg.divisao;
  return params;
}

// A query da aba "Corpus": a de qualquer leitor mais os filtros dela.
// ``topics`` e ``meta`` vão REPETIDOS, uma chave por valor, que é como o
// FastAPI lê uma lista — juntá-los por vírgula chegaria lá como um valor
// só, chamado "0,3".
function corpusQuery(opts = {}) {
  const params = new URLSearchParams(textQuery(opts));
  const filtro = opts.filtro;
  if (!filtro) return params.toString();
  (filtro.topics || []).forEach((n) => params.append("topics", String(n)));
  (filtro.meta || []).forEach((v) => params.append("meta", v));
  if (filtro.minDocs != null) params.set("min_docs", String(filtro.minDocs));
  if (filtro.maxDocs != null) params.set("max_docs", String(filtro.maxDocs));
  if (filtro.diversity) params.set("diversity", filtro.diversity);
  return params.toString();
}

// Opções de fetch dos endpoints de texto. Só carrega o ``signal``, e existe
// para que abandonar uma consulta libere a conexão em vez de só descartar o
// resultado quando ele chega. O handler síncrono do FastAPI não é
// interrompível — a thread termina de montar a resposta de qualquer jeito —,
// mas o navegador para de segurar um dos seis slots por origem e não gasta
// download nem parse de um JSON que ninguém vai ler.
function textFetchOpts({ signal } = {}) {
  return signal ? { signal } : undefined;
}

const api = {
  base: DEFAULT_API_BASE,
  ApiError,

  // --- Health ---
  health: () => jsonFetch("/health"),
  // PyTorch carregado pelo backend e se a GPU responde (aba Processamento).
  getTorch: () => jsonFetch("/api/sistema/torch"),
  // Núcleos lógicos da máquina: teto dos campos de paralelismo da Etapa 05.
  getNucleos: () => jsonFetch("/api/sistema/nucleos"),

  // --- Idiomas (Etapas 02/03) ---
  // Matriz estática: por idioma, quais fontes de stopwords o cobrem e se
  // há lematizador / stemmer. Não depende de job nem de corpus, então o
  // app busca uma vez e memoiza. É o que permite desabilitar opção com o
  // motivo à mostra em vez de falhar em silêncio no backend.
  getLanguages: () => jsonFetch("/api/languages"),

  // Empates de lema entre os idiomas de um corpus multilíngue: formas que
  // ocorrem em mais de um idioma e receberiam lemas diferentes. Roda sobre
  // as saídas da segmentação, então responde antes do primeiro
  // pré-processamento. ``ready: false`` enquanto o segment não rodou.
  getLemmaTies: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/lemma-ties`),

  // --- Jobs CRUD ---
  listJobs: () => jsonFetch("/api/jobs"),
  getJob: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}`),
  // Configuração do wizard como está em ``state.json``. É o que permite
  // abrir um projeto que não está no localStorage — outra máquina, outro
  // navegador, dados limpos — sem cair nos defaults e, no primeiro
  // PATCH, gravá-los por cima da configuração boa.
  getJobState: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/state`),
  // Renomear. Caminho separado do PATCH /state de propósito: esse manda
  // a configuração inteira e faz o backend reavaliar quais stages
  // ficaram stale, o que renomear um projeto não deve provocar.
  renameJob: (id, name) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),
  // Cópia completa da pasta (corpus, config, artefatos, modelo, diário)
  // sob um job_id novo — para testar outro refino sem perder o
  // resultado atual. Local e imediata; não confundir com o pacote de
  // projeto, que é leve e cruza máquinas.
  duplicateJob: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/duplicate`, { method: "POST" }),
  // Põe de lado / traz de volta — some/reaparece na grade padrão, sem
  // tocar em nada no disco.
  archiveJob: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/archive`, { method: "POST" }),
  unarchiveJob: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/unarchive`, { method: "POST" }),
  // Marca a entrada no projeto · data "Aberto" da tela de projetos.
  markJobOpened: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/opened`, { method: "POST" }),
  // Apaga os artefatos do pipeline (mantém corpus + configuração) para
  // liberar espaço em disco — o projeto volta a "etapa 0" e continua
  // reprocessável do zero.
  freeSpace: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/free-space`, { method: "POST" }),
  createJob: (name, state) =>
    jsonFetch("/api/jobs", {
      method: "POST",
      body: JSON.stringify({
        name: name || i18n.t("app:projectDialogs.newTitle"),
        state: stripUiOnlyFields(state) || {},
      }),
    }),
  updateJobState: (id, state, name) => {
    const payload = stripUiOnlyFields(state);
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/state`, {
      method: "PATCH",
      body: JSON.stringify(name !== undefined ? { state: payload, name } : { state: payload }),
    });
  },
  deleteJob: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // --- Pacote de projeto (.zip) ---
  // O artefato para levar a análise a outra máquina e continuar
  // trabalhando nela — não confundir com ``downloadPackageZip``, que é o
  // pacote de resultados para quem vai ler. Formato leve: corpus,
  // configuração, dicionário de lemas, avaliações de coerência e o
  // diário de refino; os artefatos do pipeline ficam de fora e são
  // reconstruídos por um run no destino.
  downloadProjectZip: (id) =>
    downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/export/project.zip`,
      nomeDeReserva("exports:files.project", "zip"),
    ),
  importProject: (file, onProgress) => uploadFile("/api/jobs/import", file, onProgress),

  // --- Corpus upload ---
  uploadCorpus: (id, file, onProgress) =>
    uploadFile(`/api/jobs/${encodeURIComponent(id)}/corpus`, file, onProgress),
  // Tira o corpus do projeto: apaga o arquivo e todo o pipeline derivado.
  deleteCorpus: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/corpus`, { method: "DELETE" }),

  // --- Dicionário de lemas do usuário (o overlay da Etapa 03) ---
  // Um arquivo por projeto, com uma seção por idioma. Não substitui a fonte
  // escolhida: as formas que o usuário escreveu ganham, o resto vem da
  // fonte. A leitura é paginada e a escrita é por DIFF, porque um idioma
  // pode ter dezenas de milhares de pares.
  //
  // O upload aceita JSON {"forma": "lema"} ou tabela de duas colunas
  // (CSV/TSV) e substitui a seção daquele idioma; o backend normaliza e
  // valida, então o erro de formato aparece aqui e não no meio da execução.
  uploadLemmaDict: (id, file, lang, onProgress) =>
    uploadFile(`/api/jobs/${encodeURIComponent(id)}/lemma-dict`, file, onProgress, { lang }),
  getLemmaDict: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/lemma-dict`),
  // O dicionário forma→token que a análise produziu — a normalização inteira
  // materializada, no mesmo formato que o ``uploadLemmaDict`` aceita de volta.
  // Exige o pré-processamento concluído (409 antes disso).
  downloadNormalizationDict: (id) =>
    downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/normalization-dict`,
      nomeDeReserva("exports:files.normalization", "json")
    ),
  listLemmaDict: (id, lang, page = 0, pageSize = 20, q = "") => {
    const params = new URLSearchParams({ page, page_size: pageSize, q });
    return jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/lemma-dict/${encodeURIComponent(lang)}?${params.toString()}`
    );
  },
  // O que a fonte escolhida faz com uma forma hoje — o editor mostra só as
  // correções do usuário, então sem isto a fonte ativa fica invisível.
  lookupLemma: (id, lang, forma) => {
    const params = new URLSearchParams({ forma });
    return jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/lemma-dict/${encodeURIComponent(lang)}/lookup?${params.toString()}`
    );
  },
  patchLemmaDict: (id, lang, upsert, remove) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/lemma-dict/${encodeURIComponent(lang)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ upsert: upsert || {}, remove: remove || [] }),
    }),
  deleteLemmaDictLang: (id, lang) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/lemma-dict/${encodeURIComponent(lang)}`, {
      method: "DELETE",
    }),
  deleteLemmaDict: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/lemma-dict`, { method: "DELETE" }),

  // --- Vista das redes (Etapa 07): disposição, nomes de comunidade, física ---
  // Lida por rede, sob demanda; gravada em lote com as redes alteradas (ver
  // ``network/layout_store.js``). ``keepalive`` deixa o envio terminar
  // mesmo com a página fechando.
  getNetworkView: (id, escopo) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/network-views/${encodeURIComponent(escopo)}`),
  patchNetworkViews: (id, escopos, { keepalive = false } = {}) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/network-views`, {
      method: "PATCH",
      body: JSON.stringify({ escopos }),
      keepalive,
    }),

  // Apaga o que uma rede de palavras excluída gravou: vistas, física e
  // resultados em disco. ``prefixo`` é ``corpus.r<id>`` ou ``topico.r<id>``.
  deleteWordNetwork: (id, prefixo) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/word-networks/${encodeURIComponent(prefixo)}`, {
      method: "DELETE",
    }),

  // --- Pipeline ---
  // ``force=true`` re-executa o ``target`` mesmo se já estiver em
  // ``completed_stages`` — backend invalida ele + todos os downstream
  // antes de rodar. Usado pelo botão "Re-executar" do StageRunControl.
  runPipeline: (id, target, { force = false } = {}) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/run`, {
      method: "POST",
      body: JSON.stringify({ target: target || "all", force: !!force }),
    }),
  runStatus: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/run/status`),
  // Pede a interrupção do run em curso; o backend para no próximo ponto
  // seguro e o polling do run vê o status sair de ``running``.
  cancelRun: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/run/cancel`, { method: "POST" }),
  // Registro de eventos do projeto, em ordem cronológica.
  projectLogs: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/logs`),

  // --- Results ---
  getLexical: (id, metric, topN) => {
    const params = new URLSearchParams();
    if (metric) params.set("metric", metric);
    if (topN) params.set("top_n", String(topN));
    const qs = params.toString();
    return jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/lexical${qs ? `?${qs}` : ""}`,
    );
  },
  getTopics: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/topics`),
  // Sumário congelado no fim da modelagem — tópicos iniciais (pré-fusão)
  // com os rótulos automáticos do vocabulário. Usado só pela prévia da
  // Etapa 06: as telas seguintes leem o modelo refinado em ``getTopics``.
  getInitialTopics: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/topics/initial`),
  getTopicDetail: (id, n) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/topic/${n}`),
  getUmap: (id, sample) => {
    const qs = sample != null ? `?sample=${sample}` : "";
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/umap${qs}`);
  },
  // Resumo do espaço de origem da Etapa 05: ``variancia_retida`` (LSA, 0
  // a 1), ``documentos_em_pedacos`` e ``dispositivo`` (SBERT/Qwen);
  // ``null`` fora da abordagem.
  getEmbedSummary: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/embed/summary`),
  // Dados do mapa semântico de palavras — a figura é montada por
  // src/charts/word_map.js. Só os parâmetros de CÁLCULO viajam;
  // fonte/dimensões são client-side.
  // ``dims`` ∈ {2, 3}; filtro e top n por N (documentos com o termo).
  getWordMapData: (id, { dims = 2, minN, maxN, topN, reduzirExtremos } = {}) => {
    const params = new URLSearchParams();
    params.set("dims", String(dims));
    if (minN != null) params.set("min_n", String(minN));
    if (maxN != null) params.set("max_n", String(maxN));
    if (topN != null) params.set("top_n", String(topN));
    if (reduzirExtremos) params.set("reduzir_extremos", "true");
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/embed/word-map?${params.toString()}`);
  },
  // Termos mais próximos de ``word`` no espaço UMAP de n dimensões (o
  // critério do N-Simi). Os filtros do mapa definem quem está "no mapa";
  // ``scope`` ∈ {"mapa", "vocabulario"}.
  getWordNeighbors: (id, word, { k = 20, scope = "mapa", minN, maxN, topN } = {}) => {
    const params = new URLSearchParams();
    params.set("word", word);
    params.set("k", String(k));
    params.set("scope", scope);
    if (minN != null) params.set("min_n", String(minN));
    if (maxN != null) params.set("max_n", String(maxN));
    if (topN != null) params.set("top_n", String(topN));
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/embed/word-neighbors?${params.toString()}`);
  },
  // Dados de um mapa semântico dos resultados — a figura é montada por
  // src/charts/semantic_map.js. ``calculo`` são só os parâmetros do backend
  // (``calculoDoPlano``); o id do mapa só interessa ao pacote, que tem um
  // arquivo por mapa.
  // eslint-disable-next-line no-unused-vars
  getSemanticMapData: (id, calculo, mapId) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/semantic-map`, {
      method: "POST",
      body: JSON.stringify(calculo),
    }),
  // ``arvore`` = "chd": junções = divisões da CHD (distância = degrau),
  // quando ela ainda representa os tópicos; senão, a de similaridade (UPGMA).
  getDendrogram: (id, arvore = "similaridade") =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/dendrogram${arvore !== "similaridade" ? `?arvore=${arvore}` : ""}`),
  // Dados da figura do dendrograma final — a figura é montada por
  // src/charts/dendrogram.js; largura é client-side, só ``top_n`` recorta
  // o cálculo. ``arvore`` = "chd" desenha a árvore das divisões da CHD.
  getDendrogramFigureData: (id, topN, arvore = "similaridade") => {
    const params = new URLSearchParams();
    if (topN != null) params.set("top_n", String(topN));
    if (arvore !== "similaridade") params.set("arvore", arvore);
    const qs = params.toString();
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/dendrogram/figure${qs ? `?${qs}` : ""}`);
  },
  // Dados congelados do dendrograma pré-fusão — capturados no instante
  // da fusão; 404 enquanto ela não rodar (estado leve de "sem
  // snapshot"). Os rótulos pré-fusão são reaplicados a cada chamada,
  // então editá-los reflete aqui sem re-executar nada.
  getDendrogramPreFusionFigureData: (id, arvore = "similaridade") =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/dendrogram/pre-fusion/figure${arvore !== "similaridade" ? `?arvore=${arvore}` : ""}`),
  // Dados da figura AFC — a figura é montada por src/charts/afc.js. Só
  // parâmetros de cálculo/recorte viajam; fontes/rótulo/dimensões são
  // client-side. ``min_presenca_palavra`` é o único que refaz o ajuste da
  // CA; ``n_dim`` (2 ou 3) e os ``top_n_*`` só mudam o que é desenhado.
  // Os ``min_n_*`` são o piso de contagem do relatório e não são enviados
  // daqui — o painel usa os ``top_n_*``. O id da AC só interessa ao pacote,
  // que tem um arquivo por card.
  // eslint-disable-next-line no-unused-vars
  getAfcFigureData: (id, cfg = {}, acId = null) => {
    const qs = afcQuery(cfg).toString();
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/afc/figure${qs ? `?${qs}` : ""}`, {
      method: "POST",
      body: JSON.stringify(selecaoNoCorpo(cfg.metadados_selecionados, cfg.categorias_excluidas)),
    });
  },

  // --- Dados das vistas Plotly em arquivo. Cada um repete os parâmetros
  // do desenho, mais ``formato`` (xlsx, csv, json). Sai sempre tudo; o que
  // a tela recorta vira coluna de marca ou filtro na planilha. ---
  // ``numero`` é o do card.
  downloadAfcData: (id, cfg, formato, numero = 1) => {
    const qs = afcQuery(cfg);
    qs.set("numero", String(numero));
    qs.set("formato", formato);
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/afc/export?${qs}`,
      nomeDeReserva("exports:files.afcImage", formato, { valores: { n: numero, dims: cfg.n_dim } }),
      { method: "POST", json: selecaoNoCorpo(cfg.metadados_selecionados, cfg.categorias_excluidas) },
    );
  },
  // Uma tabela por camada ligada no mapa. ``numero`` é o do card.
  downloadSemanticMapData: (id, calculo, { numero, reduzirExtremos }, formato) => {
    const qs = new URLSearchParams({ numero: String(numero), reduzir_extremos: String(Boolean(reduzirExtremos)), formato });
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/semantic-map/export?${qs}`,
      nomeDeReserva("exports:files.resultsMapImage", formato, { valores: { n: numero, dims: calculo.n_dim } }),
      { method: "POST", json: calculo },
    );
  },
  downloadDendrogramData: (id, { topN = null, arvore = "similaridade", preFusao = false }, formato) => {
    const qs = new URLSearchParams({ arvore, pre_fusao: String(preFusao), formato });
    if (topN != null) qs.set("top_n", String(topN));
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/dendrogram/export?${qs}`,
      nomeDeReserva(preFusao ? "exports:files.dendrogramPreFusionImage" : "exports:files.dendrogramImage", formato),
    );
  },
  // Tabelas que o front já tem inteiras (vizinhos, tópicos da Etapa 06,
  // Perfil, vocabulário associado): o backend só escreve o arquivo, com o
  // "Sobre" e o nome no padrão único. ``pedido`` = { vista, recorte,
  // parametros: [[chave, valor]], tabelas: [{ nome, colunas, linhas }] }.
  downloadTables: (id, pedido, formato, nomeReserva) =>
    downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/export/tables?formato=${encodeURIComponent(formato)}`,
      nomeDeReserva(nomeReserva, formato, { recorte: pedido.recorte }),
      { method: "POST", json: pedido },
    ),
  // Tabelas paginadas no servidor: todas as linhas, na ordem da tabela (a
  // busca se refaz na planilha).
  downloadVocabularyData: (id, { sortBy, sortDir } = {}, formato) => {
    const qs = new URLSearchParams({ sort_by: sortBy, sort_dir: sortDir, formato });
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/vocabulary/stats/export?${qs}`,
      nomeDeReserva("exports:files.vocabulary", formato),
    );
  },
  downloadRemovedVocabularyData: (id, { sortBy, sortDir } = {}, formato) => {
    const qs = new URLSearchParams({ sort_by: sortBy, sort_dir: sortDir, formato });
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/vocabulary/stopwords/export?${qs}`,
      nomeDeReserva("exports:files.removedVocabulary", formato),
    );
  },
  downloadChi2Data: (id, { sortBy, sortDir } = {}, formato) => {
    const qs = new URLSearchParams({ sort_by: sortBy, sort_dir: sortDir, formato });
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/chi2-stats/export?${qs}`,
      nomeDeReserva("exports:files.chi2", formato),
    );
  },
  downloadWordcloudData: (id, topicN, opts, formato) => {
    const sufixo = sufixoDaNuvem(opts);
    const extra = `formato=${encodeURIComponent(formato)}`;
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/wordcloud/export${sufixo ? `${sufixo}&` : "?"}${extra}`,
      nomeDeReserva("exports:files.wordcloudData", formato, { recorte: `t${String(numeroDeExibicao(topicN)).padStart(2, "0")}` }),
    );
  },
  // Conjunto de documentos: os
  // característicos de um tópico (``conjunto: "topic"``), os do tópico
  // inicial (``"preFusion"``) ou o recorte da aba Corpus (``"corpus"``,
  // com o ``filtro`` dela). ``quantidade`` nula = todos. ``formato``:
  // html, iramuteq, iramuteqProcessado, csv ou json.
  downloadDocumentSet: (id, { conjunto, topicN = null, busca = "", quantidade = null, filtro = null }, formato) => {
    const qs = new URLSearchParams({ conjunto, formato });
    if (topicN != null) qs.set("topic_n", String(topicN));
    if (busca && busca.trim()) qs.set("search", busca.trim());
    if (quantidade != null) qs.set("quantidade", String(quantidade));
    if (filtro) {
      (filtro.topics || []).forEach((n) => qs.append("topics", String(n)));
      (filtro.meta || []).forEach((v) => qs.append("meta", v));
      if (filtro.minDocs != null) qs.set("min_docs", String(filtro.minDocs));
      if (filtro.maxDocs != null) qs.set("max_docs", String(filtro.maxDocs));
      if (filtro.diversity) qs.set("diversity", filtro.diversity);
    }
    const chave = { topic: "documentsTopic", preFusion: "documentsPreFusion", corpus: "documentsCorpus" }[conjunto];
    const ext = formato.startsWith("iramuteq") ? "txt" : formato;
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/documents/export?${qs}`,
      nomeDeReserva(`exports:files.${chave}`, ext),
    );
  },
  downloadTimeSeriesData: (id, cfg, formato) => {
    const qs = new URLSearchParams({ formato });
    if (cfg.date_column) qs.set("date_column", cfg.date_column);
    if (cfg.n_bins != null) qs.set("n_bins", String(cfg.n_bins));
    if (cfg.date_format) qs.set("date_format", cfg.date_format);
    if (cfg.divisao) qs.set("divisao", cfg.divisao);
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/topics/time-series/export?${qs}`,
      nomeDeReserva("exports:files.timeSeriesImage", formato),
    );
  },
  downloadWordMapData: (id, { dims = 2, minN, maxN, topN, reduzirExtremos } = {}, formato) => {
    const qs = new URLSearchParams({ dims: String(dims), formato });
    if (minN != null) qs.set("min_n", String(minN));
    if (maxN != null) qs.set("max_n", String(maxN));
    if (topN != null) qs.set("top_n", String(topN));
    if (reduzirExtremos) qs.set("reduzir_extremos", "true");
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/embed/word-map/export?${qs}`,
      nomeDeReserva("exports:files.semanticMapImage", formato, { valores: { dims } }),
    );
  },
  // Vocabulário característico por tópico — todas as palavras do tópico
  // (união N-TF-IDF ∪ N-SIMI ∪ χ²) com f, F, n, N, percentuais,
  // scores N-TF-IDF e N-SIMI, χ² e marcador de significância.
  getTopicVocabulary: (id, topicN) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/vocabulary`,
    ),
  // Variáveis associadas ao tópico — categorias de metadado
  // sobrerrepresentadas segundo o χ², com contingência e significância.
  // Aba irmã do vocabulário, e endpoint à parte: abrir uma não deve
  // trazer a outra a reboque.
  getTopicMetadata: (id, topicN) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/metadata-associations`,
    ),
  // Quantas linhas os cards Variáveis associadas e Sub-representados do
  // Perfil terão em cada tópico: os chips saem daqui, sem esperar as tabelas.
  getProfileCards: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/profile-cards`),
  // Termos e categorias sub-representados no tópico (card do Perfil).
  getTopicUnderrepresented: (id, topicN) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/underrepresented`,
    ),
  // Tabela de Associações estatísticas (χ²) — cada linha já traz escores e
  // contingência juntos, paginada e com busca server-side.
  getChi2Stats: (id, { page = 0, pageSize = 50, q = "", sortBy = "max_abs", sortDir = "desc" } = {}) => {
    const params = new URLSearchParams({ page: String(page), page_size: String(pageSize), sort_by: sortBy, sort_dir: sortDir });
    if (q) params.set("q", q);
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/chi2-stats?${params.toString()}`);
  },
  // Nuvem de palavras por tópico em base64 (PNG). Gerada com a
  // abordagem do relatório: grau de convergência χ²/TF-IDF/Simi → intensidade de cor.
  // opts {width, height, maxWords, forma}: o card de nó da rede pede um
  // formato quase quadrado e com menos palavras, senão a nuvem sai
  // ilegível; a aba Nuvem segue a config de nuvem do projeto.
  getTopicWordcloud: (id, topicN, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/wordcloud${sufixoDaNuvem(opts)}`,
    ),
  // A mesma nuvem em SVG, baixada como arquivo. Vetorial: cada palavra é
  // um ``<text>`` com a fonte embutida, então imprime em qualquer
  // resolução. O arranjo tem semente fixa no backend, então o arquivo é a
  // figura que está na tela — não um novo sorteio. Os ``opts`` precisam
  // ser os mesmos usados no PNG, senão o layout muda.
  downloadTopicWordcloudSvg: (id, topicN, opts) => {
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/wordcloud.svg${sufixoDaNuvem(opts)}`,
      nomeDeReserva("exports:files.wordcloud", "svg", { valores: { n: numeroDeExibicao(topicN) } }),
    );
  },
  // Arranjos das nuvens desenhadas como nó da rede de tópicos, em lote.
  // Tópico sem nuvem fica fora de ``clouds``. ``widths`` é a largura de cada
  // nó na tela, na ordem de ``topics``: a fonte mínima vale em px de tela.
  getTopicNodeClouds: (id, { topics, forma, maxWords, relativeScaling, widths, minFontPx }) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/topic-node-clouds`, {
      method: "POST",
      body: JSON.stringify({
        topics,
        forma,
        max_words: maxWords,
        relative_scaling: relativeScaling,
        widths,
        min_font_px: minFontPx,
      }),
    }),
  // Um documento pelo índice no corpus — clique num ponto do mapa UMAP.
  // Mesmo envelope dos textos representativos, com um item só: o painel
  // que exibe é o mesmo.
  getDocumentText: (id, docIndex, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/document/${docIndex}`,
      textFetchOpts(opts),
    ),
  // Top-N textos representativos por tópico com spans estruturados
  // (``marks`` ⊆ {tfidf, simi, chi2}) — concatenar ``text`` ao longo
  // dos spans reconstrói o texto bruto exatamente.
  getHighlightedTexts: (id, topicN, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/highlighted-texts?${textQuery(opts)}`,
      textFetchOpts(opts),
    ),
  // Documentos de um tópico do modelo anterior à fusão (folha do
  // dendrograma pré-fusão). Cada item traz o tópico atual em ``doc_topic_n``.
  getPreFusionTexts: (id, topicN, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/pre-fusion-topic/${topicN}/texts?${textQuery(opts)}`,
      textFetchOpts(opts),
    ),
  // Documentos de um tópico num período da série temporal (clique no
  // ponto). ``cfg`` são os mesmos parâmetros de cálculo da série, para o
  // backend contar os mesmos documentos; ``period`` é o ``x`` do ponto e
  // ``opts.term`` restringe aos documentos com aquele termo.
  getTimeSeriesTexts: (id, topicN, period, cfg, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/time-series-texts?${textQuery(opts, parametrosDoPonto(period, cfg))}`,
      textFetchOpts(opts),
    ),
  // Os termos específicos de um ponto da série (χ² do período diante do
  // tópico): ``{ part, reference, terms }``, os chips do modal do ponto.
  getTimeSeriesTerms: (id, topicN, period, cfg) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/time-series-terms?${new URLSearchParams(parametrosDoPonto(period, cfg))}`,
    ),
  // Chips de especificidade dos modais de termo e de variável, na aba de
  // um tópico ou, com ``topicN`` nulo, na aba Corpus geral.
  getSpecificities: (id, topicN, tipo, alvo) =>
    jsonFetch(caminhoDeEspecificidades(id, topicN, tipo, alvo)),
  // Textos do tópico que contêm a palavra alvo (duplo-clique na rede).
  // marks inclui "target" na palavra alvo + chi2/simi/tfidf normais.
  // search filtra e marca "search" nos trechos que casam a query.
  getWordTexts: (id, topicN, word, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/word-texts?${textQuery(opts, { word })}`,
      textFetchOpts(opts),
    ),
  // Textos do tópico que carregam um valor de metadado — duplo-clique num
  // nó de metadado ou na aresta tópico↔metadado da rede enriquecida.
  getMetadataTexts: (id, topicN, value, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/metadata-texts?${textQuery(opts, { value })}`,
      textFetchOpts(opts),
    ),
  // Textos do tópico com coocorrência de dois termos (duplo-clique em aresta).
  // Ambos os termos recebem a marca "target". search filtra e marca "search".
  getEdgeTexts: (id, topicN, wordA, wordB, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topic/${topicN}/edge-texts?${textQuery(opts, { word_a: wordA, word_b: wordB, ...janelaDoPar(opts) })}`,
      textFetchOpts(opts),
    ),
  // Colunas de metadados que contêm datas reconhecíveis: só elas vão para
  // o seletor de coluna
  // da série temporal. Retorna { columns: [{name, valid_fraction, n_total}] }.
  getDateColumns: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/date-columns`),

  // Dados da série temporal — a figura é montada por
  // src/charts/time_series.js. Só os parâmetros de CÁLCULO viajam
  // (coluna, binning, modo); seleção de tópicos, top-N e
  // absoluto/relativo são recortes client-side sem refetch.
  // ``cfg.date_format`` ausente/null = inferência flexível no backend.
  getTimeSeriesData: (id, cfg = {}) => {
    const params = new URLSearchParams();
    if (cfg.date_column) params.set("date_column", cfg.date_column);
    if (cfg.n_bins != null) params.set("n_bins", String(cfg.n_bins));
    if (cfg.date_format) params.set("date_format", cfg.date_format);
    if (cfg.divisao) params.set("divisao", cfg.divisao);
    const qs = params.toString();
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/topics/time-series${qs ? `?${qs}` : ""}`);
  },
  // Rede total de palavras — ``kind`` ∈ {npmi (default), coocorrencia,
  // semantica, jaccard}. Aceita config opcionais: arvore_maxima, min_count,
  // percentil_min_ligacoes, etc. ``rede`` é o id do card ("1 · NPMI"): com
  // ele, o backend grava o resultado e o devolve sem recalcular.
  getGlobalWordNetwork: (id, config = {}, rede = null) => {
    const qs = globalWordNetworkQuery(config);
    if (rede != null) qs.set("rede", rede);
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/words/network?${qs}`);
  },
  // O arquivo tem de descrever a MESMA rede que está na tela, então a
  // exportação repete a query do desenho: o backend remonta a rede e
  // devolve o GraphML do grafo ou o CSV das ligações.
  downloadGlobalWordNetworkData: (id, formato, config = {}, rotulos, opcoes = {}) => {
    const qs = globalWordNetworkQuery(config);
    aplicarExportDeRede(qs, formato, opcoes);
    aplicarRotulos(qs, rotulos);
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/words/network/export?${qs}`,
      nomeDeReserva("exports:files.wordNetwork", extensaoDeRede(formato), {
        recorte: recorteDeRede(opcoes.rede, config.kind || "npmi"),
      }),
    );
  },
  // Textos do corpus inteiro que contêm a palavra alvo, sem recorte de
  // tópico — usado na aba "Corpus geral" do modal de textos da rede
  // geral de palavras (duplo-clique em nó).
  getWordTextsGlobal: (id, word, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/words/word-texts?${textQuery(opts, { word })}`,
      textFetchOpts(opts),
    ),
  // Textos do corpus inteiro com coocorrência de dois termos, sem
  // recorte de tópico — aba "Corpus geral" do modal de coocorrência
  // (duplo-clique em aresta) na rede geral de palavras.
  getEdgeTextsGlobal: (id, wordA, wordB, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/words/edge-texts?${textQuery(opts, { word_a: wordA, word_b: wordB, ...janelaDoPar(opts) })}`,
      textFetchOpts(opts),
    ),
  // O corpus inteiro na ordem natural, paginado por TEXTO — a aba
  // "Corpus". Cada item traz os blocos do texto (um por documento, mais
  // os segmentos que a retenção excluiu) e ``suggested_page_size``, o
  // padrão que o tamanho médio dos textos recomenda.
  getCorpusTexts: (id, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/corpus/texts?${corpusQuery(opts)}`,
      textFetchOpts(opts),
    ),
  // As variáveis de contexto com seus valores e o maior número de
  // documentos de um texto — o que o modal de filtro da aba "Corpus"
  // precisa para se desenhar. Não depende de página nem de busca.
  getCorpusFacets: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/corpus/facets`),
  // Fila de abas do modal de textos para uma palavra: em que tópicos ela
  // CARACTERIZA, quantos documentos de cada tópico a carregam, e o total
  // do corpus (aba Corpus geral). Fonte única para os sete pontos de
  // entrada que abrem o modal de textos de palavra.
  getWordTopics: (id, word) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/words/topics?${new URLSearchParams({ word })}`,
    ),
  // Mesma fila de abas de ``getWordTopics``, para uma categoria de
  // metadado. ``value`` é o rótulo dummy "Coluna_Valor" sem o "*".
  getMetadataTopics: (id, value) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/metadata/topics?${new URLSearchParams({ value })}`,
    ),
  // Textos do corpus inteiro que carregam um valor de metadado, sem
  // recorte de tópico — aba "Corpus geral" do modal de textos de variável.
  getMetadataTextsGlobal: (id, value, opts) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/metadata/metadata-texts?${textQuery(opts, { value })}`,
      textFetchOpts(opts),
    ),
  // Rede de palavras por tópico — vocabulário + corpus do tópico, sem comunidades.
  // Espelha ``plot_redes_palavras_por_topico`` via vis.js no frontend.
  getTopicWordNetwork: (id, topicN, config = {}, rede = null) => {
    const qs = topicWordNetworkQuery(config);
    if (rede != null) qs.set("rede", rede);
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/words/network/topic/${topicN}?${qs}`);
  },
  downloadTopicWordNetworkData: (id, topicN, formato, config = {}, rotulos, opcoes = {}) => {
    const qs = topicWordNetworkQuery(config);
    aplicarExportDeRede(qs, formato, opcoes);
    aplicarRotulos(qs, rotulos);
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/words/network/topic/${topicN}/export?${qs}`,
      nomeDeReserva("exports:files.topicWordNetwork", extensaoDeRede(formato), {
        recorte: recorteDeRede(opcoes.rede, `t${String(numeroDeExibicao(topicN)).padStart(2, "0")}`, config.kind),
      }),
    );
  },
  // Rede enriquecida de tópicos — grafo tripartite tópicos + palavras (χ²) + metadados (χ²).
  // Todos os parâmetros são opcionais; None = usa default do config do job.
  // ``rede`` (o id do card) só serve ao viewer exportado, que lê o arquivo
  // daquela rede; o backend recalcula pelos parâmetros.
  getEnrichedTopicsNetwork: (id, config = {}, _rede = null) => {
    const qs = enrichedTopicsNetworkQuery(config).toString();
    return jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/topics/network/enriched${qs ? `?${qs}` : ""}`,
      {
        method: "POST",
        body: JSON.stringify(selecaoNoCorpo(config.metadadosSelecionados, config.categoriasExcluidas)),
      },
    );
  },
  downloadEnrichedTopicsNetworkData: (id, formato, config = {}, rotulos, opcoes = {}) => {
    const qs = enrichedTopicsNetworkQuery(config);
    aplicarExportDeRede(qs, formato, opcoes);
    aplicarRotulos(qs, rotulos);
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/topics/network/enriched/export?${qs}`,
      nomeDeReserva("exports:files.topicNetwork", extensaoDeRede(formato), {
        recorte: recorteDeRede(opcoes.rede),
      }),
      { method: "POST", json: selecaoNoCorpo(config.metadadosSelecionados, config.categoriasExcluidas) },
    );
  },

  // --- Segment stats (Etapa 02) ---
  // Counts (n_textos / n_segmentos / foi_segmentado / linguas_utilizadas)
  // após o stage segment rodar. Usado para o painel lateral da Etapa 02.
  getSegmentStats: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/segment/stats`),
  // Página dos trechos que a segmentação da última execução excluiu, para
  // o modal da Etapa 02; ``reason`` (short · long · noContent) filtra.
  getExcludedPassages: (id, page = 0, pageSize = 15, reason = null) => {
    const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
    if (reason) params.set("reason", reason);
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/segment/excluded/list?${params.toString()}`);
  },
  // Tabela dos trechos que ficaram fora da análise, em ``.xlsx`` ou CSV: os
  // que a segmentação excluiu e, com a Etapa 03 executada, os documentos sem
  // vocabulário.
  downloadExcludedPassages: (id, formato = "xlsx") =>
    downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/results/segment/excluded?formato=${encodeURIComponent(formato)}`,
      nomeDeReserva("exports:files.excludedPassages", formato)
    ),

  // --- Vocabulary tables (Etapa 04) ---
  // ``q`` filtra rows por substring
  // case-insensitive sobre o nome da palavra antes da paginação.
  getVocabularyStats: (id, page = 0, pageSize = 20, q = "", sortBy = "frequencia", sortDir = "desc") => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
      sort_by: sortBy,
      sort_dir: sortDir,
    });
    if (q) params.set("q", q);
    return jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/vocabulary/stats?${params.toString()}`,
    );
  },
  getVocabularyStopwords: (id, page = 0, pageSize = 20, q = "", sortBy = "contagem", sortDir = "desc") => {
    const params = new URLSearchParams({ page, page_size: pageSize, sort_by: sortBy, sort_dir: sortDir });
    if (q) params.set("q", q);
    return jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/results/vocabulary/stopwords?${params.toString()}`,
    );
  },
  // Linhas do vocabulário marcadas como stopword → o que vai para a lista
  // (tokens de antes do stem), mais as formas da linha e o alcance extra.
  resolveStopCandidates: (id, palavras) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/results/vocabulary/stop-candidates`, {
      method: "POST",
      body: JSON.stringify({ palavras }),
    }),

  // --- Preview (live ---
  // Roda o pipeline de pré-proc sobre 300 chars
  // do 1º doc com o config atual. Chamado on-change (debounced) pela
  // coluna lateral da Etapa 03.
  // ``cleaning`` é a limpeza da Etapa 02 como está na tela: a prévia da 03
  // parte do texto limpo e mostra apagado o que a 02 tirou.
  previewPreproc: (id, preproc, maxChars, docIndex = 0, cleaning = null) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/preview/preproc`, {
      method: "POST",
      body: JSON.stringify({
        preproc,
        cleaning,
        max_chars: maxChars != null ? maxChars : 300,
        doc_index: docIndex,
      }),
    }),

  // Quanto dos emojis do corpus o tokenizador do modelo reconhece.
  // ``null`` quando não há o que avisar.
  getEmojiCoverage: (id, model) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/embed/emoji-coverage?model=${encodeURIComponent(model)}`),

  previewSegment: (id, unit, maxChars, docIndex = 0, lang = "pt") =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/preview/segment`, {
      method: "POST",
      body: JSON.stringify({
        unit,
        max_chars: maxChars != null ? maxChars : 3000,
        doc_index: docIndex,
        lang,
      }),
    }),

  // --- Refine (one-shot model adjustments) ---
  getRefineState: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/state`),
  getOutliersPreview: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/outliers/preview`),
  refineOutliers: (id, minSimilaridade) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/outliers`, {
      method: "POST",
      body: JSON.stringify({ min_similaridade: minSimilaridade }),
    }),
  // Desfaz a redução de outliers enquanto nenhuma fusão ou exclusão
  // rodou depois dela.
  refineOutliersRestore: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/outliers/restore`, { method: "POST" }),
  // ``labels_pre_fusao`` nomeia os tópicos do modelo inicial antes de
  // fundir — é o que o dendrograma pré-fusão da Etapa 08 vai exibir.
  refineFusion: (id, { distancia_corte, n_topicos, labels_pre_fusao } = {}) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/fusion`, {
      method: "POST",
      body: JSON.stringify(
        Object.fromEntries(
          Object.entries({ distancia_corte, n_topicos, labels_pre_fusao }).filter(
            ([, v]) => v !== undefined && v !== null,
          ),
        ),
      ),
    }),
  // Fusão por seleção: ``groups`` é [{topics: [n, ...], label}], a fila
  // inteira de uma vez; o modelo é refitado uma vez só.
  refineFusionManual: (id, { groups, labels_pre_fusao }) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/fusion/manual`, {
      method: "POST",
      body: JSON.stringify({ groups, labels_pre_fusao: labels_pre_fusao || {} }),
    }),
  // Desfaz a fusão, em qualquer modo, e o que veio depois dela.
  refineFusionRestore: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/fusion/restore`, { method: "POST" }),
  // Vocabulário dos rótulos automáticos ("Rótulos por", Etapa 06). Não
  // re-modela nem defasa etapa; devolve ``{ fonte, recuo, topics }``.
  setLabelSource: (id, fonte) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/topics/label-source`, {
      method: "PUT",
      body: JSON.stringify({ fonte }),
    }),
  refineLabels: (id, labels) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/labels`, {
      method: "POST",
      body: JSON.stringify({ labels }),
    }),
  // Rótulo de UM tópico, onde a Etapa 08 o mostra: na máscara ``mask``
  // (a exibida) ou, com ``mask`` nulo, no Original. Rótulo vazio volta ao
  // de baixo. 409 se a exibida mudou ou está defasada. Devolve
  // ``{masks, refine}``, como as rotas de máscara.
  refineTopicLabel: (id, topic, label, mask) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/labels/topic`, {
      method: "POST",
      body: JSON.stringify({ topic, label, mask: mask || null }),
    }),
  // Rótulos do modelo pré-fusão — só alteram o dendrograma pré-fusão,
  // não o modelo vivo. 409 enquanto a fusão não tiver rodado.
  refineLabelsPreFusion: (id, labels) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/labels/pre-fusion`, {
      method: "POST",
      body: JSON.stringify({ labels }),
    }),
  // Exclusão de tópicos: manda os documentos para o tópico -1 e refita o
  // modelo. Acumulativo entre chamadas.
  refineExclude: (id, topics) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/exclude`, {
      method: "POST",
      body: JSON.stringify({ topics }),
    }),
  refineExcludeRestore: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/refine/exclude/restore`, {
      method: "POST",
    }),

  // --- Máscaras de rótulos ---
  // Uma máscara é um conjunto nomeado de rótulos alternativos para a
  // mesma análise. Toda rota que muta devolve ``{masks, refine}``: criar,
  // renomear, apagar ou trocar a ativa pode reescrever os rótulos do
  // modelo, então o snapshot de refino já volta junto.
  getMasks: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/masks`),
  getMaskScope: (id, name, scope) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/masks/${encodeURIComponent(name)}/${encodeURIComponent(scope)}`,
    ),
  // ``source`` duplica outra máscara. A criada nasce ativa.
  // ``activate`` falso cria sem trocar a máscara exibida (Etapa 07).
  createMask: (id, name, source, activate = true) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/masks`, {
      method: "POST",
      body: JSON.stringify({ name, source: source || null, activate }),
    }),
  // ``patch`` aceita ``{name}`` para renomear e ``{scope, labels}`` para
  // gravar — juntos ou separados. ``labels`` substitui o escopo inteiro e
  // vai sem o prefixo "N - ".
  // Planilha da máscara: o backend gera o arquivo a partir das linhas e lê o
  // arquivo preenchido de volta, como linhas de texto.
  downloadMaskSheet: (id, linhas, nomeArquivo) =>
    downloadAsFile(`/api/jobs/${encodeURIComponent(id)}/masks/sheet/export`, nomeArquivo, {
      method: "POST",
      json: { linhas },
    }),
  readMaskSheet: async (id, arquivo) => {
    const dados = new FormData();
    dados.append("file", arquivo);
    const res = await fetch(`${DEFAULT_API_BASE}/api/jobs/${encodeURIComponent(id)}/masks/sheet/read`, {
      method: "POST",
      headers: idiomaDaUi(),
      body: dados,
    });
    if (!res.ok) throw await parseError(res);
    return res.json();
  },
  patchMask: (id, name, patch) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/masks/${encodeURIComponent(name)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteMask: (id, name) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/masks/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),
  // ``name`` nulo volta para Original — a ausência de máscara.
  setActiveMask: (id, name) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/masks/active`, {
      method: "POST",
      body: JSON.stringify({ name: name || null }),
    }),
  // O inventário de rótulos de metadado: as modalidades da análise e as
  // descritivas, cada uma com a string exata que aparece nos payloads da
  // Etapa 08 (``display``) e a chave da máscara pelo valor ORIGINAL
  // (``key``). O editor da Etapa 07 o usa como lista e a Etapa 08 como
  // tabela de tradução. Não depende de tópico nem de refino.
  getMetadataLabels: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/metadata/labels`),

  // O núcleo do vocabulário — a união dos termos característicos dos
  // tópicos, ordenada por em quantos tópicos cada termo aparece. É o
  // recorte por onde o editor da Etapa 07 começa; o que está fora entra
  // termo a termo por ``getVocabularyStats`` ou pelo CSV.
  getVocabularyCore: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/vocabulary/core`),
  // Quantos rótulos da máscara ainda casam com o vocabulário atual, e
  // quais não casam mais. A máscara nunca é podada sozinha: um termo
  // volta quando o ``min_df`` volta, e quem decide apagar é o usuário.
  getVocabularyAudit: (id, name) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/vocabulary/audit/${encodeURIComponent(name)}`,
    ),

  // --- Coerência dos tópicos ---
  // Uma rodada = uma fonte de vocabulário sob uma métrica. A resposta é
  // sempre o estado completo da matriz acumulada, então o chamador não
  // precisa de um GET em seguida.
  //
  // ``scope`` escolhe a matriz: ``initial`` é a da Etapa 06 (modelo saído
  // da modelagem), ``final`` a da Etapa 08 (modelo depois do
  // refinamento). São snapshots separados no backend.
  getCoherence: (id, scope = "initial") =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/coherence?scope=${encodeURIComponent(scope)}`,
    ),
  runCoherence: (id, { fonte, metrica, top_n, janela, scope }) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/coherence`, {
      method: "POST",
      body: JSON.stringify({ fonte, metrica, top_n, janela, scope }),
    }),
  clearCoherence: (id, scope = "initial") =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/coherence?scope=${encodeURIComponent(scope)}`,
      { method: "DELETE" },
    ),

  // Conjuntos de tópicos externos: um registro por projeto, comum às
  // Etapas 06 e 08. Cada conjunto vira a fonte ``ext:<id>`` da coerência.
  // A prévia lê e projeta o arquivo sem gravar; ``formato`` corrige a
  // detecção automática.
  previewExternalTopics: (id, file, formato = null) => {
    const fd = new FormData();
    fd.append("file", file);
    if (formato) fd.append("formato", formato);
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/coherence/external/preview`, {
      method: "POST",
      body: fd,
    });
  },
  importExternalTopics: (id, file, { nome, formato, aproveitamento } = {}) => {
    const fd = new FormData();
    fd.append("file", file);
    if (nome) fd.append("nome", nome);
    if (formato) fd.append("formato", formato);
    if (aproveitamento !== null && aproveitamento !== undefined && aproveitamento !== "") {
      fd.append("aproveitamento", String(aproveitamento));
    }
    return jsonFetch(`/api/jobs/${encodeURIComponent(id)}/coherence/external`, {
      method: "POST",
      body: fd,
    });
  },
  listExternalTopics: (id) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/coherence/external`),
  getExternalTopics: (id, extId) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/coherence/external/${encodeURIComponent(extId)}`,
    ),
  // Curva por N: persistência própria, separada da matriz. Um POST mede
  // um ponto (uma fonte × uma métrica × um N) e devolve a curva inteira;
  // ``aviso`` vem preenchido quando o N caiu num N efetivo já medido.
  getCoherenceCurve: (id, scope = "initial") =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/coherence/curve?scope=${encodeURIComponent(scope)}`,
    ),
  runCoherenceCurve: (id, { fonte, metrica, top_n, janela, scope }) =>
    jsonFetch(`/api/jobs/${encodeURIComponent(id)}/coherence/curve`, {
      method: "POST",
      body: JSON.stringify({ fonte, metrica, top_n, janela, scope }),
    }),
  // Sem ``n`` limpa a curva da ``janela`` (todas, sem ela); com ``n``, só
  // aquela coluna.
  clearCoherenceCurve: (id, scope = "initial", n = null, janela = null) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/coherence/curve?scope=${encodeURIComponent(scope)}` +
        (n ? `&n=${encodeURIComponent(n)}` : "") +
        (janela != null ? `&janela=${encodeURIComponent(janela)}` : ""),
      { method: "DELETE" },
    ),
  // Matriz ou curva da coerência, com a ficha de reprodutibilidade no
  // "Sobre". A curva leva todas as janelas, fontes e métricas guardadas.
  downloadCoherenceData: (id, { scope = "initial", view = "matrix" }, formato) => {
    const qs = new URLSearchParams({ scope, view, formato });
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/coherence/export?${qs}`,
      nomeDeReserva(view === "curve" ? "exports:coherenceCsv.fileCurve" : "exports:coherenceCsv.fileMatrix", formato),
    );
  },
  // "Tudo (.zip)" da curva: as imagens feitas no front (data URLs) e a
  // planilha da curva, num .zip montado pelo backend. ``pedido`` =
  // { scope, imagens }.
  downloadCoherenceCurveAll: (id, pedido) =>
    downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/coherence/curve/export/all`,
      nomeDeReserva("exports:coherenceCsv.fileCurve", "zip"),
      { method: "POST", json: pedido },
    ),
  // Listas de termos dos tópicos, um CSV por vocabulário (com o C-TF-IDF
  // do BERTopic), no formato que a importação de tópicos externos lê.
  downloadCoherenceVocabularies: (id, scope = "initial") =>
    downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/coherence/vocabularies.zip?scope=${encodeURIComponent(scope)}`,
      nomeDeReserva("exports:vocabularies.file", "zip"),
    ),

  // Apaga o conjunto e as rodadas dele nas duas matrizes; devolve a lista
  // que sobrou e os dois estados.
  deleteExternalTopics: (id, extId) =>
    jsonFetch(
      `/api/jobs/${encodeURIComponent(id)}/coherence/external/${encodeURIComponent(extId)}`,
      { method: "DELETE" },
    ),

  // --- Export ---
  //
  // Os helpers ``download*`` buscam um payload binário/HTML, parseiam o
  // nome de arquivo fornecido pelo servidor no Content-Disposition (com
  // um fallback), e disparam um download no navegador. Retornar o Blob
  // permite que os callers também guardem os dados em memória, se
  // precisarem.
  //
  // O pacote de resultados (.zip) é o único caminho de export do projeto
  // inteiro (ver ``downloadPackageZip`` abaixo) e sempre inclui o relatório
  // metodológico.

  // Pacote de resultados (.zip): viewer standalone autocontido + tabelas
  // + relatório + config, conforme os toggles. ``topics`` (array de
  // números de tópico) restringe o pacote a um subconjunto — omitido,
  // inclui todos os tópicos classificados. Textos representativos entram
  // sempre (sem opt-in no front); ``textsLimit`` é quantos por tópico no
  // viewer (também configurável no popover da aba "Textos
  // representativos") e ``reportTextsLimit`` quantos no relatório — dois
  // públicos, dois recortes: o viewer pagina, o relatório se lê em
  // sequência.
  //
  // A vista do projeto vai ao disco antes: o pacote lê de lá a config das
  // nuvens, que o front grava em lote e pode estar pendente.
  // Vistas da Etapa 08 que o pacote consegue exportar agora (ids das abas),
  // pelo mesmo critério que monta o pacote.
  getExportViews: (id) => jsonFetch(`/api/jobs/${encodeURIComponent(id)}/export/views`),

  downloadPackageZip: async (
    id,
    {
      textsLimit = 100,
      reportTextsLimit = 20,
      iramuteqTexts = ["bruto"],
      tableFormats = ["xlsx", "csv"],
      includeViewer = true,
      viewDataFormats = [],
      documentFormats = [],
      topics,
      views,
    } = {},
  ) => {
    const params = new URLSearchParams();
    params.set("include_texts", "true");
    params.set("texts_limit", String(textsLimit));
    params.set("report_texts_limit", String(reportTextsLimit));
    params.set("include_viewer", String(includeViewer));
    // Cada item leva a lista de formatos (e/ou); a lista vazia vai como
    // ``none``, porque a querystring não tem como dizer "lista vazia".
    const listas = {
      iramuteq_texts: iramuteqTexts,
      table_formats: tableFormats,
      view_data_formats: viewDataFormats,
      document_formats: documentFormats,
    };
    for (const [chave, valores] of Object.entries(listas)) {
      for (const valor of valores.length ? valores : ["none"]) params.append(chave, valor);
    }
    if (topics) topics.forEach((n) => params.append("topics", String(n)));
    // Vistas do viewer escolhidas no popover; omitido, vão todas as
    // exportáveis.
    if (views) for (const v of views.length ? views : ["none"]) params.append("views", v);
    await descarregarLayouts();
    // Os filtros das redes moram no localStorage: vão no corpo, para o
    // viewer abrir as redes com o recorte que estava na tela.
    return downloadAsFile(
      `/api/jobs/${encodeURIComponent(id)}/export/package.zip?${params.toString()}`,
      nomeDeReserva("exports:files.results", "zip"),
      { method: "POST", json: { network_filters: filtrosParaExportar(id) } },
    );
  },
};

export default api;
