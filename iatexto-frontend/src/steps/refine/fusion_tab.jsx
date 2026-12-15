// refine/fusion_tab.jsx — aba "Fusão" da Etapa 07
//
// Operação one-shot com dois modos. **Pelo dendrograma** é um corte só,
// visto de dois lados: a distância e o número de tópicos que sobra ficam
// lado a lado e sincronizados, e clicar ou arrastar na árvore move o
// corte e atualiza os dois (``POST /refine/fusion``). **Por seleção** troca
// a árvore pela lista de tópicos (``refine/fusion_manual.jsx``,
// ``POST /refine/fusion/manual``). Nos dois, os grupos ficam numa coluna à
// direita, de largura fixa, com a cor final de cada um. Os dois dividem a mesma trava: fusão
// acontece uma vez.
//
// O pedido ao servidor segue o último campo que o usuário mexeu
// (``fusionDriver``): quem digitou 12 tópicos quer 12, mesmo que a
// distância equivalente caia num intervalo entre duas junções.
//
// Não há editor de rótulos antes de fundir: os rótulos em vigor na aba
// Tópicos são os que a fusão guarda como pré-fusão. Depois da fusão a aba
// vira o editor desses rótulos, os que o dendrograma pré-fusão da Etapa 08
// exibe. Grava sempre no Original, com ou sem máscara exibida: o escopo
// pré-fusão das máscaras se edita na aba Máscaras, e a máscara exibida é
// uma camada por cima.

import React from "react";
import { useTranslation } from "react-i18next";

import { SectionSwitch } from "../../orchestration/primitives.jsx";
import { TOPIC_PALETTE } from "../../orchestration/wizard_ui.jsx";
import { agrupar, distanciaMaxima, distanciaParaAlvo, folhasPorNo, gruposDoCorte } from "../../dendrograma_corte.js";
import { baixarDendrogramaDeCorte } from "../../exports/graficos_proprios.js";
import { imagemDoSvg } from "../../exports/imagem_svg.js";
import { FORMATOS_DE_DADOS, MenuDeDownload } from "../../exports/menu_de_download.jsx";
import i18n, { localeUi } from "../../i18n/index.js";
import { numeroDeExibicao } from "../../topicos.js";
import { Dendrogram } from "../../viz.jsx";
import { CabecalhoDosGrupos, FusionPicker, resumoDaFila } from "./fusion_manual.jsx";
import { BotaoIcone, LabelGrid, NumeroDuasCasas, PlayIcon, RefinePane, cleanLabels, edicaoPendente } from "./shared.jsx";

// O campo que conduz o corte. Estados gravados antes dos dois modos
// guardavam o critério em ``fusionMode``; eles continuam valendo.
function condutorDoCorte(refineState) {
  if (refineState.fusionDriver) return refineState.fusionDriver;
  return refineState.fusionMode === "n_topics" ? "n" : "distance";
}

// Dados do dendrograma do modelo atual, relidos a cada refit
// (``assinatura``). Só a escolha da fusão usa: depois dela a aba mostra a
// grade pré-fusão. ``arvore`` = "chd" pede a árvore das divisões da CHD; o
// backend devolve a de similaridade (UPGMA) quando ela não existe (``method`` diz qual veio).
function useDendrograma(backend, assinatura, arvore) {
  const [dados, setDados] = React.useState(null);
  const [erro, setErro] = React.useState(null);
  React.useEffect(() => {
    let cancelado = false;
    setDados(null);
    setErro(null);
    backend.api
      .getDendrogram(backend.project.id, arvore)
      .then((res) => !cancelado && setDados(res))
      .catch((e) => !cancelado && setErro(e.message || String(e)));
    return () => {
      cancelado = true;
    };
  }, [backend.project.id, assinatura, arvore]);
  return { dados, erro };
}

// Grupos da fila que não são ramos inteiros da árvore (``dados`` da CHD):
// com eles, a árvore da CHD deixa de representar os tópicos.
function gruposForaDeRamo(dados, grupos) {
  const ramos = new Set(
    folhasPorNo(dados).map((folhas) => folhas.map((i) => dados.leaves[i].n).sort((a, b) => a - b).join(",")),
  );
  return grupos.filter((g) => !ramos.has([...g.topics].sort((a, b) => a - b).join(",")));
}

// Nota de estado da fusão por seleção com a árvore da CHD: se a fila
// mantém ou não a árvore.
function NotaDaArvoreChd({ dados, resumo }) {
  const { t } = useTranslation("modeling");
  if (!resumo.aplicaveis.length) return null;
  const fora = gruposForaDeRamo(dados, resumo.aplicaveis);
  return (
    <span className={fora.length ? "fusion-summary-warn" : undefined}>
      {" · "}
      {fora.length
        ? t("refine.fusion.chdBreaks", { groups: fora.map((g) => `G${g.i + 1}`).join(", ") })
        : t("refine.fusion.chdKeeps")}
    </span>
  );
}

