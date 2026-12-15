// viz.jsx — componentes de visualização usados pela Etapa 07
// (Resultados) e compartilhados com a Etapa 06 (Refinamento, que
// renderiza o Dendrogram).
//
// Cada componente é um renderizador SVG/HTML/Plotly autocontido que recebe
// uma prop ``backend`` (api + project), busca seus dados no mount e desenha
// o resultado. Sem state compartilhado entre eles — coexistem em um só
// arquivo porque tratam de preocupações irmãs.
//
// As três redes vis.js moraram aqui até crescerem para ~3000 linhas com
// peças em comum; hoje vivem em ``network/``, que a Etapa 07 importa em
// paralelo a este módulo.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { decimal, localeUi, percentual } from "./i18n/index.js";
import { useMetadataLabel } from "./metadata_mask.jsx";
import { VocabularyCoverage, useVocabularyLabel } from "./vocabulary_mask.jsx";
import { MarcaDeForma, Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA, SectionSwitch } from "./orchestration/primitives.jsx";
import { TOPIC_PALETTE } from "./orchestration/wizard_ui.jsx";
import { TOPICO_OUTLIER, indiceDeTopicos, numeroDeExibicao, numeroFormatado } from "./topicos.js";
import { agrupar, distanciaMaxima, distanciaMinima, folhasPorNo, inicioDoEixo } from "./dendrograma_corte.js";
import { buildAfcFigure } from "./charts/afc.js";
import { buildDendrogramFigure } from "./charts/dendrogram.js";
import { buildTimeSeriesFigure } from "./charts/time_series.js";
import { buildSemanticMapFigure } from "./charts/semantic_map.js";
import { buildWordMapFigure } from "./charts/word_map.js";
import { FOLGAS_ROTULO, FOLGA_ROTULO_PADRAO, LIMITE_VISIVEIS_PADRAO } from "./charts/rotulos.js";
import { ligarRotulos } from "./charts/rotulos_na_tela.js";
import { nomeDeArquivo } from "./exports/arquivos.js";
import { MenuDeDocumentos } from "./exports/documentos.jsx";
import { FORMATOS_DE_DADOS, FORMATOS_DE_TABELA, MenuDeDownload } from "./exports/menu_de_download.jsx";
import { baixarTabelas, recorteDoTopico, rotuloDoExport, tabela } from "./exports/tabelas.js";
import { importarPlotly } from "./charts/plotly_emoji.js";
import { ligarLegenda } from "./charts/legenda_exibir.js";
import { esconderCaixasDoPlotly, ligarCaixas } from "./charts/caixas_na_tela.js";
import { ligarGestosPlotly } from "./charts/gestos_plotly.js";
import { MAX_ROTULO_NO_DENDROGRAMA, cortarRotulo } from "./charts/legend.js";
import {
  DocumentTextModal,
  MetadataTextsModal,
  PreFusionTopicModal,
  TimeSeriesPointModal,
  TopicTextsModal,
  WordTextsModal,
} from "./network/index.js";
import {
  attachDendrogramLeaves,
  attachPlotPoints,
  balaoDoDocumento,
  balaoDoMetadado,
  balaoDoPeriodo,
  balaoDoPontoDaSerie,
  balaoDoTermo,
  balaoDoTopico,
  itemMaisProximo,
} from "./plot_tips.js";
import { AC, MAPA, calculoDoPlano } from "./planos_estado.js";
import { limparComEsc } from "./shortcuts.js";
import { TextsPanel } from "./texts_panel.jsx";
import { WordNeighborsModal } from "./word_neighbors.jsx";
import { NuvemCanvas } from "./nuvem_canvas.jsx";

// Reajusta à largura do painel os gráficos visíveis que acompanham o
// painel (``autosize``), mantendo a altura do layout. É o que o
// ``responsive`` do Plotly faria, menos um detalhe: o ``Plots.resize`` dele
// APAGA ``layout.height`` antes do autosize, e a altura passa a ser a que a
// div tiver no momento. Ao arrastar um divisor só a largura saía certa, e o
// gráfico precisava ser reaberto. Escuta o ``resize`` da janela, que os
// divisores (``split.jsx``) também disparam ao soltar. A largura vai
// medida, junto com o ``autosize``: um ``relayout`` com ``autosize`` e
// ``height`` refaz só a altura e deixa a largura da primeira montagem
// (testado no Plotly 2.35), e um com ``width`` sem ``autosize`` desliga o
// ``autosize`` e tira o gráfico do próximo reajuste.
function resizeVisiblePlots() {
  importarPlotly().then((Plotly) => {
    document.querySelectorAll(".js-plotly-plot").forEach((gd) => {
      if (!gd.layout?.autosize || gd.offsetParent === null) return;
      const width = Math.floor(gd.clientWidth);
      if (!width) return;
      const height = gd.dataset.fillHeight === "1" ? fillHeight(gd) : null;
      Plotly.relayout(gd, height ? { autosize: true, width, height } : { autosize: true, width }).catch(() => {});
    });
  });
}

const PLOT_FILL_MIN_HEIGHT = 360;

// Áreas de visualização que o gráfico preenche: a da Etapa 08 e a do mapa
// semântico da Etapa 05.
const AREAS_DE_GRAFICO = ".r7-viz, .embed-wordmap-canvas";

