// words_corpus.jsx — redes de palavras do corpus inteiro (vis.js).
//
// Rede dinâmica,
// com física do vis.js. O "+" cria uma rede (NPMI, coocorrência, semântica
// ou Jaccard) e cada uma vira um card numerado no título ("1 · NPMI"), com
// config, física e layout próprios. Os
// parâmetros ficam no menu de configuração da rede ativa.
// Comunidades e tópicos de pertença são coloridos pela mesma paleta
// (TOPIC_PALETTE) usada em toda a aplicação — replica o padrão da rede de
// tópicos em vez de uma paleta neutra própria.

import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { CampoSlider, ConfigTrigger, PanelSection, SliderField } from "../orchestration/primitives.jsx";
import { TOPIC_PALETTE, mapaDeCoresDeTopico, mapaDeTitulosDeTopico } from "../topicos.js";
import { EdgeInfoPanel, NodeInfoPanel, buildEdgeTooltip, buildNodeTooltip } from "./cards.jsx";
import { VocabularyCoverage, useVocabularyLabel } from "../vocabulary_mask.jsx";
import { CONTRASTE_LIGACOES_PADRAO, COR_ARESTA_SEM_COMUNIDADE, cinzaDaLigacao, corDaLigacao, escurecerCor, estiloDaPonte } from "./colors.js";
import { BlocoDeComunidades, ComAutomatico, NETWORK_CONFIG_WIDTH_3COL, NetworkConfigPopover, NetworkConfigPrompt } from "./config_popover.jsx";
import { FAIXAS_REDE_CORPUS, PARES_REDE_PALAVRAS, apertarConfigDaRede } from "./limites.js";
import { chaveSemAparencia, useAparencia, useAplicarAparencia } from "./aparencia.js";
import { PADROES_ANTIGOS_DAS_PALAVRAS, automaticosDasPalavras, comAutomaticos, escalaDaMolaDasPalavras, semPadroesAntigos } from "./automaticos.js";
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
import { notaDeConexao } from "./conexao.js";
import { useRotulosDeComunidade } from "./communities.js";
import { createHighlighter } from "./highlight.js";
import { conectarCliques } from "./interaction.js";
import { ajustarAoDesenhado, criarVoltaDaVista, enquadrarSelecao, marcarSelecao } from "./gestos.js";
import { guardarVista } from "./view_guard.js";
import { EdgeTextsModal, OUTLIER_COLOR, OUTLIER_TOPIC, WordTextsModal } from "./modals.jsx";
import { MenuDaRede, nomeDeArquivo, useExportDaRede } from "./panels.jsx";
import { fracaoComSinal, LAYOUT_INICIAL, PHYSICS_DEFAULTS, SettingsPanel, useFisicaDaRede, useNetworkPhysics } from "./physics.jsx";
import { useLayoutsDaRede } from "./layout_store.js";
import {
  aplicarPosicoes,
  conectarMemoriaDePosicoes,
  impressaoDaRede,
  lerLayout,
  restaurarCamera,
} from "./positions.js";
import { CardsDeRedes, SeletorDeMetrica, useExcluirRede } from "./redes_cards.jsx";
import { ativarRede, atualizarRede, criarRede, escoposDaRede, excluirRede, montarRecente, redeAtiva } from "./redes_estado.js";
import { camposDaEscalaDaPalavra, estiloDoNoDePalavra } from "./node_style.js";
import {
  EDGE_WIDTH_OTHER_DEFAULT,
  EDGE_WIDTH_SLIDER,
  EDGE_WIDTH_STEP,
  LABEL_VISIBILITY,
  NODE_SCALE_DEFAULT,
  NODE_SCALE_SLIDER,
  escalaDaLargura,
  fracaoDoMaior,
} from "./scale.js";
import { VisDataSet, VisNetwork } from "./vis.js";
import { FAMILIA_SANS } from "../fontes_do_app.js";

const TOTAL_WORD_NET_DEFAULTS = {
  kind: "npmi",
  janela_contexto: 5,
  arvore_maxima: true,
  ligacoes_complementares: false,
  identificar_comunidades: true,
  metodo_cor: "comunidade",
  min_count: 3,
  max_count: 0,
  percentil_min_ligacoes: 0,
  percentil_min_complementares: 50,
  metodo_comunidades: "louvain",
  resolucao: 1,
  top_n_palavras: 200,
  min_scale: NODE_SCALE_DEFAULT.min,
  max_scale: NODE_SCALE_DEFAULT.max,
  min_scale_circulo: NODE_SCALE_DEFAULT.min,
  max_scale_circulo: NODE_SCALE_DEFAULT.max,
  centralidade_pos_mst: true,
  manter_conectada: true,
  formato_nodes: "box",
  label_scale: 12,
  // Vazios = automáticos (``automaticos.js``).
  min_edge_width: null,
  max_edge_width: null,
  contraste_ligacoes: null,
  showEdgeLabels: false,
};

// Cor fixa dos nós quando as comunidades estão desligadas.
const COR_NEUTRA = "#888888";

// Config da rede do corpus completada com o padrão e dentro das faixas
// (``limites.js``): é o que o Aplicar grava e o que se lê do projeto.
function configDaRedeDoCorpus(cfg) {
  return apertarConfigDaRede(
    semPadroesAntigos({ ...TOTAL_WORD_NET_DEFAULTS, ...cfg }, PADROES_ANTIGOS_DAS_PALAVRAS),
    FAIXAS_REDE_CORPUS,
    PARES_REDE_PALAVRAS,
    TOTAL_WORD_NET_DEFAULTS,
  );
}

// Campos que só mudam o desenho (``aparencia.js``): mudá-los reestiliza a
// rede viva. ``showEdgeLabels`` também fica fora do cálculo, mas é a vista
// (``useNetworkPhysics``) que o aplica.
const CAMPOS_DE_APARENCIA = [
  "formato_nodes", "label_scale", "min_scale", "max_scale", "min_scale_circulo", "max_scale_circulo",
  "min_edge_width", "max_edge_width", "contraste_ligacoes",
];
const CAMPOS_FORA_DO_CALCULO = [...CAMPOS_DE_APARENCIA, "showEdgeLabels"];

