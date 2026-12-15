// plot_tips.js — balões e clique dos pontos dos gráficos Plotly (UMAP,
// AFC, série temporal e mapa semântico da Etapa 05) e clique nas folhas
// do dendrograma.
//
// O balão nativo do Plotly é SVG com um subconjunto pequeno de HTML: não
// aceita as classes do app nem o desenho dos balões das redes. Os traces
// saem dos builders com ``hoverinfo: "none"`` (o Plotly segue avisando o
// hover, só não desenha), e aqui o app desenha o balão por cima do
// gráfico com o ``net-tip`` das redes. Os builders entregam em ``alvos``
// o que está sob cada ponto (documento, tópico, termo ou categoria de
// metadado); as funções ``balaoDe*`` transformam o alvo em balão.

import { enrichedNodeModel, esc, tipBody, tipCounts, tipElement } from "./network/cards.jsx";
import { COR_OUTLIER, nomeDeTopico } from "./topicos.js";
import { localeUi } from "./i18n/index.js";

// Arraste a partir do qual o gesto deixa de ser clique (girar, mover).
const ARRASTE_MAX_PX = 5;
// Quantos termos o balão do tópico lista — o mesmo teto do nó de tópico
// da rede (``MAX_TOP_WORDS_CARD`` no backend).
const MAX_TERMOS_TOPICO = 24;
// Quantas variáveis associadas o balão do tópico lista
// (``MAX_TOP_METADATA_CARD`` no backend).
const MAX_METADADOS_TOPICO = 20;
// Quantas formas de superfície o balão do termo lista.
const MAX_FORMAS = 6;
const COR_TERMO = "#5f666d";
const COR_METADADO = "#972931";

// Termos do tópico como no nó da rede de tópicos
// (``ordem_dos_termos_do_topico`` no backend): a união das três listas,
// ordenada pela convergência (em quantas listas o termo aparece), no empate
// pela melhor posição dele em qualquer das listas e, por fim, pelo termo.
// Desempatar só pelo N-TF-IDF deixava os termos exclusivos do N-Simi ou do
// χ² em ordem alfabética, e o teto escolhia entre eles pela letra inicial.
function termosDoTopico(alvo) {
  const listas = [alvo.tfidf, alvo.simi, alvo.chi2];
  const grau = new Map();
  const melhor = new Map();
  for (const lista of listas) {
    lista.forEach((w, i) => {
      grau.set(w, (grau.get(w) || 0) + 1);
      melhor.set(w, Math.min(melhor.get(w) ?? i, i));
    });
  }
  return [...grau.keys()]
    .sort((a, b) => (grau.get(b) - grau.get(a))
      || (melhor.get(a) - melhor.get(b))
      || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_TERMOS_TOPICO);
}

// Balão do tópico: o mesmo do nó de tópico da rede de tópicos.
export function balaoDoTopico(alvo, { cor, availableTopics, rotularMeta, rotularTermo }) {
  const model = enrichedNodeModel(
    {
      kind: "topic",
      topic_n: alvo.topicN,
      count: alvo.count,
      top_words: termosDoTopico(alvo),
      words_tfidf: alvo.tfidf,
      words_simi: alvo.simi,
      words_chi2: alvo.chi2,
      _color: cor,
    },
    { availableTopics, rotularMeta, rotularTermo },
  );
  const metadados = [...alvo.metadados]
    .sort((a, b) => b.chi2 - a.chi2)
    .slice(0, MAX_METADADOS_TOPICO)
    .map((m) => rotularMeta(m.label));
  return tipElement(cor, tipBody(model, { metadados, cliqueSimples: true }));
}

// Seção do balão: rótulo e conteúdo, nas classes dos balões das redes.
function secao(rotulo, conteudoHtml) {
  return `<div class="net-tip__sec">${esc(rotulo)}</div><div class="net-tip__words">${conteudoHtml}</div>`;
}

function dica(t, label) {
  return `<div class="net-tip__hint">${esc(t("cards.clickHint", { label }))}</div>`;
}

// Formas de pacote antigo: HTML pronto ("<b>Ocorrências (F):</b> <br>a (3)<br>…").
function formasDoLegado(html) {
  return String(html || "")
    .split(/<br\s*\/?>/i)
    .map((linha) => linha.replace(/<[^>]*>/g, "").trim())
    .filter((linha) => linha && !linha.endsWith(":"))
    .map((linha) => {
      const m = linha.match(/^(.*)\s\((\d+)\)$/);
      return m ? [m[1], Number(m[2])] : [linha, null];
    });
}