// Destino de cada tópico pré-fusão, para o fim da linha na grade de
// depois da fusão. O fundo leva a cor do tópico final na lista atual,
// então quem se fundiu no mesmo tópico sai com o destino no mesmo tom.
function destinosDaFusao(preFusao, topicList, t) {
  const posicao = Object.fromEntries(topicList.map((tp, i) => [tp.n, i]));
  return Object.fromEntries(
    preFusao.map((tp) => {
      const i = posicao[tp.merged_into];
      if (tp.merged_into == null || i == null) {
        return [tp.n, <span className="fusion-dest mono">{t("refine.fusionManual.noDestination")}</span>];
      }
      const cor = TOPIC_PALETTE[i % TOPIC_PALETTE.length];
      return [
        tp.n,
        <span className="fusion-dest mono">
          →{" "}
          <b style={{ background: `color-mix(in srgb, ${cor} 30%, transparent)` }}>
            {numeroDeExibicao(tp.merged_into)}
          </b>
        </span>,
      ];
    }),
  );
}

// Campo numérico com − e + dos lados: o nº de tópicos anda de um em um, e
// digitar direto continua valendo.
function Passo({ value, min, max, onChange, disabled }) {
  const limitar = (v) => Math.max(min, Math.min(max, v));
  return (
    <span className="fusion-step">
      <button type="button" disabled={disabled || value <= min} onClick={() => onChange(limitar(value - 1))}>
        −
      </button>
      <input
        type="number"
        className="input mono"
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => {
          const v = parseInt(e.target.value, 10);
          if (Number.isFinite(v)) onChange(limitar(v));
        }}
      />
      <button type="button" disabled={disabled || value >= max} onClick={() => onChange(limitar(value + 1))}>
        +
      </button>
    </span>
  );
}

// Resumo vivo da fila da seleção: quantos tópicos sobram, o maior tópico
// que um grupo vai formar e o que fica de fora.
function ResumoDaFila({ resumo }) {
  const { t } = useTranslation("modeling");
  return (
    <span className="fusion-summary">
      {t("refine.fusionManual.summary", { before: resumo.antes, after: resumo.depois })}
      {resumo.maior &&
        ` · ${t("refine.fusionManual.largest", {
          docs: resumo.maior.docs.toLocaleString(localeUi()),
          group: resumo.maior.grupo + 1,
        })}`}
      {resumo.pendentes.length > 0 && (
        <span className="fusion-summary-warn">
          {" · "}
          {t("refine.fusionManual.pending", {
            count: resumo.pendentes.length,
            groups: resumo.pendentes.map((i) => `G${i + 1}`).join(", "),
          })}
        </span>
      )}
      {resumo.aplicaveis.length > 0 && resumo.depois < 2 && (
        <span className="fusion-summary-warn">
          {" · "}
          {t("refine.fusionManual.tooFew")}
        </span>
      )}
    </span>
  );
}

// Os grupos que o corte forma, com a cor da junção na figura e o total de
// documentos: é o que o usuário confere antes de aplicar.
function GruposDoCorte({ grupos, tamanhos }) {
  const { t } = useTranslation("modeling");
  if (!grupos.length) return <div className="fusion-groups-empty mono">{t("refine.fusion.noGroups")}</div>;
  return (
    <ol className="fusion-groups mono">
      {grupos.map((g) => (
        <li key={g.id}>
          <span className="fusion-groups-swatch" style={{ background: TOPIC_PALETTE[g.posicao % TOPIC_PALETTE.length] }} />
          <span className="fusion-groups-topics">{g.topicos.map(numeroDeExibicao).join("+")}</span>
          <span className="fusion-groups-docs">
            {t("refine.docsShort", {
              count: g.topicos.reduce((s, n) => s + (tamanhos[n] || 0), 0),
              n: g.topicos.reduce((s, n) => s + (tamanhos[n] || 0), 0).toLocaleString(localeUi()),
            })}
          </span>
        </li>
      ))}
    </ol>
  );
}

