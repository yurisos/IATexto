// step_topics.jsx — Etapa 06 do assistente (Modelagem de tópicos).
//
// Separada da Etapa 05, que codifica os textos. Aqui o usuário só configura
// a clusterização e os parâmetros de extração de tópicos. Mudar algo aqui
// invalida só o estágio ``model`` no backend: embeddings + UMAP ficam em
// cache.

import React, { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Field, HeaderStats, Kv, KvGrupo, SideAid, SliderValue, StepHeader, TOPIC_PALETTE, itensDoModelo } from "../orchestration/wizard_ui.jsx";
import { stageRodou, useEstatisticasDeSegmento, useItinerario } from "./itinerario.js";
import { StepSplit } from "../split.jsx";
import { limitesMinClusterSize } from "../orchestration/state.jsx";
import { numeroDeExibicao } from "../topicos.js";
import { StatusNote, Toggle } from "../orchestration/primitives.jsx";
import { CoherenceTab, FONTES, FONTE_LABEL, MenuDaCoerencia, useCoherence } from "../coherence.jsx";
import { definirTopicoContextual } from "../docs.jsx";
import { FORMATOS_DE_TABELA, MenuDeDownload } from "../exports/menu_de_download.jsx";
import { baixarTabelas, rotuloDoExport, tabela } from "../exports/tabelas.js";

// Termos por rótulo automático (``n_palavras`` de ``_atualizar_rotulos``).
const TERMOS_POR_ROTULO = 7;
import { decimal, localeUi, percentual } from "../i18n/index.js";

// Menor, mediano, médio e maior tópico, em documentos.
function tamanhosDosTopicos(contagens) {
  const xs = [...contagens].sort((a, b) => a - b);
  const meio = Math.floor(xs.length / 2);
  const mediana = xs.length % 2 ? xs[meio] : (xs[meio - 1] + xs[meio]) / 2;
  const media = xs.reduce((s, x) => s + x, 0) / xs.length;
  return { menor: xs[0], mediana, media, maior: xs[xs.length - 1] };
}

const METODOS = ["hdbscan", "chd", "supervisionado"];

// Os tópicos da prévia em arquivo: nº, rótulo, documentos, % dos
// classificados e termos. Na CHD, o "Sobre" leva os parâmetros e a
// retenção do resumo lateral.
function baixarTopicosDaPrevia(backend, previa, metodo, formato) {
  const classificados = previa.n_classified || 0;
  const linhas = previa.topics.map((tp) => [
    numeroDeExibicao(tp.n),
    tp.label,
    tp.n_documents ?? 0,
    classificados ? Math.round(((tp.n_documents ?? 0) / classificados) * 10000) / 100 : null,
    (tp.words || []).join(", "),
  ]);
  const chd = previa.chd;
  const parametros = [
    ["metodo", metodo],
    ["n_documentos", previa.n_documents],
    ["n_classificados", classificados],
    ...(chd
      ? Object.entries(chd).filter(([, v]) => v == null || typeof v !== "object").map(([k, v]) => [`chd.${k}`, v])
      : []),
  ];
  const tabelas = [tabela("topics", ["topicNumber", "topicLabel", "documents", "pctClassified", "terms"], linhas)];
  if (chd?.particoes?.length) {
    const divisoes = chd.particoes.map((p) => [p.mae, p.tamanhos.join(" · "), p.inercia]);
    tabelas.push(tabela("divisions", ["dividedClass", "sizes", "inertia"], divisoes));
  }
  return baixarTabelas(backend, { vista: "topicsPreview", parametros, tabelas }, formato);
}

// Arredondamento do R e do Python (meio vai ao par), para o mínimo
// automático mostrado bater com o que o backend calcula.
function arredondarAoPar(x) {
  const piso = Math.floor(x);
  const resto = x - piso;
  if (resto > 0.5) return piso + 1;
  if (resto < 0.5) return piso;
  return piso % 2 === 0 ? piso : piso + 1;
}

