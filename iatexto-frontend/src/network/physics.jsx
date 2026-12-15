// physics.jsx — parâmetros e painel de controle da simulação física.
//
// Os nomes dos parâmetros são os da API do vis.js. O painel é o mesmo nas
// três redes e reúne o que governa a VISUALIZAÇÃO da rede montada:
// congelar, o solver e seus parâmetros, e os rótulos das ligações.
//
// O que muda a rede EM SI (vocabulário, cortes, comunidades) segue no
// formulário de configuração, que remonta tudo no backend; o que muda os
// DADOS que aparecem, no menu de filtros.

import React from "react";
import { useTranslation } from "react-i18next";

import { EditableNumber, Trilho } from "../orchestration/primitives.jsx";
import { DEFAULT_EXPORT_SCALE } from "./export.js";
import { guardarFisica, lerFisica, useLayoutsDaRede, vistasSaoFixas } from "./layout_store.js";

// Defaults físicos, com os nomes de parâmetro do vis.js. Medidos em redes
// de 12 a 200 nós, esparsas e densas, nos formatos ponto, caixa, texto e
// nuvem, buscando nós sem sobreposição com a massa pelo tamanho
// (``massa_dos_nos.js``). No BarnesHut a rigidez de 1 vence qualquer
// gravidade e junta os nós num bolo: a rigidez baixa é o que deixa a
// repulsão abrir espaço. O Repulsion não usa massa, e a distância dos nós
// é a única defesa dele contra a sobreposição. A estabilidade (``damping``)
// fica em 3: abaixo de 1 os nós balançam sem parar, e com a massa pelo
// tamanho os nós grandes guardam mais inércia e pedem um freio maior.
const PHYSICS_DEFAULTS = {
  forceAtlas2Based: {
    gravitationalConstant: -150,
    centralGravity: 0.05,
    springLength: 40,
    springConstant: 1.0,
    damping: 3,
    avoidOverlap: 0.3,
  },
  barnesHut: {
    gravitationalConstant: -10000,
    centralGravity: 0.3,
    springLength: 40,
    springConstant: 0.1,
    damping: 3,
    avoidOverlap: 0.3,
  },
  repulsion: {
    centralGravity: 0.3,
    nodeDistance: 250,
    springLength: 40,
    springConstant: 0.03,
    damping: 3,
  },
};

// Influência do peso no comprimento das ligações, de 0 a 1 (0 = todas com o
// comprimento da mola). Vale para os três modos: não é parâmetro do solver.
const INFLUENCIA_PADRAO = 0.5;

// Posições de partida reprodutíveis: o vis sorteia as dos nós sem posição
// salva antes do Kamada–Kawai inicial, e sem semente a primeira abertura
// saía diferente a cada vez.
const LAYOUT_INICIAL = { randomSeed: 42 };

// Comprimento de repouso de uma ligação. ``w`` é o peso como fração do
// maior do tipo, sem as pontes (a mesma da espessura), com sinal. A mola é
// o comprimento da ligação mais forte; com α = 1 a mais fraca fica 4×
// mais longa. A negativa (ponte de similaridade abaixo de zero) continua a
// escala com inclinação menor, 4× a 6×: nunca mais curta que uma positiva,
// sem salto em zero e sem saturar. Linear e limitada, em vez de mola/w^α,
// que explode com w pequeno.
function comprimentoDaLigacao(mola, alfa, w) {
  const p = Number.isFinite(w) ? w : 1;
  if (p < 0) return mola * (1 + 3 * alfa + 2 * alfa * Math.min(1, -p));
  return mola * (1 + 3 * alfa * (1 - Math.min(1, p)));
}

// Fração do maior com o sinal do peso, para ``comprimentoDaLigacao``:
// ``fracao`` é a de ``fracaoDoMaior`` (sobre o módulo).
function fracaoComSinal(fracao) {
  return (peso) => (Number(peso) < 0 ? -fracao(peso) : fracao(peso));
}