// Antes da fusão: os dois modos nos cards ao lado de "Agrupar por", os
// campos do corte na própria barra (como o limiar de Outliers) e a árvore
// com os grupos ao lado.
function EscolhaDaFusao({ backend, topicList, refineState, update, pending, cardError, cardSuccess, onRunFusion, onRunFusionManual, assinatura, help }) {
  const { t } = useTranslation("modeling");
  const manual = refineState.fusionMode === "manual";
  const { dados, erro } = useDendrograma(backend, assinatura, refineState.fusionTree ?? "chd");
  // Árvore da CHD: o corte anda pelos degraus, um tópico a mais
  // por divisão desfeita, e só o nº de tópicos conduz.
  const chd = dados?.method === "chd";
  const temChd = dados?.arvore_chd_disponivel != null;
  const condutor = chd ? "n" : condutorDoCorte(refineState);
  const nFolhas = dados ? dados.leaves.length : topicList.length;
  // Teto da distância logo abaixo da última junção (passo 0,01): o corte
  // nunca funde tudo, sobram ao menos 2 tópicos.
  const maxDist = dados ? Math.max(0, (Math.ceil(distanciaMaxima(dados) * 100) - 1) / 100) : 2;
  const distancia = dados && condutor === "n"
    ? distanciaParaAlvo(dados, Math.max(2, Math.min(refineState.fusionNTopics, nFolhas)))
    : Math.min(refineState.fusionDistance, maxDist);
  const nResultante = dados ? agrupar(dados, distancia).n : null;
  const grupos = dados ? gruposDoCorte(dados, distancia) : [];
  const tamanhos = Object.fromEntries(topicList.map((tp) => [tp.n, tp.n_documents || 0]));
  const resumo = resumoDaFila(refineState.fusionGroups, topicList);
  const podeAplicar = manual
    ? resumo.aplicaveis.length > 0 && resumo.depois >= 2
    : nResultante != null && nResultante < nFolhas && nResultante >= 2;

  const setAlvo = (n) => update({ fusionNTopics: n, fusionDriver: "n" });
  const setDistancia = (d) =>
    chd
      ? setAlvo(Math.max(2, agrupar(dados, Math.max(0, Math.min(maxDist, d))).n))
      : update({ fusionDistance: Math.max(0, Math.min(maxDist, d)), fusionDriver: "distance" });

  const modos = (
    <>
      <SectionSwitch
        value={manual ? "manual" : "dendro"}
        onChange={(modo) => update({ fusionMode: modo })}
        options={[
          ["dendro", t("refine.fusion.viewDendro")],
          ["manual", t("refine.fusion.viewSelection")],
        ]}
      />
      {temChd && (
        <SectionSwitch
          value={chd ? "chd" : "similaridade"}
          onChange={(arvore) => update({ fusionTree: arvore })}
          options={[
            ["chd", t("refine.fusion.treeChd"), dados.arvore_chd_disponivel ? false : t("refine.fusion.treeChdUnavailable")],
            ["similaridade", t("refine.fusion.treeSimilarity")],
          ]}
        />
      )}
    </>
  );

  const campos = (
    <span className="fusion-fields">
      {!chd && (
        <label>
          {t("refine.fusion.distance")}
          <NumeroDuasCasas
            min={0}
            max={maxDist}
            value={distancia}
            disabled={!dados}
            onChange={setDistancia}
          />
        </label>
      )}
      <label>
        {t("refine.fusion.topicsAfter")}
        <Passo value={nResultante ?? nFolhas} min={2} max={nFolhas} onChange={setAlvo} disabled={!dados} />
      </label>
      {nResultante != null && <span>{t("refine.fusion.groups", { count: grupos.length })}</span>}
    </span>
  );

  const corte = condutor === "n" ? { n_topicos: refineState.fusionNTopics } : { distancia_corte: distancia };
  // O corte pela árvore da CHD aplica os grupos dele pela fusão por
  // seleção: são ramos inteiros, e a árvore continua valendo.
  const aplicarCorteChd = () =>
    onRunFusionManual({
      antes: nFolhas,
      depois: nResultante,
      aplicaveis: grupos.map((g) => ({ topics: g.topicos, label: "" })),
      maior: null,
      pendentes: [],
    });
  const aplicar = manual ? () => onRunFusionManual(resumo) : chd ? aplicarCorteChd : () => onRunFusion(corte, nResultante);

  return (
    <RefinePane
      title={t("refine.fusion.titleBefore")}
      help={help}
      acao={
        !manual && (!dados || dados.leaves?.length > 0) && (
          <MenuDeDownload
            size={13}
            aguardando={!dados}
            oQue={t("refine.fusion.titleBefore")}
            imagem={imagemDoSvg(i18n.t("exports:files.cutDendrogram"), ".refine-pane")}
            dados={{
              formatos: FORMATOS_DE_DADOS,
              variasTabelas: true,
              baixar: (formato) => baixarDendrogramaDeCorte(backend, { dados, distancia, nResultante }, formato),
            }}
          />
        )
      }
      switcher={modos}
      info={manual ? (
        <>
          <ResumoDaFila resumo={resumo} />
          {chd && <NotaDaArvoreChd dados={dados} resumo={resumo} />}
        </>
      ) : campos}
      actions={
        <button
          className="btn primary compact"
          onClick={aplicar}
          disabled={pending.fusion || !podeAplicar}
        >
          {pending.fusion ? `↻ ${t("refine.merging")}` : <><PlayIcon />{t("refine.applyFusion")}</>}
        </button>
      }
      success={cardSuccess.fusion}
      error={cardError.fusion || erro}
      draft={JSON.stringify([refineState.fusionMode, distancia, refineState.fusionGroups])}
    >
      {manual ? (
        <FusionPicker
          topicList={topicList}
          grupos={refineState.fusionGroups}
          ativo={refineState.fusionActiveGroup}
          onChange={update}
          disabled={pending.fusion}
          dendro={dados}
        />
      ) : (
        <div className="fusion-dendro-layout">
          <div className="fusion-dendro">
            <Dendrogram data={dados} availableTopics={topicList} cut={distancia} onCut={setDistancia} />
          </div>
          <aside className="fusion-dendro-side">
            <CabecalhoDosGrupos />
            <GruposDoCorte grupos={grupos} tamanhos={tamanhos} />
          </aside>
        </div>
      )}
    </RefinePane>
  );
}

