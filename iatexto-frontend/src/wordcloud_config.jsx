// wordcloud_config.jsx — config das nuvens dos resultados por tópico.
//
// Vale para a aba Nuvem, para o download em SVG e para o pacote de
// resultados, e é do projeto: fica em ``layouts/nuvem.json`` (seção
// ``config``), pelo mesmo caminho da física das redes, e sobrevive a um
// modelo novo.
//
// As chaves gravadas são as do backend (``config_de_nuvem`` em
// ``results.py``), que lê o mesmo arquivo ao montar o pacote.

import React, { useState } from "react";
import { useTranslation } from "react-i18next";

import { guardarConfig, lerConfig, useLayoutsDaRede } from "./network/layout_store.js";
import { ConfigPopover } from "./orchestration/primitives.jsx";

const ESCOPO = "nuvem";
const NUVEM_PADRAO = {
  width: 1200,
  height: 450,
  max_words: 50,
  forma: "retangulo",
  relative_scaling: 0.4,
  prefer_horizontal: 0.8,
};
const DIAMETRO_PADRAO = 600;
const LIMITES = { lado: [200, 2400], termos: [5, 200], fracao: [0, 1] };

// Número dentro da faixa, ou o padrão. ``ler`` decide inteiro ou fração.
function numero(valor, padrao, [minimo, maximo], ler = (v) => parseInt(v, 10)) {
  const n = ler(valor);
  return Number.isFinite(n) ? Math.min(maximo, Math.max(minimo, n)) : padrao;
}

// Fração de 0 a 1, com duas casas: é o que o campo mostra.
function fracao(valor, padrao) {
  const n = numero(valor, padrao, LIMITES.fracao, (v) => parseFloat(String(v).replace(",", ".")));
  return Math.round(n * 100) / 100;
}

// Config salva, completada com o padrão campo a campo.
function normalizar(salva) {
  const c = salva || {};
  return {
    width: numero(c.width, NUVEM_PADRAO.width, LIMITES.lado),
    height: numero(c.height, NUVEM_PADRAO.height, LIMITES.lado),
    max_words: numero(c.max_words, NUVEM_PADRAO.max_words, LIMITES.termos),
    forma: c.forma === "circulo" ? "circulo" : "retangulo",
    relative_scaling: fracao(c.relative_scaling, NUVEM_PADRAO.relative_scaling),
    prefer_horizontal: fracao(c.prefer_horizontal, NUVEM_PADRAO.prefer_horizontal),
  };
}

// Config de nuvem do projeto e o jeito de trocá-la. ``opts`` é o que a API
// da nuvem recebe; no viewer exportado vem ``undefined``, porque lá a
// figura já veio gerada com a config de quem exportou.
function useConfigDeNuvem(backend) {
  const projectId = backend?.project?.id;
  const pronta = useLayoutsDaRede(backend, ESCOPO);
  const [, setVersao] = useState(0);
  const config = normalizar(pronta && projectId ? lerConfig(projectId, ESCOPO) : null);
  const aplicar = (nova) => {
    if (!projectId) return;
    guardarConfig(projectId, ESCOPO, normalizar(nova));
    setVersao((v) => v + 1);
  };
  const opts = backend?.standalone || !pronta
    ? undefined
    : {
        width: config.width,
        height: config.height,
        maxWords: config.max_words,
        forma: config.forma,
        relativeScaling: config.relative_scaling,
        preferHorizontal: config.prefer_horizontal,
      };
  return { config, opts, pronta, aplicar };
}

// Campo numérico do popover, no desenho dos campos de dimensão.
function Campo({ rotulo, valor, onChange, limites, passo = 1 }) {
  return (
    <label className="plot-dims-field">
      <span className="plot-dims-label">{rotulo}</span>
      <input
        type="number"
        className="popover-input"
        min={limites[0]}
        max={limites[1]}
        step={passo}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

// ⚙ da seção Nuvem: forma, teto de termos e tamanho. No círculo o
// tamanho é um diâmetro só.
function WordcloudConfig({ open, anchorRef, config, onApply, onClose }) {
  const { t } = useTranslation("results");
  const circular = config.forma === "circulo";
  const [forma, setForma] = useState(config.forma);
  const [termos, setTermos] = useState(config.max_words);
  const [largura, setLargura] = useState(config.width);
  const [altura, setAltura] = useState(config.height);
  const [diametro, setDiametro] = useState(circular ? config.width : DIAMETRO_PADRAO);
  const [contraste, setContraste] = useState(config.relative_scaling);
  const [horizontal, setHorizontal] = useState(config.prefer_horizontal);

  const aplicar = () => {
    const lado = numero(diametro, DIAMETRO_PADRAO, LIMITES.lado);
    onApply({
      forma,
      max_words: termos,
      width: forma === "circulo" ? lado : largura,
      height: forma === "circulo" ? lado : altura,
      relative_scaling: contraste,
      prefer_horizontal: horizontal,
    });
  };

  return (
    <ConfigPopover
      open={open}
      anchorRef={anchorRef}
      onClose={onClose}
      onSubmit={aplicar}
      title={t("wordcloudConfig.title")}
      width={260}
    >
      <div className="popover-caption">{t("wordcloudConfig.shape")}</div>
      {["retangulo", "circulo"].map((f) => (
        <label key={f} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, cursor: "pointer" }}>
          <input type="radio" name="nuvem-forma" checked={forma === f} onChange={() => setForma(f)} />
          {t(`wordcloudConfig.shapes.${f}`)}
        </label>
      ))}
      <div className="plot-dims" style={{ marginTop: 8 }}>
        <div className="popover-caption">{t("wordcloudConfig.sizePx")}</div>
        <div className={"plot-dims-grid" + (forma === "circulo" ? " is-single" : "")}>
          {forma === "circulo" ? (
            <Campo rotulo={t("wordcloudConfig.diameter")} valor={diametro} onChange={setDiametro} limites={LIMITES.lado} passo={50} />
          ) : (
            <>
              <Campo rotulo={t("wordcloudConfig.width")} valor={largura} onChange={setLargura} limites={LIMITES.lado} passo={50} />
              <Campo rotulo={t("wordcloudConfig.height")} valor={altura} onChange={setAltura} limites={LIMITES.lado} passo={50} />
            </>
          )}
        </div>
      </div>
      <div className="plot-dims" style={{ marginTop: 8 }}>
        <div className="plot-dims-grid is-single">
          <Campo rotulo={t("wordcloudConfig.maxTerms")} valor={termos} onChange={setTermos} limites={LIMITES.termos} />
        </div>
      </div>
      <div className="plot-dims" style={{ marginTop: 8 }}>
        <div className="popover-caption">{t("wordcloudConfig.layout")}</div>
        <div className="plot-dims-grid">
          <Campo rotulo={t("wordcloudConfig.sizeContrast")} valor={contraste} onChange={setContraste} limites={LIMITES.fracao} passo={0.05} />
          <Campo rotulo={t("wordcloudConfig.horizontal")} valor={horizontal} onChange={setHorizontal} limites={LIMITES.fracao} passo={0.05} />
        </div>
      </div>
    </ConfigPopover>
  );
}

export { WordcloudConfig, useConfigDeNuvem };
