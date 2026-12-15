// rotulos.js — rótulos de palavras sem sobreposição nos planos do Plotly
// (mapa semântico e AFC, 2D e 3D). O Plotly não detecta colisão de
// rótulos; aqui a escolha é feita em pixels de tela, por um algoritmo
// guloso: do termo mais pesado ao mais leve, cada rótulo entra no lugar do
// próprio marcador, que o halo cobre. Se ali não cabe, desliza sem deixar
// de cobri-lo; fora dele, sai para perto com um traço até o marcador. Assim,
// marcador à vista sem traço é sempre de quem não ganhou rótulo. Se nenhuma
// posição serve, o termo fica só como ponto. O balão e o clique valem sobre
// o texto (src/charts/rotulos_na_tela.js). A disputa é local: em cada região
// ganha o termo mais pesado DALI. Com mais de um grupo (termos e variáveis), entra
// um de cada por vez.
//
// Os rótulos saem como anotações (``layout.annotations`` no 2D,
// ``scene.annotations`` no 3D), com halo branco. No 3D a anotação é SVG:
// o Plotly a reposiciona a cada quadro do giro sem triangular texto, e
// só a escolha espera a pausa (``ESPERA_RECALCULO_MS``). Em 3D, a frente
// tem prioridade na disputa e o fundo esmaece.
//
// O motor é puro (sem DOM): a largura do texto chega pronta em cada
// candidato, e o ``projetar`` diz onde cada termo cai na tela. Os
// projetores e o medidor de texto, que leem o navegador, ficam no fim.

export const FOLGAS_ROTULO = { compacta: 0, normal: 5, espacada: 10, muito_espacada: 20 };
export const FOLGA_ROTULO_PADRAO = FOLGAS_ROTULO.normal;
export const LIMITE_VISIVEIS_PADRAO = 200;
export const ESPERA_RECALCULO_MS = 750;
export const COR_ROTULO = "#0A0A0A";
export const COR_PONTO = "rgb(38,38,38)";
export const HALO_ROTULO = "rgba(255,255,255,0.90)";
export const PREFIXO_ANOTACAO_ROTULO = "rotulo-";
export const NOME_ANOTACAO_TERMO = `${PREFIXO_ANOTACAO_ROTULO}termo`;
export const NOME_ANOTACAO_METADADO = `${PREFIXO_ANOTACAO_ROTULO}metadado`;
const HALO_BORDA = 1;
const ALTURA_LINHA = 1.2;
const CELULA_GRADE = 48;
export const OPACIDADE_FUNDO_3D = 0.3;
// Parte dos pontos, em cada ponta, que não conta na faixa de profundidade:
// poucos pontos muito afastados deixariam todos os outros no mesmo tom.
const CAUDA_DA_PROFUNDIDADE = 0.05;
// Distância atrás da frente da vista em que o tom chega ao do fundo
// (``OPACIDADE_FUNDO_3D``), em raios da nuvem. Menor, o esmaecimento é mais
// rápido e a frente se destaca mais.
const ALCANCE_DO_TOM = 1;
// Faixa da fonte dos rótulos quando o ⚙ não diz outra.
export const FONTE_PADRAO = { min: 7, max: 14 };
// Quanto a profundidade desconta do peso na disputa por lugar no 3D: 0 =
// a frente não tem prioridade, só o esmaecimento das palavras do fundo.
const PESO_PROFUNDIDADE = 0.3;
// Piso da base do tamanho dos pontos, antes de ``ESCALA_PONTOS``: bem
// abaixo de 3 o WebGL arredonda o ponto 2D para um quadrado de 2 px quase
// sem tinta.
export const PISO_TAMANHO_PONTO = 3.5;
// Fator único de tamanho dos pontos de todos os gráficos (mapa semântico,
// AFC e UMAP, 2D e 3D), aplicado também ao piso e ao teto. 1 = como
// descrito; menor, pontos menores.
export const ESCALA_PONTOS = 0.8;

