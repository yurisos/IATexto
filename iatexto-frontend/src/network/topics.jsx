// topics.jsx — redes enriquecidas de tópicos (vis.js).
//
// Cada rede tem três tipos de nó — tópico (dot, box ou nuvem de
// palavras), palavra (box) e metadado (box). Física configurável, hover,
// clique (modal de textos) e duplo clique (card de detalhe). As redes são
// criadas pelo "+" e mostradas em cards numerados.

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { localeUi } from "../i18n/index.js";
import { comEmoji } from "../fonte_emoji.js";
import { useMetadataLabel } from "../metadata_mask.jsx";
import { useVocabularyLabel } from "../vocabulary_mask.jsx";
import { CampoSlider, ConfigTrigger, PanelSection, SeletorDeVariaveis, SliderField, useCategoriasDasVariaveis } from "../orchestration/primitives.jsx";
import { indiceDeTopicos, mapaDeCoresDeTopico, numeroDeExibicao } from "../topicos.js";
import {
  EdgeInfoPanel,
  EnrichedNodeInfoPanel,
  buildEdgeTooltip,
  buildEnrichedTopicNodeTooltip,
} from "./cards.jsx";
import {
  CONTRASTE_LIGACOES_PADRAO, COR_ARESTA_TOPICO_METADADO, COR_ARESTA_TOPICO_TOPICO, TRACO_ARESTA_TOPICO_METADADO,
  cinzaDaLigacao, clarearCor, corDaLigacao, escurecerCor, estiloDaPonte,
} from "./colors.js";
import { notaDeConexao } from "./conexao.js";
import { BlocoDeComunidades, ComAutomatico, NETWORK_CONFIG_WIDTH_3COL, NetworkConfigPopover, NetworkConfigPrompt } from "./config_popover.jsx";
import { FAIXAS_REDE_TOPICOS, PARES_REDE_TOPICOS, apertarConfigDaRede } from "./limites.js";
import { chaveSemAparencia, useAparencia, useAplicarAparencia } from "./aparencia.js";
import { PADROES_ANTIGOS_DOS_TOPICOS, automaticosDosTopicos, comAutomaticos, escalaDaMolaDosTopicos, semPadroesAntigos } from "./automaticos.js";
import { BotaoDeCanto, LateralMenu, larguraDoCanto, useLarguraDoMenu, useMenusLaterais, useNetworkEscape } from "./chrome.jsx";
import { describeExportSize, exportNetworkPng } from "./export.js";
import {
  FilterPanel,
  categoriasDeLigacao,
  comunidadesDaRede,
  criarRecorte,
  tiposDeLigacao,
  useNetworkFilters,
} from "./filters.jsx";
import { useRotulosDeComunidade } from "./communities.js";
import { createHighlighter } from "./highlight.js";
import { conectarCliques } from "./interaction.js";
import { ajustarAoDesenhado, criarVoltaDaVista, enquadrarSelecao, marcarSelecao } from "./gestos.js";
import { guardarVista } from "./view_guard.js";
import {
  MetadataTextsModal,
  TopicPairModal,
  TopicTextsModal,
  WordTextsModal,
} from "./modals.jsx";
import { MenuDaRede, nomeDeArquivo, useExportDaRede } from "./panels.jsx";
import { fracaoComSinal, LAYOUT_INICIAL, PHYSICS_DEFAULTS, SettingsPanel, useFisicaDaRede, useNetworkPhysics } from "./physics.jsx";
import { useLayoutsDaRede } from "./layout_store.js";
import { caixaDaNuvem, carregarNuvensDosNos, renderizadorDeNuvem } from "./node_cloud.js";
import {
  aplicarPosicoes,
  conectarMemoriaDePosicoes,
  impressaoDaRede,
  lerLayout,
  restaurarCamera,
} from "./positions.js";
import { CardsDeRedes, dicaDaRedeDeTopicos, useExcluirRede } from "./redes_cards.jsx";
import { ativarRede, atualizarRede, criarRede, escoposDaRede, excluirRede, montarRecente, redeAtiva } from "./redes_estado.js";
import { OPACIDADE_DA_CAIXA, estiloDaCaixa } from "./node_style.js";
import {
  EDGE_WIDTH_OTHER_DEFAULT,
  EDGE_WIDTH_SLIDER,
  EDGE_WIDTH_STEP,
  EDGE_WIDTH_TOPIC_DEFAULT,
  LABEL_VISIBILITY,
  NODE_SCALE_DEFAULT,
  NODE_SCALE_SLIDER,
  escalaDaLargura,
  fracaoDoMaior,
  tamanhoNaFaixa,
} from "./scale.js";
import { VisDataSet, VisNetwork } from "./vis.js";
import { FAMILIA_ROTULO, FAMILIA_SANS } from "../fontes_do_app.js";

// Par padrão do tópico em nuvem. A escala vira o diâmetro da nuvem vezes
// 10 px (``caixaDaNuvem``), e o par próprio, separado do círculo, deixa a
// nuvem nascer pequena o bastante para não dominar a rede: 80 a 120 px no
// zoom 1, com o piso de leitura em 80. A mesma conta e os mesmos padrões
// estão na exportação do pacote (``api/internal/package.py``).
const ESCALA_DA_NUVEM_DO_TOPICO = { min_scale_topico_nuvem: 8, max_scale_topico_nuvem: 12 };

// Configuração padrão de uma rede de tópicos.
const TOPIC_NETWORK_CONFIG_DEFAULTS = {
  max_palavras_por_topico: 0,
  max_metadados_por_topico: 5,
  // Interruptor "Variáveis" desligado de início, como na AC, e as
  // categorias tiradas de variáveis marcadas.
  exibir_metadados: false,
  metadados_selecionados: null,
  categorias_excluidas: null,
  arvore_maxima: false,
  ligacoes_complementares: false,
  percentil_min_ligacoes: 0,
  percentil_min_complementares: 50,
  identificar_comunidades: true,
  metodo_comunidades: "louvain",
  resolucao: 1,
  eliminar_palavras_repetidas: false,
  min_count_topicos: 3,
  min_count_palavras: 3,
  min_count_metadados: 3,
  rotulo_do_topico: true,
  centralidade_pos_mst: true,
  manter_conectada: true,
  formato_topico: "dot",
  forma_nuvem_topico: "circulo",
  max_termos_nuvem_topico: 10,
  contraste_nuvem_topico: 0.4,
  // Vazios = automáticos (``automaticos.js``), também as larguras abaixo.
  contraste_ligacoes: null,
  min_scale_topic: NODE_SCALE_DEFAULT.min,
  max_scale_topic: NODE_SCALE_DEFAULT.max,
  label_scale_topic: 12,
  min_scale_topico_box: NODE_SCALE_DEFAULT.min,
  max_scale_topico_box: NODE_SCALE_DEFAULT.max,
  ...ESCALA_DA_NUVEM_DO_TOPICO,
  min_scale_word: NODE_SCALE_DEFAULT.min,
  max_scale_word: NODE_SCALE_DEFAULT.max,
  min_scale_metadata: NODE_SCALE_DEFAULT.min,
  max_scale_metadata: NODE_SCALE_DEFAULT.max,
  min_edge_tt: null,
  max_edge_tt: null,
  min_edge_tw: null,
  max_edge_tw: null,
  min_edge_tm: null,
  max_edge_tm: null,
};

// Campos que o botão "redefinir padrão" de cada seção repõe — só os da
// seção clicada, sem mexer no resto da configuração salva.
const CAMPOS_ESCALA_NO = ["min_scale_topic", "max_scale_topic", "min_scale_topico_box", "max_scale_topico_box", "min_scale_topico_nuvem", "max_scale_topico_nuvem", "min_scale_word", "max_scale_word", "min_scale_metadata", "max_scale_metadata"];
const CAMPOS_LARGURA_ARESTA = ["min_edge_tt", "max_edge_tt", "min_edge_tw", "max_edge_tw", "min_edge_tm", "max_edge_tm", "contraste_ligacoes"];

// Config da rede de tópicos completada com o padrão e dentro das faixas
// (``limites.js``): é o que o Aplicar grava e o que se lê do projeto.
function configDaRedeDeTopicos(cfg) {
  return apertarConfigDaRede(
    semPadroesAntigos({ ...TOPIC_NETWORK_CONFIG_DEFAULTS, ...cfg }, PADROES_ANTIGOS_DOS_TOPICOS),
    FAIXAS_REDE_TOPICOS,
    PARES_REDE_TOPICOS,
    TOPIC_NETWORK_CONFIG_DEFAULTS,
  );
}

// Par mín./máx. de um tipo de nó ou de aresta, sob o nome do tipo. Os
// dois trilhos ficam empilhados, e não lado a lado: numa das três
// colunas do menu sobra pouco mais de 200px, e um trilho dividindo isso
// com o rótulo e o número editável não teria carril que se arrastasse.
//
// ``automatico`` (``[mín, máx]``, opcional) marca as pontas que estão no
// valor automático (``ComAutomatico``).
function ParEscala({ titulo, min, max, onMinChange, onMaxChange, range, step = 1, float = false, labelSt, automatico = [false, false] }) {
  const { t } = useTranslation("network");
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ ...labelSt, fontWeight: 600, color: "var(--ink-2)", marginBottom: 2 }}>{titulo}</div>
      <ComAutomatico automatico={automatico[0]}>
        <SliderField label={t("form.min")} value={min} onChange={onMinChange} min={range.min} max={range.max} step={step} float={float} />
      </ComAutomatico>
      <ComAutomatico automatico={automatico[1]}>
        <SliderField label={t("form.max")} value={max} onChange={onMaxChange} min={range.min} max={range.max} step={step} float={float} />
      </ComAutomatico>
    </div>
  );
}

