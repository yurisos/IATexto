// words_topic.jsx — redes de palavras restritas a um tópico (vis.js).
//
// O "+" cria uma rede, que vale para todos os tópicos e vira um card
// numerado no título ("1 · NPMI"), como no corpus.
//
// Física interativa via vis.js. O menu de controle reúne seletor de solver,
// sliders, rótulos e salvar imagem.

import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { decimal } from "../i18n/index.js";

import { CampoSlider, ConfigTrigger, PanelSection, SliderField } from "../orchestration/primitives.jsx";
import { numeroDeExibicao } from "../topicos.js";
import { EdgeInfoPanel, NodeInfoPanel, buildEdgeTooltip, buildNodeTooltip } from "./cards.jsx";
import { CONTRASTE_LIGACOES_PADRAO, corDaLigacao, escurecerCor, estiloDaPonte } from "./colors.js";
import { BlocoDeComunidades, ComAutomatico, NetworkConfigPopover, NetworkConfigPrompt } from "./config_popover.jsx";
import { FAIXAS_REDE_TOPICO, PARES_REDE_PALAVRAS, apertarConfigDaRede } from "./limites.js";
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
import { EdgeTextsModal, WordTextsModal } from "./modals.jsx";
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
import { VocabularyCoverage, useVocabularyLabel } from "../vocabulary_mask.jsx";

const NETWORK_CONFIG_DEFAULTS = {
  kind: "npmi",
  janela_contexto_rede: 5,
  arvore_maxima: true,
  ligacoes_complementares: false,
  min_count: 3,
  max_count: 0,
  percentil_min_ligacoes: 0,
  percentil_min_complementares: 50,
  identificar_comunidades: true,
  metodo_comunidades: "louvain",
  resolucao: 1,
  top_n_palavras: 50,
  min_scale: NODE_SCALE_DEFAULT.min,
  max_scale: NODE_SCALE_DEFAULT.max,
  min_scale_circulo: NODE_SCALE_DEFAULT.min,
  max_scale_circulo: NODE_SCALE_DEFAULT.max,
  label_scale: 12,
  centralidade_pos_mst: true,
  manter_conectada: true,
  // Vazios = automáticos (``automaticos.js``).
  min_edge_width: null,
  max_edge_width: null,
  contraste_ligacoes: null,
  formato_nodes: "box",
  showEdgeLabels: false,
};