// Posições do rótulo: uma grade de passos na horizontal e na vertical. Sem
// traço, o texto desliza sobre o marcador até o passo 1, em que o marcador
// fica rente à borda de dentro; com traço, o passo 1 põe o texto fora dele,
// e os menores o deixam deslizar ao longo do lado. Só com os passos
// inteiros, um texto largo perdia o lugar por poucos pixels.
const PASSOS_DO_ROTULO = [-1, -0.5, 0, 0.5, 1];
const DIRECOES_DO_ROTULO = PASSOS_DO_ROTULO.flatMap((fx) => PASSOS_DO_ROTULO.map((fy) => [fx, fy])).filter(([fx, fy]) => fx || fy);
const DIRECOES_PARA_FORA = DIRECOES_DO_ROTULO.filter(([fx, fy]) => Math.abs(fx) === 1 || Math.abs(fy) === 1);
// Distância da borda do marcador ao texto com traço, em pixels. Além da
// última, o item fica sem rótulo, para o plano não se encher de traços.
const DISTANCIAS_COM_TRACO = [6, 14, 22, 32];
export const ROTULO_NO_CENTRO = { nome: "centro", dx: 0, dy: 0, traco: false, custo: 0 };
// O que se evita na escolha da posição, na mesma moeda: um marcador ainda sem
// rótulo coberto pelo texto vale 1 (o primeiro é de graça); cada pixel de
// deslocamento e o traço descontam daí.
const COBERTOS_DE_GRACA = 1;
const CUSTO_DO_DESLOCAMENTO = 0.02;
const CUSTO_DO_TRACO = 1;
// Miolo do marcador, em raio: é o que precisa estar à vista para o traço
// chegar nele. Encostar na borda (a caixinha de um tópico ao lado) não conta.
const MIOLO_DO_MARCADOR = 2;
// Distância mínima entre o rótulo e o que não é rótulo (caixinhas de tópico e
// marcadores): a folga do ⚙ é entre rótulos.
const FOLGA_DE_OBSTACULO = 1;

// Nome da posição pelos passos, para ler e testar.
function nomeDaPosicao(fx, fy) {
  return [fy < 0 ? "acima" : fy > 0 && "abaixo", fx < 0 ? "esquerda" : fx > 0 && "direita"].filter(Boolean).join("-");
}

// Uma posição: ``dx``/``dy`` vão do marcador ao centro do texto, em pixels de
// tela (y cresce para baixo).
function posicaoNaGrade([fx, fy], [mx, my], traco) {
  const [dx, dy] = [fx * mx, fy * my];
  const custo = CUSTO_DO_DESLOCAMENTO * Math.hypot(dx, dy) + (traco ? CUSTO_DO_TRACO : 0);
  return { nome: nomeDaPosicao(fx, fy), dx, dy, traco, custo };
}

// Posições candidatas de um texto de ``w`` × ``h`` junto de um marcador de
// raio ``raio``: primeiro as que o cobrem inteiro, sem traço (nenhuma além
// do centro se o texto não é maior que ele), depois as de fora, com traço.
export function posicoesDoRotulo(w, h, raio = 0) {
  const [folgaX, folgaY] = [Math.max(0, w / 2 - raio), Math.max(0, h / 2 - raio)];
  const cobrem = DIRECOES_DO_ROTULO.filter(([fx, fy]) => (!fx || folgaX) && (!fy || folgaY));
  const fora = (dist) => (dir) => {
    const d = (raio + dist) * (Math.abs(dir[0] * dir[1]) === 1 ? Math.SQRT1_2 : 1);
    return posicaoNaGrade(dir, [w / 2 + d, h / 2 + d], true);
  };
  return {
    semTraco: [ROTULO_NO_CENTRO, ...cobrem.map((dir) => posicaoNaGrade(dir, [folgaX, folgaY], false))],
    comTraco: DISTANCIAS_COM_TRACO.flatMap((dist) => DIRECOES_PARA_FORA.map(fora(dist))),
  };
}

// Traço do rótulo afastado, relativo ao centro do marcador: da borda dele ao
// ponto mais próximo do texto. Null para o que cobre o marcador.
export function tracoDoRotulo({ dx, dy, traco }, w, h, raio = 0) {
  if (!traco) return null;
  const perto = (c, metade) => Math.min(Math.max(0, c - metade), c + metade);
  const [x, y] = [perto(dx, w / 2), perto(dy, h / 2)];
  const r = raio / Math.hypot(x, y);
  return [x * r, y * r, x, y];
}

