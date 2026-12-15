// refine/mask_sheet.js — ida e volta da máscara em planilha
//
// É o que torna a tradução viável de verdade: exporta uma linha por
// chave, com o rótulo canônico ao lado para quem traduz fora do app, e
// relê o arquivo preenchido. Uma coluna ``escopo`` mantém os quatro
// escopos no mesmo arquivo. O .xlsx é gerado e lido no backend; aqui fica o
// que vale para as linhas, venham elas de um .xlsx ou de um CSV.
//
// No vocabulário o arquivo é também o caminho do "modo completo": o export
// leva o núcleo, mas o import aceita QUALQUER termo, inclusive fora dele.
// É o modo completo como consequência de uma ação, e não como uma chave
// que faria o editor mostrar milhares de linhas vazias para sempre.

import { nomeDeArquivo as nomeDeArquivoUnico } from "../../exports/arquivos.js";

// Nomes de escopo aceitos na leitura → escopo do arquivo em disco. O
// singular ``topic`` existe porque é o que se digita numa planilha.
const ESCOPOS = {
  topic: "topics",
  topics: "topics",
  pre_fusion: "pre_fusion",
  "pre-fusion": "pre_fusion",
  vocabulary: "vocabulary",
  metadata: "metadata",
};

// Linhas de um escopo de tópico: uma por tópico existente, com o rótulo
// canônico como referência e o da máscara quando houver. Exportar os
// tópicos sem rótulo é de propósito — o arquivo é o formulário de quem
// traduz, e a linha vazia é o convite.
function linhasDeTopicos(escopo, topicos, rotulos, nomeDeExibicao) {
  return topicos.map((tp) => ({
    escopo,
    chave: tp.n,
    canonico: nomeDeExibicao ? nomeDeExibicao(tp) : tp.label,
    rotulo: rotulos[tp.n] || "",
  }));
}

// Linhas do escopo de vocabulário: o núcleo inteiro — a união dos termos
// característicos dos tópicos — mais os termos que só existem na máscara,
// vindos da busca ou de uma planilha anterior.
//
// O núcleo inteiro, e não só o que já tem rótulo, porque o arquivo é o
// formulário de quem traduz: a linha vazia é o convite. O que está fora do
// núcleo não sai — seriam milhares de linhas vazias —, mas o import aceita
// qualquer termo, então quem quiser acrescentar acrescenta na planilha.
// No vocabulário a chave é o próprio termo canônico, então ``canonico``
// repete a chave: a coluna existe para o caso geral e é informativa.
function linhasDeVocabulario(nucleo, rotulos) {
  const marcados = rotulos || {};
  const doNucleo = ((nucleo && nucleo.terms) || []).map((t) => t.term);
  const vistos = new Set(doNucleo);
  const fora = Object.keys(marcados).filter((termo) => !vistos.has(termo));
  return [...doNucleo, ...fora].map((termo) => ({
    escopo: "vocabulary",
    chave: termo,
    canonico: termo,
    rotulo: marcados[termo] || "",
  }));
}

// Linhas do escopo de metadados. Ao contrário do vocabulário, aqui o
// universo é conhecido (o inventário do backend), então toda modalidade
// sai — inclusive a que ainda não tem rótulo, que é justamente o que quem
// traduz numa planilha precisa ver. ``canonico`` é o que se lê hoje.
function linhasDeMetadados(inventario, rotulos) {
  const linhas = [];
  for (const variavel of (inventario && inventario.variables) || []) {
    linhas.push({
      escopo: "metadata",
      chave: variavel.key,
      canonico: variavel.name,
      rotulo: (rotulos || {})[variavel.key] || "",
    });
    for (const entrada of variavel.values) {
      linhas.push({
        escopo: "metadata",
        chave: entrada.key,
        canonico: entrada.display,
        rotulo: (rotulos || {})[entrada.key] || "",
      });
    }
  }
  return linhas;
}

// Separador do CSV, pela primeira linha: o Excel em português salva com ``;``.
function separadorDoCsv(texto) {
  const primeira = texto.split(/\r?\n/, 1)[0];
  return primeira.split(";").length > primeira.split(",").length ? ";" : ",";
}

// Parser de CSV suficiente para este formato: campos entre aspas com
// aspas duplicadas por dentro, separador vírgula ou ponto e vírgula, quebra
// CRLF ou LF.
function lerCsv(texto) {
  const separador = separadorDoCsv(texto);
  const linhas = [];
  let campoAtual = "";
  let linha = [];
  let dentroDeAspas = false;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (dentroDeAspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campoAtual += '"';
        i += 1;
      } else if (c === '"') {
        dentroDeAspas = false;
      } else {
        campoAtual += c;
      }
      continue;
    }
    if (c === '"') dentroDeAspas = true;
    else if (c === separador) {
      linha.push(campoAtual);
      campoAtual = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i += 1;
      linha.push(campoAtual);
      campoAtual = "";
      linhas.push(linha);
      linha = [];
    } else campoAtual += c;
  }
  if (campoAtual.length > 0 || linha.length > 0) {
    linha.push(campoAtual);
    linhas.push(linha);
  }
  return linhas;
}

// Lê as linhas e devolve {escopo: {chave: rotulo}} mais o que foi ignorado,
// ou null sem as colunas necessárias. A coluna ``canonico`` é informativa e
// não entra no resultado; linha com rótulo vazio também não, porque campo
// vazio significa "herda o canônico" e é assim que se tira um rótulo.
function interpretarLinhas(todas) {
  const linhas = todas.filter((l) => l.some((v) => v.trim().length > 0));
  if (!linhas.length) return { escopos: {}, ignoradas: 0, total: 0 };
  const cabecalho = linhas[0].map((c) => c.trim().toLowerCase().replace(/^﻿/, ""));
  const iEscopo = cabecalho.indexOf("escopo");
  const iChave = cabecalho.indexOf("chave");
  const iRotulo = cabecalho.indexOf("rotulo");
  if (iEscopo < 0 || iChave < 0 || iRotulo < 0) return null;
  const escopos = {};
  let ignoradas = 0;
  for (const linha of linhas.slice(1)) {
    const escopo = ESCOPOS[(linha[iEscopo] || "").trim().toLowerCase()];
    const chave = (linha[iChave] || "").trim();
    const rotulo = (linha[iRotulo] || "").trim();
    if (!escopo || !chave) {
      ignoradas += 1;
      continue;
    }
    if (!rotulo) continue;
    escopos[escopo] = { ...(escopos[escopo] || {}), [chave]: rotulo };
  }
  return { escopos, ignoradas, total: linhas.length - 1 };
}

// O mesmo, a partir do texto de um CSV.
function interpretarCsv(texto) {
  return interpretarLinhas(lerCsv(texto));
}

// Nome da planilha no padrão único (``exports/arquivos.js``): a máscara
// entra como recorte, depois da ``vista``.
function nomeDeArquivo(projeto, mascara, vista = "mascara", agora = new Date()) {
  return nomeDeArquivoUnico({ projeto, vista, recorte: mascara, ext: "xlsx", agora });
}

export {
  interpretarCsv,
  interpretarLinhas,
  linhasDeMetadados,
  linhasDeTopicos,
  linhasDeVocabulario,
  nomeDeArquivo,
};
