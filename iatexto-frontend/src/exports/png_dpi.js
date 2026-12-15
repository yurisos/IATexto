// exports/png_dpi.js — a densidade (DPI) gravada nos PNG exportados.
//
// O canvas do navegador gera PNG sem o bloco ``pHYs``, e sem ele Word, os
// editores de imagem e os sistemas de submissão das revistas supõem 72 ou
// 96 dpi: acusam baixa resolução numa imagem de 5000 px ou a abrem com
// mais de um metro de largura. Aqui o bloco entra logo depois do ``IHDR``,
// com ``DPI_DE_EXPORTACAO``. Os pixels não mudam: só o tamanho impresso
// que o arquivo declara. Sem dependência do app (testável no Node); o
// texto do tamanho impresso fica em ``tamanho_impresso.js``.

// 600 dpi: o mínimo que as revistas pedem para figura com texto e traço.
// Com a escala dos gráficos (``escalaDoPng``), uma figura da largura da
// tela sai perto da largura de uma página (17 a 22 cm).
const DPI_DE_EXPORTACAO = 600;
const POLEGADA_EM_CM = 2.54;
// Assinatura (8 bytes) + IHDR (4 de tamanho, 4 de tipo, 13 de dados e 4
// de CRC): o pHYs entra nesta posição.
const FIM_DO_IHDR = 33;

let _tabelaCrc = null;

// Tabela do CRC-32 do PNG, montada na primeira chamada.
function tabelaCrc() {
  if (_tabelaCrc) return _tabelaCrc;
  _tabelaCrc = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    _tabelaCrc[n] = c >>> 0;
  }
  return _tabelaCrc;
}

// CRC-32 de ``bytes``, como o PNG o calcula (tipo e dados do bloco).
function crc32(bytes) {
  const tabela = tabelaCrc();
  let c = 0xffffffff;
  for (const b of bytes) c = tabela[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// O bloco ``pHYs`` com ``dpi`` nos dois eixos, em pixels por metro.
function blocoPhys(dpi) {
  const porMetro = Math.round(dpi / (POLEGADA_EM_CM / 100));
  const bloco = new Uint8Array(21);
  const vista = new DataView(bloco.buffer);
  vista.setUint32(0, 9);
  bloco.set([0x70, 0x48, 0x59, 0x73], 4);
  vista.setUint32(8, porMetro);
  vista.setUint32(12, porMetro);
  bloco[16] = 1;
  vista.setUint32(17, crc32(bloco.subarray(4, 17)));
  return bloco;
}

// Os bytes do PNG com o ``pHYs`` de ``dpi``. Um PNG que já tem o bloco, ou
// que não parece PNG, volta como veio.
function bytesComDpi(bytes, dpi = DPI_DE_EXPORTACAO) {
  const tipoDoBloco = (i) => String.fromCharCode(...bytes.subarray(i + 4, i + 8));
  if (bytes.length < FIM_DO_IHDR || tipoDoBloco(8) !== "IHDR") return bytes;
  for (let i = 8; i + 8 <= bytes.length;) {
    const tipo = tipoDoBloco(i);
    if (tipo === "pHYs") return bytes;
    if (tipo === "IDAT" || tipo === "IEND") break;
    i += 12 + new DataView(bytes.buffer, bytes.byteOffset + i, 4).getUint32(0);
  }
  const saida = new Uint8Array(bytes.length + 21);
  saida.set(bytes.subarray(0, FIM_DO_IHDR), 0);
  saida.set(blocoPhys(dpi), FIM_DO_IHDR);
  saida.set(bytes.subarray(FIM_DO_IHDR), FIM_DO_IHDR + 21);
  return saida;
}

// O PNG (Blob) com a densidade de exportação.
async function pngComDpi(blob, dpi = DPI_DE_EXPORTACAO) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new Blob([bytesComDpi(bytes, dpi)], { type: "image/png" });
}

// O PNG de um data URL, como Blob com a densidade de exportação.
async function pngDeDataUrlComDpi(url, dpi = DPI_DE_EXPORTACAO) {
  const binario = atob(url.slice(url.indexOf(",") + 1));
  const bytes = Uint8Array.from(binario, (c) => c.charCodeAt(0));
  return new Blob([bytesComDpi(bytes, dpi)], { type: "image/png" });
}

export { DPI_DE_EXPORTACAO, POLEGADA_EM_CM, bytesComDpi, pngComDpi, pngDeDataUrlComDpi };