// Grade espacial das caixas já ocupadas: a colisão testa só as caixas
// das células que a caixa nova toca.
export function criarGrade(celula = CELULA_GRADE) {
  const celulas = new Map();
  const chaves = (b) => {
    const out = [];
    for (let cx = Math.floor(b[0] / celula); cx <= Math.floor(b[2] / celula); cx++) {
      for (let cy = Math.floor(b[1] / celula); cy <= Math.floor(b[3] / celula); cy++) out.push(`${cx},${cy}`);
    }
    return out;
  };
  const cruza = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  return {
    colide: (b) => chaves(b).some((k) => (celulas.get(k) || []).some((o) => cruza(b, o))),
    inserir: (b) => chaves(b).forEach((k) => (celulas.get(k) || celulas.set(k, []).get(k)).push(b)),
  };
}

// Tamanho da caixa de um candidato: o do texto e, sem traço, ao menos o do
// marcador, que ela tem de cobrir inteiro (texto mais baixo que o marcador
// deixaria as pontas dele à vista).
export function tamanhoDaCaixa(largura, altura, raio, posicao) {
  return posicao.traco ? [largura, altura] : [Math.max(largura, 2 * raio), Math.max(altura, 2 * raio)];
}

// Pontos que ainda não ganharam rótulo, por célula: quantos caem numa caixa.
function criarGradeDePontos(itens, celula = CELULA_GRADE) {
  const celulas = new Map();
  const chaveDe = (p) => `${Math.floor(p[0] / celula)},${Math.floor(p[1] / celula)}`;
  for (const v of itens) (celulas.get(chaveDe(v.p)) || celulas.set(chaveDe(v.p), new Set()).get(chaveDe(v.p))).add(v);
  return {
    remover: (v) => celulas.get(chaveDe(v.p))?.delete(v),
    contar: (b, menos) => {
      let n = 0;
      for (let cx = Math.floor(b[0] / celula); cx <= Math.floor(b[2] / celula); cx++) {
        for (let cy = Math.floor(b[1] / celula); cy <= Math.floor(b[3] / celula); cy++) {
          for (const v of celulas.get(`${cx},${cy}`) || []) {
            if (v !== menos && v.p[0] > b[0] && v.p[0] < b[2] && v.p[1] > b[1] && v.p[1] < b[3]) n++;
          }
        }
      }
      return n;
    },
  };
}

// Caixa do rótulo [x0, y0, x1, y1] numa posição, já com a borda do halo.
function caixaDoRotulo({ dx, dy }, [x, y], [w, h]) {
  const [mx, my] = [w / 2 + HALO_BORDA, h / 2 + HALO_BORDA];
  return [x + dx - mx, y + dy - my, x + dx + mx, y + dy + my];
}

// Caixa inteira dentro da área de plotagem.
function dentroDaArea(caixa, area) {
  return caixa[0] >= 0 && caixa[1] >= 0 && caixa[2] <= area.largura && caixa[3] <= area.altura;
}

// Candidatos com a projeção junto. Quem a projeção descarta (atrás da
// câmera) fica de fora.
function candidatosProjetados(candidatos, projetar) {
  return candidatos.map((c) => ({ c, p: projetar(c.id) })).filter(({ p }) => p);
}

// Projetados cujo ponto cai dentro da área.
function dentroDaVista(projetados, area) {
  return projetados.filter(({ p }) => p[0] >= 0 && p[1] >= 0 && p[0] <= area.largura && p[1] <= area.altura);
}

