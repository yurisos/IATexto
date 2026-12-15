// exports/arquivos.js — nome, destino e entrega dos arquivos que o app baixa.
//
// Nome: ``<projeto>_<vista>[_<recorte>]_<AAAAMMDD-HHMM>.<ext>``, o padrão
// único dos exports. O backend tem o espelho em
// ``iatexto/api/internal/nome_de_arquivo.py``.
//
// Destino: no Electron, todo download abre a janela "Salvar como" na última
// pasta escolhida no projeto, senão na do arquivo original do corpus
// (quando existe), senão na última usada, senão em Downloads. Quem decide é o ``will-download`` do processo
// principal; daqui só sai o caminho do corpus do projeto aberto. Fora do
// Electron fica o download comum do navegador.
//
// Módulo sem React nem i18n: roda nos testes com ``node --test``.

const PROJETO_MAX = 24;
const RECORTE_MAX = 12;
const NOME_MAX = 80;
const PROJETO_RESERVA = "projeto";

// Linhas de uma planilha do Excel, cabeçalho incluído.
const LIMITE_LINHAS_XLSX = 1048576;

// Projeto aberto, para os nomes gerados no próprio front.
let projetoAtual = "";

// Viewer do pacote: sem backend, os dados saem do navegador, e os
// formatos que só o backend escreve somem dos menus.
let semServidor = false;
const SO_NO_SERVIDOR = new Set(["xlsx", "graphml", "iramuteq", "iramuteqProcessado"]);

// Sem acento, minúsculas, cada sequência que não é letra ou dígito vira
// um hífen.
function slug(texto) {
  return String(texto ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

// Corta em ``limite`` caracteres no fim de uma palavra; uma palavra só,
// maior que o limite, é cortada no meio.
function cortarEmPalavra(texto, limite) {
  if (texto.length <= limite) return texto;
  const corte = texto.slice(0, limite + 1);
  const fim = corte.lastIndexOf("-");
  return (fim > 0 ? corte.slice(0, fim) : texto.slice(0, limite)).replace(/^-+|-+$/g, "");
}

// Recorte em uma ou várias partes (``t03``, ``r2``, máscara, ``completo``),
// cada uma com no máximo ``RECORTE_MAX`` caracteres.
function partesDoRecorte(recorte) {
  if (!recorte) return [];
  const brutas = Array.isArray(recorte) ? recorte : [recorte];
  return brutas.map((b) => cortarEmPalavra(slug(b), RECORTE_MAX)).filter(Boolean);
}

// AAAAMMDD-HHMM na hora local.
function carimbo(agora) {
  const d2 = (n) => String(n).padStart(2, "0");
  return (
    `${agora.getFullYear()}${d2(agora.getMonth() + 1)}${d2(agora.getDate())}` +
    `-${d2(agora.getHours())}${d2(agora.getMinutes())}`
  );
}

// Monta o nome. Sem ``ext``, devolve só a base (o Plotly acrescenta a
// extensão sozinho). ``projeto`` ausente usa o projeto aberto. Acima de
// ``NOME_MAX`` encurta a vista e o recorte, nunca a data.
function nomeDeArquivo({ vista, recorte, ext, projeto, agora = new Date() }) {
  const base = cortarEmPalavra(slug(projeto ?? projetoAtual), PROJETO_MAX) || PROJETO_RESERVA;
  let meio = [slug(vista), ...partesDoRecorte(recorte)].filter(Boolean).join("_");
  const data = carimbo(agora);
  const extensao = ext ? slug(ext) || "bin" : "";
  const folga = NOME_MAX - base.length - data.length - extensao.length - 3;
  if (meio && meio.length > folga) meio = meio.slice(0, Math.max(folga, 1)).replace(/[-_]+$/g, "");
  const nome = [base, meio, data].filter(Boolean).join("_");
  return extensao ? `${nome}.${extensao}` : nome;
}

// O ``.xlsx`` só é oferecido quando ``linhas`` (sem o cabeçalho) cabem
// numa aba do Excel.
function cabeNoExcel(linhas) {
  return linhas == null || linhas + 1 <= LIMITE_LINHAS_XLSX;
}

// Projeto aberto: nome para os arquivos e caminho do corpus para a pasta
// padrão do "Salvar como". Chamado pelo app a cada troca de projeto.
function definirProjetoDeExport({ nome, caminhoDoCorpus } = {}) {
  projetoAtual = nome || "";
  const ponte = globalThis.window?.iatexto;
  if (ponte?.setExportSource) ponte.setExportSource(caminhoDoCorpus || null);
}

// Liga o modo sem servidor (o viewer chama uma vez, ao abrir).
function definirExportSemServidor(valor) {
  semServidor = Boolean(valor);
}

// Os formatos que este ambiente gera. Sem servidor, sai o que pede o
// backend, e quem oferece CSV ganha o JSON no lugar do ``.xlsx``.
function formatosPossiveis(formatos = []) {
  if (!semServidor) return formatos;
  const restantes = formatos.filter((f) => !SO_NO_SERVIDOR.has(f));
  return restantes.includes("csv") && !restantes.includes("json") ? [...restantes, "json"] : restantes;
}

// Entrega um blob como arquivo. No Electron, o clique no link vira a
// janela "Salvar como" (ver o topo do módulo).
function baixarBlob(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// O mesmo, a partir de um texto (CSV, JSON, TXT, HTML gerados no front).
function baixarTexto(texto, nome, tipo = "text/plain;charset=utf-8") {
  baixarBlob(new Blob([texto], { type: tipo }), nome);
}

export {
  LIMITE_LINHAS_XLSX,
  baixarBlob,
  baixarTexto,
  cabeNoExcel,
  cortarEmPalavra,
  definirExportSemServidor,
  definirProjetoDeExport,
  formatosPossiveis,
  nomeDeArquivo,
  slug,
};
