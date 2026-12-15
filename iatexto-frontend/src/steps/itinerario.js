import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { localeUi } from "../i18n/index.js";

// Itinerário dos documentos para a dica do total de documentos no
// cabeçalho das etapas: textos → documentos → válidos → classificados,
// cada passo só quando a etapa que o produz já rodou. É o que explica um
// total mudar de uma etapa para outra (vazios descartados pelo stage
// ``vectorize``, que roda com a Etapa 04 da tela; outliers na 06).

// Stage com artefatos em disco: concluído ou defasado (rodou, mas a
// configuração mudou depois). Para o cabeçalho, os dois têm números.
export function stageRodou(backend, stage) {
  const status = backend?.project?.backend || {};
  return (status.completedStages || []).includes(stage) || (status.staleStages || []).includes(stage);
}

const ORDEM_DOS_STAGES = ["load", "segment", "preprocess", "vectorize", "embed", "model"];

// Execução em andamento que refaz o stage dado: ele mesmo, um anterior
// (que o invalida) ou o pipeline inteiro. Um stage posterior não toca
// nos artefatos dele, que seguem legíveis durante o run.
export function execucaoRefaz(backend, stage) {
  const alvo = backend?.pipelineRunning;
  if (!alvo) return false;
  const i = ORDEM_DOS_STAGES.indexOf(alvo);
  return i < 0 || i <= ORDEM_DOS_STAGES.indexOf(stage);
}

// Contagens da segmentação (``/results/segment/stats``), relidas a cada
// stage que termina: o ``vectorize`` grava os documentos descartados.
export function useEstatisticasDeSegmento(backend) {
  const [stats, setStats] = useState(null);
  const status = backend?.project?.backend || {};
  const segmentDone = stageRodou(backend, "segment");
  const marca = [...(status.completedStages || []), "|", ...(status.staleStages || [])].join();
  const jobId = backend?.project?.id;
  useEffect(() => {
    if (!segmentDone || !jobId) {
      setStats(null);
      return undefined;
    }
    let cancelled = false;
    backend.api
      .getSegmentStats(jobId)
      .then((res) => { if (!cancelled) setStats(res); })
      .catch(() => { if (!cancelled) setStats(null); });
    return () => { cancelled = true; };
  }, [segmentDone, marca, jobId]);
  return stats;
}

// Monta o texto do itinerário. ``classificados`` pode vir de fora (a
// Etapa 06 mostra o modelo antes do refino, não o vivo).
export function useItinerario(backend, segStats, { classificados } = {}) {
  const { t } = useTranslation("common");
  const status = backend?.project?.backend || {};
  const fmt = (n) => n.toLocaleString(localeUi());
  const validos = stageRodou(backend, "vectorize") && segStats
    ? segStats.n_segmentos - (segStats.n_segmentos_excluidos || 0)
    : status.topicStats?.n_documents ?? null;
  const nClass = classificados ?? status.topicStats?.n_classified ?? null;
  const passos = [
    status.nTextos != null && t("stepHeader.itTexts", { n: fmt(status.nTextos) }),
    segStats && t("stepHeader.itDocuments", { n: fmt(segStats.n_segmentos) }),
    validos != null && t("stepHeader.itValid", { n: fmt(validos) }),
    nClass != null && t("stepHeader.itClassified", { n: fmt(nClass) }),
  ].filter(Boolean);
  return passos.length > 1 ? passos.join(" → ") : undefined;
}