// Altura livre para o gráfico até o fim da área de visualização,
// descontados o respiro de baixo e o que vem depois do gráfico no mesmo
// contêiner (a linha de cobertura do vocabulário, por exemplo). Os
// gráficos com a altura do menu ⚙ em automático (marcados com
// ``data-fill-height``) a usam no lugar da altura fixa do construtor; o
// dendrograma não, porque a altura dele cresce com o número de tópicos.
// ``null`` fora de uma área ou com ela oculta: vale o padrão. A conta
// parte do topo do contêiner do gráfico, não do gráfico: na primeira
// medição o aviso "calculando…" ainda está acima dele e some logo depois,
// e a altura sairia curta exatamente por essa faixa.
function fillHeight(gd) {
  const area = gd?.closest(AREAS_DE_GRAFICO);
  if (!area || area.offsetParent === null) return null;
  observarArea(area);
  const pai = gd.parentElement || gd;
  const depois = Array.from(pai.children)
    .filter((el) => el !== gd && gd.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
    .reduce((soma, el) => soma + el.offsetHeight, 0);
  const free = area.getBoundingClientRect().bottom - pai.getBoundingClientRect().top - depois - 16;
  return Math.max(PLOT_FILL_MIN_HEIGHT, Math.floor(free));
}

let plotResizeTimer = null;
let observadorDeAreas = null;
const areasObservadas = new WeakSet();

// Reajusta os gráficos quando uma área muda de tamanho sem a janela
// mudar (painel lateral recolhido, cabeçalho que cresce). As áreas têm
// altura dada pelo layout, não pelo gráfico, então o reajuste não volta
// a disparar o observador.
function observarArea(area) {
  if (typeof ResizeObserver === "undefined" || areasObservadas.has(area)) return;
  observadorDeAreas ??= new ResizeObserver((entradas) => {
    entradas.forEach((e) => { if (!e.target.isConnected) observadorDeAreas.unobserve(e.target); });
    clearTimeout(plotResizeTimer);
    plotResizeTimer = setTimeout(resizeVisiblePlots, 100);
  });
  areasObservadas.add(area);
  observadorDeAreas.observe(area);
}
if (typeof window !== "undefined") {
  window.addEventListener("resize", () => {
    clearTimeout(plotResizeTimer);
    plotResizeTimer = setTimeout(resizeVisiblePlots, 100);
  });
}

// Traduz as dimensões escolhidas no menu ⚙ de um gráfico no par
// layout/config que ``Plotly.react`` espera. Largura ``null`` = o gráfico
// acompanha o painel (``autosize``, reajustado por ``resizeVisiblePlots``
// no lugar do ``responsive`` do Plotly); altura ``null`` = fica a que o
// backend calculou, que o ``autosize`` não toca justamente por vir
// escrita no layout.
//
// Sem a barra do Plotly: a imagem sai
// pelo ícone de download do cabeçalho da vista, e o resto da barra já tem
// gesto (roda = zoom, Ctrl+arrastar = zoom por área, arrastar e botão
// direito = mover, duplo clique = enquadramento inicial).
//
// Arrastar move a vista em todos os gráficos 2D: sem ``dragmode`` na
// figura, vale "pan" (o padrão do Plotly seria o zoom). No 3D o modo é o
// da cena, e um ``dragmode`` no topo do layout vazaria para ela.
function plotlyView(json, { width, height, scrollZoom = true }) {
  const responsive = width == null;
  return {
    layout: {
      ...(json.layout?.scene ? {} : { dragmode: "pan" }),
      ...json.layout,
      autosize: responsive,
      width: width ?? undefined,
      ...(height == null ? {} : { height }),
    },
    config: {
      responsive: false,
      displayModeBar: false,
      displaylogo: false,
      scrollZoom,
    },
  };
}

/* ============== TopicDetailLive — busca lazy de /results/topic/{n} ============== */
function TopicDetailLive({ topicN, onSelect, backend, availableTopics }) {
  const { t } = useTranslation("viz");
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(null);

  React.useEffect(() => {
    if (topicN == null) return undefined;
    let cancelled = false;
    setLoading(true);
    setErr(null);
    backend.api
      .getTopicDetail(backend.project.id, topicN)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((e) => {
        if (!cancelled) setErr(e.message || String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [topicN, backend.project.id]);

  if (loading) {
    return (
      <div className="nota-painel">
        {t("topicDetail.loading", { n: numeroDeExibicao(topicN) })}
      </div>
    );
  }
  if (err) {
    return (
      <div className="status-note status-note--error mono">
        ⚠ {err}
      </div>
    );
  }
  if (!detail) return null;

  const idx = availableTopics.findIndex((tp) => tp.n === topicN);
  const color = TOPIC_PALETTE[(idx >= 0 ? idx : 0) % TOPIC_PALETTE.length];

  const bars = {
    "TF-IDF": detail.words_tfidf,
    [t("common:terms.frequency")]: detail.words_freq,
    [t("topicDetail.chi2VsCorpus")]: detail.words_chi2,
  };
  const maxByGroup = Object.fromEntries(
    Object.entries(bars).map(([k, rows]) => [k, Math.max(0.0001, ...(rows || []).map((r) => r[1] || 0))]),
  );

  return (
    <div style={{padding:"6px 4px"}}>
      <div style={{display:"flex",gap:12,alignItems:"baseline",marginBottom:16, flexWrap:"wrap"}}>
        <div style={{fontSize:20, fontFamily:"var(--titulo)", fontWeight:"var(--peso-rotulo-topico)"}}>
          <span style={{color, fontFamily:"var(--mono)", fontWeight:700, fontSize:16, marginRight:10}}>{numeroFormatado(detail.n)}</span>
          {detail.label}
        </div>
        <div style={{fontFamily:"var(--mono)", fontSize:11, color:"var(--ink-3)"}}>
          {percentual(detail.share_pct, 100)}% · {detail.coherence != null ? `${t("topicDetail.coherence", { value: decimal(detail.coherence) })} · ` : ""}{t("topicDetail.documentsCount", { n: detail.n_documents })}
        </div>
        <div style={{marginLeft:"auto", display:"flex", gap:6, flexWrap:"wrap"}}>
          {availableTopics.map((tp, i) => {
            const c = TOPIC_PALETTE[i % TOPIC_PALETTE.length];
            return (
              <button key={tp.n}
                onClick={() => onSelect && onSelect(tp.n)}
                style={{
                  width:22, height:22,
                  background: tp.n === topicN ? c : "white",
                  color: tp.n === topicN ? "white" : c,
                  border: `1.5px solid ${c}`,
                  fontFamily:"var(--mono)", fontSize:10, fontWeight:700,
                  cursor:"pointer"
                }}>{numeroDeExibicao(tp.n)}</button>
            );
          })}
        </div>
      </div>

      <div style={{display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:16, marginBottom:18}}>
        {Object.entries(bars).map(([title, rows]) => (
          <div key={title}>
            <div style={{fontFamily:"var(--mono)",fontSize:10,textTransform:"uppercase",color:"var(--ink-3)",letterSpacing:"0.08em",marginBottom:8}}>{title}</div>
            {(rows || []).slice(0, 7).map(([w, v], i) => (
              <div key={i} style={{display:"grid",gridTemplateColumns:"100px 1fr",gap:8,alignItems:"center",marginBottom:3,fontSize:11}}>
                <div style={{fontFamily:"var(--sans)",color:"var(--ink)",textAlign:"right"}}>{w}</div>
                <div style={{height:10,background:"var(--surface-alt)",position:"relative"}}>
                  <div style={{position:"absolute",left:0,top:0,bottom:0,width:`${(v/maxByGroup[title])*100}%`,background:color, opacity:0.85}}></div>
                </div>
              </div>
            ))}
            {(!rows || rows.length === 0) && (
              <div className="meta-mono" style={{color:"var(--ink-4)",fontStyle:"italic"}}>·</div>
            )}
          </div>
        ))}
      </div>

      {detail.examples && detail.examples.length > 0 && (
        <div>
          <div style={{fontFamily:"var(--mono)",fontSize:10,textTransform:"uppercase",color:"var(--ink-3)",letterSpacing:"0.08em",marginBottom:8}}>
            {t("topicDetail.exampleDocs")} &nbsp;·&nbsp; <span style={{color:"var(--ink-4)"}}>{t("topicDetail.closestToCentroid")}</span>
          </div>
          {detail.examples.map((d, i) => (
            <div key={i} style={{padding:"10px 0",borderBottom:"1px dotted var(--line)"}}>
              <div className="meta-mono" style={{display:"flex",gap:10,alignItems:"baseline",marginBottom:4}}>
                <span style={{color, fontWeight:700}}>{Number(d.doc_id) + 1}</span>
                <span>{t("topicDetail.sim", { value: decimal(d.similarity) })}</span>
              </div>
              <div style={{
                fontFamily:"var(--serif)",fontSize:12.5,lineHeight:1.55,color:"var(--ink-2)",
                maxHeight: 92, overflow: "hidden", position: "relative",
                maskImage: "linear-gradient(180deg, #000 65%, transparent 100%)",
                WebkitMaskImage: "linear-gradient(180deg, #000 65%, transparent 100%)",
              }}>
                {d.text}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


/* ============== VIZ: Dendrograma horizontal (fusão da Etapa 07) ============== */

// Esboço em SVG do modelo atual, usado pela aba Fusão para escolher o
// corte. O dendrograma "de verdade" (Etapa 08, pré e pós-fusão) é o Plotly
// em ``PlotlyDendrogram``. A tag de cada folha usa a cor de
// ``TOPIC_PALETTE``, a mesma das grades de rótulo.
//
// Largura de um texto em px, medida num canvas com a fonte resolvida da
// variável CSS (``--sans``/``--mono``) que o SVG usa.
let _ctxMedida = null;
function larguraDoTexto(texto, varFonte, tamanho, peso = 400) {
  if (!_ctxMedida) _ctxMedida = document.createElement("canvas").getContext("2d");
  const familia = getComputedStyle(document.documentElement).getPropertyValue(varFonte).trim() || "sans-serif";
  _ctxMedida.font = `${peso} ${tamanho}px ${familia}`;
  return _ctxMedida.measureText(texto).width;
}

// Corta cada rótulo no teto de caracteres dos dendrogramas e, se ainda
// não couber no teto da coluna, com "…" na largura; devolve a largura da
// coluna (até a borda direita do %), justa ao mais longo.
function layoutDosRotulos(leaves, teto) {
  const larguraPct = larguraDoTexto("100,0%", "--mono", 9.5);
  const inicio = 20;
  const vao = 14;
  const textos = [];
  let fimMaisLongo = 0;
  leaves.forEach((lf, i) => {
    const tag = larguraDoTexto(numeroFormatado(lf.n), "--mono", 10.5, 700) + 6;
    const cabe = teto - inicio - tag - vao - larguraPct - 10;
    const inteiro = cortarRotulo(lf.label, MAX_ROTULO_NO_DENDROGRAMA);
    let texto = inteiro;
    if (larguraDoTexto(texto, "--sans", 10.5) > cabe) {
      let lo = 0;
      let hi = texto.length;
      while (lo < hi) {
        const meio = Math.ceil((lo + hi) / 2);
        if (larguraDoTexto(inteiro.slice(0, meio).trimEnd() + "…", "--sans", 10.5) <= cabe) lo = meio;
        else hi = meio - 1;
      }
      texto = inteiro.slice(0, lo).trimEnd() + "…";
    }
    textos[i] = texto;
    fimMaisLongo = Math.max(fimMaisLongo, inicio + tag + larguraDoTexto(texto, "--sans", 10.5));
  });
  return { textos, labelW: Math.ceil(fimMaisLongo + vao + larguraPct + 10) };
}

// Dendrograma horizontal da aba Fusão. É controlado: os dados vêm de fora
// (a aba também precisa deles para os campos e a lista de grupos) e o
// corte é uma distância. Com ``onCut``, clicar ou arrastar em qualquer
// ponto da área da árvore move o corte para a distância daquele x.
// O SVG é desenhado na largura medida do contêiner, em px de CSS, sem
// ``viewBox`` esticado: assim fontes e linhas seguem a escala da interface
// em vez de encolher junto com a coluna.
function Dendrogram({ data, availableTopics, cut = null, onCut }) {
  const { t } = useTranslation("viz");
  const svgRef = React.useRef(null);
  const caixaRef = React.useRef(null);
  const arrastando = React.useRef(false);
  const [largura, setLargura] = React.useState(0);

  React.useLayoutEffect(() => {
    const el = caixaRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const medir = () => setLargura(Math.floor(el.clientWidth));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [Boolean(data?.leaves?.length)]);

  // Remede quando as webfonts terminam de carregar: antes disso o canvas
  // mede com a fonte de reserva.
  const [, setFontesProntas] = React.useState(false);
  React.useEffect(() => {
    let vivo = true;
    document.fonts?.ready?.then(() => vivo && setFontesProntas(true));
    return () => {
      vivo = false;
    };
  }, []);

  if (!data) {
    return <div className="nota-painel">{t("dendrogram.computing")}</div>;
  }
  const leaves = data.leaves || [];
  const joins = data.joins || [];
  // Árvore da CHD: a distância é o degrau da divisão (1ª no topo), e o eixo
  // e o corte contam divisões.
  const chd = data.method === "chd";
  if (!leaves.length) {
    return <div className="nota-painel">{t("dendrogram.noTopics")}</div>;
  }

  // Ordem das folhas (a do nó raiz, para a árvore não ter ramos cruzados)
  // e a altura de cada nó: o layout padrão de "dendrograma horizontal".
  const nLeaves = leaves.length;
  const nos = folhasPorNo(data);
  const leafOrder = nos[nLeaves + joins.length - 1] || [0];

  // Dimensões do layout — compacto: uma legenda de uma linha no topo
  // (sem título grande redundante com a aba que o envolve) e linhas de
  // folha baixas, para caber mais tópicos por rolagem de tela.
  // A coluna de rótulos tem no máximo metade da largura (no mínimo 200
  // px), o que cabe os 70 caracteres do teto numa tela larga; o % fica
  // logo depois do rótulo mais longo, medido na fonte real. Todo o resto
  // vai para a árvore.
  const W = Math.max(largura || 800, 240);
  const rowH = 24;
  const topPad = 26;
  const bottomPad = 28;
  const tetoDoRotulo = Math.max(200, W * 0.5);
  const { textos: rotulos, labelW } = layoutDosRotulos(leaves, tetoDoRotulo);
  const chartX = labelW + 20;
  const chartW = W - chartX - 8;
  const totalH = topPad + leafOrder.length * rowH + bottomPad;

  const yOfDisplayPos = (pos) => topPad + pos * rowH + rowH / 2;
  const displayPosByLeaf = new Map();
  leafOrder.forEach((leafIdx, displayPos) => displayPosByLeaf.set(leafIdx, displayPos));

  // Posição X a partir da distância. A árvore de similaridade começa um
  // pouco antes da 1ª junção (``inicioDoEixo``); a da CHD, em degraus, no 0.
  const maxDistance = distanciaMaxima(data);
  const inicio = chd ? 0 : inicioDoEixo(distanciaMinima(data));
  const faixa = maxDistance - inicio || 1;
  const xOfDistance = (d) => chartX + 20 + ((d - inicio) / faixa) * (chartW - 40);

  const clusterY = new Array(nLeaves + joins.length);
  for (let i = 0; i < nLeaves; i++) clusterY[i] = yOfDisplayPos(displayPosByLeaf.get(i));
  joins.forEach((j, idx) => {
    clusterY[nLeaves + idx] = (clusterY[j.a] + clusterY[j.b]) / 2;
  });

  const colorByTopic = {};
  (availableTopics || []).forEach((tp, i) => {
    colorByTopic[tp.n] = TOPIC_PALETTE[i % TOPIC_PALETTE.length];
  });

  // As junções abaixo do corte ganham a cor que o grupo terá depois da
  // fusão (a da posição dele na lista final, por tamanho); as de cima
  // ficam neutras. O tópico que não se funde ganha a mesma cor no trecho
  // da folha até o corte, em vez de ficar cinza.
  const corta = typeof cut === "number" && cut > 0;
  const { grupoDaFolha, grupoDaJuncao, posicaoFinal, n: resultingNTopics } = agrupar(data, corta ? cut : null);
  const corDoGrupo = (g) => TOPIC_PALETTE[posicaoFinal.get(g) % TOPIC_PALETTE.length];
  const cutX = corta ? Math.max(chartX + 20, Math.min(xOfDistance(cut), chartX + chartW)) : null;
  const cutOffChart = corta && cut > maxDistance;
  const axisY = topPad + leafOrder.length * rowH + 8;

  // Distância sob o ponteiro, na escala do eixo, com duas casas: é o
  // valor que o campo da aba mostra, e mais casas que isso é ruído.
  const distanciaDoPonteiro = (e) => {
    const svg = svgRef.current;
    if (!svg || !svg.getScreenCTM) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const d = inicio + ((p.x - chartX - 20) / (chartW - 40)) * faixa;
    return Math.round(Math.max(0, Math.min(d, maxDistance * 1.05)) * 100) / 100;
  };
  const mover = (e) => {
    const d = distanciaDoPonteiro(e);
    if (d != null) onCut(d);
  };

  // O rótulo do corte vira para a esquerda da linha quando ela está na
  // metade direita da árvore; antes, perto da raiz, ele saía cortado.
  const corteAEsquerda = cutX !== null && cutX > chartX + chartW / 2;

  return (
    <div ref={caixaRef}>
    <svg ref={svgRef} data-exportar width={W} height={totalH} viewBox={`0 0 ${W} ${totalH}`} style={{display: "block", maxWidth: "100%"}}>
      <text x={20} y={16} fontFamily="var(--mono)" fontSize="10" fill="var(--ink-3)">
        {chd
          ? t("dendrogram.legendChd", { n: leaves.length, count: maxDistance })
          : t("dendrogram.legend", { n: leaves.length, max: decimal(maxDistance) })}
        {corta && (
          <tspan fill="var(--accent)">{t("dendrogram.afterFusion", { count: resultingNTopics })}</tspan>
        )}
      </text>

      {leafOrder.map((leafIdx, displayPos) => {
        const lf = leaves[leafIdx];
        const y = yOfDisplayPos(displayPos);
        const tagColor = colorByTopic[lf.n] || "var(--ink-3)";
        const label = rotulos[leafIdx];
        return (
          <g key={lf.n}>
            <text x={20} y={y + 4} fontFamily="var(--sans)" fontSize="10.5" fill="var(--ink-2)">
              <tspan fontFamily="var(--mono)" fontWeight="700" fill={tagColor}>{numeroFormatado(lf.n)}</tspan>
              <tspan dx="6">{label}</tspan>
            </text>
            <text x={labelW - 10} y={y + 4} textAnchor="end" fontFamily="var(--mono)" fontSize="9.5" fill="var(--ink-4)">
              {percentual(lf.share_pct, 100)}%
            </text>
            <line
              x1={chartX}
              y1={y}
              x2={chartX + 20}
              y2={y}
              stroke={corta ? corDoGrupo(grupoDaFolha[leafIdx]) : "var(--line-strong)"}
              strokeWidth={corta ? 1.6 : 1}
            />
          </g>
        );
      })}

      <g fill="none">
        {joins.map((j, idx) => {
          const x = xOfDistance(j.distance);
          const yA = clusterY[j.a];
          const yB = clusterY[j.b];
          const cid = grupoDaJuncao[idx];
          const leafStart = cid != null ? chartX : chartX + 20;
          const xStartA = j.a < nLeaves ? leafStart : xOfDistance(joins[j.a - nLeaves].distance);
          const xStartB = j.b < nLeaves ? leafStart : xOfDistance(joins[j.b - nLeaves].distance);
          const stroke = cid != null ? corDoGrupo(cid) : "var(--ink-3)";
          const sw = cid != null ? 1.6 : 1;
          return (
            <g key={idx} stroke={stroke} strokeWidth={sw}>
              <line x1={xStartA} y1={yA} x2={x} y2={yA} />
              <line x1={xStartB} y1={yB} x2={x} y2={yB} />
              <line x1={x} y1={yA} x2={x} y2={yB} />
            </g>
          );
        })}
      </g>

      {cutX !== null && (
        <g>
          <line
            x1={cutX}
            y1={topPad - 8}
            x2={cutX}
            y2={axisY}
            stroke="var(--accent)"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
          <text
            x={corteAEsquerda ? cutX - 4 : cutX + 4}
            y={topPad - 1}
            textAnchor={corteAEsquerda ? "end" : "start"}
            fontFamily="var(--mono)"
            fontSize="9.5"
            fill="var(--accent)"
          >
            {chd
              ? t("dendrogram.cutChd", { count: Math.max(0, maxDistance - Math.floor(cut)) })
              : t("dendrogram.cut", { value: decimal(cut) })}
            {cutOffChart ? t("dendrogram.beyondMax") : ""}
          </text>
        </g>
      )}

      <line x1={chartX + 20} y1={axisY} x2={chartX + chartW} y2={axisY} stroke="var(--line-strong)" strokeWidth="1"/>
      {(chd ? Array.from({ length: maxDistance + 1 }, (_, k) => k / (maxDistance || 1)) : [0, 0.25, 0.5, 0.75, 1.0]).map((fr) => (
        <g key={fr}>
          <line x1={chartX + 20 + fr * (chartW - 40)} y1={axisY} x2={chartX + 20 + fr * (chartW - 40)} y2={axisY + 3} stroke="var(--line-strong)"/>
          <text x={chartX + 20 + fr * (chartW - 40)} y={axisY + 13} textAnchor="middle" fontFamily="var(--mono)" fontSize="9" fill="var(--ink-4)">
            {chd ? Math.round(fr * maxDistance) : decimal(inicio + fr * faixa)}
          </text>
        </g>
      ))}

      {/* Área de arraste: a árvore inteira e o eixo. Fica por cima de
          tudo, transparente, e só existe quando o corte é editável. */}
      {onCut && (
        <rect
          x={chartX}
          y={topPad - 12}
          width={chartW}
          height={axisY - topPad + 30}
          fill="transparent"
          style={{ cursor: "col-resize", touchAction: "none" }}
          onPointerDown={(e) => {
            arrastando.current = true;
            if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId);
            mover(e);
          }}
          onPointerMove={(e) => arrastando.current && mover(e)}
          onPointerUp={() => {
            arrastando.current = false;
          }}
          onPointerCancel={() => {
            arrastando.current = false;
          }}
        />
      )}
    </svg>
    </div>
  );
}


/* ============== VIZ: UMAP 2D (dados reais) ============== */
function UmapViz({ backend, availableTopics }) {
  const { t } = useTranslation("viz");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  React.useEffect(() => {
    if (!backend || !backend.project || !backend.project.id) return undefined;
    let cancelled = false;
    backend.api
      .getUmap(backend.project.id, 800)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message || String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [backend && backend.project && backend.project.id]);

  if (error) {
    return (
      <div className="status-note status-note--error mono">
        ⚠ {error}
      </div>
    );
  }
  if (!data) {
    return <div className="nota-painel">{t("umap.computingFirstTime")}</div>;
  }

  const W = 780;
  const H = 420;
  const PAD = 50;
  const docs = data.documents || [];
  const cents = data.topic_centroids || [];
  const allPoints = [...docs, ...cents];
  if (!allPoints.length) {
    return <div className="nota-painel">{t("umap.noPoints")}</div>;
  }
  const xs = allPoints.map((p) => p.x);
  const ys = allPoints.map((p) => p.y);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const xRange = (xMax - xMin) || 1;
  const yRange = (yMax - yMin) || 1;
  const scaleX = (x) => PAD + ((x - xMin) / xRange) * (W - 2 * PAD);
  // Inverte Y para que UMAP-y positivo aponte para cima.
  const scaleY = (y) => H - PAD - ((y - yMin) / yRange) * (H - 2 * PAD);

  // Casa id de tópico → índice da paleta usando a ordem de availableTopics.
  const colorByTopic = {};
  (availableTopics || []).forEach((tp, i) => {
    colorByTopic[tp.n] = TOPIC_PALETTE[i % TOPIC_PALETTE.length];
  });
  const outlierColor = "#bdb6ad";

  return (
    <svg viewBox={`0 0 ${W} ${H + 30}`} style={{width:"100%",height:"100%"}}>
      <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke="var(--line-strong)" />
      <line x1={PAD} y1={PAD} x2={PAD} y2={H - PAD} stroke="var(--line-strong)" />
      <text x={W - PAD} y={H - PAD + 14} textAnchor="end" fontFamily="var(--mono)" fontSize="9" fill="var(--ink-3)">D1</text>
      <text x={PAD - 6} y={PAD + 4} textAnchor="end" fontFamily="var(--mono)" fontSize="9" fill="var(--ink-3)">D2</text>

      {docs.map((p, i) => (
        <circle
          key={`d${i}`}
          cx={scaleX(p.x)}
          cy={scaleY(p.y)}
          r="2.2"
          fill={colorByTopic[p.topic] || outlierColor}
          opacity="0.65"
        >
          <title>{p.preview}</title>
        </circle>
      ))}

      {cents.map((c, i) => {
        const color = colorByTopic[c.n] || TOPIC_PALETTE[i % TOPIC_PALETTE.length];
        return (
          <g key={`c${c.n}`}>
            <text x={scaleX(c.x)} y={scaleY(c.y) + 4} textAnchor="middle"
              fontFamily="var(--sans)" fontSize="11" fontWeight="700" fill="white"
              stroke={color} strokeWidth="3" paintOrder="stroke">{numeroDeExibicao(c.n)}</text>
          </g>
        );
      })}

      <text x={W / 2} y={20} textAnchor="middle" fontFamily="var(--sans)" fontSize="13" fontWeight="600" fill="var(--ink)">{t("umap.title")}</text>
      <text x={W / 2} y={34} textAnchor="middle" fontFamily="var(--mono)" fontSize="10" fill="var(--ink-3)">
        {t("umap.documentsCount", { n: data.n_total_documents.toLocaleString(localeUi()) })
          + (data.sampled ? t("umap.sampleSuffix", { n: docs.length }) : "")
          + "· " + t("umap.topicsCount", { n: cents.length })}
      </text>
    </svg>
  );
}


/* ============== VIZ: Série temporal (Plotly) ==============
   Frequência de tópico (absoluta ou relativa) por bin de tempo. A coluna
   de data, o toggle de frequência e o do balão vêm prontos em
   ``timeSeriesConfig`` (resolvidos pelo componente pai, ResultsCanvas),
   não escolhidos aqui.

   O balão é o ``net-tip`` do app (``plot_tips.js``), não o do Plotly: por
   ponto (o tópico no período) ou, com ``por_periodo``, o período inteiro.
   O clique abre os documentos do tópico no período; no balão por período,
   os da linha mais próxima do cursor. O viewer exportado não clica: sem
   backend não há como listar os documentos de um período. */
// O que a série deixou de fora e o que ela supõe: os intervalos a menos
// que os ``pedidos`` na divisão por quantidade de documentos (datas
// repetidas não se separam), os documentos sem valor ou com valor que o
// formato não lê, e as datas sem ano ordenadas como de um único ano. Nulo
// quando não há nada a dizer.
function notaDaSerie(seriesData, pedidos, t) {
  if (!seriesData) return null;
  const obtidos = seriesData.intervalos;
  const partes = [
    obtidos != null && pedidos > obtidos ? t("timeSeries.fewerIntervals", { n: obtidos, total: pedidos }) : null,
    seriesData.fora > 0 ? t("timeSeries.outside", { count: seriesData.fora }) : null,
    seriesData.sem_ano ? t("timeSeries.noYear") : null,
  ].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

function PlotlyTimeSeries({ backend, timeSeriesConfig, availableTopics }) {
  const { t, i18n: i18nInst } = useTranslation("viz");
  const { t: tn } = useTranslation("netui");
  const rotularTermo = useVocabularyLabel();
  const divRef = useRef(null);
  const plotlyRef = useRef(null);
  const soltarPontosRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [seriesData, setSeriesData] = useState(null);
  const [pontoAberto, setPontoAberto] = useState(null);

  // Só os parâmetros de CÁLCULO refazem a requisição; o resto
  // (relativo, seleção, balão, dimensões, idioma) só remonta a figura local.
  const {
    date_column, n_bins, date_format, divisao = null,
    relative = false, topics = null, top_n_topics = null,
    width = null, height = null, por_periodo = false, rotulo_eixo = undefined,
  } = timeSeriesConfig || {};
  const calcKey = JSON.stringify({ date_column, n_bins, date_format, divisao });
  const buildKey = JSON.stringify({ relative, topics, top_n_topics, width, height, por_periodo, rotulo_eixo });
  const clicavel = !backend?.standalone;

  // Balão e clique por ref, como no UMAP: rótulos, máscara e idioma mudam
  // o balão sem remontar a figura.
  const balaoRef = useRef(() => null);
  const cliqueRef = useRef(() => {});
  balaoRef.current = (alvo) => {
    const idx = indiceDeTopicos(availableTopics);
    if (Array.isArray(alvo)) {
      return balaoDoPeriodo(alvo, {
        t: tn,
        corDe: idx.cor,
        rotuloDe: (n) => cortarRotulo(idx.titulo(n)),
        clicavel,
      });
    }
    return balaoDoPontoDaSerie(alvo, {
      t: tn, cor: idx.cor(alvo.topicN), rotulo: idx.titulo(alvo.topicN), rotularTermo, clicavel,
    });
  };
  cliqueRef.current = (alvo, mouse) => {
    if (!clicavel) return;
    const ponto = Array.isArray(alvo) ? itemMaisProximo(divRef.current, alvo, mouse) : alvo;
    if (ponto) setPontoAberto(ponto);
  };

  useEffect(() => {
    const pid = backend?.project?.id;
    if (!pid) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSeriesData(null);
    setPontoAberto(null);
    backend.api
      .getTimeSeriesData(pid, { date_column, n_bins, date_format, divisao })
      .then((data) => {
        if (!cancelled) setSeriesData(data);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message || String(e));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [backend?.project?.id, calcKey]);

  useEffect(() => {
    if (!seriesData) return;
    let cancelled = false;
    const idx = indiceDeTopicos(availableTopics);
    const fig = buildTimeSeriesFigure(seriesData, {
      t,
      labelOf: idx.rotulo,
      colorOf: idx.cor,
      relative,
      topics,
      topNTopics: top_n_topics,
      width,
      height: height ?? fillHeight(divRef.current),
      porPeriodo: por_periodo,
      locale: localeUi(),
      rotuloDoEixo: rotulo_eixo,
    });
    importarPlotly().then((Plotly) => {
      if (cancelled) return;
      plotlyRef.current = Plotly;
      if (divRef.current) {
        divRef.current.dataset.fillHeight = height == null ? "1" : "";
        const { layout, config } = plotlyView(fig, {
          width,
          height,
        });
        Plotly.react(divRef.current, fig.data, layout, config).then(() => {
          if (cancelled || !divRef.current) return;
          soltarPontosRef.current?.();
          const soltarGestos = ligarGestosPlotly(divRef.current);
          const soltarPontos = attachPlotPoints(divRef.current, {
            alvos: fig.alvos,
            balao: (alvo) => balaoRef.current(alvo),
            aoClicar: (alvo, mouse) => cliqueRef.current(alvo, mouse),
            agrupar: por_periodo,
            clicavel: () => clicavel,
          });
          soltarPontosRef.current = () => {
            soltarGestos();
            soltarPontos();
          };
        });
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
      soltarPontosRef.current?.();
      soltarPontosRef.current = null;
      if (divRef.current && plotlyRef.current) {
        try { plotlyRef.current.purge(divRef.current); } catch (_) {}
      }
    };
  }, [seriesData, buildKey, availableTopics, i18nInst.language]);

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: "var(--mono)", fontSize: 12, color: "#c33" }}>
        {t("timeSeries.loadError", { message: error })}
      </div>
    );
  }

  return (
    <div style={{ width: "100%", overflowX: "auto" }}>
      {loading && (
        <div className="nota-painel">
          {t("timeSeries.computing")}
        </div>
      )}
      {notaDaSerie(seriesData, n_bins, t) && (
        <div style={{ padding: "4px 0 8px", fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-3)" }}>
          {notaDaSerie(seriesData, n_bins, t)}
        </div>
      )}
      <div ref={divRef} style={{ minWidth: 720, minHeight: 480 }} />
      {pontoAberto && (
        <TimeSeriesPointModal
          backend={backend}
          availableTopics={availableTopics}
          alvo={pontoAberto}
          config={{ date_column, n_bins, date_format, divisao }}
          topicColor={indiceDeTopicos(availableTopics).cor(pontoAberto.topicN)}
          onClose={() => setPontoAberto(null)}
        />
      )}
    </div>
  );
}


/* ============== VIZ: tabelas de característica do tópico ==============
   Duas abas irmãs, mesma construção: **Vocabulário** (as palavras do
   tópico — união N-TF-IDF ∪ N-SIMI ∪ χ², réplica de
   ``_get_df_vocabulario_topico``) e **Variáveis associadas** (as
   categorias de metadado que o χ² aponta como sobrerrepresentadas).

   Separadas porque medem coisas de natureza diferente: metadado é
   atributo do documento, não do texto, e por isso tem contingência
   (n/N) mas não frequência (f/F), nem escores de vocabulário. Juntá-las
   numa tabela só custava cinco colunas vazias por linha de metadado.

   O que é igual nas duas, e sai dos helpers abaixo: busca que filtra na
   hora, ordenação por qualquer coluna, cabeçalho fixo com só o corpo
   rolando, barra proporcional nas colunas de escore e duplo-clique na
   linha abrindo os textos do tópico — o mesmo modal que as redes usam. */

// Comparação de texto insensível a acento e caixa — o corpus é pt-BR e
// ninguém digita "região" com acento na caixa de busca.
const semAcento = (texto) =>
  (texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Tipos de coluna das tabelas do Perfil. As de número encolhem ao
// conteúdo (``width: 1%``) a partir de um piso por tipo, e a sobra da
// largura vai para as de texto: espalhada, ela abria buracos em colunas
// curtas como a do esperado.
const COLUNA = {
  texto: { textAlign: "left" },
  numero: { textAlign: "right", width: "1%", minWidth: 56 },
  escore: { textAlign: "right", width: "1%", minWidth: 72 },
  sig: { textAlign: "center", width: 40 },
};

const ESTILO_TH = {
  padding: "6px 8px",
  fontFamily: "var(--mono)",
  fontSize: 10,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  whiteSpace: "nowrap",
  cursor: "pointer",
  userSelect: "none",
};

// Ordenação client-side das tabelas do Perfil: estado, comparador e o
// estilo do cabeçalho que mostra qual coluna manda. Client-side porque as
// linhas já estão todas na memória (o servidor manda o tópico inteiro de
// uma vez). ``guardada`` (``[ordem, setOrdem]``) vem de quem sobrevive à
// tabela: o Perfil guarda a ordem de cada card, e ela segue igual na troca
// de tópico e de card, mesmo quando a tabela é desmontada no caminho.
function useOrdenacaoDeTabela(colunaInicial, colunasDeTexto, guardada = null) {
  const propria = useState(null);
  const [ordem, setOrdem] = guardada || propria;
  const sortBy = ordem?.by ?? colunaInicial;
  const sortDir = ordem?.dir ?? "desc";

  const alternar = (coluna) => setOrdem(
    sortBy === coluna
      ? { by: coluna, dir: sortDir === "desc" ? "asc" : "desc" }
      : { by: coluna, dir: "desc" },
  );

  const seta = (coluna) => (sortBy === coluna ? (sortDir === "desc" ? " ↓" : " ↑") : "");

  // Célula vazia (escore que o método não atribuiu) vai sempre ao fim,
  // nas duas direções: ela não é "menor", é ausente.
  const ordenar = (linhas) => linhas.slice().sort((a, b) => {
    if (colunasDeTexto.has(sortBy)) {
      const cmp = (a[sortBy] || "").localeCompare(b[sortBy] || "", "pt", { sensitivity: "base" });
      return sortDir === "asc" ? cmp : -cmp;
    }
    const va = a[sortBy] ?? null;
    const vb = b[sortBy] ?? null;
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    return sortDir === "asc" ? va - vb : vb - va;
  });

  // ``tipo`` é a natureza da coluna (ver ``COLUNA``): alinhamento e
  // largura mínima vêm dele, iguais para todas as colunas do mesmo tipo
  // nas três tabelas.
  const th = (coluna, tipo = "numero", extra = {}) => ({
    ...ESTILO_TH,
    ...COLUNA[tipo],
    color: sortBy === coluna ? "var(--ink)" : "var(--ink-3)",
    borderBottom: sortBy === coluna ? "2px solid var(--ink)" : "1px solid var(--line)",
    ...extra,
  });

  return { alternar, seta, ordenar, th };
}

// Rótulo lowercase em sans-serif: é o que distingue visualmente f/n
// (do tópico) de F/N (do corpus) num cabeçalho todo em maiúsculas.
const minuscula = (letra) => (
  <span style={{fontFamily:"sans-serif",fontStyle:"normal",textTransform:"none",letterSpacing:0}}>{letra}</span>
);

// Texto que não pode empurrar a tabela: corta com reticências na largura
// dada e guarda o rótulo inteiro no ``title``. O corte vai num <span>
// interno porque ``max-width`` em <td> de tabela auto-layout é ignorado
// pelo navegador — é o que deixava uma categoria de metadado com uma
// frase dentro esticar a coluna e empurrar os números para fora da tela.
// ``sufixo`` é uma marca opcional colada ao texto, dentro do mesmo recorte
// por elipse — hoje só a ``MarcaDeForma`` da coluna Palavra. ``titulo``
// separa o que se lê do que o balão mostra: com máscara ativa, é assim que
// o termo canônico continua ao alcance de quem passa o mouse.
const celulaTexto = (texto, largura, estilo = {}, sufixo = null, titulo = null) => (
  <td style={{padding:"5px 8px", ...estilo}} title={titulo || texto || undefined}>
    <span style={{display:"block", maxWidth:largura, overflow:"hidden",
      textOverflow:"ellipsis", whiteSpace:"nowrap"}}>{texto || "·"}{sufixo}</span>
  </td>
);

// ``forte`` distingue a contagem do tópico (f, n) da do corpus (F, N).
const celulaNumero = (valor, forte = false) => (
  <td style={{padding:"5px 8px", textAlign:"right", fontFamily:"var(--mono)", fontSize:11,
    color: forte ? "var(--ink-2)" : "var(--ink-3)"}}>{valor}</td>
);

const ESTILO_TD_ESCORE = {
  padding:"5px 8px", textAlign:"right", fontFamily:"var(--mono)", fontSize:11,
  color:"var(--ink-2)", position:"relative",
};

// Escore com barra proporcional ao maior valor da coluna — a leitura de
// relevo que a tabela dá sem virar gráfico.
const celulaEscore = (valor, maximo, cor) => (
  <td style={ESTILO_TD_ESCORE}>
    {valor != null ? (
      <>
        <div style={{position:"absolute",left:4,right:4,top:"50%",height:"55%",transform:"translateY(-50%)",
          background:"var(--surface-alt)",opacity:0.5,zIndex:0,borderRadius:2}}>
          <div style={{position:"absolute",right:0,top:0,bottom:0,
            width:`${(valor/maximo)*100}%`,
            background:cor||"var(--accent)",opacity:0.3,borderRadius:2}}/>
        </div>
        <span style={{position:"relative",zIndex:1}}>{decimal(valor)}</span>
      </>
    ) : "·"}
  </td>
);

// A marca de significância ganha intensidade com o nível, na cor do tópico.
const celulaSig = (sig, cor) => {
  const c = cor || "#888888";
  const tom = sig === "***" ? c : sig === "**" ? c + "bb" : sig === "*" ? c + "77" : "var(--ink-4)";
  return (
    <td style={{padding:"5px 8px",textAlign:"center",fontFamily:"var(--mono)",fontSize:12,
      color:tom,fontWeight:sig?700:400}}>{sig||""}</td>
  );
};

// Linha única do topo das duas abas: busca à esquerda, contagem e legenda
// à direita. Substitui o cabeçalho de painel, que repetia o nome da aba.
// A legenda fica fora da caixa alta: χ e p mudam de sentido em maiúscula.
function BarraDeBusca({ valor, onChange, resumo, legenda, extra = null }) {
  const { t } = useTranslation("viz");
  return (
    <div style={{display:"flex", alignItems:"center", gap:10, flexWrap:"wrap"}}>
      <input
        type="search"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={limparComEsc(valor, () => onChange(""))}
        data-find
        placeholder={t("common:actions.search")}
        style={{
          width:150, padding:"4px 8px", fontFamily:"var(--mono)", fontSize:11,
          border:"1px solid var(--line)", borderRadius:4,
          background:"var(--surface)", color:"var(--ink)",
        }}
      />
      {extra}
      <div style={{fontFamily:"var(--mono)",fontSize:10,color:"var(--ink-3)",
        textTransform:"uppercase",letterSpacing:"0.08em"}}>
        {resumo}
        <span style={{textTransform:"none",letterSpacing:0}}>{legenda}</span>
      </div>
    </div>
  );
}

const AvisoDaTabela = ({ children }) => (
  <div className="nota-painel">{children}</div>
);

// Busca de uma tabela do tópico: refaz a cada troca de tópico e devolve
// ``{dados, erro}``. As duas abas carregam de endpoints irmãos, e nenhuma
// paga a transferência da outra.
function useTabelaDoTopico(backend, topicN, buscar) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const projectId = backend?.project?.id;

  React.useEffect(() => {
    if (topicN == null || !projectId) return undefined;
    let cancelado = false;
    setDados(null);
    setErro(null);
    buscar(projectId, topicN)
      .then((res) => { if (!cancelado) setDados(res); })
      .catch((e) => { if (!cancelado) setErro(e.message || String(e)); });
    return () => { cancelado = true; };
  }, [projectId, topicN]);

  return { dados, erro };
}


// Percentual com duas casas, como número (para a planilha).
const pct = (parte, total) => (total ? Math.round((parte / total) * 10000) / 100 : null);

// O ícone de download de uma tabela do Perfil, no cabeçalho da seção
// (``slot``, por portal). Sai a tabela inteira, na ordem da tela; a busca e
// o grupo se refazem na planilha. No viewer, o arquivo sai do navegador
// (``exports_offline.js``). Sem linhas (carregando, erro ou tabela vazia)
// o ícone já fica no lugar, com a mesma aparência, mas sem abrir o menu: a
// tela não muda a cada transição, como no UMAP.
function MenuDoPerfil({ slot, backend, vista, topicN, todas, montar }) {
  if (!slot) return null;
  if (!todas?.length) {
    return createPortal(
      <MenuDeDownload
        oQue={rotuloDoExport(`names.${vista}`)}
        dados={{ formatos: FORMATOS_DE_TABELA, baixar: () => {} }}
        aguardando
      />,
      slot,
    );
  }
  const baixar = (formato) => baixarTabelas(backend, {
    vista,
    recorte: recorteDoTopico(numeroDeExibicao(topicN)),
    parametros: [[rotuloDoExport("about.topic"), numeroDeExibicao(topicN)]],
    tabelas: [montar(todas)],
  }, formato);
  return createPortal(
    <MenuDeDownload
      oQue={rotuloDoExport(`names.${vista}`)}
      dados={{
        formatos: FORMATOS_DE_TABELA,
        linhas: { tela: todas.length },
        baixar,
      }}
    />,
    slot,
  );
}


/* ---------- Aba "Vocabulário": as palavras características ---------- */

function TopicVocabulary({ backend, topicN, color, availableTopics, acaoSlot = null, ordem = null }) {
  const { t } = useTranslation("viz");
  // A máscara entra só no texto da célula: o que abre o modal de textos e
  // o que viaja ao servidor continua sendo ``r.palavra``.
  const rotularTermo = useVocabularyLabel();
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(null);
  const { dados, erro } = useTabelaDoTopico(
    backend, topicN, (id, n) => backend.api.getTopicVocabulary(id, n),
  );
  const { alternar, seta, ordenar, th } = useOrdenacaoDeTabela(
    "w_tfidf", new Set(["palavra", "ocorrencias", "sig"]), ordem,
  );

  const espera = <MenuDoPerfil slot={acaoSlot} vista="profileVocabulary" />;
  if (erro) return <>{espera}<div className="status-note status-note--error mono">⚠ {erro}</div></>;
  if (!dados) return <>{espera}<AvisoDaTabela>{t("vocabulary.loading", { n: numeroDeExibicao(topicN) })}</AvisoDaTabela></>;

  const todas = dados.rows || [];
  if (!todas.length) return <>{espera}<AvisoDaTabela>{t("vocabulary.empty")}</AvisoDaTabela></>;

  const termo = semAcento(query.trim());
  const rows = ordenar(
    todas.filter((r) => !termo || semAcento(r.palavra).includes(termo)
      || semAcento(rotularTermo(r.palavra)).includes(termo)
      || semAcento(r.ocorrencias).includes(termo)),
  );

  const maxChi2  = Math.max(0.0001, ...rows.map((r) => r.chi2    || 0));
  const maxTfidf = Math.max(0.0001, ...rows.map((r) => r.w_tfidf || 0));
  const maxSimi  = Math.max(0.0001, ...rows.map((r) => r.w_simi  || 0));

  const resumo = termo
    ? t("vocabulary.countFiltered", { filtered: rows.length, total: todas.length })
    : t("vocabulary.count", { n: todas.length, count: todas.length });

  const comRotulo = todas.some((r) => rotularTermo(r.palavra) !== r.palavra);
  const montarVocabulario = (linhas) => tabela(
    "vocabulary",
    ["term", ...(comRotulo ? ["termLabel"] : []), "originalForms", "fTopic", "occurrences", "fPct",
      "nTopic", "docsWithTerm", "nPct", "ntfidf", "nsimi", "chi2", "sig"],
    linhas.map((r) => [
      r.palavra, ...(comRotulo ? [rotularTermo(r.palavra)] : []), r.ocorrencias || null,
      r.f, r.F, pct(r.f, r.F), r.n, r.N, pct(r.n, r.N),
      r.w_tfidf ?? null, r.w_simi ?? null, r.chi2 ?? null, r.sig || null,
    ]),
  );

  return (
    <div className="r7-fill-col" style={{padding:"6px 4px", gap:8}}>
      <MenuDoPerfil
        slot={acaoSlot}
        backend={backend}
        vista="profileVocabulary"
        topicN={topicN}
        todas={ordenar(todas)}
        montar={montarVocabulario}
      />
      <BarraDeBusca valor={query} onChange={setQuery} resumo={resumo} legenda={t("table.sigLegend")} />

      <div className="app-table-wrap" style={{flex:1, minHeight:0}}>
        <table className="app-table" style={{fontSize:11.5}}>
          <thead>
            <tr>
              <th style={th("palavra","texto",{maxWidth:260})} onClick={() => alternar("palavra")}>
                {t("vocabulary.colWord")}{seta("palavra")}
              </th>
              <th style={th("ocorrencias","texto",{maxWidth:200})} onClick={() => alternar("ocorrencias")}>
                {t("vocabulary.colOrigForms")}{seta("ocorrencias")}
              </th>
              <th style={th("f","numero",{textTransform:"none"})} onClick={() => alternar("f")} title={t("vocabulary.tipF")}>
                {minuscula("f")}{seta("f")}
              </th>
              <th style={th("F")} onClick={() => alternar("F")} title={t("vocabulary.tipFCorpus")}>
                F{seta("F")}
              </th>
              <th style={th("f_pct","numero",{textTransform:"none"})} onClick={() => alternar("f_pct")} title={t("vocabulary.tipFPct")}>
                {minuscula("f")}%{seta("f_pct")}
              </th>
              <th style={th("n","numero",{textTransform:"none"})} onClick={() => alternar("n")} title={t("vocabulary.tipN")}>
                {minuscula("n")}{seta("n")}
              </th>
              <th style={th("N")} onClick={() => alternar("N")} title={t("vocabulary.tipNCorpus")}>
                N{seta("N")}
              </th>
              <th style={th("n_pct","numero",{textTransform:"none"})} onClick={() => alternar("n_pct")} title={t("vocabulary.tipNPct")}>
                {minuscula("n")}%{seta("n_pct")}
              </th>
              <th style={th("w_tfidf","escore")} onClick={() => alternar("w_tfidf")} title={t("vocabulary.tipTfidf")}>
                N-TF-IDF{seta("w_tfidf")}
              </th>
              <th style={th("w_simi","escore")} onClick={() => alternar("w_simi")} title={t("vocabulary.tipSimi")}>
                N-SIMI{seta("w_simi")}
              </th>
              <th style={th("chi2","escore")} onClick={() => alternar("chi2")} title={t("vocabulary.tipChi2")}>
                χ²{seta("chi2")}
              </th>
              <th style={th("sig","sig")} onClick={() => alternar("sig")} title={t("table.tipSig")}>
                {t("table.colSig")}{seta("sig")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={i}
                style={{cursor:"pointer"}}
                onClick={() => setModal({ word: r.palavra, count: r.n })}
                title={t("vocabulary.rowTitle", { word: r.palavra })}
              >
                {celulaTexto(rotularTermo(r.palavra), 260, {color:"var(--ink)",fontWeight:500},
                  <MarcaDeForma palavra={r.palavra} reduzPara={r.reduz_para} formaEStopword={r.forma_e_stopword} />,
                  r.palavra)}
                {celulaTexto(r.ocorrencias, 200, {fontSize:11,color:"var(--ink-3)"})}
                {celulaNumero(r.f, true)}
                {celulaNumero(r.F)}
                {celulaNumero(percentual(r.f, r.F))}
                {celulaNumero(r.n, true)}
                {celulaNumero(r.N)}
                {celulaNumero(percentual(r.n, r.N))}
                {celulaEscore(r.w_tfidf, maxTfidf, color)}
                {celulaEscore(r.w_simi, maxSimi, color)}
                {celulaEscore(r.chi2, maxChi2, color)}
                {celulaSig(r.sig, color)}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <AvisoDaTabela>{t("vocabulary.noMatch")}</AvisoDaTabela>}
      </div>

      {modal && (
        <WordTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={topicN}
          node={modal}
          topicColor={color}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}


/* ---------- Aba "Variáveis associadas": as categorias de metadado ---------- */

// A categoria como a aba Associações (χ²) a escreve: ``*variável: valor``
// (a booleana, ``*variável``), com a máscara ativa. O ``title`` da célula
// fica com o rótulo canônico, a única forma de ver o que está por baixo
// da máscara.
const textoDaCategoria = (rotularMeta, rotulo) => `*${rotularMeta(rotulo)}`;
const ESTILO_CATEGORIA = { color: "var(--ink)", fontWeight: 700 };

function TopicMetadataVariables({ backend, topicN, color, availableTopics, acaoSlot = null, ordem = null }) {
  const { t } = useTranslation("viz");
  const rotularMeta = useMetadataLabel();
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(null);
  const { dados, erro } = useTabelaDoTopico(
    backend, topicN, (id, n) => backend.api.getTopicMetadata(id, n),
  );
  const { alternar, seta, ordenar, th } = useOrdenacaoDeTabela(
    "chi2", new Set(["texto", "sig"]), ordem,
  );

  const espera = <MenuDoPerfil slot={acaoSlot} vista="profileVariables" />;
  if (erro) return <>{espera}<div className="status-note status-note--error mono">⚠ {erro}</div></>;
  if (!dados) return <>{espera}<AvisoDaTabela>{t("metadataVars.loading", { n: numeroDeExibicao(topicN) })}</AvisoDaTabela></>;

  const todas = (dados.rows || []).map((m) => ({ ...m, texto: textoDaCategoria(rotularMeta, m.rotulo) }));
  if (!todas.length) {
    return (
      <AvisoDaTabela>
        {espera}
        {t("metadataVars.emptyTitle")}
        <div style={{marginTop:8,fontSize:11,color:"var(--ink-4)"}}>
          {t("metadataVars.emptyHint")}
        </div>
      </AvisoDaTabela>
    );
  }

  const termo = semAcento(query.trim());
  const rows = ordenar(
    todas.filter((m) => !termo || semAcento(m.texto).includes(termo) || semAcento(m.rotulo).includes(termo)),
  );

  const maxChi2 = Math.max(0.0001, ...rows.map((m) => m.chi2 || 0));
  const resumo = (termo
    ? t("metadataVars.countFiltered", { filtered: rows.length, total: todas.length })
    : t("metadataVars.count", { n: todas.length, count: todas.length }))
    + t("metadataVars.overrepresented", { count: todas.length });

  const montarVariaveis = (linhas) => tabela(
    "variables",
    ["category", "nTopic", "docsWithTerm", "nPct", "chi2", "sig"],
    linhas.map((m) => [
      m.texto,
      m.n, m.N, pct(m.n, m.N), m.chi2 ?? null, m.sig || null,
    ]),
  );

  return (
    <div className="r7-fill-col" style={{padding:"6px 4px", gap:8}}>
      <MenuDoPerfil
        slot={acaoSlot}
        backend={backend}
        vista="profileVariables"
        topicN={topicN}
        todas={ordenar(todas)}
        montar={montarVariaveis}
      />
      <BarraDeBusca valor={query} onChange={setQuery} resumo={resumo} legenda={t("table.sigLegend")} />

      <div className="app-table-wrap" style={{flex:1, minHeight:0}}>
        <table className="app-table" style={{fontSize:11.5}}>
          <thead>
            <tr>
              <th style={th("texto","texto",{maxWidth:420})} onClick={() => alternar("texto")}>
                {t("metadataVars.colCategory")}{seta("texto")}
              </th>
              <th style={th("n","numero",{textTransform:"none"})} onClick={() => alternar("n")} title={t("metadataVars.tipN")}>
                {minuscula("n")}{seta("n")}
              </th>
              <th style={th("N")} onClick={() => alternar("N")} title={t("metadataVars.tipNCorpus")}>
                N{seta("N")}
              </th>
              <th style={th("n_pct","numero",{textTransform:"none"})} onClick={() => alternar("n_pct")} title={t("metadataVars.tipNPct")}>
                {minuscula("n")}%{seta("n_pct")}
              </th>
              <th style={th("chi2","escore")} onClick={() => alternar("chi2")} title={t("metadataVars.tipChi2")}>
                χ²{seta("chi2")}
              </th>
              <th style={th("sig","sig")} onClick={() => alternar("sig")} title={t("table.tipSig")}>
                {t("table.colSig")}{seta("sig")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m, i) => {
              return (
                <tr
                  key={i}
                  // O modal de textos por categoria de metadado não funciona
                  // no viewer exportado (``getMetadataTexts`` não acha
                  // correspondência confiável nos textos embutidos) — sem o
                  // gesto ali, para não convidar a um clique morto.
                  style={backend?.standalone ? undefined : {cursor:"pointer"}}
                  onClick={backend?.standalone ? undefined : () => setModal({ value: m.rotulo })}
                  title={backend?.standalone ? undefined : t("metadataVars.rowTitle", { label: m.rotulo })}
                >
                  {celulaTexto(m.texto, 420, ESTILO_CATEGORIA, null, `*${m.rotulo}`)}
                  {celulaNumero(m.n, true)}
                  {celulaNumero(m.N)}
                  {celulaNumero(percentual(m.n, m.N))}
                  {celulaEscore(m.chi2, maxChi2, color)}
                  {celulaSig(m.sig, color)}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <AvisoDaTabela>{t("metadataVars.noMatch")}</AvisoDaTabela>}
      </div>

      {modal && !backend?.standalone && (
        <MetadataTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={topicN}
          value={modal.value}
          topicColor={color}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}


/* ---------- Card "Sub-representados": termos e categorias ---------- */

// χ² negativo com barra pelo módulo, na cor da sub-representação da aba
// Associações.
const celulaChi2Negativo = (valor, maximo) => (
  <td style={ESTILO_TD_ESCORE}>
    <div style={{position:"absolute",left:4,right:4,top:"50%",height:"55%",transform:"translateY(-50%)",
      background:"var(--surface-alt)",opacity:0.5,zIndex:0,borderRadius:2}}>
      <div style={{position:"absolute",right:0,top:0,bottom:0,
        width:`${(Math.abs(valor)/maximo)*100}%`,
        background:COR_SUBREPRESENTADO,opacity:0.3,borderRadius:2}}/>
    </div>
    <span style={{position:"relative",zIndex:1}}>{decimal(valor)}</span>
  </td>
);

// Termos e categorias com χ² negativo e significativo no tópico, numa
// tabela só: aqui as duas naturezas medem a mesma coisa (presença contra o
// esperado), sem colunas que valham para uma só. ``dados`` vem do
// ``step8_results``, que guarda as linhas por tópico (nulo = carregando). A linha
// abre o mesmo modal da célula tópico × item da aba Associações.
function TopicUnderrepresented({ backend, topicN, color, availableTopics, dados, acaoSlot = null, ordem = null, grupo = null }) {
  const { t } = useTranslation("viz");
  const rotularTermo = useVocabularyLabel();
  const rotularMeta = useMetadataLabel();
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(null);
  // A coluna χ² ordena pela força (|χ²|): decrescente, como as outras, põe
  // os mais sub-representados no topo.
  const { alternar, seta, ordenar, th } = useOrdenacaoDeTabela(
    "forca", new Set(["rotulo"]), ordem,
  );
  const grupoProprio = useState("todos");
  const [grupoEscolhido, setGrupo] = grupo || grupoProprio;

  if (!dados) {
    return (
      <>
        <MenuDoPerfil slot={acaoSlot} vista="profileUnder" />
        <AvisoDaTabela>{t("underrepresented.loading", { n: numeroDeExibicao(topicN) })}</AvisoDaTabela>
      </>
    );
  }

  const todas = (dados.rows || []).map((r) => ({
    ...r,
    rotulo: r.tipo === "categoria" ? textoDaCategoria(rotularMeta, r.item) : rotularTermo(r.item),
    forca: Math.abs(r.chi2),
  }));
  const misto = todas.some((r) => r.tipo === "categoria") && todas.some((r) => r.tipo !== "categoria");
  const grupoAtivo = misto ? grupoEscolhido : "todos";
  const noGrupo = (r) => grupoAtivo === "todos" || (grupoAtivo === "variaveis") === (r.tipo === "categoria");
  const termo = semAcento(query.trim());
  const rows = ordenar(
    todas.filter((r) => noGrupo(r) && (!termo || semAcento(r.rotulo).includes(termo)
      || semAcento(r.item).includes(termo))),
  );
  const maxChi2 = Math.max(0.0001, ...rows.map((r) => Math.abs(r.chi2)));
  const GRUPOS = [["todos", t("underrepresented.groupAll")], ["termos", t("underrepresented.groupTerms")], ["variaveis", t("underrepresented.groupVariables")]];
  const rotuloDoGrupo = grupoAtivo === "todos" ? null : GRUPOS.find(([k]) => k === grupoAtivo)[1];
  const resumo = termo || rotuloDoGrupo
    ? t("underrepresented.countFiltered", { filtered: rows.length, total: todas.length })
    : t("underrepresented.count", { n: todas.length, count: todas.length });

  const montar = (linhas) => tabela(
    "under",
    ["item", "nTopic", "docsWithTerm", "nPct", "expected", "chi2", "sig"],
    linhas.map((r) => [
      r.rotulo,
      r.n, r.N, r.n_pct, r.esperado, r.chi2, r.sig || null,
    ]),
  );
  const abrir = (r) => {
    const recorte = { topicN, docs: r.n, chi2: r.chi2 };
    setModal(r.tipo === "categoria"
      ? { tipo: "metadata", value: r.item, recorte }
      : { tipo: "word", word: r.item, recorte });
  };
  const semModal = backend?.standalone;

  return (
    <div className="r7-fill-col" style={{padding:"6px 4px", gap:8}}>
      <MenuDoPerfil
        slot={acaoSlot}
        backend={backend}
        vista="profileUnder"
        topicN={topicN}
        todas={ordenar(todas)}
        montar={montar}
      />
      <BarraDeBusca
        valor={query}
        onChange={setQuery}
        resumo={resumo}
        legenda={t("table.sigLegend")}
        extra={misto && <SectionSwitch options={GRUPOS} value={grupoAtivo} onChange={setGrupo} />}
      />

      <div className="app-table-wrap" style={{flex:1, minHeight:0}}>
        <table className="app-table" style={{fontSize:11.5}}>
          <thead>
            <tr>
              <th style={th("rotulo","texto",{maxWidth:420})} onClick={() => alternar("rotulo")}>
                {t("underrepresented.colItem")}{seta("rotulo")}
              </th>
              <th style={th("n","numero",{textTransform:"none"})} onClick={() => alternar("n")} title={t("underrepresented.tipN")}>
                {minuscula("n")}{seta("n")}
              </th>
              <th style={th("N")} onClick={() => alternar("N")} title={t("underrepresented.tipNCorpus")}>
                N{seta("N")}
              </th>
              <th style={th("n_pct","numero",{textTransform:"none"})} onClick={() => alternar("n_pct")} title={t("metadataVars.tipNPct")}>
                {minuscula("n")}%{seta("n_pct")}
              </th>
              <th style={th("esperado")} onClick={() => alternar("esperado")} title={t("underrepresented.tipExpected")}>
                {t("underrepresented.colExpected")}{seta("esperado")}
              </th>
              <th style={th("forca","escore")} onClick={() => alternar("forca")} title={t("underrepresented.tipChi2")}>
                χ²{seta("forca")}
              </th>
              <th style={th("sig","sig")} onClick={() => alternar("sig")} title={t("table.tipSig")}>
                {t("table.colSig")}{seta("sig")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={`${r.tipo}:${r.item}`}
                style={semModal ? undefined : {cursor:"pointer"}}
                onClick={semModal ? undefined : () => abrir(r)}
                title={semModal ? undefined : t("underrepresented.rowTitle", { label: r.rotulo })}
              >
                {r.tipo === "categoria"
                  ? celulaTexto(r.rotulo, 420, ESTILO_CATEGORIA, null, `*${r.item}`)
                  : celulaTexto(r.rotulo, 420, {color:"var(--ink)",fontWeight:500}, null, r.item)}
                {celulaNumero(r.n, true)}
                {celulaNumero(r.N)}
                {celulaNumero(percentual(r.n, r.N))}
                {celulaNumero(decimal(r.esperado, 1))}
                {celulaChi2Negativo(r.chi2, maxChi2)}
                {celulaSig(r.sig, COR_SUBREPRESENTADO)}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <AvisoDaTabela>{t("underrepresented.noMatch")}</AvisoDaTabela>}
      </div>

      {modal?.tipo === "word" && (
        <WordTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={topicN}
          node={{ word: modal.word }}
          recorte={modal.recorte}
          topicColor={color}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.tipo === "metadata" && (
        <MetadataTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={topicN}
          value={modal.value}
          recorte={modal.recorte}
          topicColor={color}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}


/* ============== VIZ: Associações estatísticas (χ²) ==============
   Duas leituras: Escores χ² e Contingência, escolhidas por ``subTab``
   (os cards moram no cabeçalho da seção). Uma única tabela, paginada e
   com busca server-side — lê dos Parquets salvos em disco após o primeiro
   cálculo. Cada linha já chega com os dois conjuntos de valores (escore e
   contingência) para as mesmas características/tópicos, então trocar de
   sub-aba é só uma troca de leitura local: sem novo fetch, sem remontar a
   tabela — o que torna rápido ir e voltar entre as duas leituras. */
const CHI2_PAGE_SIZES = PAGE_SIZES_TABELA;

const COR_SOBRERREPRESENTADO = "#1e3a8a";
const COR_SUBREPRESENTADO = "#b03a2e";

function TopicChi2Stats({ backend, availableTopics, subTab = "chi2", acaoSlot = null }) {
  const { t } = useTranslation("viz");
  // A máscara entra só no texto da célula: o ``*`` que marca a linha de
  // metadado e o rótulo canônico por baixo dele continuam sendo o que
  // abre o modal e o que casa com a consulta.
  const rotularMeta = useMetadataLabel();
  const rotularTermo = useVocabularyLabel();
  // Larguras fixas via <colgroup> (table-layout: fixed): sem isso, cada
  // coluna se ajusta ao conteúdo da sub-aba visível — os escores têm
  // decimais longos ("-45,22"), a contingência só inteiros curtos ("0"),
  // e a tabela toda respirava de largura ao trocar de sub-aba, arrastando
  // a posição horizontal da rolagem para tópicos diferentes dos que
  // estavam visíveis. Com largura fixa, valores raros que não cabem são
  // cortados (reticências) — o título da célula mostra o valor inteiro.
  const CHAR_COL_WIDTH = 170;
  const TOPIC_COL_WIDTH = 76;

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_TABELA);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sortBy, setSortBy] = useState("max_abs");
  const [sortDir, setSortDir] = useState("desc");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [modal, setModal] = useState(null);

  // debounce de busca
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedQuery(query); setPage(0); }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!backend?.project?.id) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    backend.api
      .getChi2Stats(backend.project.id, {
        page,
        pageSize,
        q: debouncedQuery,
        sortBy,
        sortDir,
      })
      .then((res) => { if (!cancelled) { setData(res); setLoading(false); } })
      .catch((e) => { if (!cancelled) { setError(e.message || String(e)); setLoading(false); } });
    return () => { cancelled = true; };
  }, [backend?.project?.id, page, pageSize, debouncedQuery, sortBy, sortDir]);

  const handleSort = (col) => {
    if (col === sortBy) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir(col === "caracteristica" ? "asc" : "desc");
    }
    setPage(0);
  };

  const topicCols = data?.topic_columns || [];

  // "Tópico N" ocupa espaço demais com dezenas de colunas na tela — o
  // cabeçalho mostra só o número, já de exibição; o Total fica por
  // extenso. O NOME da coluna não muda: ele é a chave de ``row.chi2`` e o
  // valor de ``sort_by``, e só a leitura é convertida aqui.
  //
  // Não há coluna de não classificados: o χ² compara cada tópico aos
  // demais documentos CLASSIFICADOS, e a faixa dos outliers ficou fora
  // dessa base.
  const colLabel = (col) =>
    col.startsWith("Tópico ") ? String(numeroDeExibicao(Number(col.slice(7)))) : col;

  // Aba inicial do modal, pela coluna clicada: um tópico leva à aba
  // daquele tópico, e Total (ou a célula de característica, fora das
  // colunas de tópico) ao Corpus geral.
  const topicNDaColuna = (col) =>
    col.startsWith("Tópico ") ? Number(col.slice(7)) : null;

  // `*metadado` abre o modal de variável; qualquer outra linha é palavra.
  // O modal abre exatamente no tópico da coluna, associado ou não, e só
  // com ele e o Corpus geral: ``recorte`` leva o n (contingência) e o χ²
  // da célula, que o modal mostra como direção e significância.
  const abrirModalDaLinha = (row, topicN) => {
    const col = topicN == null ? null : `Tópico ${topicN}`;
    const recorte = {
      topicN,
      docs: col ? row.contingencia?.[col] ?? null : null,
      chi2: col ? row.chi2?.[col] ?? null : null,
    };
    const c = row.caracteristica;
    setModal(c.startsWith("*")
      ? { tipo: "metadata", value: c.slice(1), topicN, recorte }
      : { tipo: "word", word: c, topicN, recorte });
  };

  // ``sticky`` também gruda a coluna à esquerda — só a célula de canto
  // (Característica) e a primeira coluna do corpo precisam disso; as
  // demais só grudam no topo ao rolar verticalmente.
  const thStyle = (col, sticky) => ({
    position: "sticky",
    top: 0,
    left: sticky ? 0 : undefined,
    zIndex: sticky ? 3 : 2,
    padding: "5px 8px",
    fontFamily: "var(--mono)",
    fontSize: 11,
    fontWeight: 700,
    textAlign: col === "caracteristica" ? "left" : "right",
    whiteSpace: "nowrap",
    cursor: "pointer",
    userSelect: "none",
    color: sortBy === col ? "var(--accent)" : "var(--ink-2)",
    borderBottom: "2px solid var(--border)",
    background: "var(--surface-alt)",
  });

  const sortArrow = (col) => {
    if (sortBy !== col) return " ↕";
    return sortDir === "asc" ? " ↑" : " ↓";
  };

  // Escores e contingência saem juntos, uma aba cada, com todas as linhas
  // na ordem da tabela (a busca se refaz na planilha). Até a primeira
  // página chegar, o ícone fica no lugar sem abrir o menu.
  const menu = acaoSlot && createPortal(
    <MenuDeDownload
      oQue={t("sections.chi2.title", { ns: "results" })}
      aguardando={!data}
      dados={{
        formatos: FORMATOS_DE_TABELA,
        variasTabelas: true,
        baixar: (formato) => backend.api.downloadChi2Data(
          backend.project.id, { sortBy, sortDir }, formato,
        ),
      }}
    />,
    acaoSlot,
  );

  return (
    <div className="r7-fill-col" style={{ gap: 8 }}>
      {menu}
      {/* Busca */}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <input
          type="search"
          className="input mono"
          style={{ width: 240, fontSize: 12 }}
          data-find
          placeholder={t("chi2.searchPlaceholder")}
          value={query}
          onChange={(e) => { setQuery(e.target.value); }}
          onKeyDown={limparComEsc(query, () => setQuery(""))}
        />
        {loading && (
          <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--accent)" }}>↻</span>
        )}
      </div>

      {error && (
        <div className="status-note status-note--error mono">
          ⚠ {error}
        </div>
      )}

      {!error && data && data.rows.length === 0 && (
        <div style={{ padding: 18, fontFamily: "var(--mono)", fontSize: 12, color: "var(--ink-4)", fontStyle: "italic" }}>
          {debouncedQuery ? t("chi2.noneContains", { query: debouncedQuery }) : t("chi2.noData")}
        </div>
      )}

      {!error && data && data.rows.length > 0 && (
        <>
          <div className="app-table-wrap" style={{ flex: 1, minHeight: "min(320px, 40vh)" }}>
            {/* ``table-layout: fixed`` só passa a valer ao pé da letra com uma
                largura EXPLÍCITA na tabela — com "auto" o navegador volta a
                encolher a tabela conforme o conteúdo (e o conteúdo muda de
                tamanho entre escore e contingência), reabrindo o mesmo
                descompasso de rolagem que o <colgroup> deveria ter fechado. */}
            <table className="app-table app-table--zebra" style={{ tableLayout: "fixed", width: CHAR_COL_WIDTH + topicCols.length * TOPIC_COL_WIDTH, fontFamily: "var(--mono)" }}>
              <colgroup>
                <col style={{ width: CHAR_COL_WIDTH }} />
                {topicCols.map((col) => <col key={col} style={{ width: TOPIC_COL_WIDTH }} />)}
              </colgroup>
              <thead>
                <tr>
                  <th style={thStyle("caracteristica", true)} onClick={() => handleSort("caracteristica")}>
                    {t("chi2.colCharacteristic")}{sortArrow("caracteristica")}
                  </th>
                  {topicCols.map((col) => (
                    <th key={col} style={thStyle(col, false)} onClick={() => handleSort(col)} title={col}>
                      {colLabel(col)}{sortArrow(col)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => {
                  const values = subTab === "chi2" ? row.chi2 : row.contingencia;
                  return (
                    <tr key={row.caracteristica}>
                      <td
                        // O modal de textos desta tabela não funciona no
                        // viewer exportado (a coluna "Característica" abre
                        // sempre a busca sem recorte de tópico, que o
                        // pacote não tem como responder — e, para as
                        // linhas de metadado, nem o recorte por tópico
                        // funciona) — sem o clique ali.
                        title={backend?.standalone ? row.caracteristica : t("chi2.rowTooltip", { caracteristica: row.caracteristica })}
                        onClick={backend?.standalone ? undefined : () => abrirModalDaLinha(row, null)}
                        style={{
                          position: "sticky",
                          left: 0,
                          zIndex: 1,
                          background: "inherit",
                          padding: "4px 8px",
                          fontWeight: row.caracteristica.startsWith("*") ? 700 : 400,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: "var(--ink)",
                          cursor: backend?.standalone ? undefined : "pointer",
                        }}
                      >
                        {row.caracteristica.startsWith("*")
                          ? `*${rotularMeta(row.caracteristica.slice(1))}`
                          : rotularTermo(row.caracteristica)}
                      </td>
                      {topicCols.map((col) => {
                        const val = values[col];
                        const isTotal = col === "Total";
                        const isNull = val == null;
                        // Na contingência a cor vem do χ² da MESMA célula: a
                        // contagem não tem sinal, e o que ela diz depende de
                        // estar acima ou abaixo do esperado.
                        const chi2DaCelula = subTab === "chi2" ? val : row.chi2?.[col];
                        const significativa = !isNull && !isTotal && chi2DaCelula != null && Math.abs(chi2DaCelula) > 3.841;
                        const corDaCelula = !significativa ? "var(--ink)" : chi2DaCelula > 0 ? COR_SOBRERREPRESENTADO : COR_SUBREPRESENTADO;
                        const texto = isNull ? "·" : val.toLocaleString(localeUi(), { minimumFractionDigits: subTab === "chi2" ? 2 : 0, maximumFractionDigits: subTab === "chi2" ? 2 : 0 });
                        const topicN = isTotal ? null : topicNDaColuna(col);
                        const semModal = isNull || backend?.standalone;
                        return (
                          <td
                            key={col}
                            title={semModal ? texto : t("chi2.cellTooltip", { value: texto, caracteristica: row.caracteristica })}
                            onClick={semModal ? undefined : () => abrirModalDaLinha(row, topicN)}
                            style={{
                              padding: "4px 8px",
                              textAlign: "right",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              color: isNull ? "var(--ink-4)" : corDaCelula,
                              // 700 e não 500: o 500 mal se distinguia do
                              // número sem marca. 700 é o peso mais forte
                              // carregado (fonts.css); acima ele é sintetizado.
                              fontWeight: significativa ? 700 : isTotal ? 600 : 400,
                              cursor: semModal ? undefined : "pointer",
                            }}
                          >
                            {texto}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pager
            total={data.total}
            page={page}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={(n) => { setPageSize(n); setPage(0); }}
            pageSizes={CHI2_PAGE_SIZES}
          />
        </>
      )}

      {!error && !data && !loading && (
        <div className="nota-painel">{t("common:actions.loading")}</div>
      )}

      {modal?.tipo === "word" && (
        <WordTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={modal.topicN}
          node={{ word: modal.word }}
          recorte={modal.recorte}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.tipo === "metadata" && (
        <MetadataTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={modal.topicN}
          value={modal.value}
          recorte={modal.recorte}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}


/* ============== VIZ: Textos representativos ==============
   A aba é o mesmo ``TextsPanel`` dos modais que as redes abrem, sem a
   moldura flutuante: mesma busca, mesma paginação de servidor, mesma
   marcação inline e mesma tipografia.
   ``acaoSlot``: o lugar do ícone de download no cabeçalho da seção (ao
   lado do ⚙); o menu leva a busca e o total da consulta corrente. */
function HighlightedTexts({ backend, topicN, availableTopics, headerSlot = null, acaoSlot = null }) {
  const { t } = useTranslation("viz");
  const projectId = backend?.project?.id;

  // A cor do tópico segue a ordem de availableTopics, a mesma convenção do
  // resto da Etapa 07.
  const cor = React.useMemo(() => {
    const i = (availableTopics || []).findIndex((tp) => tp.n === topicN);
    return TOPIC_PALETTE[(i >= 0 ? i : 0) % TOPIC_PALETTE.length];
  }, [availableTopics, topicN]);

  const buscarPagina = React.useCallback(
    (opts) => backend.api.getHighlightedTexts(projectId, topicN, opts),
    [backend, projectId, topicN],
  );

  const download = React.useCallback(({ busca, total, data }) => {
    const menu = (
      <MenuDeDocumentos
        backend={backend}
        conjunto="topic"
        topicN={topicN}
        busca={busca}
        total={total}
        bytesPorItem={data?.bytes_per_doc}
      />
    );
    return acaoSlot ? createPortal(menu, acaoSlot) : menu;
  }, [backend, topicN, acaoSlot]);

  if (topicN == null) return null;

  return (
    <TextsPanel
      className="txm-painel--aba"
      headerSlot={headerSlot}
      extras={download}
      fetchPage={buscarPagina}
      fetchKey={`aba:${topicN}`}
      color={cor}
      projectId={projectId}
      emptyLabel={t("texts.empty")}
      resumo={(total, busca) =>
        busca
          ? t("texts.withSearch", { count: total })
          : t("texts.ordered", { n: total })
      }
    />
  );
}


// Renderiza o dendrograma montado no cliente (src/charts/dendrogram.js)
// a partir dos DADOS do backend — segmentos posicionados + folhas.
//
// ``preFusion`` troca a fonte para os dados congelados no instante da
// fusão. Ela não aceita ``topN`` — o recorte teria que ter sido
// escolhido na captura — e responde 404 enquanto a fusão não rodar, o
// que vira um placeholder calmo em vez do banner vermelho de erro. No
// pré-fusão os rótulos são os do payload (congelados e sobrescritos na
// leitura pelo backend); no final, vêm do índice vivo de topicos.js.
//
// ``epoch`` força um re-fetch: os rótulos pré-fusão são editáveis na
// Etapa 07 e o payload é re-rotulado a cada request.
//
// ``width`` é a única dimensão ajustável: a altura o builder calcula do
// número de folhas (150 px + 25 px por tópico) para que os rótulos
// caibam.
//
// O clique numa folha (rótulo, barra ou ponto no eixo) abre os documentos
// do tópico: no final, o mesmo modal do UMAP e das redes; no pré-fusão, os
// do tópico inicial, cada um com o tópico em que está hoje. O pré-fusão
// não clica no viewer exportado, que não leva o corpus.
//
// ``arvore`` pede a árvore da CHD ("chd") ou a de similaridade; sem a da
// CHD (método não foi a CHD, fusão fora de um ramo inteiro), o backend
// devolve a de similaridade (no viewer exportado, o pacote faz o mesmo).
// ``onArvoreChd`` recebe se a árvore da CHD está disponível; não é chamado
// quando o método não foi a CHD.
function PlotlyDendrogram({ backend, topN, width = null, preFusion = false, epoch = 0, availableTopics, arvore = "similaridade", onArvoreChd = null }) {
  const { t, i18n: i18nInst } = useTranslation("viz");
  const divRef = useRef(null);
  const plotlyRef = useRef(null);
  const soltarFolhasRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [emptyReason, setEmptyReason] = useState(null);
  const [dendroData, setDendroData] = useState(null);
  const [topicoAberto, setTopicoAberto] = useState(null);
  const avisarArvoreRef = useRef(onArvoreChd);
  avisarArvoreRef.current = onArvoreChd;

  useEffect(() => {
    const pid = backend?.project?.id;
    if (!pid) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setEmptyReason(null);
    setDendroData(null);
    setTopicoAberto(null);
    const pedir = (a) => (preFusion
      ? backend.api.getDendrogramPreFusionFigureData(pid, a)
      : backend.api.getDendrogramFigureData(pid, topN ?? null, a));
    pedir(arvore)
      .then((data) => {
        if (cancelled) return;
        if (data?.arvore_chd_disponivel != null) {
          avisarArvoreRef.current?.(data.arvore_chd_disponivel);
        }
        setDendroData(data);
      })
      .catch((e) => {
        if (cancelled) return;
        if (preFusion && e.status === 404) {
          // Flag booleana em vez do texto pronto: o texto sai do t() no
          // render, para acompanhar troca de idioma sem novo fetch.
          setEmptyReason(true);
        } else {
          setError(e.message || String(e));
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [backend?.project?.id, topN, preFusion, epoch, arvore]);

  useEffect(() => {
    if (!dendroData) return;
    let cancelled = false;
    const idx = indiceDeTopicos(availableTopics);
    const fig = buildDendrogramFigure(dendroData, {
      t,
      labelOf: preFusion ? null : idx.rotulo,
      width,
      corDoDestino:
        preFusion && availableTopics && availableTopics.length
          ? (leaf) => (leaf.destino != null ? idx.cor(leaf.destino) : null)
          : null,
      locale: localeUi(),
    });
    const clicavel = !preFusion || !backend?.standalone;
    importarPlotly().then((Plotly) => {
      if (cancelled) return;
      plotlyRef.current = Plotly;
      if (divRef.current) {
        const { layout, config } = plotlyView(fig, {
          width,
          height: null,
        });
        Plotly.react(divRef.current, fig.data, layout, config).then(() => {
          if (cancelled || !divRef.current) return;
          soltarFolhasRef.current?.();
          const soltarGestos = ligarGestosPlotly(divRef.current);
          const soltarFolhas = clicavel
            ? attachDendrogramLeaves(divRef.current, {
              folhas: dendroData.leaves,
              aoClicar: (folha) => setTopicoAberto(preFusion ? folha : folha.n),
            })
            : () => {};
          soltarFolhasRef.current = () => {
            soltarGestos();
            soltarFolhas();
          };
        });
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
      soltarFolhasRef.current?.();
      soltarFolhasRef.current = null;
      if (divRef.current && plotlyRef.current) {
        try { plotlyRef.current.purge(divRef.current); } catch (_) {}
      }
    };
  }, [dendroData, width, availableTopics, i18nInst.language]);

  if (emptyReason) {
    return (
      <div style={{
        padding: "20px 22px",
        background: "var(--surface-alt)",
        border: "1px dashed var(--line-strong)",
        color: "var(--ink-3)",
        fontFamily: "var(--sans)",
        fontSize: 13,
        lineHeight: 1.55,
      }}>
        <div style={{
          fontFamily: "var(--mono)",
          fontSize: 10,
          textTransform: "uppercase",
          letterSpacing: "0.08em",
          color: "var(--ink-4)",
          marginBottom: 6,
        }}>
          {t("dendrogram.preFusionUnavailableTitle")}
        </div>
        {t("dendrogram.preFusionUnavailableBody")}
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: "var(--mono)", fontSize: 12, color: "#c33" }}>
        {t("dendrogram.loadError", { message: error })}
      </div>
    );
  }

  return (
    <div style={{ width: "100%", overflowX: "auto" }}>
      {loading && (
        <div className="nota-painel">
          {t("dendrogram.computingTopics")}
        </div>
      )}
      <div ref={divRef} style={{ minWidth: 500, minHeight: 300 }} />
      {topicoAberto != null && preFusion && (
        <PreFusionTopicModal
          backend={backend}
          availableTopics={availableTopics}
          folha={topicoAberto}
          totalDasFolhas={(dendroData?.leaves || []).reduce((soma, f) => soma + (f.count ?? 0), 0)}
          topicColor={topicoAberto.destino != null ? indiceDeTopicos(availableTopics).cor(topicoAberto.destino) : "#7a8290"}
          onClose={() => setTopicoAberto(null)}
        />
      )}
      {topicoAberto != null && !preFusion && (
        <TopicTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={topicoAberto}
          topicColor={indiceDeTopicos(availableTopics).cor(topicoAberto)}
          onClose={() => setTopicoAberto(null)}
        />
      )}
    </div>
  );
}


// Guarda os dados de um mapa, com os dos três últimos vistos: num corpus
// grande cada um tem dezenas de MB.
const MAPAS_GUARDADOS = 3;
function guardarDadosDoMapa(cache, mapId, entrada) {
  if (!cache) return;
  cache.delete(mapId);
  cache.set(mapId, entrada);
  while (cache.size > MAPAS_GUARDADOS) cache.delete(cache.keys().next().value);
}

/* ============== VIZ: mapa semântico dos resultados (Plotly) ==============
   Documentos, tópicos, termos e variáveis no mesmo plano, com as camadas que
   o mapa liga. ``config`` é a do mapa:
   os campos de cálculo refazem a requisição, e a aparência, os rótulos
   e o idioma só remontam a figura (src/charts/semantic_map.js). ``cache``
   guarda os dados por mapa enquanto a aba vive. */
function PlotlySemanticMap({ backend, mapId, config, modelKey = "", cache = null, availableTopics }) {
  const { t, i18n: i18nInst } = useTranslation("viz");
  const { t: tn } = useTranslation("netui");
  const rotularMeta = useMetadataLabel();
  const rotularTermo = useVocabularyLabel();
  const divRef = useRef(null);
  const plotlyRef = useRef(null);
  const soltarRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [mapData, setMapData] = useState(null);
  const [aberto, setAberto] = useState(null);

  // Variáveis associadas de cada tópico, para o balão do documento pôr em
  // negrito as que o χ² associou ao tópico do ponto.
  const associadasPorTopico = useMemo(() => new Map(
    (mapData?.topics || []).map((tp) => [
      tp.n, new Set((tp.metadata || []).filter((m) => m.chi2 > 0).map((m) => m.label)),
    ]),
  ), [mapData]);

  // Balão e clique de cada alvo, por ref: máscaras e idioma mudam o balão
  // sem remontar a figura. Documento abre o texto e tópico, os documentos
  // característicos. Termo e variável abrem o modal deles em Corpus geral,
  // como na AC: no pacote, que não tem backend, os dois só têm balão.
  const aoVivo = !backend?.standalone;
  const clicavel = (alvo) => (alvo.tipo === "documento" ? typeof alvo.id === "number" : alvo.tipo === "topico" || aoVivo);
  const balaoRef = useRef(() => null);
  const cliqueRef = useRef(() => {});
  balaoRef.current = (alvo) => {
    const cor = indiceDeTopicos(availableTopics).cor(alvo.topicN);
    if (alvo.tipo === "topico") return balaoDoTopico(alvo, { cor, availableTopics, rotularMeta, rotularTermo });
    if (alvo.tipo === "termo") return balaoDoTermo(alvo, { t: tn, rotularTermo, acaoDoClique: aoVivo ? tn("cards.textsWithWord") : null });
    if (alvo.tipo === "metadado") return balaoDoMetadado(alvo, { t: tn, rotularMeta, clicavel: aoVivo });
    return balaoDoDocumento(alvo, { t: tn, cor, rotularMeta, associadas: associadasPorTopico.get(alvo.topicN), clicavel: clicavel(alvo) });
  };
  cliqueRef.current = (alvo) => { if (clicavel(alvo)) setAberto(alvo); };

  const calculo = calculoDoPlano(MAPA, config);
  const calcKey = JSON.stringify([calculo, modelKey]);
  const {
    width = null, height = null, topic_label_size: topicLabelSize = 12,
    font_size_min: fontSizeMin = null, font_size_max: fontSizeMax = null,
    limite_rotulos: limiteRotulos = LIMITE_VISIVEIS_PADRAO,
    limite_rotulos_variaveis: limiteVariaveis = LIMITE_VISIVEIS_PADRAO,
    folga_rotulos: folgaRotulos = null,
    escala_pontos: escalaPontos = 1, opacidade_pontos: opacidadePontos,
    escala_documentos: escalaDocumentos = escalaPontos, opacidade_documentos: opacidadeDocumentos,
    reduzir_extremos: reduzirExtremos = false,
  } = config || {};
  const buildKey = JSON.stringify({ width, height, topicLabelSize, fontSizeMin, fontSizeMax, limiteRotulos, limiteVariaveis, folgaRotulos, escalaPontos, opacidadePontos, escalaDocumentos, opacidadeDocumentos, reduzirExtremos });

  useEffect(() => {
    const pid = backend?.project?.id;
    if (!pid) return undefined;
    let cancelled = false;
    setError(null);
    setAberto(null);
    const guardado = cache?.get(mapId);
    if (guardado?.chave === calcKey) {
      guardarDadosDoMapa(cache, mapId, guardado);
      setMapData(guardado.data);
      return undefined;
    }
    setLoading(true);
    setMapData(null);
    backend.api
      .getSemanticMapData(pid, calculo, mapId)
      .then((data) => {
        if (cancelled) return;
        guardarDadosDoMapa(cache, mapId, { chave: calcKey, data });
        setMapData(data);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e.message || String(e));
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [backend?.project?.id, mapId, calcKey]);

  useEffect(() => {
    if (!mapData) return undefined;
    let cancelled = false;
    const idx = indiceDeTopicos(availableTopics);
    const fig = buildSemanticMapFigure(mapData, {
      t,
      labelOf: idx.rotulo,
      colorOf: idx.cor,
      rotularMeta,
      rotularTermo,
      topicLabelSize,
      fontSizeMin,
      fontSizeMax,
      limiteVariaveis,
      escalaPontos,
      opacidadePontos,
      escalaDocumentos,
      opacidadeDocumentos,
      reduzirExtremos,
      width,
      height: height ?? fillHeight(divRef.current),
      locale: localeUi(),
    });
    importarPlotly().then((Plotly) => {
      if (cancelled) return;
      plotlyRef.current = Plotly;
      if (divRef.current) {
        divRef.current.dataset.fillHeight = height == null ? "1" : "";
        const { layout, config: plotlyConfig } = plotlyView(fig, { width, height });
        // Depois do ``react`` resolver: só aí o Plotly já instalou o
        // emissor de eventos no div e ``gd.layout.annotations`` está de pé.
        // O builder só põe as caixinhas de tópico nas anotações; os rótulos
        // de termos e variáveis entram por ``ligarRotulos``, depois das
        // caixinhas, que são obstáculo para eles.
        Plotly.react(divRef.current, fig.data, esconderCaixasDoPlotly(layout), plotlyConfig).then(() => {
          const gd = divRef.current;
          if (cancelled || !gd) return;
          soltarRef.current?.();
          const soltar = [
            ligarCaixas(gd),
            ligarGestosPlotly(gd),
            ligarLegenda(Plotly, gd, fig),
            ligarRotulos(Plotly, gd, fig.rotulos, {
              limite: limiteRotulos,
              folga: FOLGAS_ROTULO[folgaRotulos] ?? FOLGA_ROTULO_PADRAO,
            }),
            attachPlotPoints(gd, {
              alvos: fig.alvos,
              balao: (alvo) => balaoRef.current(alvo),
              aoClicar: (alvo) => cliqueRef.current(alvo),
              clicavel,
            }),
          ];
          soltarRef.current = () => soltar.forEach((f) => f());
        });
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
      soltarRef.current?.();
      soltarRef.current = null;
      if (divRef.current && plotlyRef.current) {
        try { plotlyRef.current.purge(divRef.current); } catch (_) {}
      }
    };
  }, [mapData, buildKey, availableTopics, i18nInst.language, rotularMeta, rotularTermo]);

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: "var(--mono)", fontSize: 12, color: "#c33" }}>
        {t("wordMap.loadError", { message: error })}
      </div>
    );
  }

  const fecharModal = () => setAberto(null);
  const corDe = (n) => indiceDeTopicos(availableTopics).cor(n);
  const topicoDoDoc = aberto?.topicN ?? TOPICO_OUTLIER;
  return (
    <div style={{ width: "100%", overflowX: "auto" }}>
      {loading && <div className="nota-painel">{t("wordMap.computing")}</div>}
      <div ref={divRef} style={{ minWidth: 720, minHeight: 520 }} />
      {mapData?.words && <VocabularyCoverage termos={mapData.words.labels} />}
      {aberto?.tipo === "documento" && (
        <DocumentTextModal
          backend={backend}
          availableTopics={availableTopics}
          docIndex={aberto.id}
          topicN={topicoDoDoc}
          topicColor={corDe(topicoDoDoc)}
          onClose={fecharModal}
        />
      )}
      {aberto?.tipo === "topico" && (
        <TopicTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={aberto.topicN}
          topicColor={corDe(aberto.topicN)}
          onClose={fecharModal}
        />
      )}
      {aberto?.tipo === "termo" && (
        <WordTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={null}
          node={{ word: aberto.label }}
          onClose={fecharModal}
        />
      )}
      {aberto?.tipo === "metadado" && (
        <MetadataTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={null}
          value={String(aberto.label).replace(/^\*/, "")}
          onClose={fecharModal}
        />
      )}
    </div>
  );
}


/* ============== VIZ: AFC em Plotly ==============
   Análise de Correspondências com hover rico,
   escala de fonte por frequência e transformação log opcional nos extremos.
   ``acId`` é o card, que no pacote tem um arquivo próprio. */
function PlotlyAfc({ backend, acId, afcConfig, availableTopics }) {
  const { t, i18n: i18nInst } = useTranslation("viz");
  const { t: tn } = useTranslation("netui");
  const rotularMeta = useMetadataLabel();
  const rotularTermo = useVocabularyLabel();
  const divRef = useRef(null);
  const plotlyRef = useRef(null);
  const soltarToggleRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [afcData, setAfcData] = useState(null);
  const [aberto, setAberto] = useState(null);

  // Balão e clique de cada alvo, por ref: máscaras e idioma mudam o balão
  // sem remontar a figura. Tópico abre os documentos característicos;
  // termo e categoria abrem o modal deles em Corpus geral, que o viewer
  // exportado não tem (lá eles só têm balão).
  const semCorpusGeral = Boolean(backend?.standalone);
  const balaoRef = useRef(() => null);
  const cliqueRef = useRef(() => {});
  balaoRef.current = (alvo) => {
    if (alvo.tipo === "topico") {
      return balaoDoTopico(alvo, { cor: alvo.cor, availableTopics, rotularMeta, rotularTermo });
    }
    if (alvo.tipo === "termo") {
      return balaoDoTermo(alvo, { t: tn, rotularTermo, acaoDoClique: semCorpusGeral ? null : tn("cards.textsWithWord") });
    }
    return balaoDoMetadado(alvo, { t: tn, rotularMeta, clicavel: !semCorpusGeral });
  };
  cliqueRef.current = (alvo) => {
    if (alvo.tipo === "topico") setAberto({ tipo: "topico", topicN: alvo.topicN, cor: alvo.cor });
    else if (semCorpusGeral) return;
    else if (alvo.tipo === "termo") setAberto({ tipo: "termo", word: alvo.label });
    else setAberto({ tipo: "metadado", value: String(alvo.label).replace(/^\*/, "") });
  };

  // Parâmetros de CÁLCULO/recorte vão à API; fontes, tamanho de rótulo,
  // dimensões e idioma remontam a figura local (src/charts/afc.js).
  const {
    width = null,
    height = null,
    topic_label_size: topicLabelSize = null,
    font_size_min: fontSizeMin = null,
    font_size_max: fontSizeMax = null,
    limite_rotulos: limiteRotulos = LIMITE_VISIVEIS_PADRAO,
    limite_rotulos_variaveis: limiteVariaveis = LIMITE_VISIVEIS_PADRAO,
    folga_rotulos: folgaRotulos = null,
    escala_pontos: escalaPontos = 1,
    opacidade_pontos: opacidadePontos,
  } = afcConfig || {};
  const calculo = calculoDoPlano(AC, afcConfig);
  const calcKey = JSON.stringify(calculo);
  const buildKey = JSON.stringify({ width, height, topicLabelSize, fontSizeMin, fontSizeMax, limiteRotulos, limiteVariaveis, folgaRotulos, escalaPontos, opacidadePontos });

  useEffect(() => {
    const pid = backend?.project?.id;
    if (!pid) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAfcData(null);
    backend.api
      .getAfcFigureData(pid, calculo, acId)
      .then((data) => {
        if (!cancelled) setAfcData(data);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message || String(e));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [backend?.project?.id, acId, calcKey]);

  useEffect(() => {
    if (!afcData) return;
    let cancelled = false;
    const idx = indiceDeTopicos(availableTopics);
    const fig = buildAfcFigure(afcData, {
      t,
      locale: localeUi(),
      labelOf: idx.rotulo,
      colorOf: idx.cor,
      rotularMeta,
      rotularTermo,
      fontSizeMin,
      fontSizeMax,
      topicLabelSize: topicLabelSize ?? 12,
      escalaPontos,
      opacidadePontos,
      limiteVariaveis,
      width,
      height: height ?? fillHeight(divRef.current),
    });
    importarPlotly().then((Plotly) => {
      if (cancelled) return;
      plotlyRef.current = Plotly;
      if (divRef.current) {
        divRef.current.dataset.fillHeight = height == null ? "1" : "";
        const { layout, config } = plotlyView(fig, {
          width,
          height,
        });
        // Depois do ``react`` resolver: só aí o Plotly já instalou o
        // emissor de eventos no div e ``gd.layout.annotations`` está de
        // pé, que são as duas coisas de que a legenda depende. O builder
        // só põe as caixinhas de tópico nas anotações; os rótulos de
        // palavras e metadados entram depois, por ``ligarRotulos``. No 2D
        // as caixinhas são desenhadas por ``ligarCaixas``, não pelo Plotly.
        Plotly.react(divRef.current, fig.data, esconderCaixasDoPlotly(layout), config).then(() => {
          if (cancelled || !divRef.current) return;
          soltarToggleRef.current?.();
          const soltarCaixas = ligarCaixas(divRef.current);
          const soltarGestos = ligarGestosPlotly(divRef.current);
          const soltarLegenda = ligarLegenda(Plotly, divRef.current, fig);
          const soltarPalavras = ligarRotulos(Plotly, divRef.current, fig.rotulos, {
            limite: limiteRotulos,
            folga: FOLGAS_ROTULO[folgaRotulos] ?? FOLGA_ROTULO_PADRAO,
          });
          const soltarPontos = attachPlotPoints(divRef.current, {
            alvos: fig.alvos,
            balao: (alvo) => balaoRef.current(alvo),
            aoClicar: (alvo) => cliqueRef.current(alvo),
            clicavel: (alvo) => alvo.tipo === "topico" || !semCorpusGeral,
          });
          soltarToggleRef.current = () => {
            soltarCaixas();
            soltarGestos();
            soltarLegenda();
            soltarPalavras();
            soltarPontos();
          };
        });
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
      soltarToggleRef.current?.();
      soltarToggleRef.current = null;
      if (divRef.current && plotlyRef.current) {
        try { plotlyRef.current.purge(divRef.current); } catch (_) {}
      }
    };
  }, [afcData, buildKey, availableTopics, i18nInst.language, rotularMeta, rotularTermo]);

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: "var(--mono)", fontSize: 12, color: "#c33" }}>
        {t("afc.loadError", { message: error })}
      </div>
    );
  }

  return (
    <div style={{ width: "100%", overflowX: "auto" }}>
      {loading && (
        <div className="nota-painel">
          {t("afc.computing")}
        </div>
      )}
      <div ref={divRef} style={{ minWidth: 720, minHeight: 520 }} />
      <VocabularyCoverage termos={afcData?.words?.labels} />
      {aberto?.tipo === "topico" && (
        <TopicTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={aberto.topicN}
          topicColor={aberto.cor}
          onClose={() => setAberto(null)}
        />
      )}
      {aberto?.tipo === "termo" && (
        <WordTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={null}
          node={{ word: aberto.word }}
          onClose={() => setAberto(null)}
        />
      )}
      {aberto?.tipo === "metadado" && (
        <MetadataTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={null}
          value={aberto.value}
          onClose={() => setAberto(null)}
        />
      )}
    </div>
  );
}


/* ============== VIZ: Nuvem de Palavras por tópico ==============
   Busca a nuvem gerada pelo backend (PNG em base64) e exibe como imagem.
   Cores refletem o grau de convergência entre N-TF-IDF, N-Simi e χ²
   (mais escuro = mais métodos concordam). ``opts`` é a config de nuvem do
   projeto (``wordcloud_config.jsx``), igual para o PNG e o SVG; no viewer
   exportado vem vazio, e a figura já veio gerada com ela. */
function TopicWordcloud({ backend, topicN, availableTopics, opts, acaoSlot = null }) {
  const { t } = useTranslation("viz");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const nuvemRef = useRef(null);
  // O arranjo sai do backend com a máscara de vocabulário já aplicada:
  // trocar de máscara ou salvar rótulos troca a função e refaz o pedido.
  const rotularTermo = useVocabularyLabel();

  // A nuvem é desenhada no canvas a partir do arranjo do backend
  // (``nuvem_canvas.jsx``). O ícone do cabeçalho baixa o PNG do próprio
  // canvas, o SVG de uma rota irmã com o mesmo arranjo e todos os termos do
  // tópico com os pesos e a coluna "Na nuvem". Enquanto
  // a nuvem é gerada, o ícone já está no lugar, só sem abrir o menu.
  const menu = acaoSlot && createPortal(
    <MenuDeDownload
      oQue={t("tabs.wordCloud", { ns: "results" })}
      aguardando={!data}
      imagem={{
        formatos: [...(data?.layout ? ["png"] : []), ...(backend?.standalone ? [] : ["svg"])],
        baixar: (formato) => (formato === "svg"
          ? backend.api.downloadTopicWordcloudSvg(backend.project.id, topicN, opts)
          : nuvemRef.current?.baixarPng(nomeDeArquivo({ vista: t("exports:files.wordcloud", { n: numeroDeExibicao(topicN) }), ext: "png" }))),
      }}
      dados={backend?.standalone ? null : {
        formatos: FORMATOS_DE_DADOS,
        baixar: (formato) => backend.api.downloadWordcloudData(backend.project.id, topicN, opts, formato),
      }}
    />,
    acaoSlot,
  );

  React.useEffect(() => {
    if (topicN == null) return undefined;
    let cancelled = false;
    setData(null);
    setError(null);
    backend.api
      .getTopicWordcloud(backend.project.id, topicN, opts)
      .then((res) => { if (!cancelled) setData(res); })
      .catch((e) => { if (!cancelled) setError(e.message || String(e)); });
    return () => { cancelled = true; };
  }, [backend && backend.project && backend.project.id, topicN, rotularTermo, JSON.stringify(opts ?? null)]);

  const idx = (availableTopics || []).findIndex((tp) => tp.n === topicN);
  const color = TOPIC_PALETTE[(idx >= 0 ? idx : 0) % TOPIC_PALETTE.length];

  if (error) {
    return (
      <div className="status-note status-note--error mono">
        {menu}
        ⚠ {error}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="nota-painel">
        {menu}
        {t("wordcloud.generating", { n: numeroDeExibicao(topicN) })}
      </div>
    );
  }

  // A figura aparece no tamanho em que foi gerada, encolhendo só se não
  // couber; o bloco abraça a imagem para a legenda terminar na mesma
  // vertical dela, qualquer que seja a config.
  return (
    <div style={{padding:"12px 4px",display:"inline-block",maxWidth:"100%",boxSizing:"border-box"}}>
      {menu}
      <NuvemCanvas
        ref={nuvemRef}
        backend={backend}
        layout={data.layout}
        imagemB64={data.image_b64}
        alt={t("wordcloud.alt", { n: numeroDeExibicao(topicN) })}
        style={{maxWidth:"100%",height:"auto",display:"block"}}
      />
      <div className="meta-mono" style={{marginTop:10,display:"flex",flexWrap:"wrap",alignItems:"center",gap:18}}>
        <span style={{display:"flex",alignItems:"center",gap:4}}>
          <span style={{display:"inline-block",width:12,height:12,borderRadius:2,background:`${color}44`}}/>
          {t("wordcloud.methods", { count: 1 })}
        </span>
        <span style={{display:"flex",alignItems:"center",gap:4}}>
          <span style={{display:"inline-block",width:12,height:12,borderRadius:2,background:`${color}88`}}/>
          {t("wordcloud.methods", { count: 2 })}
        </span>
        <span style={{display:"flex",alignItems:"center",gap:4}}>
          <span style={{display:"inline-block",width:12,height:12,borderRadius:2,background:color}}/>
          {t("wordcloud.methods", { count: 3 })}
        </span>
      </div>
    </div>
  );
}


/* ============== VIZ: Mapa semântico de word embeddings (Plotly) ==============
   Vetores das palavras projetados em 2D ou 3D.
   Requer apenas o stage "embed" — disponível na Etapa 05. */
function PlotlyWordMap({ backend, wordMapConfig }) {
  const { t, i18n: i18nInst } = useTranslation("viz");
  const { t: tn } = useTranslation("netui");
  const rotularTermo = useVocabularyLabel();
  const divRef = useRef(null);
  const plotlyRef = useRef(null);
  const soltarPontosRef = useRef(null);
  const soltarRotulosRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [mapData, setMapData] = useState(null);
  const [termoAberto, setTermoAberto] = useState(null);
  // Vizinhos já consultados, por escopo e termo. Valem para os filtros
  // destes dados; filtro novo traz dados novos e um cache vazio.
  const vizinhosCache = useMemo(() => new Map(), [mapData]);

  // Balão e clique do termo (src/plot_tips.js), lidos por ref: máscara e
  // idioma mudam o balão sem remontar a figura. O clique abre os termos
  // mais próximos, que o backend calcula: no pacote de resultados não há
  // vizinhos, e o mapa fica só com o balão.
  const comVizinhos = !backend?.standalone;
  const balaoRef = useRef(() => null);
  balaoRef.current = (alvo) => balaoDoTermo(alvo, {
    t: tn, rotularTermo, doCorpus: true, acaoDoClique: comVizinhos ? tn("cards.nearestTerms") : null,
  });

  // Só os parâmetros de CÁLCULO (seleção do vocabulário e projeção)
  // refazem a requisição; fonte, dimensões e idioma só remontam a
  // figura local (src/charts/word_map.js).
  const {
    dims, minN, maxN, topN, fontSizeMin, fontSizeMax,
    width = null, height = null, reduzirExtremos,
    limiteRotulos = LIMITE_VISIVEIS_PADRAO, folgaRotulos = null, escalaPontos = 1, opacidadePontos,
  } = wordMapConfig || {};
  const calcKey = JSON.stringify({ dims, minN, maxN, topN, reduzirExtremos });
  const buildKey = JSON.stringify({ fontSizeMin, fontSizeMax, width, height, limiteRotulos, folgaRotulos, escalaPontos, opacidadePontos });

  useEffect(() => {
    const pid = backend?.project?.id;
    if (!pid || !wordMapConfig) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMapData(null);
    setTermoAberto(null);
    backend.api
      .getWordMapData(pid, { dims: dims ?? 2, minN, maxN, topN, reduzirExtremos })
      .then((data) => {
        if (!cancelled) setMapData(data);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message || String(e));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [backend?.project?.id, calcKey]);

  useEffect(() => {
    if (!mapData) return;
    let cancelled = false;
    const fig = buildWordMapFigure(mapData, { rotularTermo, fontSizeMin, fontSizeMax, escalaPontos, opacidadePontos, width, height: height ?? fillHeight(divRef.current) });
    importarPlotly().then((Plotly) => {
      if (cancelled) return;
      plotlyRef.current = Plotly;
      if (divRef.current) {
        divRef.current.dataset.fillHeight = height == null ? "1" : "";
        const { layout, config } = plotlyView(fig, {
          width,
          height,
        });
        // Depois do ``react`` resolver: só aí o Plotly instalou o emissor
        // de eventos no div.
        Plotly.react(divRef.current, fig.data, layout, config).then(() => {
          if (cancelled || !divRef.current) return;
          soltarPontosRef.current?.();
          const soltarPontos = attachPlotPoints(divRef.current, {
            alvos: fig.alvos,
            balao: (alvo) => balaoRef.current(alvo),
            aoClicar: (alvo) => (comVizinhos ? setTermoAberto(alvo.label) : false),
            clicavel: () => comVizinhos,
          });
          const soltarGestos = ligarGestosPlotly(divRef.current);
          soltarPontosRef.current = () => {
            soltarPontos();
            soltarGestos();
          };
          soltarRotulosRef.current?.();
          soltarRotulosRef.current = ligarRotulos(Plotly, divRef.current, fig.rotulos, {
            limite: limiteRotulos,
            folga: FOLGAS_ROTULO[folgaRotulos] ?? FOLGA_ROTULO_PADRAO,
          });
        });
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
      soltarPontosRef.current?.();
      soltarPontosRef.current = null;
      soltarRotulosRef.current?.();
      soltarRotulosRef.current = null;
      if (divRef.current && plotlyRef.current) {
        try { plotlyRef.current.purge(divRef.current); } catch (_) {}
      }
    };
  }, [mapData, buildKey, i18nInst.language, rotularTermo]);

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: "var(--mono)", fontSize: 12, color: "#c33" }}>
        {t("wordMap.loadError", { message: error })}
      </div>
    );
  }

  return (
    // Ocupa a altura inteira da área do mapa (que centraliza o conteúdo):
    // é dela que o ``fillHeight`` mede o espaço livre.
    <div style={{ width: "100%", overflowX: "auto", alignSelf: "stretch" }}>
      {loading && (
        <div className="nota-painel">
          {t("wordMap.computing")}
        </div>
      )}
      <div ref={divRef} style={{ minWidth: 400, minHeight: 440 }} />
      <VocabularyCoverage termos={mapData?.words} />
      {termoAberto != null && (
        <WordNeighborsModal
          backend={backend}
          word={termoAberto}
          filtros={{ minN, maxN, topN }}
          cache={vizinhosCache}
          onClose={() => setTermoAberto(null)}
        />
      )}
    </div>
  );
}


export {
  Dendrogram,
  HighlightedTexts,
  PlotlyAfc,
  PlotlyDendrogram,
  PlotlySemanticMap,
  PlotlyTimeSeries,
  PlotlyWordMap,
  TopicDetailLive,
  TopicChi2Stats,
  TopicMetadataVariables,
  TopicUnderrepresented,
  TopicVocabulary,
  TopicWordcloud,
  UmapViz,
  plotlyView,
};