// Config da rede de palavras do tópico completada com o padrão e dentro das
// faixas (``limites.js``): é o que o Aplicar grava e o que se lê do projeto.
function configDaRedeDoTopico(cfg) {
  return apertarConfigDaRede(
    semPadroesAntigos({ ...NETWORK_CONFIG_DEFAULTS, ...cfg }, PADROES_ANTIGOS_DAS_PALAVRAS),
    FAIXAS_REDE_TOPICO,
    PARES_REDE_PALAVRAS,
    NETWORK_CONFIG_DEFAULTS,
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

// Cor do tópico, ou o cinza-azulado quando ele não tem cor.
function corDoTopico(topicColor) {
  return topicColor || "#5a7a8c";
}

// Estilo dos nós na aparência ``ap``, todos na cor do tópico. Nó em caixa
// ou texto tem um tamanho só: o rótulo É o nó, e o par mín/máx o
// dimensiona. O círculo tem dois, e o rótulo dele não varia com a
// contagem: quem carrega a magnitude ali é o diâmetro. Cada formato lê o
// próprio par (``camposDaEscalaDaPalavra``).
function estiloDosNosDoTopico(nodes, topicColor, ap) {
  const d = NETWORK_CONFIG_DEFAULTS;
  const formato = ap.formato_nodes ?? d.formato_nodes;
  const [kMin, kMax] = camposDaEscalaDaPalavra(formato);
  const estilo = estiloDoNoDePalavra(formato, corDoTopico(topicColor), {
    tamanhoDoRotulo: ap.label_scale ?? d.label_scale,
    min: ap[kMin] ?? d[kMin],
    max: ap[kMax] ?? d[kMax],
    visibilidade: LABEL_VISIBILITY,
  });
  return nodes.map((_, i) => ({ id: i, shape: formato, ...estilo }));
}

// Estilo das ligações na aparência ``ap``. Espessura na régua com sinal
// (``scale.js``): o maior peso sem as pontes vai ao máximo, a ponte mais
// negativa ao mínimo.
function estiloDasLigacoesDoTopico(edges, topicColor, ap) {
  const cor = corDoTopico(topicColor);
  const larguraDoPeso = escalaDaLargura(edges, ap.min_edge_width ?? EDGE_WIDTH_OTHER_DEFAULT.min, ap.max_edge_width ?? EDGE_WIDTH_OTHER_DEFAULT.max);
  const traco = corDaLigacao(cor, ap.contraste_ligacoes ?? CONTRASTE_LIGACOES_PADRAO);
  const realce = escurecerCor(cor, 0.30);
  return edges.map((e, i) => ({ id: i, width: larguraDoPeso(e.weight), color: { color: traco, highlight: realce, hover: realce } }));
}

// Formulário de configuração da rede (inline — aparece antes da 1ª execução e ao reconfigurar).
//
// ``standalone``: no viewer exportado não há backend pra recalcular a
// rede — a coluna esquerda inteira (algoritmo/dados, todos enviados a
// ``topicWordNetworkQuery``/``globalWordNetworkQuery`` em api.js) some.
// A coluna direita (formato dos nós, escalas, contraste) é consumida só
// localmente por ``TopicWordNetworkVis`` e continua. O solver da física se
// troca no painel de física, não aqui. ``metricaTravada``: a rede já
// existe, e a métrica é parte da identidade dela. ``resumo`` (``{ nos,
// ligacoes }`` da rede na tela) dá os valores dos campos automáticos, que
// aparecem esmaecidos até o usuário escolher um.
function NetworkConfig({ config, onChange, standalone = false, metricaTravada = false, resumo = null }) {
  const { t } = useTranslation("network");
  const [form, setForm] = useState(() => configDaRedeDoTopico(config));
  useEffect(() => { onChange(form); }, [form]);
  const automaticos = automaticosDasPalavras(form, resumo);
  const valor = (k) => form[k] ?? automaticos[k];
  const [kMinNo, kMaxNo] = camposDaEscalaDaPalavra(form.formato_nodes);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const setNum = (k) => (e) => setForm((f) => ({ ...f, [k]: Number(e.target.value) }));
  const setCheck = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.checked }));
  // Config salva no localStorage (por projeto) pode vir de antes de um
  // ajuste de defaults — este botão repõe só escala (a do formato
  // escolhido) e aresta.
  const resetEscalaEArestas = () => setForm((f) => ({
    ...f,
    [kMinNo]: NETWORK_CONFIG_DEFAULTS[kMinNo],
    [kMaxNo]: NETWORK_CONFIG_DEFAULTS[kMaxNo],
    min_edge_width: NETWORK_CONFIG_DEFAULTS.min_edge_width,
    max_edge_width: NETWORK_CONFIG_DEFAULTS.max_edge_width,
    contraste_ligacoes: NETWORK_CONFIG_DEFAULTS.contraste_ligacoes,
  }));

  const labelSt = { display: "block", fontSize: 11, color: "var(--ink-3)", marginBottom: 3, textTransform: "uppercase", letterSpacing: "0.05em" };
  const inputSt = { width: "100%", boxSizing: "border-box", fontFamily: "var(--mono)", fontSize: 12, padding: "4px 6px", border: "1px solid var(--border)", borderRadius: 3 };
  const fieldSt = { marginBottom: 10 };
  const checkSt = { display: "flex", alignItems: "center", gap: 7, marginBottom: 10, fontSize: 12, color: "var(--ink-2)", cursor: "pointer" };
  const resetLinkSt = { background: "none", border: "none", cursor: "pointer", color: "var(--ink-3)", fontSize: 10, padding: 0, textDecoration: "underline" };

  return (
    // Mesmo agrupamento por conceito das outras duas redes: esquerda =
    // algoritmo/dados, direita = aparência.
    <div style={{ display: "grid", gridTemplateColumns: standalone ? "minmax(0,1fr)" : "minmax(0,1fr) minmax(0,1fr)", gap: "0 28px" }}>
        {/* Coluna esquerda — dados/algoritmo, tudo backend-dependente: some inteira em standalone. */}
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
            <input type="number" min={0} max={20} style={inputSt} value={form.janela_contexto_rede} onChange={setNum("janela_contexto_rede")} />
          </div>

          <div style={fieldSt}>
            <span style={labelSt}>{t("form.topNWords")}</span>
            <input type="number" min={0} max={500} style={inputSt} value={form.top_n_palavras} onChange={setNum("top_n_palavras")} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8, ...fieldSt }}>
            <div>
              <span style={labelSt}>{t("form.minCount")}</span>
              <input type="number" min={1} style={inputSt} value={form.min_count} onChange={setNum("min_count")} />
            </div>
            <div>
              <span style={labelSt}>{t("form.maxCount")}</span>
              <input type="number" min={0} style={inputSt} value={form.max_count} onChange={setNum("max_count")} />
            </div>
          </div>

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
            <BlocoDeComunidades
              metodo={form.metodo_comunidades}
              resolucao={form.resolucao}
              onMetodo={set("metodo_comunidades")}
              onResolucao={set("resolucao")}
              inputSt={inputSt}
              labelSt={labelSt}
            />
          )}
        </div>
        )}

        {/* Coluna direita — aparência, consumida só localmente. */}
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

          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 2 }}>
            <button type="button" style={resetLinkSt} data-tab-skip onClick={resetEscalaEArestas} title={t("form.resetScaleEdgesHint")}>{t("form.resetDefault")}</button>
          </div>
          <SliderField label={t("form.minNodeScale")} value={form[kMinNo]} onChange={set(kMinNo)} min={NODE_SCALE_SLIDER.min} max={NODE_SCALE_SLIDER.max} />
          <SliderField label={t("form.maxNodeScale")} value={form[kMaxNo]} onChange={set(kMaxNo)} min={NODE_SCALE_SLIDER.min} max={NODE_SCALE_SLIDER.max} />
          <ComAutomatico automatico={form.min_edge_width == null}>
            <SliderField label={t("form.minEdgeWidth")} value={valor("min_edge_width")} onChange={set("min_edge_width")} min={EDGE_WIDTH_SLIDER.min} max={EDGE_WIDTH_SLIDER.max} step={EDGE_WIDTH_STEP} float />
          </ComAutomatico>
          <ComAutomatico automatico={form.max_edge_width == null}>
            <SliderField label={t("form.maxEdgeWidth")} value={valor("max_edge_width")} onChange={set("max_edge_width")} min={EDGE_WIDTH_SLIDER.min} max={EDGE_WIDTH_SLIDER.max} step={EDGE_WIDTH_STEP} float />
          </ComAutomatico>
          <ComAutomatico automatico={form.contraste_ligacoes == null}>
            <SliderField label={t("form.edgeContrast")} value={valor("contraste_ligacoes")} onChange={set("contraste_ligacoes")} min={0} max={1} step={0.05} float />
          </ComAutomatico>
        </div>
      </div>
  );
}

