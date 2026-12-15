// step7_refine.jsx — Etapa 07 (Refinamento)
//
// Quatro abas de primeiro nível, separadas pelo EFEITO de cada uma e não
// pelo assunto — a divisão anterior punha máscaras e edição do modelo na
// mesma tela, e as duas mexem em rótulo de tópico:
//
//   1. Tópicos (``refine/topics_tab.jsx``) — os rótulos do Original e
//      a exclusão de tópicos, que refita. Backend:
//      ``POST /refine/labels`` e ``POST /refine/exclude``, desfeito por
//      ``.../exclude/restore``. Grava sempre no Original: máscara só se
//      edita na aba Máscaras.
//
//   2. Fusão de tópicos (``refine/fusion_tab.jsx``, one-shot) — corte de
//      distância, número-alvo ou seleção manual de grupos. Backend:
//      ``POST /refine/fusion`` e ``POST /refine/fusion/manual``.
//
//   3. Redução de outliers (``refine/outliers_tab.jsx``, one-shot) —
//      limiar de similaridade e histograma. Backend:
//      ``POST /refine/outliers``.
//
//   4. Máscaras (``refine/masks_tab.jsx``) — conjuntos nomeados de
//      rótulos alternativos para a mesma análise, em quatro escopos.
//      Exclusivamente exibição: nada aqui refita. Backend: ``/masks/*``.
//
// Rascunhos (aba aberta, seleção, fila de fusão, rótulos pré-fusão,
// edições de máscara) moram em ``state.refine`` e sobrevivem à troca de
// etapa; a assinatura dos tópicos descarta os que um refit invalidou
// (ver ``refine/drafts.js``).
//
// O que ficou aqui é o que as quatro abas
// compartilham: o snapshot do backend, o conjunto de máscaras, os
// handlers das operações e o painel lateral, que segue mostrando o
// estado das quatro operações e compensa a perda da visão simultânea.
//
// Cada aba mostra seu próprio estado de loading / sucesso / erro para o
// usuário saber exatamente qual ação foi disparada. Após cada ação
// bem-sucedida o resumo dos tópicos é atualizado (retornado no mesmo
// payload da resposta — sem fetch de follow-up necessário).

import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { HeaderStats, Kv, KvGrupo, SideAid, StepHeader, TextoB, itensDoModelo } from "../orchestration/wizard_ui.jsx";
import { useEstatisticasDeSegmento, useItinerario } from "./itinerario.js";
import { numeroDeExibicao } from "../topicos.js";
import { useDialogs } from "../ui_dialogs.jsx";
import { localeUi, percentual } from "../i18n/index.js";
import { assinaturaDosTopicos, descartarRascunhosDeTopico } from "./refine/drafts.js";
import { FusionTab } from "./refine/fusion_tab.jsx";
import { MasksTab } from "./refine/masks_tab.jsx";
import { RefineHistory } from "./refine/history.jsx";
import { OutliersTab } from "./refine/outliers_tab.jsx";
import { TopicsTab, contarMudancas } from "./refine/topics_tab.jsx";
import { cleanLabels, errorStyle } from "./refine/shared.jsx";
import { definirTopicoContextual } from "../docs.jsx";

const ABAS = [
  ["topics", "refine.tabs.topics"],
  ["fusion", "refine.tabs.fusion"],
  ["outliers", "refine.tabs.outliers"],
  ["masks", "refine.tabs.masks"],
];
// Subpágina da wiki de cada aba: é a que o F1 abre com a aba ativa.
const AJUDA_DA_ABA = {
  topics: "refinamento/topicos",
  fusion: "refinamento/fusao",
  outliers: "refinamento/nao-classificados",
  masks: "refinamento/mascaras",
};

