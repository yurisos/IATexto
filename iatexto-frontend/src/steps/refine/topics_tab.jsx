// refine/topics_tab.jsx — aba "Tópicos" da Etapa 07
//
// Aqui se edita o MODELO: os rótulos do Original e a exclusão de
// tópicos, que refita. É o oposto da aba Máscaras, que só troca o que se
// lê. A separação é por efeito, não por assunto — as duas mexem em
// rótulos de tópico, e era justamente isso que confundia quando as duas
// moravam na mesma tela.
//
// A aba grava sempre no Original, com ou sem máscara exibida: máscara só
// se edita na aba Máscaras. Os campos
// mostram os rótulos escritos à mão do modelo (``rs.custom_labels``) com o
// rascunho ``refineState.labels`` por cima, e a gravação leva o conjunto
// inteiro, porque o backend substitui em vez de mesclar.
//
// Renomear e excluir disputavam a mesma linha. A exclusão é uma vista,
// escolhida nos cards ao lado do título: nela os campos travam e a linha
// inteira alterna a marca; voltar a "Rótulos" desfaz a seleção.

import React from "react";
import { useTranslation } from "react-i18next";

import { SectionSwitch } from "../../orchestration/primitives.jsx";
import { localeUi } from "../../i18n/index.js";
import { BotaoIcone, LabelGrid, RefinePane, cleanLabels, edicaoPendente } from "./shared.jsx";

// Quantos campos do rascunho diferem do gravado. Apagar um campo que já
// estava vazio não conta.
function contarMudancas(gravado, rascunho) {
  return Object.entries(rascunho || {}).filter(
    ([n, v]) => (v || "").trim() !== ((gravado || {})[n] || "").trim(),
  ).length;
}

// "n excluídos · restaurar": o desfazer mora no relato, junto do fato. Sem
// restauração possível, o link some e o motivo vai para o tooltip.
function Excluidos({ rs, disabled, onRestore }) {
  const { t } = useTranslation("modeling");
  const excluidos = rs.excluded_labels || [];
  if (!excluidos.length) return null;
  const titulo = [excluidos.join("\n"), !rs.can_restore_excluded && t("refine.restoreUnavailable")]
    .filter(Boolean)
    .join("\n\n");
  return (
    <span title={titulo}>
      {t("refine.topics.excludedCount", { count: excluidos.length })}
      {rs.can_restore_excluded && (
        <>
          {" · "}
          <button type="button" className="link-acao" onClick={onRestore} disabled={disabled}>
            {t("refine.topics.restoreLink")}
          </button>
        </>
      )}
    </span>
  );
}

// Aba inteira: a grade de rótulos do Original e a vista de exclusão.
function TopicsTab({
  dialogs,
  rs,
  topicList,
  refineState,
  update,
  pending,
  cardError,
  cardSuccess,
  onRunLabels,
  selectedForExclusion,
  onToggleExclusion,
  onSetSelection,
  onExclude,
  onRestoreExcluded,
}) {
  const { t } = useTranslation("modeling");
  const gravado = rs.custom_labels || {};
  const rascunho = refineState.labels || {};
  const valores = { ...gravado, ...rascunho };
  const mudancas = contarMudancas(gravado, rascunho);
  const excluindo = !!refineState.excludeMode;
  const desabilitado = pending.labels || pending.exclude;

  const setValor = (n, valor) => update({ labels: { ...rascunho, [n]: valor } });
  const aplicar = () => (mudancas ? onRunLabels(cleanLabels(valores)) : undefined);
  const descartar = () => update({ labels: {} });

  // Redefinir é gravar o conjunto vazio: o modelo volta aos nomes
  // automáticos do BERTopic.
  const redefinir = async () => {
    const ok = await dialogs.confirm({
      title: t("refine.topics.resetTitle"),
      message: t("refine.topics.resetModelMessage"),
      okLabel: t("refine.topics.resetOk"),
      variant: "danger",
    });
    if (!ok) return undefined;
    update({ labels: {} });
    return onRunLabels({});
  };

  const trocarVista = (vista) => {
    if (vista === "exclude") update({ excludeMode: true, excludeSelection: [] });
    else {
      onSetSelection([]);
      update({ excludeMode: false, excludeSelection: [] });
    }
  };

  const marcados = selectedForExclusion.filter((n) => topicList.some((tp) => tp.n === n));
  const docsMarcados = topicList
    .filter((tp) => marcados.includes(tp.n))
    .reduce((s, tp) => s + (tp.n_documents || 0), 0);

  const switcher = (
    <SectionSwitch
      value={excluindo ? "exclude" : "labels"}
      onChange={trocarVista}
      options={[
        ["labels", t("refine.topics.viewLabels")],
        ["exclude", t("refine.topics.viewExclude"), topicList.length < 2 || desabilitado],
      ]}
    />
  );

  const pendente = edicaoPendente({
    count: excluindo ? 0 : mudancas,
    busy: pending.labels,
    disabled: desabilitado,
    applyLabel: t("refine.applyLabels"),
    onApply: aplicar,
    onDiscard: descartar,
    t,
  });

  // O "n excluídos · restaurar" mora na vista de Exclusão, onde a operação
  // que ele desfaz acontece; Rótulos relata só as edições pendentes.
  const info = excluindo ? (
    <>
      {marcados.length
        ? t("refine.topics.marked", { count: marcados.length, docs: docsMarcados.toLocaleString(localeUi()) })
        : t("refine.topics.excludeHint")}
      {(rs.excluded_labels || []).length > 0 && " · "}
      <Excluidos rs={rs} disabled={desabilitado} onRestore={onRestoreExcluded} />
    </>
  ) : (
    pendente.info
  );

  const actions = excluindo ? (
    <button className="btn danger compact" onClick={onExclude} disabled={desabilitado || !marcados.length}>
      {pending.exclude ? `↻ ${t("refine.excluding")}` : t("refine.excludeBtn", { count: marcados.length })}
    </button>
  ) : (
    <>
      {pendente.acao}
      <BotaoIcone
        icone="restaurar"
        titulo={t("refine.topics.reset")}
        onClick={redefinir}
        disabled={desabilitado || !Object.keys(gravado).length}
      />
    </>
  );

  return (
    <RefinePane
      title={t("refine.topics.title")}
      help={{
        what: t("refine.help.topics.what"),
      }}
      switcher={switcher}
      info={info}
      actions={actions}
      success={cardSuccess.labels || cardSuccess.exclude}
      error={cardError.labels || cardError.exclude}
      draft={JSON.stringify([rascunho, excluindo, marcados])}
    >
      <LabelGrid
        topics={topicList}
        values={valores}
        onChange={setValor}
        onSubmit={aplicar}
        disabled={desabilitado}
        marcacao={excluindo ? { marcados, onToggle: onToggleExclusion } : null}
        sizes
      />
    </RefinePane>
  );
}

export { TopicsTab, contarMudancas };
