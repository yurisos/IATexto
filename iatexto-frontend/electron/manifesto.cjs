// electron/manifesto.cjs — o ``latest.json`` do atualizador: formato,
// assinatura ed25519, comparação de versões e chave do sistema.
//
// Compartilhado pelo app (``atualizador.cjs``, que só VERIFICA) e pelo
// script de release, que ASSINA com a chave privada, guardada fora do
// repositório.
//
// Formato 1:
//   { formato: 1, versao, publicado, notas: { pt, en, es, fr },
//     plataformas: { "win-x64": { versao, arquivo, url, sha256, bytes } | null, ... },
//     assinatura }
// A assinatura cobre o JSON canônico (chaves ordenadas, sem espaços) do
// manifesto inteiro menos o campo ``assinatura``.

"use strict";

const crypto = require("node:crypto");

const FORMATO = 1;
const PLATAFORMAS = ["win-x64", "mac-arm64", "linux-x64"];
const NOMES_DO_SISTEMA = { win32: "win", darwin: "mac", linux: "linux" };
// https, ou http só na própria máquina (testes). Assinatura e sha256 protegem
// o arquivo de qualquer forma.
const URL_ACEITA = /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/;

// JSON com as chaves dos objetos em ordem, para a assinatura não depender
// da ordem em que o manifesto foi escrito.
function canonico(valor) {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (valor && typeof valor === "object") {
    const chaves = Object.keys(valor).sort();
    return `{${chaves.map((k) => `${JSON.stringify(k)}:${canonico(valor[k])}`).join(",")}}`;
  }
  return JSON.stringify(valor);
}

// Bytes assinados: o manifesto sem o campo ``assinatura``.
function conteudoAssinado(manifesto) {
  const { assinatura: _ignorada, ...resto } = manifesto;
  return Buffer.from(canonico(resto), "utf-8");
}

// Assina com a chave privada (PEM PKCS#8) e devolve o manifesto com a
// ``assinatura`` em base64.
function assinar(manifesto, chavePrivadaPem) {
  const chave = crypto.createPrivateKey(chavePrivadaPem);
  const assinatura = crypto.sign(null, conteudoAssinado(manifesto), chave).toString("base64");
  return { ...manifesto, assinatura };
}

// ``true`` só se a assinatura confere com a chave pública (base64 do SPKI DER).
function assinaturaValida(manifesto, chavePublicaB64) {
  if (!manifesto || typeof manifesto.assinatura !== "string" || !chavePublicaB64) return false;
  try {
    const chave = crypto.createPublicKey({ key: Buffer.from(chavePublicaB64, "base64"), format: "der", type: "spki" });
    return crypto.verify(null, conteudoAssinado(manifesto), chave, Buffer.from(manifesto.assinatura, "base64"));
  } catch (_) {
    return false;
  }
}

// Partes de uma versão SemVer (``1.0.0-beta.2``), ou ``null`` se inválida.
function partesDaVersao(versao) {
  const achado = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(versao || "").trim());
  if (!achado) return null;
  return {
    numeros: [Number(achado[1]), Number(achado[2]), Number(achado[3])],
    pre: achado[4] ? achado[4].split(".") : [],
  };
}

// Compara dois identificadores de pré-release pela regra do SemVer:
// numéricos entre si por valor, numérico antes de texto, texto por ordem.
function compararIdentificador(a, b) {
  const na = /^\d+$/.test(a);
  const nb = /^\d+$/.test(b);
  if (na && nb) return Math.sign(Number(a) - Number(b));
  if (na !== nb) return na ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

// -1, 0 ou 1, na ordem do SemVer (``1.0.0-beta.2 < 1.0.0-beta.10 <
// 1.0.0``). Versão inválida lança erro.
function compararVersoes(a, b) {
  const pa = partesDaVersao(a);
  const pb = partesDaVersao(b);
  if (!pa || !pb) throw new Error(`versão inválida: ${pa ? b : a}`);
  for (let i = 0; i < 3; i++) {
    if (pa.numeros[i] !== pb.numeros[i]) return Math.sign(pa.numeros[i] - pb.numeros[i]);
  }
  if (!pa.pre.length || !pb.pre.length) return Math.sign(pb.pre.length - pa.pre.length);
  for (let i = 0; i < Math.min(pa.pre.length, pb.pre.length); i++) {
    const c = compararIdentificador(pa.pre[i], pb.pre[i]);
    if (c) return c;
  }
  return Math.sign(pa.pre.length - pb.pre.length);
}

// Chave do sistema no manifesto (``win-x64``, ``mac-arm64``...), nos
// mesmos nomes dos arquivos do electron-builder.yml.
function chaveDaPlataforma(plataforma = process.platform, arquitetura = process.arch) {
  const sistema = NOMES_DO_SISTEMA[plataforma];
  return sistema ? `${sistema}-${arquitetura}` : null;
}

// Confere a forma do manifesto (sem a assinatura). Devolve a lista de
// problemas; vazia = ok.
function problemasDoManifesto(manifesto) {
  const problemas = [];
  if (!manifesto || typeof manifesto !== "object") return ["não é um objeto"];
  if (manifesto.formato !== FORMATO) problemas.push(`formato ${manifesto.formato} (esperado ${FORMATO})`);
  if (!partesDaVersao(manifesto.versao)) problemas.push("versao inválida");
  const plataformas = manifesto.plataformas;
  if (!plataformas || typeof plataformas !== "object") return [...problemas, "sem plataformas"];
  for (const [chave, entrada] of Object.entries(plataformas)) {
    if (entrada === null) continue;
    if (!partesDaVersao(entrada.versao)) problemas.push(`${chave}: versao inválida`);
    if (!URL_ACEITA.test(entrada.url || "")) problemas.push(`${chave}: url não é https`);
    if (!/^[0-9a-f]{64}$/.test(entrada.sha256 || "")) problemas.push(`${chave}: sha256 inválido`);
    if (!(Number.isInteger(entrada.bytes) && entrada.bytes > 0)) problemas.push(`${chave}: bytes inválido`);
  }
  return problemas;
}

// Entrada do sistema atual se for mais nova que ``versaoAtual``, ou ``null``.
function entradaMaisNova(manifesto, versaoAtual, chave = chaveDaPlataforma()) {
  const entrada = manifesto?.plataformas?.[chave];
  if (!entrada) return null;
  return compararVersoes(entrada.versao, versaoAtual) > 0 ? entrada : null;
}

// Notas no idioma pedido, com o inglês e depois o português de reserva.
function notasNoIdioma(manifesto, idioma) {
  const notas = manifesto?.notas || {};
  return notas[idioma] || notas.en || notas.pt || "";
}

module.exports = {
  FORMATO,
  PLATAFORMAS,
  canonico,
  assinar,
  assinaturaValida,
  compararVersoes,
  partesDaVersao,
  chaveDaPlataforma,
  problemasDoManifesto,
  entradaMaisNova,
  notasNoIdioma,
};