// Campos de configuração da rede de tópicos, dentro do popover comum.
//
// ``standalone``: no viewer exportado não há backend pra recalcular a
// rede — ``paramsDaRede`` abaixo é a fonte da verdade de quais campos
// de fato viajam pro backend (o resto — formato do nó, tamanhos de
// rótulo/escala, largura de aresta — é consumido só localmente pelo
// efeito que monta o dataset do vis.js, nunca sai daqui). Em
// standalone a coluna esquerda (dados/algoritmo) some inteira;
// ``rotulo_do_topico`` fica, porque o rótulo do nó é recomposto no
// cliente (ver ``rotuloDoNoDeTopico``) e o campo funciona sem backend.
//
// ``title`` é o título da rede nova ("Nova rede"). ``resumo`` (``{ nos,
// ligacoes }`` da rede na tela) dá os valores dos campos automáticos, que
// aparecem esmaecidos até o usuário escolher um.
function TopicNetworkConfigPanel({ open, anchorRef, config, onReload, onClose, metadataVariables = [], categorias = {}, standalone = false, title, resumo = null }) {
  const { t } = useTranslation("network");
  const [local, setLocal] = React.useState(() => configDaRedeDeTopicos(config));
  React.useEffect(() => { setLocal(configDaRedeDeTopicos(config)); }, [config]);
  const automaticos = automaticosDosTopicos(local, resumo);
  const valor = (k) => local[k] ?? automaticos[k];
  // Par de largura de um tipo de ligação, com as pontas no automático.
  const parDeLargura = (titulo, kMin, kMax) => (
    <ParEscala titulo={titulo} min={valor(kMin)} max={valor(kMax)}
      onMinChange={(v) => setLocal((f) => ({ ...f, [kMin]: v }))}
      onMaxChange={(v) => setLocal((f) => ({ ...f, [kMax]: v }))}
      range={EDGE_WIDTH_SLIDER} step={EDGE_WIDTH_STEP} float labelSt={labelSt}
      automatico={[local[kMin] == null, local[kMax] == null]} />
  );

  const setCheck = (k) => (e) => setLocal((f) => ({ ...f, [k]: e.target.checked }));
  const setVal = (k) => (e) => setLocal((f) => ({ ...f, [k]: e.target.value }));
  const setNum = (k) => (e) => setLocal((f) => ({ ...f, [k]: Number(e.target.value) }));
  // Config salva no localStorage (por projeto) pode vir de antes de um
  // ajuste de defaults — este botão repõe só os campos da seção clicada,
  // sem mexer no resto do que o usuário já configurou.
  const resetarPara = (campos) => setLocal((f) => {
    const next = { ...f };
    campos.forEach((k) => { next[k] = TOPIC_NETWORK_CONFIG_DEFAULTS[k]; });
    return next;
  });

  const labelSt = { fontSize: 11, color: "var(--ink-3)" };
  const checkSt = { display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ink-2)", cursor: "pointer", marginBottom: 8 };
  const inputSt = { width: "100%", boxSizing: "border-box", fontFamily: "var(--mono)", fontSize: 11, padding: "3px 5px", border: "1px solid var(--border,#ccc)", borderRadius: 3, background: "var(--surface)", color: "var(--ink)" };
  const resetLinkSt = { background: "none", border: "none", cursor: "pointer", color: "var(--ink-3)", fontSize: 10, padding: 0, textDecoration: "underline", textTransform: "none", letterSpacing: 0 };
  const secHead = { fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.05em", marginTop: 2, marginBottom: 4, paddingTop: 10, borderTop: "1px solid var(--line)" };

  // Uma linha da contagem mínima: nome do tipo à esquerda, o campo à
  // direita. Os três tipos em três linhas, e a lista de variáveis de
  // metadados logo abaixo herda a altura economizada.
  const linhaDeContagem = (titulo, kMin) => (
    <React.Fragment key={kMin}>
      <span style={{ ...labelSt, fontWeight: 600, color: "var(--ink-2)" }}>{titulo}</span>
      <input type="number" min={1} style={inputSt} value={local[kMin]} onChange={setNum(kMin)} />
    </React.Fragment>
  );

  // O cabeçalho de seção ganha borda e respiro em cima para separá-la da
  // anterior; no topo de uma coluna não há o que separar, e a borda solta
  // parece um corte no vazio.
  const secHeadTopo = { ...secHead, marginTop: 0, paddingTop: 0, borderTop: "none" };

  return (
    <NetworkConfigPopover open={open} anchorRef={anchorRef} width={NETWORK_CONFIG_WIDTH_3COL} title={title} onSubmit={() => onReload(configDaRedeDeTopicos(local))} onClose={onClose}>
      {/* Três colunas por CONCEITO: o QUE entra na rede, COMO ela é
          montada, e COMO é desenhada. A largura é fixa e as seções
          empilham dentro de cada coluna; subcolunas por seção fariam o
          balão passar dos mil pixels.

          Em standalone a coluna 1 some inteira (só campos de backend) e
          a 2 fica com o que dela é client-side — o formato e o corpo do
          rótulo do nó —, então o balão cai para duas colunas. */}
      <div style={{ display: "grid", gridTemplateColumns: standalone ? "repeat(2, minmax(0,1fr))" : "repeat(3, minmax(0,1fr))", gap: "0 18px" }}>

        {/* Coluna 1 — o que entra na rede. */}
        {!standalone && (
        <div>
          <CampoSlider titulo={t("topicsNet.wordsPerTopic")} labelSt={labelSt} value={local.max_palavras_por_topico} onChange={(v) => setLocal((f) => ({ ...f, max_palavras_por_topico: v }))} min={0} max={50} />

          <div style={secHead}>{t("topicsNet.minCountSection")}</div>
          <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: "3px 6px", alignItems: "center" }}>
            {linhaDeContagem(t("common:terms.topics"), "min_count_topicos")}
            {linhaDeContagem(t("common:terms.words"), "min_count_palavras")}
            {linhaDeContagem(t("common:terms.variables"), "min_count_metadados")}
          </div>

          <label style={{ ...checkSt, marginTop: 8 }}><input type="checkbox" checked={local.eliminar_palavras_repetidas} onChange={setCheck("eliminar_palavras_repetidas")} />{t("topicsNet.removeRepeatedWords")}</label>

          {metadataVariables.length > 0 && (
            <>
              <div style={secHead}>{t("topicsNet.metadataVariables")}</div>
              <label style={checkSt}><input type="checkbox" checked={Boolean(local.exibir_metadados)} onChange={setCheck("exibir_metadados")} />{t("common:terms.variables")}</label>
              {local.exibir_metadados && (
                <>
                  <CampoSlider titulo={t("topicsNet.metadataPerTopic")} labelSt={labelSt} value={local.max_metadados_por_topico} onChange={(v) => setLocal((f) => ({ ...f, max_metadados_por_topico: v }))} min={0} max={50} />
                  <SeletorDeVariaveis
                    variaveis={metadataVariables}
                    selecao={local.metadados_selecionados}
                    onChange={(selecao) => setLocal((f) => ({ ...f, metadados_selecionados: selecao }))}
                    rotulo={t("topicsNet.includeInNetwork")}
                    categorias={categorias}
                    excluidas={local.categorias_excluidas || []}
                    onExcluidasChange={(lista) => setLocal((f) => ({ ...f, categorias_excluidas: lista.length ? lista : null }))}
                  />
                </>
              )}
            </>
          )}
        </div>
        )}

        {/* Coluna 2 — como o grafo é montado (corte, árvore, comunidades)
            e como o nó do tópico se apresenta. O bloco do nó fica aqui, e
            não com as escalas: a coluna 3 é só faixa de mín./máx., e
            formato/rótulo são escolhas de outra natureza. */}
        <div>
          {!standalone && (
          <>
          <label style={checkSt}><input type="checkbox" checked={local.arvore_maxima} onChange={setCheck("arvore_maxima")} />{t("form.mst")}</label>

          <CampoSlider titulo={t("form.minEdgePercentile")} labelSt={labelSt} value={local.percentil_min_ligacoes} onChange={(v) => setLocal((f) => ({ ...f, percentil_min_ligacoes: v }))} min={0} max={100} />

          {local.arvore_maxima && (
            <label style={checkSt}><input type="checkbox" checked={local.ligacoes_complementares} onChange={setCheck("ligacoes_complementares")} />{t("form.complementaryEdges")}</label>
          )}
          {local.arvore_maxima && local.ligacoes_complementares && (
            <CampoSlider titulo={t("form.minComplementaryPercentile")} labelSt={labelSt} value={local.percentil_min_complementares} onChange={(v) => setLocal((f) => ({ ...f, percentil_min_complementares: v }))} min={0} max={100} />
          )}

          <label style={checkSt} title={t("form.keepConnectedHint")}><input type="checkbox" checked={!!local.manter_conectada} onChange={setCheck("manter_conectada")} />{t("form.keepConnected")}</label>

          <label style={{ ...checkSt, marginTop: 4 }} title={t("form.measuresOnDrawnNetworkHint")}>
            <input type="checkbox" checked={!!local.centralidade_pos_mst}
                   onChange={(e) => setLocal((f) => ({ ...f, centralidade_pos_mst: e.target.checked }))} />
            {t("form.measuresOnDrawnNetwork")}
          </label>

          <label style={checkSt}><input type="checkbox" checked={local.identificar_comunidades} onChange={setCheck("identificar_comunidades")} />{t("form.detectCommunities")}</label>
          {local.identificar_comunidades && (
            <div style={{ paddingLeft: 20 }}>
              <BlocoDeComunidades
                metodo={local.metodo_comunidades}
                resolucao={local.resolucao}
                onMetodo={(v) => setLocal((f) => ({ ...f, metodo_comunidades: v }))}
                onResolucao={(v) => setLocal((f) => ({ ...f, resolucao: v }))}
                inputSt={inputSt}
                labelSt={labelSt}
              />
            </div>
          )}
          </>
          )}

          <div style={standalone ? secHeadTopo : secHead}>{t("topicsNet.topicNode")}</div>
          <div style={{ marginBottom: 4, ...labelSt }}>{t("topicsNet.shape")}</div>
          <select style={{ ...inputSt, marginBottom: 8 }} value={local.formato_topico} onChange={setVal("formato_topico")}>
            <option value="dot">{t("form.shapeDot")}</option>
            <option value="box">{t("form.shapeBox")}</option>
            <option value="nuvem">{t("topicsNet.shapeCloud")}</option>
          </select>

          {/* No viewer exportado a nuvem do nó vem pronta, na forma e no
              teto da rede salva: os dois campos não teriam efeito. */}
          {local.formato_topico === "nuvem" && !standalone && (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: "6px", marginBottom: 8 }}>
              <div>
                <div style={labelSt}>{t("topicsNet.cloudShape")}</div>
                <select style={inputSt} value={local.forma_nuvem_topico} onChange={setVal("forma_nuvem_topico")}>
                  <option value="circulo">{t("topicsNet.cloudCircle")}</option>
                  <option value="retangulo">{t("topicsNet.cloudRect")}</option>
                </select>
              </div>
              <div>
                <div style={labelSt}>{t("topicsNet.cloudMaxTerms")}</div>
                <input type="number" min={5} max={30} style={inputSt} value={local.max_termos_nuvem_topico}
                  onChange={(e) => setLocal((f) => ({ ...f, max_termos_nuvem_topico: e.target.value }))} />
              </div>
              <div>
                <div style={labelSt}>{t("topicsNet.cloudContrast")}</div>
                <input type="number" min={0} max={1} step={0.05} style={inputSt} value={local.contraste_nuvem_topico}
                  onChange={(e) => setLocal((f) => ({ ...f, contraste_nuvem_topico: e.target.value }))} />
              </div>
            </div>
          )}

          {/* rotulo_do_topico viaja em ``paramsDaRede``, mas o desenho não
              depende disso: ``rotuloDoNoDeTopico`` recompõe o rótulo no
              cliente contra a lista viva de tópicos. Por isso o campo fica
              também em standalone, onde o backend ignora o parâmetro e o
              efeito local continua valendo. */}
          <label style={checkSt}><input type="checkbox" checked={local.rotulo_do_topico} onChange={setCheck("rotulo_do_topico")} />{t("topicsNet.topicNodeLabel")}</label>

          {local.formato_topico !== "box" && (
            <div style={{ marginBottom: 6 }}>
              <div style={labelSt}>{t("form.labelSize")}</div>
              <input type="number" min={6} max={100} style={inputSt} value={local.label_scale_topic} onChange={setNum("label_scale_topic")} />
            </div>
          )}
        </div>

        {/* Coluna 3 — só faixas de mín./máx. (client-side; ver ``paramsDaRede``). */}
        <div>
          <div style={{ ...secHeadTopo, display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6 }}>
            <span>{t("form.nodeScale")}</span>
            <button type="button" style={resetLinkSt} data-tab-skip onClick={() => resetarPara(CAMPOS_ESCALA_NO)} title={t("topicsNet.resetNodeScaleHint")}>{t("form.reset")}</button>
          </div>
          {/* No círculo a escala é o diâmetro e o rótulo tem tamanho fixo;
              na caixa o corpo acompanha o texto, então a escala É o corpo
              de letra — daí um par de campos por formato. A nuvem tem o
              seu, convertido em px (``caixaDaNuvem``). */}
          {local.formato_topico === "box" ? (
            <ParEscala titulo={t("topicsNet.topicBox")} min={local.min_scale_topico_box} max={local.max_scale_topico_box}
              onMinChange={(v) => setLocal((f) => ({ ...f, min_scale_topico_box: v }))}
              onMaxChange={(v) => setLocal((f) => ({ ...f, max_scale_topico_box: v }))}
              range={NODE_SCALE_SLIDER} labelSt={labelSt} />
          ) : local.formato_topico === "nuvem" ? (
            <ParEscala titulo={t("topicsNet.topicCloud")} min={local.min_scale_topico_nuvem} max={local.max_scale_topico_nuvem}
              onMinChange={(v) => setLocal((f) => ({ ...f, min_scale_topico_nuvem: v }))}
              onMaxChange={(v) => setLocal((f) => ({ ...f, max_scale_topico_nuvem: v }))}
              range={NODE_SCALE_SLIDER} labelSt={labelSt} />
          ) : (
            <ParEscala titulo={t("topicsNet.topicDot")} min={local.min_scale_topic} max={local.max_scale_topic}
              onMinChange={(v) => setLocal((f) => ({ ...f, min_scale_topic: v }))}
              onMaxChange={(v) => setLocal((f) => ({ ...f, max_scale_topic: v }))}
              range={NODE_SCALE_SLIDER} labelSt={labelSt} />
          )}
          <ParEscala titulo={t("common:terms.word")} min={local.min_scale_word} max={local.max_scale_word}
            onMinChange={(v) => setLocal((f) => ({ ...f, min_scale_word: v }))}
            onMaxChange={(v) => setLocal((f) => ({ ...f, max_scale_word: v }))}
            range={NODE_SCALE_SLIDER} labelSt={labelSt} />
          <ParEscala titulo={t("topicsNet.scaleMetadata")} min={local.min_scale_metadata} max={local.max_scale_metadata}
            onMinChange={(v) => setLocal((f) => ({ ...f, min_scale_metadata: v }))}
            onMaxChange={(v) => setLocal((f) => ({ ...f, max_scale_metadata: v }))}
            range={NODE_SCALE_SLIDER} labelSt={labelSt} />

          <div style={{ ...secHead, display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6 }}>
            <span>{t("form.edgeWidth")}</span>
            <button type="button" style={resetLinkSt} data-tab-skip onClick={() => resetarPara(CAMPOS_LARGURA_ARESTA)} title={t("topicsNet.resetEdgeWidthHint")}>{t("form.reset")}</button>
          </div>
          {parDeLargura(t("topicsNet.edgeTT"), "min_edge_tt", "max_edge_tt")}
          {parDeLargura(t("topicsNet.edgeTW"), "min_edge_tw", "max_edge_tw")}
          {parDeLargura(t("topicsNet.edgeTM"), "min_edge_tm", "max_edge_tm")}
          <ComAutomatico automatico={local.contraste_ligacoes == null}>
            <SliderField label={t("form.edgeContrast")} value={valor("contraste_ligacoes")}
              onChange={(v) => setLocal((f) => ({ ...f, contraste_ligacoes: v }))} min={0} max={1} step={0.05} float />
          </ComAutomatico>
        </div>
      </div>

    </NetworkConfigPopover>
  );
}