// Estilo dos nós na aparência ``ap``. Nó em caixa ou texto tem um tamanho
// só: o rótulo É o nó, e o par mín/máx o dimensiona. O círculo tem dois, e
// o rótulo dele não varia com a contagem: quem carrega a magnitude ali é o
// diâmetro. Cada formato lê o próprio par (``camposDaEscalaDaPalavra``).
function estiloDosNosDoCorpus(nodes, colorOf, ap) {
  const d = TOTAL_WORD_NET_DEFAULTS;
  const formato = ap.formato_nodes ?? d.formato_nodes;
  const [kMin, kMax] = camposDaEscalaDaPalavra(formato);
  const escala = {
    tamanhoDoRotulo: ap.label_scale ?? d.label_scale,
    min: ap[kMin] ?? d[kMin],
    max: ap[kMax] ?? d[kMax],
    visibilidade: LABEL_VISIBILITY,
  };
  return nodes.map((n, i) => ({ id: i, shape: formato, ...estiloDoNoDePalavra(formato, colorOf(n), escala) }));
}

// Cor da comunidade de uma ligação entre dois nós da mesma comunidade;
// entre comunidades, ``null``.
function corDaComunidadeDaLigacao(data, e, colorOf) {
  const na = data.nodes[e.source];
  const nb = data.nodes[e.target];
  return na && nb && na.community != null && na.community === nb.community ? colorOf(na) : null;
}

// Estilo das ligações na aparência ``ap``. Espessura na régua com sinal
// (``scale.js``): o maior peso sem as pontes vai ao máximo, a ponte mais
// negativa ao mínimo. Sob o mouse ou no clique a ligação ESCURECE a própria
// cor, como na rede por tópico: um cinza fixo apagava a comunidade
// justamente na hora em que se quer segui-la pela rede.
function estiloDasLigacoesDoCorpus(data, colorOf, ap) {
  const larguraDoPeso = escalaDaLargura(data.edges, ap.min_edge_width ?? EDGE_WIDTH_OTHER_DEFAULT.min, ap.max_edge_width ?? EDGE_WIDTH_OTHER_DEFAULT.max);
  const contraste = ap.contraste_ligacoes ?? CONTRASTE_LIGACOES_PADRAO;
  return data.edges.map((e, i) => {
    const cor = corDaComunidadeDaLigacao(data, e, colorOf);
    const traco = cor ? corDaLigacao(cor, contraste) : cinzaDaLigacao(COR_ARESTA_SEM_COMUNIDADE, contraste);
    const realce = cor ? escurecerCor(cor, 0.3) : "#999999";
    return { id: i, width: larguraDoPeso(e.weight), color: { color: traco, highlight: realce, hover: realce } };
  });
}

