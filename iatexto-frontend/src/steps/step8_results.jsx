// step8_results.jsx — Etapa 08 do assistente (Resultados).
//
// Visualizações sobre o modelo ajustado: rede de tópicos, dendrograma,
// mapa semântico (2D/3D), AFC, série temporal, rede de palavras (global e por tópico),
// mais painéis de detalhe por tópico e exportação no rodapé.

import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  TopicNetworks,
  TopicWordNetworks,
  TotalWordNetworks,
  esquecerNuvensDeTopico,
} from "../network/index.js";
import { LIMITE_DO_AVISO_MB, estimarRedesNoPacoteMb, ladoValido, redesDoProjeto, redesTopicosDoProjeto } from "../network/redes_estado.js";
import { CoherenceTab, MenuDaCoerencia, useCoherence } from "../coherence.jsx";
import { CorpusPanel } from "../corpus_panel.jsx";
import { avisarMascaraMudou, useMascaraMudou } from "../mask_bus.js";
import { MetadataMaskProvider, rotulosDaEtapa01 } from "../metadata_mask.jsx";
import { VocabularyMaskProvider } from "../vocabulary_mask.jsx";
import { ConfigPopover, ConfigPrompt, ConfigTrigger, HelpTip, PanelSection, SectionSwitch, PLOT_DIM_MIN_HEIGHT, PlotDimensions, lerNaFaixa, parsePlotDimension } from "../orchestration/primitives.jsx";
import { cortarRotulo } from "../charts/legend.js";
import { HeaderStats, StepHeader, TOPIC_PALETTE, TextoB, itensDoModelo } from "../orchestration/wizard_ui.jsx";
import { imagemDoGrafico } from "../exports/imagem_plotly.js";
import {
  FORMATOS_DE_DADOS,
  IconeDeDownload,
  MenuDeDownload,
  useDownloadDemorado,
} from "../exports/menu_de_download.jsx";
import { useEstatisticasDeSegmento, useItinerario } from "./itinerario.js";
import { nomeDeTopico, numeroDeExibicao, numeroFormatado } from "../topicos.js";
import { MaskPill } from "./mask_pill.jsx";
import { RailSplit } from "../split.jsx";
import { RailFilterChip, RailTopicsHead, filterTerms, topicMatches } from "./rail_filter.jsx";
import { StepIcon } from "../StepIcons.jsx";
import { RotuloDoTrilho, useAlvoDosRotulos } from "./rail_label.jsx";
import { BarraDeAbas, IconeDoEstado } from "./abas_sob_demanda.jsx";
import { semRascunhoDoTopico } from "./refine/drafts.js";
import { hasOpenLayer } from "../layers.js";
import { definirTopicoContextual } from "../docs.jsx";
import {
  HighlightedTexts,
  PlotlyDendrogram,
  PlotlyTimeSeries,
  TopicChi2Stats,
  TopicMetadataVariables,
  TopicUnderrepresented,
  TopicVocabulary,
  TopicWordcloud,
} from "../viz.jsx";
import i18n, { localeUi, percentual } from "../i18n/index.js";
import { WordcloudConfig, useConfigDeNuvem } from "../wordcloud_config.jsx";
import { FORMATOS_DE_DATA, FORMATO_ORDINAL, rotuloDoFormato } from "../formatos_de_data.js";
import { ROTULO_DO_EIXO_PADRAO } from "../charts/time_series.js";
import { CorrespondenceAnalyses, SemanticMaps } from "../planos_em_cards.jsx";
import { AC, MAPA, acsDoProjeto, mapasDoProjeto } from "../planos_estado.js";

// Definições de aba para os dois grupos. Abas globais estão sempre
// disponíveis; abas por tópico só quando ``selectedTopic != null``.
// Ordem = ordem de leitura na barra de abas (por tópico primeiro
// quando ativo, depois um separador, depois global).
// Regras de organização:
//   (1) Cada gráfico vive em UM lugar só. Se ele aparece dentro de
//       um Painel, NÃO existe também como tab individual.
//   (2) Modos são mutuamente exclusivos: sem tópico = só tabs
//       globais; com tópico = só tabs do tópico. Nunca os dois
//       grupos visíveis simultaneamente.
//
// "Rede de tópicos" e "Dendrograma" têm abas próprias. A rede empilha as
// duas variantes (enriquecida + simples); o dendrograma separa final e
// pré-fusão em subabas (pills), e a de pré-fusão só aparece quando houve
// fusão. O mapa semântico tem aba própria. Vocabulário e variáveis
// associadas são cards de uma aba só, "Perfil".
// O segundo elemento de cada par é a CHAVE i18n do rótulo, resolvida com
// ``t`` no render (nunca ``i18n.t`` em constante de módulo) — assim a
// barra de abas acompanha a troca de idioma.
const GLOBAL_TABS = [
  ["topic-network", "tabs.topicNetwork"],
  ["dendrogram", "common:terms.dendrogram"],
  // O mapa semântico dos resultados. A chave segue "umap", o nome que a aba
  // tinha, porque está persistida nas listas de abas dos projetos.
  ["umap", "tabs.semanticMap"],
  ["ac", "tabs.correspondence"],
  ["time-series", "common:terms.timeSeries"],
  ["words-global", "tabs.wordNetwork"],
  ["chi2", "tabs.chi2"],
  ["coherence", "tabs.topicCoherence"],
  // Última da fila de propósito: é leitura, não análise, e o lugar dela é
  // depois de tudo que resume o modelo. Só existe ao vivo — ver ``temAba``.
  ["corpus", "tabs.corpus"],
];
// No app a ordem da barra é a da lista aberta; esta ordem vale para o
// viewer, que mostra o que o pacote trouxe, sem "+".
const TOPIC_TABS = [
  // "Perfil": vocabulário e variáveis associadas, em cards (tabelas
  // separadas; a tabela única foi tentada e rejeitada). A chave segue
  // "vocab" porque está persistida em ``vizConfigs.viz``/``lastTopicViz``.
  ["vocab", "tabs.profile"],
  ["words-topic", "tabs.wordNetwork"],
  ["wordcloud", "tabs.wordCloud"],
  ["texts", "tabs.representativeTexts"],
];
const TOPIC_TAB_KEYS = new Set(TOPIC_TABS.map(([k]) => k));

// Abas sob demanda. O catálogo lista os
// resultados na ordem em que aparecem, com o id do texto em
// ``catalogo.items``, e é também a ordem da barra. Corpus e Documentos, a
// leitura do material, ficam por último.
const CATALOGO_GERAL = [
  ["topic-network", "topicNetwork"],
  ["dendrogram", "dendrogram"],
  ["umap", "semanticMap"],
  ["ac", "ac"],
  ["time-series", "timeSeries"],
  ["words-global", "wordNetwork"],
  ["chi2", "chi2"],
  ["coherence", "coherence"],
  ["corpus", "corpus"],
];
const CATALOGO_TOPICO = [
  ["vocab", "profile"],
  ["words-topic", "topicWordNetwork"],
  ["wordcloud", "wordCloud"],
  ["texts", "texts"],
];
const ITEM_DO_CATALOGO = Object.fromEntries([...CATALOGO_GERAL, ...CATALOGO_TOPICO]);
const ABAS_GERAIS_PADRAO = ["topic-network", "corpus"];
const ABAS_TOPICO_PADRAO = ["vocab", "texts"];
// Lista aberta na ordem da barra: a do catálogo (a mesma da lista do "+"),
// não a ordem em que as abas foram abertas. O catálogo já põe as de
// leitura no fim; aba fora dele vai depois de todas.
const POSICAO_NO_CATALOGO = new Map([...CATALOGO_GERAL, ...CATALOGO_TOPICO].map(([k], i) => [k, i]));
const naOrdemDaBarra = (lista) =>
  [...lista].sort((a, b) => (POSICAO_NO_CATALOGO.get(a) ?? Infinity) - (POSICAO_NO_CATALOGO.get(b) ?? Infinity));
// Config de cada aba em ``vizConfigs``. Num modelo novo sobrevive só a das
// abas abertas; a das ocultas é zerada, e a vista conta como não
// gerada. A quantidade de documentos (``textsCount``) é também do
// pacote e sobrevive sempre.
const CONFIG_DA_ABA = {
  "time-series": ["timeSeries"],
  dendrogram: ["dendrogram", "dendrogramPreFusion", "dendrogramView", "dendrogramTree"],
  // ``profileView`` (o card do Perfil) não passa para o modelo novo: ele
  // abre sempre no Vocabulário.
  texts: ["textsCount"],
};

// Listas de abas abertas do projeto, com o padrão quando não há. Listas
// gravadas sem ``abasLeitura`` não trazem Corpus e Documentos: eles voltam
// abertos, e a próxima gravação marca a lista nova.
function abasDoProjeto(vc) {
  const comLeitura = (lista, aba) => (vc?.abasLeitura || lista.includes(aba) ? lista : [...lista, aba]);
  return {
    geral: Array.isArray(vc?.abasGerais) ? comLeitura(vc.abasGerais, "corpus") : ABAS_GERAIS_PADRAO,
    topico: Array.isArray(vc?.abasTopico) ? comLeitura(vc.abasTopico, "texts") : ABAS_TOPICO_PADRAO,
  };
}

// O que de ``vizConfigs`` sobrevive a um modelo novo: as listas de redes
// e de mapas, as abas abertas, a aba ativa da visão geral e a config das abas
// abertas.
function vizConfigsDoModeloNovo(vc, modelKey) {
  const abas = abasDoProjeto(vc);
  const novo = {
    _modelKey: modelKey,
    redesPalavras: redesDoProjeto(vc),
    redesTopicos: redesTopicosDoProjeto(vc),
    mapasSemanticos: mapasDoProjeto(vc),
    analisesAc: acsDoProjeto(vc),
    abasGerais: abas.geral,
    abasTopico: abas.topico,
    abasLeitura: true,
  };
  if (vc.lastGlobalViz) Object.assign(novo, { viz: vc.lastGlobalViz, lastGlobalViz: vc.lastGlobalViz });
  if (vc.lastTopicViz) novo.lastTopicViz = vc.lastTopicViz;
  for (const aba of [...abas.geral, ...abas.topico, "texts"]) {
    for (const chave of CONFIG_DA_ABA[aba] ?? []) {
      if (vc[chave] !== undefined) novo[chave] = vc[chave];
    }
  }
  return novo;
}
// Subpágina da wiki de cada aba: é a que o F1 abre com a aba ativa.
const AJUDA_DA_ABA = {
  "topic-network": "resultados/rede-de-topicos",
  dendrogram: "resultados/dendrograma",
  umap: "resultados/mapa-semantico",
  ac: "resultados/correspondencias",
  "time-series": "resultados/serie-temporal",
  "words-global": "resultados/rede-de-palavras",
  chi2: "resultados/associacoes",
  coherence: "resultados/coerencia-e-diversidade",
  corpus: "resultados/corpus",
  vocab: "resultados/topico-em-detalhe",
  texts: "resultados/topico-em-detalhe",
  "words-topic": "resultados/topico-em-detalhe",
  wordcloud: "resultados/topico-em-detalhe",
};

// Ids de aba gravados em projetos salvos que não têm aba própria: caem no
// Perfil.
const ABAS_ANTIGAS = { metadata: "vocab", panel: "vocab" };
const abaVigente = (k) => ABAS_ANTIGAS[k] ?? k;
const GLOBAL_TAB_KEYS = new Set(GLOBAL_TABS.map(([k]) => k));

// As variáveis que entram no χ², na AC e na rede de tópicos: só as categóricas.
// Texto, descritiva, temporal e os demais papéis não têm categorias testadas.
const variaveisCategoricas = (state) =>
  (state.metadata?.variables || []).filter((v) => v.type === "categórica");

// Popover de configuração do plot de Série temporal.
// Expõe os parâmetros da série temporal, exceto
// coluna_data (vem da variável marcada como temporal na Etapa 01 (Banco de dados), sem
// seletor manual aqui) e frequencias_relativas (controlado pelas
// sub-abas absolutas/relativas fora deste popover).
// availableTopics: lista de {n, label, ...} (TopicSummary) de ``/results/topics``.
//
// O formato de data é um id do catálogo (``formatos_de_data.js``). Sem
// escolha guardada, o seletor vem
// no formato que a detecção identificou na coluna, e é ele que segue
// para a API. "Ordinal" não tem calendário: o agrupamento automático
// vira um ponto por valor. Não há série por rótulos de texto, porque a
// ordem alfabética pode trocar a ordem real dos períodos.