// Parâmetros da CHD: número de classes, tamanho mínimo (automático =
// documentos da Etapa 02 ÷ classes, como no IRaMuTeQ) e critério da
// próxima divisão.
function ConfigChd({ t, update, nSegments }) {
  const { t: tr } = useTranslation("modeling");
  const nClasses = t.chdNClasses ?? 10;
  const mincl = t.chdMincl ?? 0;
  const automatico = nSegments != null ? arredondarAoPar(nSegments / nClasses) : null;
  const criterio = t.chdCriterio || "tamanho";
  return (
    <>
      <div className="embed-col-title">{tr("topics.chdTitle")}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
        <Field
          label={tr("topics.chdNClasses.label")}
          help={{ what: tr("topics.chdNClasses.what")  }}
        >
          <SliderValue min={2} max={30} inputMax={100} value={nClasses} onChange={(v) => update({ chdNClasses: v })} />
        </Field>
        <Field
          label={tr("topics.chdMincl.label")}
          tech="mincl"
          help={{ what: tr("topics.chdMincl.what")  }}
        >
          <Toggle
            value={mincl === 0}
            name={tr("topics.chdMincl.label")}
            onChange={(v) => update({ chdMincl: v ? 0 : (automatico || 1) })}
            onLabel={automatico != null ? tr("topics.chdMincl.autoValue", { n: automatico.toLocaleString(localeUi()) }) : tr("topics.chdMincl.auto")}
            offLabel={tr("topics.chdMincl.auto")}
          />
          {mincl > 0 && (
            <SliderValue
              min={1}
              max={Math.max(2, nSegments ? Math.ceil(nSegments / 2) : 500)}
              value={mincl}
              onChange={(v) => update({ chdMincl: Math.max(1, v) })}
            />
          )}
        </Field>
        <Field
          label={tr("topics.chdCriterio.label")}
          help={{ what: tr("topics.chdCriterio.what")  }}
        >
          <div className="segmented">
            {["tamanho", "heterogeneidade"].map((c) => (
              <button key={c} className={criterio === c ? "active" : ""} onClick={() => update({ chdCriterio: c })}>
                {tr(`topics.chdCriterio.${c}`)}
              </button>
            ))}
          </div>
        </Field>
      </div>
    </>
  );
}

// Grupo "CHD" do resumo da etapa: parâmetros e retenção da CHD que
// produziu os tópicos da prévia.
function ResumoChd({ chd }) {
  const { t: tr } = useTranslation("modeling");
  const n = (x) => (x ?? 0).toLocaleString(localeUi());
  return (
    <KvGrupo titulo={tr("topics.side.kMethod")} valor={tr("topics.method.chd")}>
      <Kv sub k={tr("topics.side.kChdRequested")} v={chd.n_classes} />
      <Kv sub k={tr("topics.side.kChdMin")} v={chd.mincl_automatico ? tr("topics.side.chdMinAuto", { n: n(chd.mincl) }) : n(chd.mincl)} />
      <Kv sub k={tr("topics.side.kChdRetained")} v={chd.classes_retidas} />
      <Kv sub k={tr("topics.side.kChdBelow")} v={tr("topics.side.chdBelowValue", { classes: chd.abaixo_minimo_classes, docs: n(chd.abaixo_minimo_documentos) })} />
      <Kv sub k={tr("topics.side.kChdNoTerms")} v={n(chd.sem_termos_documentos)} title={tr("topics.side.chdNoTermsHint")} />
      <Kv sub k={tr("topics.side.kChdCriterion")} v={tr(`topics.chdCriterio.${chd.criterio}`)} />
    </KvGrupo>
  );
}

