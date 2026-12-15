// refine/outliers_tab.jsx — aba "Outliers" da Etapa 07
//
// Operação one-shot: move os documentos do tópico -1 para o tópico de
// centroide mais próximo, desde que o cosseno até ele (no espaço original
// centralizado, de −1 a 1) alcance o limiar τ. É a regra do BERTopic
// (``reduce_outliers``, estratégia ``embeddings``). O τ começa na
// referência da prévia: o p20 do cosseno dos documentos já classificados
// ao próprio tópico, isto é, o valor que 80% deles alcançam. Na tela ele
// aparece por extenso, nunca como "p20".
// Backend: ``POST /refine/outliers``, desfeito por ``.../outliers/restore``
// enquanto nenhuma fusão ou exclusão tiver rodado depois.
//
// O histograma é o próprio controle: clicar ou arrastar nele move o
// limiar, e o campo numérico da barra aceita o valor exato. O eixo x
// acompanha as similaridades reais, porque um eixo fixo empilhava tudo
// que ficasse abaixo do seu mínimo na primeira barra. Cossenos negativos
// ficam na primeira barra: o τ vai de 0 a 1.

import React from "react";
import { useTranslation } from "react-i18next";

import { baixarHistogramaDeOutliers } from "../../exports/graficos_proprios.js";
import { imagemDoSvg } from "../../exports/imagem_svg.js";
import { FORMATOS_DE_DADOS, MenuDeDownload } from "../../exports/menu_de_download.jsx";
import i18n, { decimal, localeUi } from "../../i18n/index.js";
import { numeroDeExibicao } from "../../topicos.js";
import { NumeroDuasCasas, PlayIcon, RefinePane, noteStyle } from "./shared.jsx";

// Faixa do eixo x: das similaridades reais, arredondada a 0,05 para fora,
// com pelo menos 0,10 de largura e nunca além de 1.
function faixaDoEixo(similaridades) {
  const menor = Math.min(...similaridades);
  const maior = Math.max(...similaridades);
  let xMin = Math.max(0, Math.floor(menor * 20) / 20);
  let xMax = Math.min(1, Math.ceil(maior * 20) / 20);
  if (xMax - xMin < 0.1) {
    xMax = Math.min(1, xMin + 0.1);
    xMin = Math.max(0, xMax - 0.1);
  }
  return [xMin, xMax];
}

// Que porcentagem dos documentos classificados tem cosseno ao próprio
// tópico abaixo de ``tau``, interpolando entre os percentis 0 a 100 que a
// prévia traz. Nulo sem percentis.
function fracaoAbaixo(quantis, tau) {
  if (!quantis || quantis.length < 2) return null;
  const ultimo = quantis.length - 1;
  if (tau <= quantis[0]) return 0;
  if (tau >= quantis[ultimo]) return 100;
  let i = 0;
  while (i < ultimo - 1 && quantis[i + 1] <= tau) i += 1;
  const passo = quantis[i + 1] - quantis[i];
  const dentro = passo > 0 ? (tau - quantis[i]) / passo : 0;
  return ((i + dentro) / ultimo) * 100;
}

// Similaridades ao centroide mais próximo de cada documento não
// classificado, pedidas uma vez por montagem: elas não dependem do
// limiar, então mexer nele não custa ida ao servidor.
function usePreviaDeOutliers(backend, ativo) {
  const [dados, setDados] = React.useState(null);
  const [erro, setErro] = React.useState(null);
  React.useEffect(() => {
    if (!ativo) return undefined;
    let cancelado = false;
    backend.api
      .getOutliersPreview(backend.project.id)
      .then((res) => !cancelado && setDados(res))
      .catch((e) => !cancelado && setErro(e.message || String(e)));
    return () => {
      cancelado = true;
    };
  }, [backend.project.id, ativo]);
  return { dados, erro };
}

