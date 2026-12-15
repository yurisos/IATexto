// exports/fontes_embutidas.js — as fontes do app dentro dos arquivos
// exportados pelo navegador (SVG e PNG dos gráficos, HTML de documentos do
// visualizador).
//
// Um SVG aberto como imagem (o ``<img>`` de onde sai o PNG, inclusive o do
// Plotly) ou um arquivo aberto fora do app não enxerga as ``@font-face`` da
// página: o texto cairia numa fonte do sistema, diferente em cada máquina.
// Aqui o arquivo ganha as faces das famílias
// que ele cita, os arquivos em data URI. As faces vêm das folhas de estilo
// da própria página (``fonts.css``): o app e o visualizador do pacote usam
// o mesmo código. Faces de escrita (``unicode-range``) só entram se o texto
// tiver algum caractere delas; assim a fonte de emoji (5 MB) só vai quando
// há emoji.

// Tipos de regra do CSSOM (``CSSRule.IMPORT_RULE``, ``FONT_FACE_RULE``).
const REGRA_IMPORT = 3;
const REGRA_FONT_FACE = 5;
const PESO_POR_NOME = { normal: "400", bold: "700" };

const _dados = new Map();

// Regras ``@font-face`` das folhas da página, inclusive as importadas.
function regrasDeFonte(regras, base, saida = []) {
  for (const regra of regras) {
    if (regra.type === REGRA_FONT_FACE) saida.push({ regra, base });
    else if (regra.type === REGRA_IMPORT && regra.styleSheet) lerFolha(regra.styleSheet, saida);
  }
  return saida;
}

// Faces de uma folha; folhas de outra origem (sem acesso às regras) ficam de fora.
function lerFolha(folha, saida) {
  let regras;
  try {
    regras = folha.cssRules;
  } catch {
    return saida;
  }
  return regrasDeFonte(regras || [], folha.href || document.baseURI, saida);
}

// Nome da família sem aspas.
function semAspas(familia) {
  return familia.trim().replace(/^["']|["']$/g, "");
}

// Faixas ``[ini, fim]`` de um ``unicode-range``; vazio quando não há.
function faixas(unicodeRange) {
  return (unicodeRange || "")
    .split(",")
    .map((p) => p.trim().replace(/^U\+/i, ""))
    .filter(Boolean)
    .map((p) => {
      const [ini, fim] = p.split("-");
      return [parseInt(ini, 16), parseInt(fim || ini, 16)];
    });
}

// Se a face serve a algum caractere de ``pontos`` (sem faixa, serve a todos).
function serveAoTexto(unicodeRange, pontos) {
  const lista = faixas(unicodeRange);
  if (!lista.length) return true;
  for (const cp of pontos) if (lista.some(([a, b]) => cp >= a && cp <= b)) return true;
  return false;
}

// Endereço absoluto do primeiro ``url(...)`` de um ``src``.
function enderecoDoSrc(src, base) {
  const achado = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(src || "");
  return achado ? new URL(achado[1], base).href : null;
}

// Data URI do arquivo em ``url`` (uma leitura por arquivo na sessão).
function dataUri(url) {
  if (url.startsWith("data:")) return Promise.resolve(url);
  if (!_dados.has(url)) {
    _dados.set(
      url,
      fetch(url)
        .then((r) => r.blob())
        .then(
          (blob) =>
            new Promise((pronto, falha) => {
              const leitor = new FileReader();
              leitor.onload = () => pronto(leitor.result);
              leitor.onerror = () => falha(leitor.error);
              leitor.readAsDataURL(blob);
            }),
        ),
    );
  }
  return _dados.get(url);
}

// As ``@font-face`` (texto CSS) das faces que ``texto`` usa, "" se nenhuma.
// Uma família conta como usada quando o nome aparece no texto: os nomes
// ``IATexto *`` não se confundem com nada do desenho. ``faces``, quando
// dado, limita a ``"Família|peso|estilo"`` (``"IATexto Sans|400|italic"``):
// os arquivos vão inteiros, então o HTML leva só os pesos que usa.
export async function cssDasFontes(texto, faces = null) {
  const pontos = new Set([...texto].map((c) => c.codePointAt(0)));
  const regras = [];
  for (const folha of document.styleSheets) lerFolha(folha, regras);
  const blocos = await Promise.all(
    regras.map(async ({ regra, base }) => {
      const s = regra.style;
      const familia = semAspas(s.getPropertyValue("font-family"));
      const peso = s.getPropertyValue("font-weight") || "normal";
      const estilo = s.getPropertyValue("font-style") || "normal";
      const faixa = s.getPropertyValue("unicode-range");
      if (!familia || !texto.includes(familia) || !serveAoTexto(faixa, pontos)) return "";
      if (faces && !faces.has(`${familia}|${PESO_POR_NOME[peso] || peso}|${estilo}`)) return "";
      const url = enderecoDoSrc(s.getPropertyValue("src"), base);
      const dados = url ? await dataUri(url).catch(() => null) : null;
      if (!dados) return "";
      const props = [
        `font-family:"${familia}"`,
        `font-weight:${peso}`,
        `font-style:${estilo}`,
        ...(faixa ? [`unicode-range:${faixa}`] : []),
        `src:url(${dados})`,
      ];
      return `@font-face{${props.join(";")}}`;
    }),
  );
  return blocos.filter(Boolean).join("\n");
}

// O texto do SVG com as fontes que ele usa embutidas logo após a abertura.
export async function svgComFontes(texto) {
  const css = await cssDasFontes(texto);
  const abertura = /<svg\b[^>]*>/.exec(texto);
  if (!css || !abertura) return texto;
  const fim = abertura.index + abertura[0].length;
  return `${texto.slice(0, fim)}<defs><style>${css}</style></defs>${texto.slice(fim)}`;
}