// Formulário de configuração da rede total de palavras
// ``standalone``: no viewer exportado não há backend pra recalcular a
// rede — a coluna esquerda inteira (algoritmo/dados + cor por
// comunidade/tópico, todos enviados a ``globalWordNetworkQuery`` em
// api.js) some. A coluna direita (formato dos nós, escalas) é
// consumida só localmente e continua.
//
// ``metricaTravada``: a rede já existe, e a métrica é parte da identidade
// dela (o seletor aparece, mas não muda).
//
// ``resumo`` (``{ nos, ligacoes }`` da rede na tela) dá os valores dos
// campos automáticos, que aparecem esmaecidos até o usuário escolher um.
function TotalWordNetConfig({ config, onChange, standalone = false, metricaTravada = false, resumo = null }) {
  const { t } = useTranslation("network");
  const [form, setForm] = useState(() => configDaRedeDoCorpus(config));
  useEffect(() => { onChange(form); }, [form]);
  const automaticos = automaticosDasPalavras(form, resumo);
  const valor = (k) => form[k] ?? automaticos[k];
  const [kMinNo, kMaxNo] = camposDaEscalaDaPalavra(form.formato_nodes);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const setNum = (k) => (e) => setForm((f) => ({ ...f, [k]: Number(e.target.value) }));
  const setCheck = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.checked }));
  // Config salva no localStorage (por projeto) pode vir de antes de um
  // ajuste de defaults — estes botões repõem só os campos da seção
  // clicada, sem mexer no resto do que o usuário já configurou.
  const resetarPara = (campos) => setForm((f) => {
    const next = { ...f };
    campos.forEach((k) => { next[k] = TOTAL_WORD_NET_DEFAULTS[k]; });
    return next;
  });

  const labelSt = { display: "block", fontSize: 11, color: "var(--ink-3)", marginBottom: 3, textTransform: "uppercase", letterSpacing: "0.05em" };
  const inputSt = { width: "100%", boxSizing: "border-box", fontFamily: "var(--mono)", fontSize: 12, padding: "4px 6px", border: "1px solid var(--border)", borderRadius: 3 };
  const fieldSt = { marginBottom: 10 };
  const checkSt = { display: "flex", alignItems: "center", gap: 7, marginBottom: 10, fontSize: 12, color: "var(--ink-2)", cursor: "pointer" };
  const resetLinkSt = { background: "none", border: "none", cursor: "pointer", color: "var(--ink-3)", fontSize: 10, padding: 0, textDecoration: "underline", textTransform: "none", letterSpacing: 0 };
  const secHead = { fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.05em", marginTop: 6, marginBottom: 6, paddingTop: 10, borderTop: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6 };

  return (
    // Três colunas por CONCEITO, como no menu da rede de tópicos: o QUE
    // entra na rede, COMO ela é montada, e COMO é desenhada. Eram duas —
    // dados e aparência —, e a de dados carregava treze campos contra
    // sete da outra: o balão crescia até precisar de rolagem enquanto
    // metade dele estava vazia.
    //
    // Em standalone as duas primeiras somem inteiras (dependem do
    // backend, inclusive a cor, que vai em ``globalWordNetworkQuery``) e
    // a de aparência ocupa o balão sozinha.
    <div style={{ display: "grid", gridTemplateColumns: standalone ? "minmax(0,1fr)" : "repeat(3, minmax(0,1fr))", gap: "0 20px" }}>

        {/* Coluna 1 — o que entra na rede. */}
        {!standalone && (
        <div>
          <SeletorDeMetrica
            value={form.kind}
            onChange={set("kind")}
            travado={metricaTravada}
            inputSt={inputSt}
            labelSt={labelSt}
          />
          <div style={fieldSt} title={t("form.contextWindowHint")}>
            <span style={labelSt}>{t("form.contextWindow")}</span>
            <input type="number" min={0} max={20} style={inputSt} value={form.janela_contexto}onChange={setNum("janela_contexto")} />
          </div>
          <div style={fieldSt}>
            <span style={labelSt}>{t("form.topNWordsCorpus")}</span>
            <input type="number" min={0} max={1000} style={inputSt} value={form.top_n_palavras} onChange={setNum("top_n_palavras")} />
          </div>
          {/* Mín. e máx. lado a lado: são o mesmo parâmetro em duas
              pontas, e empilhados gastavam duas linhas de rótulo para
              dizer isso. */}
          <div style={fieldSt}>
            <span style={labelSt}>{t("form.wordFrequency")}</span>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: "0 8px" }}>
              <div>
                <span style={{ ...labelSt, textTransform: "none", letterSpacing: 0 }}>{t("form.min")}</span>
                <input type="number" min={1} style={inputSt} value={form.min_count} onChange={setNum("min_count")} />
              </div>
              <div>
                <span style={{ ...labelSt, textTransform: "none", letterSpacing: 0 }}>{t("form.maxZeroInf")}</span>
                <input type="number" min={0} style={inputSt} value={form.max_count} onChange={setNum("max_count")} />
              </div>
            </div>
          </div>
        </div>
        )}

        {/* Coluna 2 — como o grafo é montado (corte, árvore, comunidades). */}
        {!standalone && (
        <div>
          <label style={checkSt}>
            <input type="checkbox" checked={form.arvore_maxima} onChange={setCheck("arvore_maxima")} />
            {t("form.mst")}
          </label>
          <CampoSlider titulo={t("form.minEdgePercentile")} value={form.percentil_min_ligacoes} onChange={set("percentil_min_ligacoes")} min={0} max={100} />
          {form.arvore_maxima && (
            <label style={checkSt}>
              <input type="checkbox" checked={form.ligacoes_complementares} onChange={setCheck("ligacoes_complementares")} />
              {t("form.complementaryEdges")}
            </label>
          )}
          {form.arvore_maxima && form.ligacoes_complementares && (
            <CampoSlider titulo={t("form.minComplementaryPercentile")} value={form.percentil_min_complementares} onChange={set("percentil_min_complementares")} min={0} max={100} />
          )}
          <label style={checkSt} title={t("form.keepConnectedHint")}>
            <input type="checkbox" checked={!!form.manter_conectada} onChange={setCheck("manter_conectada")} />
            {t("form.keepConnected")}
          </label>
          <label style={{ ...checkSt, marginTop: 4 }} title={t("form.measuresOnDrawnNetworkHint")}>
            <input type="checkbox" checked={!!form.centralidade_pos_mst}
                   onChange={(e) => set("centralidade_pos_mst")(e.target.checked)} />
            {t("form.measuresOnDrawnNetwork")}
          </label>
          <label style={checkSt}>
            <input type="checkbox" checked={form.identificar_comunidades} onChange={setCheck("identificar_comunidades")} />
            {t("form.detectCommunities")}
          </label>
          {form.identificar_comunidades && (
            <>
              <div style={fieldSt}>
                <span style={labelSt}>{t("form.colorBy")}</span>
                <select style={inputSt} value={form.metodo_cor} onChange={(e) => set("metodo_cor")(e.target.value)}>
                  <option value="comunidade">{t("form.colorByCommunity")}</option>
                  <option value="topico_pertenca">{t("form.colorByTopicMembership")}</option>
                </select>
              </div>
              {form.metodo_cor === "comunidade" && (
                <BlocoDeComunidades
                  metodo={form.metodo_comunidades}
                  resolucao={form.resolucao}
                  onMetodo={set("metodo_comunidades")}
                  onResolucao={set("resolucao")}
                  inputSt={inputSt}
                  labelSt={labelSt}
                />
              )}
            </>
          )}
        </div>
        )}

        {/* Coluna 3 — aparência (client-side; não viaja pro backend). */}
        <div>
          <div style={fieldSt}>
            <span style={labelSt}>{t("form.nodeShape")}</span>
            <select style={inputSt} value={form.formato_nodes} onChange={(e) => set("formato_nodes")(e.target.value)}>
              <option value="box">{t("form.shapeBox")}</option>
              <option value="dot">{t("form.shapeDot")}</option>
              <option value="text">{t("form.shapeText")}</option>
            </select>
          </div>
          {form.formato_nodes === "dot" && (
            <div style={fieldSt}>
              <span style={labelSt}>{t("form.labelSize")}</span>
              <input type="number" min={6} max={100} style={inputSt} value={form.label_scale} onChange={setNum("label_scale")} />
            </div>
          )}

          <div style={secHead}>
            <span>{t("form.nodeScale")}</span>
            <button type="button" style={resetLinkSt} data-tab-skip onClick={() => resetarPara([kMinNo, kMaxNo])} title={t("form.resetNodeScaleHint")}>{t("form.reset")}</button>
          </div>
          <SliderField label={t("form.min")} value={form[kMinNo]} onChange={set(kMinNo)} min={NODE_SCALE_SLIDER.min} max={NODE_SCALE_SLIDER.max} />
          <SliderField label={t("form.max")} value={form[kMaxNo]} onChange={set(kMaxNo)} min={NODE_SCALE_SLIDER.min} max={NODE_SCALE_SLIDER.max} />

          <div style={secHead}>
            <span>{t("form.edgeWidth")}</span>
            <button type="button" style={resetLinkSt} data-tab-skip onClick={() => resetarPara(["min_edge_width", "max_edge_width", "contraste_ligacoes"])} title={t("form.resetEdgeWidthHint")}>{t("form.reset")}</button>
          </div>
          <ComAutomatico automatico={form.min_edge_width == null}>
            <SliderField label={t("form.min")} value={valor("min_edge_width")} onChange={set("min_edge_width")} min={EDGE_WIDTH_SLIDER.min} max={EDGE_WIDTH_SLIDER.max} step={EDGE_WIDTH_STEP} float />
          </ComAutomatico>
          <ComAutomatico automatico={form.max_edge_width == null}>
            <SliderField label={t("form.max")} value={valor("max_edge_width")} onChange={set("max_edge_width")} min={EDGE_WIDTH_SLIDER.min} max={EDGE_WIDTH_SLIDER.max} step={EDGE_WIDTH_STEP} float />
          </ComAutomatico>
          <ComAutomatico automatico={form.contraste_ligacoes == null}>
            <SliderField label={t("form.edgeContrast")} value={valor("contraste_ligacoes")} onChange={set("contraste_ligacoes")} min={0} max={1} step={0.05} float />
          </ComAutomatico>
        </div>
    </div>
  );
}