// "56 → 13 tópicos · desfazer fusão": o desfazer mora no relato, junto do
// fato. Sem restauração possível, o link some.
function EstadoDaFusao({ rs, antes, depois, disabled, pending, onRestore }) {
  const { t } = useTranslation("modeling");
  return (
    <span>
      {t("refine.fusion.appliedInfo", { before: antes, after: depois })}
      {rs.fusion_manual && ` · ${t("refine.bySelection")}`}
      {" · "}
      {rs.can_restore_fusion ? (
        <button type="button" className="link-acao" onClick={onRestore} disabled={disabled}>
          {pending ? `↻ ${t("refine.merging")}` : t("refine.fusion.undoLink")}
        </button>
      ) : (
        t("refine.fusion.cannotUndo")
      )}
    </span>
  );
}

// Depois da fusão: os rótulos do modelo anterior, com o destino de cada
// tópico, e o desfazer. Grava no Original com ou sem máscara exibida.
function DepoisDaFusao({ dialogs, rs, topicList, pending, cardError, cardSuccess, preFusionLabels, setPreFusionLabels, onRestoreFusion, onRunPreFusionLabels, help }) {
  const { t } = useTranslation("modeling");
  const preFusao = rs.pre_fusion_topics || [];
  const destinos = destinosDaFusao(preFusao, topicList, t);
  const mudancas = Object.keys(cleanLabels(preFusionLabels)).length;
  const ocupado = pending.fusion || pending.preFusion;

  const redefinir = async () => {
    const ok = await dialogs.confirm({
      title: t("refine.fusion.resetTitle"),
      message: t("refine.fusion.resetMessage"),
      okLabel: t("refine.topics.resetOk"),
      variant: "danger",
    });
    if (!ok) return;
    setPreFusionLabels({});
    onRunPreFusionLabels({});
  };

  const pendente = edicaoPendente({
    count: mudancas,
    busy: pending.preFusion,
    disabled: ocupado,
    applyLabel: t("refine.applyLabels"),
    onApply: () => onRunPreFusionLabels(preFusionLabels),
    onDiscard: () => setPreFusionLabels({}),
    t,
  });

  const info = (
    <>
      <EstadoDaFusao
        rs={rs}
        antes={preFusao.length}
        depois={topicList.length}
        disabled={ocupado}
        pending={pending.fusion}
        onRestore={onRestoreFusion}
      />
      {pendente.info && " · "}
      {pendente.info}
    </>
  );

  const actions = (
    <>
      {pendente.acao}
      <BotaoIcone icone="restaurar" titulo={t("refine.fusion.restoreLabels")} onClick={redefinir} disabled={ocupado} />
    </>
  );

  return (
    <RefinePane
      title={t("refine.fusion.titleAfter")}
      help={help}
      info={info}
      actions={actions}
      success={cardSuccess.fusion || cardSuccess.preFusion}
      error={cardError.fusion || cardError.preFusion}
      draft={JSON.stringify(preFusionLabels)}
    >
      {preFusao.length > 0 && (
        <LabelGrid
          topics={preFusao}
          values={preFusionLabels}
          onChange={(n, v) => setPreFusionLabels((p) => ({ ...p, [n]: v }))}
          onSubmit={() => onRunPreFusionLabels(preFusionLabels)}
          disabled={ocupado}
          trailing={destinos}
          legenda={t("refine.fusion.legend")}
        />
      )}
    </RefinePane>
  );
}

// A aba nos dois estados: escolher a fusão antes, editar os rótulos do
// modelo anterior depois.
function FusionTab(props) {
  const { t } = useTranslation("modeling");
  const help = {
    what: t("refine.help.fusion.what"),
  };
  return props.rs.fusion_applied ? <DepoisDaFusao {...props} help={help} /> : <EscolhaDaFusao {...props} help={help} />;
}

export { FusionTab, condutorDoCorte };