// Depois da redução: o limiar usado, o total realocado e quantos
// documentos cada tópico recebeu, do que mais recebeu ao que menos. A
// contagem por tópico só vem enquanto a redução pode ser desfeita (depois,
// uma fusão ou exclusão renumerou os tópicos); sem ela, fica a linha.
function ResumoDaReducao({ rs, topics }) {
  const { t } = useTranslation("modeling");
  const fmt = (v) => v.toLocaleString(localeUi());
  const recebidos = rs.outliers_reassigned || {};
  const titulos = Object.fromEntries(((topics && topics.topics) || []).map((tp) => [tp.n, tp.label]));
  const linhas = Object.entries(recebidos)
    .map(([n, docs]) => ({ n: Number(n), docs }))
    .sort((a, b) => b.docs - a.docs || a.n - b.n);
  const total = linhas.reduce((s, l) => s + l.docs, 0);
  const partes = [
    rs.outlier_threshold != null && t("refine.outliers.thresholdUsed", { value: decimal(rs.outlier_threshold) }),
    linhas.length > 0 && t("refine.outliers.reassignedTotal", { count: total, n: fmt(total) }),
  ].filter(Boolean);
  return (
    <div className="outliers-summary">
      {partes.length > 0 && <div className="refine-pane-sub mono">{partes.join(" · ")}</div>}
      {linhas.length > 0 && (
        <table className="app-table app-table--zebra outliers-summary-table">
          <thead>
            <tr>
              <th style={{ width: 48, textAlign: "right" }}>{t("refine.outliers.colTopic")}</th>
              <th>{t("refine.outliers.colLabel")}</th>
              <th style={{ width: 110, textAlign: "right" }}>{t("refine.outliers.colReceived")}</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.n}>
                <td className="mono" style={{ textAlign: "right" }}>{numeroDeExibicao(l.n)}</td>
                <td>{titulos[l.n] || ""}</td>
                <td className="mono" style={{ textAlign: "right" }}>+{fmt(l.docs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Aba inteira: a barra com o limiar e o botão, e o histograma no corpo.
function OutliersTab({ backend, rs, topics, refineState, update, pending, cardError, cardSuccess, onRun, onRestore }) {
  const { t } = useTranslation("modeling");
  const reduzido = !!rs.outliers_reduced;
  const { dados, erro } = usePreviaDeOutliers(backend, !reduzido && !rs.metodo_chd);
  const referencia = dados?.reference ?? null;
  const limiar = refineState.outlierThreshold ?? referencia ?? 0;
  const sims = (dados && dados.best_similarities) || [];
  const total = dados ? dados.n_outliers : 0;
  const realocados = sims.filter((s) => s >= limiar).length;
  const fmt = (v) => v.toLocaleString(localeUi());
  const setLimiar = (v) => update({ outlierThreshold: Math.round(Math.max(0, Math.min(1, v)) * 100) / 100 });
  // Sem τ escolhido, parte da referência assim que a prévia chega.
  React.useEffect(() => {
    if (refineState.outlierThreshold == null && referencia != null) setLimiar(referencia);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referencia]);

  const help = {
    what: t("refine.help.outliers.what"),
  };

  if (reduzido) {
    const antes = (rs.n_total_before_outlier_reduction ?? 0) - (rs.n_classified_before_outlier_reduction ?? 0);
    const depois = (topics?.n_documents ?? 0) - (topics?.n_classified ?? 0);
    return (
      <RefinePane
        key="reduzido"
        title={t("refine.outliers.title")}
        help={help}
        info={
          <span title={rs.can_restore_outliers ? undefined : t("refine.outliers.cannotUndoTitle")}>
            {t("refine.outliers.reducedInfo", { before: fmt(antes), after: fmt(depois) })}
            {" · "}
            {rs.can_restore_outliers ? (
              <button type="button" className="link-acao" onClick={onRestore} disabled={pending.outliers}>
                {pending.outliers ? `↻ ${t("refine.applying")}` : t("refine.outliers.restoreLink")}
              </button>
            ) : (
              t("refine.outliers.cannotUndo")
            )}
          </span>
        }
        success={cardSuccess.outliers}
        error={cardError.outliers}
        draft="reduzido"
      >
        <ResumoDaReducao rs={rs} topics={topics} />
      </RefinePane>
    );
  }

  // Com a CHD não há redução dos não classificados: as classes não vêm de
  // similaridade entre vetores.
  if (rs.metodo_chd) {
    return (
      <RefinePane key="chd" title={t("refine.outliers.title")} help={help} draft="chd">
        <div style={noteStyle}>{t("refine.outliers.chdUnavailable")}</div>
      </RefinePane>
    );
  }

  return (
    <RefinePane
      key="escolha"
      title={t("refine.outliers.title")}
      help={help}
      acao={
        (!dados || sims.length > 0) && (
          <MenuDeDownload
            size={13}
            aguardando={!dados}
            oQue={t("refine.outliers.title")}
            imagem={imagemDoSvg(i18n.t("exports:files.outliersHistogram"), ".refine-pane")}
            dados={{
              formatos: FORMATOS_DE_DADOS,
              baixar: (formato) =>
                baixarHistogramaDeOutliers(
                  backend,
                  { similaridades: sims, topicos: dados.best_topics || [], limiar, referencia },
                  formato,
                ),
            }}
          />
        )
      }
      info={
        dados && total > 0 && (
          <label className="outliers-field">
            {t("refine.outliers.minSimilarity")}
            <NumeroDuasCasas min={0} max={1} value={limiar} onChange={setLimiar} />
            <span>{t("refine.outliers.unclassified", { count: total, n: fmt(total) })}</span>
          </label>
        )
      }
      actions={
        <button className="btn primary compact" onClick={onRun} disabled={pending.outliers || !realocados}>
          {pending.outliers
            ? `↻ ${t("refine.applying")}`
            : (
              <>
                <PlayIcon />
                {t("refine.outliers.reassignN", { n: fmt(realocados) })}
              </>
            )}
        </button>
      }
      success={cardSuccess.outliers}
      error={cardError.outliers || erro}
      draft={String(limiar)}
    >
      {!dados ? (
        !erro && <div className="nota-painel nota-painel--compacta">{t("refine.hist.calculating")}</div>
      ) : total === 0 || !sims.length ? (
        <div style={noteStyle}>{t("refine.hist.noOutliers")}</div>
      ) : (
        <Histograma
          similaridades={sims}
          limiar={limiar}
          referencia={referencia}
          quantis={dados.member_quantiles}
          onLimiar={setLimiar}
        />
      )}
    </RefinePane>
  );
}

// Histograma das similaridades, em SVG puro. As barras à direita do
// limiar (vão mudar de tópico) levam a cor de destaque; as da esquerda
// ficam apagadas. Clicar ou arrastar em qualquer ponto da área move o
// limiar para a similaridade daquele x. O limiar leva um rótulo que anda
// com a linha, numa faixa acima das barras: o cosseno e que porcentagem
// dos classificados fica abaixo dele. A referência (20%) é só o valor
// inicial e não tem marca: entra na faixa do eixo para o limiar inicial
// caber nele. O desenho é em px reais (largura medida, altura e fontes
// fixas), não num viewBox esticado: assim a escala da interface aumenta o
// texto e a altura, em vez de o gráfico ficar sempre do mesmo tamanho.
function Histograma({ similaridades, limiar, referencia, quantis, onLimiar }) {
  const { t } = useTranslation("modeling");
  const svgRef = React.useRef(null);
  const caixaRef = React.useRef(null);
  const largura = useLargura(caixaRef);
  const arrastando = React.useRef(false);
  const [xMin, xMax] = faixaDoEixo(referencia != null ? [...similaridades, referencia] : similaridades);
  const nBins = 25;
  const binWidth = (xMax - xMin) / nBins;
  const bins = new Array(nBins).fill(0);
  for (const sim of similaridades) {
    const idx = Math.min(nBins - 1, Math.max(0, Math.floor((sim - xMin) / binWidth)));
    bins[idx] += 1;
  }
  const maxCount = Math.max(...bins, 1);

  const W = Math.max(360, largura);
  const H = 300;
  const padL = 40;
  const padR = 20;
  const padT = 64;
  const padB = 46;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const xOf = (sim) => padL + ((sim - xMin) / (xMax - xMin)) * chartW;
  const limiarX = xOf(Math.min(Math.max(limiar, xMin), xMax));
  const ticks = Array.from({ length: 6 }, (_, i) => xMin + ((xMax - xMin) * i) / 5);
  const pct = fracaoAbaixo(quantis, limiar);
  const linha1 = t("refine.hist.thresholdCos", { value: decimal(limiar) });
  const linha2 = pct == null ? null : t("refine.hist.thresholdShare", { pct: Math.round(pct) });
  const rotuloW = Math.min(chartW, Math.max(linha1.length * 8.6, linha2 ? linha2.length * 7.3 : 0) + 20);
  const rotuloH = linha2 ? 42 : 24;
  const rotuloX = Math.min(Math.max(limiarX - rotuloW / 2, padL), padL + chartW - rotuloW);

  const mover = (e) => {
    const svg = svgRef.current;
    if (!svg || !svg.getScreenCTM) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    onLimiar(xMin + ((p.x - padL) / chartW) * (xMax - xMin));
  };

  return (
    <div className="outliers-hist" ref={caixaRef}>
      <svg ref={svgRef} data-exportar width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: "block", maxWidth: "100%" }}>
        <text x={padL - 6} y={padT + 4} textAnchor="end" fontFamily="var(--mono)" fontSize="11" fill="var(--ink-3)">
          {maxCount}
        </text>
        <text x={padL - 6} y={padT + chartH} textAnchor="end" fontFamily="var(--mono)" fontSize="11" fill="var(--ink-3)">
          0
        </text>

        {bins.map((count, i) => {
          const x = padL + i * (chartW / nBins);
          const barW = chartW / nBins - 1;
          const h = (count / maxCount) * chartH;
          const y = padT + chartH - h;
          const muda = xMin + (i + 0.5) * binWidth >= limiar;
          return (
            <g key={i}>
              <rect x={x} y={y} width={barW} height={h} fill={muda ? "var(--accent)" : "#bdb6b8"} opacity={muda ? 0.85 : 0.55} />
              {count > 0 && (
                <text x={x + barW / 2} y={y - 3} textAnchor="middle" fontFamily="var(--mono)" fontSize="11" fill="var(--ink-3)">
                  {count}
                </text>
              )}
            </g>
          );
        })}

        <line x1={limiarX} y1={4 + rotuloH} x2={limiarX} y2={padT + chartH} stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="4 3" />
        <g>
          <rect x={rotuloX} y={4} width={rotuloW} height={rotuloH} rx={3} fill="var(--ink)" />
          <text x={rotuloX + rotuloW / 2} y={21} textAnchor="middle" fontFamily="var(--mono)" fontSize="14" fontWeight="700" fill="#fff">
            {linha1}
          </text>
          {linha2 && (
            <text x={rotuloX + rotuloW / 2} y={38} textAnchor="middle" fontFamily="var(--mono)" fontSize="12" fill="#fff" opacity="0.85">
              {linha2}
            </text>
          )}
        </g>

        <line x1={padL} y1={padT + chartH} x2={padL + chartW} y2={padT + chartH} stroke="var(--ink-3)" strokeWidth="1" />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={xOf(v)} y1={padT + chartH} x2={xOf(v)} y2={padT + chartH + 4} stroke="var(--ink-3)" />
            <text x={xOf(v)} y={padT + chartH + 18} textAnchor="middle" fontFamily="var(--mono)" fontSize="11" fill="var(--ink-3)">
              {decimal(v)}
            </text>
          </g>
        ))}
        <text x={padL + chartW / 2} y={H - 6} textAnchor="middle" fontFamily="var(--mono)" fontSize="12" fill="var(--ink-3)">
          {t("refine.hist.xAxis")}
        </text>

        <rect
          x={padL}
          y={0}
          width={chartW}
          height={padT + chartH + 20}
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
      </svg>
    </div>
  );
}

// Largura útil do elemento em px, acompanhando o redimensionamento e a
// escala da interface (com zoom maior, cabem menos px CSS na mesma tela).
function useLargura(ref) {
  const [largura, setLargura] = React.useState(720);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const observador = new ResizeObserver(([entrada]) => setLargura(Math.floor(entrada.contentRect.width) || 720));
    observador.observe(el);
    return () => observador.disconnect();
  }, [ref]);
  return largura;
}

export { OutliersTab, faixaDoEixo, fracaoAbaixo };