// Comprimento de cada ligação da rede montada, refeito quando a mola ou a
// influência mudam: com ``length`` por aresta o vis ignora o
// ``springLength`` do solver. A rede chama ``conectar`` com o DataSet das
// arestas, a lista ``[{ id, w }]`` e, opcionalmente, um acréscimo por
// aresta (o raio dos nós em nuvem, somado depois da proporção: ela vale
// para o vão entre as bordas).
function useComprimentosDasLigacoes(mola, alfa) {
  const atualRef = React.useRef({ mola, alfa });
  atualRef.current = { mola, alfa };
  const redeRef = React.useRef(null);

  const aplicar = () => {
    const rede = redeRef.current;
    if (!rede) return;
    const { mola: m, alfa: a } = atualRef.current;
    rede.edges.update(rede.ligacoes.map(({ id, w }) => ({
      id, length: comprimentoDaLigacao(m, a, w) + (rede.acrescimo?.(id) ?? 0),
    })));
  };

  React.useEffect(aplicar, [mola, alfa]);

  return React.useMemo(() => ({
    conectar(edges, ligacoes, acrescimo = null) {
      redeRef.current = { edges, ligacoes, acrescimo };
      aplicar();
    },
    soltar() { redeRef.current = null; },
  }), []);
}

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

// Formatos anteriores de persistência, por escopo: a rede de tópicos
// guardava três chaves separadas e não salvava os rótulos de aresta; as de
// palavras guardavam um objeto só, em chaves de nomes distintos. Lidos uma
// vez, para não descartar a física que o usuário já tinha ajustado.
function readLegacyPhysics(scope, projectId) {
  if (scope === "topicos") {
    const base = `iatexto.netphys.topicos.${projectId}`;
    return {
      solver: readJson(`${base}.solver`),
      params: readJson(`${base}.params`),
      exportScale: readJson(`${base}.exportScale`),
    };
  }
  if (scope === "corpus") return readJson(`iatexto.totalnetphys.${projectId}`);
  if (scope === "topico") return readJson(`iatexto.netphys.${projectId}`);
  return null;
}

// Física salva do grupo de redes: a do projeto e, na falta dela, a que o
// formato anterior deixou no localStorage — adotada aqui e gravada no
// projeto na primeira mudança de estado.
function lerFisicaSalva(scope, projectId) {
  return (
    lerFisica(projectId, `fisica.${scope}`) ??
    readJson(`iatexto.netphys.${scope}.${projectId}`) ??
    readLegacyPhysics(scope, projectId) ??
    {}
  );
}

// Valores de partida a partir do que foi salvo, com defaults.
function valoresDaFisica(saved, fallback) {
  const solver = saved.solver || fallback.solver || "forceAtlas2Based";
  return {
    solver,
    params: saved.params ?? { ...(PHYSICS_DEFAULTS[solver] ?? PHYSICS_DEFAULTS.forceAtlas2Based) },
    influencia: saved.influencia ?? INFLUENCIA_PADRAO,
    showEdgeLabels: saved.showEdgeLabels ?? fallback.showEdgeLabels ?? false,
    exportScale: saved.exportScale ?? DEFAULT_EXPORT_SCALE,
    enquadramento: saved.enquadramento ?? "atual",
  };
}

