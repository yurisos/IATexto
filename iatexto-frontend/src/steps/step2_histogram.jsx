// step2_histogram.jsx — histograma de tamanho da Etapa 02, em ocorrências.
//
// Duas visões. Sentenças: as barras cheias são as
// unidades que a janela recebeu na última execução (já ajustadas) e o
// contorno é a distribuição original; as zonas abaixo do mín e acima do
// máx são faixas de fundo, com marcas arrastáveis que editam os campos.
// Rodou o ajuste, as barras de fora somem e as de dentro crescem.
// Documentos: o resultado da segmentação. Os dados são contagens
// ``{"ocorrências": quantos}`` gravadas pela etapa, então mover mín e máx
// recalcula as contagens aqui, sem ida ao servidor. Mesmo idioma visual do
// histograma da aba Outliers (SVG puro, marca tracejada).

import React from "react";
import { Trans, useTranslation } from "react-i18next";

import { baixarHistogramaDaSegmentacao } from "../exports/graficos_proprios.js";
import { imagemDoSvg } from "../exports/imagem_svg.js";
import { FORMATOS_DE_DADOS, MenuDeDownload } from "../exports/menu_de_download.jsx";
import { HelpTip } from "../orchestration/primitives.jsx";
import i18n, { localeUi } from "../i18n/index.js";
import { SplitHandle, useSplit } from "../split.jsx";

// O desenho é em px reais (largura medida, altura da alça, fontes fixas),
// não num viewBox esticado, como no histograma da aba Outliers: assim a
// escala da interface aumenta o texto e as marcas, em vez de o gráfico
// encolher quando a coluna tem menos px CSS.
const LARGURA_MIN = 360;
const PAD_L = 48;
const PAD_R = 16;
const PAD_T = 60;
const PAD_B = 40;
const FONTE = 11;
const BARRA = "#bdb6b8";
// Máximo de barras: largas o bastante para levar a contagem em cima.
const MAX_BARRAS = 30;
// Altura do gráfico em px, arrastável pela alça abaixo dele e lembrada
// como os divisores das colunas (duplo clique volta ao padrão).
const ALTURA = { initial: 300, min: 200, max: 640, step: 10 };

// Estilos locais: a moldura é a mesma do ``.outliers-hist``.
const S = {
  caixa: { border: "1px solid var(--line)", background: "#fff", padding: "10px 12px 6px", userSelect: "none" },
  cabeca: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "4px 14px", flexWrap: "wrap" },
  esquerda: { display: "flex", alignItems: "center", gap: 10, fontSize: 12, fontWeight: 600 },
  defasado: { fontFamily: "var(--mono)", fontSize: "var(--fs-meta)", fontWeight: 400, color: "var(--state-warn-ink)", background: "var(--state-warn-bg)", border: "1px solid var(--state-warn-line)", padding: "1px 6px" },
  contagens: { display: "flex", flexWrap: "wrap", gap: "2px 12px", fontFamily: "var(--mono)", fontSize: "var(--fs-meta)", color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" },
  amostra: { display: "inline-block", width: 8, height: 8, marginRight: 4, verticalAlign: "baseline" },
  contorno: { display: "inline-block", marginRight: 4, verticalAlign: "baseline", overflow: "visible" },
  // À direita, na mesma região do olhar das contagens do cabeçalho.
  info: { fontFamily: "var(--mono)", fontSize: "var(--fs-meta)", color: "var(--ink-3)", fontVariantNumeric: "tabular-nums", textAlign: "right" },
};

// Pares [ocorrências, quantos] em ordem crescente.
function pares(dist) {
  return Object.entries(dist || {})
    .map(([k, v]) => [Number(k), v])
    .sort((a, b) => a[0] - b[0]);
}

// Valor no percentil ``p`` (0–1) de uma distribuição em pares.
function percentil(ps, p) {
  const total = ps.reduce((s, [, v]) => s + v, 0);
  let acumulado = 0;
  for (const [k, v] of ps) {
    acumulado += v;
    if (acumulado >= p * total) return k;
  }
  return ps.length ? ps[ps.length - 1][0] : 0;
}