// Método da execução no Resumo: o HDBSCAN com o tamanho mínimo (em
// documentos e % dos agrupados), o supervisionado com a variável. A CHD
// tem o próprio bloco (``ResumoChd``).
function ResumoMetodo({ metodo, topics, nDocumentos, variaveis }) {
  const { t: tr } = useTranslation("modeling");
  if (metodo === "supervisionado") {
    const v = variaveis.find((x) => (x.column ?? x.name) === topics.topicosManuais || x.name === topics.topicosManuais);
    return (
      <KvGrupo titulo={tr("topics.side.kMethod")} valor={tr("topics.method.supervised")}>
        <Kv sub k={tr("topics.side.kVariable")} v={v?.name || topics.topicosManuais || "·"} />
      </KvGrupo>
    );
  }
  const min = topics.minClusterSize;
  return (
    <KvGrupo titulo={tr("topics.side.kMethod")} valor={tr("topics.method.hdbscan")}>
      <Kv
        sub
        k={tr("topics.side.kMinClusterSize")}
        v={`${(min ?? 0).toLocaleString(localeUi())} (${percentual(min, nDocumentos)}%)`}
        title="min_cluster_size"
      />
    </KvGrupo>
  );
}

function StepTopics({ state, setState, backend }) {
  const { t: tr } = useTranslation("modeling");
  const t = state.topics || {};
  const update = (patch) => setState({ ...state, topics: { ...t, ...patch } });

  // Variáveis tipo "tópico" disponíveis para modo supervisionado.
  const topicoVars = (state.metadata?.variables || []).filter(
    (v) => v.type === "tópico"
  );
  // Sem variável de tópico, o supervisionado fica desabilitado, com o motivo
  // no balão (indisponível não some); um estado antigo que o
  // tenha vale como HDBSCAN na tela.
  const semSupervisionado = topicoVars.length === 0;
  const metodoValido = METODOS.includes(t.metodoAgrupamento) && !(semSupervisionado && t.metodoAgrupamento === "supervisionado");
  const metodo = metodoValido ? t.metodoAgrupamento : "hdbscan";

  // Prévia dos tópicos: depois que o estágio
  // ``model`` completa, mostra a grade de cards na própria tela.
  //
  // Lê ``getInitialTopics``, não ``getTopics``: esta tela descreve o que
  // a modelagem produziu, então mostra os tópicos iniciais (pré-fusão)
  // com os rótulos automáticos do vocabulário. Fusão, exclusão e rótulos
  // personalizados são decisões da Etapa 07 e aparecem dali em diante.
  const [topicsPreview, setTopicsPreview] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const backendStatus = backend.project.backend || {};
  const completed = backendStatus.completedStages || [];
  const modelComplete = completed.indexOf("model") >= 0;
  const jobId = backend.project.id;

  // Teto do slider de min_cluster_size = 25% dos documentos (nDocs existe
  // desde que o stage ``vectorize`` rodou). O valor inicial de 1% é
  // aplicado pelo wizard, ver ``app.jsx``.
  const nDocs = backendStatus.nDocs ?? null;
  const { min: minClusterSizeMin, max: maxClusterSize } = limitesMinClusterSize(nDocs);
  const clampedMinClusterSize = Math.min(Math.max(t.minClusterSize, minClusterSizeMin), maxClusterSize);
  // ``min_samples`` vai de 3 a min(min_cluster_size, 100); baixar o
  // ``min_cluster_size`` abaixo dele o rebaixa na mesma ``update``.
  const tetoMinSamples = Math.max(3, Math.min(clampedMinClusterSize, 100));

  useEffect(() => {
    if (!modelComplete) {
      setTopicsPreview(null);
      return undefined;
    }
    let cancelled = false;
    setPreviewError(null);
    backend.api
      .getInitialTopics(jobId)
      .then((res) => {
        if (cancelled) return;
        setTopicsPreview(res);
      })
      .catch((err) => { if (!cancelled) setPreviewError(err.message || String(err)); });
    return () => { cancelled = true; };
  }, [modelComplete, jobId]);

  // Aba da coluna da direita. A avaliação de coerência ganhou espaço
  // próprio em vez de disputar a largura da coluna de configuração; o
  // estado dela vive AQUI (via ``useCoherence``) para que alternar entre
  // as abas não desmonte a tabela, a ordenação nem uma varredura em
  // andamento — o laço da varredura completa roda por várias requisições
  // e precisa sobreviver à ida e volta entre as abas.
  const [aba, setAba] = useState("topicos");
  useEffect(() => {
    definirTopicoContextual(5, aba === "coerencia" ? "modelagem-de-topicos/coerencia-e-diversidade" : null);
    return () => definirTopicoContextual(5, null);
  }, [aba]);
  const coh = useCoherence({
    backend,
    jobId,
    modelComplete,
    state,
    setState,
    scope: "initial",
  });
  const nRunsCoerencia = coh.resultado ? (coh.resultado.runs || []).length : 0;

  // "Rótulos por": troca o vocabulário dos rótulos automáticos no modelo
  // vivo, sem re-modelar. ``recuoRotulos`` guarda quantos tópicos ficaram
  // sem termo na fonte escolhida e caíram no N-TF-IDF, para a nota.
  const fonteRotulos = t.fonteRotulos || "ntfidf";
  const [trocandoFonte, setTrocandoFonte] = useState(false);
  const [recuoRotulos, setRecuoRotulos] = useState(null);
  const trocarFonteRotulos = (fonte) => {
    setTrocandoFonte(true);
    setPreviewError(null);
    backend.api
      .setLabelSource(jobId, fonte)
      .then((res) => {
        setState({ ...state, topics: { ...t, fonteRotulos: fonte } });
        setRecuoRotulos(res.recuo && res.recuo.length > 0 ? { fonte, n: res.recuo.length } : null);
        return backend.api.getInitialTopics(jobId);
      })
      .then((res) => setTopicsPreview(res))
      .catch((err) => setPreviewError(err.message || String(err)))
      .finally(() => setTrocandoFonte(false));
  };

  // Contagem de docs por tópico e o máximo para normalizar a barra. O N
  // vem direto de ``n_documents``; ``share_pct`` do backend é sobre o
  // corpus inteiro (outliers inclusos), então reconstruir o N a partir
  // dele multiplicando pelos classificados subestimava todo tópico. O %
  // do cartão é sobre os classificados, como no rail da Etapa 07.
  const topicDocCounts = topicsPreview?.topics?.map((tp) => tp.n_documents ?? 0) ?? [];
  const maxTopicDocs = topicDocCounts.length > 0 ? Math.max(...topicDocCounts) : 1;
  const nClassificados = topicsPreview?.n_classified || 0;
  const itinerario = useItinerario(backend, useEstatisticasDeSegmento(backend), {
    classificados: topicsPreview?.n_classified,
  });

  return (
    <>
      <div className="panel-main panel-main--fixed">
        <StepHeader
          kicker={tr("topics.kicker")}
          about={<Trans t={tr} i18nKey="topics.side.about" components={{ strong: <strong /> }} />}
          context={
            topicsPreview ? (
              <HeaderStats items={itensDoModelo(topicsPreview, tr, itinerario)} />
            ) : stageRodou(backend, "model") ? null : (
              tr("common:stepHeader.notRun")
            )
          }
        />

        <div className="step-body step-body--fill">
          <StepSplit chave="topics">

            {/* Coluna esquerda — todas as configurações */}
            <div className="step-split-cfg">
              {/* Método: HDBSCAN · CHD · Supervisionado. O supervisionado só
                  se escolhe com variável de tópico no BD. */}
              <Field
                label={tr("topics.method.label")}
                help={{ what: tr("topics.method.what")  }}
              >
                <div className="segmented">
                  {METODOS.map((m) => (
                    <button
                      key={m}
                      className={metodo === m ? "active" : ""}
                      disabled={m === "supervisionado" && semSupervisionado}
                      title={m === "supervisionado" && semSupervisionado ? tr("topics.method.supervisedUnavailable") : undefined}
                      onClick={() => update({ metodoAgrupamento: m })}
                    >
                      {tr(`topics.method.${m === "supervisionado" ? "supervised" : m}`)}
                    </button>
                  ))}
                </div>
              </Field>

              {metodo === "supervisionado" && (
                <Field
                  label={tr("topics.topicVar.label")}
                  help={{
                    what: tr("topics.topicVar.what"),
                  }}
                >
                  <select
                    className="select"
                    value={t.topicosManuais}
                    onChange={(e) => update({ topicosManuais: e.target.value })}
                  >
                    <option value="">{tr("topics.topicVar.selectPlaceholder")}</option>
                    {topicoVars.map((v) => (
                      <option key={v.name} value={v.name}>{v.name}</option>
                    ))}
                  </select>
                </Field>
              )}

              {metodo === "chd" && (
                <ConfigChd t={t} update={update} nSegments={backendStatus.nSegments ?? null} />
              )}

              {metodo === "hdbscan" && (
                <>
                  <div className="embed-col-title">{tr("topics.hdbscanTitle")}</div>

                  {/* O nº de tópicos é o número que o ``min_cluster_size``
                      gera — a leitura em tempo real fica no cabeçalho da
                      etapa (kicker). */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
                    <Field
                      label={tr("topics.minClusterSize.label")}
                      tech="min_cluster_size"
                      help={{
                        what: tr("topics.minClusterSize.what"),
                      }}
                    >
                      <SliderValue
                        min={minClusterSizeMin} max={maxClusterSize}
                        value={clampedMinClusterSize}
                        onChange={(v) => update({
                          minClusterSize: v,
                          minClusterSizeAuto: false,
                          ...(t.minSamples > v ? { minSamples: Math.max(3, Math.min(v, 100)) } : {}),
                        })}
                      />
                    </Field>

                    <Field
                      label={tr("topics.minSamples.label")}
                      tech="min_samples"
                      help={{
                        what: tr("topics.minSamples.what"),
                      }}
                    >
                      <SliderValue
                        min={3} max={tetoMinSamples}
                        value={Math.min(Math.max(t.minSamples, 3), tetoMinSamples)}
                        onChange={(v) => update({ minSamples: v })}
                      />
                    </Field>

                    <Field
                      label={tr("topics.leafSize.label")}
                      tech="leaf_size"
                      help={{
                        what: tr("topics.leafSize.what"),
                      }}
                    >
                      <SliderValue
                        min={1} max={100}
                        value={t.leafSize}
                        onChange={(v) => update({ leafSize: v })}
                      />
                    </Field>

                    <Field
                      label={tr("topics.selectionMethod.label")}
                      tech="cluster_selection_method"
                      help={{
                        what: tr("topics.selectionMethod.what"),
                      }}
                    >
                      <div className="segmented">
                        <button
                          className={t.hdbscanSelectionMethod === "eom" ? "active" : ""}
                          onClick={() => update({ hdbscanSelectionMethod: "eom" })}
                        >
                          EOM
                        </button>
                        <button
                          className={t.hdbscanSelectionMethod === "leaf" ? "active" : ""}
                          onClick={() => update({ hdbscanSelectionMethod: "leaf" })}
                        >
                          Leaf
                        </button>
                      </div>
                    </Field>
                  </div>
                </>
              )}

              <div className="embed-col-title" style={{ marginTop: 0 }}>{tr("topics.extractionTitle")}</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
                <Field
                  label={tr("topics.topNWords.label")}
                  tech="top_n_words"
                  help={{
                    what: tr("topics.topNWords.what"),
                  }}
                >
                  <SliderValue
                    min={3} max={30}
                    value={t.topNWords}
                    onChange={(v) => update({ topNWords: v })}
                  />
                </Field>

                <Field
                  label={tr("topics.maxChi2Words.label")}
                  tech="max_palavras_chi2"
                  help={{
                    what: tr("topics.maxChi2Words.what"),
                  }}
                >
                  <SliderValue
                    min={10} max={500} step={10}
                    value={t.maxPalavrasChi2}
                    onChange={(v) => update({ maxPalavrasChi2: v })}
                  />
                </Field>

                <Field
                  label={tr("topics.idfWeighting.label")}
                  help={{
                    what: tr("topics.idfWeighting.what"),
                  }}
                >
                  <Toggle
                    value={t.ponderarIdf}
                    name={tr("topics.idfWeighting.label")}
                    onChange={(v) => update({ ponderarIdf: v })}
                    onLabel={tr("topics.idfWeighting.on")}
                    offLabel={tr("topics.idfWeighting.off")}
                  />
                </Field>
              </div>

              {previewError && (
                <StatusNote kind="error" style={{ marginTop: 16 }}>
                  ⚠ {previewError}
                </StatusNote>
              )}
            </div>

            {/* Coluna direita — duas abas: a prévia dos tópicos e a
                avaliação de coerência (formulário + tabela), que ficam
                aqui porque precisam da largura.
                Na aba de tópicos o cabeçalho fica fixo e só a grade rola:
                com ``maxHeight`` em vh a grade estourava a coluna e a
                última fileira de cartões era cortada pelo ``overflow``
                do pai. */}
            <div className="step-split-view">
              <div className="viz-tabs" style={{ flexShrink: 0 }}>
                <div
                  className={aba === "topicos" ? "viz-tab active" : "viz-tab"}
                  onClick={() => setAba("topicos")}
                >
                  {tr("common:terms.topics")}
                  {topicsPreview && <span className="count">{topicsPreview.n_topics}</span>}
                </div>
                <div
                  className={aba === "coerencia" ? "viz-tab active" : "viz-tab"}
                  onClick={() => setAba("coerencia")}
                  title={tr("common:terms.coherenceDiversity")}
                >
                  {tr("common:terms.evaluation")}
                  {nRunsCoerencia > 0 && <span className="count">{nRunsCoerencia}</span>}
                </div>
                {aba === "coerencia" && (
                  <MenuDaCoerencia
                    coh={coh}
                    modelComplete={modelComplete}
                    backend={backend}
                    jobId={jobId}
                  />
                )}
              </div>

              {aba === "coerencia" && (
                <CoherenceTab
                  state={state}
                  setState={setState}
                  modelComplete={modelComplete}
                  coh={coh}
                  scope="initial"
                  topics={topicsPreview?.topics}
                />
              )}

              {aba === "topicos" &&
                topicsPreview && topicsPreview.topics && topicsPreview.topics.length > 0 && (
                <>
                  <div style={{ marginBottom: 12, flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <h4 style={{
                      fontFamily: "var(--mono)",
                      fontSize: "var(--fs-50)",
                      textTransform: "uppercase",
                      letterSpacing: "0.08em",
                      color: "var(--ink-3)",
                      margin: 0,
                    }}>
                      {tr("topics.previewTitle", { count: topicsPreview.n_topics })}
                    </h4>
                    <MenuDeDownload
                      size={13}
                      oQue={rotuloDoExport("names.topicsPreview")}
                      dados={{
                        formatos: FORMATOS_DE_TABELA,
                        variasTabelas: Boolean(topicsPreview.chd?.particoes?.length),
                        baixar: (formato) => baixarTopicosDaPrevia(backend, topicsPreview, metodo, formato),
                      }}
                    />
                    </div>
                    <div style={{ fontSize: 11, color: "var(--ink-4)", marginTop: 3, fontWeight: 400 }}>
                      {tr("topics.previewCounts", {
                        classified: (topicsPreview.n_classified ?? 0).toLocaleString(localeUi()),
                        total: (topicsPreview.n_documents ?? 0).toLocaleString(localeUi()),
                        pct: percentual(topicsPreview.n_classified ?? 0, topicsPreview.n_documents ?? 0),
                      })}
                    </div>
                  </div>
                  {/* Visível, e não dentro do ⚙: muda o que se vê em
                      todas as etapas seguintes. */}
                  <Field label={tr("topics.labelSource.label")} help={{
                    what: tr("topics.labelSource.what"),
                  }}>
                    <select
                      className="select"
                      style={{ width: "auto" }}
                      value={fonteRotulos}
                      disabled={trocandoFonte}
                      onChange={(e) => trocarFonteRotulos(e.target.value)}
                    >
                      {FONTES.map((f) => (
                        <option key={f.id} value={f.id}>{f.label}</option>
                      ))}
                    </select>
                  </Field>
                  </div>
                  {coh.congelado && (
                    <StatusNote kind="info" mono={false} style={{ marginBottom: 10, flexShrink: 0 }}>
                      {tr("topics.labelSource.refinedNote")}
                    </StatusNote>
                  )}
                  {recuoRotulos && (
                    <StatusNote kind="info" mono={false} style={{ marginBottom: 10, flexShrink: 0 }}>
                      {tr("topics.labelSource.fallbackNote", {
                        count: recuoRotulos.n,
                        source: FONTE_LABEL[recuoRotulos.fonte],
                      })}
                    </StatusNote>
                  )}
                  <div className="topics-cards" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, gridAutoRows: "min-content", alignContent: "start", flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 6 }}>
                    {topicsPreview.topics.map((tp, idx) => {
                      const color = TOPIC_PALETTE[idx % TOPIC_PALETTE.length];
                      const docCount = topicDocCounts[idx] ?? 0;
                      const barWidth = `${(docCount / maxTopicDocs) * 100}%`;
                      return (
                        <div key={tp.n} style={{
                          position: "relative",
                          overflow: "hidden",
                          maxHeight: 80,
                          padding: "10px 12px",
                          background: "white",
                          border: "1px solid var(--line)",
                          borderLeft: `3px solid ${color}`,
                        }}>
                          {/* Barra de fundo proporcional ao N de documentos */}
                          <div style={{
                            position: "absolute",
                            top: 0, left: 0,
                            height: "100%",
                            width: barWidth,
                            background: color,
                            opacity: 0.10,
                            pointerEvents: "none",
                          }} />
                          <div style={{ position: "relative" }}>
                            <div className="meta-mono" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {tr("topics.cardHeader", {
                                n: numeroDeExibicao(tp.n),
                                count: docCount.toLocaleString(localeUi()),
                                pct: percentual(docCount, nClassificados),
                              })}
                            </div>
                            <div style={{ fontSize: 12, color: "var(--ink)", marginTop: 2, fontWeight: 500, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                              {tp.label}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

          </StepSplit>
        </div>
      </div>

      <SideAid>
        <div className="side-block">
          <h4>{tr("topics.side.summary")}</h4>
          {topicsPreview && topicDocCounts.length > 0 && (() => {
            const tam = tamanhosDosTopicos(topicDocCounts);
            return (
              <>
                {topicsPreview.chd ? (
                  <ResumoChd chd={topicsPreview.chd} />
                ) : (
                  <ResumoMetodo
                    metodo={metodo}
                    topics={t}
                    nDocumentos={topicsPreview.n_documents || 0}
                    variaveis={topicoVars}
                  />
                )}
                <KvGrupo titulo={tr("topics.side.kTopics")} valor={topicDocCounts.length} title={tr("topics.side.sizeHint")}>
                  <Kv k={tr("topics.side.kSize")} v="" />
                  <Kv sub k={tr("topics.side.kRange")} v={tr("topics.side.rangeValue", { min: tam.menor.toLocaleString(localeUi()), max: tam.maior.toLocaleString(localeUi()) })} />
                  <Kv sub k={tr("topics.side.kMedian")} v={decimal(tam.mediana, 1)} />
                  <Kv sub k={tr("topics.side.kMean")} v={decimal(tam.media, 1)} />
                </KvGrupo>
                <Kv k={tr("topics.side.kClassified")} v={`${percentual(nClassificados, topicsPreview.n_documents || 0)}%`} />
                <Kv
                  k={tr("topics.side.kLabels")}
                  v={tr("topics.side.labelsValue", { source: FONTE_LABEL[fonteRotulos], count: TERMOS_POR_ROTULO })}
                />
              </>
            );
          })()}
        </div>
      </SideAid>
    </>
  );
}


export { StepTopics };