// Física e preferências de vista de um grupo de redes, gravadas na pasta
// do projeto (escopo ``fisica.<scope>`` de ``layout_store.js``), para
// viajarem no pacote e na duplicação. ``scope`` separa as três redes, que
// senão dividiriam os mesmos ajustes. ``fallback`` cobre valores que ainda
// venham do formulário de configuração.
//
// ``pronta`` só vira verdadeira no render em que os valores salvos já
// estão no estado: a rede é filha, e o efeito dela roda antes do deste
// hook — montada com a leitura recém-chegada mas o estado ainda antigo,
// nasceria com a física padrão e levaria um solavanco logo em seguida.
function useNetworkPhysics(scope, backend, fallback = {}) {
  const projectId = backend?.project?.id;
  const escopo = `fisica.${scope}`;
  const lida = useLayoutsDaRede(backend, escopo);
  const [inicial] = React.useState(() => valoresDaFisica(lida ? lerFisicaSalva(scope, projectId) : {}, fallback));
  const [aplicada, setAplicada] = React.useState(lida);

  const [solver, setSolverState] = React.useState(inicial.solver);
  const [params, setParams] = React.useState(inicial.params);
  const [influencia, setInfluenciaState] = React.useState(inicial.influencia);
  const [showEdgeLabels, setShowEdgeLabels] = React.useState(inicial.showEdgeLabels);
  const [exportScale, setExportScale] = React.useState(inicial.exportScale);
  const [enquadramento, setEnquadramento] = React.useState(inicial.enquadramento);

  React.useEffect(() => {
    if (!lida || aplicada) return;
    const salvos = valoresDaFisica(lerFisicaSalva(scope, projectId), fallback);
    setSolverState(salvos.solver);
    setParams(salvos.params);
    setInfluenciaState(salvos.influencia);
    setShowEdgeLabels(salvos.showEdgeLabels);
    setExportScale(salvos.exportScale);
    setEnquadramento(salvos.enquadramento);
    setAplicada(true);
  }, [lida, aplicada, scope, projectId]);
  // Congelar não fica aqui: é do DESENHO, e mora no layout salvo junto das
  // posições (``positions.js``). Quem o repõe é ``useFisicaDaRede``, só
  // quando o layout daquele conjunto de nós existe; sem ele, congelar de
  // saída fixaria um sorteio de posições.
  const [congelado, setCongelado] = React.useState(false);

  // Mexer num parâmetro com a física congelada não teria efeito visível, e
  // o usuário leria como slider quebrado — descongela junto.
  const ajustarParams = (atualizacao) => {
    setCongelado(false);
    setParams(atualizacao);
  };
  const setInfluencia = (valor) => {
    setCongelado(false);
    setInfluenciaState(valor);
  };

  // Trocar de solver zera os parâmetros: os sliders de um não têm sentido
  // no outro (``nodeDistance`` não existe no forceAtlas2, por exemplo).
  const setSolver = (s) => {
    setSolverState(s);
    ajustarParams({ ...(PHYSICS_DEFAULTS[s] ?? PHYSICS_DEFAULTS.forceAtlas2Based) });
  };

  React.useEffect(() => {
    if (!projectId || !aplicada) return;
    guardarFisica(projectId, escopo, { solver, params, influencia, showEdgeLabels, exportScale, enquadramento });
  }, [projectId, escopo, aplicada, solver, params, influencia, showEdgeLabels, exportScale, enquadramento]);

  return {
    pronta: aplicada,
    solver,
    setSolver,
    params,
    setParams: ajustarParams,
    influencia,
    setInfluencia,
    showEdgeLabels,
    setShowEdgeLabels,
    exportScale,
    setExportScale,
    enquadramento,
    setEnquadramento,
    congelado,
    setCongelado,
  };
}

// Física da rede viva e congelamento restaurado, comuns às três redes.
//
// A rede montada chama ``congelamentoInicial(layout)`` para saber com que
// física nascer: congelada se o layout salvo dela estava (no viewer, se
// há layout salvo: ``vistasSaoFixas``), solta se não há layout. Quando isso difere do estado, o estado é corrigido, mas só chega
// no render seguinte. ``pendenteRef`` faz o efeito ignorar o render do
// meio, que religaria a física e gravaria "solto" por cima do layout.
//
// ``memoriaRef`` recebe a memória de posições da rede montada, para que
// congelar e descongelar também sejam gravados. ``comprimentos`` é o de
// ``useComprimentosDasLigacoes``, com a mola do solver ativo vezes
// ``escalaDaMola`` (``automaticos.js``): com nós maiores as ligações
// crescem junto, e o desenho não se sobrepõe sem um ajuste da física.
function useFisicaDaRede(networkRef, { solver, params, influencia, congelado, setCongelado, escalaDaMola = 1 }) {
  const memoriaRef = React.useRef(null);
  const pendenteRef = React.useRef(null);
  const mola = (params?.springLength ?? PHYSICS_DEFAULTS[solver]?.springLength ?? 40) * escalaDaMola;
  const comprimentos = useComprimentosDasLigacoes(mola, influencia ?? INFLUENCIA_PADRAO);

  React.useEffect(() => {
    const pendente = pendenteRef.current;
    if (pendente !== null) {
      if (pendente !== congelado) return;
      pendenteRef.current = null;
    }
    networkRef.current?.setOptions({
      physics: { enabled: !congelado, solver, [solver]: { ...params } },
    });
    memoriaRef.current?.congelar(congelado);
  }, [networkRef, solver, params, congelado]);

  const congelamentoInicial = (layout) => {
    const alvo = Boolean(layout?.congelado) || (vistasSaoFixas() && Boolean(layout?.posicoes));
    if (alvo !== congelado) {
      pendenteRef.current = alvo;
      setCongelado(alvo);
    }
    return alvo;
  };

  return { memoriaRef, congelamentoInicial, comprimentos };
}

// Controle deslizante com label e valor em tempo real. Trilho e bolinha
// seguem a mesma estética dos sliders do wizard (``.slider-row`` em
// styles.css) — preenchimento até o valor atual via ``--pct``. O número
// aceita clique para digitar: os passos aqui são finos (0,01) e arrastar
// até um valor exato é impraticável.
//
// ``log`` põe o trilho em escala logarítmica do módulo, crescendo para a
// direita: o valor segue negativo, e o mais negativo (a rede mais aberta)
// fica à direita, como nos outros controles, em que ir para a direita
// aumenta o efeito. A gravidade age pelo logaritmo — de −200 a −30000 o
// desenho cresce só 3,5× no BarnesHut —, e no trilho linear quase todo o
// curso mudava pouco. O número digitado continua exato.
const PASSOS_DO_TRILHO_LOG = 1000;