// Passo "redondo" para os ticks do eixo.
function passoRedondo(bruto) {
  return [5, 10, 20, 25, 50, 100, 200, 250, 500].find((p) => p >= bruto) || 1000;
}

// Eixo x a partir só dos DADOS (não dos limites): até 100 ocorrências ou
// o percentil 99,5, o que for maior, sem passar da maior sentença; o resto
// se empilha na última barra. Assim arrastar o máx não reescala o gráfico,
// e o arrasto para no fim do eixo. Cada barra junta ``largura``
// ocorrências, divisor do passo dos ticks, para caberem até
// ``MAX_BARRAS`` barras, como no histograma da aba Outliers.
function eixo(ps) {
  const maior = ps.length ? ps[ps.length - 1][0] : 20;
  const alvo = Math.max(Math.min(Math.max(percentil(ps, 0.995), 100), maior), 10);
  const tick = passoRedondo(alvo / 5);
  const teto = Math.ceil(alvo / tick) * tick;
  const largura = [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((c) => tick % c === 0 && teto / c <= MAX_BARRAS) || tick;
  return { teto, tick, largura };
}

// Totais da visão Sentenças com os limites atuais.
function resumoDeSentencas(ps, u) {
  const r = { total: 0, curtas: 0, longas: 0, excluidas: 0, ocorrencias: 0, ocorrenciasExcluidas: 0 };
  for (const [n, v] of ps) {
    r.total += v;
    r.ocorrencias += n * v;
    const curta = n < u.sentenceMin && u.shortSentences !== "keep";
    const longa = n > u.sentenceMax && u.longSentences !== "keep";
    if (curta) r.curtas += v;
    if (longa) r.longas += v;
    if ((curta && u.shortSentences === "exclude") || (longa && u.longSentences === "exclude")) {
      r.excluidas += v;
      r.ocorrenciasExcluidas += n * v;
    }
  }
  return r;
}

// Menor, mediano, médio e maior documento da última execução, em
// ocorrências; a média sai dos pares (tamanho, quantidade) da distribuição.
function tamanhosDeDocumentos(dist) {
  const ps = pares(dist && dist.documentos);
  if (!ps.length) return null;
  const total = ps.reduce((s, [, c]) => s + c, 0);
  const soma = ps.reduce((s, [n, c]) => s + n * c, 0);
  return { menor: ps[0][0], mediana: percentil(ps, 0.5), media: total ? soma / total : 0, maior: ps[ps.length - 1][0] };
}

// Cor de fundo da zona de um lado, pelo tratamento.
function corDaZona(tratamento) {
  if (tratamento === "exclude") return "url(#seg-hachura)";
  return tratamento === "merge" ? "var(--teal)" : "var(--accent)";
}

// Ícone de download do histograma: a imagem como está e a distribuição da
// visão da tela.
function DownloadDoHistograma({ backend, sentencas, original, ajustadas, unit }) {
  const { t } = useTranslation("preparation");
  return (
    <MenuDeDownload
      size={13}
      oQue={t("unit.hist.title")}
      imagem={imagemDoSvg(rotuloDoArquivo(), "[data-grafico]")}
      dados={
        backend?.project?.id
          ? {
              formatos: FORMATOS_DE_DADOS,
              baixar: (formato) =>
                baixarHistogramaDaSegmentacao(backend, { sentencas, original, ajustadas, unit }, formato),
            }
          : undefined
      }
    />
  );
}

// Código do histograma no nome do arquivo.
function rotuloDoArquivo() {
  return i18n.t("exports:files.segmentationHistogram");
}

// Cabeçalho, contagens, SVG e a linha de controle da pontuação.
function HistogramaSegmentacao({ stats, unit, lineBreak, stale, onLimites, onAbrirExcluidos, backend }) {
  const { t } = useTranslation("preparation");
  const [visao, setVisao] = React.useState("sentences");
  const dist = (stats && stats.distribuicao) || {};
  const temSentencas = !!dist.sentencas && unit.applyWindow;
  const v = temSentencas ? visao : "documents";
  const fmt = (n) => n.toLocaleString(localeUi());
  const pct = (x) => (x * 100).toLocaleString(localeUi(), { maximumFractionDigits: 1 }) + "%";
  const defasado = stale || (v === "sentences" && stats.quebra_de_linha !== lineBreak);
  const original = pares(v === "sentences" ? dist.sentencas : dist.documentos);
  const ajustadas = v === "sentences" && dist.sentencas_ajustadas ? pares(dist.sentencas_ajustadas) : null;
  const altura = useSplit("unit-hist-barras", ALTURA);
  const areaRef = React.useRef(null);
  const largura = useLargura(areaRef);

  return (
    <div style={S.caixa} data-grafico>
      <div style={S.cabeca}>
        <div style={S.esquerda}>
          <HelpTip title={t("unit.hist.title")} content={{ what: t("unit.hist.what")  }} />
          {original.length > 0 && (
            <DownloadDoHistograma
              backend={backend}
              sentencas={v === "sentences"}
              original={original}
              ajustadas={ajustadas}
              unit={unit}
            />
          )}
          {temSentencas && (
            <div className="segmented segmented--small">
              {["sentences", "documents"].map((k) => (
                <button key={k} className={v === k ? "active" : ""} onClick={() => setVisao(k)}>
                  {t(`unit.hist.${k}`)}
                </button>
              ))}
            </div>
          )}
          {defasado && <span style={S.defasado}>{t("unit.hist.stale")}</span>}
        </div>
        <div style={S.contagens}>
          {v === "sentences" ? (
            <ExcluidasDeSentencas ps={original} unit={unit} fmt={fmt} pct={pct} onAbrirExcluidos={onAbrirExcluidos} />
          ) : (
            <span>
              <Trans
                t={t}
                i18nKey="unit.hist.documentsCount"
                count={stats.n_segmentos}
                values={{ n: fmt(stats.n_segmentos), median: fmt(percentil(original, 0.5)) }}
                components={{ b: <b /> }}
              />
            </span>
          )}
        </div>
      </div>
      {v === "sentences" && (
        <div style={{ ...S.contagens, marginTop: 4 }}>
          <ContagensDeSentencas ps={original} unit={unit} fmt={fmt} contorno={!!ajustadas} />
        </div>
      )}
      {original.length > 0 && (
        <>
          <div ref={areaRef}>
            <Grafico
              original={original}
              cheias={ajustadas || original}
              unit={unit}
              sentencas={v === "sentences"}
              onLimites={onLimites}
              fmt={fmt}
              alturaPx={altura.value}
              larguraPx={largura}
            />
          </div>
          <SplitHandle split={altura} containerRef={areaRef} toValue={(y) => y} axis="y" />
        </>
      )}
      {!temSentencas && unit.applyWindow && <div style={S.info}>{t("unit.hist.noSentences")}</div>}
    </div>
  );
}

// Contagens da visão Sentenças, numa linha abaixo do cabeçalho: total,
// legenda do contorno e o que ficou fora da faixa.
function ContagensDeSentencas({ ps, unit, fmt, contorno }) {
  const { t } = useTranslation("preparation");
  const r = resumoDeSentencas(ps, unit);
  const amostra = (tratamento) => (
    <span style={{ ...S.amostra, background: tratamento === "exclude" ? "#a39a9d" : corDaZona(tratamento), opacity: 0.6 }} />
  );
  return (
    <>
      <span>
        <Trans t={t} i18nKey="unit.hist.sentencesCount" count={r.total} values={{ n: fmt(r.total) }} components={{ b: <b /> }} />
      </span>
      {contorno && (
        <span>
          <svg width="14" height="8" style={S.contorno} aria-hidden="true">
            <path d="M0.5,8 V3.5 H7 V0.5 H13.5 V8" fill="none" stroke="var(--ink-3)" strokeWidth="1" opacity="0.7" />
          </svg>
          {t("unit.hist.outline")}
        </span>
      )}
      {unit.shortSentences !== "keep" && (
        <span>
          {amostra(unit.shortSentences)}
          <Trans t={t} i18nKey="unit.hist.below" values={{ n: fmt(r.curtas) }} components={{ b: <b /> }} />
        </span>
      )}
      {unit.longSentences !== "keep" && (
        <span>
          {amostra(unit.longSentences)}
          <Trans t={t} i18nKey="unit.hist.above" values={{ n: fmt(r.longas) }} components={{ b: <b /> }} />
        </span>
      )}
    </>
  );
}

// Peso do excluído na visão Sentenças, à direita do título (onde a visão
// Documentos mostra o total). Clicar abre a lista de trechos excluídos.
function ExcluidasDeSentencas({ ps, unit, fmt, pct, onAbrirExcluidos }) {
  const { t } = useTranslation("preparation");
  const r = resumoDeSentencas(ps, unit);
  if (r.excluidas <= 0) return null;
  return (
    <span
      role={onAbrirExcluidos ? "button" : undefined}
      onClick={onAbrirExcluidos}
      title={onAbrirExcluidos ? t("unit.excludedModal.openTitle") : undefined}
      style={onAbrirExcluidos ? { cursor: "pointer", textDecoration: "underline dotted", textUnderlineOffset: 3 } : undefined}
    >
      <Trans
        t={t}
        i18nKey="unit.hist.excluded"
        count={r.excluidas}
        values={{ n: fmt(r.excluidas), pct: pct(r.ocorrenciasExcluidas / Math.max(1, r.ocorrencias)) }}
        components={{ b: <b /> }}
      />
    </span>
  );
}

// Largura útil do elemento em px CSS, acompanhando o redimensionamento e a
// escala da interface (com zoom maior, cabem menos px CSS na mesma tela).
function useLargura(ref) {
  const [largura, setLargura] = React.useState(720);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const observador = new ResizeObserver(([entrada]) => setLargura(Math.floor(entrada.contentRect.width) || 720));
    observador.observe(el);
    return () => observador.disconnect();
  });
  return largura;
}