// Componente vis.js para a rede total de palavras. Replica ao máximo o
// padrão de interação de TopicWordNetworkVis (hover rico, painel de nó
// com centralidades, duplo-clique com zoom + modal de textos, duplo-clique
// em aresta, duplo-clique no fundo para esconder nós) — as diferenças em
// relação à rede por tópico vêm só de não haver um único tópico de
// referência: o modal de textos monta a própria fila de abas
// (``useAbasDoAlvo`` em ``modals.jsx``), tópicos de pertença mais o corpus
// inteiro por último; aqui só entram ``node`` e o tópico inicial.
// ``escopoVista`` é o escopo da vista desta rede (``corpus.r<id>``).
function TotalWordNetworkVis({ data, config, backend, availableTopics, vista, escopoVista, redeId = null }) {
  const { t } = useTranslation("network");
  const containerRef = useRef(null);
  const networkRef = useRef(null);
  const highlightRef = useRef(null);
  const visNodesRef = useRef(null);
  const aoAreaRef = useRef(null);
  const alternarRef = useRef(null);
  const sairRef = useRef(null);
  const selecaoRef = useRef([]);
  const voltaRef = useRef(null);
  const { menus, alternarMenu, fecharMenus, algumAberto } = useMenusLaterais();
  const larguraFiltros = useLarguraDoMenu("esquerda");
  const larguraConfig = useLarguraDoMenu("direita");
  const [selectedNode, setSelectedNode] = useState(null);
  const [edgePanel, setEdgePanel] = useState(null);
  const [wordModal, setWordModal] = useState(null);
  const [edgeModal, setEdgeModal] = useState(null);
  // Fechar o cartão não desfaz a seleção: o realce por vizinhança é
  // metade do motivo de ter clicado no nó, e some junto com o cartão
  // quando os dois são o mesmo estado. Sair do nó pede um segundo
  // clique no fundo.
  const [cartaoOculto, setCartaoOculto] = useState(false);
  const cartaoVisivelRef = useRef(false);

  const resumoDaRede = { nos: data.nodes.length, ligacoes: data.edges.length };
  const aparenciaDaRede = useAparencia(
    comAutomaticos(config, automaticosDasPalavras(config, resumoDaRede), PARES_REDE_PALAVRAS),
    CAMPOS_DE_APARENCIA,
  );
  // Janela em que a coocorrência e o NPMI do par foram contados (card).
  const janela = config?.janela_contexto ?? TOTAL_WORD_NET_DEFAULTS.janela_contexto;
  const { solver, params, congelado, exportScale, enquadramento, showEdgeLabels } = vista;

  const topicColorMap = React.useMemo(
    () => mapaDeCoresDeTopico(availableTopics),
    [availableTopics]
  );

  const topicLabelMap = React.useMemo(
    () => mapaDeTitulosDeTopico(availableTopics),
    [availableTopics],
  );

  // Resolve a cor de um nó conforme o modo escolhido no config:
  // "comunidade" (paleta de tópicos por id de comunidade Louvain/etc.),
  // "topico_pertenca" (cor real do tópico ao qual a palavra pertence —
  // já resolvido pelo backend como `community` = índice do tópico), ou
  // cor manual fixa quando a detecção de comunidades está desligada.
  const colorOf = React.useCallback((node) => {
    if (!config?.identificar_comunidades || node?.community == null) return COR_NEUTRA;
    if (config.metodo_cor === "topico_pertenca") return topicColorMap[node.community] || COR_NEUTRA;
    return TOPIC_PALETTE[node.community % TOPIC_PALETTE.length];
  }, [config?.identificar_comunidades, config?.metodo_cor, topicColorMap]);

  // Modal de textos da palavra, aberto na aba de ``topicN`` quando
  // veio de um link de tópico do card — a fila de abas é do próprio modal
  // (``useAbasDoAlvo`` em ``modals.jsx``), não daqui. Caminho único do
  // clique e do card, para que os dois abram exatamente a mesma coisa.
  // Devolve se abriu: sem modal, o clique abre o card no lugar.
  const openWordTexts = (nodeIdx, topicN) => {
    const n = data?.nodes?.[nodeIdx];
    const network = networkRef.current;
    if (!n || !network) return false;
    // No viewer exportado, sem tópico explícito (clique cru) e sem
    // ``topic_connections``, a busca cairia em ``getWordTextsGlobal`` —
    // sem corpus geral embutido, sempre indisponível ali (ver
    // ``staticApi.js``). Não abre um modal fadado a "nenhum texto".
    if (backend?.standalone && topicN == null && !(n.topic_connections || []).length) return false;
    containerRef.current?.classList.add("vis-modal-open");
    setSelectedNode(null);
    setEdgePanel(null);
    setWordModal({ node: n, topicN });
    setEdgeModal(null);
    return true;
  };

  // Modal de coocorrência do par, com abas pelos tópicos de pertença que
  // as duas palavras compartilham — um documento com as duas está
  // necessariamente num deles —, mais o corpus inteiro por último. Não há
  // endpoint de fila de abas para coocorrência (não existe "χ² do par"),
  // então a lista continua montada aqui. A do corpus fica de fora no
  // viewer exportado: lá a busca sem recorte de tópico não existe.
  const openEdgeTexts = (edgeId) => {
    // Coocorrência de par nunca tem texto no viewer exportado — nem
    // recortada por tópico: ``staticApi.getEdgeTexts``/``getEdgeTextsGlobal``
    // rejeitam sempre, porque o pacote não embute índice de coocorrência
    // nenhum (ver ``staticApi.js``). Não abre um modal fadado a "nenhum
    // texto". Devolve se abriu.
    if (backend?.standalone) return false;
    const e = data?.edges?.[edgeId];
    const nodeA = e ? data.nodes[e.source] : null;
    const nodeB = e ? data.nodes[e.target] : null;
    if (!nodeA || !nodeB) return false;
    setSelectedNode(null);
    setEdgePanel(null);
    const cor = colorOf(nodeA);
    const emB = new Set(nodeB.topic_connections || []);
    const comuns = (nodeA.topic_connections || []).filter((tn) => emB.has(tn));
    const tabs = comuns.map((tn) => ({
      topicN: tn,
      topicColor: tn === OUTLIER_TOPIC ? OUTLIER_COLOR : topicColorMap[tn] || cor,
    }));
    if (!backend?.standalone) tabs.push({ topicN: null, topicColor: cor });
    // Abre na aba Corpus geral, a última: é onde a rede contou o N da
    // ligação, e o título do modal mostra esse mesmo número.
    setEdgeModal({ wordA: nodeA.word, wordB: nodeB.word, n: e.n_docs ?? null, tabs, activeTab: tabs.length - 1 });
    setWordModal(null);
    return true;
  };

  // A impressão da rede fica no termo CANÔNICO: é a chave dos layouts
  // persistidos, e trocar a máscara não pode invalidar a disposição salva.
  const impressao = React.useMemo(() => impressaoDaRede(data, (n) => n.word), [data]);
  const rotularTermo = useVocabularyLabel();
  const termosDesenhados = React.useMemo(() => (data?.nodes || []).map((n) => n.word), [data]);
  const escopoPos = escopoVista;
  // A rede só monta com o layout lido e a física salva já aplicada.
  const vistaPronta = useLayoutsDaRede(backend, escopoPos) && vista.pronta;
  const { memoriaRef, congelamentoInicial, comprimentos } = useFisicaDaRede(networkRef, {
    solver, params, influencia: vista.influencia, congelado, setCongelado: vista.setCongelado,
    escalaDaMola: escalaDaMolaDasPalavras(aparenciaDaRede.aparencia),
  });

  const {
    filtros,
    setFiltros,
    ativo: filtroAtivo,
    limpar: limparFiltros,
  } = useNetworkFilters(escopoPos, backend?.project?.id, "", data?.model_version);
  const idsDeComunidade = React.useMemo(() => comunidadesDaRede(data), [data]);
  const tiposDeAresta = React.useMemo(() => tiposDeLigacao(data), [data]);
  const corDaComunidade = React.useCallback((id) => colorOf({ community: id }), [colorOf]);
  const { rotulos, renomeados, renomear, restaurar, assinatura } = useRotulosDeComunidade(
    escopoPos,
    backend,
    data,
    filtros.medida,
  );
  const comunidades = React.useMemo(
    () => ({ ids: idsDeComunidade, cor: corDaComunidade, rotulos, renomeados, renomear, restaurar, assinatura }),
    [idsDeComunidade, corDaComunidade, rotulos, renomeados, renomear, restaurar, assinatura],
  );

  // Uma descrição de comunidade só, para o cartão e para o balão.
  // Colorindo por tópico de pertença o que a "comunidade" quer dizer é
  // outro — é o tópico —, e o rótulo acompanha.
  const porTopico = config?.metodo_cor === "topico_pertenca";
  const comunidade = React.useMemo(
    () => (porTopico
      ? { label: t("corpusNet.predominantTopic"), nomes: topicLabelMap, semId: true }
      : { nomes: rotulos }),
    [porTopico, topicLabelMap, rotulos, t],
  );
  // Por um ref no efeito que constrói a rede: pôr ``comunidade`` nas
  // dependências dele remontaria a rede a cada renomeação, jogando fora
  // disposição, enquadramento e realce. O efeito que reescreve os títulos
  // cobre as renomeações; o ref cobre as reconstruções, que de outro modo
  // voltariam ao hover sem o nome da comunidade.
  const comunidadeRef = useRef(comunidade);
  comunidadeRef.current = comunidade;

  const categoriasDeAresta = React.useMemo(() => categoriasDeLigacao(data), [data]);

  useEffect(() => {
    if (!containerRef.current || !data || !vistaPronta) return;
    const layoutSalvo = lerLayout(escopoPos, backend?.project?.id, impressao);
    const nasceCongelada = congelamentoInicial(layoutSalvo);

    const aparencia = aparenciaDaRede.ref.current;
    const estiloDosNos = estiloDosNosDoCorpus(data.nodes, colorOf, aparencia);
    const visNodes = new VisDataSet(
      data.nodes.map((n, i) => {
        const color = colorOf(n);
        return {
          id: i,
          label: rotularTermo(n.word),
          value: n.count || 1,
          ...estiloDosNos[i],
          title: buildNodeTooltip(n, color, null, "corpus", {
            comunidade: comunidadeRef.current,
            semTextos: backend?.standalone && !(n.topic_connections || []).length,
            rotularTermo,
          }),
        };
      })
    );
    visNodesRef.current = visNodes;

    // O comprimento segue a fração do maior peso, sem as pontes.
    const fracaoDoPeso = fracaoDoMaior(data.edges.filter((e) => !e.bridge).map((e) => e.weight));
    const estiloDasLigacoes = estiloDasLigacoesDoCorpus(data, colorOf, aparencia);
    const visEdges = new VisDataSet(
      data.edges.map((e, i) => {
        const na = data.nodes[e.source];
        const nb = data.nodes[e.target];
        const corDaComunidade = corDaComunidadeDaLigacao(data, e, colorOf);
        return {
          id: i,
          from: e.source,
          to: e.target,
          ...estiloDasLigacoes[i],
          label: e.label ?? "",
          title: buildEdgeTooltip(
            { ...e, kind: data.kind },
            { from: rotularTermo(na?.word), to: rotularTermo(nb?.word), janela, cor: corDaComunidade, semTextos: Boolean(backend?.standalone) }
          ),
          scaling: { label: { enabled: false, ...LABEL_VISIBILITY } },
          smooth: { type: "continuous" },
          ...(e.bridge ? estiloDaPonte(e.weight) : {}),
        };
      })
    );

    aplicarPosicoes(visNodes, layoutSalvo?.posicoes);

    // Comprimento pela fração do peso (a mesma da espessura), com o sinal
    // da ponte negativa; as pontes entram na física.
    const fracaoDoComprimento = fracaoComSinal(fracaoDoPeso);
    comprimentos.conectar(visEdges, data.edges.map((e, i) => ({ id: i, w: fracaoDoComprimento(e.weight) })));

    const options = {
      edges: {
        font: { size: showEdgeLabels ? 11 : 0, strokeWidth: 5, color: "#888", background: "rgba(255,255,255,0.7)", face: FAMILIA_SANS },
      },
      physics: {
        enabled: !nasceCongelada,
        solver,
        forceAtlas2Based: { ...PHYSICS_DEFAULTS.forceAtlas2Based },
        barnesHut: { ...PHYSICS_DEFAULTS.barnesHut },
        repulsion: { ...PHYSICS_DEFAULTS.repulsion },
        // Só o solver ativo recebe os parâmetros do painel: espalhá-los
        // pelos três injeta opções de um solver nos outros (``nodeDistance``
        // no forceAtlas2, por exemplo), que o vis rejeita com aviso.
        [solver]: { ...(PHYSICS_DEFAULTS[solver] || {}), ...params },
      },
      layout: LAYOUT_INICIAL,
      interaction: { hover: true, hoverConnectedEdges: true, selectConnectedEdges: false },
    };

    const network = new VisNetwork(containerRef.current, { nodes: visNodes, edges: visEdges }, options);
    networkRef.current = network;
    restaurarCamera(network, layoutSalvo?.camera);

    // Mesmo realce da rede de tópicos: clicar num nó atenua tudo fora da
    // vizinhança dele, para que a leitura do cartão tenha contrapartida
    // na própria rede.
    const highlight = createHighlighter(network, visNodes, visEdges);
    highlightRef.current = highlight;
    aparenciaDaRede.aplicada.current = aparencia;

    // Cartão da aresta clicada.
    const abrirCartaoDeAresta = (edgeId) => {
      const e = data.edges[edgeId];
      const na = e ? data.nodes[e.source] : null;
      const nb = e ? data.nodes[e.target] : null;
      setSelectedNode(null);
      setEdgePanel(
        e && na && nb
          ? {
              ...e,
              id: edgeId,
              kind: data.kind,
              par: { from: rotularTermo(na.word), to: rotularTermo(nb.word), fromColor: colorOf(na), toColor: colorOf(nb), janela },
            }
          : null
      );
    };

    // O cartão não mexe na seleção: abri-lo sobre um grupo selecionado
    // não pode desfazer o grupo.
    const abrirCartaoDoNo = (idx) => {
      if (!data.nodes[idx]) return;
      setSelectedNode({ ...data.nodes[idx], _idx: idx });
      setCartaoOculto(false);
      setEdgePanel(null);
    };

    // Clique = modal, duplo clique = card; nenhum dos dois mexe na
    // seleção, que é só do Ctrl (um a um e por área). Sem modal, o
    // clique abre o card.
    const volta = criarVoltaDaVista(network);
    voltaRef.current = volta;
    const soltarCliques = conectarCliques(network, {
      aoNo: (idx) => {
        if (!openWordTexts(idx)) abrirCartaoDoNo(idx);
      },
      aAresta: (edgeId) => {
        if (!openEdgeTexts(edgeId)) abrirCartaoDeAresta(edgeId);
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

    const memoria = conectarMemoriaDePosicoes(network, {
      escopo: escopoPos,
      projectId: backend?.project?.id,
      impressao,
      congelado: nasceCongelada,
      camera: true,
      cameraInicial: layoutSalvo?.camera,
    });
    memoriaRef.current = memoria;
    const soltarVista = guardarVista(network, containerRef.current, layoutSalvo?.camera);

    return () => {
      comprimentos.soltar();
      soltarCliques();
      volta.soltar();
      voltaRef.current = null;
      soltarVista();
      memoria.soltar();
      memoriaRef.current = null;
      network.destroy();
      networkRef.current = null;
      highlightRef.current = null;
      aparenciaDaRede.aplicada.current = null;
    };
    // ``solver`` e a aparência ficam FORA das dependências de propósito:
    // mudá-los aqui remontaria a rede (destroy + posições aleatórias +
    // estabilização do zero), perdendo disposição, enquadramento e realce.
    // Os efeitos abaixo aplicam as duas coisas na rede viva.
  }, [data, colorOf, vistaPronta]);

  useAplicarAparencia(aparenciaDaRede, (aparencia) => {
    highlightRef.current?.reestilizar(
      estiloDosNosDoCorpus(data.nodes, colorOf, aparencia),
      estiloDasLigacoesDoCorpus(data, colorOf, aparencia),
    );
  });

  useEffect(() => {
    if (!networkRef.current) return;
    networkRef.current.setOptions({ edges: { font: { size: showEdgeLabels ? 11 : 0 } } });
  }, [showEdgeLabels]);

  // Os filtros repintam pelo mesmo caminho do realce — os dois disputam
  // ``opacity`` e ``font.color``, e quem pinta é um só. Este efeito vem
  // DEPOIS do que constrói a rede: a cada remontagem o realce nasce sem
  // recorte, e é aqui que ele o recebe de volta.
  useEffect(() => {
    highlightRef.current?.setRecorte(criarRecorte(data, filtros));
  }, [data, filtros]);

  // O hover mostra o rótulo corrente da comunidade, que o usuário
  // renomeia sem que a rede seja remontada — reescrever só o ``title`` é
  // o caminho para isso.
  useEffect(() => {
    const vn = visNodesRef.current;
    if (!vn || !data?.nodes) return;
    vn.update(data.nodes.map((n, i) => ({
      id: i,
      title: buildNodeTooltip(n, colorOf(n), null, "corpus", {
        comunidade,
        semTextos: backend?.standalone && !(n.topic_connections || []).length,
        rotularTermo,
      }),
    })));
  }, [data, comunidade, colorOf, rotularTermo]);

  const nomeBase = [t("exports:files.wordNetworkImage"), t("exports:files.corpusImage"), data?.kind];

  const handleSave = () => {
    exportNetworkPng(networkRef.current, {
      filename: nomeDeArquivo(nomeBase, "png"),
      scale: exportScale,
      enquadrarTudo: enquadramento === "inteira",
    });
  };

  // Busca por rótulo: o id do nó é a posição dele em ``data.nodes``, que é
  // também o que o realce e o cartão esperam.
  const itensDeBusca = React.useMemo(
    () => (data?.nodes || []).map((n, i) => ({ id: i, label: rotularTermo(n.word), kind: "word" })),
    [data, rotularTermo],
  );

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
  const cartaoNaTela = Boolean(selectedNode) && !cartaoOculto && !wordModal;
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
    exportarDados: (formato, modo) => backend.api.downloadGlobalWordNetworkData(
      backend.project.id, formato, config, rotulos, { modo, rede: redeId },
    ),
  });

  return (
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
      {cartaoNaTela && (
        <NodeInfoPanel
          centralityBase={data?.centrality_base}
          node={selectedNode}
          scope="corpus"
          topicColor={colorOf(selectedNode)}
          availableTopics={availableTopics}
          topicColorMap={topicColorMap}
          comunidade={comunidade}
          onClose={() => setCartaoOculto(true)}
          onTopicTexts={(tn) => openWordTexts(selectedNode._idx, tn)}
          // Sem tópico explícito, mesmo destino sem saída do duplo-clique
          // cru (comentário em ``openWordTexts``) — sem o botão, o card
          // não promete uma busca que o pacote não entrega.
          onOpenTexts={
            backend?.standalone && !(selectedNode?.topic_connections || []).length
              ? null
              : () => openWordTexts(selectedNode._idx)
          }
        />
      )}
      {edgePanel && !edgeModal && (
        <EdgeInfoPanel
          edge={edgePanel}
          par={edgePanel.par}
          onClose={() => setEdgePanel(null)}
          // Coocorrência nunca tem texto no viewer exportado (comentário em
          // ``openEdgeTexts``) — sem o botão ali.
          onOpenTexts={backend?.standalone ? null : () => openEdgeTexts(edgePanel.id)}
        />
      )}
      {wordModal && backend && (
        <WordTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={wordModal.topicN}
          node={wordModal.node}
          topicColor={colorOf(wordModal.node)}
          onClose={() => { setWordModal(null); containerRef.current?.classList.remove("vis-modal-open"); }}
        />
      )}
      {edgeModal && backend && (
        <EdgeTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={edgeModal.tabs[edgeModal.activeTab]?.topicN}
          edge={{ wordA: edgeModal.wordA, wordB: edgeModal.wordB, n: edgeModal.n }}
          janela={janela}
          topicColor={edgeModal.tabs[edgeModal.activeTab]?.topicColor}
          tabs={edgeModal.tabs.length > 1 ? edgeModal.tabs : null}
          activeTab={edgeModal.activeTab}
          onTabChange={(i) => setEdgeModal((prev) => ({ ...prev, activeTab: i }))}
          onClose={() => { setEdgeModal(null); }}
        />
      )}
      <div ref={containerRef} style={{ flex: 1, background: "#fff" }} />
      {/* Cobertura da máscara nesta superfície. Fica sobre o canvas, no
          rodapé, porque o desenho ocupa a caixa inteira — e some quando
          não há máscara ativa. */}
      <VocabularyCoverage
        termos={termosDesenhados}
        style={{ position: "absolute", bottom: 4, left: "50%", transform: "translateX(-50%)", pointerEvents: "none" }}
      />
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
          solver={solver}
          setSolver={vista.setSolver}
          params={params}
          setParams={vista.setParams}
          influencia={vista.influencia}
          setInfluencia={vista.setInfluencia}
          showEdgeLabels={showEdgeLabels}
          setShowEdgeLabels={vista.setShowEdgeLabels}
          congelado={congelado}
          setCongelado={vista.setCongelado}
        />
      </LateralMenu>
    </div>
  );
}

// Carrega dados e renderiza a rede total de palavras conforme configuração.
// ``onResumo`` recebe o tamanho da rede ({nodes, edges}), ou null enquanto
// não há rede, para o cabeçalho da seção. ``redeId`` vai ao backend, que
// grava o resultado e o devolve sem recalcular na próxima vez.
function TotalWordNetworkKind({ backend, availableTopics, config, redeId, escopoVista, vista, onResumo }) {
  const { t } = useTranslation("network");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const projectId = backend?.project?.id;
  const configKey = chaveSemAparencia(config, CAMPOS_FORA_DO_CALCULO);

  useEffect(() => {
    if (!projectId || !config) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    backend.api
      .getGlobalWordNetwork(projectId, {
        kind: config.kind,
        janela_contexto: config.janela_contexto,
        arvore_maxima: config.arvore_maxima,
        ligacoes_complementares: config.ligacoes_complementares,
        identificar_comunidades: config.identificar_comunidades,
        min_count: config.min_count,
        max_count: config.max_count,
        percentil_min_ligacoes: config.percentil_min_ligacoes,
        percentil_min_complementares: config.percentil_min_complementares,
        metodo_comunidades: config.metodo_comunidades,
        resolucao: config.resolucao,
        top_n_palavras: config.top_n_palavras,
        metodo_cor: config.metodo_cor,
        centralidade_pos_mst: config.centralidade_pos_mst,
        manter_conectada: config.manter_conectada,
      }, redeId)
      .then((d) => { if (!cancelled) { setData(d); setLoading(false); } })
      .catch((e) => { if (!cancelled) { setError(e.message || String(e)); setLoading(false); } });
    return () => { cancelled = true; };
  }, [projectId, configKey, redeId]);

  useEffect(() => {
    onResumo?.(data?.nodes?.length ? {
      nodes: data.nodes.length,
      edges: data.edges?.length ?? 0,
      n_components: data.n_components,
      n_bridges: data.n_bridges,
      modularity: data.modularity,
    } : null);
  }, [data]);

  if (loading) return <div className="nota-painel">{t("corpusNet.generating")}</div>;
  if (error) return <div className="status-note status-note--error mono">⚠ {error}</div>;
  if (!data || !data.nodes?.length) return <div style={{ padding: 16, color: "var(--ink-3)", fontSize: 12, fontFamily: "var(--mono)" }}>{t("corpusNet.emptyAfterFilters", { minCount: data?.min_count_used ?? config.min_count })}</div>;

  return (
    <TotalWordNetworkVis
      data={data}
      config={config}
      backend={backend}
      availableTopics={availableTopics}
      vista={vista}
      escopoVista={escopoVista}
      redeId={redeId}
    />
  );
}

// Uma rede do corpus, com física, congelamento e preferências de
// exportação próprios: a vista mora em ``corpus.r<id>`` e a física em
// ``fisica.corpus.r<id>`` (``escoposDaRede``).
function TotalWordNetView({ backend, availableTopics, rede, visivel, onResumo }) {
  const config = configDaRedeDoCorpus(rede.config);
  const escopos = escoposDaRede("corpus", rede.id);
  const vista = useNetworkPhysics(escopos.fisica, backend, { showEdgeLabels: config.showEdgeLabels });
  return (
    <div className="r7-fill-col" style={{ display: visivel ? undefined : "none" }}>
      <TotalWordNetworkKind
        backend={backend}
        availableTopics={availableTopics}
        config={config}
        redeId={rede.id}
        escopoVista={escopos.vista}
        vista={vista}
        onResumo={onResumo}
      />
    </div>
  );
}

// Componente raiz das redes de palavras do corpus: os cards ("1 · NPMI"),
// o "+" que cria uma rede e a rede ativa.
// ``lado`` (``redes_estado.js``) mora em vizConfigs, no pai, e ``onLado``
// recebe o lado novo ou uma função do lado atual para o novo. As três
// últimas redes vistas ficam montadas; as outras voltam do resultado
// gravado quando o card é escolhido.
//
// No viewer exportado não há "+" nem exclusão, e o formulário só tem a
// aparência.
function TotalWordNetworks({ backend, availableTopics, lado, onLado, configOpen, setConfigOpen }) {
  const { t } = useTranslation("network");
  const ativa = redeAtiva(lado);
  const [criando, setCriando] = useState(false);
  const [montadas, setMontadas] = useState(() => (ativa ? [ativa.id] : []));
  const ids = lado.redes.map((r) => r.id).join(",");
  useEffect(() => {
    setMontadas((m) => montarRecente(m.filter((id) => lado.redes.some((r) => r.id === id)), lado.ativa));
  }, [lado.ativa, ids]);
  const [resumos, setResumos] = useState({});
  const resumo = ativa ? resumos[ativa.id] : null;
  const excluir = useExcluirRede(backend, "corpus");

  // Estado corrente do formulário, mantido fora do React: o popover é quem
  // dispara o envio, e assim o formulário continua sendo só campos.
  const formRef = useRef(null);
  const editando = Boolean(ativa) && !criando;
  const fechar = () => { setConfigOpen(false); setCriando(false); };
  const abrirNova = () => { setCriando(true); setConfigOpen(true); };
  const aplicar = () => {
    const cfg = configDaRedeDoCorpus(formRef.current);
    if (editando) onLado((atual) => atualizarRede(atual, ativa.id, cfg));
    else onLado((atual) => criarRede(atual, cfg));
  };
  // A rede nova parte da config da ativa: o caso comum é variar um
  // parâmetro (a janela, a métrica) de uma rede que já está na tela.
  const configDoForm = ativa ? configDaRedeDoCorpus(ativa.config) : TOTAL_WORD_NET_DEFAULTS;
  const excluirAtiva = ativa && !backend.standalone
    ? () => { fechar(); excluir(ativa, () => onLado((atual) => excluirRede(atual, ativa.id))); }
    : null;

  return (
    <PanelSection
      fill
      title={t("corpusNet.title")}
      help={t("corpusNet.help", { returnObjects: true })}
      switcher={(
        <CardsDeRedes
          lado={lado}
          onAtivar={(id) => { fechar(); onLado((atual) => ativarRede(atual, id)); }}
          onNova={backend.standalone ? null : abrirNova}
          onExcluir={excluirAtiva}
        />
      )}
      aside={resumo && (
        <span>
          {[
            t("topicsNet.nWords", { count: resumo.nodes }),
            t("corpusNet.nLinks", { count: resumo.edges }),
            notaDeConexao(resumo, t),
          ].filter(Boolean).join(" · ")}
        </span>
      )}
      action={(ativa || !backend.standalone) && (<>
        <ConfigTrigger
          open={configOpen}
          onToggle={() => {
            if (configOpen) fechar();
            else { setCriando(!ativa); setConfigOpen(true); }
          }}
          title={t("corpusNet.configTitle")}
        >
          {(anchorRef) => (
          <NetworkConfigPopover
            open={configOpen}
            anchorRef={anchorRef}
            width={NETWORK_CONFIG_WIDTH_3COL}
            title={editando ? undefined : t("redes.newTitle")}
            onSubmit={aplicar}
            onClose={fechar}
          >
            <TotalWordNetConfig
              key={editando ? `r${ativa.id}` : "nova"}
              config={configDoForm}
              onChange={(cfg) => { formRef.current = cfg; }}
              standalone={backend.standalone}
              metricaTravada={editando}
              resumo={editando && resumo ? { nos: resumo.nodes, ligacoes: resumo.edges } : null}
            />
          </NetworkConfigPopover>
          )}
        </ConfigTrigger>
        {ativa && <MenuDaRede oQue={t("corpusNet.title")} comDados={!backend.standalone} />}
      </>)}
    >
      {!ativa && !backend.standalone && (
        <NetworkConfigPrompt onOpen={abrirNova}>
          {t("redes.emptyPrompt")}
        </NetworkConfigPrompt>
      )}

      {lado.redes.filter((r) => montadas.includes(r.id)).map((rede) => (
        <TotalWordNetView
          key={rede.id}
          backend={backend}
          availableTopics={availableTopics}
          rede={rede}
          visivel={rede.id === lado.ativa}
          onResumo={(r) => setResumos((s) => ({ ...s, [rede.id]: r }))}
        />
      ))}
    </PanelSection>
  );
}

export { TotalWordNetworks, configDaRedeDoCorpus };