// Contagens do balão do termo: N (documentos), F (ocorrências: a do
// payload ou, em pacote antigo, a soma das formas) e, no mapa da Etapa 05, o
// TF-IDF médio.
function contagensDoTermo(alvo, t) {
  const f = alvo.f ?? (alvo.forms ? alvo.forms.reduce((soma, [, n]) => soma + n, 0) : null);
  const contagens = [];
  if (alvo.count != null) contagens.push({ sym: "N", value: alvo.count, meaning: t("cards.docsHint") });
  if (f != null) contagens.push({ sym: "F", value: f, meaning: t("cards.occurrencesHint") });
  if (alvo.tfidf != null) {
    const valor = alvo.tfidf.toLocaleString(localeUi(), { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    contagens.push({ sym: "TF-IDF", value: valor, meaning: t("cards.meanTfidfHint") });
  }
  return contagens;
}

// Balão do termo na AFC e nos mapas semânticos: N, F (e TF-IDF médio no
// da Etapa 05), as formas de superfície e, na AFC, a contribuição a cada eixo
// exibido. Sem coordenadas: a posição no gráfico já as mostra.
// ``doCorpus``: as contagens são do corpus inteiro (Etapa 05), e não dos
// documentos classificados. ``acaoDoClique`` é o rótulo da dica de clique (sem
// dica quando falta).
export function balaoDoTermo(alvo, { t, rotularTermo, doCorpus = false, acaoDoClique }) {
  const formas = alvo.forms ?? formasDoLegado(alvo.formsLegado);
  let html = `<div class="net-tip__kind">${esc(t("cards.term"))}</div>`;
  html += `<div class="net-tip__title" style="font-weight:700">${esc(rotularTermo(alvo.label))}</div>`;
  html += tipCounts(contagensDoTermo(alvo, t));
  if (formas.length) {
    const visiveis = formas.slice(0, MAX_FORMAS)
      .map(([forma, n]) => (n != null ? `${esc(forma)} ${esc(n)}` : esc(forma)));
    const resto = Math.max(0, formas.length - MAX_FORMAS) + (alvo.formsResto ?? 0);
    html += secao(t(doCorpus ? "cards.occurrencesInCorpus" : "cards.occurrencesInClassified"), visiveis.join(" · ") + (resto > 0 ? ` · +${resto}` : ""));
  }
  if (Array.isArray(alvo.contrib) && alvo.contrib.length) {
    const pct = (v) => `${(v * 100).toLocaleString(localeUi(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    html += secao(t("cards.axisContribution"), alvo.contrib.map((v, i) => `D${i + 1} ${pct(v)}`).join(" · "));
  }
  if (acaoDoClique) html += dica(t, acaoDoClique);
  return tipElement(COR_TERMO, html);
}

// Balão da categoria de metadado na AFC.
export function balaoDoMetadado(alvo, { t, rotularMeta, clicavel }) {
  const valor = String(alvo.label).replace(/^\*/, "");
  let html = `<div class="net-tip__kind">${esc(t("cards.metadataVariable"))}</div>`;
  html += `<div class="net-tip__title" style="font-weight:700">*${esc(rotularMeta(valor))}</div>`;
  html += tipCounts([{ sym: "N", value: alvo.count, meaning: t("cards.docsWithCategoryMeaning") }]);
  if (clicavel) html += dica(t, t("cards.textsWithCategory"));
  return tipElement(COR_METADADO, html);
}

// Balão do documento no UMAP: o tópico, o começo do texto e a linha de
// metadados, com as variáveis associadas ao tópico do ponto em negrito.
// O HTML pronto de um pacote sem os dados do balão (``legado``) é lido como texto.
// Fundo claro com borda na cor do tópico: o balão do centroide é sólido,
// e a diferença de preenchimento separa os dois sem compará-los lado a
// lado (um tom mais claro não se distingue de memória).
export function balaoDoDocumento(alvo, { t, cor, rotularMeta, associadas, clicavel }) {
  const onde = alvo.topicN != null ? nomeDeTopico(alvo.topicN) : t("cards.unclassified");
  let html = `<div class="net-tip__kind">${esc(t("cards.document"))} · ${esc(onde)}</div>`;
  if (alvo.preview != null) {
    html += `<div class="net-tip__doc">${esc(alvo.preview)}</div>`;
    if (alvo.meta.length) {
      const itens = alvo.meta.map((item) => {
        const texto = esc(rotularMeta(item));
        return associadas?.has(item) ? `<b>${texto}</b>` : texto;
      });
      const ocultos = alvo.metaOcultos > 0 ? ` · +${alvo.metaOcultos}` : "";
      html += `<div class="net-tip__words">${itens.join(" · ")}${ocultos}</div>`;
    }
  } else if (alvo.legado) {
    const texto = alvo.legado.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "");
    html += `<div class="net-tip__doc">${esc(texto)}</div>`;
  }
  if (clicavel) html += dica(t, t("cards.readDocument"));
  const el = tipElement("#fff", html);
  el.classList.add("net-tip--claro", "net-tip--documento");
  el.style.borderColor = alvo.topicN != null ? cor : COR_OUTLIER;
  return el;
}

// Percentual de uma fração, com uma casa, no idioma da interface.
function pctDe(fracao) {
  return `${(fracao * 100).toLocaleString(localeUi(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

// Variação do ponto diante do período anterior da série: a diferença em
// documentos e, quando o anterior não é zero, em percentual.
function variacaoDoPonto(alvo, t) {
  if (alvo.anterior == null) return t("seriesTip.first");
  if (alvo.anterior === 0) return t("seriesTip.newInPeriod");
  const delta = alvo.n - alvo.anterior;
  if (delta === 0) return t("seriesTip.unchanged");
  const sinal = delta > 0 ? "+" : "−";
  const relativa = pctDe(Math.abs(delta) / alvo.anterior);
  return t("seriesTip.delta", { delta: `${sinal}${Math.abs(delta)} (${sinal}${relativa})` });
}

// Termos de uma das listas de especificidade do ponto, com a marca de
// significância do χ² ao lado de cada um.
function termosComMarca(lista, rotularTermo) {
  return lista.map((tm) => `${esc(rotularTermo(tm.term))}${esc(tm.sig)}`).join(", ");
}

// Balão de um ponto da série temporal: o período, o tópico, quantos
// documentos ele tem ali (e que fatia são do período e do tópico ao longo
// da série), a variação diante do período anterior e o que distingue o
// período dentro do tópico pelo χ²: os termos sobrerrepresentados e os
// sub-representados (o que sumiu ali). É balão de comparação, então leva
// os dois lados.
export function balaoDoPontoDaSerie(alvo, { t, cor, rotulo, rotularTermo, clicavel }) {
  let html = `<div class="net-tip__kind">${esc(t("seriesTip.period", { periodo: alvo.periodo }))}</div>`;
  html += `<div class="net-tip__title" style="font-weight:700">${esc(rotulo)}</div>`;
  html += `<div class="net-tip__counts">${esc(t("seriesTip.counts", {
    n: alvo.n.toLocaleString(localeUi()),
    periodShare: pctDe(alvo.fatiaPeriodo),
    topicShare: pctDe(alvo.fatiaTopico),
  }))}<br>${esc(variacaoDoPonto(alvo, t))}</div>`;
  const sobre = alvo.sobre || [];
  const sub = alvo.sub || [];
  if (sobre.length) html += secao(t("seriesTip.over"), termosComMarca(sobre, rotularTermo));
  if (sub.length) html += secao(t("seriesTip.under"), termosComMarca(sub, rotularTermo));
  if (sobre.length || sub.length) {
    html += `<div class="net-tip__legend">${esc(t("seriesTip.sigLegend"))}</div>`;
  }
  if (clicavel) html += dica(t, t("seriesTip.openPoint"));
  return tipElement(cor, html);
}

// Variação da fatia do período em pontos percentuais sobre o período
// anterior: "(+2,2)". Vazio no primeiro período da série.
function variacaoDaFatia(alvo) {
  if (alvo.fatiaPeriodoAnterior == null) return "";
  const pp = Math.round((alvo.fatiaPeriodo - alvo.fatiaPeriodoAnterior) * 1000) / 10;
  const valor = Math.abs(pp).toLocaleString(localeUi(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const sinal = pp > 0 ? "+" : pp < 0 ? "−" : "";
  return ` (${sinal}${valor})`;
}

// Balão do período inteiro: cada tópico do período sob o cursor, do maior
// para o menor, com a cor dele, quantos documentos tem, a fatia do período
// e quanto ela subiu ou desceu, em pontos percentuais, sobre o período
// anterior. O clique abre a linha mais próxima do cursor.
export function balaoDoPeriodo(itens, { t, corDe, rotuloDe, clicavel }) {
  const ordenados = [...itens].sort((a, b) => b.n - a.n);
  let html = `<div class="net-tip__kind">${esc(t("seriesTip.period", { periodo: ordenados[0].periodo }))}</div>`;
  html += `<div class="net-tip__counts">${esc(t("seriesTip.periodTotal", { total: ordenados[0].total.toLocaleString(localeUi()) }))}</div>`;
  html += `<div class="net-tip__serie">${ordenados
    .map((alvo) => (
      `<div class="net-tip__serie-linha">` +
        `<span class="net-tip__serie-cor" style="background:${esc(corDe(alvo.topicN))}"></span>` +
        `<span class="net-tip__serie-nome">${esc(rotuloDe(alvo.topicN))}</span>` +
        `<span class="net-tip__serie-n">${esc(alvo.n.toLocaleString(localeUi()))} · ${esc(pctDe(alvo.fatiaPeriodo))}${esc(variacaoDaFatia(alvo))}</span>` +
      `</div>`
    ))
    .join("")}</div>`;
  if (clicavel) html += dica(t, t("seriesTip.openNearest"));
  const el = tipElement("#fff", html);
  el.classList.add("net-tip--claro");
  return el;
}

// O item do período cuja linha passa mais perto do cursor, na vertical.
export function itemMaisProximo(gd, itens, mouse) {
  const fl = gd._fullLayout;
  if (!fl?.yaxis || !fl._size || !mouse) return itens[0] ?? null;
  const topo = gd.getBoundingClientRect().top + fl._size.t;
  let melhor = null;
  for (const alvo of itens) {
    const d = Math.abs(topo + fl.yaxis.d2p(alvo.y) - mouse.y);
    if (!melhor || d < melhor.d) melhor = { alvo, d };
  }
  return melhor?.alvo ?? null;
}

// Meia distância entre duas folhas do dendrograma, em unidades do eixo y
// (o SciPy espaça os ticks de 10 em 10).
const MEIA_FOLHA = 5;
// Quanto do clique dentro da área do gráfico ainda conta como a folha:
// o ponto onde a barra encosta no eixo.
const FOLGA_FOLHA_PX = 8;

// Clique numa folha do dendrograma: no rótulo, na barra ou no ponto em que
// ela encosta no eixo. Os três ficam na margem, onde o Plotly não avisa
// clique (barra é shape, rótulo é tick), então a escuta é do DOM e a
// altura do ponteiro vira a folha mais próxima pelo eixo y. Dentro da área
// do gráfico o gesto segue sendo do Plotly (zoom, balão das junções).
// ``folhas`` são as do payload, com ``tickval``.
export function attachDendrogramLeaves(gd, { folhas, aoClicar }) {
  const folhaSob = (ev) => {
    const fl = gd._fullLayout;
    if (!fl?.yaxis || !fl._size) return null;
    const r = gd.getBoundingClientRect();
    if (ev.clientX - r.left > fl._size.l + FOLGA_FOLHA_PX) return null;
    const y = fl.yaxis.p2d(ev.clientY - r.top - fl._size.t);
    let melhor = null;
    for (const folha of folhas) {
      const d = Math.abs(folha.tickval - y);
      if (d <= MEIA_FOLHA && (!melhor || d < melhor.d)) melhor = { folha, d };
    }
    return melhor?.folha ?? null;
  };
  const onClick = (ev) => {
    const folha = folhaSob(ev);
    if (folha) aoClicar(folha);
  };
  const onMove = (ev) => {
    gd.classList.toggle("dendro-sobre-folha", folhaSob(ev) != null);
  };
  gd.addEventListener("click", onClick, true);
  gd.addEventListener("pointermove", onMove, true);
  return () => {
    gd.removeEventListener("click", onClick, true);
    gd.removeEventListener("pointermove", onMove, true);
    gd.classList.remove("dendro-sobre-folha");
  };
}

// Liga balão e clique a um gráfico. ``alvos[trace][ponto]`` é o que está
// sob o cursor (ou null); ``balao(alvo)`` devolve o elemento do balão (ou
// null); ``aoClicar(alvo)`` abre o que o alvo abre, e devolve false
// quando o alvo não é clicável.
//
// O clique só vale se o ponteiro ficou parado entre apertar e soltar
// (``ARRASTE_MAX_PX``): arrastar para girar ou mover a vista não abre
// nada. No 2D o Plotly dispara ``plotly_click`` depois de soltar, e a
// decisão é imediata. Na cena 3D ele dispara ao APERTAR, antes de
// qualquer arraste; o alvo fica pendente e só abre no soltar. E o balão
// pega o ponto num raio maior do que o clique do Plotly aceita: se há
// balão, o gesto sem arraste abre o alvo dele, para o clique acertar
// sempre que o balão está na tela. As escutas de ponteiro são em captura
// (o canvas do WebGL consome os eventos), e o soltar é ouvido na janela,
// porque o arraste pode terminar fora do gráfico.
//
// O segundo clique de um duplo clique não abre nada. No 2D, o Plotly
// trata o duplo clique no soltar: reenquadra os eixos e, em seguida,
// refaz o hover na posição do cursor e emite ``plotly_click`` com o ponto
// que a vista nova pôs ali. Sem esse filtro, voltar à vista geral abria
// o modal de um ponto qualquer. O duplo clique é reconhecido pela regra
// do Plotly: aperto até ``doubleClickDelay`` depois do anterior.
//
// Nos planos com rótulos de palavras, o texto vale pelo ponto: sobre ele, o
// balão e o clique são os do item do rótulo (``gd.__rotuloSob``, de
// src/charts/rotulos_na_tela.js), e não os do marcador que o Plotly acharia
// ali perto. Fora dos rótulos vale o hover do Plotly.
//
// ``agrupar`` serve ao ``hovermode: "x"``, em que o Plotly avisa todos os
// pontos do mesmo x de uma vez: o alvo vira a lista deles. ``aoClicar``
// recebe também a última posição do cursor, para quem precisa escolher
// um item da lista.
//
// Enquanto o balão de um alvo que abre algo (``clicavel(alvo)``) está na
// tela, o gráfico leva a classe ``plot-sobre-alvo``, que troca o cursor
// pela mão de clique (``styles.css``). A mão segue o balão, e não o
// clique do Plotly, porque é o alvo do balão que o clique abre.
export function attachPlotPoints(gd, { alvos, balao, aoClicar, agrupar = false, clicavel = () => true }) {
  const tip = document.createElement("div");
  tip.className = "plot-tip";
  tip.hidden = true;
  document.body.appendChild(tip);

  let mouse = { x: 0, y: 0 };
  let inicio = null;
  let arrastou = false;
  let pendente = null;
  let sobHover = null;
  let sobRotulo = null;
  let abriu = false;
  let ultimoAperto = -Infinity;
  let segundoClique = false;

  const alvoDe = (ev) => {
    if (agrupar) {
      const itens = (ev?.points || [])
        .map((p) => alvos?.[p.curveNumber]?.[p.pointNumber])
        .filter(Boolean);
      return itens.length ? itens : null;
    }
    const p = ev?.points?.[0];
    if (!p) return null;
    return alvos?.[p.curveNumber]?.[p.pointNumber] ?? null;
  };
  const posicionar = () => {
    const r = tip.getBoundingClientRect();
    let x = mouse.x + 16;
    let y = mouse.y + 16;
    if (x + r.width > window.innerWidth - 8) x = Math.max(8, mouse.x - r.width - 16);
    if (y + r.height > window.innerHeight - 8) y = Math.max(8, window.innerHeight - r.height - 8);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  const esconder = () => {
    tip.hidden = true;
    tip.replaceChildren();
    gd.classList.remove("plot-sobre-alvo");
  };
  // O modal que o clique abre cobre o gráfico, e o Plotly não chega a
  // avisar o fim do hover: o balão sai junto com o clique.
  const abrir = (alvo) => {
    if (abriu || alvo == null) return;
    abriu = true;
    esconder();
    aoClicar(alvo, mouse);
  };

  // Balão do que está sob o ponteiro: o rótulo primeiro, depois o ponto.
  const mostrar = () => {
    const alvo = sobRotulo ?? sobHover;
    const el = alvo && !(inicio && arrastou) ? balao(alvo) : null;
    if (!el) {
      esconder();
      return;
    }
    tip.replaceChildren(el);
    tip.hidden = false;
    posicionar();
    gd.classList.toggle("plot-sobre-alvo", Boolean(clicavel(alvo)));
  };
  const lerRotulo = (ev) => {
    const novo = ev.target?.closest?.(".modebar") ? null : gd.__rotuloSob?.(ev.clientX, ev.clientY) ?? null;
    if (novo === sobRotulo) return;
    sobRotulo = novo;
    mostrar();
  };

  const onDown = (ev) => {
    segundoClique = ev.timeStamp - ultimoAperto < (gd._context?.doubleClickDelay ?? 300);
    ultimoAperto = ev.timeStamp;
    inicio = { x: ev.clientX, y: ev.clientY };
    arrastou = false;
    pendente = null;
    abriu = false;
    lerRotulo(ev);
  };
  const verArraste = (ev) => {
    if (!inicio || arrastou) return;
    arrastou = Math.hypot(ev.clientX - inicio.x, ev.clientY - inicio.y) > ARRASTE_MAX_PX;
    if (arrastou) esconder();
  };
  const onMove = (ev) => {
    mouse = { x: ev.clientX, y: ev.clientY };
    if (!inicio) lerRotulo(ev);
    if (!tip.hidden) posicionar();
    verArraste(ev);
  };
  const onUp = () => {
    if (inicio && !arrastou && !segundoClique) abrir(sobRotulo ?? pendente ?? sobHover);
    inicio = null;
    pendente = null;
  };
  const onClick = (ev) => {
    if (arrastou || segundoClique) return;
    const alvo = sobRotulo ?? alvoDe(ev);
    if (alvo == null) return;
    if (inicio) pendente = alvo;
    else abrir(alvo);
  };
  const onHover = (ev) => {
    sobHover = alvoDe(ev);
    if (!sobRotulo) mostrar();
  };
  const onUnhover = () => {
    sobHover = null;
    if (!sobRotulo) esconder();
  };
  // Ao apertar no 2D, o Plotly cobre a tela com a capa do arraste: o ponteiro
  // "sai" do gráfico e só a janela vê os movimentos. O rótulo apertado fica.
  const onLeave = () => {
    if (!inicio) sobRotulo = null;
    esconder();
  };
  // O balão mora no ``body``, fora do gráfico. Quando o gráfico some sob o
  // cursor (troca de aba ou de etapa, que só o escondem), nenhum
  // ``pointerleave`` chega, e o balão ficava por cima da tela seguinte.
  // Qualquer movimento fora do gráfico, o gráfico sair de vista (troca
  // pelo teclado, sem mexer o mouse) ou a janela perder o foco o tira.
  // O arraste é medido aqui também sobre o gráfico: o Ctrl + arrastar do 3D
  // (src/charts/gestos_plotly.js) retém os movimentos na janela, e sem essa
  // medida o soltar contava como clique e abria o ponto sob o cursor.
  const onMoveFora = (ev) => {
    verArraste(ev);
    if (gd.contains(ev.target)) return;
    if (tip.hidden) return;
    sobHover = null;
    if (!inicio) sobRotulo = null;
    esconder();
  };
  const onBlur = () => {
    sobHover = null;
    sobRotulo = null;
    esconder();
  };

  gd.addEventListener("pointerdown", onDown, true);
  gd.addEventListener("pointermove", onMove, true);
  gd.addEventListener("pointerleave", onLeave);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointermove", onMoveFora, true);
  window.addEventListener("blur", onBlur);
  const observador = typeof IntersectionObserver === "undefined"
    ? null
    : new IntersectionObserver(([entrada]) => { if (!entrada.isIntersecting) onBlur(); });
  observador?.observe(gd);
  gd.on("plotly_click", onClick);
  gd.on("plotly_hover", onHover);
  gd.on("plotly_unhover", onUnhover);
  return () => {
    gd.removeEventListener("pointerdown", onDown, true);
    gd.removeEventListener("pointermove", onMove, true);
    gd.removeEventListener("pointerleave", onLeave);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointermove", onMoveFora, true);
    window.removeEventListener("blur", onBlur);
    observador?.disconnect();
    try {
      gd.removeListener("plotly_click", onClick);
      gd.removeListener("plotly_hover", onHover);
      gd.removeListener("plotly_unhover", onUnhover);
    } catch (_) {
      // gráfico já purgado pelo Plotly
    }
    tip.remove();
    gd.classList.remove("plot-sobre-alvo");
  };
}