// Contagem por barra, separada pelo destino: ``dentro`` da faixa,
// ``curta`` (abaixo do mín) ou ``longa`` (acima do máx). Fora da visão
// Sentenças, ou com o lado em "manter", tudo conta como dentro.
function agrupar(ps, nBins, largura, unit, sentencas) {
  const bins = Array.from({ length: nBins }, () => ({ dentro: 0, curta: 0, longa: 0, total: 0 }));
  for (const [n, q] of ps) {
    const b = bins[Math.min(nBins - 1, Math.floor(n / largura))];
    const curta = sentencas && unit.shortSentences !== "keep" && n < unit.sentenceMin;
    const longa = sentencas && unit.longSentences !== "keep" && n > unit.sentenceMax;
    b[curta ? "curta" : longa ? "longa" : "dentro"] += q;
    b.total += q;
  }
  return bins;
}

// Cor da parte de fora da faixa, pelo tratamento do lado.
function corDaBarra(tratamento) {
  if (tratamento === "exclude") return "url(#seg-hachura-barra)";
  return tratamento === "merge" ? "var(--teal)" : "var(--accent)";
}

// Rótulo de uma marca, em caixa com a cor dela que anda com a linha, como
// o do limiar na aba Outliers: o limite e quantas sentenças ficam fora. O
// mín se abre para a esquerda da linha e o máx para a direita, sempre
// dentro da área do gráfico.
function RotuloDaMarca({ m, fmt, esquerda, direita }) {
  const linha2 = m.chave === "max" ? `${fmt(m.fora)} →` : `← ${fmt(m.fora)}`;
  const w = Math.max(m.rotulo.length * 8.4, linha2.length * 7.3) + 16;
  const x = Math.min(Math.max(m.chave === "min" ? m.x - w : m.x, esquerda), direita - w);
  return (
    <g>
      <rect x={x} y={4} width={w} height={40} rx={3} fill={m.cor} />
      <text x={x + w / 2} y={20} textAnchor="middle" fontFamily="var(--mono)" fontSize="13" fontWeight="700" fill="#fff">
        {m.rotulo}
      </text>
      <text x={x + w / 2} y={36} textAnchor="middle" fontFamily="var(--mono)" fontSize={FONTE} fill="#fff" opacity="0.9">
        {linha2}
      </text>
    </g>
  );
}

