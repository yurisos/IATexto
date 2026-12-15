// massa_dos_nos.js — massa de cada nó pelo tamanho que ele ocupa na tela.
//
// No vis, a repulsão entre dois nós (ForceAtlas2 e BarnesHut) é
// proporcional ao produto das massas, e a massa padrão é 1 para todos.
// Assim a física trata como iguais um ponto pequeno e uma caixa de rótulo
// longo ou uma nuvem de palavras: os nós grandes ficam a distâncias feitas
// para nós pequenos e se encavalam. Com a massa crescendo com a área da
// caixa do nó (rótulo incluído), a repulsão abre espaço na medida do nó.
// O modo Repulsion do vis não usa massa e fica como está.

// Lado, em px de rede, do nó que conserva a massa 1. Nós menores também
// ficam em 1: a massa só cresce, para que os pequenos não sejam
// empurrados à toa pelos grandes.
const LADO_DE_REFERENCIA = 45;

// Massa de um nó de largura ``w`` e altura ``h``: a área em unidades do
// quadrado de referência, com piso 1.
function massaPeloTamanho(w, h) {
  const area = Number(w) * Number(h);
  if (!Number.isFinite(area) || area <= 0) return 1;
  return Math.max(1, area / (LADO_DE_REFERENCIA * LADO_DE_REFERENCIA));
}

// Formatos do vis com o rótulo dentro do nó: a medida deles já o inclui.
const ROTULO_DENTRO = new Set(["box", "circle", "ellipse", "database", "text"]);

// Largura e altura de um nó vivo do vis, rótulo incluído. Usa as medidas
// que o vis acabou de fazer (``width``/``height`` do formato e o tamanho
// do texto do rótulo), e não a ``boundingBox``: nos formatos de rótulo
// externo ela depende da posição do rótulo no último desenho, que antes
// do primeiro quadro ainda não existe.
function medidaDoNo(no) {
  const forma = no?.shape;
  if (!forma || !Number.isFinite(forma.width) || !Number.isFinite(forma.height)) return null;
  const rotulo = no.labelModule?.size;
  if (ROTULO_DENTRO.has(no.options?.shape) || !(rotulo?.width > 0)) return { w: forma.width, h: forma.height };
  return { w: Math.max(forma.width, rotulo.width), h: forma.height + (rotulo.height || 0) };
}

// Grava a massa de cada nó a partir da medida que o vis acabou de fazer.
// Escreve direto nas opções do nó vivo: passar pelo DataSet dispararia uma
// atualização por nó e um novo cálculo das medidas.
function aplicarMassas(network) {
  const nos = network?.body?.nodes;
  if (!nos) return;
  for (const id of Object.keys(nos)) {
    const no = nos[id];
    const medida = medidaDoNo(no);
    if (!medida || !no.options) continue;
    no.options.mass = massaPeloTamanho(medida.w, medida.h);
  }
}

// Liga a massa pelo tamanho na rede. O vis mede os nós (``_resizeNodes``)
// antes de estabilizar e antes de cada simulação, e só então dá o primeiro
// passo da física: refazer as massas logo depois de cada medição as mantém
// em dia com mudanças de rótulo, fonte ou tamanho. A primeira medição
// acontece ainda no construtor, antes de haver ouvinte, e por isso a
// primeira aplicação é direta.
function ligarMassasPeloTamanho(network) {
  const emissor = network?.body?.emitter;
  if (!emissor?.on) return;
  aplicarMassas(network);
  emissor.on("_resizeNodes", () => aplicarMassas(network));
}

export { aplicarMassas, ligarMassasPeloTamanho, massaPeloTamanho };