// Módulo arredondado para o trilho logarítmico, com o passo crescendo com
// a ordem de grandeza: 1 abaixo de 100, 10 abaixo de 10000, 100 acima.
function arredondarModulo(modulo) {
  const passo = modulo < 100 ? 1 : modulo < 10000 ? 10 : 100;
  return Math.round(modulo / passo) * passo;
}

function PhysicsSlider({ label, id, min, max, step, value, onChange, title, log = false }) {
  const teto = Math.log10(Math.max(Math.abs(min), Math.abs(max)));
  const doTrilho = (t) => -arredondarModulo(10 ** ((t / PASSOS_DO_TRILHO_LOG) * teto));
  const noTrilho = (v) => Math.round((Math.log10(Math.max(1, Math.abs(Number(v) || 0))) / teto) * PASSOS_DO_TRILHO_LOG);
  return (
    <label style={{ display: "block", margin: "8px 0", fontSize: 12, color: "var(--ink-2)" }} title={title}>
      {label}:{" "}
      <EditableNumber
        as="strong"
        inputClassName="val-input val-input--inline"
        value={value}
        min={min}
        max={max}
        step={step}
        float={!Number.isInteger(step)}
        onChange={onChange}
      />
      {log
        ? <Trilho id={id} min={0} max={PASSOS_DO_TRILHO_LOG} step={1} value={noTrilho(value)} onChange={(t) => onChange(doTrilho(t))} />
        : <Trilho id={id} min={min} max={max} step={step} value={value} onChange={onChange} />}
    </label>
  );
}

// As explicações vão no ``title`` do próprio controle, como no painel de
// filtros: parágrafos soltos empurravam os seis sliders do solver para
// fora da vista. Aqui ficam só as CHAVES de tradução do namespace netui.
const AJUDA = {
  congelar: "physics.helpFreeze",
  rotulos: "physics.helpEdgeLabels",
  solver: "physics.helpSolver",
  influencia: "physics.helpWeightInfluence",
  mola: "physics.helpSpringLength",
};

