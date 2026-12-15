// exports/listas_de_palavras.js — import e export das listas de palavras do
// usuário (palavras a filtrar e a preservar, Etapa 03).
//
// Dois formatos, os mesmos na ida e na volta:
// - ``.txt``: uma palavra por linha (vírgula e ponto e vírgula também
//   separam, como no campo do modal);
// - ``.csv``: a primeira coluna, com ou sem cabeçalho. O separador é o que
//   aparece na primeira linha (vírgula, ponto e vírgula do Excel em pt, ou
//   tabulação).
//
// Arquivo que não é UTF-8 (o "CSV" do Excel no Windows sai em
// Windows-1252) é relido nessa codificação.

// Cabeçalhos reconhecidos na primeira linha do CSV, em qualquer idioma da UI.
const CABECALHOS = new Set(["palavra", "palavras", "word", "words", "palabra", "palabras", "termo", "term", "término"]);

// Mesma normalização do campo do modal: sem espaços nas pontas, minúsculas.
function normalizar(palavra) {
  return (palavra || "").trim().toLowerCase();
}

// Sem repetidas, na ordem em que apareceram.
function semRepetidas(palavras) {
  return Array.from(new Set(palavras.filter((p) => p.length > 0)));
}

// Separador do CSV pela primeira linha: o que mais aparece fora de aspas.
function separadorDoCsv(linha) {
  const fora = linha.replace(/"[^"]*"/g, "");
  const contagem = [",", ";", "\t"].map((s) => [s, fora.split(s).length - 1]);
  contagem.sort((a, b) => b[1] - a[1]);
  return contagem[0][1] > 0 ? contagem[0][0] : ",";
}

// Primeira célula de uma linha de CSV, com aspas duplas tratadas.
function primeiraCelula(linha, separador) {
  if (!linha.startsWith('"')) return linha.split(separador)[0];
  let valor = "";
  for (let i = 1; i < linha.length; i += 1) {
    if (linha[i] === '"') {
      if (linha[i + 1] === '"') {
        valor += '"';
        i += 1;
      } else {
        break;
      }
    } else {
      valor += linha[i];
    }
  }
  return valor;
}

// Palavras de um texto ``.txt``.
function palavrasDoTxt(texto) {
  return semRepetidas(texto.split(/[,;\n\r]+/).map(normalizar));
}

// Palavras da primeira coluna de um texto ``.csv``.
function palavrasDoCsv(texto) {
  const linhas = texto.split(/\r\n|\n|\r/).filter((l) => l.trim().length > 0);
  if (!linhas.length) return [];
  const separador = separadorDoCsv(linhas[0]);
  const celulas = linhas.map((l) => normalizar(primeiraCelula(l, separador)));
  if (CABECALHOS.has(celulas[0])) celulas.shift();
  return semRepetidas(celulas);
}

/**
 * Lê a lista de palavras de um texto, pelo nome do arquivo: ``.csv`` usa a
 * primeira coluna; qualquer outro, uma palavra por linha.
 */
function lerListaDePalavras(texto, nome = "") {
  const limpo = (texto || "").replace(/^﻿/, "");
  return /\.csv$/i.test(nome) ? palavrasDoCsv(limpo) : palavrasDoTxt(limpo);
}

// Texto do arquivo: UTF-8 e, se vier caractere inválido, Windows-1252.
async function textoDoArquivo(arquivo) {
  const bytes = await arquivo.arrayBuffer();
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  if (!utf8.includes("�")) return utf8;
  return new TextDecoder("windows-1252").decode(bytes);
}

// Lista ordenada, como o modal mostra.
function ordenada(palavras) {
  return [...palavras].sort((a, b) => a.localeCompare(b));
}

// ``.txt``: uma por linha.
function listaEmTxt(palavras) {
  return ordenada(palavras).join("\r\n") + "\r\n";
}

// ``.csv``: uma coluna com cabeçalho, UTF-8 com BOM (o Excel lê acentos).
function listaEmCsv(palavras, cabecalho) {
  const celula = (v) => (/[",;\t\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "﻿" + [cabecalho, ...ordenada(palavras)].map(celula).join("\r\n") + "\r\n";
}

export { lerListaDePalavras, listaEmCsv, listaEmTxt, textoDoArquivo };
