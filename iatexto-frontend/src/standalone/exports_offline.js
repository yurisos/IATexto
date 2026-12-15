// standalone/exports_offline.js — os downloads de dados do viewer, gerados
// no navegador a partir do que o pacote já embute.
//
// O viewer não tem backend: as tabelas que ele já tem inteiras (Perfil,
// vizinhos, χ², lista de tópicos atual) e os documentos característicos
// embutidos (até ~100 por tópico) saem daqui em CSV, JSON e HTML, no mesmo
// formato do app (``arquivo_de_tabelas.py`` e ``conjunto_de_documentos.py``):
// CSV internacional (vírgula, ponto decimal, UTF-8 sem BOM), ``.zip`` com um
// CSV por tabela e o ``sobre.csv`` quando há várias, JSON com a chave
// ``sobre``. Sem ``.xlsx`` nem IRaMuTeQ: o primeiro pede o backend, o
// segundo a base classificada, que o pacote não leva ao viewer. Gráficos e
// redes ficam só com a imagem.
//
// O "Sobre" traz a data do pacote: os dados são os daquela exportação.

import i18n from "../i18n/index.js";
import { baixarBlob, nomeDeArquivo, slug } from "../exports/arquivos.js";
import { cssDasFontes } from "../exports/fontes_embutidas.js";
import { numeroDeExibicao } from "../topicos.js";

const MEDIA_CSV = "text/csv;charset=utf-8";
const MEDIA_JSON = "application/json;charset=utf-8";
const MEDIA_HTML = "text/html;charset=utf-8";
const MEDIA_ZIP = "application/zip";
// Colunas de escore dos documentos, as mesmas da base classificada.
const COLUNAS_DE_ESCORE = ["N-TF-IDF", "N-Simi", "χ²", "Escore"];
// Cor das marcas no HTML quando o tópico não tem cor própria.
const COR_NEUTRA = "#5a7a8c";
// Transparência do fundo por número de marcas, a mesma da tela.
const ALFA_POR_CONVERGENCIA = { 1: 0.3, 2: 0.45, 3: 0.6 };
const MARCAS_DE_VOCABULARIO = ["chi2", "simi", "tfidf"];
// Etapa de cada vista que o front monta, para o "Sobre" (``VISTAS_DO_FRONT``
// no backend).
const ETAPA_DA_VISTA = {
  neighbors: "s5",
  profileVocabulary: "s8",
  profileVariables: "s8",
  profileUnder: "s8",
  associatedVocabulary: "s8",
};

const tv = (chave, valores) => i18n.t(`exports:view.${chave}`, valores);
const td = (chave, valores) => i18n.t(`exports:documentSet.${chave}`, valores);

// --- zip sem compressão ----------------------------------------------

let tabelaCrc = null;