// Opacidade base de cada tipo de nó — fonte única usada na criação, ao
// restaurar do realce de vizinhança, ao alternar os filtros e ao sair do
// modo "esconder nós". Antes cada um desses caminhos tinha seu próprio
// valor e a aparência dependia de qual havia rodado por último.
//
// Palavra e metadado dividem a opacidade da caixa: o metadado ficava em
// 0,3 como hierarquia, mas o que se ganhava em hierarquia se perdia em
// legibilidade — e o asterisco em negrito já o distingue.
const NODE_OPACITY = { topic: 1, word: OPACIDADE_DA_CAIXA, metadata: OPACIDADE_DA_CAIXA };

// Rótulo do nó de tópico, recomposto aqui em vez de aceito do payload.
//
// O backend também o monta (``networks/topics.py``), e monta igual — mas
// ali ele congela o nome do tópico no instante em que a rede foi
// construída. Recompor contra a lista viva de tópicos é o que faz um
// rename na Etapa 07 aparecer no desenho, no card e na busca sem
// reconstruir a rede.
//
// Formato espelhado do backend: com ``rotulo_do_topico`` desligado o nó é
// só o número; ligado, número e palavras juntos por ".", cortados em
// quatro partes quando passam de cinco.
function rotuloDoNoDeTopico(node, topicosIndex, comRotulo) {
  const numero = String(numeroDeExibicao(node.topic_n));
  if (!comRotulo) return numero;
  const partes = [numero, ...String(topicosIndex.rotulo(node.topic_n)).split(" - ")];
  return partes.length > 5 ? partes.slice(0, 4).join(".") : partes.join(".");
}

// Contorno do tópico em caixa. O traço é o único elemento colorido do nó,
// então é nele que o mouse e a seleção respondem: mais grosso e mais
// escuro. O raio acompanha os cantos pequenos dos controles do app.
const CONTORNO = { espessura: 1.2, espessuraRealce: 2.5, realce: 0.25, raio: 4 };

// Respiro entre o rótulo e o contorno da caixa de tópico, em px.
const MARGEM_DA_CAIXA_DE_TOPICO = { top: 7, right: 9, bottom: 6, left: 9 };

// Forma, cor e fonte do nó de tópico, nos dois formatos que ele aceita.
// O círculo pinta a cor cheia e põe o rótulo por cima, com contorno branco.
// A caixa fica em fundo branco com o contorno na cor do tópico e o rótulo
// em preto.
function estiloDoNoDeTopico(formato, color, dotSize, fontSize) {
  if (formato === "box") {
    const realce = escurecerCor(color, CONTORNO.realce);
    return {
      shape: "box",
      margin: MARGEM_DA_CAIXA_DE_TOPICO,
      color: {
        background: "#ffffff",
        border: color,
        highlight: { background: "#ffffff", border: realce },
        hover: { background: "#ffffff", border: realce },
      },
      font: { color: "#000", face: comEmoji(FAMILIA_ROTULO), size: fontSize, strokeWidth: 0, align: "center", vadjust: 0 },
      shapeProperties: { borderDashes: false, borderRadius: CONTORNO.raio },
      borderWidth: CONTORNO.espessura, borderWidthSelected: CONTORNO.espessuraRealce,
      chosen: { node: (values, _id, selected, hovering) => { if (hovering || selected) values.borderWidth = CONTORNO.espessuraRealce; } },
    };
  }
  return {
    shape: "dot",
    size: dotSize,
    color: {
      background: color, border: color,
      highlight: { background: color, border: escurecerCor(color, CONTORNO.realce) },
      hover: { background: clarearCor(color, 0.3), border: clarearCor(color, 0.3) },
    },
    font: { color: "#000", face: comEmoji(FAMILIA_ROTULO), size: fontSize, strokeWidth: 3, strokeColor: "rgb(255, 255, 255)", align: "center", vadjust: 0 },
    borderWidth: 0, borderWidthSelected: 1,
  };
}

// Campos que só mudam o desenho (``aparencia.js``): tamanhos dos nós,
// larguras das ligações e contraste. Com o tópico em nuvem, os três do
// tópico saem da lista: a nuvem é desenhada sob medida e a caixa dela
// depende do tamanho, então mudá-los remonta a rede. O formato do tópico
// e os campos da nuvem, inclusive o par de tamanho dela, também remontam.
const CAMPOS_DO_TOPICO_EM_PONTO = ["min_scale_topic", "max_scale_topic", "label_scale_topic"];
const CAMPOS_DO_TAMANHO_DA_NUVEM = Object.keys(ESCALA_DA_NUVEM_DO_TOPICO);
const CAMPOS_DE_APARENCIA = [
  ...CAMPOS_DO_TOPICO_EM_PONTO,
  ...CAMPOS_ESCALA_NO.filter((c) => !CAMPOS_DO_TOPICO_EM_PONTO.includes(c) && !CAMPOS_DO_TAMANHO_DA_NUVEM.includes(c)),
  ...CAMPOS_LARGURA_ARESTA,
];
const CAMPOS_DE_APARENCIA_COM_NUVEM = CAMPOS_DE_APARENCIA.filter((c) => !CAMPOS_DO_TOPICO_EM_PONTO.includes(c));

// Escalas da rede lidas da configuração, cada uma com o seu valor de
// reserva: pares [mín, máx] de tamanho por tipo de nó e de largura por
// tipo de ligação.
function escalasDaRede(cfg) {
  return {
    topico: [cfg.min_scale_topic ?? 12, cfg.max_scale_topic ?? 50],
    rotuloDoTopico: cfg.label_scale_topic ?? 12,
    topicoEmCaixa: [cfg.min_scale_topico_box ?? 12, cfg.max_scale_topico_box ?? 26],
    topicoEmNuvem: [
      cfg.min_scale_topico_nuvem ?? ESCALA_DA_NUVEM_DO_TOPICO.min_scale_topico_nuvem,
      cfg.max_scale_topico_nuvem ?? ESCALA_DA_NUVEM_DO_TOPICO.max_scale_topico_nuvem,
    ],
    palavra: [cfg.min_scale_word ?? 8, cfg.max_scale_word ?? 22],
    metadado: [cfg.min_scale_metadata ?? 7, cfg.max_scale_metadata ?? 18],
    "topic-topic": [cfg.min_edge_tt ?? EDGE_WIDTH_TOPIC_DEFAULT.min, cfg.max_edge_tt ?? EDGE_WIDTH_TOPIC_DEFAULT.max],
    "topic-word": [cfg.min_edge_tw ?? EDGE_WIDTH_OTHER_DEFAULT.min, cfg.max_edge_tw ?? EDGE_WIDTH_OTHER_DEFAULT.max],
    "topic-metadata": [cfg.min_edge_tm ?? EDGE_WIDTH_OTHER_DEFAULT.min, cfg.max_edge_tm ?? EDGE_WIDTH_OTHER_DEFAULT.max],
  };
}

// Fração da maior contagem por tipo de nó (``scale.js``): o vis.js
// normalizaria ``value`` entre todos os nós juntos, o que comprimia
// palavras e metadados perto do mínimo. Calculando o tamanho aqui, cada
// par de controles manda na sua faixa.
function fracoesPorTipo(data) {
  const contagensDo = (tipo) => data.nodes.filter((n) => n.kind === tipo).map((n) => n.count || 0);
  return {
    topic: fracaoDoMaior(contagensDo("topic")),
    word: fracaoDoMaior(contagensDo("word")),
    metadata: fracaoDoMaior(contagensDo("metadata")),
  };
}