// Mediana de uma lista de números (média dos dois do meio, se par).
function mediana(valores) {
  const v = [...valores].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Posição do ponto no espaço da câmera (quarta coordenada da projeção);
// sem ela, só a profundidade conta.
function noEspacoDaCamera(p) {
  return p[3] ?? [0, 0, p[2]];
}

// Raio da nuvem: distância 3D ao centro (mediana de cada eixo) que deixa de
// fora as caudas. Não muda com o giro nem com o zoom.
function raioDaNuvem(pontos) {
  const pos = pontos.map(noEspacoDaCamera);
  const centro = [0, 1, 2].map((e) => mediana(pos.map((q) => q[e])));
  const dist = pos.map((q) => Math.hypot(q[0] - centro[0], q[1] - centro[1], q[2] - centro[2])).sort((a, b) => a - b);
  return dist[Math.ceil((1 - CAUDA_DA_PROFUNDIDADE) * (dist.length - 1))];
}

// ``fundo`` ∈ [0, 1] de cada ponto projetado (``pontos``, sem nulos) pela
// profundidade (terceira coordenada da projeção), linear na distância a
// partir da frente da vista: 0 no ponto da tela (``naVista[i]``) mais perto
// da câmera (sem a cauda), 1 a ``ALCANCE_DO_TOM`` raios da nuvem atrás
// dele. O raio vem da nuvem inteira (dentro e fora da tela), e não da faixa
// de profundidade da vista: com a escala entre o mais perto e o mais longe,
// de dois pontos quase à mesma distância um seria sempre o extremo da frente
// e o outro o do fundo. Vale para os rótulos e para as caixinhas de tópico.
export function fundosDaProfundidade(pontos, naVista) {
  const prof = pontos.filter((_, i) => naVista[i]).map((p) => p[2]).sort((a, b) => a - b);
  const alcance = prof.length ? ALCANCE_DO_TOM * raioDaNuvem(pontos) : 0;
  const frente = prof[Math.floor(CAUDA_DA_PROFUNDIDADE * (prof.length - 1))];
  return pontos.map((p) => (alcance > 0 ? Math.min(Math.max((p[2] - frente) / alcance, 0), 1) : 0));
}

// Marca o ``fundo`` dos candidatos projetados, de todos os grupos; 0 em 2D.
function marcarProfundidade(projetados, naVista, em3d) {
  const vistos = new Set(naVista);
  const fundos = em3d ? fundosDaProfundidade(projetados.map((v) => v.p), projetados.map((v) => vistos.has(v))) : [];
  projetados.forEach((v, i) => { v.fundo = fundos[i] ?? 0; });
}

// Ordem da disputa: peso decrescente (empate pelo id); em 3D o peso é
// descontado pelo fundo, para a frente vencer termos pouco mais pesados.
function ordenarDisputa(naVista, em3d) {
  const escore = (v) => v.c.peso * (em3d ? 1 - PESO_PROFUNDIDADE * v.fundo : 1);
  return naVista.sort((a, b) => escore(b) - escore(a) || a.c.id - b.c.id);
}

// Caixa engordada por ``folga`` em cada lado.
function comFolga(b, folga) {
  return [b[0] - folga, b[1] - folga, b[2] + folga, b[3] + folga];
}

// Melhor posição livre para o candidato, ou null se nenhuma serve:
// { posicao, caixa, marcador }. Entre as livres, vale a de menor custo, e as
// com traço só são testadas se podem ganhar. A folga engorda a caixa só no
// teste de colisão: é a distância mínima entre dois rótulos, não o dobro.
// ``marcador`` é a área dele que os próximos rótulos não cobrem. Se outro
// rótulo já o cobriu, o item fica sem rótulo: o texto não teria como cobri-lo,
// e o traço pareceria ligar os dois textos. Sob a caixinha de um tópico, o
// traço vale: aponta para o lugar, e o termo de maior N não fica sem rótulo.
function encaixar(grades, semRotulo, v, folga, area) {
  const { c, p } = v;
  const altura = c.altura ?? c.tamanho * ALTURA_LINHA;
  const raio = c.raio ?? 0;
  const miolo = Math.min(raio, MIOLO_DO_MARCADOR);
  const marcador = [p[0] - miolo, p[1] - miolo, p[0] + miolo, p[1] + miolo];
  const coberto = grades.rotulos.colide(marcador);
  const { semTraco, comTraco } = posicoesDoRotulo(c.largura, altura, raio);
  let melhor = null;
  const testar = (posicao) => {
    if (melhor && posicao.custo >= melhor.custo) return;
    const caixa = caixaDoRotulo(posicao, p, tamanhoDaCaixa(c.largura, altura, raio, posicao));
    if (!dentroDaArea(caixa, area)) return;
    if (grades.rotulos.colide(comFolga(caixa, folga)) || grades.obstaculos.colide(comFolga(caixa, Math.min(folga, FOLGA_DE_OBSTACULO)))) return;
    const custo = posicao.custo + Math.max(0, semRotulo.contar(caixa, v) - COBERTOS_DE_GRACA);
    if (!melhor || custo < melhor.custo) melhor = { posicao, custo, caixa, marcador };
  };
  if (coberto) return null;
  semTraco.forEach(testar);
  comTraco.forEach(testar);
  return melhor;
}

// Escolhe os rótulos da vista. ``grupos``: [{ candidatos, projetar, limite }],
// em que cada candidato é { id, peso ∈ [0,1], largura, tamanho (fonte) |
// altura, raio do marcador }, ``projetar(id)`` → [x, y, prof?] em pixels da
// área de plotagem, ou null, e ``limite`` 0 = só a colisão limita. A vez é do
// grupo com menos rótulos, que oferece o mais pesado dos seus: com espaço
// disputado, sai metade de cada, e o que sobra de um fica para o outro.
// ``obstaculos`` são caixas já ocupadas (as dos tópicos). Devolve, por grupo,
// os rótulos ({ id, posicao, fundo }) na ordem em que entraram.
export function escolherRotulos({ grupos, area, folga = FOLGA_ROTULO_PADRAO, em3d = false, obstaculos = [] }) {
  const grades = { rotulos: criarGrade(), obstaculos: criarGrade() };
  obstaculos.forEach((b) => grades.obstaculos.inserir(b));
  const projetados = grupos.map((g) => candidatosProjetados(g.candidatos, g.projetar));
  const vistas = projetados.map((p) => dentroDaVista(p, area));
  marcarProfundidade(projetados.flat(), vistas.flat(), em3d);
  const semRotulo = criarGradeDePontos(vistas.flat());
  const filas = vistas.map((vista, i) => ({ disputa: ordenarDisputa(vista, em3d), limite: grupos[i].limite || Infinity, proximo: 0, rotulos: [] }));
  const daVez = () => filas
    .filter((f) => f.proximo < f.disputa.length && f.rotulos.length < f.limite)
    .reduce((a, b) => (a && a.rotulos.length <= b.rotulos.length ? a : b), null);
  for (let fila = daVez(); fila; fila = daVez()) {
    const v = fila.disputa[fila.proximo++];
    const lugar = encaixar(grades, semRotulo, v, folga, area);
    if (!lugar) continue;
    grades.rotulos.inserir(lugar.caixa);
    if (lugar.marcador) grades.obstaculos.inserir(lugar.marcador);
    semRotulo.remover(v);
    fila.rotulos.push({ id: v.c.id, posicao: lugar.posicao, fundo: v.fundo });
  }
  return filas.map((f) => f.rotulos);
}

// Opacidade do TEXTO do rótulo 3D pelo fundo: 1 na frente, ``minima`` no
// fundo. O halo branco não esmaece: fica em ``HALO_ROTULO`` no 2D e no 3D.
export function opacidadeDoFundo(fundo, minima = OPACIDADE_FUNDO_3D) {
  return 1 - (1 - minima) * fundo;
}

// "#RRGGBB" em rgba com a opacidade dada (a anotação do Plotly só esmaece
// o texto sem o halo se a opacidade vier na cor da fonte).
export function corComOpacidade(cor, alfa) {
  const v = (i) => parseInt(cor.slice(i, i + 2), 16);
  return `rgba(${v(1)},${v(3)},${v(5)},${Number(alfa.toFixed(3))})`;
}

// Normaliza em log1p para [0, 1]; valores todos iguais saem 1.
export function normalizarLog(valores) {
  const v = valores.map((x) => Math.log1p(Math.max(0, x)));
  const min = Math.min(...v);
  const faixa = Math.max(...v) - min;
  return v.map((x) => (faixa > 0 ? (x - min) / faixa : 1));
}

// Marcador sem os padrões de "bolha" do Plotly: com ``size`` em array ele
// põe sozinho contorno branco de 1 px e opacidade 0,7, no 2D e no 3D, e o
// mesmo ponto sai com aparência diferente conforme o trace. Todo trace de
// pontos espalha isto no ``marker`` e fixa a própria opacidade.
export const MARCADOR_SEM_BOLHA = { line: { width: 0 } };
// Opacidade dos pontos dos gráficos. Os termos, mais escuros, têm a sua: é
// o que os separa dos documentos. As variáveis levam a dos termos, que o ⚙
// ajusta junto; o documento não classificado, a metade da dos documentos.
export const OPACIDADE_PONTO = 0.5;
export const OPACIDADE_TERMO = 0.65;

// Tamanho no 3D equivalente a um ``size`` do 2D. A reta iguala a "tinta"
// do ponto (soma do quanto cada pixel escurece), medida com
// ``MARCADOR_SEM_BOLHA`` dos dois lados, mesma cor e opacidade, nas escalas
// de tela 1, 1,25 e 1,5: 4 → 4,4, 6 → 6,6, 10 → 11,5.
export function tamanhoNo3d(size2d) {
  return Math.max(1, 1.15 * size2d - 0.2);
}

// Base do tamanho dos pontos pela quantidade projetada, já com
// ``ESCALA_PONTOS``. Cai com a raiz da quantidade (a área ocupada pelos
// pontos fica mais ou menos constante): teto até ~120 pontos, piso a
// partir de ~1000. Vale para o UMAP, o mapa e a AFC.
const K_TAMANHO_PONTO = 110;
const TETO_TAMANHO_PONTO = 10;
export function tamanhoBaseDosPontos(quantidade) {
  const bruto = K_TAMANHO_PONTO / Math.sqrt(Math.max(1, quantidade));
  return Math.min(TETO_TAMANHO_PONTO, Math.max(PISO_TAMANHO_PONTO, bruto)) * ESCALA_PONTOS;
}

// Tamanho dos pontos modulado pelo peso normalizado; em 3D passa por
// ``tamanhoNo3d``. ``escala`` é o parâmetro do ⚙ do gráfico (1 = padrão). O termo mais leve fica no piso e o mais pesado em 1,4×
// a base.
export function tamanhosDosPontos(pesosNorm, em3d = false, escala = 1) {
  const base = tamanhoBaseDosPontos(pesosNorm.length) * escala;
  const piso = PISO_TAMANHO_PONTO * ESCALA_PONTOS * escala;
  return pesosNorm.map((t) => {
    const s = piso + (1.4 * base - piso) * t;
    return em3d ? tamanhoNo3d(s) : s;
  });
}

// Opacidade do traço em relação à do texto, e a espessura dele.
export const OPACIDADE_TRACO = 0.6;
export const ESPESSURA_TRACO = 0.8;

// Anotações dos rótulos escolhidos. ``coords`` = { x, y, z? } e
// ``textos``/``tamanhos``/``raios`` são arrays indexados pelo id do
// candidato. O que cobre o marcador sai deslocado em pixels, com a caixa ao
// menos da altura dele; o afastado, como anotação com seta sem ponta, que é
// o traço.
// ``nome`` marca o grupo, para legenda e toggles acharem as anotações
// sem tocar nas caixinhas de tópico.
export function anotacoesDosRotulos(rotulos, { coords, textos, tamanhos, raios, familia, cor = COR_ROTULO, nome = NOME_ANOTACAO_TERMO, em3d = false }) {
  return rotulos.map(({ id, posicao, fundo }) => ({
    ...(em3d ? { x: coords.x[id], y: coords.y[id], z: coords.z[id] } : { x: coords.x[id], y: coords.y[id], xref: "x", yref: "y" }),
    text: textos[id],
    name: nome,
    ...(posicao.traco ? {
      showarrow: true,
      arrowhead: 0,
      arrowwidth: ESPESSURA_TRACO,
      arrowcolor: corComOpacidade(cor, OPACIDADE_TRACO * opacidadeDoFundo(fundo)),
      standoff: raios?.[id] ?? 0,
      ax: posicao.dx,
      ay: posicao.dy,
    } : {
      showarrow: false,
      xshift: posicao.dx,
      yshift: -posicao.dy,
      ...(2 * (raios?.[id] ?? 0) > tamanhos[id] * ALTURA_LINHA ? { height: 2 * raios[id] } : {}),
    }),
    font: { size: tamanhos[id], color: em3d ? corComOpacidade(cor, opacidadeDoFundo(fundo)) : cor, ...(familia ? { family: familia } : {}) },
    bgcolor: HALO_ROTULO,
    borderpad: HALO_BORDA,
    xanchor: "center",
    yanchor: "middle",
  }));
}

// Anotação que é rótulo de palavra (de qualquer grupo), e não caixinha
// de tópico ou outra anotação do gráfico.
export function ehRotuloDePalavra(anotacao) {
  return String(anotacao?.name ?? "").startsWith(PREFIXO_ANOTACAO_ROTULO);
}

// Caixa em pixels de uma anotação centrada no ponto (as caixinhas de
// tópico), para entrar como obstáculo. ``medir(texto, tamanho, familia)``
// dá a largura do texto.
export function caixaDeAnotacao(anotacao, ponto, medir) {
  const tamanho = anotacao.font?.size ?? 12;
  const margem = (anotacao.borderpad ?? 1) + (anotacao.borderwidth ?? 1);
  const largura = medir(String(anotacao.text ?? ""), tamanho, anotacao.font?.family) + 2 * margem;
  const altura = tamanho * ALTURA_LINHA + 2 * margem;
  return [ponto[0] - largura / 2, ponto[1] - altura / 2, ponto[0] + largura / 2, ponto[1] + altura / 2];
}

// Projeta por índice os arrays de coordenadas de um grupo.
export function projetarIndices(projetor, { x, y, z }) {
  return (i) => projetor.ponto(x[i], y[i], z?.[i]);
}

// Projetor do plano 2D: pixel de uma coordenada relativo à área de
// plotagem, pelo intervalo ATUAL dos eixos. Durante a roda e o arraste o
// Plotly muda ``range`` a cada evento, antes de recalcular as escalas
// internas; ler o intervalo é o que deixa os rótulos acompanharem o gesto.
export function projetor2d(gd) {
  const xa = gd?._fullLayout?.xaxis;
  const ya = gd?._fullLayout?.yaxis;
  if (!xa?.range || !ya?.range || !xa._length || !ya._length) return null;
  const l = (eixo, v) => (typeof eixo.r2l === "function" ? eixo.r2l(v) : v);
  const [x0, x1] = xa.range.map((v) => l(xa, v));
  const [y0, y1] = ya.range.map((v) => l(ya, v));
  if (x1 === x0 || y1 === y0) return null;
  return {
    area: { largura: xa._length, altura: ya._length },
    origem: { x: xa._offset ?? 0, y: ya._offset ?? 0 },
    ponto: (x, y) => [((x - x0) / (x1 - x0)) * xa._length, (1 - (y - y0) / (y1 - y0)) * ya._length],
  };
}

// Multiplica a matriz 4×4 (coluna principal, como o gl-matrix) por v.
function multiplicar(m, v) {
  const r = [0, 0, 0, 0];
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) r[b] += m[4 * a + b] * v[a];
  return r;
}