// CRC-32 (o do zip), com a tabela montada na primeira chamada.
function crc32(bytes) {
  if (!tabelaCrc) {
    tabelaCrc = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      tabelaCrc[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = tabelaCrc[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Data e hora no formato do DOS, que o cabeçalho do zip usa.
function dataDos(agora) {
  const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | Math.floor(agora.getSeconds() / 2);
  const dia = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
  return { hora, dia };
}

// Um ``.zip`` (método "store", nomes em UTF-8) com os arquivos dados como
// ``{ nome, texto }``. Os CSVs são pequenos; comprimir não compensa o
// código.
function zipar(arquivos, agora = new Date()) {
  const enc = new TextEncoder();
  const { hora, dia } = dataDos(agora);
  const locais = [];
  const centrais = [];
  let deslocamento = 0;
  for (const { nome, texto } of arquivos) {
    const nomeB = enc.encode(nome);
    const dados = enc.encode(texto);
    const crc = crc32(dados);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(10, hora, true);
    local.setUint16(12, dia, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, dados.length, true);
    local.setUint32(22, dados.length, true);
    local.setUint16(26, nomeB.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(12, hora, true);
    central.setUint16(14, dia, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, dados.length, true);
    central.setUint32(24, dados.length, true);
    central.setUint16(28, nomeB.length, true);
    central.setUint32(42, deslocamento, true);
    locais.push(new Uint8Array(local.buffer), nomeB, dados);
    centrais.push(new Uint8Array(central.buffer), nomeB);
    deslocamento += 30 + nomeB.length + dados.length;
  }
  const tamanhoCentral = centrais.reduce((s, b) => s + b.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, arquivos.length, true);
  fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamanhoCentral, true);
  fim.setUint32(16, deslocamento, true);
  return new Blob([...locais, ...centrais, new Uint8Array(fim.buffer)], { type: MEDIA_ZIP });
}

// --- tabelas -----------------------------------------------------------

// Valor pronto para CSV e JSON: o que não é número finito fica vazio.
function valor(v) {
  if (typeof v === "number" && !Number.isFinite(v)) return null;
  return v === undefined ? null : v;
}

// Uma célula de CSV, entre aspas quando precisa.
function celula(v) {
  const x = valor(v);
  if (x == null) return "";
  const s = String(x);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Texto CSV de uma tabela (colunas + linhas).
function csv(colunas, linhas) {
  return [colunas, ...linhas].map((l) => l.map(celula).join(",")).join("\n") + "\n";
}

// Nome de cada tabela dentro do zip; nomes repetidos ganham sufixo.
function nomesNoZip(tabelas) {
  const vistos = {};
  return tabelas.map((t) => {
    const base = slug(t.nome) || "tabela";
    vistos[base] = (vistos[base] || 0) + 1;
    return vistos[base] === 1 ? base : `${base}-${vistos[base]}`;
  });
}

/**
 * Uma ou mais tabelas (``{ nome, colunas, linhas }``) como arquivo:
 * ``{ blob, ext }``. ``csv`` sai solto com uma tabela e em ``.zip`` com
 * várias (mais o ``sobre.csv``); ``json`` leva a chave ``sobre``.
 */
function arquivoDeTabelas(tabelas, sobre, formato) {
  if (formato === "json") {
    const corpo = { sobre: Object.fromEntries(sobre) };
    for (const t of tabelas) {
      corpo[t.nome] = t.linhas.map((l) => Object.fromEntries(t.colunas.map((c, i) => [c, valor(l[i])])));
    }
    return { blob: new Blob([JSON.stringify(corpo, null, 1)], { type: MEDIA_JSON }), ext: "json" };
  }
  if (formato !== "csv") throw new Error(i18n.t("viz:api.exportNeedsInstall"));
  if (tabelas.length === 1) {
    return { blob: new Blob([csv(tabelas[0].colunas, tabelas[0].linhas)], { type: MEDIA_CSV }), ext: "csv" };
  }
  const arquivos = nomesNoZip(tabelas).map((nome, i) => ({
    nome: `${nome}.csv`,
    texto: csv(tabelas[i].colunas, tabelas[i].linhas),
  }));
  arquivos.push({ nome: "sobre.csv", texto: csv([tv("about.key"), tv("about.value")], sobre) });
  return { blob: zipar(arquivos), ext: "zip" };
}

/**
 * Pares do "Sobre" de um export do viewer: projeto, etapa, vista,
 * máscara e a data do pacote, mais os parâmetros da vista.
 */
function sobreDoViewer(pacote, { etapa, vista, parametros = [] }) {
  const pares = [
    [tv("about.project"), pacote.projeto || ""],
    [tv("about.step"), tv(`steps.${etapa}`)],
    [tv("about.view"), tv(`names.${vista}`)],
    [tv("about.mask"), pacote.mascara || tv("about.maskNone")],
    [tv("about.date"), pacote.data || ""],
  ];
  return pares.concat(parametros.filter(([, v]) => v != null && v !== "").map(([k, v]) => [String(k), String(v)]));
}

// Entrega o arquivo com o nome no padrão único.
function entregar(pacote, { blob, ext }, arquivoDaVista, recorte = []) {
  const nome = nomeDeArquivo({
    projeto: pacote.projeto,
    vista: i18n.t(`exports:files.${arquivoDaVista}`),
    recorte: recorte.filter(Boolean),
    ext,
  });
  baixarBlob(blob, nome);
  return Promise.resolve();
}

/** Tabelas que o front monta (rota genérica do app), escritas aqui. */
function baixarTabelasDoFront(pacote, pedido, formato) {
  const sobre = sobreDoViewer(pacote, {
    etapa: ETAPA_DA_VISTA[pedido.vista] || "s8",
    vista: pedido.vista,
    parametros: pedido.parametros || [],
  });
  const arquivo = arquivoDeTabelas(pedido.tabelas, sobre, formato);
  return entregar(pacote, arquivo, pedido.vista, pedido.recorte || []);
}

// Cabeçalho de uma coluna do χ²: "Tópico N" no número de exibição.
function colunaDoChi2(coluna) {
  if (coluna === "Total") return tv("cols.total");
  if (coluna.startsWith("Tópico ")) return tv("cols.nodeTopic", { n: numeroDeExibicao(Number(coluna.slice(7))) });
  return coluna;
}

/**
 * χ² e contingência, com todas as linhas na ordem da tela e as colunas da
 * tabela embutida.
 */
function baixarChi2(pacote, { linhas, colunas }, formato) {
  const cabecalho = [tv("cols.characteristic"), ...colunas.map(colunaDoChi2)];
  const tabelas = [
    ["sheets.chi2", "chi2"],
    ["sheets.contingency", "contingencia"],
  ].map(([nome, campo]) => ({
    nome: tv(nome),
    colunas: cabecalho,
    linhas: linhas.map((r) => [r.caracteristica, ...colunas.map((c) => r[campo]?.[c] ?? null)]),
  }));
  const sobre = sobreDoViewer(pacote, {
    etapa: "s8",
    vista: "chi2",
  });
  return entregar(pacote, arquivoDeTabelas(tabelas, sobre, formato), "chi2");
}

// --- documentos ----------------------------------------------------------

// Escapa texto para HTML.
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Cor ``#rrggbb`` com transparência, em ``rgba``.
function comAlfa(cor, alfa) {
  const hex = /^#?[0-9a-f]{6}$/i.test(cor || "") ? cor.replace("#", "") : COR_NEUTRA.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alfa})`;
}

// Fontes do app no HTML (as de ``conjunto_de_documentos._FACES``), em
// data URI: documentos em IATexto Leitura, título e legendas em IATexto
// Sans, o cabeçalho de cada documento em IATexto Mono (as mesmas pilhas de
// ``styles.css``).
const SERIF = '"IATexto Leitura", sans-serif';
const TITULO = '"IATexto Sans", sans-serif';
const SANS = '"IATexto Sans", sans-serif';
const MONO = '"IATexto Mono", monospace';
const FACES_DOS_DOCUMENTOS = new Set([
  "IATexto Leitura|400|normal",
  "IATexto Leitura|700|normal",
  "IATexto Leitura|400|italic",
  "IATexto Leitura|700|italic",
  "IATexto Sans|400|normal",
  "IATexto Sans|600|normal",
  "IATexto Mono|400|normal",
  "IATexto Mono|700|normal",
]);

// Estilos do HTML, os mesmos do app (``conjunto_de_documentos._css``).
function css(cor) {
  const fundos = Object.entries(ALFA_POR_CONVERGENCIA)
    .map(([n, a]) => `.c${n}{background:${comAlfa(cor, a)};padding:1px 2px;border-radius:2px}`)
    .join("");
  return (
    `body{font-family:${SERIF};color:#222;background:#fff;`
    + "max-width:820px;margin:24px auto;padding:0 16px;line-height:1.55}"
    + `h1{font-family:${TITULO};font-weight:600;font-size:20px;margin:0 0 8px}`
    + `header{border-bottom:2px solid ${cor};margin-bottom:20px;padding-bottom:12px}`
    + "dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:8px 0;"
    + `font:12px ${SANS};color:#555}dt{font-weight:600}dd{margin:0}`
    + `.legenda{font:12px ${SANS};color:#555;margin:6px 0 0}`
    + `article{border-left:3px solid ${cor};padding:4px 0 4px 12px;margin:0 0 18px;`
    + "break-inside:avoid;page-break-inside:avoid}"
    + `.cab{font:12px ${MONO};color:#555;margin-bottom:2px}`
    + `.cab b{color:#222}.vars{font:12px ${SANS};color:#777;margin-bottom:4px}`
    + ".texto{white-space:pre-wrap;margin:0}"
    + ".chi2{font-weight:700}.simi{font-style:italic}.tfidf{text-decoration:underline}"
    + fundos
    + ".busca{background:rgba(255,210,0,0.55);padding:1px 2px;border-radius:2px}"
    + ".vazio{color:#777}@media print{body{margin:0;max-width:none}}"
  );
}

// Os trechos marcados do texto, com uma classe por marca.
function htmlDosSpans(spans) {
  return (spans || [])
    .map((span) => {
      const marcas = span.marks || [];
      const classes = marcas.filter((m) => MARCAS_DE_VOCABULARIO.includes(m));
      if (classes.length) classes.push(`c${Math.min(classes.length, 3)}`);
      if (marcas.includes("search")) classes.push("busca");
      return classes.length ? `<span class="${classes.join(" ")}">${esc(span.text)}</span>` : esc(span.text);
    })
    .join("");
}

// Escore com três casas, na vírgula ou no ponto do idioma.
function numero(v) {
  const texto = v.toFixed(3);
  return (i18n.language || "pt").startsWith("en") ? texto : texto.replace(".", ",");
}

// Escores do documento na ordem de ``COLUNAS_DE_ESCORE``.
function escores(item) {
  return [item.score_tfidf, item.score_simi, item.score_chi2, item.score];
}

// Um documento: posto, escores, variáveis e texto marcado.
function htmlDoItem(item) {
  const partes = item.rank ? [`<b>#${esc(item.rank)}</b>`] : [];
  escores(item).forEach((v, i) => {
    if (v != null) partes.push(`${esc(COLUNAS_DE_ESCORE[i])} ${numero(v)}`);
  });
  const rotulos = (item.metadata || []).map((m) => m.value);
  const cab = partes.length ? `<div class="cab">${partes.join(" · ")}</div>` : "";
  const vars = rotulos.length ? `<div class="vars">${esc(rotulos.join(" · "))}</div>` : "";
  return `<article aria-label="${esc(td("document"))}">${cab}${vars}<p class="texto">${htmlDosSpans(item.spans)}</p></article>`;
}

// O HTML autocontido do conjunto, com as fontes do app embutidas.
async function html(titulo, cor, sobre, itens) {
  const dl = `<dl>${sobre.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
  const corpo = itens.length ? itens.map(htmlDoItem).join("") : `<p class="vazio">${esc(td("empty"))}</p>`;
  const pagina = `<body><header><h1>${esc(titulo)}</h1>${dl}<p class="legenda">${esc(td("legend"))}</p></header>`
    + `<main>${corpo}</main></body>`;
  const estilo = css(cor);
  const fontes = await cssDasFontes(estilo + pagina, FACES_DOS_DOCUMENTOS);
  return (
    `<!doctype html><html lang="${esc(i18n.language || "pt-BR")}"><head><meta charset="utf-8">`
    + `<title>${esc(titulo)}</title><style>${fontes}${estilo}</style></head>${pagina}</html>`
  );
}

// Texto corrido do documento.
const textoDo = (item) => (item.spans || []).map((s) => s.text).join("");

/**
 * Documentos característicos de um tópico, entre os embutidos: os que
 * passam pela busca, até ``quantidade``. ``base`` é o ``texts.json`` do
 * tópico já filtrado (``items`` e ``total``).
 */
async function baixarDocumentos(pacote, { topicN, base, itens, busca }, formato) {
  const n = numeroDeExibicao(topicN);
  const titulo = td("titleTopic", { n: n ?? "", label: base.topic_label || "" });
  const sobre = sobreDoViewer(pacote, {
    etapa: "s8",
    vista: "documentsTopic",
    parametros: [
      [tv("about.topic"), titulo],
      [tv("params.order"), tv("params.orderScore")],
      [tv("about.search"), busca],
      [tv("params.documents"), tv("params.nOfTotal", { n: itens.length, total: base.total })],
    ],
  });
  const recorte = [`t${String(n).padStart(2, "0")}`];
  if (formato === "html") {
    const blob = new Blob([await html(titulo, base.topic_color || COR_NEUTRA, sobre, itens)], { type: MEDIA_HTML });
    return entregar(pacote, { blob, ext: "html" }, "documentsTopic", recorte);
  }
  const registros = itens.map((item) => ({
    id: Number(item.doc_id),
    tópico: n,
    nome_tópico: base.topic_label || "",
    posto: item.rank,
    escores: Object.fromEntries(COLUNAS_DE_ESCORE.map((c, i) => [c, valor(escores(item)[i])])),
    variáveis: (item.metadata || []).map((m) => m.value),
    texto: textoDo(item),
  }));
  if (formato === "json") {
    const corpo = { sobre: Object.fromEntries(sobre), documentos: registros };
    return entregar(pacote, { blob: new Blob([JSON.stringify(corpo, null, 1)], { type: MEDIA_JSON }), ext: "json" }, "documentsTopic", recorte);
  }
  const colunas = [td("colId"), td("colTopic"), td("colTopicName"), td("colRank"), ...COLUNAS_DE_ESCORE, td("colVariables"), td("colContent")];
  const linhas = registros.map((r) => [
    r.id, r.tópico, r.nome_tópico, r.posto, ...COLUNAS_DE_ESCORE.map((c) => r.escores[c]), r.variáveis.join(" · "), r.texto,
  ]);
  return entregar(pacote, arquivoDeTabelas([{ nome: td("sheet"), colunas, linhas }], sobre, "csv"), "documentsTopic", recorte);
}

export {
  arquivoDeTabelas,
  baixarChi2,
  baixarDocumentos,
  baixarTabelasDoFront,
  crc32,
  sobreDoViewer,
  zipar,
};