// Estilo de cada nó na configuração ``cfg``; o tópico em nuvem fica
// ``null``, porque o desenho dele nasce com a rede. Na caixa o corpo do
// tópico é o próprio texto: a escala vira corpo de letra, com faixa
// própria (a do círculo é diâmetro e levaria a rótulos de 50pt). O
// metadado tem cor fixa, para se distinguir da palavra no mesmo tipo de
// caixa e no mesmo tamanho de fonte; o negrito só vem no hover e na
// seleção, pelo vis.
function estilosDosNosDeTopicos(data, nodeColors, cfg) {
  const escalas = escalasDaRede(cfg);
  const formato = cfg.formato_topico ?? "dot";
  const fracao = fracoesPorTipo(data);
  return data.nodes.map((n, i) => {
    const cor = nodeColors[i];
    if (n.kind === "topic") {
      if (formato === "nuvem") return null;
      const t = fracao.topic(n.count);
      const fonte = formato === "box" ? Math.round(tamanhoNaFaixa(t, ...escalas.topicoEmCaixa)) : escalas.rotuloDoTopico;
      return {
        id: i,
        ...estiloDoNoDeTopico(formato, cor, tamanhoNaFaixa(t, ...escalas.topico), fonte),
        opacity: NODE_OPACITY.topic,
        scaling: { label: { ...LABEL_VISIBILITY } },
      };
    }
    const metadado = n.kind !== "word";
    const t = fracao[metadado ? "metadata" : "word"](n.count);
    const fonte = Math.round(tamanhoNaFaixa(t, ...(metadado ? escalas.metadado : escalas.palavra)));
    return {
      id: i,
      shape: "box",
      ...estiloDaCaixa(cor, metadado ? { color: "#555", size: fonte } : { size: fonte }),
      scaling: { label: { ...LABEL_VISIBILITY } },
    };
  });
}

// Cor de uma ligação no contraste pedido: cinza entre tópicos e entre
// tópico e metadado; na cor do tópico entre tópico e palavra.
function corDaLigacaoDeTopicos(data, e, nodeColors, contraste) {
  if (e.kind === "topic-topic") return cinzaDaLigacao(COR_ARESTA_TOPICO_TOPICO, contraste);
  if (e.kind === "topic-metadata") return cinzaDaLigacao(COR_ARESTA_TOPICO_METADADO, contraste);
  const topicIdx = data.nodes[e.source]?.kind === "topic" ? e.source : e.target;
  return corDaLigacao(nodeColors[topicIdx] || "#888", contraste);
}

// Peso que o desenho usa em cada ligação. Entre tópico e variável é o
// log do χ² bruto, numa régua comum a toda a rede: a ligação compara
// tópicos que chegam à mesma variável, e o log impede que um χ² muito
// grande (que cresce com o número de documentos) afine todas as outras.
// Só entram χ² significativos, acima de 1, e o log fica positivo.
function pesoDoDesenho(e) {
  if (e.kind === "topic-metadata" && Number(e.weight_raw) > 1) return Math.log(Number(e.weight_raw));
  return e.weight;
}

// Estilo de cada ligação na configuração ``cfg``. Espessura por tipo, na
// fração do maior peso do tipo (sem as pontes): o ``value`` do vis.js
// seria normalizado entre todos os tipos juntos, e o tipo de pesos maiores
// achatava os outros. Entre tópicos a régua tem sinal: a ponte negativa
// vai ao mínimo.
function estilosDasLigacoesDeTopicos(data, nodeColors, cfg) {
  const escalas = escalasDaRede(cfg);
  const ligacoes = data.edges.map((e) => ({ ...e, weight: pesoDoDesenho(e) }));
  const espessura = Object.fromEntries(["topic-topic", "topic-word", "topic-metadata"].map((tipo) => [
    tipo,
    escalaDaLargura(ligacoes.filter((e) => e.kind === tipo), ...escalas[tipo]),
  ]));
  return ligacoes.map((e, i) => {
    const cor = corDaLigacaoDeTopicos(data, e, nodeColors, cfg.contraste_ligacoes ?? CONTRASTE_LIGACOES_PADRAO);
    const largura = (espessura[e.kind] ?? espessura["topic-word"])(e.weight);
    return { id: i, width: largura, color: { color: cor, highlight: cor, hover: cor } };
  });
}

// Config do formulário no formato que o cliente da API espera. O desenho
// e as exportações mandam exatamente a mesma coisa — o arquivo baixado
// tem de descrever a rede que está na tela.
function paramsDaRede(cfg) {
  const nenhumaVariavel = !cfg.exibir_metadados || cfg.metadados_selecionados?.length === 0;
  return {
    maxPalavrasPorTopico: cfg.max_palavras_por_topico,
    maxMetadadosPorTopico: nenhumaVariavel ? 0 : cfg.max_metadados_por_topico,
    exibirMetadados: Boolean(cfg.exibir_metadados),
    categoriasExcluidas: cfg.exibir_metadados && cfg.categorias_excluidas?.length ? cfg.categorias_excluidas : null,
    arvorMaxima: cfg.arvore_maxima,
    ligacoesComplementares: cfg.ligacoes_complementares,
    percentilMinLigacoes: cfg.percentil_min_ligacoes,
    percentilMinComplementares: cfg.percentil_min_complementares,
    identificarComunidades: cfg.identificar_comunidades,
    metodoComunidades: cfg.metodo_comunidades,
    resolucao: cfg.resolucao,
    eliminarPalavrasRepetidas: cfg.eliminar_palavras_repetidas,
    minCountTopicos: cfg.min_count_topicos,
    minCountPalavras: cfg.min_count_palavras,
    minCountMetadados: cfg.min_count_metadados,
    rotulodoTopico: cfg.rotulo_do_topico,
    centralidadePosMst: cfg.centralidade_pos_mst,
    manterConectada: cfg.manter_conectada,
    metadadosSelecionados: cfg.metadados_selecionados?.length ? cfg.metadados_selecionados : null,
  };
}

// Rótulo do nó como aparece na tela — metadados levam o asterisco e
// passam pela máscara. ``rotular`` é opcional: sem ele, ou sem máscara
// ativa, o rótulo é o canônico. ``node.label`` continua íntegro — é ele
// que abre o modal de textos e que casa com o layout persistido.
function nodeDisplayLabel(node, topicosIndex, comRotulo, rotular, rotularTermo) {
  if (!node) return null;
  if (node.kind === "metadata") return `*${rotular ? rotular(node.label) : node.label}`;
  if (node.kind === "topic" && topicosIndex) {
    return rotuloDoNoDeTopico(node, topicosIndex, comRotulo);
  }
  return rotularTermo ? rotularTermo(node.label) : node.label;
}

// Caracteres do rótulo desenhado DENTRO da caixa do nó. O rótulo composto
// de metadado ("variável_categoria") já vem limitado do backend, mas duas
// vezes o teto ainda faz uma caixa que domina o desenho e empurra os
// vizinhos.
const MAX_CHARS_CAIXA = 28;
const CAUDA_CAIXA = 10;

// Corta preservando o fim do rótulo — é o fim que distingue duas
// categorias da mesma variável. Só o desenho é cortado: ``node.label``
// continua íntegro na busca, no tooltip, no card e no modal de textos.
function rotuloDaCaixa(texto) {
  if (texto.length <= MAX_CHARS_CAIXA) return texto;
  const cabeca = texto.slice(0, MAX_CHARS_CAIXA - 1 - CAUDA_CAIXA).trimEnd();
  return `${cabeca}…${texto.slice(-CAUDA_CAIXA)}`;
}

// Contraste de tamanho da nuvem do nó (``relative_scaling``), de 0 a 1.
// O campo aceita vírgula e pode chegar como texto, se o formulário foi
// aplicado antes de o campo perder o foco.
function contrasteDaNuvem(valor) {
  const n = parseFloat(String(valor ?? "").replace(",", "."));
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : TOPIC_NETWORK_CONFIG_DEFAULTS.contraste_nuvem_topico;
}

// Cor da ligação entre dois tópicos no contraste padrão, e a do balão dela.
const COR_TOPICO_TOPICO = COR_ARESTA_TOPICO_TOPICO;