// O SVG. Na visão Sentenças, clicar ou arrastar move a marca ativa mais
// próxima (mín ou máx), sem passar do fim do eixo; a marca do lado em
// "manter" não aparece. As barras empilham o que fica na faixa (cinza) e
// o que sai dela, na cor do tratamento; as contagens vão em cima quando
// todas cabem na largura das barras (nunca só algumas).
function Grafico({ original, cheias, unit, sentencas, onLimites, fmt, alturaPx, larguraPx }) {
  const { t } = useTranslation("preparation");
  const svgRef = React.useRef(null);
  const W = Math.max(LARGURA_MIN, larguraPx);
  const H = alturaPx;
  const CHART_W = W - PAD_L - PAD_R;
  const CHART_H = H - PAD_T - PAD_B;
  const arrastando = React.useRef(null);
  const { teto, tick, largura } = eixo(original);
  const nBins = Math.floor(teto / largura) + 1;
  const fim = nBins * largura;
  const barras = agrupar(cheias, nBins, largura, unit, sentencas);
  const contorno = cheias !== original ? agrupar(original, nBins, largura, unit, sentencas) : null;
  const maxCount = Math.max(...barras.map((b) => b.total), ...(contorno || []).map((b) => b.total), 1);
  const larguraBin = CHART_W / nBins;
  const xOf = (valor) => PAD_L + (Math.min(Math.max(valor, 0), fim) / fim) * CHART_W;
  const altura = (q) => (q ? Math.max(1.5, (q / maxCount) * CHART_H) : 0);
  const base = PAD_T + CHART_H;
  const ticks = [];
  for (let x = 0; x <= teto; x += tick) ticks.push(x);
  const xDoTick = (x) => xOf(x === teto || largura === 1 ? x + largura / 2 : x);
  const r = resumoDeSentencas(original, unit);
  const marcas = sentencas
    ? [
        unit.shortSentences !== "keep" && {
          chave: "min", x: xOf(unit.sentenceMin), cor: "var(--teal)", zona: unit.shortSentences,
          rotulo: `${t("unit.adjust.min")} ${unit.sentenceMin}`, fora: r.curtas,
        },
        unit.longSentences !== "keep" && {
          chave: "max", x: xOf(unit.sentenceMax + 1), cor: "var(--accent)", zona: unit.longSentences,
          rotulo: `${t("unit.adjust.max")} ${unit.sentenceMax}`, fora: r.longas,
        },
      ].filter(Boolean)
    : [];

  const valorDoPonteiro = (e) => {
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const x = pt.matrixTransform(svg.getScreenCTM().inverse()).x;
    return { x, valor: Math.round(((x - PAD_L) / CHART_W) * fim) };
  };
  const mover = (e) => {
    const { valor } = valorDoPonteiro(e);
    const limite = arrastando.current === "max" ? Math.min(valor - 1, teto) : Math.min(valor, teto);
    onLimites(arrastando.current, Math.max(1, limite));
  };
  const contornoPath = contorno
    ? contorno.map((b, i) => `${i ? "L" : "M"}${PAD_L + i * larguraBin},${base - altura(b.total)} L${PAD_L + (i + 1) * larguraBin},${base - altura(b.total)}`).join(" ")
    : null;
  const barW = Math.max(1, larguraBin - 2);
  const cabemContagens = barras.every((b) => !b.total || fmt(b.total).length * 6.7 + 2 <= larguraBin);

  return (
    <svg ref={svgRef} data-exportar width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: "block", maxWidth: "100%" }}>
      <defs>
        <pattern id="seg-hachura" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" fill="#f1eeef" />
          <line x1="0" y1="0" x2="0" y2="5" stroke="#cfc8ca" strokeWidth="2" />
        </pattern>
        <pattern id="seg-hachura-barra" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" fill="#e6e1e2" />
          <line x1="0" y1="0" x2="0" y2="5" stroke="#8f8689" strokeWidth="2" />
        </pattern>
      </defs>
      {marcas.map((m) => (
        <rect
          key={`zona-${m.chave}`}
          x={m.chave === "min" ? PAD_L : m.x}
          y={PAD_T}
          width={Math.max(0, m.chave === "min" ? m.x - PAD_L : PAD_L + CHART_W - m.x)}
          height={CHART_H}
          fill={corDaZona(m.zona)}
          opacity={m.zona === "exclude" ? 0.6 : 0.06}
        />
      ))}
      <text x={PAD_L - 6} y={PAD_T + 4} textAnchor="end" fontFamily="var(--mono)" fontSize={FONTE} fill="var(--ink-3)">
        {fmt(maxCount)}
      </text>
      <text x={PAD_L - 6} y={base} textAnchor="end" fontFamily="var(--mono)" fontSize={FONTE} fill="var(--ink-3)">
        0
      </text>

      {barras.map((b, i) => {
        const x = PAD_L + i * larguraBin + 1;
        const hDentro = altura(b.dentro);
        const hFora = altura(b.total) - hDentro;
        const fora = b.curta ? unit.shortSentences : unit.longSentences;
        return (
          <g key={i}>
            {hDentro > 0 && <rect x={x} y={base - hDentro} width={barW} height={hDentro} fill={BARRA} opacity={0.85} />}
            {hFora > 0 && <rect x={x} y={base - hDentro - hFora} width={barW} height={hFora} fill={corDaBarra(fora)} opacity={0.85} />}
            {cabemContagens && b.total > 0 && (
              <text x={x + barW / 2} y={base - altura(b.total) - 3} textAnchor="middle" fontFamily="var(--mono)" fontSize={FONTE} fill="var(--ink-3)">
                {fmt(b.total)}
              </text>
            )}
          </g>
        );
      })}
      {contornoPath && <path d={contornoPath} fill="none" stroke="var(--ink-3)" strokeWidth="1" opacity="0.7" />}

      <line x1={PAD_L} y1={base} x2={PAD_L + CHART_W} y2={base} stroke="var(--ink-3)" strokeWidth="1" />
      {/* Com barras de uma ocorrência o tick fica no CENTRO da barra do seu
          valor, para as marcas de mín e máx (nas bordas) caírem a meia
          barra dele; com barras largas, na borda em que a faixa começa. O
          último ("100+") fica no centro da barra que junta o resto. */}
      {ticks.map((x) => (
        <g key={x}>
          <line x1={xDoTick(x)} y1={base} x2={xDoTick(x)} y2={base + 4} stroke="var(--ink-3)" />
          <text x={xDoTick(x)} y={base + 17} textAnchor="middle" fontFamily="var(--mono)" fontSize={FONTE} fill="var(--ink-3)">
            {x === teto ? `${x}+` : x}
          </text>
        </g>
      ))}
      <text x={PAD_L + CHART_W / 2} y={H - 4} textAnchor="middle" fontFamily="var(--mono)" fontSize="12" fill="var(--ink-3)">
        {t(sentencas ? "unit.hist.xSentences" : "unit.hist.xDocuments")}
      </text>

      {marcas.map((m) => (
        <g key={m.chave}>
          <line x1={m.x} y1={44} x2={m.x} y2={base} stroke={m.cor} strokeWidth="1.5" strokeDasharray="4 3" />
          <RotuloDaMarca m={m} fmt={fmt} esquerda={PAD_L} direita={PAD_L + CHART_W} />
        </g>
      ))}

      {marcas.length > 0 && (
        <rect
          x={PAD_L}
          y={0}
          width={CHART_W}
          height={base + 20}
          fill="transparent"
          style={{ cursor: "col-resize", touchAction: "none" }}
          onPointerDown={(e) => {
            const { x } = valorDoPonteiro(e);
            const perto = marcas.reduce((a, b) => (Math.abs(a.x - x) <= Math.abs(b.x - x) ? a : b));
            arrastando.current = perto.chave;
            if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId);
            mover(e);
          }}
          onPointerMove={(e) => arrastando.current && mover(e)}
          onPointerUp={() => {
            arrastando.current = null;
          }}
          onPointerCancel={() => {
            arrastando.current = null;
          }}
        />
      )}
    </svg>
  );
}

export { HistogramaSegmentacao, tamanhosDeDocumentos };