// Rede vis.js de um tópico, com as interações do app.
// ``escopoVista`` é a vista desta rede neste tópico (``topico.r<id>.<n>``)
// e ``grupoFiltros`` o grupo que compartilha filtros entre os tópicos.
function TopicWordNetworkVis({ data, topicColor, config, backend, topicN, availableTopics, vocabMap, vista, escopoVista, grupoFiltros, redeId = null }) {
  const { t } = useTranslation("network");
  const containerRef = useRef(null);
  const networkRef = useRef(null);
  const visNodesRef = useRef(null);
  const aoAreaRef = useRef(null);
  const alternarRef = useRef(null);
  const sairRef = useRef(null);
  const selecaoRef = useRef([]);
  const voltaRef = useRef(null);
  const highlightRef = useRef(null);
  const { menus, alternarMenu, fecharMenus, algumAberto } = useMenusLaterais();
  const larguraFiltros = useLarguraDoMenu("esquerda");
  const larguraConfig = useLarguraDoMenu("direita");
  const [selectedNode, setSelectedNode] = useState(null);
  const [edgePanel, setEdgePanel] = useState(null);
  const [wordModalNode, setWordModalNode] = useState(null);
  const [edgeModalData, setEdgeModalData] = useState(null);
  // Fechar o cartão não desfaz a seleção: o realce por vizinhança é
  // metade do motivo de ter clicado no nó, e some junto com o cartão
  // quando os dois são o mesmo estado. Sair do nó pede um segundo
  // clique no fundo.
  const [cartaoOculto, setCartaoOculto] = useState(false);
  const cartaoVisivelRef = useRef(false);

  const resumoDaRede = { nos: data?.nodes?.length ?? 0, ligacoes: data?.edges?.length ?? 0 };
  const aparenciaDaRede = useAparencia(
    comAutomaticos(config, automaticosDasPalavras(config, resumoDaRede), PARES_REDE_PALAVRAS),
    CAMPOS_DE_APARENCIA,
  );
  const { solver, params, congelado, exportScale, enquadramento, showEdgeLabels } = vista;
  // A impressão da rede fica no termo CANÔNICO: é a chave dos layouts
  // persistidos, e trocar a máscara não pode invalidar a disposição salva.
  const impressao = React.useMemo(() => impressaoDaRede(data, (n) => n.word), [data]);
  const rotularTermo = useVocabularyLabel();
  const termosDesenhados = React.useMemo(() => (data?.nodes || []).map((n) => n.word), [data]);
  const escopoPos = escopoVista;
  // Janela em que a coocorrência e o NPMI do par foram contados (card).
  const janela = config?.janela_contexto_rede ?? NETWORK_CONFIG_DEFAULTS.janela_contexto_rede;
  // A rede só monta com o layout lido e a física salva já aplicada.
  const vistaPronta = useLayoutsDaRede(backend, escopoPos) && vista.pronta;
  const { memoriaRef, congelamentoInicial, comprimentos } = useFisicaDaRede(networkRef, {
    solver, params, influencia: vista.influencia, congelado, setCongelado: vista.setCongelado,
    escalaDaMola: escalaDaMolaDasPalavras(aparenciaDaRede.aparencia),
  });

  // O grupo que compartilha filtros é a MESMA rede nos outros tópicos
  // porque o corte de peso é relativo à faixa observada, e uma rede tem uma
  // métrica só — generalizar entre métricas daria um recorte com cara de
  // igual e conteúdo diferente.
  const grupoDeFiltros = grupoFiltros;

  const {
    filtros,
    setFiltros,
    ativo: filtroAtivo,
    limpar: limparFiltros,
    compartilhado,
    setCompartilhado,
  } = useNetworkFilters(escopoPos, backend?.project?.id, grupoDeFiltros, data?.model_version);
  const idsDeComunidade = React.useMemo(() => comunidadesDaRede(data), [data]);
  const tiposDeAresta = React.useMemo(() => tiposDeLigacao(data), [data]);
  // Sem bolinha: aqui todo nó é da cor do tópico, e um ponto colorido por
  // comunidade prometeria no painel uma distinção que o desenho não faz.
  const corDaComunidade = React.useCallback(() => null, []);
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
  // Os rótulos por um ref no efeito que constrói a rede: pô-los nas
  // dependências dele remontaria a rede a cada renomeação, jogando fora
  // disposição, enquadramento e realce. O efeito que reescreve os títulos
  // cobre as renomeações; o ref cobre as reconstruções, que de outro modo
  // voltariam ao hover sem o nome da comunidade.
  const rotulosRef = useRef(rotulos);
  rotulosRef.current = rotulos;

  const categoriasDeAresta = React.useMemo(() => categoriasDeLigacao(data), [data]);

  // Modal de textos do tópico contendo a palavra. Caminho único do
  // clique e do link do card, para que os dois abram o mesmo. Devolve se
  // abriu: sem modal, o clique abre o card no lugar.
  const openWordTexts = (nodeIdx) => {
    const n = data?.nodes?.[nodeIdx];
    const network = networkRef.current;
    if (!n || !network) return false;
    containerRef.current?.classList.add("vis-modal-open");
    setSelectedNode(null);
    setEdgePanel(null);
    setWordModalNode(n);
    return true;
  };

  // Modal de coocorrência dos dois termos. Caminho único do clique na
  // aresta e do link do card; devolve se abriu.
  const openEdgeTexts = (edgeId) => {
    // Coocorrência de par nunca tem texto no viewer exportado, nem
    // recortada por este tópico: ``staticApi.getEdgeTexts`` rejeita
    // sempre, porque o pacote não embute índice de coocorrência nenhum
    // (ver ``staticApi.js``). Não abre um modal fadado a "nenhum texto".
    if (backend?.standalone) return false;
    const e = data?.edges?.[edgeId];
    const nodeA = e ? data.nodes[e.source] : null;
    const nodeB = e ? data.nodes[e.target] : null;
    if (!nodeA || !nodeB) return false;
    setSelectedNode(null);
    setEdgePanel(null);
    setEdgeModalData({ wordA: nodeA.word, wordB: nodeB.word, n: e.n_docs ?? null });
    return true;
  };

  // Monta a rede vis.js (remonta se os dados ou a cor do tópico mudam; a
  // aparência muda na rede viva)
  useEffect(() => {
    if (!containerRef.current || !data || !vistaPronta) return;

    const aparencia = aparenciaDaRede.ref.current;
    const estiloDosNos = estiloDosNosDoTopico(data.nodes, topicColor, aparencia);
    const estiloDasLigacoes = estiloDasLigacoesDoTopico(data.edges, topicColor, aparencia);

    const layoutSalvo = lerLayout(escopoPos, backend?.project?.id, impressao);
    const nasceCongelada = congelamentoInicial(layoutSalvo);

    const visNodes = new VisDataSet(
      data.nodes.map((n, i) => ({
        id: i,
        label: rotularTermo(n.word),
        value: n.count || 1,
        title: buildNodeTooltip(n, topicColor, vocabMap?.get(n.word.toLowerCase()), "topic", {
          comunidade: { nomes: rotulosRef.current },
          rotularTermo,
        }),
        ...estiloDosNos[i],
      }))
    );
    visNodesRef.current = visNodes;

    aplicarPosicoes(visNodes, layoutSalvo?.posicoes);

    // O comprimento segue a fração do maior peso, sem as pontes.
    const fracaoDoPeso = fracaoDoMaior(data.edges.filter((e) => !e.bridge).map((e) => e.weight));
    const visEdges = new VisDataSet(
      data.edges.map((e, i) => ({
        id: i,
        from: e.source,
        to: e.target,
        ...estiloDasLigacoes[i],
        label: e.label ?? "",
        title: buildEdgeTooltip(
          { ...e, kind: config?.kind },
          {
            from: rotularTermo(data.nodes[e.source]?.word),
            to: rotularTermo(data.nodes[e.target]?.word),
            janela,
            cor: topicColor,
            semTextos: Boolean(backend?.standalone),
          }
        ),
        scaling: { label: { enabled: false, ...LABEL_VISIBILITY } },
        smooth: { type: "continuous" },
        ...(e.bridge ? estiloDaPonte(e.weight) : {}),
      }))
    );

    // Comprimento pela fração do peso (a mesma da espessura), com o sinal
    // da ponte negativa; as pontes entram na física.
    const fracaoDoComprimento = fracaoComSinal(fracaoDoPeso);
    comprimentos.conectar(visEdges, data.edges.map((e, i) => ({ id: i, w: fracaoDoComprimento(e.weight) })));

    const options = {
      edges: {
        font: {
          size: showEdgeLabels ? 11 : 0,
          strokeWidth: 5,
          color: "#888",
          background: "rgba(255,255,255,0.7)",
          face: FAMILIA_SANS,
        },
      },
      physics: {
        enabled: !nasceCongelada,
        solver: solver,
        forceAtlas2Based: { ...PHYSICS_DEFAULTS.forceAtlas2Based },
        barnesHut: { ...PHYSICS_DEFAULTS.barnesHut },
        repulsion: { ...PHYSICS_DEFAULTS.repulsion },
        // Aplica já na construção os parâmetros salvos do solver ativo; sem
        // isso a rede nasce com os defaults e só é corrigida no efeito
        // seguinte, com um solavanco visível no layout.
        [solver]: { ...(PHYSICS_DEFAULTS[solver] || {}), ...params },
      },
      layout: LAYOUT_INICIAL,
      interaction: {
        hover: true,
        hoverConnectedEdges: true,
        selectConnectedEdges: false,
      },
    };

    const network = new VisNetwork(
      containerRef.current,
      { nodes: visNodes, edges: visEdges },
      options
    );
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
              kind: config?.kind,
              par: { from: rotularTermo(na.word), to: rotularTermo(nb.word), fromColor: topicColor, toColor: topicColor, janela },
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
    // O efeito de física e o da aparência os aplicam na rede viva.
  }, [data, topicColor, vistaPronta]);

  useAplicarAparencia(aparenciaDaRede, (aparencia) => {
    highlightRef.current?.reestilizar(
      estiloDosNosDoTopico(data.nodes, topicColor, aparencia),
      estiloDasLigacoesDoTopico(data.edges, topicColor, aparencia),
    );
  });

  // Reescreve os tooltips quando chega o mapa de vocabulário (fetch
  // async) e quando muda o rótulo de uma comunidade — o hover mostra o
  // rótulo corrente, que o usuário renomeia sem que a rede seja
  // remontada. Refazer a rede a cada renomeação jogaria fora a
  // disposição, o enquadramento e o realce.
  useEffect(() => {
    if (!visNodesRef.current || !data?.nodes) return;
    visNodesRef.current.update(
      data.nodes.map((n, i) => ({
        id: i,
        title: buildNodeTooltip(n, topicColor, vocabMap?.get(n.word.toLowerCase()), "topic", {
          comunidade: { nomes: rotulos },
          rotularTermo,
        }),
      }))
    );
  }, [vocabMap, data, topicColor, rotulos, rotularTermo]);

  // Atualiza visibilidade dos rótulos de arestas
  useEffect(() => {
    if (!networkRef.current) return;
    networkRef.current.setOptions({
      edges: { font: { size: showEdgeLabels ? 11 : 0 } },
    });
  }, [showEdgeLabels]);

  const drawNodeInfoCard = (ctx, node, color, s) => {
    const x = 10 * s, y = 10 * s;
    const padX = 14 * s, padY = 12 * s;
    const hasStats = node.centrality_degree != null;
    const gapLabelVal = 8 * s;

    const par = (chave) =>
      `${decimal(node[`${chave}_raw`] ?? 0, 3)} | ${decimal(node[chave] ?? 0, 3)}`;
    const rows = hasStats ? [
      [t("centrality.degree"), par("centrality_degree")],
      [t("centrality.strength"), par("centrality_strength")],
      [t("centrality.opsahl"), par("centrality_opsahl")],
      [t("centrality.closeness"), par("centrality_closeness")],
      [t("centrality.betweenness"), par("centrality_betweenness")],
      [t("centrality.eigenvector"), par("centrality_eigenvector")],
    ] : [];

    // Medir larguras para calcular cardW dinamicamente
    ctx.font = `bold ${14 * s}px ${FAMILIA_SANS}, sans-serif`;
    const palavra = rotularTermo(node.word).toUpperCase();
    const wordW = ctx.measureText(palavra).width;
    ctx.font = `${11 * s}px ${FAMILIA_SANS}, sans-serif`;
    const countW = ctx.measureText(`n = ${node.count}`).width;
    let contentW = wordW + 7 * s + countW;

    if (hasStats) {
      ctx.font = `bold ${9 * s}px ${FAMILIA_SANS}, sans-serif`;
      contentW = Math.max(contentW, ctx.measureText(t("centrality.header")).width);
      ctx.font = `${11 * s}px ${FAMILIA_SANS}, sans-serif`;
      rows.forEach(([label, val]) => {
        const rowW = ctx.measureText(label + ":").width + gapLabelVal + ctx.measureText(val).width;
        contentW = Math.max(contentW, rowW);
      });
    }

    const cardW = contentW + 2 * padX;
    const cardH = hasStats ? 150 * s : 46 * s;

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.18)";
    ctx.shadowBlur = 10 * s;
    ctx.shadowOffsetY = 3 * s;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 6 * s);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 6 * s);
    ctx.stroke();

    // Título e contagem
    const titleY = y + padY + 13 * s;
    ctx.font = `bold ${14 * s}px ${FAMILIA_SANS}, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(palavra, x + padX, titleY);
    ctx.font = `${11 * s}px ${FAMILIA_SANS}, sans-serif`;
    ctx.fillStyle = "#888888";
    ctx.fillText(`n = ${node.count}`, x + padX + wordW + 7 * s, titleY);

    if (hasStats) {
      const divY = y + 36 * s;
      ctx.strokeStyle = color + "44";
      ctx.lineWidth = 1 * s;
      ctx.beginPath();
      ctx.moveTo(x + padX, divY);
      ctx.lineTo(x + cardW - padX, divY);
      ctx.stroke();

      ctx.font = `bold ${9 * s}px ${FAMILIA_SANS}, sans-serif`;
      ctx.fillStyle = "#666666";
      ctx.fillText(t("centrality.header"), x + padX, divY + 13 * s);

      const rowH = 22 * s;
      rows.forEach(([label, val], i) => {
        const ry = divY + 36 * s + i * rowH;
        ctx.font = `${11 * s}px ${FAMILIA_SANS}, sans-serif`;
        ctx.fillStyle = "#888888";
        const labelW = ctx.measureText(label + ":").width;
        ctx.fillText(label + ":", x + padX, ry);
        ctx.fillStyle = "#222222";
        ctx.fillText(val, x + padX + labelW + gapLabelVal, ry);
      });
    }
  };

  // ``fator`` chega do exportador porque pode ser menor que o pedido em
  // telas de alta densidade — o cartão precisa acompanhar a escala real do
  // desenho, senão sai desproporcional.
  // Os filtros repintam pelo mesmo caminho do realce — os dois disputam
  // ``opacity`` e ``font.color``, e quem pinta é um só. Este efeito vem
  // DEPOIS do que constrói a rede: a cada remontagem o realce nasce sem
  // recorte, e é aqui que ele o recebe de volta.
  useEffect(() => {
    highlightRef.current?.setRecorte(criarRecorte(data, filtros));
  }, [data, filtros]);

  const nomeBase = [
    t("exports:files.wordNetworkImage"),
    `t${String(numeroDeExibicao(topicN)).padStart(2, "0")}`,
    data?.kind,
  ];

  const handleSave = () => {
    exportNetworkPng(networkRef.current, {
      filename: nomeDeArquivo(nomeBase, "png"),
      scale: exportScale,
      enquadrarTudo: enquadramento === "inteira",
      overlay: (ctx, densidade) => {
        if (cartaoNaTela) {
          drawNodeInfoCard(ctx, selectedNode, topicColor || "#5a7a8c", densidade);
        }
      },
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
  const cartaoNaTela = Boolean(selectedNode) && !cartaoOculto && !wordModalNode;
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
    exportarDados: (formato, modo) => backend.api.downloadTopicWordNetworkData(
      backend.project.id, topicN, formato, config, rotulos, { modo, rede: redeId },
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
          compartilhado={compartilhado}
          setCompartilhado={setCompartilhado}
        />
      </LateralMenu>
      {cartaoNaTela && (
        <NodeInfoPanel
          centralityBase={data?.centrality_base}
          node={selectedNode}
          scope="topic"
          topicColor={topicColor}
          comunidade={{ nomes: rotulos }}
          vocabRow={vocabMap?.get(selectedNode.word.toLowerCase())}
          onClose={() => setCartaoOculto(true)}
          onOpenTexts={() => openWordTexts(selectedNode._idx)}
        />
      )}
      {edgePanel && !edgeModalData && (
        <EdgeInfoPanel
          edge={edgePanel}
          par={edgePanel.par}
          onClose={() => setEdgePanel(null)}
          // Coocorrência nunca tem texto no viewer exportado (comentário em
          // ``openEdgeTexts``) — sem o botão ali.
          onOpenTexts={backend?.standalone ? null : () => openEdgeTexts(edgePanel.id)}
        />
      )}
      {wordModalNode && backend && (
        <WordTextsModal
          backend={backend}
          availableTopics={availableTopics}
          topicN={topicN}
          node={wordModalNode}
          topicColor={topicColor}
          onClose={() => {
            setWordModalNode(null);
            containerRef.current?.classList.remove("vis-modal-open");
          }}
        />
      )}
      {edgeModalData && backend && (
        <EdgeTextsModal
          backend={backend}
          topicN={topicN}
          edge={edgeModalData}
          janela={janela}
          topicColor={topicColor}
          onClose={() => { setEdgeModalData(null); }}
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

// Carrega dados e renderiza uma única rede de palavras conforme configuração.
// ``onResumo`` recebe o tamanho da rede ({nodes, edges}), ou null enquanto
// não há rede, para o cabeçalho da seção. ``redeId`` vai ao backend, que
// grava o resultado e o devolve sem recalcular na próxima vez.
function TopicWordNetworkKind({ backend, topicN, config, redeId, escopoVista, grupoFiltros, topicColor, availableTopics, vista, onResumo }) {
  const { t } = useTranslation("network");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [vocabMap, setVocabMap] = useState(null);

  const projectId = backend?.project?.id;
  const configKey = JSON.stringify({ topicN, config: chaveSemAparencia(config, CAMPOS_FORA_DO_CALCULO), redeId });

  useEffect(() => {
    if (!projectId || topicN == null) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    backend.api
      .getTopicWordNetwork(projectId, topicN, config, redeId)
      .then((d) => { if (!cancelled) { setData(d); setLoading(false); } })
      .catch((e) => { if (!cancelled) { setError(e.message || String(e)); setLoading(false); } });
    return () => { cancelled = true; };
  }, [projectId, configKey]);

  // Fetch de vocabulário independente — acionado só quando o tópico muda
  useEffect(() => {
    if (!projectId || topicN == null) return;
    let cancelled = false;
    setVocabMap(null);
    backend.api
      .getTopicVocabulary(projectId, topicN)
      .then((res) => {
        if (!cancelled)
          setVocabMap(new Map(res.rows.map((r) => [r.palavra.toLowerCase(), r])));
      })
      .catch(() => { if (!cancelled) setVocabMap(null); });
    return () => { cancelled = true; };
  }, [projectId, topicN]);

  useEffect(() => {
    onResumo?.(data?.nodes?.length ? {
      nodes: data.nodes.length,
      edges: data.edges?.length ?? 0,
      n_components: data.n_components,
      n_bridges: data.n_bridges,
      modularity: data.modularity,
    } : null);
  }, [data]);

  if (loading) return <div className="nota-painel">{t("topicNet.loadingNetwork")}</div>;
  if (error) return <div style={{ padding: 16, color: "var(--error)", fontSize: 12 }}>{error}</div>;
  if (!data || !data.nodes?.length) return <div style={{ padding: 16, color: "var(--ink-3)", fontSize: 12 }}>{t("topicNet.emptyNetwork")}</div>;

  return <TopicWordNetworkVis data={data} topicColor={topicColor} config={config} backend={backend} topicN={topicN} availableTopics={availableTopics} vocabMap={vocabMap} vista={vista} escopoVista={escopoVista} grupoFiltros={grupoFiltros} redeId={redeId} />;
}

// Uma rede de palavras do tópico. A vista é por tópico
// (``topico.r<id>.<n>``); a física e o filtro compartilhado valem para
// todos os tópicos da mesma rede (``escoposDaRede``).
function TopicWordNetView({ backend, topicN, topicColor, availableTopics, rede, visivel, onResumo }) {
  const config = configDaRedeDoTopico(rede.config);
  const escopos = escoposDaRede("topico", rede.id, topicN);
  // Física, preferências de exportação e congelamento vêm juntos: são o
  // estado da VISTA, e passá-los um a um por três níveis de componente
  // era uma dúzia de props que só existiam para chegar ao fim da linha.
  const vista = useNetworkPhysics(escopos.fisica, backend, {
    solver: "forceAtlas2Based",
    showEdgeLabels: config.showEdgeLabels,
  });
  return (
    <div className="r7-fill-col" style={{ display: visivel ? undefined : "none" }}>
      <TopicWordNetworkKind
        backend={backend}
        topicN={topicN}
        config={config}
        redeId={rede.id}
        escopoVista={escopos.vista}
        grupoFiltros={escopos.grupo}
        topicColor={topicColor}
        availableTopics={availableTopics}
        vista={vista}
        onResumo={onResumo}
      />
    </div>
  );
}

// Componente raiz das redes de palavras do tópico: os cards ("1 · NPMI"),
// o "+" e a rede ativa, aplicada ao tópico selecionado.
// Trocar de tópico mantém a rede
// ativa. ``lado`` mora em vizConfigs, no pai, e ``onLado`` recebe o lado
// novo ou uma função do lado atual para o novo. As três últimas redes
// vistas ficam montadas.
function TopicWordNetworks({ backend, topicN, topicColor, availableTopics, lado, onLado, configOpen, setConfigOpen }) {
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
  const excluir = useExcluirRede(backend, "topico");

  // Estado corrente do formulário, mantido fora do React: o popover é quem
  // dispara o envio, e assim o formulário continua sendo só campos.
  const formRef = useRef(null);
  const editando = Boolean(ativa) && !criando;
  const fechar = () => { setConfigOpen(false); setCriando(false); };
  const abrirNova = () => { setCriando(true); setConfigOpen(true); };
  const aplicar = () => {
    const cfg = configDaRedeDoTopico(formRef.current);
    if (editando) onLado((atual) => atualizarRede(atual, ativa.id, cfg));
    else onLado((atual) => criarRede(atual, cfg));
  };
  // A rede nova parte da config da ativa (o caso comum é variar um
  // parâmetro dela).
  const configDoForm = configDaRedeDoTopico(ativa?.config);
  const excluirAtiva = ativa && !backend.standalone
    ? () => { fechar(); excluir(ativa, () => onLado((atual) => excluirRede(atual, ativa.id))); }
    : null;

  return (
    <PanelSection
      fill
      title={t("topicNet.title")}
      help={t("topicNet.help", { returnObjects: true })}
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
          title={t("topicNet.configTitle")}
        >
          {(anchorRef) => (
          <NetworkConfigPopover
            open={configOpen}
            anchorRef={anchorRef}
            title={editando ? undefined : t("redes.newTitle")}
            onSubmit={aplicar}
            onClose={fechar}
          >
            <NetworkConfig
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
        {ativa && <MenuDaRede oQue={t("topicNet.title")} comDados={!backend.standalone} />}
      </>)}
    >
      {!ativa && !backend.standalone && (
        <NetworkConfigPrompt onOpen={abrirNova}>
          {t("redes.emptyPrompt")}
        </NetworkConfigPrompt>
      )}

      {topicN != null && lado.redes.filter((r) => montadas.includes(r.id)).map((rede) => (
        <TopicWordNetView
          key={rede.id}
          backend={backend}
          topicN={topicN}
          topicColor={topicColor}
          availableTopics={availableTopics}
          rede={rede}
          visivel={rede.id === lado.ativa}
          onResumo={(r) => setResumos((s) => ({ ...s, [rede.id]: r }))}
        />
      ))}
    </PanelSection>
  );
}

export { TopicWordNetworks, configDaRedeDoTopico };