// Rótulo escrito na ligação: o escore normalizado, o mesmo do hover. Sem
// ele (pacote antigo), o rótulo que veio do backend.
function rotuloDoEscore(valor, reserva) {
  if (valor == null) return reserva;
  return valor.toLocaleString(localeUi(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Cache em memória das redes buscadas, para a rede que volta a ser
// montada não ir ao backend. A chave junta o ``modelKey`` (que a Etapa 08
// compõe com a estrutura dos tópicos: fusão, exclusão e redução de
// outliers da Etapa 07 pedem rede nova), o id da rede e os parâmetros que
// vão ao backend. Mudar só a aparência não busca de novo.
const _topicNetCache = new Map();
const MAX_REDES_NO_CACHE = 8;

function guardarNoCache(chave, rede) {
  _topicNetCache.delete(chave);
  _topicNetCache.set(chave, rede);
  while (_topicNetCache.size > MAX_REDES_NO_CACHE) _topicNetCache.delete(_topicNetCache.keys().next().value);
}

// Uma rede de tópicos, com vista, física, filtros e nomes de comunidade
// próprios (``escoposDaRede("topicos", id)``). ``visivel`` falso a mantém
// montada e oculta.
// headerSlot: nó do cabeçalho da seção onde as contagens e as caixas de
// termos/metadados são desenhadas (à direita do título); só a rede
// visível desenha ali.
// ``onResumo`` recebe ``{ nos, ligacoes }`` da rede montada (os
// automáticos do formulário), ou null sem rede.
function TopicNetworkView({ backend, availableTopics, onSelect, modelKey, rede, visivel = true, headerSlot = null, onResumo }) {
  const { t } = useTranslation("network");
  // A máscara entra só no que se desenha e no que se lê nos tooltips;
  // ``node.label`` segue canônico, que é o que casa com o layout
  // persistido e com o modal de textos.
  const rotularMeta = useMetadataLabel();
  const rotularTermo = useVocabularyLabel();
  const containerRef = useRef(null);
  const networkRef = useRef(null);
  const visNodesRef = useRef(null);
  const aoAreaRef = useRef(null);
  const alternarRef = useRef(null);
  const sairRef = useRef(null);
  const selecaoRef = useRef([]);
  const voltaRef = useRef(null);
  const visEdgesRef = useRef(null);
  const highlightRef = useRef(null);
  const nodeColorsRef = useRef([]);
  const tamanhosDaFonteRef = useRef([]);

  const configJson = JSON.stringify(rede.config);
  const netConfig = React.useMemo(() => configDaRedeDeTopicos(rede.config), [configJson]);
  const camposDeAparencia = netConfig.formato_topico === "nuvem" ? CAMPOS_DE_APARENCIA_COM_NUVEM : CAMPOS_DE_APARENCIA;
  const chaveDaMontagem = chaveSemAparencia(netConfig, camposDeAparencia);
  const parametros = React.useMemo(() => paramsDaRede(netConfig), [netConfig]);
  const chaveDoCache = `${modelKey}|r${rede.id}|${JSON.stringify(parametros)}`;
  const escopos = escoposDaRede("topicos", rede.id);

  const [data, setData] = useState(() => _topicNetCache.get(chaveDoCache) ?? null);
  // Config com os campos automáticos preenchidos pela rede na tela: é a
  // que o desenho usa.
  const resumoDaRede = { nos: data?.nodes?.length ?? 0, ligacoes: data?.edges?.length ?? 0 };
  const configDoDesenho = comAutomaticos(netConfig, automaticosDosTopicos(netConfig, resumoDaRede), PARES_REDE_TOPICOS);
  const aparenciaDaRede = useAparencia(configDoDesenho, camposDeAparencia);
  useEffect(() => {
    onResumo?.(data?.nodes?.length ? { nos: data.nodes.length, ligacoes: data.edges?.length ?? 0 } : null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selectedNode, setSelectedNode] = useState(null);
  const [edgePanel, setEdgePanel] = useState(null);
  const [topicModal, setTopicModal] = useState(null);
  const [wordModal, setWordModal] = useState(null);
  const [metadataModal, setMetadataModal] = useState(null);
  const [pairModal, setPairModal] = useState(null);
  const showKey = chaveDosNosVisiveis(rede.id, backend?.project?.id);
  const [show, setShow] = useState(() => {
    try { return { words: true, metadata: true, ...(JSON.parse(localStorage.getItem(showKey)) || {}) }; } catch { return { words: true, metadata: true }; }
  });
  useEffect(() => {
    try { localStorage.setItem(showKey, JSON.stringify(show)); } catch {}
  }, [show, showKey]);
  const showRef = useRef(show);
  const wordEdgeIdsRef = useRef([]);
  // Fechar o cartão não desfaz a seleção: o realce por vizinhança é
  // metade do motivo de ter clicado no nó, e some junto com o cartão
  // quando os dois são o mesmo estado. Sair do nó pede um segundo
  // clique no fundo.
  const [cartaoOculto, setCartaoOculto] = useState(false);
  const cartaoVisivelRef = useRef(false);

  const projectId = backend?.project?.id;
  const vista = useNetworkPhysics(escopos.fisica, backend);
  const {
    solver: physSolver, setSolver: handleSolverChange,
    params: physParams, setParams: setPhysParams,
    influencia, setInfluencia,
    showEdgeLabels, setShowEdgeLabels,
    exportScale, congelado, enquadramento,
  } = vista;
  // Com o tópico em nuvem, o ForceAtlas2 e o BarnesHut rodam sem
  // ``avoidOverlap``: o vis desconta da distância só o raio do nó que
  // recebe a repulsão, e o raio grande da nuvem deixa desiguais as forças
  // de cada par. A rede então não tem ponto de repouso e gira sem parar,
  // com qualquer estabilidade. A nuvem segue afastada das vizinhas pela
  // massa pelo tamanho e pelo raio somado ao comprimento das ligações.
  const fisicaDoDesenho = React.useMemo(() => (
    netConfig.formato_topico === "nuvem" && physSolver !== "repulsion" ? { ...physParams, avoidOverlap: 0 } : physParams
  ), [physParams, physSolver, netConfig.formato_topico]);
  // A rede só monta com o layout lido e a física salva já aplicada.
  const vistaPronta = useLayoutsDaRede(backend, escopos.vista) && vista.pronta;
  const { memoriaRef, congelamentoInicial, comprimentos } = useFisicaDaRede(networkRef, {
    solver: physSolver, params: fisicaDoDesenho, influencia, congelado, setCongelado: vista.setCongelado,
    escalaDaMola: escalaDaMolaDosTopicos(netConfig),
  });
  // Nó em nuvem: os arranjos recebidos (ver o efeito que monta a rede).
  const nuvensDosNosRef = useRef(null);
  const { menus, alternarMenu, fecharMenus, algumAberto } = useMenusLaterais();
  const larguraFiltros = useLarguraDoMenu("esquerda");
  const larguraConfig = useLarguraDoMenu("direita");
  const impressao = React.useMemo(() => impressaoDaRede(data, (n) => n.id), [data]);

  const {
    filtros,
    setFiltros,
    ativo: filtroAtivo,
    limpar: limparFiltros,
  } = useNetworkFilters(escopos.vista, projectId, "", data?.model_version);
  const idsDeComunidade = React.useMemo(() => comunidadesDaRede(data), [data]);
  const tiposDeAresta = React.useMemo(() => tiposDeLigacao(data), [data]);
  // Sem bolinha: as cores desta rede são por tópico, não por comunidade.
  const corDaComunidade = React.useCallback(() => null, []);
  const { rotulos, renomeados, renomear, restaurar, assinatura } = useRotulosDeComunidade(
    escopos.vista,
    backend,
    data,
    filtros.medida,
  );
  const comunidades = React.useMemo(
    () => ({ ids: idsDeComunidade, cor: corDaComunidade, rotulos, renomeados, renomear, restaurar, assinatura }),
    [idsDeComunidade, corDaComunidade, rotulos, renomeados, renomear, restaurar, assinatura],
  );
  // Os rótulos por um ref, e não direto: quem monta o hover é o efeito que
  // constrói a rede, e pôr ``rotulos`` nas dependências dele remontaria a
  // rede a cada renomeação — jogando fora disposição, enquadramento e
  // realce. O efeito que reescreve os títulos cobre as renomeações; o ref
  // cobre as reconstruções, que de outro modo voltariam ao hover cru.
  const rotulosRef = useRef(rotulos);
  rotulosRef.current = rotulos;

  const categoriasDeAresta = React.useMemo(() => categoriasDeLigacao(data), [data]);

  const topicColorMap = React.useMemo(
    () => mapaDeCoresDeTopico(availableTopics),
    [availableTopics]
  );

  const topicosIndex = React.useMemo(() => indiceDeTopicos(availableTopics), [availableTopics]);

  // Busca a rede quando os parâmetros, o modelo ou a estrutura dos tópicos
  // mudam; do cache, sem ir ao backend, quando ela já foi buscada. Os
  // painéis abertos fecham: apontam para nós da rede anterior.
  useEffect(() => {
    if (!projectId) return;
    setSelectedNode(null);
    setEdgePanel(null);
    fecharModais();
    const guardada = _topicNetCache.get(chaveDoCache);
    if (guardada) {
      setData(guardada);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelado = false;
    setLoading(true);
    setError(null);
    backend.api.getEnrichedTopicsNetwork(projectId, parametros, rede.id)
      .then((res) => {
        guardarNoCache(chaveDoCache, res);
        if (cancelado) return;
        setData(res);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelado) return;
        setError(e.message || String(e));
        setLoading(false);
      });
    return () => { cancelado = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, chaveDoCache]);

  // Modal que um nó deve abrir; null quando não há destino (palavra ou
  // metadado sem tópico associado). A fila de abas é do próprio modal
  // (``useAbasDoAlvo`` em ``modals.jsx``); ``topicN`` só escolhe a aba
  // inicial.
  //
  // Metadado nunca abre no viewer exportado: ``getMetadataTexts`` não
  // funciona ali (mesmo problema da aba "Variáveis associadas" — ver
  // ``TopicMetadataVariables`` em ``viz.jsx``) — sem o clique/link do
  // card para não prometer um modal que não entrega.
  const modalForNode = (idx, topicN) => {
    const n = data?.nodes?.[idx];
    if (!n) return null;
    if (n.kind === "topic") {
      return { topic: { ...n, _color: nodeColorsRef.current[idx] } };
    }
    if (n.kind === "metadata" && backend?.standalone) return null;
    if (!(n.topic_connections || []).length) return null;
    if (n.kind === "word") return { word: { node: n, topicN } };
    return { metadata: { value: n.label, topicN } };
  };

  // Abre o modal resolvido, limpando os painéis inline que ele substitui.
  const openModal = (modal) => {
    setSelectedNode(null);
    setEdgePanel(null);
    setTopicModal(modal.topic ?? null);
    setWordModal(modal.word ?? null);
    setMetadataModal(modal.metadata ?? null);
    setPairModal(modal.pair ?? null);
  };

  // Painel comparativo de uma aresta tópico↔tópico. Não há textos a
  // mostrar — cada documento pertence a um tópico só —, então o que a
  // ligação diz é a similaridade e o vocabulário compartilhado.
  const pairModalFor = (ed) => {
    const na = data?.nodes?.[ed.source];
    const nb = data?.nodes?.[ed.target];
    if (na?.kind !== "topic" || nb?.kind !== "topic") return null;
    const lado = (n, idx) => ({
      n: n.topic_n,
      label: n.label,
      color: topicColorMap[n.topic_n] || nodeColorsRef.current[idx] || "#5a7a8c",
      words: n.top_words || [],
    });
    return { pair: { a: lado(na, ed.source), b: lado(nb, ed.target), edge: ed } };
  };

  // Termos em comum de uma ligação tópico↔tópico, para o card: a mesma
  // conta do comparativo (``TopicPairModal``). ``null`` nos outros tipos.
  const termosEmComum = (na, nb) => {
    if (na?.kind !== "topic" || nb?.kind !== "topic") return null;
    const deB = new Set(nb.top_words || []);
    return (na.top_words || []).filter((w) => deB.has(w));
  };

  // Modal de uma aresta — clique no canvas ou no card. Uma
  // tópico↔tópico abre o comparativo; tópico↔palavra e tópico↔metadado
  // abrem os textos do tópico que carregam aquela palavra ou categoria.
  const modalForEdge = (edgeId) => {
    const ed = data?.edges?.[edgeId];
    if (!ed) return null;
    if (ed.kind === "topic-topic") return pairModalFor(ed);
    if (ed.kind === "topic-metadata" && backend?.standalone) return null;
    if (ed.kind !== "topic-word" && ed.kind !== "topic-metadata") return null;
    const srcIsTopic = data.nodes[ed.source]?.kind === "topic";
    const topicNode = data.nodes[srcIsTopic ? ed.source : ed.target];
    const outroNode = data.nodes[srcIsTopic ? ed.target : ed.source];
    if (!topicNode || !outroNode) return null;
    const topicN = topicNode.topic_n;
    return ed.kind === "topic-word"
      ? { word: { node: outroNode, topicN } }
      : { metadata: { value: outroNode.label, topicN } };
  };

  // Lados de uma ligação para o hover e o card (``edgeModel``): rótulos e
  // cores como na tela, qual lado é tópico e o N do outro lado, que é a
  // contagem do nó (documentos classificados com o termo ou a categoria).
  const parDaAresta = (e) => {
    const na = data?.nodes?.[e.source];
    const nb = data?.nodes?.[e.target];
    const outro = na?.kind === "topic" ? nb : na;
    return {
      from: nodeDisplayLabel(na, topicosIndex, netConfig.rotulo_do_topico, rotularMeta, rotularTermo),
      to: nodeDisplayLabel(nb, topicosIndex, netConfig.rotulo_do_topico, rotularMeta, rotularTermo),
      fromColor: nodeColorsRef.current[e.source],
      toColor: nodeColorsRef.current[e.target],
      fromTopic: na?.kind === "topic" ? na.topic_n : null,
      toTopic: nb?.kind === "topic" ? nb.topic_n : null,
      totalN: outro && outro.kind !== "topic" ? outro.count : null,
      // Balão na cor do tópico; entre dois tópicos, na da própria ligação.
      cor: outro?.kind === "topic" ? COR_TOPICO_TOPICO : nodeColorsRef.current[na?.kind === "topic" ? e.source : e.target],
    };
  };

  // Caminho único para o clique e para os links do card: o mesmo modal,
  // sem zoom. Devolve se abriu: sem modal, o clique abre o
  // card no lugar.
  const openNodeTexts = (idx, topicN) => {
    const modal = modalForNode(idx, topicN);
    if (!modal) return false;
    openModal(modal);
    return true;
  };

  useEffect(() => {
    if (!containerRef.current || !data?.nodes?.length || !vistaPronta) return;
    const layoutSalvo = lerLayout(escopos.vista, projectId, impressao);
    const nasceCongelada = congelamentoInicial(layoutSalvo);

    const ehTopicoEmNuvem = netConfig.formato_topico === "nuvem";
    nuvensDosNosRef.current = null;
    const caixaDoNo = {};
    const {
      topico: [minScaleTopic, maxScaleTopic], topicoEmNuvem: [minScaleNuvem, maxScaleNuvem], rotuloDoTopico: labelScaleTopic,
    } = escalasDaRede(netConfig);

    const nodeColors = data.nodes.map((n) => {
      if (n.kind === "topic") return topicColorMap[n.topic_n] || "#888";
      if (n.primary_topic != null) return topicColorMap[n.primary_topic] || "#999";
      return "#999";
    });
    nodeColorsRef.current = nodeColors;
    const fracaoTopico = fracoesPorTipo(data).topic;
    const estilosDosNos = estilosDosNosDeTopicos(data, nodeColors, configDoDesenho);

    const visNodes = new VisDataSet(data.nodes.map((n, i) => {
      const color = nodeColors[i];
      const tooltip = buildEnrichedTopicNodeTooltip(n, color, {
        comunidade: { nomes: rotulosRef.current },
        metadados: (n.top_metadata || []).map(rotularMeta),
        semTextos: !modalForNode(i),
        rotularMeta,
        rotularTermo,
      });
      if (n.kind === "topic") {
        if (ehTopicoEmNuvem) {
          const t = fracaoTopico(n.count);
          const dotSize = tamanhoNaFaixa(t, minScaleTopic, maxScaleTopic);
          const caixa = (forma) => caixaDaNuvem(forma, t, { min: minScaleNuvem, max: maxScaleNuvem });
          caixaDoNo[i] = caixa;
          return {
            id: i, shape: "custom", size: dotSize,
            ctxRenderer: renderizadorDeNuvem({
              obter: () => {
                const nuvens = nuvensDosNosRef.current;
                const nuvem = nuvens?.porTopico.get(n.topic_n);
                return nuvem ? { forma: nuvens.forma, nuvem } : null;
              },
              cor: color,
              caixa,
              raioDoPonto: dotSize,
              rotulo: rotuloDoNoDeTopico(n, topicosIndex, netConfig.rotulo_do_topico),
              tamanhoDoRotulo: labelScaleTopic,
              contorno: CONTORNO.espessuraRealce,
            }),
            opacity: NODE_OPACITY.topic, title: tooltip,
          };
        }
        return { ...estilosDosNos[i], label: rotuloDoNoDeTopico(n, topicosIndex, netConfig.rotulo_do_topico), title: tooltip };
      }
      const rotulo = n.kind === "word" ? rotularTermo(n.label) : "*" + rotularMeta(n.label);
      return { ...estilosDosNos[i], label: rotuloDaCaixa(rotulo), title: tooltip };
    }));
    aplicarPosicoes(visNodes, layoutSalvo?.posicoes);
    visNodesRef.current = visNodes;

    // scaling.label: { enabled: false } em todas as arestas impede que o vis.js
    // auto-escale o tamanho do rótulo — sem isso, o global font.size:0 é ignorado.
    const wordEdgeIds = [];
    // O comprimento segue a fração do maior peso do tipo, sem as pontes.
    const pesosDo = (tipo) => data.edges.filter((e) => e.kind === tipo && !e.bridge).map(pesoDoDesenho);
    const fracaoTT = fracaoDoMaior(pesosDo("topic-topic"));
    const fracaoTW = fracaoDoMaior(pesosDo("topic-word"));
    const fracaoTM = fracaoDoMaior(pesosDo("topic-metadata"));
    const estilosDasLigacoes = estilosDasLigacoesDeTopicos(data, nodeColors, configDoDesenho);
    const semRotuloEscalado = { label: { enabled: false, ...LABEL_VISIBILITY } };
    const visEdges = new VisDataSet(data.edges.map((e, i) => {
      const dica = buildEdgeTooltip(e, { ...parDaAresta(e), semTextos: !modalForEdge(i) });
      if (e.kind === "topic-topic") {
        return {
          ...estilosDasLigacoes[i], from: e.source, to: e.target,
          label: rotuloDoEscore(e.weight_raw, e.label),
          title: dica,
          scaling: semRotuloEscalado,
          dashes: false, smooth: { type: "continuous" },
          ...(e.bridge ? estiloDaPonte(e.weight) : {}),
        };
      }
      if (e.kind === "topic-metadata") {
        return {
          ...estilosDasLigacoes[i], from: e.source, to: e.target,
          title: dica,
          scaling: semRotuloEscalado,
          dashes: TRACO_ARESTA_TOPICO_METADADO, smooth: { type: "continuous" },
        };
      }
      wordEdgeIds.push(i);
      return {
        ...estilosDasLigacoes[i], from: e.source, to: e.target,
        label: rotuloDoEscore(e.weight, e.label),
        title: dica,
        font: { size: showEdgeLabels ? 10 : 0, strokeWidth: 3, color: "#999", background: "rgba(255,255,255,0.7)", face: FAMILIA_SANS },
        scaling: semRotuloEscalado,
        dashes: false, smooth: { type: "continuous" },
      };
    }));
    wordEdgeIdsRef.current = wordEdgeIds;
    visEdgesRef.current = visEdges;

    // Comprimento pela fração do peso no tipo (a mesma da espessura), com
    // o sinal da ponte negativa; as pontes entram na física.
    const fracaoDoTipo = {
      "topic-topic": fracaoComSinal(fracaoTT),
      "topic-metadata": fracaoComSinal(fracaoTM),
      "topic-word": fracaoComSinal(fracaoTW),
    };
    const ligacoes = data.edges.map((e, i) => ({ id: i, w: (fracaoDoTipo[e.kind] ?? fracaoDoTipo["topic-word"])(pesoDoDesenho(e)) }));
    comprimentos.conectar(visEdges, ligacoes);

    const network = new VisNetwork(containerRef.current, { nodes: visNodes, edges: visEdges }, {
      edges: {
        font: { size: showEdgeLabels ? 11 : 0, strokeWidth: 5, color: "#888", background: "rgba(255,255,255,0.7)", face: FAMILIA_SANS },
        hoverWidth: (w) => w * 2,
        selectionWidth: (w) => w * 2,
      },
      physics: {
        enabled: !nasceCongelada, solver: physSolver,
        forceAtlas2Based: { ...PHYSICS_DEFAULTS.forceAtlas2Based },
        barnesHut: { ...PHYSICS_DEFAULTS.barnesHut },
        repulsion: { ...PHYSICS_DEFAULTS.repulsion },
        [physSolver]: { ...(PHYSICS_DEFAULTS[physSolver] || {}), ...fisicaDoDesenho },
      },
      layout: LAYOUT_INICIAL,
      interaction: { hover: true, hoverConnectedEdges: true, selectConnectedEdges: false },
    });
    networkRef.current = network;
    // Tópicos na camada de cima: o círculo e a nuvem ficam sobre as caixas
    // de palavras e variáveis, e não debaixo delas.
    network.definirCamadas((id) => (data.nodes[id]?.kind === "topic" ? 1 : 0));
    restaurarCamera(network, layoutSalvo?.camera);

    tamanhosDaFonteRef.current = data.nodes.map((n, i) => visNodes.get(i)?.font?.size);

    // Realce por vizinhança e modo "só arestas" — a mesma implementação
    // que as duas redes de palavras usam. Aqui a opacidade normal e a
    // visibilidade variam por tipo de nó, e o tamanho da fonte é
    // explícito (calculado por tipo na criação) em vez de vir da escala.
    const highlight = createHighlighter(network, visNodes, visEdges, {
      opacityOf: (id) => NODE_OPACITY[data.nodes[id]?.kind] ?? 1,
      labelSizeOf: (id) => tamanhosDaFonteRef.current[id],
      isVisible: (id) => {
        const kind = data.nodes[id]?.kind;
        if (kind === "word") return showRef.current.words;
        if (kind === "metadata") return showRef.current.metadata;
        return true;
      },
    });
    highlightRef.current = highlight;
    aparenciaDaRede.aplicada.current = aparenciaDaRede.ref.current;

    // Nó em nuvem: os arranjos chegam com a rede já montada. Com eles o nó
    // cresce até a caixa da nuvem, e cada ligação ganha no comprimento o
    // raio dos extremos que são nuvem. Assim o comprimento pelo peso mede
    // o vão entre as bordas, e não entre os centros; sem isso as nuvens se
    // sobrepõem.
    let desmontada = false;
    if (ehTopicoEmNuvem) {
      const forma = netConfig.forma_nuvem_topico ?? "circulo";
      const indices = Object.keys(caixaDoNo).map(Number);
      carregarNuvensDosNos(backend, {
        topicos: indices.map((idx) => data.nodes[idx].topic_n),
        larguras: indices.map((idx) => caixaDoNo[idx](forma).w),
        forma,
        teto: netConfig.max_termos_nuvem_topico ?? TOPIC_NETWORK_CONFIG_DEFAULTS.max_termos_nuvem_topico,
        contraste: contrasteDaNuvem(netConfig.contraste_nuvem_topico),
        rede: rede.id,
      })
        .then((nuvens) => {
          if (desmontada) return;
          nuvensDosNosRef.current = nuvens;
          const raio = {};
          Object.entries(caixaDoNo).forEach(([idx, caixa]) => {
            if (!nuvens.porTopico.has(data.nodes[idx].topic_n)) return;
            const { w, h } = caixa(nuvens.forma);
            raio[idx] = Math.max(w, h) / 2;
          });
          // ``size`` só pesa no enquadramento (``fit`` e exportação da rede
          // inteira), e por isso leva o rótulo, que fica abaixo da caixa.
          visNodes.update(Object.entries(raio).map(([idx, r]) => ({ id: Number(idx), size: r + labelScaleTopic * 1.5 })));
          comprimentos.conectar(visEdges, ligacoes, (i) => (
            (raio[data.edges[i].source] ?? 0) + (raio[data.edges[i].target] ?? 0)
          ));
        })
        .catch(() => {});
    }

    // Cartão da aresta clicada.
    const abrirCartaoDeAresta = (edgeId) => {
      const ed = visEdges.get(edgeId);
      if (ed) {
        const edata = data.edges[edgeId];
        setEdgePanel({
          ...edata,
          id: edgeId,
          label: edata?.label || ed.label || "",
          common: termosEmComum(data.nodes[edata?.source], data.nodes[edata?.target]),
          par: parDaAresta(edata),
        });
      }
      setSelectedNode(null);
    };

    // O cartão não mexe na seleção: abri-lo sobre um grupo selecionado
    // não pode desfazer o grupo.
    const abrirCartaoDoNo = (idx) => {
      if (!data.nodes[idx]) return;
      setSelectedNode({ ...data.nodes[idx], _color: nodeColorsRef.current[idx], _idx: idx });
      setCartaoOculto(false);
      setEdgePanel(null);
      fecharModais();
    };

    // Clique = modal, duplo clique = card; nenhum dos dois mexe na
    // seleção, que é só do Ctrl (um a um e por área). Sem modal (só no
    // viewer exportado), o clique abre o card.
    const volta = criarVoltaDaVista(network);
    voltaRef.current = volta;
    const soltarCliques = conectarCliques(network, {
      aoNo: (idx) => {
        if (!openNodeTexts(idx)) abrirCartaoDoNo(idx);
      },
      aAresta: (edgeId) => {
        const modal = modalForEdge(edgeId);
        if (modal) openModal(modal);
        else abrirCartaoDeAresta(edgeId);
      },
      // Clique no fundo é o gesto de "sair" (``sairDaSelecao``). As
      // laterais ficam abertas: desfazer uma seleção não deve desmontar
      // os filtros e a configuração que se está usando.
      aoFundo: () => {
        setEdgePanel(null);
        sairRef.current?.();
      },
      aoDuploNo: abrirCartaoDoNo,
      aoDuploAresta: abrirCartaoDeAresta,
      aoDuploFundo: () => { volta.esquecer(); ajustarAoDesenhado(network, visNodes); },
      aoMoverVista: () => volta.esquecer(),
      aoCtrlNo: (idx) => alternarRef.current?.(idx, false),
      selecionado: (idx) => selecaoRef.current.includes(idx),
      selecionados: () => selecaoRef.current,
      aoDuploDireitoFundo: () => highlight.toggleHidden(),
      aoArea: (ids) => aoAreaRef.current?.(ids),
    }, visNodes);

    const soltarVista = guardarVista(network, containerRef.current, layoutSalvo?.camera);

    const memoria = conectarMemoriaDePosicoes(network, {
      escopo: escopos.vista,
      projectId,
      impressao,
      congelado: nasceCongelada,
      assentada: Boolean(layoutSalvo),
      camera: true,
      cameraInicial: layoutSalvo?.camera,
    });
    memoriaRef.current = memoria;

    return () => {
      desmontada = true;
      comprimentos.soltar();
      soltarCliques();
      volta.soltar();
      voltaRef.current = null;
      memoria.soltar();
      memoriaRef.current = null;
      soltarVista();
      network.destroy();
      networkRef.current = null;
      highlightRef.current = null;
      aparenciaDaRede.aplicada.current = null;
    };
    // A aparência fica fora das dependências: o efeito seguinte a aplica na
    // rede viva, sem perder disposição, enquadramento e realce.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, topicColorMap, topicosIndex, chaveDaMontagem, vistaPronta]);

  // O tamanho da fonte acompanha o estilo novo: é o que o realce repõe.
  useAplicarAparencia(aparenciaDaRede, () => {
    const nos = estilosDosNosDeTopicos(data, nodeColorsRef.current, configDoDesenho).filter(Boolean);
    nos.forEach((no) => { tamanhosDaFonteRef.current[no.id] = no.font?.size; });
    highlightRef.current?.reestilizar(nos, estilosDasLigacoesDeTopicos(data, nodeColorsRef.current, configDoDesenho));
  });

  useEffect(() => {
    if (!networkRef.current) return;
    networkRef.current.setOptions({ edges: { font: { size: showEdgeLabels ? 11 : 0 } } });
    // Arestas topic-word têm font por aresta (sobrepõe o global) — atualizar individualmente
    const ve = visEdgesRef.current;
    if (ve && wordEdgeIdsRef.current.length > 0) {
      ve.update(wordEdgeIdsRef.current.map((id) => ({
        id,
        font: { size: showEdgeLabels ? 10 : 0, strokeWidth: 3, color: "#999", background: "rgba(255,255,255,0.7)", face: FAMILIA_SANS },
      })));
    }
  }, [showEdgeLabels]);

  useEffect(() => {
    showRef.current = show;
  }, [show]);

  useEffect(() => {
    const vn = visNodesRef.current;
    const ve = visEdgesRef.current;
    if (!vn || !data) return;
    vn.update(data.nodes.map((n, i) => {
      if (n.kind === "word") return { id: i, hidden: !show.words, opacity: show.words ? NODE_OPACITY.word : 0 };
      if (n.kind === "metadata") return { id: i, hidden: !show.metadata, opacity: show.metadata ? NODE_OPACITY.metadata : 0 };
      return { id: i, hidden: false, opacity: NODE_OPACITY.topic };
    }));
    if (ve) {
      ve.update(data.edges.map((e, i) => {
        const src = data.nodes[e.source], tgt = data.nodes[e.target];
        const wordHidden = !show.words && (src.kind === "word" || tgt.kind === "word");
        const metaHidden = !show.metadata && (src.kind === "metadata" || tgt.kind === "metadata");
        return { id: i, hidden: wordHidden || metaHidden };
      }));
    }
    // Sem isto, ligar ou desligar palavras/metadados devolve a opacidade
    // cheia aos nós do tipo e desfaz a atenuação em curso.
    highlightRef.current?.repaint();
  }, [show, data, topicColorMap, topicosIndex, chaveDaMontagem, vistaPronta]);

  // O hover carrega duas coisas que não estão no nó: o rótulo corrente
  // da comunidade, que o usuário renomeia sem que a rede seja remontada,
  // e as variáveis associadas ao tópico. Reescrever só o ``title`` é o
  // caminho para isso — refazer a rede a cada renomeação jogaria fora a
  // disposição, o enquadramento e o realce.
  useEffect(() => {
    const vn = visNodesRef.current;
    if (!vn || !data?.nodes) return;
    vn.update(data.nodes.map((n, i) => ({
      id: i,
      title: buildEnrichedTopicNodeTooltip(n, nodeColorsRef.current[i], {
        comunidade: { nomes: rotulos },
        metadados: (n.top_metadata || []).map(rotularMeta),
        semTextos: !modalForNode(i),
        rotularMeta,
        rotularTermo,
      }),
    })));
  }, [data, rotulos, rotularMeta, rotularTermo]);

  // Os filtros repintam pelo mesmo caminho do realce — os dois disputam
  // ``opacity`` e ``font.color``, e quem pinta é um só. Este efeito vem
  // DEPOIS do que constrói a rede: a cada remontagem o realce nasce sem
  // recorte, e é aqui que ele o recebe de volta.
  useEffect(() => {
    highlightRef.current?.setRecorte(criarRecorte(data, filtros));
  }, [data, filtros]);

  const handleSave = () => {
    exportNetworkPng(networkRef.current, {
      filename: nomeDeArquivo([t("exports:files.topicNetworkImage"), rede.id], "png"),
      scale: exportScale,
      enquadrarTudo: enquadramento === "inteira",
    });
  };

  // Só o que está na tela entra na busca: com palavras ou metadados
  // desligados, achar um nó invisível levaria a câmera ao nada.
  const itensDeBusca = React.useMemo(() => {
    const visivel = { topic: true, word: show.words, metadata: show.metadata };
    return (data?.nodes || [])
      .map((n, i) => ({ id: i, label: nodeDisplayLabel(n, topicosIndex, netConfig.rotulo_do_topico, rotularMeta, rotularTermo), kind: n.kind }))
      .filter((item) => visivel[item.kind] !== false);
  }, [data, show, topicosIndex, netConfig.rotulo_do_topico, rotularMeta, rotularTermo]);

  // A seleção é o ÚNICO estado de destaque: clicar num nó equivale a
  // selecionar só ele, e marcar caixas na busca monta o conjunto. Duas
  // camadas disputariam as mesmas cores.
  const [selecao, setSelecao] = useState([]);
  useNetworkEscape(containerRef, () => {
    if (algumAberto || edgePanel) {
      fecharMenus();
      setEdgePanel(null);
      return true;
    }
    return sairDaSelecao();
  });

  // Posições em ``data.nodes``: rede nova, seleção nova e cartão fechado.
  useEffect(() => { setSelecao([]); setSelectedNode(null); }, [data]);
  // Seleção esvaziada por qualquer caminho (Ctrl + clique no último nó,
  // busca) não deixa a vista de antes pendurada para a próxima seleção.
  // A seleção vai também para o vis, que pinta a marca de selecionado.
  useEffect(() => {
    highlightRef.current?.setSelecao(selecao);
    if (!selecao.length) voltaRef.current?.esquecer();
    marcarSelecao(networkRef.current, selecao);
  }, [selecao]);

  // Marcar acumula; a câmera acompanha para o nó achado não ficar fora da
  // tela. Um nó só recebe aproximação, vários recebem enquadramento.
  // ``enquadrar`` falso é o Ctrl + clique na rede: o nó já está à vista.
  const alternarNo = (idx, enquadrar = true) => {
    const novo = selecao.includes(idx) ? selecao.filter((i) => i !== idx) : [...selecao, idx];
    if (!selecao.length) voltaRef.current?.guardar();
    setSelecao(novo);
    if (enquadrar) enquadrarSelecao(networkRef.current, novo);
  };
  alternarRef.current = alternarNo;
  selecaoRef.current = selecao;

  // Seleção por área (Ctrl ou Shift + arrastar): ACRESCENTA à seleção,
  // pelo mesmo estado da busca, e a câmera enquadra o conjunto. A rede
  // chama por ``aoAreaRef``, porque o efeito que a monta não revê a
  // seleção corrente.
  const selecionarArea = (ids) => {
    const novo = [...new Set([...selecao, ...ids])];
    if (!selecao.length) voltaRef.current?.guardar();
    setSelecao(novo);
    enquadrarSelecao(networkRef.current, novo);
  };
  aoAreaRef.current = selecionarArea;

  // Clique no fundo e Esc: o gesto de "sair", em degraus. Fecha o cartão;
  // depois tira a seleção e, junto, devolve a
  // vista de antes dela, se o usuário não mexeu na vista desde então
  // (``criarVoltaDaVista``). Devolve se houve o que desfazer.
  const sairDaSelecao = () => {
    if (cartaoVisivelRef.current) setCartaoOculto(true);
    else if (selecaoRef.current.length) {
      voltaRef.current?.voltar();
      setSelecao([]);
    } else return false;
    return true;
  };
  sairRef.current = sairDaSelecao;

  // O clique no fundo precisa saber se há cartão na tela, e ele é
  // montado no efeito que constrói a rede — um espelho em ref, porque a
  // closure daquele efeito nunca reveria o estado.
  const cartaoNaTela = Boolean(selectedNode) && !cartaoOculto && !edgePanel && !topicModal && !wordModal;
  useEffect(() => { cartaoVisivelRef.current = cartaoNaTela; }, [cartaoNaTela]);

  // Download pelo ícone do cabeçalho do card (``MenuDaRede``): o arquivo
  // repete os parâmetros do desenho, mais formato, modo e o card.
  const registrarExport = useExportDaRede({
    escala: exportScale,
    setEscala: vista.setExportScale,
    enquadramento,
    setEnquadramento: vista.setEnquadramento,
    dicaDoTamanho: (escala) => describeExportSize(networkRef.current, escala),
    salvarPng: handleSave,
    exportarDados: (formato, modo) => backend.api.downloadEnrichedTopicsNetworkData(
      projectId, formato, parametros, rotulos, { modo, rede: rede.id },
    ),
  });

  const fecharModais = () => {
    setTopicModal(null);
    setWordModal(null);
    setMetadataModal(null);
    setPairModal(null);
  };

  const temMetadados = (data?.n_metadata ?? 0) > 0;
  const temPalavras = (data?.n_words ?? 0) > 0;

  const resumo = (
    <>
      <span>
        {loading
          ? t("topicsNet.generating")
          : data
            ? [
                t("topicsNet.nTopics", { count: data.n_topics }),
                temPalavras ? t("topicsNet.nWords", { count: data.n_words }) : null,
                temMetadados ? t("topicsNet.nMetadata", { count: data.n_metadata }) : null,
                notaDeConexao(data, t),
              ].filter(Boolean).join(" · ")
            : ""}
      </span>
      {data && (
        <>
          {temPalavras && (
            <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer", color: "var(--ink-2)" }}>
              <input type="checkbox" checked={show.words} onChange={(e) => setShow((s) => ({ ...s, words: e.target.checked }))} />
              {t("common:terms.words")}
            </label>
          )}
          {temMetadados && (
            <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer", color: "var(--ink-2)" }}>
              <input type="checkbox" checked={show.metadata} onChange={(e) => setShow((s) => ({ ...s, metadata: e.target.checked }))} />
              {t("common:terms.variables")}
            </label>
          )}
        </>
      )}
    </>
  );

  return (
    <div className="r7-fill-col" style={{ gap: 8, display: visivel ? undefined : "none" }}>
      {visivel && (headerSlot
        ? createPortal(resumo, headerSlot)
        : (
          <div style={{ display: "flex", gap: 10, alignItems: "center", fontFamily: "var(--mono)", fontSize: 12, flexWrap: "wrap", color: "var(--ink-3)" }}>
            {resumo}
          </div>
        ))}

      {error && (
        <div className="status-note status-note--error mono">⚠ {error}</div>
      )}

      {(loading || data) && (
      <div
        ref={registrarExport}
        data-rede-exportavel
        className="r7-net-box"
        style={{ "--net-card-left": menus.filtros ? larguraDoCanto(larguraFiltros) : "10px" }}
      >
        <LateralMenu
          lado="esquerda"
          largura={larguraFiltros}
          icone="filtro"
          titulo={t("chrome.filters")}
          aberto={menus.filtros}
          onToggle={() => alternarMenu("filtros")}
          marcado={filtroAtivo}
          acao={filtroAtivo ? { rotulo: t("chrome.clear"), titulo: t("chrome.clearFilters"), onClick: limparFiltros } : null}
        >
          <FilterPanel
            filtros={filtros}
            setFiltros={setFiltros}
            itensDeBusca={itensDeBusca}
            selecao={selecao}
            onAlternarNo={alternarNo}
            onLimparSelecao={() => setSelecao([])}
            comunidades={comunidades}
            tipos={tiposDeAresta}
            categorias={categoriasDeAresta}
          />
        </LateralMenu>
        {loading && (
          <div className="nota-painel nota-painel--sobreposta">
            {t("topicsNet.generating")}
          </div>
        )}
        {cartaoNaTela && (
          <EnrichedNodeInfoPanel
            centralityBase={data?.centrality_base}
            node={selectedNode}
            availableTopics={availableTopics}
            topicColorMap={topicColorMap}
            comunidade={{ nomes: rotulos }}
            onClose={() => setCartaoOculto(true)}
            onTopicTexts={(tn) => openNodeTexts(selectedNode._idx, tn)}
            onOpenTexts={modalForNode(selectedNode._idx) ? () => openNodeTexts(selectedNode._idx) : null}
            onOpenDetail={onSelect && selectedNode.topic_n != null ? () => onSelect(selectedNode.topic_n) : null}
          />
        )}
        {edgePanel && !topicModal && !wordModal && (
          <EdgeInfoPanel
            edge={edgePanel}
            par={edgePanel.par}
            onClose={() => setEdgePanel(null)}
            onOpenTexts={modalForEdge(edgePanel.id) ? () => openModal(modalForEdge(edgePanel.id)) : null}
          />
        )}
        {topicModal && (
          <TopicTextsModal
            backend={backend}
            availableTopics={availableTopics}
            topicN={topicModal.topic_n}
            topicColor={topicModal._color}
            onClose={() => setTopicModal(null)}
          />
        )}
        {wordModal && (
          <WordTextsModal
            backend={backend}
            availableTopics={availableTopics}
            topicN={wordModal.topicN}
            node={{
              word: wordModal.node.label,
              count: wordModal.node.count,
              topic_connections: wordModal.node.topic_connections,
            }}
            topicColor={topicColorMap[wordModal.topicN] || "#5a7a8c"}
            onClose={() => setWordModal(null)}
          />
        )}
        {metadataModal && (
          <MetadataTextsModal
            backend={backend}
            availableTopics={availableTopics}
            topicN={metadataModal.topicN}
            value={metadataModal.value}
            topicColor={topicColorMap[metadataModal.topicN] || "#5a7a8c"}
            onClose={() => setMetadataModal(null)}
          />
        )}
        {pairModal && (
          <TopicPairModal pair={pairModal} onClose={() => setPairModal(null)} />
        )}
        <div ref={containerRef} style={{ flex: 1, background: "#fff" }} />
        {/* Canto inferior esquerdo, espelhando o de exportar: sai de
            dentro do menu de filtros pela mesma variável que desloca o
            cartão, e sem transição — como o do outro canto. */}
        <BotaoDeCanto
          icone="ajustar"
          titulo={t("chrome.fitToScreen")}
          estilo={{ bottom: 10, left: "var(--net-card-left, 10px)" }}
          onClick={() => { voltaRef.current?.esquecer(); ajustarAoDesenhado(networkRef.current, visNodesRef.current); }}
        />
        <LateralMenu
          lado="direita"
          largura={larguraConfig}
          icone="config"
          titulo={t("common:terms.settings")}
          aberto={menus.config}
          onToggle={() => alternarMenu("config")}
        >
          <SettingsPanel
            solver={physSolver}
            setSolver={handleSolverChange}
            params={physParams}
            setParams={setPhysParams}
            influencia={influencia}
            setInfluencia={setInfluencia}
            showEdgeLabels={showEdgeLabels}
            setShowEdgeLabels={setShowEdgeLabels}
            congelado={congelado}
            setCongelado={vista.setCongelado}
          />
        </LateralMenu>
      </div>
      )}
    </div>
  );
}

// Chave, no localStorage, dos tipos de nó à mostra (termos e variáveis)
// de uma rede.
function chaveDosNosVisiveis(id, projectId) {
  return `iatexto.netshow.topicos.r${id}.${projectId}`;
}

// Componente raiz das redes de tópicos: os cards ("1", "2"), o "+" que
// cria uma rede e a rede ativa.
// ``lado`` (``redes_estado.js``) mora em ``vizConfigs.redesTopicos``, no
// pai, e ``onLado`` recebe o lado novo ou uma função do lado atual para o
// novo. As três últimas redes vistas ficam montadas; as outras são
// buscadas de novo (do cache, quando possível) quando o card é escolhido.
//
// No viewer exportado não há "+" nem exclusão, e o formulário só tem a
// aparência.
function TopicNetworks({ backend, availableTopics, onSelect, metadataVariables = [], modelKey, lado, onLado, configOpen, setConfigOpen }) {
  const { t } = useTranslation("network");
  const ativa = redeAtiva(lado);
  const [criando, setCriando] = useState(false);
  const [montadas, setMontadas] = useState(() => (ativa ? [ativa.id] : []));
  const ids = lado.redes.map((r) => r.id).join(",");
  useEffect(() => {
    setMontadas((m) => montarRecente(m.filter((id) => lado.redes.some((r) => r.id === id)), lado.ativa));
  }, [lado.ativa, ids]);
  // Nó do cabeçalho onde a rede visível desenha as contagens e as caixas
  // de termos e variáveis. Estado, e não ref: o portal só pode apontar
  // para ele depois que o cabeçalho monta.
  const [aside, setAside] = useState(null);
  const [resumos, setResumos] = useState({});
  const excluir = useExcluirRede(backend, "topicos");
  const projectId = backend?.project?.id;
  const categorias = useCategoriasDasVariaveis(backend, configOpen);

  const editando = Boolean(ativa) && !criando;
  const fechar = () => { setConfigOpen(false); setCriando(false); };
  const abrirNova = () => { setCriando(true); setConfigOpen(true); };
  const aplicar = (cfg) => {
    if (editando) onLado((atual) => atualizarRede(atual, ativa.id, cfg));
    else onLado((atual) => criarRede(atual, cfg));
  };
  // A rede nova parte da config da ativa: o caso comum é variar um
  // parâmetro de uma rede que já está na tela. Memorizada pelo conteúdo:
  // o formulário volta ao valor recebido quando ele muda, e um objeto novo
  // a cada render apagaria o que está sendo editado.
  const configAtivaJson = JSON.stringify(ativa?.config ?? null);
  const configDoForm = React.useMemo(
    () => (ativa ? configDaRedeDeTopicos(ativa.config) : TOPIC_NETWORK_CONFIG_DEFAULTS),
  // eslint-disable-next-line react-hooks/exhaustive-deps
    [configAtivaJson],
  );
  const excluirAtiva = ativa && !backend.standalone
    ? async () => {
        fechar();
        const id = ativa.id;
        const excluida = await excluir(ativa, () => onLado((atual) => excluirRede(atual, id)));
        if (excluida && projectId) {
          try { localStorage.removeItem(chaveDosNosVisiveis(id, projectId)); } catch {}
        }
      }
    : null;

  return (
    <PanelSection
      fill
      title={t("results:tabs.topicNetwork")}
      help={t("results:sections.topicNetwork.help", { returnObjects: true })}
      switcher={(
        <CardsDeRedes
          lado={lado}
          dica={dicaDaRedeDeTopicos}
          onAtivar={(id) => { fechar(); onLado((atual) => ativarRede(atual, id)); }}
          onNova={backend.standalone ? null : abrirNova}
          onExcluir={excluirAtiva}
        />
      )}
      aside={<span ref={setAside} style={{ display: "contents" }} />}
      action={(ativa || !backend.standalone) && (<>
        <ConfigTrigger
          open={configOpen}
          onToggle={() => {
            if (configOpen) fechar();
            else { setCriando(!ativa); setConfigOpen(true); }
          }}
          title={t("results:sections.topicNetwork.configure")}
        >
          {(anchorRef) => (
            <TopicNetworkConfigPanel
              key={editando ? `r${ativa.id}` : "nova"}
              open={configOpen}
              anchorRef={anchorRef}
              config={configDoForm}
              onReload={aplicar}
              onClose={fechar}
              metadataVariables={metadataVariables}
              categorias={categorias}
              standalone={backend.standalone}
              title={editando ? undefined : t("redes.newTitle")}
              resumo={editando ? resumos[ativa.id] ?? null : null}
            />
          )}
        </ConfigTrigger>
        {ativa && <MenuDaRede oQue={t("results:tabs.topicNetwork")} comDados={!backend.standalone} />}
      </>)}
    >
      {!ativa && !backend.standalone && (
        <NetworkConfigPrompt onOpen={abrirNova}>
          {t("redes.topicsEmptyPrompt")}
        </NetworkConfigPrompt>
      )}

      {lado.redes.filter((r) => montadas.includes(r.id)).map((rede) => (
        <TopicNetworkView
          key={rede.id}
          backend={backend}
          availableTopics={availableTopics}
          onSelect={onSelect}
          modelKey={modelKey}
          rede={rede}
          visivel={rede.id === lado.ativa}
          headerSlot={aside}
          onResumo={(r) => setResumos((s) => ({ ...s, [rede.id]: r }))}
        />
      ))}
    </PanelSection>
  );
}

export { TopicNetworks };