// Sumário do modelo como a Etapa 06 o produziu (congelado antes do
// refino), para o "antes → depois" do Resumo e o "de N" do cabeçalho.
function useModeloInicial(backend, modelReady) {
  const [inicial, setInicial] = useState(null);
  const jobId = backend?.project?.id;
  useEffect(() => {
    if (!modelReady || !jobId) {
      setInicial(null);
      return undefined;
    }
    let cancelado = false;
    backend.api
      .getInitialTopics(jobId)
      .then((res) => { if (!cancelado) setInicial(res); })
      .catch(() => { if (!cancelado) setInicial(null); });
    return () => { cancelado = true; };
  }, [modelReady, jobId]);
  return inicial;
}

// Estrutura da tela pronta (painel fixo, abas, painel lateral) sem os
// dados do snapshot: carregamento e erro montam a mesma moldura, para a
// etapa não abrir num layout e saltar para outro quando a leitura chega.
function CascaDoRefino({ t, sobre, context, aba, setAba, children }) {
  return (
    <>
      <div className="panel-main panel-main--fixed">
        <StepHeader kicker={t("refine.kicker")} about={sobre} context={context} />
        <div className="step-body step-body--fill">
          <div className="r7-tabbar">
            {ABAS.map(([chave, rotulo]) => (
              <div
                key={chave}
                className={"r7-tab" + (aba === chave ? " active" : "")}
                onClick={() => setAba(chave)}
              >
                {t(rotulo)}
              </div>
            ))}
          </div>
          <div className="refine-tab-body">{children}</div>
        </div>
      </div>
      <SideAid>
        <div className="side-block">
          <h4>{t("refine.side.title")}</h4>
        </div>
      </SideAid>
    </>
  );
}