// Projetor da cena 3D: a mesma conta com que o Plotly posiciona as
// anotações 3D (coordenada × ``dataScale``, model → view → projection,
// divisão perspectiva). Lê campos internos do Plotly 2.35
// (``scene._scene.glplot.cameraParams``, ``dataScale``); sem eles,
// devolve null e quem chama recai no limite sem colisão. A terceira
// coordenada é a profundidade (``w`` da projeção, a distância à câmera ao
// longo do eixo de visão); a quarta, o ponto no espaço da câmera, nas
// mesmas unidades.
export function projetor3d(gd) {
  const fl = gd?._fullLayout;
  const cena = fl?.scene?._scene;
  const cp = cena?.glplot?.cameraParams;
  const ds = cena?.dataScale;
  if (!cp?.projection || !cp.view || !cp.model || !ds) return null;
  const dom = fl.scene.domain;
  const area = { largura: fl._size.w * (dom.x[1] - dom.x[0]), altura: fl._size.h * (dom.y[1] - dom.y[0]) };
  const ponto = (x, y, z) => {
    const v = multiplicar(cp.view, multiplicar(cp.model, [x * ds[0], y * ds[1], z * ds[2], 1]));
    const p = multiplicar(cp.projection, v);
    if (p[3] <= 0) return null;
    return [0.5 * (1 + p[0] / p[3]) * area.largura, 0.5 * (1 - p[1] / p[3]) * area.altura, p[3], [v[0], v[1], v[2]]];
  };
  const origem = { x: fl._size.l + dom.x[0] * fl._size.w, y: fl._size.t + (1 - dom.y[1]) * fl._size.h };
  return { area, origem, ponto };
}

// Medidor de largura de texto por canvas, com cache por fonte e texto.
// ``familia`` na chamada vale sobre a padrão. Sem canvas utilizável
// (jsdom, ambiente sem ``document``), estima 0,6 × tamanho por caractere.
export function medidorDeTexto(familiaPadrao = "sans-serif") {
  const ctx = typeof document === "undefined" ? null : document.createElement("canvas").getContext?.("2d");
  const cache = new Map();
  return (texto, tamanho, familia = familiaPadrao) => {
    if (!ctx) return texto.length * tamanho * 0.6;
    const chave = `${familia}|${tamanho}|${texto}`;
    if (!cache.has(chave)) {
      ctx.font = `${tamanho}px ${familia}`;
      cache.set(chave, ctx.measureText(texto).width);
    }
    return cache.get(chave);
  };
}

// Recorta um array paralelo aos índices dados; não-array passa intacto.
export function recortar(valor, indices) {
  return Array.isArray(valor) ? indices.map((i) => valor[i]) : valor;
}
