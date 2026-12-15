// refine/history.jsx — o diário de refino no painel lateral da Etapa 07
//
// Exclusão, fusão e redução de outliers podem acontecer em qualquer
// ordem, e a ordem muda o resultado: outliers realocados antes da fusão
// entram nos tópicos que vão ser fundidos, depois dela não. Cada aba só
// sabe da própria operação, e o bloco de estado ao lado diz O QUE foi
// feito, não EM QUE ORDEM. Esta lista responde à segunda pergunta.
//
// A fonte é o ``refine_journal.json`` que o backend já gravava para o
// replay do import, resumido em ``RefineState.journal``: toda resposta de
// refino o traz, então a lista se atualiza sem leitura própria.
//
// Rótulos e tópicos excluídos aparecem como contagem. Os números de
// tópico gravados na exclusão são os da época, e o refit renumera:
// "excluídos 3 e 7" leria como os tópicos 3 e 7 de hoje.

import { useTranslation } from "react-i18next";

import { localeUi } from "../../i18n/index.js";

const OPS_DE_ROTULO = new Set(["labels", "labels_pre_fusion"]);

// Junta gravações de rótulo seguidas numa linha só. Salvar rótulos é o
// gesto mais repetido da etapa, e dez linhas iguais entre duas operações
// estruturais esconderiam justamente a ordem que a lista existe para
// mostrar. A contagem que fica é a da ÚLTIMA gravação: cada uma substitui
// o conjunto inteiro, então é ela que está valendo.
function agruparDiario(entradas) {
  const saida = [];
  for (const entrada of entradas || []) {
    const anterior = saida[saida.length - 1];
    if (anterior && OPS_DE_ROTULO.has(entrada.op) && anterior.op === entrada.op) {
      saida[saida.length - 1] = { ...entrada, vezes: anterior.vezes + 1 };
    } else {
      saida.push({ ...entrada, vezes: 1 });
    }
  }
  return saida;
}

// O número de um parâmetro no formato do idioma da interface.
function numero(valor, casas) {
  return Number(valor).toLocaleString(localeUi(), {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}

// A frase de uma entrada. Operação desconhecida (diário de uma versão
// mais nova) aparece pelo nome cru, que é melhor do que sumir da ordem.
function descrever(t, e) {
  switch (e.op) {
    case "outliers":
      return e.min_similarity == null
        ? t("refine.history.outliers")
        : t("refine.history.outliersAt", { value: numero(e.min_similarity, 2) });
    case "restore_outliers":
      return t("refine.history.restoreOutliers");
    case "fusion":
      if (e.n_topics != null) return t("refine.history.fusionTarget", { count: e.n_topics });
      if (e.distance != null) return t("refine.history.fusionCut", { value: numero(e.distance, 2) });
      return t("refine.history.fusion");
    case "fusion_manual":
      return t("refine.history.fusionManual", { count: e.count ?? 0 });
    case "restore_fusion":
      return t("refine.history.restoreFusion");
    case "exclude":
      return t("refine.history.exclude", { count: e.count || 0 });
    case "restore_excluded":
      return t("refine.history.restoreExcluded");
    case "labels":
      return e.count ? t("refine.history.labels", { count: e.count }) : t("refine.history.labelsReset");
    case "labels_pre_fusion":
      return e.count
        ? t("refine.history.labelsPreFusion", { count: e.count })
        : t("refine.history.labelsPreFusionReset");
    default:
      return e.op;
  }
}

// O bloco do painel lateral. Sem nenhuma operação, diz isso numa linha
// em vez de sumir: o bloco vazio também é informação, a de que o modelo
// em uso é o inicial.
function RefineHistory({ journal }) {
  const { t } = useTranslation("modeling");
  const linhas = agruparDiario(journal);
  return (
    <div className="side-block">
      <h4>{t("refine.history.title")}</h4>
      {linhas.length === 0 ? (
        <div className="refine-history-empty">{t("refine.history.empty")}</div>
      ) : (
        <ol className="refine-history">
          {linhas.map((e, i) => (
            <li key={`${e.at}-${i}`} className={OPS_DE_ROTULO.has(e.op) ? "minor" : undefined}>
              {descrever(t, e)}
              {e.vezes > 1 && <span className="refine-history-times"> ×{e.vezes}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export { RefineHistory, agruparDiario };
