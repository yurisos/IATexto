// step_embed.jsx — Etapa 05 do assistente (Representação semântica).
//
// Configuração dos embeddings, separada da clusterização. Aqui o usuário
// escolhe a abordagem (SBERT pré-treinado / Doc2Vec do zero / LSA-SVD), os
// hiperparâmetros específicos dela, a normalização e o UMAP. Tudo que pesa
// pra rodar (encoder + redução dimensional) vive nesta etapa; iterar
// parâmetros de tópico não invalida cache de embeddings.

import React, { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { EditableNumber, HelpTip, SectionSwitch, StatusNote, Trilho } from "../orchestration/primitives.jsx";
import { Field, HeaderStats, Kv, KvGrupo, SideAid, SliderValue, StepHeader, TextoB } from "../orchestration/wizard_ui.jsx";
import { execucaoRefaz, stageRodou, useEstatisticasDeSegmento, useItinerario } from "./itinerario.js";
import { StepSplit } from "../split.jsx";
import { PlotlyWordMap } from "../viz.jsx";
import { WORD_MAP_PADRAO, WordMapConfig } from "../word_map_config.jsx";
import { imagemDoGrafico } from "../exports/imagem_plotly.js";
import { FORMATOS_DE_DADOS, MenuDeDownload } from "../exports/menu_de_download.jsx";
import { decimal, localeUi, percentual } from "../i18n/index.js";

// Aviso de cobertura de emojis: com
// "Emojis como conteúdo" ligada na Etapa 02, quanto das ocorrências de emoji
// o tokenizador do modelo escolhido troca pelo símbolo desconhecido. O
// servidor só lê o tokenizador já baixado: modelo ainda não baixado, sem
// emoji no vocabulário ou opção desligada não dão aviso.
function useCoberturaDeEmojis(backend, ativo, modelo) {
  const [cobertura, setCobertura] = useState(null);
  const jobId = backend?.project?.id;
  const preprocessado = (backend?.project?.backend?.completedStages || []).includes("preprocess");
  useEffect(() => {
    if (!ativo || !jobId || !modelo || !preprocessado) {
      setCobertura(null);
      return undefined;
    }
    let vivo = true;
    backend.api
      .getEmojiCoverage(jobId, modelo)
      .then((res) => { if (vivo) setCobertura(res); })
      .catch(() => { if (vivo) setCobertura(null); });
    return () => { vivo = false; };
  }, [ativo, jobId, modelo, preprocessado]);
  return cobertura;
}

function AvisoDeEmojis({ cobertura }) {
  const { t } = useTranslation("modeling");
  if (!cobertura || !cobertura.unknown_occurrences) return null;
  const pct = percentual(cobertura.unknown_share, 1);
  const exemplos = (cobertura.examples || []).slice(0, 3).join(", ");
  return (
    <StatusNote kind="warn" style={{ marginTop: 6 }}>
      {t("embed.sbert.emojiCoverage", { pct, examples: exemplos })}
      {cobertura.unknown_share > 0.5 && ` ${t("embed.sbert.emojiCoverageMost")}`}
    </StatusNote>
  );
}

// Níveis do peso das dimensões do LSA: expoente dos valores singulares e a
// chave do rótulo. 1 é o LSA clássico; 0,5 e 0 seguem Levy, Goldberg e
// Dagan (2015). O backend aceita qualquer valor em [0, 1].
const PESOS_SVD = [[1, "full"], [0.5, "half"], [0, "none"]];

// Chave do rótulo do peso, ou ``null`` para valor fora dos três níveis.
function chavePesoSvd(valor) {
  return PESOS_SVD.find(([v]) => v === (valor ?? 1))?.[1] ?? null;
}


// Grade do trilho do teto do vocabulário: passo "redondo" (1, 2, 5 × 10ⁿ)
// que dá ~100 posições, com as pontas alinhadas a múltiplos do passo. O
// range nativo só aceita ``min + k·step``: com passo fixo de 100 e teto
// 240 o topo era inalcançável e a bolinha pulava para 200. Arredondar o
// topo para cima garante que o arraste chegue a "todas"; o piso, para
// baixo, mantém a grade em números redondos (o valor é clampado depois).
function gradeDoTeto(piso, teto) {
  const bruto = Math.max(1, (teto - piso) / 100);
  const ordem = 10 ** Math.floor(Math.log10(bruto));
  const step = [1, 2, 5, 10].map((m) => m * ordem).find((s) => s >= bruto);
  return {
    step,
    min: Math.floor(piso / step) * step,
    max: Math.max(Math.ceil(teto / step) * step, step),
  };
}

// Método e dimensões do espaço de origem, para o cabeçalho (antes do
// "→ UMAP"). No SBERT vale o nome curto do modelo; a dimensão só aparece
// quando truncada (só o perfil Qwen trunca), porque a nativa o front não
// conhece.
function espacoDeOrigem(approach, e, nomeSbert) {
  if (approach === "lsa") return { metodo: "LSA", dim: e.svdNComponents };
  if (approach === "doc2vec") return { metodo: "Doc2Vec", dim: e.doc2vecVectorSize };
  const qwen = /qwen3-embedding/i.test(nomeSbert || "");
  return { metodo: (nomeSbert || "").split("/").pop() || "SBERT", dim: (qwen && e.sbertTruncateDim) || null };
}

// Núcleos lógicos da máquina do backend, teto dos campos de paralelismo.
// Pedido uma vez por sessão; até a resposta, o teto é 1.
let nucleosPromessa = null;
function useNucleos(backend) {
  const [nucleos, setNucleos] = useState(1);
  useEffect(() => {
    if (!backend?.api?.getNucleos) return undefined;
    let cancelado = false;
    nucleosPromessa = nucleosPromessa || backend.api.getNucleos().catch(() => { nucleosPromessa = null; return null; });
    nucleosPromessa.then((res) => { if (!cancelado && res?.nucleos) setNucleos(res.nucleos); });
    return () => { cancelado = true; };
  }, [backend?.api]);
  return nucleos;
}

// Variância retida (LSA) e documentos em pedaços (SBERT/Qwen) da última
// execução, para o Resumo. Relido a cada execução concluída.
function useResumoDoEspaco(backend, embedReady) {
  const [resumo, setResumo] = useState(null);
  const jobId = backend?.project?.id;
  useEffect(() => {
    if (!embedReady || !jobId) {
      setResumo(null);
      return undefined;
    }
    let cancelado = false;
    backend.api
      .getEmbedSummary(jobId)
      .then((res) => { if (!cancelado) setResumo(res); })
      .catch(() => { if (!cancelado) setResumo(null); });
    return () => { cancelado = true; };
  }, [embedReady, jobId]);
  return resumo;
}

// Mapa semântico com sub-abas 2D/3D e popover de configuração. Só é
// montado com a representação pronta; antes disso a coluna mostra a
// vista da execução (``ExecucaoEmbed``).
// ``wordMap``/``onWordMapChange``: estado persistido em
// ``state.embedVizConfigs.wordMap`` (tab, config, applied2d/3d) —
// sobrevive à navegação entre etapas e ao fechamento do app.
// Fica FORA de ``state.embed`` de propósito: ``EmbedInput`` é validado
// estrito no backend (422 em campo desconhecido) e cada campo seu
// participa do cálculo de invalidação do pipeline — mexer no filtro do
// mapa não pode disparar reprocessamento de SBERT/UMAP.
// Fica também FORA de ``state.vizConfigs`` (o bucket que step8_results
// usa para UMAP/AFC/redes): aquele é zerado por inteiro toda vez que o
// modelo de tópicos é retreinado (``_modelKey``), mas o mapa semântico
// só depende da Etapa 05 — precisa sobreviver a retreinos do modelo.
function EmbedWordMap({ backend, wordMap, onWordMapChange }) {
  const { t } = useTranslation("modeling");
  const [tab, setTabLocal] = useState(wordMap?.tab ?? "2d");
  const [configOpen, setConfigOpen] = useState(false);
  const [wordMapConfig, setWordMapConfig] = useState(wordMap?.config ?? null);
  const [applied2d, setApplied2d] = useState(wordMap?.applied2d === true);
  const [applied3d, setApplied3d] = useState(wordMap?.applied3d === true);
  const configButtonRef = useRef(null);

  const handleApply = (cfg) => {
    setWordMapConfig(cfg);
    if (tab === "2d") { setApplied2d(true); onWordMapChange({ config: cfg, applied2d: true }); }
    else { setApplied3d(true); onWordMapChange({ config: cfg, applied3d: true }); }
  };

  const handleTabChange = (next) => {
    setTabLocal(next);
    onWordMapChange({ tab: next });
  };

  const dims = tab === "3d" ? 3 : 2;
  const applied = tab === "2d" ? applied2d : applied3d;

  const configWithDims = wordMapConfig ? { ...wordMapConfig, dims } : null;

  return (
    <div className="embed-wordmap" data-grafico>
      {/* Linha do título: label, ⚙, download e os cards 2D/3D, nessa ordem */}
      <div className="embed-wordmap-header">
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span className="embed-col-title" style={{ margin: 0, borderBottom: "none", paddingBottom: 0 }}>
            <HelpTip title={t("embed.wordMap.title")} content={t("embed.wordMap.help", { returnObjects: true })} />
          </span>
          <div style={{ position: "relative", display: "inline-block" }}>
            <button
              ref={configButtonRef}
              type="button"
              className={"config-trigger" + (configOpen ? " open" : "")}
              title={t("embed.wordMap.configure")}
              onClick={() => setConfigOpen((v) => !v)}
            >
              ⚙
            </button>
            <WordMapConfig
              open={configOpen}
              config={wordMapConfig ?? {}}
              onApply={handleApply}
              onClose={() => setConfigOpen(false)}
              anchorRef={configButtonRef}
            />
          </div>
          {applied && configWithDims && (
            <MenuDeDownload
              oQue={t("embed.wordMap.title")}
              imagem={imagemDoGrafico(t("exports:files.semanticMapImage", { dims }))}
              dados={{
                formatos: FORMATOS_DE_DADOS,
                baixar: (formato) => backend.api.downloadWordMapData(backend.project.id, configWithDims, formato),
              }}
            />
          )}
          <SectionSwitch options={[["2d", "2D"], ["3d", "3D"]]} value={tab} onChange={handleTabChange} />
        </div>
      </div>

      <div className={"embed-wordmap-canvas" + (!applied ? " embed-wordmap-canvas--estado" : "")}>
        {!applied ? (
          <div className="embed-wordmap-empty">
            <p>{t("embed.wordMap.emptyNotApplied")}</p>
            <button
              className="btn primary"
              onClick={() => {
                // Reaproveita a config já aplicada na outra dimensão (2D/3D),
                // se houver — só cai nos padrões embutidos na primeira execução.
                handleApply(wordMapConfig ?? WORD_MAP_PADRAO);
              }}
            >
              {wordMapConfig ? t("embed.wordMap.runSameParams") : t("embed.wordMap.runDefaults")}
            </button>
            <button
              className="btn ghost"
              data-config
              onClick={() => setConfigOpen(true)}
            >
              {t("embed.wordMap.configureAndRun")}
            </button>
          </div>
        ) : (
          <PlotlyWordMap backend={backend} wordMapConfig={configWithDims} />
        )}
      </div>
    </div>
  );
}


// Fases do stage ``embed`` por abordagem, na ordem em que o backend as
// relata (``iatexto.progresso``). O LSA não relata vetores do vocabulário:
// eles saem da mesma decomposição dos documentos.
const FASES_DO_EMBED = {
  sbert: ["carregar", "documentos", "vocabulario", "reduzir"],
  doc2vec: ["carregar", "documentos", "vocabulario", "reduzir"],
  lsa: ["carregar", "documentos", "reduzir"],
};

// Rótulo da fase. Carregar e documentos mudam de nome com a abordagem.
function rotuloDaFase(t, fase, approach) {
  const porAbordagem = fase === "carregar" || fase === "documentos";
  return t(porAbordagem ? `embed.run.phases.${fase}.${approach}` : `embed.run.phases.${fase}`);
}

// Dispositivo do encoder (SBERT/Qwen) em texto: "GPU · <placa>", "CPU",
// "CPU · GPU sem memória" ou "CPU · a GPU falhou". ``null`` sem dispositivo
// (LSA, Doc2Vec, execução anterior ao campo).
function rotuloDoDispositivo(t, dispositivo) {
  if (!dispositivo) return null;
  const codigo = ["oom", "falha"].includes(dispositivo.motivo) ? dispositivo.motivo : dispositivo.tipo;
  return t(`embed.side.device.${codigo}`, { gpu: dispositivo.placa || "" });
}

// Duração legível: "42 s", "3 min 05 s", "1 h 12 min".
function duracao(segundos) {
  const s = Math.max(0, Math.round(segundos));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} min`;
}

// Vista da execução da Etapa 05, no lugar do mapa semântico enquanto não
// há representação pronta. Fora de um run (antes dele, ou depois de uma
// interrupção ou falha), só uma linha de estado, como as mensagens das
// visualizações. Durante o run, o estado vai para o cabeçalho e o corpo
// mostra a lista ✓ ● ○ com a barra da fase que tem medida (caracteres
// codificados no SBERT, épocas no Doc2Vec). O tempo restante só aparece
// nas fases com barra.
function ExecucaoEmbed({ backend, approach, rodando }) {
  const { t } = useTranslation("modeling");
  const b = backend?.project?.backend || {};
  const fases = FASES_DO_EMBED[approach] || FASES_DO_EMBED.sbert;
  const prog = rodando && b.progress && b.progress.stage === "embed" ? b.progress : null;
  const atual = prog ? fases.indexOf(prog.phase) : -1;
  const anterior = rodando && b.currentStage && b.currentStage !== "embed" ? b.currentStage : null;
  const parou = !rodando && b.interrupted;

  let status;
  if (rodando) status = b.cancelRequested ? t("embed.run.stopping") : t("embed.run.running");
  else if (parou && parou.stage === "embed" && parou.phase) {
    status = t("embed.run.interrupted", { phase: rotuloDaFase(t, parou.phase, approach) });
  } else if (parou) status = t("embed.run.interruptedBefore");
  else if (b.status === "error") status = t("embed.run.failed");
  else status = t("embed.run.notRun");

  const medida = prog && prog.total ? Math.min(1, (prog.done || 0) / prog.total) : null;
  const detalhe = prog && [
    medida != null && (approach === "doc2vec"
      ? t("embed.run.epochs", { done: prog.done || 0, total: prog.total })
      : `${Math.floor(medida * 100)}%`),
    duracao(prog.phase_elapsed_s),
    prog.remaining_s != null && t("embed.run.remaining", { time: duracao(prog.remaining_s) }),
  ].filter(Boolean).join(" · ");

  return (
    <div className="embed-wordmap embed-run">
      <div className="embed-wordmap-header">
        <span className="embed-col-title" style={{ margin: 0, borderBottom: "none", paddingBottom: 0 }}>
          <HelpTip title={t("embed.run.title")} content={t("embed.run.help", { returnObjects: true })} />
        </span>
        {rodando && <span className="embed-run-status">{status}</span>}
      </div>
      <div className="embed-wordmap-canvas embed-wordmap-canvas--estado">
        <div className="embed-run-body">
          {anterior && (
            <p className="embed-run-note">
              {t("embed.run.previous", { stage: t(`app:wizard.stageLabels.${anterior}`) })}
            </p>
          )}
          {!rodando && <p className="embed-run-note">{status}</p>}
          {prog?.device && <p className="embed-run-note">{rotuloDoDispositivo(t, prog.device)}</p>}
          {rodando && <ol className="embed-run-phases">
            {fases.map((fase, i) => {
              const estado = atual < 0 ? "pending" : i < atual ? "done" : i === atual ? "current" : "pending";
              return (
                <li key={fase} className={"embed-run-phase is-" + estado}>
                  <span className="embed-run-mark" aria-hidden="true">
                    {estado === "done" ? "✓" : estado === "current" ? "●" : ""}
                  </span>
                  <div className="embed-run-phase-main">
                    <span className="embed-run-label">{rotuloDaFase(t, fase, approach)}</span>
                    {estado === "current" && medida != null && (
                      <div className="embed-run-bar"><span style={{ width: `${medida * 100}%` }} /></div>
                    )}
                    {estado === "current" && <span className="embed-run-meta">{detalhe}</span>}
                  </div>
                </li>
              );
            })}
          </ol>}
        </div>
      </div>
    </div>
  );
}

function StepEmbed({ state, setState, backend }) {
  const { t } = useTranslation("modeling");
  const e = state.embed || {};
  const update = (patch) => setState({ ...state, embed: { ...e, ...patch } });
  // Config de UI do mapa semântico — vive em ``embedVizConfigs``, não em
  // ``embed`` nem em ``vizConfigs`` (ver comentário em ``EmbedWordMap``):
  // não pode invalidar o cache de embeddings nem ser zerada quando o
  // modelo de tópicos é retreinado.
  const evc = state.embedVizConfigs || {};
  const updateWordMap = (patch) =>
    setState({ ...state, embedVizConfigs: { ...evc, wordMap: { ...(evc.wordMap || {}), ...patch } } });
  // Variável marcada como type="linguística" em Banco de Dados sinaliza
  // modo multilíngue — Doc2Vec e LSA não são apropriados nesse caso, pois
  // não capturam semântica entre idiomas diferentes; força SBERT.
  const isMultilingual = (state.metadata?.variables || []).some(
    (v) => v.type === "linguística"
  );
  const approach = isMultilingual ? "sbert" : (e.approach || "sbert");
  // Nome efetivo do modelo SBERT. A família Qwen3-Embedding (qualquer
  // tamanho, inclusive custom) ganha instrução e dimensão; o backend
  // decide o perfil pelo mesmo teste (``perfil_do_modelo``).
  const nomeSbert = e.sbertModel === "custom" ? (e.sbertCustom || "") : e.sbertModel;
  const perfilQwen = /qwen3-embedding/i.test(nomeSbert || "");
  const coberturaDeEmojis = useCoberturaDeEmojis(
    backend,
    approach === "sbert" && !!state.unit?.cleaning?.emojisAsContent,
    nomeSbert,
  );
  const completedStages = backend?.project?.backend?.completedStages || [];
  const embedReady = completedStages.includes("embed");
  const vectorizeReady = completedStages.includes("vectorize");
  const embedRodou = stageRodou(backend, "embed");
  // Run que refaz a representação: a vista de execução toma o lugar do
  // mapa, e o esmaecimento fica só na configuração, para a vista seguir
  // nítida. Um run só do modelo não toca nos dados desta etapa.
  const statusBackend = backend?.project?.backend || {};
  const rodandoEmbed =
    execucaoRefaz(backend, "embed") ||
    (statusBackend.status === "running" && statusBackend.currentStage !== "model");
  const mostrarMapa = embedReady && !rodandoEmbed;
  const nDocs = backend?.project?.backend?.nDocs ?? null;
  const itinerario = useItinerario(backend, useEstatisticasDeSegmento(backend));
  const espaco = espacoDeOrigem(approach, e, nomeSbert);
  const resumoEspaco = useResumoDoEspaco(backend, embedReady);
  const nucleos = useNucleos(backend);

  // Tamanho do vocabulário da análise: é o topo do teto do Doc2Vec. No
  // topo o teto vale ``null`` (sem teto), e não o número, porque o gensim
  // poda durante a leitura de um texto com mais formas que o vocabulário.
  const [vocabSize, setVocabSize] = useState(null);
  const vocabRefaz = execucaoRefaz(backend, "vectorize");
  useEffect(() => {
    if (!vectorizeReady || !backend?.project?.id || vocabRefaz) return undefined;
    let cancelled = false;
    backend.api
      .getLexical(backend.project.id, "freq", 1)
      .then((res) => { if (!cancelled) setVocabSize(res.vocab_size); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [vectorizeReady, backend?.project?.id, vocabRefaz]);
  const tetoVocab = vocabSize || 50000;
  const pisoVocab = Math.min(100, tetoVocab);
  const valorVocab = Math.min(e.doc2vecMaxVocabSize ?? tetoVocab, tetoVocab);
  const gradeVocab = gradeDoTeto(pisoVocab, tetoVocab);
  // Tetos dinâmicos: o backend rebaixa na execução, a tela só os mostra.
  const tetoLsa = Math.max(10, Math.min(500, vocabSize ? vocabSize - 1 : 500));
  const tetoUmap = Math.max(3, Math.min(100, espaco.dim ? espaco.dim - 1 : 100));

  useEffect(() => {
    if (isMultilingual && e.approach && e.approach !== "sbert") {
      update({ approach: "sbert" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMultilingual]);

  return (
    <>
      <div className={"panel-main panel-main--fixed" + (rodandoEmbed ? " panel-main--execucao" : "")}>
        <StepHeader
          kicker={t("embed.kicker")}
          about={<Trans t={t} i18nKey="embed.side.about" components={{ strong: <strong /> }} />}
          context={
            <HeaderStats
              items={[
                !embedRodou && { id: "notRun", node: t("common:stepHeader.notRun") },
                nDocs != null && {
                  id: "docs",
                  node: <TextoB k="common:stepHeader.documents" v={{ count: nDocs, n: nDocs.toLocaleString(localeUi()) }} />,
                  title: [t("embed.hdr.docsTip"), itinerario].filter(Boolean).join("\n"),
                },
                {
                  id: "rep",
                  node: (
                    <TextoB
                      k={espaco.dim ? "modeling:embed.hdr.rep" : "modeling:embed.hdr.repNoDim"}
                      v={{ method: espaco.metodo, dim: espaco.dim, umap: e.umapNComponents }}
                    />
                  ),
                  title: t("embed.hdr.repTip"),
                },
              ]}
            />
          }
        />

        <div className="step-body step-body--fill">
          <StepSplit chave="embed">

            {/* COLUNA ESQUERDA: abordagem + modelo + UMAP */}
            <div className="embed-col step-split-cfg">
              <div className="embed-col-title">{t("embed.approachModelTitle")}</div>

              <Field
                label={t("embed.approach.label")}
                help={{
                  what: isMultilingual
                    ? `${t("embed.approach.what")}\n${t("embed.approach.multilingualNote")}`
                    : t("embed.approach.what"),
                }}
              >
                <div className="segmented">
                  <button className={approach === "sbert" ? "active" : ""} onClick={() => update({ approach: "sbert" })}>SBERT</button>
                  <button disabled={isMultilingual} className={approach === "doc2vec" ? "active" : ""} onClick={() => update({ approach: "doc2vec" })}>Doc2Vec</button>
                  <button disabled={isMultilingual} className={approach === "lsa" ? "active" : ""} onClick={() => update({ approach: "lsa" })}>LSA / SVD</button>
                </div>
                {/* Com o filtro de vocabulário desligado na Etapa 03, a
                    abordagem decide o conjunto de documentos: fora do SBERT o
                    backend religa o filtro e refaz desde o vectorize. */}
                {state.preproc?.onlyValidDocuments === false && (
                  <span style={{ fontSize: 11, color: approach === "sbert" ? "var(--ink-4)" : "var(--warn)", display: "block", marginTop: 6 }}>
                    {approach === "sbert"
                      ? t("embed.approach.keepsInvalidDocuments")
                      : t("embed.approach.filterReactivated")}
                  </span>
                )}
              </Field>

              {approach === "sbert" && (
                <div className="embed-params">
                  <div className="embed-params-label">{t("embed.sbert.paramsTitle")}</div>
                  <Field
                    label={t("embed.sbert.modelLabel")}
                    help={{
                      what: t("embed.sbert.modelWhat"),
                    }}
                  >
                    <select
                      className="select"
                      value={e.sbertModel}
                      onChange={(ev) => update({ sbertModel: ev.target.value })}
                    >
                      <option value="paraphrase-multilingual-MiniLM-L12-v2">
                        paraphrase-multilingual-MiniLM-L12-v2 · {t("embed.sbert.optFast")}
                      </option>
                      <option value="paraphrase-multilingual-mpnet-base-v2">
                        paraphrase-multilingual-mpnet-base-v2 · {t("embed.sbert.optQuality")}
                      </option>
                      <option value="Qwen/Qwen3-Embedding-0.6B">
                        Qwen3-Embedding-0.6B · {t("embed.sbert.optQwen")}
                      </option>
                      <option value="custom">{t("embed.sbert.optCustom")}</option>
                    </select>
                    <AvisoDeEmojis cobertura={coberturaDeEmojis} />
                  </Field>
                  {e.sbertModel === "custom" && (
                    <Field
                      label={t("embed.sbert.customLabel")}
                      tech="sentence-transformers"
                      help={{
                        what: t("embed.sbert.customWhat"),
                      }}
                    >
                      <input
                        type="text"
                        className="input mono"
                        placeholder="organization/model-name"
                        value={e.sbertCustom}
                        onChange={(ev) => update({ sbertCustom: ev.target.value })}
                      />
                    </Field>
                  )}
                  {perfilQwen && (
                    <Field
                      label={t("embed.sbert.instruction.label")}
                      tech="instruct"
                      help={{
                        what: t("embed.sbert.instruction.what"),
                      }}
                    >
                      <textarea
                        className="textarea"
                        style={{ minHeight: 64 }}
                        rows={3}
                        maxLength={2000}
                        placeholder={t("embed.sbert.instruction.placeholder")}
                        value={e.sbertInstruction || ""}
                        onChange={(ev) => update({ sbertInstruction: ev.target.value })}
                      />
                    </Field>
                  )}
                  {perfilQwen && (
                    <Field
                      label={t("embed.sbert.dim.label")}
                      tech="truncate_dim"
                      help={{
                        what: t("embed.sbert.dim.what"),
                      }}
                    >
                      <select
                        className="select"
                        value={e.sbertTruncateDim ?? ""}
                        onChange={(ev) =>
                          update({ sbertTruncateDim: ev.target.value === "" ? null : Number(ev.target.value) })
                        }
                      >
                        <option value="">{t("embed.sbert.dim.full")}</option>
                        {[1024, 512, 256, 128, 64].map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <Field
                    label={t("embed.sbert.wordVectors.label")}
                    help={{
                      what: t("embed.sbert.wordVectors.what"),
                    }}
                  >
                    <div className="segmented">
                      <button
                        className={(e.sbertWordVectors || "contextual") === "contextual" ? "active" : ""}
                        onClick={() => update({ sbertWordVectors: "contextual" })}
                      >
                        {t("embed.sbert.wordVectors.contextual")}
                      </button>
                      <button
                        className={e.sbertWordVectors === "isolated" ? "active" : ""}
                        onClick={() => update({ sbertWordVectors: "isolated" })}
                      >
                        {t("embed.sbert.wordVectors.isolated")}
                      </button>
                    </div>
                  </Field>
                </div>
              )}

              {approach === "doc2vec" && (
                <div className="embed-params">
                  <div className="embed-params-label">{t("embed.doc2vec.paramsTitle")}</div>
                  <div>
                    <Field
                      label={t("embed.doc2vec.vectorSize.label")}
                      tech="vector_size"
                      help={{
                        what: t("embed.doc2vec.vectorSize.what"),
                      }}
                    >
                      <SliderValue
                        min={10} max={500}
                        value={e.doc2vecVectorSize}
                        onChange={(v) => update({ doc2vecVectorSize: v })}
                      />
                    </Field>
                    <Field
                      label={t("embed.doc2vec.window.label")}
                      tech="window"
                      help={{
                        what: t("embed.doc2vec.window.what"),
                      }}
                    >
                      <SliderValue
                        min={1} max={20}
                        value={e.doc2vecWindow}
                        onChange={(v) => update({ doc2vecWindow: v })}
                      />
                    </Field>
                    <Field
                      label={t("embed.doc2vec.minCount.label")}
                      tech="min_count"
                      help={{
                        what: t("embed.doc2vec.minCount.what"),
                      }}
                    >
                      <SliderValue
                        min={3} max={100}
                        value={e.doc2vecMinCount}
                        onChange={(v) => update({ doc2vecMinCount: v })}
                      />
                    </Field>
                    <Field
                      label={t("embed.doc2vec.workers.label")}
                      tech="workers"
                      help={{
                        what: t("embed.doc2vec.workers.what"),
                      }}
                    >
                      <SliderValue
                        min={1} max={Math.max(1, nucleos)}
                        value={Math.min(e.doc2vecWorkers, Math.max(1, nucleos))}
                        onChange={(v) => update({ doc2vecWorkers: v })}
                      />
                    </Field>
                    <Field
                      label={t("embed.doc2vec.epochs.label")}
                      tech="epochs"
                      help={{
                        what: t("embed.doc2vec.epochs.what"),
                      }}
                    >
                      <SliderValue
                        min={10} max={200} step={5}
                        value={e.doc2vecEpochs}
                        onChange={(v) => update({ doc2vecEpochs: v })}
                      />
                    </Field>
                    <Field
                      label={t("embed.doc2vec.maxVocab.label")}
                      tech="max_vocab_size"
                      help={{
                        what: t("embed.doc2vec.maxVocab.what"),
                      }}
                    >
                      <div className="slider-row">
                        <Trilho
                          min={gradeVocab.min} max={gradeVocab.max} step={gradeVocab.step}
                          value={valorVocab >= tetoVocab ? gradeVocab.max : valorVocab}
                          onChange={(v) => update({
                            doc2vecMaxVocabSize: v >= tetoVocab ? null : Math.max(pisoVocab, v),
                          })}
                          style={{ marginTop: 0 }}
                        />
                        <EditableNumber
                          as="div"
                          className="val"
                          value={valorVocab}
                          min={pisoVocab} max={tetoVocab} step={1}
                          format={(v) => (
                            v >= tetoVocab
                              ? t("embed.doc2vec.maxVocab.all")
                              : v.toLocaleString(localeUi())
                          )}
                          onChange={(v) => update({ doc2vecMaxVocabSize: v >= tetoVocab ? null : v })}
                        />
                      </div>
                    </Field>
                  </div>
                  <Field
                    label={t("embed.doc2vec.dm.label")}
                    tech="dm"
                    help={{
                      what: t("embed.doc2vec.dm.what"),
                    }}
                  >
                    <div className="segmented">
                      <button className={e.doc2vecDm === 1 ? "active" : ""} onClick={() => update({ doc2vecDm: 1 })}>PV-DM</button>
                      <button className={e.doc2vecDm === 0 ? "active" : ""} onClick={() => update({ doc2vecDm: 0 })}>PV-DBOW</button>
                    </div>
                  </Field>
                  <Field
                    label={t("embed.doc2vec.hs.label")}
                    tech="hs"
                    help={{
                      what: t("embed.doc2vec.hs.what"),
                    }}
                  >
                    <div className="segmented">
                      <button className={e.doc2vecHs === 1 ? "active" : ""} onClick={() => update({ doc2vecHs: 1 })}>Hierarchical</button>
                      <button className={e.doc2vecHs === 0 ? "active" : ""} onClick={() => update({ doc2vecHs: 0 })}>Negative</button>
                    </div>
                  </Field>
                </div>
              )}

              {approach === "lsa" && (
                <div className="embed-params">
                  <div className="embed-params-label">{t("embed.lsa.paramsTitle")}</div>
                  <Field
                    label={t("embed.lsa.matrix.label")}
                    help={{
                      what: t("embed.lsa.matrix.what"),
                    }}
                  >
                    <div className="option-group cols-3">
                      {[
                        { k: "tfidf", l: "TF-IDF", d: t("embed.lsa.matrixTfidfDesc") },
                        { k: "counts", l: "Counts", d: t("embed.lsa.matrixCountsDesc") },
                        { k: "binary", l: t("embed.lsa.matrixBinaryLabel"), d: t("embed.lsa.matrixBinaryDesc") },
                      ].map((o) => (
                        <div
                          key={o.k}
                          className={"option" + (e.lsaMatrix === o.k ? " selected" : "")}
                          onClick={() => update({ lsaMatrix: o.k })}
                        >
                          <input type="radio" checked={e.lsaMatrix === o.k} readOnly />
                          <div>
                            <div className="opt-label">{o.l}</div>
                            <div className="opt-desc">{o.d}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Field>
                  <div>
                    <Field
                      label={t("embed.lsa.nComponents.label")}
                      tech="n_components"
                      help={{
                        what: t("embed.lsa.nComponents.what"),
                      }}
                    >
                      <SliderValue
                        min={10} max={tetoLsa}
                        value={Math.min(e.svdNComponents, tetoLsa)}
                        onChange={(v) => update({ svdNComponents: v })}
                      />
                    </Field>
                    <Field
                      label={t("embed.lsa.nIter.label")}
                      tech="n_iter"
                      help={{
                        what: t("embed.lsa.nIter.what"),
                      }}
                    >
                      <SliderValue
                        min={5} max={100}
                        value={e.svdNIter}
                        disabled={e.svdAlgorithm === "arpack"}
                        onChange={(v) => update({ svdNIter: v })}
                      />
                    </Field>
                    <Field
                      label={t("embed.lsa.algorithm.label")}
                      tech="algorithm"
                      help={{
                        what: t("embed.lsa.algorithm.what"),
                      }}
                    >
                      <div className="segmented">
                        <button className={e.svdAlgorithm === "randomized" ? "active" : ""} onClick={() => update({ svdAlgorithm: "randomized" })}>Randomized</button>
                        <button className={e.svdAlgorithm === "arpack" ? "active" : ""} onClick={() => update({ svdAlgorithm: "arpack" })}>Arpack</button>
                      </div>
                    </Field>
                    <Field
                      label={t("embed.lsa.singularWeight.label")}
                      tech="peso_valores_singulares"
                      help={{
                        what: t("embed.lsa.singularWeight.what"),
                      }}
                    >
                      <div className="segmented">
                        {PESOS_SVD.map(([valor, chave]) => (
                          <button
                            key={chave}
                            className={(e.svdSingularWeight ?? 1) === valor ? "active" : ""}
                            onClick={() => update({ svdSingularWeight: valor })}
                          >
                            {t(`embed.lsa.singularWeight.${chave}`)}
                          </button>
                        ))}
                      </div>
                    </Field>
                  </div>
                </div>
              )}

              {/* Seta para baixo: abordagem/modelo → UMAP */}
              {/* <div className="embed-flow-arrow embed-flow-arrow--down" aria-hidden="true">
                <svg width="30" height="30" viewBox="0 0 30 30" fill="none">
                  <path d="M15 3 V24 M8 17 L15 25 L22 17" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div> */}

              <div className="embed-col-title" style={{ marginTop: 0 }}>{t("embed.umap.title")}</div>
              <div>
                <Field
                  label={t("embed.umap.nComponents.label")}
                  tech="n_components"
                  help={{
                    what: t("embed.umap.nComponents.what"),
                  }}
                >
                  <SliderValue
                    min={3} max={tetoUmap}
                    value={Math.min(e.umapNComponents, tetoUmap)}
                    onChange={(v) => update({ umapNComponents: v })}
                  />
                </Field>
                <Field
                  label={t("embed.umap.nNeighbors.label")}
                  tech="n_neighbors"
                  help={{
                    what: t("embed.umap.nNeighbors.what"),
                  }}
                >
                  <SliderValue
                    min={2} max={100}
                    value={e.umapNNeighbors}
                    onChange={(v) => update({ umapNNeighbors: v })}
                  />
                </Field>
                <Field
                  label={t("embed.umap.minDist.label")}
                  tech="min_dist"
                  help={{
                    what: t("embed.umap.minDist.what"),
                  }}
                >
                  <SliderValue
                    min={0} max={1} step={0.01} float
                    value={e.umapMinDist}
                    onChange={(v) => update({ umapMinDist: v })}
                    formatValue={(v) => decimal(v)}
                  />
                </Field>
                <Field
                  label={t("embed.umap.nJobs.label")}
                  tech="n_jobs"
                  help={{
                    what: t("embed.umap.nJobs.what"),
                  }}
                >
                  <SliderValue
                    min={1} max={Math.max(1, nucleos)}
                    value={Math.min(Math.max(1, e.umapNJobs), Math.max(1, nucleos))}
                    onChange={(v) => update({ umapNJobs: v })}
                  />
                </Field>
              </div>
            </div>

            {/* COLUNA DIREITA: mapa semântico de word embeddings (2D / 3D),
                ou a vista da execução enquanto não há representação pronta */}
            <div className="embed-col embed-col--viz step-split-view">
              {mostrarMapa ? (
                <EmbedWordMap
                  backend={backend}
                  wordMap={evc.wordMap}
                  onWordMapChange={updateWordMap}
                />
              ) : (
                <ExecucaoEmbed backend={backend} approach={approach} rodando={rodandoEmbed} />
              )}
            </div>

          </StepSplit>
        </div>
      </div>

      <SideAid>
        <div className="side-block">
          <h4>{t("embed.side.currentConfig")}</h4>
          {/* A abordagem é o grupo: os parâmetros de cada uma ficam
              embaixo dela, no mesmo desenho nas três. */}
          <KvGrupo titulo={t("embed.side.kApproach")} valor={approach}>
            {approach === "sbert" && <Kv k={t("embed.side.kModel")} v={nomeSbert || "·"} stack />}
            {approach === "sbert" && perfilQwen && (
              <Kv k={t("embed.side.kDimension")} v={e.sbertTruncateDim ?? t("embed.sbert.dim.full")} />
            )}
            {approach === "sbert" && (
              <Kv k={t("embed.side.kWordVectors")} v={t(`embed.sbert.wordVectors.${e.sbertWordVectors || "contextual"}`)} />
            )}
            {approach === "sbert" && resumoEspaco?.documentos_em_pedacos != null && (
              <Kv k={t("embed.side.kChunked")} v={resumoEspaco.documentos_em_pedacos.toLocaleString(localeUi())} title={t("embed.side.chunkedHint")} />
            )}
            {approach === "sbert" && resumoEspaco?.dispositivo && (
              <Kv k={t("embed.side.kDevice")} v={rotuloDoDispositivo(t, resumoEspaco.dispositivo)} title={t("embed.side.deviceHint")} />
            )}
            {approach === "lsa" && <Kv k={t("embed.side.kMatrix")} v={e.lsaMatrix} />}
            {approach === "lsa" && <Kv k={t("embed.side.kFactors")} v={e.svdNComponents} />}
            {approach === "lsa" && (
              <Kv k={t("embed.side.kSingularWeight")} v={chavePesoSvd(e.svdSingularWeight) ? t(`embed.side.weight.${chavePesoSvd(e.svdSingularWeight)}`) : e.svdSingularWeight} />
            )}
            {approach === "lsa" && resumoEspaco?.variancia_retida != null && (
              <Kv k={t("embed.side.kVariance")} v={`${percentual(resumoEspaco.variancia_retida, 1)}%`} title={t("embed.side.varianceHint")} />
            )}
            {approach === "doc2vec" && <Kv k={t("embed.side.kDimension")} v={e.doc2vecVectorSize} />}
            {approach === "doc2vec" && resumoEspaco?.termos_sem_vetor != null && (
              <Kv k={t("embed.side.kNoVector")} v={resumoEspaco.termos_sem_vetor.toLocaleString(localeUi())} title={t("embed.side.noVectorHint")} />
            )}
          </KvGrupo>
          <KvGrupo titulo={t("embed.side.kUmap")}>
            <Kv k={t("embed.side.kFactors")} v={e.umapNComponents} />
            <Kv k={t("embed.side.kNeighbors")} v={e.umapNNeighbors} />
            <Kv k={t("embed.side.kMinDist")} v={decimal(e.umapMinDist)} title="min_dist" />
          </KvGrupo>
          <Kv
            k={t("embed.side.kReproducible")}
            v={
              (approach !== "doc2vec" || e.doc2vecWorkers === 1) &&
              (approach !== "lsa" || e.svdAlgorithm === "arpack") &&
              e.umapNJobs === 1
                ? t("embed.side.yes")
                : t("embed.side.no")
            }
          />
        </div>
      </SideAid>
    </>
  );
}


export { StepEmbed };