// O formato que a detecção identificou na coluna de data (GET
// /results/date-columns). Nulo no viewer exportado, sem coluna, ou
// enquanto a resposta não chega.
function useFormatoDetectado(backend, dateColumn, open) {
  const [formato, setFormato] = useState(null);
  const pid = backend?.project?.id;
  const disponivel = !backend?.standalone && typeof backend?.api?.getDateColumns === "function";
  useEffect(() => {
    if (!open || !pid || !dateColumn || !disponivel) return undefined;
    let cancelado = false;
    backend.api
      .getDateColumns(pid)
      .then((r) => {
        if (cancelado) return;
        const coluna = (r?.columns || []).find((c) => c.name === dateColumn);
        setFormato(coluna?.detection?.formato ?? null);
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [open, pid, dateColumn, disponivel]);
  return formato;
}

// Agrupamento da série em intervalos com quantidades parecidas de
// documentos (``divisao`` na rota da série).
const POR_QUANTIDADE = "documentos";

function TimeSeriesConfig({ open, anchorRef, config, onApply, onClose, availableTopics = [], backend = null, dateColumn = null }) {
  const { t } = useTranslation("results");
  const [dateFormat, setDateFormat] = useState(config?.date_format ?? null);
  const detectado = useFormatoDetectado(backend, dateColumn, open);
  const formatoNoSeletor = dateFormat ?? detectado ?? FORMATOS_DE_DATA[0];
  const semCalendario = formatoNoSeletor === FORMATO_ORDINAL;
  const formatoAntigo = !FORMATOS_DE_DATA.includes(formatoNoSeletor) ? formatoNoSeletor : null;
  // ``n_bins`` nulo = Automático (unidade de calendário escolhida pelo
  // backend); número = intervalos de mesma duração, 0 a 200 (0 = um ponto
  // por data), ou, com ``divisao`` "documentos", de 1 a 200 intervalos com
  // quantidades parecidas de documentos.
  const [agrupamento, setAgrupamento] = useState(
    config?.n_bins == null ? "auto" : config?.divisao === POR_QUANTIDADE ? POR_QUANTIDADE : "manual"
  );
  const porQuantidade = agrupamento === POR_QUANTIDADE;
  const [nBins, setNBins] = useState(config?.n_bins ?? 10);
  // Top-N tópicos: 0 (o padrão) = todos, como nos outros Top N do app.
  const [topNTopics, setTopNTopics] = useState(config?.top_n_topics ?? 0);
  const [selecionarTopicosEspecificos, setSelecionarTopicosEspecificos] = useState(
    (config?.topics?.length ?? 0) > 0
  );
  const [topicosSelecionados, setTopicosSelecionados] = useState(config?.topics ?? []);
  const [width, setWidth] = useState(config?.width ?? "");
  const [height, setHeight] = useState(config?.height ?? "");
  // Rótulo do eixo de datas com poucos períodos: o início de cada um, ou o
  // intervalo inclinado (``rotulosDoEixoX`` em charts/time_series.js).
  const [rotuloEixo, setRotuloEixo] = useState(config?.rotulo_eixo ?? ROTULO_DO_EIXO_PADRAO);

  const toggleTopico = (n) => {
    setTopicosSelecionados((prev) =>
      prev.includes(n) ? prev.filter((t) => t !== n) : [...prev, n]
    );
  };

  // ``0`` é um valor válido e intencional no modo manual das datas (cada
  // data única vira seu próprio ponto no eixo X); campo vazio cai em 10.
  // Na série ordinal não há calendário: a primeira opção é um ponto por
  // valor, e o número de intervalos vai de 1 a 200.
  const apply = () => {
    onApply({
      date_format: formatoNoSeletor,
      n_bins: agrupamento === "auto" ? null : lerNaFaixa(nBins, semCalendario || porQuantidade ? 1 : 0, 200, 10),
      divisao: porQuantidade ? POR_QUANTIDADE : null,
      top_n_topics: Math.max(parseInt(topNTopics, 10) || 0, 0) || null,
      topics: (selecionarTopicosEspecificos && topicosSelecionados.length > 0) ? topicosSelecionados : null,
      width: parsePlotDimension(width),
      height: parsePlotDimension(height, PLOT_DIM_MIN_HEIGHT),
      rotulo_eixo: rotuloEixo,
    });
  };

  const inputStyle = {
    width: "100%",
    padding: "3px 6px",
    fontFamily: "var(--mono)",
    fontSize: 12,
    border: "1px solid var(--border)",
    borderRadius: 3,
    background: "var(--surface)",
    color: "var(--ink)",
  };

  return (
    <ConfigPopover
      open={open}
      anchorRef={anchorRef}
      onClose={onClose}
      onSubmit={apply}
      title={t("timeSeriesConfig.title")}
      width={380}
    >

        <div style={{ marginBottom: 8, color: "var(--ink-3)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>{t("timeSeriesConfig.dateFormat")}</div>
        <select
          className="select"
          value={formatoNoSeletor}
          onChange={(e) => setDateFormat(e.target.value)}
          style={{ width: "100%", marginBottom: 10 }}
        >
          {FORMATOS_DE_DATA.map((id) => (
            <option key={id} value={id}>
              {id === detectado
                ? t("timeSeriesConfig.formatDetected", { formato: rotuloDoFormato(t, id) })
                : rotuloDoFormato(t, id)}
            </option>
          ))}
          {formatoAntigo && <option value={formatoAntigo}>{formatoAntigo}</option>}
        </select>

        <label style={{ display: "block", marginBottom: 10 }}>
          <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("timeSeriesConfig.grouping")}</div>
          <select
            className="select"
            value={agrupamento}
            onChange={(e) => setAgrupamento(e.target.value)}
            style={{ width: "100%" }}
          >
            <option value="auto">{semCalendario ? t("timeSeriesConfig.groupingEach") : t("timeSeriesConfig.groupingAuto")}</option>
            <option value="manual">{t("timeSeriesConfig.groupingManual")}</option>
            <option value={POR_QUANTIDADE}>{t("timeSeriesConfig.groupingByCount")}</option>
          </select>
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
          {agrupamento !== "auto" && (
            <label>
              <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("timeSeriesConfig.bins")}{semCalendario || porQuantidade ? "" : t("timeSeriesConfig.binsZero")}</div>
              <input
                type="number" min={semCalendario || porQuantidade ? "1" : "0"} max="200"
                value={nBins}
                onChange={(e) => setNBins(e.target.value)}
                style={inputStyle}
              />
            </label>
          )}
          <label>
            <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("timeSeriesConfig.topNTopics")}</div>
            <input
              type="number" min="0"
              value={topNTopics}
              onChange={(e) => setTopNTopics(e.target.value)}
              style={inputStyle}
            />
          </label>
        </div>
        {!semCalendario && (
          <label style={{ display: "block", marginBottom: 10 }}>
            <div style={{ marginBottom: 3, color: "var(--ink-2)" }}>{t("timeSeriesConfig.axisLabels")}</div>
            <select
              className="select"
              value={rotuloEixo}
              onChange={(e) => setRotuloEixo(e.target.value)}
              style={{ width: "100%" }}
            >
              <option value="inicio">{t("timeSeriesConfig.axisLabelsStart")}</option>
              <option value="intervalo">{t("timeSeriesConfig.axisLabelsInterval")}</option>
            </select>
          </label>
        )}

        <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={selecionarTopicosEspecificos}
            onChange={(e) => setSelecionarTopicosEspecificos(e.target.checked)}
          />
          <span style={{ color: "var(--ink-2)", fontSize: 12 }}>{t("timeSeriesConfig.selectSpecificTopics")}</span>
        </label>

        {selecionarTopicosEspecificos && availableTopics.length > 0 && (
          <div style={{ marginTop: 4, marginBottom: 10, paddingLeft: 8, borderLeft: "2px solid var(--border)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
              <div style={{ color: "var(--ink-3)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                {t("timeSeriesConfig.topicsToShow")}
              </div>
              {topicosSelecionados.length > 0 ? (
                <button
                  type="button"
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink-3)", fontSize: 11, padding: 0, textDecoration: "underline" }}
                  onClick={() => setTopicosSelecionados([])}
                >
                  {t("misc.clear")}
                </button>
              ) : (
                <span style={{ color: "var(--ink-3)", fontSize: 11 }}>{t("misc.allMasculine")}</span>
              )}
            </div>
            <div style={{ maxHeight: 100, overflowY: "auto", paddingRight: 4 }}>
              {availableTopics.map((tp) => (
                <label key={tp.n} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={topicosSelecionados.includes(tp.n)}
                    onChange={() => toggleTopico(tp.n)}
                  />
                  <span style={{ color: "var(--ink-2)", fontSize: 12 }}>
                    {numeroFormatado(tp.n)} · {tp.label}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        <PlotDimensions
          width={width}
          onWidthChange={setWidth}
          height={height}
          onHeightChange={setHeight}
        />

    </ConfigPopover>
  );
}



// Popover de configuração do dendrograma: recorte top-N e largura. A
// altura não entra — ``custom_visualize_hierarchy`` a deriva do número de
// folhas (150 px + 25 px por tópico) para que os rótulos caibam, e fixá-la
// só espremeria o desenho.
//
// ``withTopN=false`` é a variante pré-fusão: a figura vem congelada do
// instante da fusão, então o recorte teria que ter sido escolhido na
// captura e só a largura resta ajustável.
//
// Fechado por clique fora ou pelo botão Cancelar; mantém rascunho local
// até "Aplicar".
function DendrogramConfig({ open, anchorRef, topN, width, onApply, onClose, withTopN = true }) {
  const { t } = useTranslation("results");
  const [mode, setMode] = useState(topN == null ? "all" : "custom");
  const [value, setValue] = useState(topN ?? "");
  const [widthDraft, setWidthDraft] = useState(width ?? "");

  // Top N abaixo de 2 sobe a 2, sem aviso: um tópico só não forma árvore.
  const apply = () => {
    onApply({
      topN: withTopN && mode === "custom" ? lerNaFaixa(value, 2, Infinity, 2) : null,
      width: parsePlotDimension(widthDraft),
    });
  };

  return (
    <ConfigPopover
      open={open}
      anchorRef={anchorRef}
      onClose={onClose}
      onSubmit={apply}
      title={withTopN ? t("dendrogramConfig.title") : t("dendrogramConfig.titleDims")}
      width={280}
    >
      {withTopN && (
        <>
          <div className="popover-caption">{t("dendrogramConfig.crop")}</div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, cursor: "pointer" }}>
            <input
              type="radio"
              name="dendro-topn"
              checked={mode === "all"}
              onChange={() => setMode("all")}
            />
            {t("dendrogramConfig.allTopics")}
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, cursor: "pointer" }}>
            <input
              type="radio"
              name="dendro-topn"
              checked={mode === "custom"}
              onChange={() => setMode("custom")}
            />
            {t("dendrogramConfig.topN")}
            {mode === "custom" && (
              <input
                type="number"
                min="2"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoFocus
                className="popover-input"
                style={{ width: 60 }}
              />
            )}
          </label>
        </>
      )}
      <PlotDimensions width={widthDraft} onWidthChange={setWidthDraft} heightAuto />
    </ConfigPopover>
  );
}

// Único campo: quantos textos representativos por tópico entram no
// pacote de resultados exportado (.zip) — a aba ao vivo aqui na Etapa
// 08 pagina sobre todos, sem limite; o limite só existe porque o
// viewer exportado é uma captura estática embutida no HTML, sem
// paginação no servidor.
function TextsConfig({ open, anchorRef, count, onApply, onClose }) {
  const { t } = useTranslation("results");
  const [value, setValue] = useState(count ?? 100);

  const apply = () => {
    onApply(lerNaFaixa(value, 1, 1000, 100));
  };

  return (
    <ConfigPopover
      open={open}
      anchorRef={anchorRef}
      onClose={onClose}
      onSubmit={apply}
      title={t("sections.texts.title")}
      width={240}
    >
      <label style={{ display: "block", marginBottom: 4 }}>
        <div style={{ marginBottom: 4, color: "var(--ink-2)" }}>{t("sections.texts.countLabel")}</div>
        <input
          type="number"
          min="1"
          max="1000"
          step="1"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
          style={{
            width: "100%",
            padding: "3px 6px",
            fontFamily: "var(--mono)",
            fontSize: 12,
            border: "1px solid var(--border)",
            borderRadius: 3,
            background: "var(--surface)",
            color: "var(--ink)",
          }}
        />
      </label>
    </ConfigPopover>
  );
}


// Verdadeiro se o cursor está sobre uma área com rolagem própria dentro de
// ``root`` (a lista de textos, uma tabela longa): ali ↑ ↓ são da rolagem,
// e trocar de tópico sem querer incomoda.
function pointerOverScroll(root) {
  const hovered = [...root.querySelectorAll(":hover")].pop();
  for (let el = hovered; el && root.contains(el); el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1) return true;
  }
  return false;
}

// Teclas e alvos da navegação por teclado do ``ResultsCanvas``: setas e
// Tab duplo (``TAB_CONTROLS`` são os controles em que Tab só navega).
const ARROW_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);
const ARROW_OWNERS = "input, textarea, select, [contenteditable=\"true\"], [role=\"separator\"], [role=\"slider\"]";
const TAB_CONTROLS = "button, a[href], input, select, textarea, summary, [contenteditable=\"true\"], [role=\"button\"], [role=\"tab\"], [role=\"separator\"], [role=\"slider\"]";
const DOUBLE_TAB_MS = 350;

// Corpo da Etapa 08 (Resultados) em dois painéis: rail de tópicos persistente +
// canvas de abas+viz.
//
// Por que esse formato: o layout antigo pedia que o usuário navegasse
// uma única linha de abas que misturava dois eixos (tipo de viz +
// escopo). O conteúdo por tópico era acessado via uma aba "Tópico em
// detalhe" cujo conteúdo só fazia sentido após selecionar um tópico
// numa grade rolada abaixo da viz. Com o rail à esquerda, a seleção
// de tópico está sempre a um clique e as abas por tópico se liberam
// no lugar — sem entradas de sub-toggle.
function ResultsCanvas({
  state, setState, backend, topics, summary, estrutura,
  viz, setViz,
  lastGlobalViz, lastTopicViz,
  abasAbertas, abrirAba, ocultarAba,
  selectedTopic, setSelectedTopic,
  networkConfigOpen, setNetworkConfigOpen,
  onTopicsChanged,
}) {
  const { t } = useTranslation("results");
  const [railQuery, setRailQuery] = useState("");
  // temporalVar: a variável marcada como ``temporal`` na Etapa 01 (Banco de dados) — fonte
  // única de ``date_column`` para a série temporal (sem seletor manual
  // no front). ``.column || .name``: ``column`` é o nome real da coluna
  // no DataFrame (imutável); ``name`` é só o rótulo editável.
  const temporalVar = (state.metadata?.variables || []).find((v) => v.type === "temporal");
  const hasTemporalVar = temporalVar != null;
  const dateColumn = temporalVar ? (temporalVar.column || temporalVar.name) : null;
  // isMultilingual: variável marcada como "linguística" na Etapa 01 (Banco de dados) — AFC
  // (Análise de Correspondências) não é apropriada para corpora multilíngues.
  const isMultilingual = (state.metadata?.variables || []).some((v) => v.type === "linguística");
  // No viewer exportado, uma aba "opcional" (só entra no pacote se o
  // usuário abriu a aba/rodou a análise no app antes de exportar) some
  // por inteiro quando falta — em vez de aparecer vazia e tentar buscar
  // um arquivo que o pacote nunca teve. Ao vivo ``backend.hasFile`` é
  // ``undefined`` e o filtro não muda nada.
  const ARQUIVO_DA_ABA = {
    // Dendrograma e χ² podem ter sido desmarcados no popover do pacote.
    dendrogram: "data/dendrogram.json",
    chi2: "data/chi2-full.json",
    "time-series": "data/time-series.json",
    // Só a avaliação do modelo definitivo: a da Etapa 06 mede outro
    // modelo, e o viewer não mede nada.
    coherence: "data/coherence-final.json",
  };
  const temAba = (k) => {
    // A coerência aparece com a matriz ou só com a curva por N.
    if (k === "coherence" && backend?.hasFile?.("data/coherence-curve-final.json")) return true;
    // As redes de palavras do corpus vêm uma por card; pacote de antes dos
    // cards tem um arquivo só.
    if (k === "words-global") {
      return !backend?.hasFile || backend.hasFilePrefix?.("data/word-networks/") || backend.hasFile("data/word-network.json");
    }
    // Os mapas semânticos, as AC e as redes de tópicos também vêm um por card.
    if (k === "umap") return !backend?.hasFile || Boolean(backend.hasFilePrefix?.("data/semantic-maps/"));
    if (k === "ac") return !backend?.hasFile || Boolean(backend.hasFilePrefix?.("data/afc/"));
    if (k === "topic-network") return !backend?.hasFile || Boolean(backend.hasFilePrefix?.("data/topic-networks/"));
    const arquivo = ARQUIVO_DA_ABA[k];
    if (arquivo) return !backend?.hasFile || backend.hasFile(arquivo);
    // A aba "Corpus" lê o corpus inteiro sob demanda, e o pacote de
    // resultados não leva corpus — só os ~100 textos por tópico. Fora do
    // app ela não teria o que mostrar, então nem aparece.
    if (k === "corpus") return !backend?.hasFile;
    return true;
  };
  // Motivo de uma vista da visão geral não se aplicar ao corpus: no
  // catálogo ela fica desabilitada com o motivo, e uma aba aberta que
  // deixou de se aplicar some da barra sem sair da lista.
  const indisponivel = (k) => {
    if (k === "time-series" && !hasTemporalVar) return t("catalogo.unavailable.timeSeries");
    if (k === "ac" && isMultilingual) return t("catalogo.unavailable.ac");
    return null;
  };
  // No app, a barra segue a lista aberta, com as de leitura no fim; no
  // viewer, mostra o que o pacote trouxe, na ordem de ``GLOBAL_TABS``.
  const rotuloDaAba = Object.fromEntries([...GLOBAL_TABS, ...TOPIC_TABS]);
  const comRotulo = (k) => [k, rotuloDaAba[k]];
  const visibleGlobalTabs = backend.standalone
    ? GLOBAL_TABS.filter(([k]) => !indisponivel(k) && temAba(k))
    : naOrdemDaBarra(abasAbertas.geral.filter((k) => GLOBAL_TAB_KEYS.has(k) && !indisponivel(k))).map(comRotulo);
  // Sem variável de contexto no corpus não há χ² de metadado para
  // nenhum tópico: o card de variáveis do Perfil seria uma promessa vazia
  // em todos eles, e o Perfil fica só com o vocabulário, sem cards.
  const hasMetadataVars = (state.metadata?.variables || []).length > 0;
  // A rede de palavras do tópico também é opcional: o pacote só a leva se
  // ela foi gerada no app, e então para todos os tópicos exportados.
  const pastaDoTopico = selectedTopic == null ? null : `data/topics/${numeroDeExibicao(selectedTopic)}`;
  const temRedeDoTopico = !backend?.hasFile || selectedTopic == null
    || backend.hasFilePrefix?.(`${pastaDoTopico}/word-networks/`)
    || backend.hasFile(`${pastaDoTopico}/word-network.json`);
  const temNuvemDoTopico = !backend?.hasFile || selectedTopic == null || backend.hasFile(`${pastaDoTopico}/wordcloud.json`);
  const visibleTopicTabs = backend.standalone
    ? TOPIC_TABS.filter(([k]) => (k !== "words-topic" || temRedeDoTopico) && (k !== "wordcloud" || temNuvemDoTopico))
    : naOrdemDaBarra(abasAbertas.topico.filter((k) => TOPIC_TAB_KEYS.has(k))).map(comRotulo);

  // Coerência do modelo DEFINITIVO (escopo ``final``), matriz própria e
  // seletores próprios — não confundir com a avaliação da Etapa 06, que
  // mede o modelo recém-saído da modelagem. O estado fica aqui, e não
  // dentro da aba, porque ``ResultsCanvas`` sobrevive à troca de abas e a
  // aba não: sem isso, sair da aba no meio de uma varredura a mataria.
  // ``ResultsCanvas`` só é montado com o modelo pronto, daí o
  // ``modelComplete`` fixo em true.
  const coh = useCoherence({
    backend,
    jobId: backend.project.id,
    modelComplete: true,
    state,
    setState,
    scope: "final",
  });

  // Persiste configs de visualização em project.state para sobreviver
  // à navegação entre etapas e ao fechamento do app.
  const stateRef = useRef(state);
  stateRef.current = state;
  const vc = state?.vizConfigs ?? {};
  const updateVizConfig = (key, value) => {
    const s = stateRef.current;
    setState({ ...s, vizConfigs: { ...(s?.vizConfigs ?? {}), [key]: value } });
  };

  // Card do Perfil em tela. Quem tinha a antiga aba "Variáveis
  // associadas" aberta volta no card dela.
  const [perfilEscolhido, setPerfilEscolhido] = useState(
    vc.profileView ?? (vc.viz === "metadata" || vc.lastTopicViz === "metadata" ? "metadata" : "vocab")
  );
  // Os cards além do Vocabulário dependem do tópico: Variáveis associadas
  // aparece quando ele tem alguma categoria associada, Sub-representados
  // quando tem algum item sub-representado. Quais tópicos têm cada um vem
  // de um resumo único de todos eles (``getProfileCards``), pedido uma vez
  // por modelo: os chips entram junto com o tópico, mesmo no primeiro
  // acesso, e só a tabela espera o próprio conteúdo. A fusão e a exclusão
  // remontam o ``ResultsCanvas``, e o resumo sai de novo.
  const chaveDoResumo = `${vc._modelKey ?? ""}|${hasMetadataVars}`;
  const [resumoDosCards, setResumoDosCards] = useState({ chave: null, porTopico: null });
  useEffect(() => {
    if (viz !== "vocab" || resumoDosCards.chave === chaveDoResumo || !backend.api.getProfileCards) return;
    let vivo = true;
    backend.api.getProfileCards(backend.project.id).then(
      (d) => new Map((d?.topics || []).map((c) => [c.n, c])),
      () => new Map(),
    ).then((porTopico) => {
      if (vivo) setResumoDosCards({ chave: chaveDoResumo, porTopico });
    });
    return () => { vivo = false; };
  }, [viz, chaveDoResumo]);
  const resumoPronto = resumoDosCards.chave === chaveDoResumo;
  const cardsDoTopico = resumoPronto && selectedTopic != null ? resumoDosCards.porTopico.get(selectedTopic) : null;
  const temVariaveis = hasMetadataVars && (cardsDoTopico?.variables ?? 0) > 0;
  const temSub = (cardsDoTopico?.underrepresented ?? 0) > 0;
  // Enquanto o resumo carrega, o card escolhido fica na tela (com o aviso
  // de carregando e o ícone de download no lugar), em vez de mostrar o
  // vocabulário por um instante e trocar.
  const perfil = (perfilEscolhido === "metadata" && temVariaveis) || (perfilEscolhido === "under" && temSub)
    || (perfilEscolhido !== "vocab" && !resumoPronto)
    ? perfilEscolhido
    : "vocab";
  // As linhas dos sub-representados, pedidas só com o card aberto e
  // guardadas por tópico: voltar a um tópico visto não pede de novo.
  // Enquanto não chegam, a tabela mostra o aviso de carregando, nunca as
  // linhas do tópico anterior.
  const linhasSub = useRef(new Map());
  const [, setLinhasSubVersao] = useState(0);
  const chaveSub = selectedTopic == null ? null : `${vc._modelKey ?? ""}|${selectedTopic}`;
  const dadosSub = chaveSub == null ? null : (linhasSub.current.get(chaveSub) ?? null);
  useEffect(() => {
    if (viz !== "vocab" || perfil !== "under" || chaveSub == null || linhasSub.current.has(chaveSub)) return;
    let vivo = true;
    backend.api.getTopicUnderrepresented(backend.project.id, selectedTopic).then((d) => {
      linhasSub.current.set(chaveSub, d);
      if (vivo) setLinhasSubVersao((v) => v + 1);
    }, () => {});
    return () => { vivo = false; };
  }, [viz, perfil, chaveSub]);
  const setPerfil = (k) => { setPerfilEscolhido(k); updateVizConfig("profileView", k); };
  // A ordem de cada tabela do Perfil fica aqui, fora delas: a de
  // Variáveis e a de Sub-representados são desmontadas enquanto os cards
  // do tópico novo carregam, e perdiam a ordem escolhida.
  const [ordensDoPerfil, setOrdensDoPerfil] = useState({});
  const ordemDoPerfil = (card) => [
    ordensDoPerfil[card] ?? null,
    (ordem) => setOrdensDoPerfil((atuais) => ({ ...atuais, [card]: ordem })),
  ];
  // O grupo dos sub-representados (todos, termos, variáveis) segue a mesma
  // regra da ordem.
  const grupoDosSub = useState("todos");

  // O dendrograma final e o pré-fusão são figuras independentes (a
  // segunda vem congelada do instante da fusão), então cada um guarda a
  // sua largura; o recorte top-N só existe no final.
  const [dendrogramCfg, setDendrogramCfgLocal] = useState(vc.dendrogram ?? { topN: null, width: null });
  const setDendrogramCfg = (v) => { setDendrogramCfgLocal(v); updateVizConfig("dendrogram", v); };
  const [dendrogramConfigOpen, setDendrogramConfigOpen] = useState(false);
  const [preFusionCfg, setPreFusionCfgLocal] = useState(vc.dendrogramPreFusion ?? { width: null });
  const setPreFusionCfg = (v) => { setPreFusionCfgLocal(v); updateVizConfig("dendrogramPreFusion", v); };
  const [preFusionConfigOpen, setPreFusionConfigOpen] = useState(false);
  const [dendroView, setDendroViewLocal] = useState(vc.dendrogramView ?? "final");
  const setDendroView = (v) => { setDendroViewLocal(v); updateVizConfig("dendrogramView", v); };

  // A subaba pré-fusão só existe com fusão aplicada: sem ela o endpoint
  // responde 404. No pacote standalone não há ``getRefineState``, e a
  // presença do JSON exportado já responde a pergunta. Enquanto a
  // resposta não chega (ou se falhar), a subaba fica escondida. A etapa
  // fica sempre montada, então a consulta segue ``topics``: ele é relido
  // a cada volta à etapa, e é assim que uma fusão feita na Etapa 07
  // chega aqui. Consultar só na montagem também perdia o F5, quando o
  // backend ainda não tem o modelo em memória e responde ``false``.
  const [hasPreFusion, setHasPreFusion] = useState(
    backend?.hasFile ? backend.hasFile("data/dendrogram-pre-fusion.json") : false
  );
  useEffect(() => {
    if (backend?.hasFile || !backend?.api?.getRefineState || !topics?.length) return;
    let cancelled = false;
    backend.api
      .getRefineState(backend.project.id)
      .then((res) => {
        if (cancelled) return;
        setHasPreFusion(!!res?.refine_state?.fusion_applied);
      })
      .catch(() => { if (!cancelled) setHasPreFusion(false); });
    return () => { cancelled = true; };
  }, [backend?.project?.id, topics]);
  const dendroTab = hasPreFusion ? dendroView : "final";

  // Árvore do dendrograma: a da CHD ou a de similaridade. Só se
  // escolhe quando o método foi a CHD; ``arvoreChd`` guarda, por subaba, se
  // a árvore da CHD existe (null: método não foi a CHD; false: fusão fora
  // de um ramo inteiro). Sem ela, vale a de similaridade.
  const [arvoreDendro, setArvoreDendroLocal] = useState(vc.dendrogramTree ?? "chd");
  const setArvoreDendro = (v) => { setArvoreDendroLocal(v); updateVizConfig("dendrogramTree", v); };
  const [arvoreChd, setArvoreChd] = useState({ final: null, preFusion: null });
  const avisarArvoreChd = (aba, disponivel) =>
    setArvoreChd((atual) => (atual[aba] === disponivel ? atual : { ...atual, [aba]: disponivel }));
  const arvoreEfetiva = arvoreChd[dendroTab] === false ? "similaridade" : arvoreDendro;

  // Quantidade de textos representativos por tópico no pacote exportado
  // (ver ``TextsConfig``) — persiste junto dos demais vizConfigs para o
  // ``ExportMenu`` (fora de ``ResultsCanvas``) ler o mesmo valor.
  const [textsCount, setTextsCountLocal] = useState(vc.textsCount ?? 100);
  const setTextsCount = (v) => { setTextsCountLocal(v); updateVizConfig("textsCount", v); };
  const [textsConfigOpen, setTextsConfigOpen] = useState(false);
  // Config das nuvens dos resultados: do projeto, e não dos vizConfigs,
  // porque sobrevive a um modelo novo (ver ``wordcloud_config.jsx``).
  const nuvem = useConfigDeNuvem(backend);
  const [wordcloudConfigOpen, setWordcloudConfigOpen] = useState(false);
  const [topicNetConfigOpen, setTopicNetConfigOpen] = useState(false);
  // Nós do cabeçalho onde o Corpus e os Documentos característicos
  // desenham o resumo e a marcação. Estado, e não ref: o portal só pode
  // apontar para eles depois que o cabeçalho monta.
  const [corpusAside, setCorpusAside] = useState(null);
  const [corpusAcao, setCorpusAcao] = useState(null);
  const [textsAside, setTextsAside] = useState(null);
  // Onde o Perfil, o χ², a nuvem e os documentos característicos põem o
  // ícone de download (os dados deles vivem no componente da tabela, da
  // figura ou da lista).
  const [perfilAcao, setPerfilAcao] = useState(null);
  const [textsAcao, setTextsAcao] = useState(null);
  const [chi2Acao, setChi2Acao] = useState(null);
  const [nuvemAcao, setNuvemAcao] = useState(null);
  // Balão do título de cada seção: o que é, como ler e uma dica, em
  // ``sections.<chave>.help``. No viewer exportado vale
  // ``helpViewer`` quando existe: o balão do app cita o que lá não se faz
  // (recalcular pelo ⚙, por exemplo).
  const ajuda = (chave, ns = "results") => {
    const doViewer = `${ns}:sections.${chave}.helpViewer`;
    const chaveFinal = backend.standalone && i18n.exists(doViewer) ? doViewer : `${ns}:sections.${chave}.help`;
    return t(chaveFinal, { returnObjects: true });
  };

  // timeSeries: config + applied derivados de vizConfigs persistido,
  // mesmo padrão de afc/umap acima. ``relative`` (absolutas/relativas)
  // fica FORA da config persistida — é uma escolha de visualização
  // barata de recalcular, controlada por um segmented control simples.
  const [timeSeriesConfig, setTimeSeriesConfigLocal] = useState(vc.timeSeries ?? null);
  const [timeSeriesApplied, setTimeSeriesApplied] = useState(vc.timeSeries != null);
  const setTimeSeriesConfig = (v) => {
    setTimeSeriesConfigLocal(v);
    setTimeSeriesApplied(true);
    updateVizConfig("timeSeries", v);
  };
  const [timeSeriesConfigOpen, setTimeSeriesConfigOpen] = useState(false);
  const [timeSeriesRelative, setTimeSeriesRelative] = useState(false);
  // Balão da série por ponto (um tópico) ou por período (todos os tópicos
  // daquele x). Escolha de leitura, como o toggle acima: fica fora da
  // config persistida.
  const [timeSeriesPorPeriodo, setTimeSeriesPorPeriodo] = useState(false);
  // Escores χ² ou contingência: os cards moram no cabeçalho da seção, e a
  // tabela só lê a escolha.
  const [chi2View, setChi2View] = useState("chi2");

  // Redes de palavras do corpus e do tópico, criadas pelo "+" e mostradas
  // em cards (``network/redes_estado.js``). Moram em
  // ``vizConfigs.redesPalavras``, que sobrevive a um modelo novo: os
  // resultados é que são refeitos, sob demanda. As configs de
  // projetos salvos sem cards (``totalNet*``, ``networkConfig``) são
  // convertidas na primeira leitura.
  // ``mudarRedes`` aceita o lado novo ou uma função do lado
  // atual, lido do state mais recente.
  const redesPalavras = redesDoProjeto(vc);
  const mudarRedes = (nome) => (mudanca) => {
    const s = stateRef.current;
    const atuais = redesDoProjeto(s?.vizConfigs);
    const lado = typeof mudanca === "function" ? mudanca(atuais[nome]) : mudanca;
    setState({ ...s, vizConfigs: { ...(s?.vizConfigs ?? {}), redesPalavras: { ...atuais, [nome]: lado } } });
  };
  // As redes de tópicos, no mesmo formato, em ``vizConfigs.redesTopicos``.
  const redesTopicos = redesTopicosDoProjeto(vc);
  const mudarRedesTopicos = (mudanca) => {
    const s = stateRef.current;
    const atual = redesTopicosDoProjeto(s?.vizConfigs);
    const lado = typeof mudanca === "function" ? mudanca(atual) : mudanca;
    setState({ ...s, vizConfigs: { ...(s?.vizConfigs ?? {}), redesTopicos: lado } });
  };
  // Os mapas semânticos e as AC, no mesmo formato, em
  // ``vizConfigs.mapasSemanticos`` e ``vizConfigs.analisesAc``.
  // No pacote, só os que vieram: um
  // plano cuja projeção ou ajuste não estava pronto na exportação fica de
  // fora.
  const soOsDoPacote = (lado, pasta) => (backend?.hasFile
    ? ladoValido({ ...lado, redes: lado.redes.filter((r) => backend.hasFile(`data/${pasta}/r${r.id}.json`)) })
    : lado);
  const mudarPlanos = (chave, lerDo) => (mudanca) => {
    const s = stateRef.current;
    const atual = lerDo(s?.vizConfigs);
    const lado = typeof mudanca === "function" ? mudanca(atual) : mudanca;
    setState({ ...s, vizConfigs: { ...(s?.vizConfigs ?? {}), [chave]: lado } });
  };
  const mapasSemanticos = soOsDoPacote(mapasDoProjeto(vc), "semantic-maps");
  const mudarMapasSemanticos = mudarPlanos(MAPA.chave, mapasDoProjeto);
  const analisesAc = soOsDoPacote(acsDoProjeto(vc), "afc");
  const mudarAnalisesAc = mudarPlanos(AC.chave, acsDoProjeto);
  const [totalNetConfigOpen, setTotalNetConfigOpen] = useState(false);

  // Detecta mudança de modelo enquanto ResultsCanvas está montado:
  // quando _modelKey muda (novo modelo executado), relê as configs locais do
  // vizConfigs novo: só a das abas abertas sobreviveu, e essas
  // recalculam ao serem acessadas.
  const prevModelKeyRef = useRef(vc._modelKey);
  useEffect(() => {
    const currentKey = state?.vizConfigs?._modelKey;
    if (currentKey !== undefined && currentKey !== prevModelKeyRef.current) {
      prevModelKeyRef.current = currentKey;
      const novo = state.vizConfigs;
      setTimeSeriesConfigLocal(novo.timeSeries ?? null);
      setTimeSeriesApplied(novo.timeSeries != null);
      // O Perfil de um modelo novo sempre abre no Vocabulário.
      setPerfilEscolhido("vocab");
    }
  }, [state?.vizConfigs?._modelKey]);

  // Cada modo (visão geral / tópico) lembra a última aba usada nele,
  // então ir e voltar entre os dois devolve o usuário exatamente onde
  // estava. Trocar de tópico sem sair do modo mantém a aba atual —
  // selectedTopic só muda o contexto. Na primeira visita de cada modo
  // (ou se a aba lembrada não estiver aberta) cai na primeira aba aberta
  // do modo.
  const topicTabVisivel = (k) => visibleTopicTabs.some(([chave]) => chave === k);
  // As redes ficam montadas (ocultas) enquanto a aba estiver na barra, para
  // preservar o estado entre abas; ocultar a aba as desmonta.
  const abaNaBarra = (k) => visibleGlobalTabs.some(([chave]) => chave === k);
  // Sem nenhuma aba aberta, nenhuma fica ativa e o canvas aponta o +.
  const primeiraDoTopico = visibleTopicTabs[0]?.[0] ?? null;
  const primeiraGeral = visibleGlobalTabs[0]?.[0] ?? null;
  // A aba lembrada pode ter sido ocultada, deixado de se aplicar ou, no
  // viewer, ser de uma vista que o pacote não levou.
  const abaFora = TOPIC_TAB_KEYS.has(viz)
    ? !topicTabVisivel(viz)
    : GLOBAL_TAB_KEYS.has(viz) && !visibleGlobalTabs.some(([k]) => k === viz);
  useEffect(() => {
    if (!abaFora) return;
    setViz(TOPIC_TAB_KEYS.has(viz) ? primeiraDoTopico : primeiraGeral);
  }, [abaFora, viz]);
  // A aba "Corpus" nasce na primeira visita e não morre mais: ela lê o
  // corpus do disco, então montá-la de saída cobraria essa leitura de quem
  // nunca a abre, e desmontá-la perderia a página em que o usuário estava.
  const [corpusMontado, setCorpusMontado] = useState(false);
  useEffect(() => { if (viz === "corpus") setCorpusMontado(true); }, [viz]);
  useEffect(() => {
    definirTopicoContextual(7, AJUDA_DA_ABA[viz] ?? null);
    return () => definirTopicoContextual(7, null);
  }, [viz]);
  const handleSelectTopic = (n) => {
    setSelectedTopic(n);
    if (!GLOBAL_TAB_KEYS.has(viz)) return;
    setViz(topicTabVisivel(lastTopicViz) ? lastTopicViz : primeiraDoTopico);
  };
  const handleClearTopic = () => {
    setSelectedTopic(null);
    if (!TOPIC_TAB_KEYS.has(viz)) return;
    const isVisible = visibleGlobalTabs.some(([k]) => k === lastGlobalViz);
    setViz(isVisible ? lastGlobalViz : primeiraGeral);
  };
  // Ocultar a aba ativa leva à vizinha da esquerda, ou à da direita se ela
  // era a primeira; sem nenhuma, fica sem aba ativa.
  const ocultar = (k) => {
    const abas = (TOPIC_TAB_KEYS.has(k) ? visibleTopicTabs : visibleGlobalTabs).map(([chave]) => chave);
    const i = abas.indexOf(k);
    ocultarAba(k);
    if (viz === k) setViz(abas[i > 0 ? i - 1 : i + 1] ?? null);
  };
  // Itens do catálogo do modo, com o estado de cada um: "aberta" com
  // aba; "oculta" sem aba mas com algo guardado no projeto. O que sai direto
  // do modelo (dendrograma, χ², Perfil, nuvem) nunca fica "oculta".
  const guardado = {
    "topic-network": redesTopicos.redes.length > 0,
    umap: mapasSemanticos.redes.length > 0,
    ac: analisesAc.redes.length > 0,
    "time-series": timeSeriesApplied,
    "words-global": redesPalavras.corpus.redes.length > 0,
    coherence: Boolean(coh.resultado?.runs?.length || coh.curva?.curva?.pontos?.length),
    "words-topic": redesPalavras.topico.redes.length > 0,
  };
  const itensDoCatalogo = (lista, abertas) => lista.map(([chave, id]) => ({
    chave,
    nome: t(`catalogo.items.${id}.name`),
    desc: t(`catalogo.items.${id}.desc`),
    estado: abertas.includes(chave) ? "aberta" : (guardado[chave] ? "oculta" : null),
    indisponivel: TOPIC_TAB_KEYS.has(chave) ? null : indisponivel(chave),
  }));
  const catalogo = backend.standalone ? null : (selectedTopic == null
    ? itensDoCatalogo(CATALOGO_GERAL, abasAbertas.geral)
    : itensDoCatalogo(CATALOGO_TOPICO, abasAbertas.topico));
  // Nome completo da aba (balão, catálogo, diálogo de ocultar); a aba
  // mostra o curto.
  const tituloDaAba = (k) => {
    return ITEM_DO_CATALOGO[k] ? t(`catalogo.items.${ITEM_DO_CATALOGO[k]}.name`) : t(rotuloDaAba[k]);
  };
  const abasDaBarra = (selectedTopic == null ? visibleGlobalTabs : visibleTopicTabs).map(([k, l]) => ({
    chave: k,
    rotulo: t(l),
    titulo: tituloDaAba(k),
  }));

  // Cross-click da rede de tópicos: clicar num nó na rede leva ao
  // detalhe. Mesma intenção que clicar no item do rail.
  const onNodeClick = (n) => handleSelectTopic(n);

  // Resolve o rótulo/índice do tópico selecionado para o destaque no rail.
  const selectedIdx = selectedTopic == null
    ? -1
    : topics.findIndex((tp) => tp.n === selectedTopic);
  const selectedColor = selectedIdx >= 0
    ? TOPIC_PALETTE[selectedIdx % TOPIC_PALETTE.length]
    : TOPIC_PALETTE[0];
  // Um tópico excluído ou absorvido numa fusão na Etapa 07 some da lista,
  // e as abas por tópico ficariam presas a um número que não existe mais.
  useEffect(() => {
    if (selectedTopic != null && topics.length > 0 && selectedIdx < 0) handleClearTopic();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTopic, selectedIdx, topics.length]);
  // As três abas de rede vão do topo ao rodapé da coluna, alinhando o fim
  // do canvas do vis.js com o fim do rail de tópicos; todo leitor paginado
  // (textos representativos, corpus, vocabulário, variáveis, χ²) usa a mesma
  // coluna elástica para que só o corpo da lista role — cabeçalho, busca e
  // paginação ficam fixos, como no modal equivalente das redes. A coerência
  // também: formulário fixo, matriz ou curva rolando por dentro. As demais
  // abas continuam rolando dentro do ``.r7-viz``.
  const isFillTab = viz === "topic-network" || viz === "words-global" || viz === "words-topic" || viz === "texts" || viz === "corpus" || viz === "vocab" || viz === "chi2" || viz === "coherence";
  const totalDocs = topics.reduce((sum, tp) => sum + (Number(tp.n_documents) || 0), 0) || 1;
  const classifiedPct = Number.isFinite(summary?.classified_pct)
    ? summary.classified_pct
    : 0;

  // Participação do tópico nos documentos classificados, em %.
  const shareOf = (tp) => (totalDocs > 0 && Number.isFinite(tp.n_documents)
    ? (tp.n_documents / totalDocs) * 100
    : (Number.isFinite(tp.share_pct) ? tp.share_pct : 0));
  const railTerms = filterTerms(railQuery);
  const railShown = topics.filter((tp) => topicMatches(tp, railTerms)).length;
  const railFilter = { query: railQuery, onChange: setRailQuery, shown: railShown, total: topics.length };

  // Setas do teclado: ← → passam de aba (na visão geral e no tópico, dando
  // a volta); ↑ ↓ andam pelo trilho como uma lista só, a visão geral em
  // cima e depois os tópicos que o filtro deixa à vista: ↑ no primeiro
  // tópico sobe para a visão geral, ↓ nela volta ao último tópico
  // consultado, e nas pontas param. Com o cursor sobre uma área que rola
  // por conta própria (``pointerOverScroll``), ↑ ↓ são dela. Ficam de fora
  // quando o foco está num campo ou num divisor (que usam as setas), quando
  // há modal ou popover aberto e quando a Etapa 08 não está na tela (ela
  // segue montada, oculta).
  //
  // Tab duas vezes seguidas alterna entre a visão geral e o último tópico
  // consultado. O primeiro Tab segue normal; o segundo é desfeito (o foco
  // sai de onde o primeiro o pôs). Vale com o foco fora de qualquer
  // controle ou num controle que o recebeu pelo mouse (o tópico clicado no
  // trilho). Com o foco vindo do teclado (``:focus-visible``), Tab só
  // navega: quem percorre os botões depressa não troca de vista sem querer
  // (Esc tira o foco antes).
  const canvasRef = useRef(null);
  const lastTopic = useRef(selectedTopic);
  if (selectedTopic != null) lastTopic.current = selectedTopic;
  const tabArmed = useRef(0);
  const arrowNav = useRef(null);
  arrowNav.current = (key) => {
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const tabs = (selectedTopic == null ? visibleGlobalTabs : visibleTopicTabs).map(([k]) => k);
      if (!tabs.length) return false;
      const step = key === "ArrowRight" ? 1 : -1;
      setViz(tabs[(tabs.indexOf(viz) + step + tabs.length) % tabs.length]);
      return true;
    }
    const shown = topics.filter((tp) => topicMatches(tp, railTerms)).map((tp) => tp.n);
    if (key === "Tab") {
      const back = topics.some((tp) => tp.n === lastTopic.current) ? lastTopic.current : shown[0];
      if (selectedTopic != null) handleClearTopic();
      else if (back != null) handleSelectTopic(back);
      return true;
    }
    if (pointerOverScroll(canvasRef.current)) return false;
    if (selectedTopic == null) {
      if (key !== "ArrowDown" || !shown.length) return false;
      handleSelectTopic(shown.includes(lastTopic.current) ? lastTopic.current : shown[0]);
      return true;
    }
    const at = shown.indexOf(selectedTopic);
    if (at === 0 && key === "ArrowUp") {
      handleClearTopic();
      return true;
    }
    const next = at < 0 ? 0 : at + (key === "ArrowDown" ? 1 : -1);
    if (next < 0 || next >= shown.length) return false;
    handleSelectTopic(shown[next]);
    return true;
  };
  useEffect(() => {
    const onTab = (e) => {
      const now = performance.now();
      const armed = tabArmed.current;
      const el = document.activeElement;
      const idle = !el || el === document.body || !el.closest(TAB_CONTROLS) || !el.matches(":focus-visible");
      tabArmed.current = !e.repeat && idle ? now : 0;
      if (e.repeat || !armed || now - armed >= DOUBLE_TAB_MS) return;
      tabArmed.current = 0;
      e.preventDefault();
      el?.blur?.();
      arrowNav.current("Tab");
    };
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key !== "Tab" && !ARROW_KEYS.has(e.key)) return;
      if (!canvasRef.current || canvasRef.current.offsetParent === null || hasOpenLayer()) return;
      if (e.key === "Tab") return onTab(e);
      if (e.target?.closest?.(ARROW_OWNERS)) return;
      if (arrowNav.current(e.key)) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // Renomear pelo trilho (ver ``rail_label.jsx``). A resposta já traz o
  // sumário com o rótulo novo, que vira a lista viva de tópicos. O
  // rascunho da Etapa 07 daquele tópico, no mesmo alvo, é descartado; o
  // aviso de máscara faz a pílula recontar a cobertura. Se a máscara
  // exibida mudou ou ficou defasada (409), o alvo é relido.
  const alvoDosRotulos = useAlvoDosRotulos(backend);
  // Rótulo de cada item do trilho, por número, para o duplo clique no
  // item inteiro abrir o campo.
  const rotulosDoTrilho = useRef(new Map());
  const renomear = (n, rotulo) => {
    const mask = alvoDosRotulos.mask;
    return backend.api
      .refineTopicLabel(backend.project.id, n, rotulo, mask)
      .then((res) => {
        onTopicsChanged(res.refine.topics);
        const s = stateRef.current;
        const patch = semRascunhoDoTopico(s?.refine, mask, n);
        if (patch) setState({ ...s, refine: { ...(s?.refine ?? {}), ...patch } });
        if (mask) avisarMascaraMudou();
        backend.refresh && backend.refresh();
      })
      .catch((e) => {
        alvoDosRotulos.recarregar();
        throw e;
      });
  };
  // O tópico escolhido pelas setas fica à vista no trilho.
  useEffect(() => {
    const rail = canvasRef.current?.parentElement?.querySelector(".r7-rail-topics");
    rail?.querySelector(".active, .is-active")?.scrollIntoView({ block: "nearest" });
  }, [selectedTopic]);
  // Trilho de tópicos. No modo compacto cada tópico vira um chip no formato
  // das abas dos modais de palavras (cor do tópico na borda, cheio quando
  // ativo), só com o número; rótulo e participação vão no ``title``.
  const renderRail = (mode) => mode === "compact" ? (
    <aside className="r7-rail r7-rail--compact">
      <button
        type="button"
        className={"txm__tab r7-chip" + (selectedTopic == null ? " is-active" : "")}
        onClick={handleClearTopic}
        title={t("rail.overview")}
        aria-label={t("rail.overview")}
      >
        <StepIcon id="results" size={20} />
      </button>
      <RailFilterChip {...railFilter} />
      <div className="r7-rail-topics">
        {topics.map((tp, idx) => {
          if (!topicMatches(tp, railTerms)) return null;
          const color = TOPIC_PALETTE[idx % TOPIC_PALETTE.length];
          const isActive = tp.n === selectedTopic;
          return (
            <button
              key={tp.n}
              type="button"
              className={"txm__tab r7-chip" + (isActive ? " is-active" : "")}
              style={{ borderColor: color, background: isActive ? color : undefined, color: isActive ? "#fff" : color }}
              onClick={() => handleSelectTopic(tp.n)}
              title={`${tp.label} · ${percentual(shareOf(tp), 100)}%`}
            >
              {numeroFormatado(tp.n)}
            </button>
          );
        })}
      </div>
    </aside>
  ) : (
    <aside className="r7-rail">
      <div
        className={"r7-overview" + (selectedTopic == null ? " active" : "")}
        onClick={handleClearTopic}
      >
        <span className="r7-overview__titulo">{t("rail.overview")}</span>
        <div className="sub">{t("rail.overviewSub", { count: topics.length, pct: percentual(classifiedPct, 100) })}</div>
      </div>
      <RailTopicsHead
        label={t("common:terms.topics")}
        {...railFilter}
      />
      <div className="r7-rail-topics">
      {topics.map((tp, idx) => {
        if (!topicMatches(tp, railTerms)) return null;
        const color = TOPIC_PALETTE[idx % TOPIC_PALETTE.length];
        const isActive = tp.n === selectedTopic;
        return (
          <div
            key={tp.n}
            className={"r7-rail-item" + (isActive ? " active" : "")}
            onClick={() => handleSelectTopic(tp.n)}
            onDoubleClick={() => rotulosDoTrilho.current.get(tp.n)?.abrir()}
            style={{ borderLeftColor: isActive ? color : "transparent" }}
            title={tp.label}
          >
            <div className="top">
              <span className="num" style={{ color }}>
                {numeroFormatado(tp.n)}
              </span>
              <RotuloDoTrilho
                ref={(r) => { if (r) rotulosDoTrilho.current.set(tp.n, r); else rotulosDoTrilho.current.delete(tp.n); }}
                tp={tp}
                alvo={alvoDosRotulos}
                editavel={!backend.standalone}
                onGravar={(rotulo) => renomear(tp.n, rotulo)}
              />
              <span className="stat">{percentual(shareOf(tp), 100)}%</span>
            </div>
            <div className="words">{(tp.words || []).slice(0, 5).join(" · ")}</div>
          </div>
        );
      })}
      </div>
    </aside>
  );

  return (
    <RailSplit chave="results.rail" className="r7-layout" rail={renderRail}>
      <section className="r7-canvas" ref={canvasRef}>
        {/* Tab bar — no modo geral mostra abas globais; no modo tópico mostra
            as abas de resultado do tópico para manter o tipo de vista
            ao trocar de tópico. */}
        <BarraDeAbas
          abas={abasDaBarra}
          ativa={viz}
          onAtivar={setViz}
          catalogo={catalogo}
          onAbrir={abrirAba}
          onOcultar={ocultar}
        />

        <div className={"r7-viz" + (isFillTab ? " r7-viz--fill" : "")}>
          {/* ===== Redes de tópicos — vis.js enriquecida, em cards =====
              Tópicos + palavras-χ² + metadados; uma rede por card.
              Mantido montado (display:none) para preservar estado entre abas. */}
          {abaNaBarra("topic-network") && (<div
            className={viz === "topic-network" ? "r7-fill-col" : undefined}
            style={{ display: viz === "topic-network" ? undefined : "none" }}
          >
            <TopicNetworks
              backend={backend}
              availableTopics={topics}
              onSelect={onNodeClick}
              metadataVariables={variaveisCategoricas(state)}
              modelKey={`${vc._modelKey ?? ""}|${estrutura}`}
              lado={redesTopicos}
              onLado={mudarRedesTopicos}
              configOpen={topicNetConfigOpen}
              setConfigOpen={setTopicNetConfigOpen}
            />
          </div>)}

          {/* ===== Dendrograma — subabas final / pré-fusão =====
              Os dois saem da mesma função de plot; o pré-fusão é a
              figura congelada no instante da fusão, com os rótulos do
              modelo inicial reaplicados a cada request (editáveis na
              Etapa 07). Os cards Final/Pré-fusão ficam no cabeçalho, ao
              lado do ⚙; sem fusão eles nem aparecem e só o final é
              montado. */}
          {viz === "dendrogram" && (
            <PanelSection
              title={t("common:terms.dendrogram")}
              help={ajuda("dendrogram")}
              switcher={(
                <SectionSwitch
                  options={[
                    ["final", t("sections.dendrogram.final")],
                    ["preFusion", t("sections.dendrogram.preFusion"), !hasPreFusion && t("sections.dendrogram.preFusionUnavailable")],
                  ]}
                  value={dendroTab}
                  onChange={setDendroView}
                />
              )}
              hint={dendroTab === "final" && dendrogramCfg.topN != null && arvoreEfetiva !== "chd" ? t("sections.dendrogram.hintTopN", { n: dendrogramCfg.topN }) : null}
              aside={arvoreChd[dendroTab] != null && (
                <SectionSwitch
                  options={[
                    ["chd", t("sections.dendrogram.treeChd"), arvoreChd[dendroTab] ? false : t("sections.dendrogram.treeChdUnavailable")],
                    ["similaridade", t("sections.dendrogram.treeSimilarity")],
                  ]}
                  value={arvoreEfetiva}
                  onChange={setArvoreDendro}
                />
              )}
              action={<>{dendroTab === "final" ? (
                <ConfigTrigger key="final" open={dendrogramConfigOpen} onToggle={() => setDendrogramConfigOpen((v) => !v)} title={t("sections.dendrogram.configure")}>
                  {(anchorRef) => (
                    <DendrogramConfig
                      open={dendrogramConfigOpen}
                      anchorRef={anchorRef}
                      topN={dendrogramCfg.topN}
                      width={dendrogramCfg.width}
                      onApply={(cfg) => setDendrogramCfg(cfg)}
                      onClose={() => setDendrogramConfigOpen(false)}
                    />
                  )}
                </ConfigTrigger>
              ) : (
                <ConfigTrigger key="preFusion" open={preFusionConfigOpen} onToggle={() => setPreFusionConfigOpen((v) => !v)} title={t("sections.dendrogram.configurePreFusion")}>
                  {(anchorRef) => (
                    <DendrogramConfig
                      open={preFusionConfigOpen}
                      anchorRef={anchorRef}
                      width={preFusionCfg.width}
                      withTopN={false}
                      onApply={(cfg) => setPreFusionCfg({ width: cfg.width })}
                      onClose={() => setPreFusionConfigOpen(false)}
                    />
                  )}
                </ConfigTrigger>
              )}
              <MenuDeDownload
                oQue={t("common:terms.dendrogram")}
                imagem={imagemDoGrafico(t(dendroTab === "final" ? "exports:files.dendrogramImage" : "exports:files.dendrogramPreFusionImage"))}
                dados={backend.standalone ? null : {
                  formatos: FORMATOS_DE_DADOS,
                  variasTabelas: true,
                  baixar: (formato) => backend.api.downloadDendrogramData(
                    backend.project.id,
                    { topN: dendroTab === "final" ? dendrogramCfg.topN : null, arvore: arvoreEfetiva, preFusao: dendroTab !== "final" },
                    formato,
                  ),
                }}
              /></>}
            >
              {dendroTab === "final"
                ? <PlotlyDendrogram key="final" backend={backend} topN={dendrogramCfg.topN} width={dendrogramCfg.width} availableTopics={topics} arvore={arvoreEfetiva} onArvoreChd={(v) => avisarArvoreChd("final", v)} />
                : <PlotlyDendrogram key="preFusion" backend={backend} preFusion={true} width={preFusionCfg.width} availableTopics={topics} arvore={arvoreEfetiva} onArvoreChd={(v) => avisarArvoreChd("preFusion", v)} />}
            </PanelSection>
          )}

          {/* ===== Mapa semântico dos resultados, em cards ===== */}
          {viz === "umap" && (
            <SemanticMaps
              backend={backend}
              availableTopics={topics}
              metadataVariables={variaveisCategoricas(state)}
              modelKey={`${vc._modelKey ?? ""}|${estrutura}`}
              lado={mapasSemanticos}
              onLado={mudarMapasSemanticos}
              help={ajuda("resultsMap")}
            />
          )}

          {/* Com título, como as demais abas globais.
              Montada sob demanda (ler o corpus é I/O que quem nunca abre a
              aba não deve pagar) e mantida montada dali em diante, como as
              redes: clicar na tag de um tópico e voltar tem de devolver a
              página em que se estava, não o começo do corpus. */}
          {corpusMontado && abaNaBarra("corpus") && (
            <div
              className={viz === "corpus" ? "r7-fill-col" : undefined}
              style={{ display: viz === "corpus" ? undefined : "none" }}
            >
              <PanelSection
                fill
                title={t("sections.corpus.title")}
                help={ajuda("corpus")}
                action={<span ref={setCorpusAcao} style={{ display: "contents" }} />}
                aside={<span ref={setCorpusAside} style={{ display: "contents" }} />}
              >
                <CorpusPanel
                  backend={backend}
                  projectId={backend.project.id}
                  headerSlot={corpusAside}
                  acaoSlot={corpusAcao}
                  availableTopics={topics}
                  onSelecionarTopico={handleSelectTopic}
                />
              </PanelSection>
            </div>
          )}

          {/* ===== Topic result tabs — cada aba exibe uma viz específica. */}
          {/* Perfil: vocabulário e variáveis associadas, uma tabela por
              card. As duas medem coisas de natureza diferente (termo e
              categoria de documento), e numa tabela só metade das colunas
              ficaria vazia. O card Vocabulário aparece sempre, mesmo
              sozinho: diz que o que está na tela é o perfil lexical. O de
              variáveis só com alguma variável associada ao tópico; o de
              sub-representados, que junta termos e categorias (lá só o χ²
              se aplica aos dois), só com algum item sub-representado. */}
          {viz === "vocab" && selectedTopic != null && (
            <PanelSection
              fill
              title={t("tabs.profile")}
              help={ajuda("profile")}
              switcher={
                <SectionSwitch
                  options={[
                    ["vocab", t("common:terms.vocabulary")],
                    ...(temVariaveis ? [["metadata", t("tabs.associatedVariables")]] : []),
                    ...(temSub ? [["under", t("tabs.underrepresented")]] : []),
                  ]}
                  value={perfil}
                  onChange={setPerfil}
                />
              }
              action={<span ref={setPerfilAcao} style={{ display: "contents" }} />}
            >
              {perfil === "metadata" && <TopicMetadataVariables backend={backend} topicN={selectedTopic} color={selectedColor} availableTopics={topics} acaoSlot={perfilAcao} ordem={ordemDoPerfil("metadata")} />}
              {perfil === "under" && <TopicUnderrepresented backend={backend} topicN={selectedTopic} color={selectedColor} availableTopics={topics} dados={dadosSub} acaoSlot={perfilAcao} ordem={ordemDoPerfil("under")} grupo={grupoDosSub} />}
              {perfil === "vocab" && <TopicVocabulary backend={backend} topicN={selectedTopic} color={selectedColor} availableTopics={topics} acaoSlot={perfilAcao} ordem={ordemDoPerfil("vocab")} />}
            </PanelSection>
          )}
          {viz === "texts" && selectedTopic != null && (
            <PanelSection
              fill
              title={t("sections.texts.title")}
              help={ajuda("texts")}
              aside={<span ref={setTextsAside} style={{ display: "contents" }} />}
              action={<>
                <ConfigTrigger open={textsConfigOpen} onToggle={() => setTextsConfigOpen((v) => !v)} title={t("sections.texts.configure")}>
                  {(anchorRef) => (
                    <TextsConfig
                      open={textsConfigOpen}
                      anchorRef={anchorRef}
                      count={textsCount}
                      onApply={setTextsCount}
                      onClose={() => setTextsConfigOpen(false)}
                    />
                  )}
                </ConfigTrigger>
                <span ref={setTextsAcao} style={{ display: "contents" }} />
              </>}
            >

              <HighlightedTexts
                backend={backend}
                topicN={selectedTopic}
                availableTopics={topics}
                headerSlot={textsAside}
                acaoSlot={textsAcao}
              />
            </PanelSection>
          )}
          {/* Mantido montado (display:none) enquanto o tópico não muda —
              mesma técnica da rede de tópicos, para preservar o nó
              destacado ao trocar de aba. Desmonta ao trocar de tópico,
              porque aí a rede é outra mesmo. */}
          {selectedTopic != null && topicTabVisivel("words-topic") && (
            <div
              className={viz === "words-topic" ? "r7-fill-col" : undefined}
              style={{ display: viz === "words-topic" ? undefined : "none" }}
            >
              <TopicWordNetworks
                backend={backend}
                topicN={selectedTopic}
                topicColor={selectedColor}
                availableTopics={topics}
                lado={redesPalavras.topico}
                onLado={mudarRedes("topico")}
                configOpen={networkConfigOpen}
                setConfigOpen={setNetworkConfigOpen}
              />
            </div>
          )}
          {viz === "wordcloud" && selectedTopic != null && (
            <PanelSection
              title={t("tabs.wordCloud")}
              help={ajuda("wordcloud")}
              hint={t("sections.wordcloud.hint")}
              action={<>
                {!backend.standalone && (
                  <ConfigTrigger open={wordcloudConfigOpen} onToggle={() => setWordcloudConfigOpen((v) => !v)} title={t("sections.wordcloud.configure")}>
                    {(anchorRef) => (
                      <WordcloudConfig
                        open={wordcloudConfigOpen}
                        anchorRef={anchorRef}
                        config={nuvem.config}
                        onApply={nuvem.aplicar}
                        onClose={() => setWordcloudConfigOpen(false)}
                      />
                    )}
                  </ConfigTrigger>
                )}
                <span ref={setNuvemAcao} style={{ display: "contents" }} />
              </>}
            >
              {nuvem.pronta && (
                <TopicWordcloud
                  backend={backend}
                  topicN={selectedTopic}
                  availableTopics={topics}
                  opts={nuvem.opts}
                  acaoSlot={nuvemAcao}
                />
              )}
            </PanelSection>
          )}
          {/* ===== Globals standalone (não estão em nenhum Painel) ===== */}
          {viz === "ac" && !isMultilingual && (
            <CorrespondenceAnalyses
              backend={backend}
              availableTopics={topics}
              metadataVariables={variaveisCategoricas(state)}
              lado={analisesAc}
              onLado={mudarAnalisesAc}
              help={ajuda("afc")}
            />
          )}
          {viz === "time-series" && hasTemporalVar && (
            <PanelSection
              title={t("common:terms.timeSeries")}
              help={ajuda("timeSeries")}
              hint={timeSeriesConfig
                ? [
                    dateColumn,
                    timeSeriesConfig.date_format === FORMATO_ORDINAL
                      ? (timeSeriesConfig.n_bins > 0 ? t("sections.timeSeries.hintBins", { n: timeSeriesConfig.n_bins }) : null)
                      : timeSeriesConfig.n_bins == null
                        ? t("sections.timeSeries.hintAuto")
                        : (timeSeriesConfig.n_bins === 0 ? t("sections.timeSeries.hintNoBinning") : t("sections.timeSeries.hintBins", { n: timeSeriesConfig.n_bins })),
                    timeSeriesConfig.topics?.length ? t("sections.timeSeries.hintSelectedTopics", { count: timeSeriesConfig.topics.length }) : null,
                  ].filter(Boolean).join(" · ")
                : null}
              switcher={timeSeriesApplied && (
                <SectionSwitch
                  options={[["absolute", t("sections.timeSeries.absolute")], ["relative", t("sections.timeSeries.relative")]]}
                  value={timeSeriesRelative ? "relative" : "absolute"}
                  onChange={(k) => setTimeSeriesRelative(k === "relative")}
                />
              )}
              aside={timeSeriesApplied && (
                <SectionSwitch
                  options={[["ponto", t("sections.timeSeries.tipPoint")], ["periodo", t("sections.timeSeries.tipPeriod")]]}
                  value={timeSeriesPorPeriodo ? "periodo" : "ponto"}
                  onChange={(k) => setTimeSeriesPorPeriodo(k === "periodo")}
                />
              )}
              action={<>
                <ConfigTrigger open={timeSeriesConfigOpen} onToggle={() => setTimeSeriesConfigOpen((v) => !v)} title={t("sections.timeSeries.configure")}>
                  {(anchorRef) => (
                    <TimeSeriesConfig
                      open={timeSeriesConfigOpen}
                      anchorRef={anchorRef}
                      config={timeSeriesConfig ?? {}}
                      onApply={(cfg) => setTimeSeriesConfig(cfg)}
                      onClose={() => setTimeSeriesConfigOpen(false)}
                      availableTopics={topics}
                      backend={backend}
                      dateColumn={dateColumn}
                    />
                  )}
                </ConfigTrigger>
                {timeSeriesApplied && (
                  <MenuDeDownload
                    oQue={t("common:terms.timeSeries")}
                    imagem={imagemDoGrafico(t("exports:files.timeSeriesImage"))}
                    dados={backend.standalone ? null : {
                      formatos: FORMATOS_DE_DADOS,
                      baixar: (formato) => backend.api.downloadTimeSeriesData(
                        backend.project.id,
                        { ...timeSeriesConfig, date_column: dateColumn },
                        formato,
                      ),
                    }}
                  />
                )}
              </>}
            >
              {!timeSeriesApplied ? (
                <ConfigPrompt onOpen={() => setTimeSeriesConfigOpen(true)}>
                  {t("sections.timeSeries.prompt")}
                </ConfigPrompt>
              ) : (
                <PlotlyTimeSeries
                  backend={backend}
                  availableTopics={topics}
                  timeSeriesConfig={{
                    ...timeSeriesConfig,
                    date_column: dateColumn,
                    relative: timeSeriesRelative,
                    por_periodo: timeSeriesPorPeriodo,
                  }}
                />
              )}
            </PanelSection>
          )}
          {/* Mantido montado (display:none) — mesma técnica da rede de
              tópicos, para preservar o nó destacado ao trocar de aba. */}
          {abaNaBarra("words-global") && (<div
            className={viz === "words-global" ? "r7-fill-col" : undefined}
            style={{ display: viz === "words-global" ? undefined : "none" }}
          >
            <TotalWordNetworks
              backend={backend}
              availableTopics={topics}
              lado={redesPalavras.corpus}
              onLado={mudarRedes("corpus")}
              configOpen={totalNetConfigOpen}
              setConfigOpen={setTotalNetConfigOpen}
            />
          </div>)}
          {viz === "chi2" && (
            <PanelSection
              fill
              title={t("sections.chi2.title")}
              help={ajuda("chi2")}
              switcher={
                <SectionSwitch
                  options={[["chi2", t("viz:chi2.tabScores")], ["contingencia", t("viz:chi2.tabContingency")]]}
                  value={chi2View}
                  onChange={setChi2View}
                />
              }
              action={<span ref={setChi2Acao} style={{ display: "contents" }} />}
            >
              <TopicChi2Stats backend={backend} availableTopics={topics} subTab={chi2View} acaoSlot={chi2Acao} />
            </PanelSection>
          )}

          {viz === "coherence" && (
            <PanelSection
              fill
              title={t("common:terms.coherenceDiversity")}
              help={ajuda("coherence")}
              action={
                backend.standalone ? null : (
                  <MenuDaCoerencia
                    coh={coh}
                    modelComplete
                    backend={backend}
                    jobId={backend.project.id}
                  />
                )
              }
            >
              <CoherenceTab
                state={state}
                setState={setState}
                modelComplete
                coh={coh}
                scope="final"
                topics={topics}
                somenteLeitura={Boolean(backend.standalone)}
              />
            </PanelSection>
          )}

          {/* Se uma aba por tópico estiver de algum modo ativa sem um
              tópico (caso de borda com estado inconsistente), pede para
              escolher. */}
          {TOPIC_TAB_KEYS.has(viz) && selectedTopic == null && (
            <div style={{
              padding: 24,
              fontFamily: "var(--mono)",
              fontSize: 12,
              color: "var(--ink-3)",
            }}>
              {t("rail.chooseTopic")}
            </div>
          )}
          {abasDaBarra.length === 0 && (
            <div className="r7-sem-abas meta-mono">{t("catalogo.empty")}</div>
          )}
        </div>
      </section>
    </RailSplit>
  );
}

/* ============== ETAPA 08 — RESULTADOS ============== */
// ``titleKicker``: texto do cabeçalho que normalmente identifica a etapa
// ("Etapa 08 — Resultados"). O viewer standalone (``standalone/main.jsx``)
// substitui por "Visualizador - <Projeto> - <data>" — fora do wizard não
// há "Etapa 08", e o hash identifica esta exportação específica. Sem
// override, cai na chave traduzida ``header.kicker``.
// Assinatura da estrutura dos tópicos: número, tamanho e palavras de cada
// um. Muda com fusão, exclusão e redução de outliers (e com o desfazer de
// cada uma), e fica igual quando só os rótulos ou a máscara mudam, que as
// vizs já acompanham sem refazer nada. ``null`` sem sumário carregado.
function assinaturaDaEstrutura(topicsData) {
  if (!topicsData) return null;
  const topicos = (topicsData.topics || []).map(
    (tp) => `${tp.n}:${tp.n_documents}:${(tp.words || []).join(",")}`,
  );
  return `${topicsData.n_classified}|${topicos.join(";")}`;
}

// Rótulo do tópico no cabeçalho: o automático (termos unidos por " - ")
// encolhe para os 4 primeiros termos, separados por vírgula; um rótulo
// de máscara ou editado aparece como está. Em ambos os casos o texto é
// cortado em ROTULO_CABECALHO_MAX caracteres, na fronteira de palavra e
// sem separador pendurado (``cortarRotulo``), para não empurrar as
// contagens para fora em janela estreita; o balão traz o inteiro.
const ROTULO_CABECALHO_MAX = 60;
function rotuloCurto(topico) {
  const termos = topico.words || [];
  const partes = (topico.label || "").split(/\s+-\s+/);
  const automatico = termos.length > 0 && partes.every((p, i) => p === termos[i]);
  const texto = automatico ? termos.slice(0, 4).join(", ") : topico.label || "";
  return cortarRotulo(texto, ROTULO_CABECALHO_MAX);
}

function StepResults({ state, setState, backend, isActive, titleKicker = null }) {
  const { t } = useTranslation("results");
  const kicker = titleKicker ?? t("header.kicker");
  // O pacote de resultados troca o kicker pelo hash da exportação e não
  // leva o balão da etapa.
  const sobre = titleKicker ? null : t("header.about");
  // TODOS os hooks precisam rodar em todo render (Rules of Hooks).
  // Agrupados aqui em cima ANTES de qualquer early return — adicionar
  // um useState após os branches ``if (!modelReady) return`` abaixo
  // muda silenciosamente a contagem de hooks entre renders e quebra o
  // React.
  // Layout de dois painéis:
  //   * rail à esquerda: "Visão geral" + lista persistente de tópicos.
  //     A seleção decide se as abas por tópico se liberam.
  //   * canvas à direita: barra de abas com as abas GLOBAIS sempre
  //     visíveis e as abas POR TÓPICO liberadas quando um tópico está ativo.
  //
  // ``selectedTopic = null`` = modo "Visão geral" (nenhum tópico ativo).
  // Os sub-toggles que viviam dentro das abas (simples/enriquecida,
  // final/pré-fusão) agora são pills inline acima da viz relevante —
  // um nível a menos de aninhamento.
  // Chegada padrão = "Rede de tópicos" (carro chefe + variante
  // simples empilhadas). Cada visualização macro tem sua própria aba.
  //
  // viz e selectedTopic são persistidos em vizConfigs para sobreviver
  // à desmontagem ao trocar de step.
  const [viz, setVizLocal] = useState(abaVigente(state?.vizConfigs?.viz ?? ABAS_GERAIS_PADRAO[0]));
  // Última aba usada em cada modo, para que alternar entre "Visão geral"
  // e um tópico devolva o usuário à aba onde ele estava naquele modo.
  const [lastGlobalViz, setLastGlobalVizLocal] = useState(state?.vizConfigs?.lastGlobalViz ?? ABAS_GERAIS_PADRAO[0]);
  const [lastTopicViz, setLastTopicVizLocal] = useState(abaVigente(state?.vizConfigs?.lastTopicViz ?? "vocab"));
  const [selectedTopic, setSelectedTopicLocal] = useState(state?.vizConfigs?.selectedTopic ?? null);
  const [networkConfigOpen, setNetworkConfigOpen] = useState(false);
  const stepStateRef = useRef(state);
  stepStateRef.current = state;
  const setStateRef = useRef(setState);
  setStateRef.current = setState;

  // Aplica um patch em vizConfigs e adianta ``stepStateRef`` para o valor
  // recém-escrito: ``setState`` não aceita updater funcional, então duas
  // chamadas no mesmo handler (trocar de tópico já troca a aba junto)
  // leriam o mesmo state pré-render e a segunda descartaria a primeira.
  const patchVizConfig = (patch) => {
    const s = stepStateRef.current;
    const next = { ...s, vizConfigs: { ...(s?.vizConfigs ?? {}), ...patch } };
    stepStateRef.current = next;
    setStateRef.current(next);
  };

  // Persiste viz e selectedTopic em vizConfigs para sobreviver à troca de step.
  // Toda troca de aba também atualiza a memória do modo correspondente
  // (global ou por tópico), lida de volta ao alternar entre os modos.
  const setViz = (v) => {
    setVizLocal(v);
    const patch = { viz: v };
    if (GLOBAL_TAB_KEYS.has(v)) {
      setLastGlobalVizLocal(v);
      patch.lastGlobalViz = v;
    } else if (TOPIC_TAB_KEYS.has(v)) {
      setLastTopicVizLocal(v);
      patch.lastTopicViz = v;
    }
    patchVizConfig(patch);
  };
  const setSelectedTopic = (n) => {
    setSelectedTopicLocal(n);
    patchVizConfig({ selectedTopic: n });
  };

  // Abas abertas da visão geral e do tópico, lidas do state e
  // gravadas pelo mesmo ``patchVizConfig`` da aba ativa: abrir uma aba
  // acrescenta e seleciona num handler só, sem uma escrita apagar a outra.
  const abasAbertas = abasDoProjeto(state?.vizConfigs);
  const chaveDaLista = (k) => (TOPIC_TAB_KEYS.has(k) ? "abasTopico" : "abasGerais");
  const listaAtual = (k) => abasDoProjeto(stepStateRef.current?.vizConfigs)[TOPIC_TAB_KEYS.has(k) ? "topico" : "geral"];
  // Aba nova entra no fim da lista; a barra põe as de leitura depois.
  // Grava as duas listas juntas, já no formato novo (``abasLeitura``).
  const gravarLista = (k, lista) => {
    const abas = abasDoProjeto(stepStateRef.current?.vizConfigs);
    patchVizConfig({ abasGerais: abas.geral, abasTopico: abas.topico, [chaveDaLista(k)]: lista, abasLeitura: true });
  };
  const abrirAba = (k) => {
    const atuais = listaAtual(k);
    if (!atuais.includes(k)) gravarLista(k, [...atuais, k]);
    setViz(k);
  };
  const ocultarAba = (k) => {
    gravarLista(k, listaAtual(k).filter((a) => a !== k));
  };

  // Reseta viz e selectedTopic quando um novo modelo é executado (_modelKey muda).
  const prevModelKeyStepRef = useRef(state?.vizConfigs?._modelKey);
  React.useEffect(() => {
    const currentKey = state?.vizConfigs?._modelKey;
    if (currentKey !== undefined && currentKey !== prevModelKeyStepRef.current) {
      prevModelKeyStepRef.current = currentKey;
      const novo = state.vizConfigs;
      setVizLocal(novo.lastGlobalViz ?? ABAS_GERAIS_PADRAO[0]);
      setLastGlobalVizLocal(novo.lastGlobalViz ?? ABAS_GERAIS_PADRAO[0]);
      setLastTopicVizLocal(abaVigente(novo.lastTopicViz ?? ABAS_TOPICO_PADRAO[0]));
      setSelectedTopicLocal(null);
    }
  }, [state?.vizConfigs?._modelKey]);

  const [topicsData, setTopicsData] = useState(null);
  const [error, setError] = useState(null);

  // Fusão, exclusão e redução de outliers mudam os tópicos sem mudar
  // ``_modelKey``, e as vizs guardam o que buscaram (a rede de tópicos
  // num cache de módulo, as demais no estado de componentes que a etapa
  // mantém montados). A assinatura chaveia o ``ResultsCanvas``: quando a
  // estrutura muda, ele remonta e cada viz aplicada busca de novo com a
  // config salva. A nuvem do card é chaveada pelo número do tópico, então
  // o cache dela cai junto.
  const estrutura = assinaturaDaEstrutura(topicsData);
  React.useEffect(() => {
    esquecerNuvensDeTopico();
  }, [estrutura, state?.vizConfigs?._modelKey]);

  const modelReady =
    backend.project.backend &&
    (backend.project.backend.completedStages || []).indexOf("model") >= 0;

  // A etapa fica montada escondida, mas o painel de resultados só monta
  // depois da primeira visita desde o último modelo. Sem isso, refazer o
  // modelo na Etapa 06 disparava, aqui e fora da vista, coerência,
  // dendrograma e o que mais estivesse na aba salva. Depois da visita
  // segue montado, preservando o estado das redes.
  const [visitada, setVisitada] = useState(isActive);
  React.useEffect(() => {
    if (isActive) setVisitada(true);
  }, [isActive]);
  React.useEffect(() => {
    if (!modelReady && !isActive) setVisitada(false);
  }, [modelReady, isActive]);

  // Detecta transição false → true de modelReady para gerar novo _modelKey.
  // Ao reabrir o app com modelo já pronto, modelReady começa true e não houve
  // transição — a chave existente é mantida e as vizs são restauradas.
  const prevModelReadyRef = useRef(modelReady);
  React.useEffect(() => {
    const wasReady = prevModelReadyRef.current;
    prevModelReadyRef.current = modelReady;

    if (!modelReady) {
      setTopicsData(null);
      return undefined;
    }

    // Transição false → true: modelo foi executado (ou executado pela primeira vez).
    // Gera uma nova chave para invalidar todos os configs de viz do modelo anterior.
    //
    // Exceção: a reconstrução de um projeto importado, que o import marca
    // com ``_reconstrucao``. É o mesmo modelo (mesma semente, refino
    // reaplicado pelo diário), então as configs e a chave antiga valem; zerá-
    // las mudaria as redes e deixaria sem uso os layouts que vieram no pacote.
    const modelJustCompleted = !wasReady;
    if (modelJustCompleted) {
      const s = stepStateRef.current;
      const { _reconstrucao: reconstrucao, ...vizAtuais } = s?.vizConfigs ?? {};
      const novaChave = `${backend.project.id}:${Date.now()}`;
      // As listas de redes de palavras e de tópicos ficam: os resultados são
      // refeitos quando cada rede é aberta. Ficam também as abas abertas e a
      // config delas, que recalculam ao serem acessadas.
      const vizConfigs = reconstrucao
        ? { ...vizAtuais, _modelKey: vizAtuais._modelKey ?? novaChave }
        : vizConfigsDoModeloNovo(vizAtuais, novaChave);
      setStateRef.current({ ...s, vizConfigs });
    }

    let cancelled = false;
    setError(null);
    backend.api
      .getTopics(backend.project.id)
      .then((res) => {
        if (cancelled) return;
        setTopicsData(res);
        // Sem auto-seleção: chega em "Visão geral" (selectedTopic=null).
        // O rail de tópicos cuida do resto.
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [modelReady, backend.project.id]);

  // A Etapa 08 fica sempre montada (ver comentário no WizardView) para
  // preservar o estado das vizs — mas isso significa que o efeito acima
  // (atrelado só a ``modelReady``) não refaz o fetch quando o usuário
  // aplica um refinamento (rótulos/fusão/outliers) na Etapa 07 (Refinamento) e volta
  // pra cá, já que ``modelReady`` continua ``true`` o tempo todo. Refaz
  // o fetch de tópicos (sem mexer em ``_modelKey``/configs de viz) toda
  // vez que esta etapa se torna a ativa.
  const wasActiveRef = useRef(isActive);
  React.useEffect(() => {
    const justActivated = isActive && !wasActiveRef.current;
    wasActiveRef.current = isActive;
    if (!justActivated || !modelReady) return undefined;

    let cancelled = false;
    backend.api
      .getTopics(backend.project.id)
      .then((res) => {
        if (!cancelled) setTopicsData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [isActive, modelReady, backend.project.id]);

  const itinerario = useItinerario(backend, useEstatisticasDeSegmento(backend));

  if (!modelReady) {
    // ``pipelineRunning`` fica truthy tanto para o catch-up automático (o
    // usuário pulou pra cá com um stage anterior obsoleto) quanto para um
    // disparo manual — em qualquer caso, o modelo está sendo (re)feito com
    // a config atual e a etapa se atualiza sozinha assim que terminar.
    const context = backend.pipelineRunning
      ? t("header.updatingModel")
      : t("header.waitingModeling");
    return (
      <>
        <div className="panel-main">
          <StepHeader
            kicker={kicker}
          about={sobre}
            context={context}
            kickerAction={<ExportMenu backend={backend} state={state} nTopicos={topicsData?.topics?.length ?? 0} />}
          />
        </div>
      </>
    );
  }

  // Escondida e ainda não visitada desde o último modelo: nada a montar.
  if (!visitada && !isActive) return null;

  // Só mostra a tela cheia de "carregando" na primeira vez (sem dados ainda).
  // Em refetches subsequentes (ex.: remontagem ao voltar de outro step,
  // com topicsData já em cache no backend) ResultsCanvas permanece montado —
  // desmontar e remontar a cada troca de step destrói o estado interno das
  // visualizações (vis.js, configs aplicadas) sem necessidade. Sem
  // sumário o canvas também não monta: montado com a lista vazia, ele
  // remontaria na chegada dos tópicos (a assinatura muda) e as vizs
  // buscariam duas vezes.
  if (!topicsData && !error) {
    return (
      <div className="panel-main">
        <StepHeader
          kicker={kicker}
          about={sobre}
          context={t("header.loadingTopics")}
          kickerAction={<ExportMenu backend={backend} state={state} nTopicos={topicsData?.topics?.length ?? 0} />}
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="panel-main">
        <StepHeader
          kicker={kicker}
          about={sobre}
          context={t("header.loadFailed")}
          kickerAction={<ExportMenu backend={backend} state={state} nTopicos={topicsData?.topics?.length ?? 0} />}
        />
        <div className="status-note status-note--error mono">
          ⚠ {error}
        </div>
      </div>
    );
  }

  // Trocar a máscara pela pílula do cabeçalho reescreve os rótulos dos
  // tópicos no modelo — o sumário precisa ser relido para o rail e o
  // cabeçalho acompanharem sem sair da etapa.
  const recarregarTopicos = () =>
    backend.api
      .getTopics(backend.project.id)
      .then(setTopicsData)
      .catch(() => undefined);

  const topics = (topicsData && topicsData.topics) || [];
  const summary = topicsData || {
    n_topics: 0,
    n_documents: 0,
    n_classified: 0,
    classified_pct: 0,
    coherence_mean: null,
  };
  // Com um tópico ativo, o cabeçalho descreve o tópico em vez do modelo.
  // O % é sobre os classificados, a mesma base do rail.
  const topicoAtivo = selectedTopic == null
    ? null
    : topics.find((tp) => tp.n === selectedTopic) ?? null;
  const sharePctAtivo = topicoAtivo && summary.n_classified > 0
    ? ((topicoAtivo.n_documents ?? 0) / summary.n_classified) * 100
    : 0;

  return (
    <MetadataMaskProvider backend={backend} rotulosBase={rotulosDaEtapa01(state.metadata?.variables)}>
     <VocabularyMaskProvider backend={backend}>
      <div className="panel-main">
        <StepHeader
          kicker={kicker}
          about={sobre}
          kickerAction={
            <>
              <MaskPillComRecarga
                backend={backend}
                totalTopics={summary.n_topics ?? topics.length}
                onChanged={recarregarTopicos}
              />
              <ExportMenu backend={backend} state={state} nTopicos={topicsData?.topics?.length ?? 0} />
            </>
          }
          context={
            topicoAtivo ? (
              <HeaderStats
                items={[
                  { id: "name", node: <strong>{nomeDeTopico(topicoAtivo.n)}</strong> },
                  { id: "label", prio: 1, node: rotuloCurto(topicoAtivo), title: topicoAtivo.label },
                  {
                    id: "docs",
                    node: (
                      <TextoB
                        k="results:header.topicDocs"
                        v={{
                          docs: (topicoAtivo.n_documents ?? 0).toLocaleString(localeUi()),
                          total: (summary.n_classified ?? 0).toLocaleString(localeUi()),
                          pct: percentual(sharePctAtivo, 100),
                        }}
                      />
                    ),
                    title: t("header.topicDocsTip"),
                  },
                ]}
              />
            ) : (
              <HeaderStats items={itensDoModelo(summary, t, itinerario)} />
            )
          }
        />

        <div className="step-body step-body--fill">
          <ResultsCanvas
            key={estrutura}
            estrutura={estrutura}
            state={state}
            setState={setState}
            backend={backend}
            topics={topics}
            summary={summary}
            viz={viz}
            setViz={setViz}
            lastGlobalViz={lastGlobalViz}
            lastTopicViz={lastTopicViz}
            abasAbertas={abasAbertas}
            abrirAba={abrirAba}
            ocultarAba={ocultarAba}
            selectedTopic={selectedTopic}
            setSelectedTopic={setSelectedTopic}
            networkConfigOpen={networkConfigOpen}
            setNetworkConfigOpen={setNetworkConfigOpen}
            onTopicsChanged={setTopicsData}
          />
        </div>
      </div>
     </VocabularyMaskProvider>
    </MetadataMaskProvider>
  );
}

// A pílula de máscara, com a releitura dos tópicos pendurada em qualquer
// mudança de máscara — venha ela daqui ou do editor da Etapa 07.
//
// Os rótulos de tópico são aplicados pelo backend no modelo, então quem os
// atualiza na tela é o ``getTopics``; as duas tabelas que o frontend
// resolve sozinho (metadado e vocabulário) escutam o mesmo aviso por conta
// própria, nos seus providers. A Etapa 08 nunca remonta (fica oculta por
// CSS), e é por isso que nada disso acontece sozinho. As nuvens dos cards
// saem do cache: são PNG com a máscara de vocabulário já desenhada.
function MaskPillComRecarga({ backend, totalTopics, onChanged }) {
  const ultimo = React.useRef(onChanged);
  ultimo.current = onChanged;
  const aoMudar = React.useCallback(() => {
    esquecerNuvensDeTopico();
    if (ultimo.current) ultimo.current();
  }, []);
  useMascaraMudou(aoMudar);
  return <MaskPill backend={backend} totalTopics={totalTopics} />;
}

// Os 3 atalhos do pacote de resultados: cada um preenche o
// visualizador, as tabelas e o corpus, com os formatos de cada um. Os
// dados dos gráficos e os documentos característicos ficam fora: são
// ligados à parte. O relatório metodológico e o config.json entram sempre.
// ``labelKey``/``descKey`` são chaves i18n resolvidas com ``t`` no render
// (nunca ``i18n.t`` em constante de módulo).
const PACOTE_PRESETS = [
  {
    key: "completo",
    labelKey: "export.presetFull",
    descKey: "export.presetFullDesc",
    escolha: { viewer: true, tabelas: ["xlsx", "csv"], corpus: ["bruto"] },
  },
  {
    key: "visualizacoes",
    labelKey: "export.presetViz",
    descKey: "export.presetVizDesc",
    escolha: { viewer: true, tabelas: [], corpus: [] },
  },
  {
    key: "tabelas",
    labelKey: "export.presetTables",
    descKey: "export.presetTablesDesc",
    escolha: { viewer: false, tabelas: ["xlsx", "csv"], corpus: ["bruto"] },
  },
];

// Os formatos que uma linha ganha ao ser marcada sem formato nenhum.
const FORMATOS_INICIAIS = {
  tabelas: ["xlsx", "csv"],
  corpus: ["bruto"],
  dados: ["json", "csv"],
  documentos: ["html", "iramuteq"],
};

// Mesmo conteúdo, sem olhar a ordem.
function mesmosFormatos(a, b) {
  return a.length === b.length && a.every((x) => b.includes(x));
}

// O atalho que as caixas reproduzem agora, ou nada.
function atalhoAtivo(escolha) {
  return PACOTE_PRESETS.find((p) => p.escolha.viewer === escolha.viewer
    && mesmosFormatos(p.escolha.tabelas, escolha.tabelas)
    && mesmosFormatos(p.escolha.corpus, escolha.corpus))?.key ?? null;
}

// Campo numérico em linha, com o rótulo à esquerda e a explicação no
// balão. Para as quantidades de documentos por tópico.
function CampoDoPacote({ label, dica, value, onChange, min = 0, max = 1000, disabled = false }) {
  return (
    <label className="pkg__num" title={dica} style={{ opacity: disabled ? 0.5 : 1 }}>
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step="1"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

// Os formatos de uma linha, cada um uma caixa (e/ou).
function FormatosDaLinha({ opcoes, marcados, onChange, disabled = false }) {
  const alternar = (valor, ligado) => onChange(
    ligado ? [...marcados, valor] : marcados.filter((x) => x !== valor),
  );
  return (
    <span className="pkg__fmts" style={{ opacity: disabled ? 0.5 : 1 }}>
      {opcoes.map(([valor, rotulo]) => (
        <label key={valor}>
          <input
            type="checkbox"
            checked={marcados.includes(valor)}
            disabled={disabled}
            onChange={(e) => alternar(valor, e.target.checked)}
          />
          <span>{rotulo}</span>
        </label>
      ))}
    </span>
  );
}

// Uma linha do pacote: a caixa do conteúdo e, à direita, os formatos. A
// caixa liga a linha com os formatos de antes (ou os iniciais) e a
// desliga com todos; desmarcar o último formato também a desliga.
// ``prefixo`` entra na coluna dos formatos, antes das caixas.
function LinhaDoPacote({ label, formatos, opcoes, onFormatos, inicial, disabled = false, sub = false, prefixo = null }) {
  const ativo = formatos.length > 0;
  return (
    <div className={"pkg__linha" + (sub ? " pkg__linha--sub" : "")} style={{ opacity: disabled ? 0.5 : 1 }}>
      <label className="pkg__item">
        <input
          type="checkbox"
          checked={ativo && !disabled}
          disabled={disabled}
          onChange={(e) => onFormatos(e.target.checked ? inicial : [])}
        />
        <span>{label}</span>
      </label>
      {opcoes && (
        <span className="pkg__direita">
          {prefixo}
          <FormatosDaLinha opcoes={opcoes} marcados={formatos} onChange={onFormatos} disabled={disabled} />
        </span>
      )}
    </div>
  );
}

// Vistas que saem do modelo, sem nada guardado: nunca levam "oculta".
const VISTAS_SEM_ESTADO = new Set(["dendrogram", "chi2", "wordcloud", "corpus", "vocab", "texts"]);

// Vistas do visualizador no pacote: o que o pacote consegue exportar
// agora, na ordem do catálogo, com as abas abertas marcadas. A lista vem do
// backend (``vistas_exportaveis``), o mesmo critério que monta o pacote.
function VistasDoPacote({ backend, vizConfigs, escolhidas, onEscolhidas, disabled }) {
  const { t } = useTranslation("results");
  const [exportaveis, setExportaveis] = useState(null);
  const abas = abasDoProjeto(vizConfigs);
  const abertas = new Set([...abas.geral, ...abas.topico]);
  useEffect(() => {
    let vivo = true;
    backend.api.getExportViews(backend.project.id).then((r) => {
      if (!vivo) return;
      setExportaveis(r.views);
      onEscolhidas(r.views.filter((v) => abertas.has(v)));
    }, () => { if (vivo) setExportaveis([]); });
    return () => { vivo = false; };
  }, []);
  if (exportaveis == null) {
    return <div className="pkg__vistas meta-mono">{t("export.viewsLoading")}</div>;
  }
  const itens = [...CATALOGO_GERAL, ...CATALOGO_TOPICO].filter(([k]) => exportaveis.includes(k));
  const alternar = (k, marcado) => onEscolhidas(marcado ? [...escolhidas, k] : escolhidas.filter((v) => v !== k));
  return (
    <div className="pkg__vistas" style={{ opacity: disabled ? 0.5 : 1 }} title={t("export.viewsHint")}>
      {itens.map(([k, id]) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={escolhidas.includes(k)}
            disabled={disabled}
            onChange={(e) => alternar(k, e.target.checked)}
          />
          <span>{t(`catalogo.items.${id}.name`)}</span>
          {!abertas.has(k) && !VISTAS_SEM_ESTADO.has(k) && (
            <IconeDoEstado estado="oculta" />
          )}
        </label>
      ))}
    </div>
  );
}

// Lê um campo numérico do formulário com piso em 0 (o backend recusa
// negativos) e volta ao default quando o campo está vazio ou ilegível.
function _quantidade(bruto, padrao) {
  const n = parseInt(bruto, 10);
  return Number.isFinite(n) && n >= 0 ? n : padrao;
}

// Formulário do popover "Pacote de resultados": uma linha por conteúdo,
// com os formatos marcáveis (e/ou), e os atalhos no topo, que só
// preenchem as caixas. Tudo fica à vista: o antigo "Avançado" escondia
// justamente as escolhas que importam. As quantidades de documentos ficam
// junto do que controlam.
//
// O campo do visualizador nasce do valor do popover da aba "Documentos
// característicos" (``TextsConfig``), e editá-lo aqui vale só para este
// download. ``avisoMb``: estimativa das redes de palavras no visualizador
// quando passa do limite, ou ``null``.
function PackageExportForm({ resultRef, backend, vizConfigs, textsCount = 100, avisoMb = null }) {
  const { t } = useTranslation("results");
  const [viewer, setViewer] = useState(true);
  // ``null`` até a lista chegar: sem ela o export leva todas as exportáveis.
  const [vistas, setVistas] = useState(null);
  const [tabelas, setTabelas] = useState(["xlsx", "csv"]);
  const [corpus, setCorpus] = useState(["bruto"]);
  const [dados, setDados] = useState([]);
  const [documentos, setDocumentos] = useState([]);
  const [textosViewer, setTextosViewer] = useState(String(textsCount));
  const [textosRelatorio, setTextosRelatorio] = useState("20");
  const lembrados = useRef({ ...FORMATOS_INICIAIS });

  // Guarda os formatos de cada linha, para religá-la como estava.
  const comMemoria = (chave, setter) => (lista) => {
    if (lista.length) lembrados.current[chave] = lista;
    setter(lista);
  };
  const inicialDe = (chave) => lembrados.current[chave];
  const preencher = (preset) => {
    setViewer(preset.escolha.viewer);
    setTabelas(preset.escolha.tabelas);
    setCorpus(preset.escolha.corpus);
  };
  const ativo = atalhoAtivo({ viewer, tabelas, corpus });

  React.useEffect(() => {
    resultRef.current = () => ({
      includeViewer: viewer,
      tableFormats: tabelas,
      iramuteqTexts: corpus,
      viewDataFormats: viewer ? dados : [],
      documentFormats: documentos,
      views: viewer && vistas ? vistas : undefined,
      textsLimit: Math.min(Math.max(1, _quantidade(textosViewer, 100)), 1000),
      reportTextsLimit: Math.min(_quantidade(textosRelatorio, 20), 100),
    });
  }, [viewer, tabelas, corpus, dados, documentos, textosViewer, textosRelatorio, vistas, resultRef]);

  return (
    <div className="pkg">
      {avisoMb != null && viewer && (
        <div className="status-note status-note--warn" style={{ marginBottom: 10, fontSize: 11 }}>
          {t("export.sizeWarning", { mb: Math.round(avisoMb) })}
        </div>
      )}
      <div className="pkg__atalhos">
        <span>{t("export.fillWith")}</span>
        <div className="section-switch" role="group">
          {PACOTE_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              className={"section-switch__opt" + (ativo === preset.key ? " is-active" : "")}
              aria-pressed={ativo === preset.key}
              title={t(preset.descKey)}
              onClick={() => preencher(preset)}
            >
              {t(preset.labelKey)}
            </button>
          ))}
        </div>
      </div>
      <div className="pkg__sempre">
        <div>{t("export.always")}</div>
        <CampoDoPacote
          label={t("export.reportTexts")}
          dica={t("export.textsPerTopicReportHint")}
          value={textosRelatorio}
          onChange={setTextosRelatorio}
          max={100}
        />
      </div>
      <div className="pkg__linhas">
        <div className="pkg__linha">
          <label className="pkg__item">
            <input type="checkbox" checked={viewer} onChange={(e) => setViewer(e.target.checked)} />
            <span>{t("export.interactiveViewer")}</span>
          </label>
          <CampoDoPacote
            label={t("export.viewerTexts")}
            dica={t("export.textsPerTopicViewerHint")}
            value={textosViewer}
            onChange={setTextosViewer}
            min={1}
            disabled={!viewer}
          />
        </div>
        <div className="pkg__linha pkg__linha--sub pkg__linha--vistas">
          <span style={{ opacity: viewer ? 1 : 0.5 }}>{t("export.viewsLine")}</span>
          <VistasDoPacote
            backend={backend}
            vizConfigs={vizConfigs}
            escolhidas={vistas ?? []}
            onEscolhidas={setVistas}
            disabled={!viewer}
          />
        </div>
        <LinhaDoPacote
          sub
          label={t("export.viewDataLine")}
          formatos={dados}
          opcoes={[["csv", ".csv"], ["json", ".json"]]}
          onFormatos={comMemoria("dados", setDados)}
          inicial={inicialDe("dados")}
          disabled={!viewer}
        />
        <LinhaDoPacote
          label={t("export.tablesLine")}
          formatos={tabelas}
          opcoes={[["xlsx", ".xlsx"], ["csv", ".csv"]]}
          onFormatos={comMemoria("tabelas", setTabelas)}
          inicial={inicialDe("tabelas")}
        />
        <LinhaDoPacote
          label={t("export.iramuteqCorpusLine")}
          formatos={corpus}
          opcoes={[["bruto", t("export.iramuteqRawText")], ["processado", t("export.iramuteqProcessedText")]]}
          onFormatos={comMemoria("corpus", setCorpus)}
          inicial={inicialDe("corpus")}
          prefixo={(
            <HelpTip
              title={t("export.iramuteqText")}
              content={{ what: t("export.iramuteqTextWhat")  }}
            />
          )}
        />
        <LinhaDoPacote
          label={t("export.documentSetsLine")}
          formatos={documentos}
          opcoes={[["html", ".html"], ["iramuteq", t("export.txtRaw")], ["iramuteqProcessado", t("export.txtProcessed")]]}
          onFormatos={comMemoria("documentos", setDocumentos)}
          inicial={inicialDe("documentos")}
        />
      </div>
    </div>
  );
}

// Botão de exportação, colado ao ``step-kicker`` (``StepHeader``,
// ``kickerAction``) na Etapa 08: fica perto da faixa que dá contexto à
// etapa, sem competir com avançar/voltar no trilho. Clicar abre direto o
// popover do pacote de resultados, que sempre inclui o relatório
// metodológico.
// O popover é o mesmo ``ConfigPopover`` das outras vistas (AC, mapa,
// redes), com ``side="right"``: abre para a direita do botão (há espaço
// de sobra na faixa do kicker) em vez de cobrir o próprio texto.
function ExportMenu({ state, backend, nTopicos = 0 }) {
  const { t } = useTranslation("results");
  const estimativaMb = estimarRedesNoPacoteMb(
    redesDoProjeto(state?.vizConfigs),
    nTopicos,
    redesTopicosDoProjeto(state?.vizConfigs),
  );
  const [pacoteAberto, setPacoteAberto] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(null);
  const demorado = useDownloadDemorado(downloading);
  const btnRef = useRef(null);
  const formGetterRef = useRef(() => ({}));

  // O viewer exportado não tem servidor para montar pacote nem relatório.
  if (backend.standalone) return null;

  const baixarPacote = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await backend.api.downloadPackageZip(backend.project.id, formGetterRef.current());
    } catch (err) {
      setDownloadError(err.message || String(err));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div style={{ position: "relative", display: "inline-flex" }}>
      <button
        ref={btnRef}
        className={"rail-btn rail-btn--export" + (pacoteAberto ? " is-open" : "")}
        onClick={() => { setPacoteAberto((v) => !v); setDownloadError(null); }}
        title={demorado ? t("common:downloadMenu.generating") : t("export.trigger")}
        aria-label={t("export.trigger")}
        aria-busy={demorado || undefined}
      >
        <span className="rail-btn-face"><IconeDeDownload size={13} demorado={demorado} /></span>
      </button>
      <ConfigPopover
        open={pacoteAberto}
        anchorRef={btnRef}
        onClose={() => setPacoteAberto(false)}
        onSubmit={baixarPacote}
        title={t("export.packageTitle")}
        submitLabel={downloading ? t("export.wait") : t("export.downloadPackage")}
        width={600}
        fixarLargura
        side="right"
      >
        <PackageExportForm
          resultRef={formGetterRef}
          backend={backend}
          vizConfigs={state?.vizConfigs}
          textsCount={state?.vizConfigs?.textsCount ?? 100}
          avisoMb={estimativaMb > LIMITE_DO_AVISO_MB ? estimativaMb : null}
        />
      </ConfigPopover>
      {/* O popover fecha assim que "Baixar pacote" é clicado (mesmo
          comportamento dos outros ConfigPopover — não espera o
          download), então o erro precisa de um lugar próprio que
          sobrevive ao fechamento. */}
      {downloadError && (
        <div style={{
          position: "absolute",
          top: "calc(100% + 6px)",
          left: 0,
          maxWidth: 260,
          padding: "6px 10px",
          background: "var(--state-error-bg)",
          border: "1px solid var(--state-error-line)",
          borderRadius: 6,
          color: "var(--state-error-ink)",
          fontSize: "var(--fs-100)",
          fontFamily: "var(--mono)",
          zIndex: 200,
        }}>
          ⚠ {downloadError}
        </div>
      )}
    </div>
  );
}

export { ExportMenu, StepResults };
