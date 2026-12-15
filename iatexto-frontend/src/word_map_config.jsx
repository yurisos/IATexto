// word_map_config.jsx · popover de configuração do mapa semântico.
//
// Serve a Etapa 05 e a aba "Mapa semântico" do pacote de resultados. No
// pacote (``standalone``) não há backend para refazer a seleção do
// vocabulário: ficam só os campos de exibição (fonte, rótulos, pontos,
// dimensões), como nos popovers do UMAP e das redes, e os de cálculo
// seguem os gravados.

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfigPopover, PLOT_DIM_MIN_HEIGHT, PlotDimensions, PlotLabels, PlotPoints, lerNaFaixa, opacidadeNoCampo, parseEscalaPontos, parseLimiteRotulos, parseOpacidade, parsePlotDimension } from "./orchestration/primitives.jsx";
import { FONTE_PADRAO, LIMITE_VISIVEIS_PADRAO, OPACIDADE_TERMO } from "./charts/rotulos.js";

// Padrões do mapa semântico: primeira execução e campos vazios do ⚙.
export const WORD_MAP_PADRAO = {
  minN: 3, topN: 300, fontSizeMin: FONTE_PADRAO.min, fontSizeMax: FONTE_PADRAO.max,
  limiteRotulos: LIMITE_VISIVEIS_PADRAO, folgaRotulos: "normal",
};

const ROTULO_DE_SECAO = { marginBottom: 8, color: "var(--ink-3)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" };

const INPUT = {
  width: "100%", padding: "3px 6px",
  fontFamily: "var(--mono)", fontSize: 12,
  border: "1px solid var(--border)", borderRadius: 3,
  background: "var(--surface)", color: "var(--ink)",
};

// Popover do mapa semântico. O peso único dos termos é N (documentos com
// o termo): filtro, top n, fonte e rótulos seguem por ele. Máximo abaixo
// do mínimo sobe até ele (N e fonte), sem aviso. Em ``standalone`` os
// campos de cálculo somem e o "Aplicar" devolve os gravados intactos.
export function WordMapConfig({ open, config, onApply, onClose, anchorRef, standalone = false }) {
  const { t } = useTranslation("modeling");
  const [minN, setMinN] = useState(config?.minN ?? 3);
  const [maxN, setMaxN] = useState(config?.maxN ?? "");
  const [topN, setTopN] = useState(config?.topN ?? WORD_MAP_PADRAO.topN);
  const [fontSizeMin, setFontSizeMin] = useState(config?.fontSizeMin ?? WORD_MAP_PADRAO.fontSizeMin);
  const [fontSizeMax, setFontSizeMax] = useState(config?.fontSizeMax ?? WORD_MAP_PADRAO.fontSizeMax);
  const [width, setWidth] = useState(config?.width ?? "");
  const [height, setHeight] = useState(config?.height ?? "");
  const [reduzirExtremos, setReduzirExtremos] = useState(config?.reduzirExtremos ?? false);
  const [limiteRotulos, setLimiteRotulos] = useState(config?.limiteRotulos ?? LIMITE_VISIVEIS_PADRAO);
  const [folgaRotulos, setFolgaRotulos] = useState(config?.folgaRotulos ?? "normal");
  const [escalaPontos, setEscalaPontos] = useState(config?.escalaPontos ?? 1);
  const [opacidade, setOpacidade] = useState(opacidadeNoCampo(config?.opacidadePontos ?? OPACIDADE_TERMO));

  const calculo = () => {
    if (standalone) return { minN: config?.minN, maxN: config?.maxN, topN: config?.topN, reduzirExtremos: config?.reduzirExtremos };
    const parsedMax = parseInt(maxN, 10);
    const parsedTopN = parseInt(topN, 10);
    const minLido = lerNaFaixa(minN, 1, Infinity, WORD_MAP_PADRAO.minN);
    return {
      minN: minLido,
      maxN: Number.isFinite(parsedMax) && parsedMax > 0 ? Math.max(parsedMax, minLido) : null,
      topN: Number.isFinite(parsedTopN) && parsedTopN > 0 ? parsedTopN : null,
      reduzirExtremos,
    };
  };

  const apply = () => {
    const fonteMin = lerNaFaixa(fontSizeMin, 4, 50, WORD_MAP_PADRAO.fontSizeMin, { inteiro: false });
    onApply({
      ...calculo(),
      fontSizeMin: fonteMin,
      fontSizeMax: Math.max(lerNaFaixa(fontSizeMax, 4, 50, WORD_MAP_PADRAO.fontSizeMax, { inteiro: false }), fonteMin),
      width: parsePlotDimension(width),
      height: parsePlotDimension(height, PLOT_DIM_MIN_HEIGHT),
      limiteRotulos: parseLimiteRotulos(limiteRotulos),
      folgaRotulos,
      escalaPontos: parseEscalaPontos(escalaPontos),
      opacidadePontos: parseOpacidade(opacidade, OPACIDADE_TERMO),
    });
  };

  return (
    <ConfigPopover
      open={open}
      anchorRef={anchorRef}
      onClose={onClose}
      onSubmit={apply}
      title={t("embed.wordMap.configTitle")}
      width={280}
    >
      {!standalone && (
        <>
          <div style={ROTULO_DE_SECAO}>{t("embed.wordMap.nFilterSection")}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
            <label>
              <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("embed.wordMap.min")}</div>
              <input type="number" min="1" value={minN} onChange={(e) => setMinN(e.target.value)} style={INPUT} />
            </label>
            <label>
              <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("embed.wordMap.max")}</div>
              {/* Sem placeholder de "vazio" — "·" ao lado de um campo
                  numérico lê como ponto decimal perdido, não como "sem
                  limite". Em branco já comunica isso sozinho. */}
              <input type="number" min="1" value={maxN} onChange={(e) => setMaxN(e.target.value)} style={INPUT} />
            </label>
          </div>

          <div style={ROTULO_DE_SECAO}>{t("embed.wordMap.wordLimitSection")}</div>
          <label style={{ display: "block", marginBottom: 12 }}>
            <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("embed.wordMap.topN")}</div>
            <input type="number" min="1" placeholder={t("embed.wordMap.allPlaceholder")} value={topN} onChange={(e) => setTopN(e.target.value)} style={INPUT} />
          </label>
        </>
      )}

      <div style={ROTULO_DE_SECAO}>{t("embed.wordMap.fontSizeSection")}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
        <label>
          <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("embed.wordMap.min")}</div>
          <input type="number" min="4" max="50" value={fontSizeMin} onChange={(e) => setFontSizeMin(e.target.value)} style={INPUT} />
        </label>
        <label>
          <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("embed.wordMap.max")}</div>
          <input type="number" min="4" max="50" value={fontSizeMax} onChange={(e) => setFontSizeMax(e.target.value)} style={INPUT} />
        </label>
      </div>

      <PlotLabels limite={limiteRotulos} onLimiteChange={setLimiteRotulos} folga={folgaRotulos} onFolgaChange={setFolgaRotulos} />
      <PlotPoints linhas={[{ escala: escalaPontos, onEscala: setEscalaPontos, opacidade, onOpacidade: setOpacidade }]} />

      <PlotDimensions
        width={width}
        onWidthChange={setWidth}
        height={height}
        onHeightChange={setHeight}
      />

      {!standalone && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14, cursor: "pointer" }}>
          <input type="checkbox" checked={reduzirExtremos} onChange={(e) => setReduzirExtremos(e.target.checked)} />
          <span style={{ color: "var(--ink-2)" }}>{t("embed.wordMap.reduceExtremes")}</span>
        </label>
      )}
    </ConfigPopover>
  );
}