// Menu da lateral direita, em duas seções: o que muda a VISTA (congelar,
// rótulos) e o que muda a FÍSICA (solver e seus parâmetros). Antes o
// congelamento ficava solto no topo e os rótulos das ligações no fim,
// depois de seis sliders — dois interruptores de aparência separados por
// tudo o que não era aparência. "Ajustar à tela" saiu daqui para o canto
// inferior esquerdo do desenho, como ícone. "Redefinir", no título
// da física, repõe os parâmetros do modo atual (e a influência do peso)
// sem trocar o modo; fica apagado quando já estão no padrão.
function SettingsPanel({
  solver,
  setSolver,
  params,
  setParams,
  influencia,
  setInfluencia,
  showEdgeLabels,
  setShowEdgeLabels,
  congelado,
  setCongelado,
}) {
  const { t } = useTranslation("netui");
  const set = (key) => (val) => setParams((p) => ({ ...p, [key]: val }));
  const caixaSt = {
    display: "flex", alignItems: "center", gap: 6,
    fontSize: 12, color: "var(--ink-2)", margin: "8px 0 0", cursor: "pointer",
  };
  const resetLinkSt = {
    background: "none", border: "none", color: "var(--ink-3)", fontSize: 10,
    fontWeight: 400, padding: 0, textDecoration: "underline",
  };
  const padroes = PHYSICS_DEFAULTS[solver] ?? PHYSICS_DEFAULTS.forceAtlas2Based;
  const emPadrao = Object.keys(padroes).every((k) => params[k] === padroes[k]) && influencia === INFLUENCIA_PADRAO;
  const redefinir = () => {
    setParams({ ...padroes });
    setInfluencia(INFLUENCIA_PADRAO);
  };
  // Influência do peso logo depois da força das ligações: as duas dizem
  // como as ligações pesam no desenho.
  const influenciaDoPeso = (prefixo) => (
    <PhysicsSlider label={t("physics.weightInfluence")} id={`${prefixo}-infl`} min={0} max={1} step={0.05} value={influencia} onChange={setInfluencia} title={t(AJUDA.influencia)} />
  );
  const mola = (prefixo) => (
    <PhysicsSlider label={t("physics.springLength")} id={`${prefixo}-slen`} min={0} max={1000} step={1} value={params.springLength} onChange={set("springLength")} title={t(AJUDA.mola)} />
  );
  return (
    <>
      <h5>{t("physics.view")}</h5>
      <label style={caixaSt} title={t(AJUDA.congelar)}>
        <input
          type="checkbox"
          checked={congelado}
          onChange={(e) => setCongelado(e.target.checked)}
        />
        {t("physics.freeze")}
      </label>
      <label style={caixaSt} title={t(AJUDA.rotulos)}>
        <input
          type="checkbox"
          checked={showEdgeLabels}
          onChange={(e) => setShowEdgeLabels(e.target.checked)}
        />
        {t("physics.edgeLabels")}
      </label>

      <h5 style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6 }}>
        {t("physics.physics")}
        <button
          type="button"
          style={{ ...resetLinkSt, opacity: emPadrao ? 0.4 : 1, cursor: emPadrao ? "default" : "pointer" }}
          disabled={emPadrao}
          data-tab-skip
          onClick={redefinir}
          title={t("physics.resetHint")}
        >
          {t("physics.reset")}
        </button>
      </h5>
      <label
        style={{ display: "block", fontSize: 12, marginBottom: 8, color: "var(--ink-2)" }}
        title={t(AJUDA.solver)}
      >
        {t("physics.solverMode")}
        <select
          value={solver}
          onChange={(e) => setSolver(e.target.value)}
          style={{ display: "block", width: "100%", marginTop: 4 }}
        >
          <option value="forceAtlas2Based">ForceAtlas2</option>
          <option value="barnesHut">BarnesHut</option>
          <option value="repulsion">Repulsion</option>
        </select>
      </label>

      {solver === "forceAtlas2Based" && (
        <>
          <PhysicsSlider label={t("physics.gravitationalConstant")} id="fa-grav" min={-30000} max={0} step={10} log value={params.gravitationalConstant} onChange={set("gravitationalConstant")} />
          <PhysicsSlider label={t("physics.centralGravity")} id="fa-cgrav" min={0} max={5} step={0.01} value={params.centralGravity} onChange={set("centralGravity")} />
          {mola("fa")}
          <PhysicsSlider label={t("physics.springConstant")} id="fa-scon" min={0} max={5} step={0.01} value={params.springConstant} onChange={set("springConstant")} />
          {influenciaDoPeso("fa")}
          <PhysicsSlider label={t("physics.damping")} id="fa-damp" min={0} max={10} step={0.01} value={params.damping} onChange={set("damping")} />
        </>
      )}
      {solver === "barnesHut" && (
        <>
          <PhysicsSlider label={t("physics.gravitationalConstant")} id="bh-grav" min={-500000} max={0} step={10} log value={params.gravitationalConstant} onChange={set("gravitationalConstant")} />
          <PhysicsSlider label={t("physics.centralGravity")} id="bh-cgrav" min={0} max={5} step={0.01} value={params.centralGravity} onChange={set("centralGravity")} />
          {mola("bh")}
          <PhysicsSlider label={t("physics.springConstant")} id="bh-scon" min={0} max={5} step={0.01} value={params.springConstant} onChange={set("springConstant")} />
          {influenciaDoPeso("bh")}
          <PhysicsSlider label={t("physics.damping")} id="bh-damp" min={0} max={10} step={0.01} value={params.damping} onChange={set("damping")} />
        </>
      )}
      {solver === "repulsion" && (
        <>
          <PhysicsSlider label={t("physics.centralGravity")} id="re-cgrav" min={0} max={5} step={0.01} value={params.centralGravity} onChange={set("centralGravity")} />
          <PhysicsSlider label={t("physics.nodeDistance")} id="re-ndist" min={0} max={1000} step={1} value={params.nodeDistance} onChange={set("nodeDistance")} />
          {mola("re")}
          <PhysicsSlider label={t("physics.springConstant")} id="re-scon" min={0} max={5} step={0.01} value={params.springConstant} onChange={set("springConstant")} />
          {influenciaDoPeso("re")}
          <PhysicsSlider label={t("physics.damping")} id="re-damp" min={0} max={10} step={0.01} value={params.damping} onChange={set("damping")} />
        </>
      )}

    </>
  );
}

export {
  comprimentoDaLigacao,
  fracaoComSinal,
  LAYOUT_INICIAL,
  PHYSICS_DEFAULTS,
  SettingsPanel,
  useFisicaDaRede,
  useNetworkPhysics,
};