function StepRefine({ state, setState, backend }) {
  const { t } = useTranslation("modeling");
  const refineState = state.refine;
  const update = (patch) => setState({ ...state, refine: { ...refineState, ...patch } });
  const dialogs = useDialogs();

  // Snapshot do backend — { refine_state: {...flags, excluded_labels,
  // can_restore_excluded, pre_fusion_topics}, topics: {...} }
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const aba = refineState.tab || "topics";
  const setAba = (chave) => update({ tab: chave });
  useEffect(() => {
    definirTopicoContextual(6, AJUDA_DA_ABA[aba] ?? null);
    return () => definirTopicoContextual(6, null);
  }, [aba]);
  const [rascunhoDescartado, setRascunhoDescartado] = useState(false);

  // Conjunto de máscaras do projeto — { active, masks: [...] }. Vive
  // aqui, e não na aba Máscaras, porque a fusão também precisa dele: ela
  // leva os rótulos de tópico de todas as máscaras para o pré-fusão, e a
  // confirmação cita quais.
  const [masksDoc, setMasksDoc] = useState(null);

  // Tópicos marcados para exclusão (ids) e rascunho dos rótulos do
  // modelo pré-fusão: o primeiro some ao confirmar a exclusão, o segundo
  // é enviado junto com a fusão ou pelo endpoint de rótulos pré-fusão.
  const selectedForExclusion = refineState.excludeSelection || [];
  const preFusionLabels = refineState.preFusionLabels || {};
  const setPreFusionLabels = (f) =>
    update({ preFusionLabels: typeof f === "function" ? f(preFusionLabels) : f });

  // Flags de pending por operação + erros por operação para que as abas
  // sejam independentes (disparar a fusão não deve esmaecer os rótulos).
  const [pending, setPending] = useState({});
  const [cardError, setCardError] = useState({});
  const [cardSuccess, setCardSuccess] = useState({});

  const modelReady =
    backend.project.backend &&
    (backend.project.backend.completedStages || []).indexOf("model") >= 0;

  useEffect(() => {
    if (!modelReady) {
      setSnapshot(null);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    backend.api
      .getRefineState(backend.project.id)
      .then((res) => {
        if (cancelled) return;
        if (res) setSnapshot(res);
        else setError(t("refine.snapshotUnavailable"));
      })
      .catch((e) => {
        if (!cancelled) setError(e.message || String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [modelReady, backend.project.id]);

  // As máscaras são um arquivo à parte do snapshot de refino, então têm
  // a sua própria leitura. Falha aqui não derruba a etapa: sem elas a
  // tela cai em Original, que é a ausência de máscara.
  useEffect(() => {
    if (!modelReady) {
      setMasksDoc(null);
      return undefined;
    }
    let cancelled = false;
    backend.api
      .getMasks(backend.project.id)
      .then((res) => {
        if (!cancelled) setMasksDoc(res);
      })
      .catch(() => {
        if (!cancelled) setMasksDoc({ active: null, masks: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [modelReady, backend.project.id]);

  // Um refit renumerou os tópicos: o que foi digitado sob a numeração
  // anterior apontaria para tópicos alheios. Descarta e avisa, se havia
  // algo a descartar; a primeira visita só registra a numeração.
  const assinatura = snapshot ? assinaturaDosTopicos(snapshot.topics && snapshot.topics.topics) : null;
  useEffect(() => {
    if (assinatura == null || refineState.draftSig === assinatura) return;
    if (!refineState.draftSig) {
      update({ draftSig: assinatura });
      return;
    }
    const fundido = !!(snapshot.refine_state && snapshot.refine_state.fusion_applied);
    const { patch, descartou } = descartarRascunhosDeTopico(refineState, fundido);
    update({ ...patch, draftSig: assinatura });
    if (descartou) setRascunhoDescartado(true);
  }, [assinatura]);

  const itinerario = useItinerario(backend, useEstatisticasDeSegmento(backend));
  const inicial = useModeloInicial(backend, modelReady);
  const sobre = <Trans t={t} i18nKey="refine.side.about" components={{ em: <em /> }} />;

  if (!modelReady) {
    // Idem ao painel de Resultados: ``pipelineRunning`` cobre tanto o
    // catch-up automático (etapa anterior foi reexecutada, o card de
    // Refinamento pulou pra cá com o stage ``model`` obsoleto) quanto um
    // disparo manual — a tela se atualiza sozinha assim que terminar.
    const context = backend.pipelineRunning
      ? t("refine.ctxUpdating")
      : t("refine.ctxWaiting");
    return (
      <div className="panel-main" style={{ padding: "28px 32px" }}>
        <StepHeader kicker={t("refine.kicker")} about={sobre} context={context} />
      </div>
    );
  }

  // Sem snapshot e sem erro também é carregando: no primeiro render o
  // efeito ainda não disparou a leitura e ``loading`` segue falso.
  if (loading || (!snapshot && !error)) {
    return <CascaDoRefino t={t} sobre={sobre} context={t("refine.ctxLoading")} aba={aba} setAba={setAba} />;
  }

  if (error) {
    return (
      <CascaDoRefino t={t} sobre={sobre} context={t("refine.ctxLoadFailed")} aba={aba} setAba={setAba}>
        <div style={errorStyle}>⚠ {error}</div>
      </CascaDoRefino>
    );
  }

  const { refine_state: rs, topics } = snapshot;
  const topicList = (topics && topics.topics) || [];
  const activeMask = (masksDoc && masksDoc.active) || null;
  const nRenomeados = topicList.filter((tp) => (rs.custom_labels || {})[tp.n]).length;

  // Marca de estado ao lado do nome de cada aba: ✓ operação aplicada,
  // • rascunho não gravado, e o número de marcados no modo exclusão. É o
  // que deixa ver, de qualquer aba, onde há trabalho pendente.
  const rascunhoDeTopicos = contarMudancas(rs.custom_labels, refineState.labels) > 0;
  const marcas = {
    topics: refineState.excludeMode
      ? String(selectedForExclusion.length)
      : rascunhoDeTopicos
        ? "•"
        : null,
    fusion: rs.fusion_applied
      ? "✓"
      : (refineState.fusionGroups || []).some((g) => g.topics.length)
        ? "•"
        : null,
    outliers: rs.outliers_reduced ? "✓" : null,
    masks: Object.keys(refineState.maskEdits || {}).length ? "•" : null,
  };

  // ---- handlers ---------------------------------------------------

  // Toda operação de refino pode renumerar os tópicos, e o backend
  // remapeia as chaves das máscaras junto — a cobertura muda, então o
  // conjunto é relido depois de cada uma.
  const refreshMasks = () =>
    backend.api
      .getMasks(backend.project.id)
      .then(setMasksDoc)
      .catch(() => undefined);

  const runAction = async (key, fn) => {
    setPending((p) => ({ ...p, [key]: true }));
    setCardError((e) => ({ ...e, [key]: null }));
    setCardSuccess((s) => ({ ...s, [key]: null }));
    try {
      const res = await fn();
      setSnapshot(res);
      refreshMasks();
      backend.refresh && backend.refresh();
      return res;
    } catch (e) {
      setCardError((errs) => ({ ...errs, [key]: e.message || String(e) }));
      throw e;
    } finally {
      setPending((p) => ({ ...p, [key]: false }));
    }
  };

  // Resposta de qualquer rota de máscara: o conjunto atualizado mais o
  // snapshot de refino, porque trocar de máscara reescreve os rótulos.
  const onMaskResponse = (res) => {
    if (res.masks) setMasksDoc(res.masks);
    if (res.refine) setSnapshot(res.refine);
    backend.refresh && backend.refresh();
  };

  // Renomeia os tópicos do modelo em vigor. Dict vazio devolve os nomes
  // automáticos do BERTopic — é o "redefinir" da aba de edição, e o
  // caminho do backend é o mesmo, então não há rota separada para ele.
  const runLabels = (labels) =>
    runAction("labels", async () => {
      const res = await backend.api.refineLabels(backend.project.id, labels);
      const n = Object.keys(labels).length;
      setCardSuccess((s) => ({
        ...s,
        labels: n === 0 ? t("refine.labelsRestored") : t("refine.labelsUpdated", { count: n }),
      }));
      update({ labels: {} });
      return res;
    });

  const runOutliers = () =>
    runAction("outliers", async () => {
      const res = await backend.api.refineOutliers(backend.project.id, refineState.outlierThreshold);
      const naoClassificados = (m) => (m?.n_documents ?? 0) - (m?.n_classified ?? 0);
      const realocados = Math.max(0, naoClassificados(topics) - naoClassificados(res.topics));
      setCardSuccess((s) => ({
        ...s,
        outliers: t("refine.outliersSuccess", { count: realocados, n: realocados.toLocaleString(localeUi()) }),
      }));
      update({ labels: {} });
      return res;
    });

  // Desfaz a redução: os documentos realocados voltam a não classificados.
  const runRestoreOutliers = () =>
    runAction("outliers", async () => {
      const res = await backend.api.refineOutliersRestore(backend.project.id);
      const depois = (res.topics?.topics || []).find((tp) => tp.n === -1)?.n_documents ?? 0;
      setCardSuccess((s) => ({ ...s, outliers: t("refine.outliers.restored", { count: depois }) }));
      update({ labels: {} });
      return res;
    });

  // A fusão leva os rótulos de tópico de todas as máscaras para o escopo
  // pré-fusão, e os tópicos fundidos nascem sem rótulo nelas. Nada se
  // perde (desfazer traz de volta), mas quem exibe a máscara vê os
  // resultados voltarem ao Original: por isso a frase, só quando alguma
  // máscara tem rótulo de tópico.
  const mascarasComTopicos = ((masksDoc && masksDoc.masks) || [])
    .filter((m) => m.coverage && m.coverage.topics > 0)
    .map((m) => m.name);
  const avisoDeMascaras = mascarasComTopicos.length
    ? t("refine.fusion.masksMigrate", {
        count: mascarasComTopicos.length,
        names: mascarasComTopicos.join(", "),
      })
    : "";

  // ``corte`` é ``{distancia_corte}`` ou ``{n_topicos}``, o que a aba
  // Fusão montou a partir do último campo mexido. Os rótulos pré-fusão
  // não vão junto: a fusão guarda os que estiverem em vigor. Pelo
  // dendrograma, só confirma quando há máscara a avisar.
  const runFusion = async (corte, depois) => {
    if (avisoDeMascaras) {
      const ok = await dialogs.confirm({
        title: t("refine.fusion.confirmTitle", { before: topicList.length, after: depois ?? "?" }),
        message: avisoDeMascaras,
        okLabel: t("refine.fusionManual.confirmOk"),
      });
      if (!ok) return undefined;
    }
    return runAction("fusion", async () => {
      const beforeCount = topicList.length;
      const res = await backend.api.refineFusion(backend.project.id, corte);
      const afterCount = (res.topics?.topics || []).length;
      setCardSuccess((s) => ({
        ...s,
        fusion: t("refine.fusionSuccess", { before: beforeCount, after: afterCount }),
      }));
      update({ labels: {}, preFusionLabels: {} });
      return res;
    });
  };

  // Fusão por seleção: só os grupos com dois tópicos ou mais vão ao
  // servidor, e aplicar pede confirmação, porque fusão acontece uma vez.
  const runFusionManual = async (resumo) => {
    const grupos = resumo.aplicaveis.map((g) => ({ topics: g.topics, label: (g.label || "").trim() }));
    if (!grupos.length) return undefined;
    const ok = await dialogs.confirm({
      title: t("refine.fusionManual.confirmTitle", { count: grupos.length }),
      message: [
        t("refine.fusionManual.confirmMessage", {
          before: resumo.antes,
          after: resumo.depois,
          groups: grupos.map((g) => g.topics.map(numeroDeExibicao).join("+")).join(" · "),
        }),
        avisoDeMascaras,
      ]
        .filter(Boolean)
        .join(" "),
      okLabel: t("refine.fusionManual.confirmOk"),
    });
    if (!ok) return undefined;
    return runAction("fusion", async () => {
      const res = await backend.api.refineFusionManual(backend.project.id, { groups: grupos });
      setCardSuccess((s) => ({
        ...s,
        fusion: t("refine.fusionSuccess", { before: resumo.antes, after: (res.topics?.topics || []).length }),
      }));
      update({ labels: {}, preFusionLabels: {}, fusionGroups: [], fusionActiveGroup: 0 });
      return res;
    });
  };

  // Desfazer a fusão refita e leva junto o que veio depois dela, então a
  // confirmação avisa quando pode haver algo a desfazer: redução de
  // outliers depois da fusão ou alguma exclusão (o estado não diz de
  // qual lado da fusão ela ficou).
  const runRestoreFusion = async () => {
    const depois =
      (rs.outliers_reduced && !rs.outliers_reduced_before_fusion) || (rs.excluded_labels || []).length > 0;
    const ok = await dialogs.confirm({
      title: t("refine.restoreFusionTitle"),
      message: depois
        ? `${t("refine.restoreFusionMessage")} ${t("refine.restoreFusionUndoesLater")}`
        : t("refine.restoreFusionMessage"),
      okLabel: t("refine.restoreFusionOk"),
      variant: depois ? "danger" : undefined,
    });
    if (!ok) return undefined;
    return runAction("fusion", async () => {
      const res = await backend.api.refineFusionRestore(backend.project.id);
      setCardSuccess((s) => ({
        ...s,
        fusion: t("refine.restoreFusionSuccess", { count: (res.topics?.topics || []).length }),
      }));
      update({ labels: {}, preFusionLabels: {} });
      return res;
    });
  };

  // Renomeia os tópicos do modelo inicial depois que a fusão já rodou —
  // o efeito é só no dendrograma pré-fusão da Etapa 08. Grava sempre no
  // Original; a máscara exibida, se houver, é camada por cima.
  const runPreFusionLabels = (labels) =>
    runAction("preFusion", async () => {
      const filtered = cleanLabels(labels);
      const res = await backend.api.refineLabelsPreFusion(backend.project.id, filtered);
      const n = Object.keys(filtered).length;
      setCardSuccess((s) => ({
        ...s,
        preFusion:
          n === 0
            ? t("refine.preFusionRestored")
            : t("refine.preFusionUpdated", { count: n }),
      }));
      update({ preFusionLabels: {} });
      return res;
    });

  // A exclusão refita o modelo e renumera os tópicos, então o rascunho
  // local de rótulos (indexado por id antigo) é descartado — o backend
  // já remapeou os rótulos aplicados e as chaves das máscaras.
  const runExclude = async () => {
    const alvos = selectedForExclusion
      .map(Number)
      .filter((n) => topicList.some((t) => t.n === n));
    if (!alvos.length) return;
    const docs = topicList
      .filter((tp) => alvos.includes(tp.n))
      .reduce((s, tp) => s + (tp.n_documents || 0), 0);
    const ok = await dialogs.confirm({
      title: t("refine.excludeConfirmTitle", { count: alvos.length }),
      message: t("refine.excludeConfirmMessage", {
        count: alvos.length,
        ids: alvos.map(numeroDeExibicao).join(", "),
        docs: docs.toLocaleString(localeUi()),
      }),
      okLabel: t("refine.excludeConfirmOk"),
      variant: "danger",
    });
    if (!ok) return;
    return runAction("exclude", async () => {
      const res = await backend.api.refineExclude(backend.project.id, alvos);
      setCardSuccess((s) => ({
        ...s,
        exclude: t("refine.excludeSuccess", { count: alvos.length, remaining: (res.topics?.topics || []).length }),
      }));
      update({ labels: {}, excludeSelection: [], excludeMode: false });
      return res;
    });
  };

  const runRestoreExcluded = () =>
    runAction("exclude", async () => {
      const res = await backend.api.refineExcludeRestore(backend.project.id);
      setCardSuccess((s) => ({
        ...s,
        exclude: t("refine.restoreSuccess", { count: (res.topics?.topics || []).length }),
      }));
      update({ labels: {}, excludeSelection: [] });
      return res;
    });

  const toggleExclusion = (topicN) =>
    update({
      excludeSelection:
        selectedForExclusion.indexOf(topicN) >= 0
          ? selectedForExclusion.filter((n) => n !== topicN)
          : [...selectedForExclusion, topicN],
    });

  return (
    <>
      <div className="panel-main panel-main--fixed">
        <StepHeader
          kicker={t("refine.kicker")} about={sobre}
          context={
            <HeaderStats
              items={[
                ...itensDoModelo(
                  { ...topics, n_topics: topicList.length },
                  t,
                  itinerario,
                  rs.fusion_applied ? inicial?.n_topics ?? ((rs.pre_fusion_topics || []).length || null) : null,
                ),
                rs.excluded_labels?.length > 0 && {
                  id: "excluded",
                  prio: 1,
                  node: (
                    <TextoB
                      k="modeling:refine.ctxExcluded"
                      v={{ count: rs.excluded_labels.length, n: rs.excluded_labels.length }}
                    />
                  ),
                  title: t("refine.ctxExcludedTip"),
                },
                rs.outliers_reduced && {
                  id: "outliers",
                  prio: 2,
                  node: t("refine.ctxOutliersReduced"),
                  title: t("refine.ctxOutliersReducedTip"),
                },
              ]}
            />
          }
        />
        <div className="step-body step-body--fill">
          <div className="r7-tabbar">
            {ABAS.map(([chave, rotulo]) => (
              <div
                key={chave}
                className={"r7-tab" + (aba === chave ? " active" : "")}
                onClick={() => setAba(chave)}
              >
                {t(rotulo)}
                {marcas[chave] && <span className="r7-tab-mark mono">{marcas[chave]}</span>}
              </div>
            ))}
          </div>
          <div className="refine-tab-body">
            {rascunhoDescartado && (
              <div className="status-note status-note--warn mono" style={{ marginBottom: 12 }}>
                ⚠ {t("refine.draftsDiscarded")}{" "}
                <button className="btn ghost" style={{ fontSize: 11 }} onClick={() => setRascunhoDescartado(false)}>
                  {t("common:actions.close")}
                </button>
              </div>
            )}
            {aba === "topics" && (
              <TopicsTab
                dialogs={dialogs}
                rs={rs}
                topicList={topicList}
                refineState={refineState}
                update={update}
                pending={pending}
                cardError={cardError}
                cardSuccess={cardSuccess}
                onRunLabels={runLabels}
                selectedForExclusion={selectedForExclusion}
                onToggleExclusion={toggleExclusion}
                onSetSelection={(lista) => update({ excludeSelection: lista })}
                onExclude={runExclude}
                onRestoreExcluded={runRestoreExcluded}
              />
            )}
            {aba === "fusion" && (
              <FusionTab
                backend={backend}
                dialogs={dialogs}
                rs={rs}
                topicList={topicList}
                refineState={refineState}
                update={update}
                pending={pending}
                cardError={cardError}
                cardSuccess={cardSuccess}
                preFusionLabels={preFusionLabels}
                setPreFusionLabels={setPreFusionLabels}
                onRunFusion={runFusion}
                onRunFusionManual={runFusionManual}
                onRestoreFusion={runRestoreFusion}
                onRunPreFusionLabels={runPreFusionLabels}
                assinatura={assinatura}
              />
            )}
            {aba === "outliers" && (
              <OutliersTab
                backend={backend}
                rs={rs}
                topics={topics}
                refineState={refineState}
                update={update}
                pending={pending}
                cardError={cardError}
                cardSuccess={cardSuccess}
                onRun={runOutliers}
                onRestore={runRestoreOutliers}
              />
            )}
            {aba === "masks" && (
              <MasksTab
                backend={backend}
                dialogs={dialogs}
                rs={rs}
                topicList={topicList}
                refineState={refineState}
                update={update}
                pending={pending}
                masksDoc={masksDoc}
                onMaskResponse={onMaskResponse}
              />
            )}
          </div>
        </div>
      </div>

      <SideAid>
        <div className="side-block">
          <h4>{t("refine.side.title")}</h4>
          <Kv k={t("refine.side.kRenamed")} v={nRenomeados} title={t("refine.side.renamedHint")} />
          <Kv k={t("refine.side.kOutliers")} v={rs.outliers_reduced ? "✓" : "·"} />
          <Kv k={t("refine.side.kFusion")} v={rs.fusion_applied ? `✓ ${t("refine.side.applied")}` : "·"} />
          <Kv k={t("refine.side.kExcluded")} v={rs.excluded_labels?.length || 0} />
          {inicial && (rs.outliers_reduced || rs.fusion_applied || rs.excluded_labels?.length > 0) && (
            <KvGrupo titulo={t("refine.side.kBeforeAfter")} title={t("refine.side.beforeAfterHint")}>
              <Kv k={t("refine.side.kTopicsBeforeAfter")} v={`${inicial.n_topics} → ${topicList.length}`} />
              <Kv
                k={t("refine.side.kClassifiedBeforeAfter")}
                v={`${percentual(inicial.n_classified, inicial.n_documents)}% → ${percentual(topics?.n_classified ?? 0, topics?.n_documents ?? 0)}%`}
              />
            </KvGrupo>
          )}
          <Kv k={t("refine.side.kMask")} v={activeMask || t("refine.masks.original")} />
        </div>
        <RefineHistory journal={rs.journal} />
      </SideAid>
    </>
  );
}

export { StepRefine };
