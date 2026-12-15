// step_shared.jsx — primitivos usados por toda etapa do wizard.
//
// Três pequenos componentes de layout (``Field``, ``StepHeader``,
// ``SideAid``) mais a paleta categórica (``TOPIC_PALETTE``) usada por
// toda viz que colore por tópico. Tudo aqui é só apresentação — sem
// chamadas ao backend, sem lógica de negócio.

import React from "react";
import { Trans, useTranslation } from "react-i18next";
import { mensagemDeErro } from "../i18n/errors.js";
import { localeUi, percentual } from "../i18n/index.js";
import { IconDownload, IconRefresh as IconeRefazer } from "../icons.jsx";
import { TOPIC_PALETTE, mapaDeCoresDeTopico } from "../topicos.js";
import { EditableNumber, HelpTip, Trilho } from "./primitives.jsx";

/**
 * Campo de formulário único, rotulado, com ajuda opcional.
 *
 * Usado por todo o wizard. O controle de fato vive como filho; isto
 * apenas envolve com um layout consistente de rótulo + ajuda.
 *
 * ``tech`` carrega o nome técnico do parâmetro (``min_dist``,
 * ``use_idf``) ao lado do rótulo em português. Antes o nome da
 * biblioteca ERA o rótulo, o que obrigava o analista a conhecer a API do
 * scikit-learn para saber o que o controle faz; agora ele fica como
 * legenda, para quem procura a correspondência com a literatura.
 *
 * ``help`` aceita uma string ou ``{ what }``.
 */
// ``aside`` é um complemento curto do título (ex.: o padrão da janela de
// contexto), numa linha só e cortado com reticências quando falta espaço:
// título em duas linhas desalinharia o controle do campo vizinho.
function Field({ label, tech, help, aside, children }) {
  return (
    <div className="field">
      <div className="field-label">
        {help ? (
          <HelpTip title={label} tech={tech} content={help} />
        ) : (
          <label>{label}</label>
        )}
        {aside && <span className="field-label-aside" title={aside}>· {aside}</span>}
      </div>
      {children}
    </div>
  );
}

/**
 * Linha de configuração em duas colunas: controle à esquerda, métrica
 * gerada por esse controle à direita.
 *
 * Props:
 *   - ``label`` / ``help`` / ``children``: igual ao ``Field`` (o controle
 *     vive em ``children``).
 *   - ``metric``: o valor a exibir à direita (string/number) — número
 *     real após a etapa rodar, cálculo ao vivo onde for barato, ou
 *     ``null``/``undefined`` quando não há número (mostra ``—``).
 *   - ``metricLabel``: rótulo curto sob a métrica (ex.: "segmentos").
 *   - ``metricHint``: texto auxiliar pequeno (ex.: "após executar").
 *   - ``pending``: se true, a métrica ainda vai ser calculada (mostra
 *     um traço esmaecido + hint).
 */
function ConfigRow({ label, tech, help, children, metric, metricLabel, metricHint, pending }) {
  const hasMetric = metric !== null && metric !== undefined && metric !== "";
  return (
    <div className="cfg-row">
      <div className="cfg-row-control">
        <div className="field-label">
          {help ? (
            <HelpTip title={label} tech={tech} content={help} className="cfg-row-label" />
          ) : (
            <label className="cfg-row-label">{label}</label>
          )}
        </div>
        {children}
      </div>
      <div className={"cfg-row-metric" + (pending ? " is-pending" : "")}>
        <div className="cfg-row-metric-val">{hasMetric ? metric : "·"}</div>
        {metricLabel && <div className="cfg-row-metric-label">{metricLabel}</div>}
        {metricHint && <div className="cfg-row-metric-hint">{metricHint}</div>}
      </div>
    </div>
  );
}

/**
 * Slider (``<input type="range">``) com o valor exibido ao lado
 * (``div.val``), editável manualmente com um clique — para quando o
 * passo do slider é grosso demais (ex.: de 2 em 2) e o usuário quer um
 * valor exato fora da grade.
 *
 * Props:
 *   - ``value`` / ``min`` / ``max`` / ``step``: iguais ao ``<input
 *     type="range">`` nativo.
 *   - ``onChange``: recebe o novo valor já convertido em ``Number``.
 *   - ``float``: se true, o input manual aceita casas decimais
 *     (``type="number" step=step``) em vez de inteiro.
 *   - ``formatValue``: formata o número só para exibição no modo
 *     slider (ex.: separador de milhar, "sem cap" para 0). O modo de
 *     edição manual sempre mostra/aceita o número cru.
 *   - ``disabled``: desativa tanto o slider quanto a edição manual.
 *
 * A mecânica da edição (clique, seleção prévia, clamp, Enter/Esc) vive
 * em ``EditableNumber``, compartilhada com os sliders das redes.
 */
function SliderValue({ value, min, max, inputMax, step = 1, onChange, float = false, formatValue, disabled = false }) {
  return (
    <div className="slider-row">
      <Trilho
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={onChange}
        style={{ marginTop: 0 }}
      />
      <EditableNumber
        as="div"
        className="val"
        value={value}
        min={min}
        max={max}
        inputMax={inputMax}
        step={step}
        float={float}
        format={formatValue}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}

/**
 * Cabeçalho de uma linha no topo do painel de cada etapa.
 *
 * ``kicker`` identifica a etapa (``Etapa NN — <nome>``) e ``context``
 * carrega os números vivos dela — quantos segmentos, quantos termos
 * retidos, quantos tópicos. O título H2 e o parágrafo de subtítulo que
 * existiam aqui saíram: o primeiro repetia a trilha de etapas logo
 * acima, o segundo era prosa fixa que o usuário lê uma vez e depois
 * relê a cada visita. Juntos custavam ~90px de altura em toda etapa,
 * contra os ~26px desta faixa.
 *
 * ``about`` é o que a etapa faz: vira o balão de ajuda do próprio kicker,
 * em todas as etapas. O painel lateral fica só com o Resumo.
 *
 * ``kickerAction`` é um botão opcional colado ao lado do kicker (hoje só
 * o exportar da Etapa 08) — fica fora do ``space-between`` que separa
 * kicker de ``context``, senão o ``justify-content`` o jogaria para o
 * meio da faixa em vez de ficar junto do texto.
 *
 * Etapa defasada (configuração mudou depois da última execução) ganha o
 * sufixo de estado: os números à esquerda dele são da execução anterior.
 * Quem sabe disso é o ``app.jsx``, via ``EtapaDefasadaContext``.
 */
function StepHeader({ kicker, about, context, kickerAction }) {
  const { t } = useTranslation("common");
  const defasada = React.useContext(EtapaDefasadaContext);
  return (
    <div className="step-title-row">
      <div className="step-kicker-group">
        <div className="step-kicker">
          {about ? <HelpTip title={kicker} content={{ what: about }} /> : kicker}
        </div>
        {kickerAction}
      </div>
      {(context || defasada) && (
        <div className="step-context">
          {context}
          {defasada && (
            <span className="step-context-stale" title={t("stepHeader.staleTip")}>
              {context ? " · ⚠ " : "⚠ "}{t("stepHeader.stale")}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// Verdadeiro quando a etapa exibida já rodou mas a configuração mudou
// depois. Provido pelo ``app.jsx`` em volta das etapas.
const EtapaDefasadaContext = React.createContext(false);

// Itens da linha de contexto do ``StepHeader``, separados por " · ".
// Cada item é ``{ id, node, title, prio }``; itens falsos são ignorados.
// ``prio`` 0 nunca some; acima disso, quando a faixa não cabe, somem
// primeiro os de ``prio`` maior (e, no empate, os mais à direita).
function HeaderStats({ items }) {
  const ref = React.useRef(null);
  const visiveis = items.filter(Boolean);
  React.useLayoutEffect(() => {
    const lista = ref.current;
    const faixa = lista?.parentElement;
    if (!faixa) return undefined;
    const ajustar = () => ajustarItensAFaixa(lista, faixa);
    ajustar();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(ajustar);
    ro.observe(faixa.parentElement || faixa);
    return () => ro.disconnect();
  });
  return (
    <span className="hs" ref={ref}>
      {visiveis.map((it, i) => (
        <span key={it.id ?? i} className="hs-item" data-prio={it.prio ?? 0} title={it.title}>
          {it.node}
        </span>
      ))}
    </span>
  );
}

// Texto de i18n com ``<b>`` virando negrito, para os itens do
// ``HeaderStats``. ``k`` leva o namespace (``common:stepHeader.topics``);
// ``v.count``, quando vem, escolhe o plural.
function TextoB({ k, v }) {
  const { t } = useTranslation();
  return <Trans t={t} i18nKey={k} values={v} count={v?.count} components={{ b: <strong /> }} />;
}

// Os dois itens que abrem a linha das Etapas 06, 07 e 08: tópicos e
// classificados. ``resumo`` tem ``n_topics``, ``n_classified`` e
// ``n_documents``; ``antes`` (Etapa 07, com fusão) vira "N tópicos de M".
function itensDoModelo(resumo, t, itinerario, antes = null) {
  const fmt = (n) => (n ?? 0).toLocaleString(localeUi());
  const n = resumo.n_topics ?? 0;
  return [
    {
      id: "topics",
      node: antes
        ? <TextoB k="common:stepHeader.topicsOf" v={{ n: fmt(n), total: fmt(antes) }} />
        : <TextoB k="common:stepHeader.topics" v={{ count: n, n: fmt(n) }} />,
      title: t(antes ? "common:stepHeader.topicsOfTip" : "common:stepHeader.topicsTip"),
    },
    {
      id: "classified",
      node: (
        <TextoB
          k="common:stepHeader.classified"
          v={{
            n: fmt(resumo.n_classified),
            total: fmt(resumo.n_documents),
            pct: percentual(resumo.n_classified ?? 0, resumo.n_documents ?? 0),
          }}
        />
      ),
      title: [t("common:stepHeader.classifiedTip"), itinerario].filter(Boolean).join("\n"),
    },
  ];
}

// Reexibe todos os itens e esconde, do menos ao mais prioritário, até a
// faixa caber. Mexe no DOM direto (atributo ``hidden``) para não
// rerenderizar a cada medida.
function ajustarItensAFaixa(lista, faixa) {
  const itens = [...lista.children];
  itens.forEach((el) => { el.hidden = false; });
  const descartaveis = itens
    .map((el, i) => ({ el, i, prio: Number(el.dataset.prio) || 0 }))
    .filter((x) => x.prio > 0)
    .sort((a, b) => b.prio - a.prio || b.i - a.i);
  for (const { el } of descartaveis) {
    if (faixa.scrollWidth <= faixa.clientWidth) break;
    el.hidden = true;
  }
}

/**
 * Container do painel lateral — toda etapa coloca seus blocos de resumo
 * / auxílio dentro de um destes, à direita do painel principal.
 */
function SideAid({ children }) {
  return <div className="panel-side">{children}</div>;
}

// Linha chave-valor do Resumo (``.side-block .kv``); ``stack`` põe o valor
// longo embaixo da chave; ``sub`` recua mais um degrau dentro do grupo.
function Kv({ k, v, title, stack = false, sub = false }) {
  const cls = ["kv", stack && "kv--stack", sub && "kv--sub"].filter(Boolean).join(" ");
  return (
    <div className={cls} title={title}>
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

// Grupo de dois níveis do Resumo: título (com total opcional) e as linhas
// recuadas logo abaixo. Filhos falsos somem; sem filho, o grupo vira uma
// linha simples (se tiver valor) ou não aparece.
function KvGrupo({ titulo, valor = null, title, children }) {
  const filhos = React.Children.toArray(children).filter(Boolean);
  if (!filhos.length) return valor == null ? null : <Kv k={titulo} v={valor} title={title} />;
  return (
    <div className="kv-grupo" title={title}>
      <div className="kv kv--grupo">
        <span className="k">{titulo}</span>
        <span className="v">{valor}</span>
      </div>
      {filhos}
    </div>
  );
}

/* ==================== ícones de ação dos trilhos ====================== */
// Todos herdam a cor do botão via ``currentColor`` e compartilham o
// viewBox 16×16 dos ícones de etapa (``StepIcons.jsx``), para que traço
// e peso batam com a trilha no topo do assistente.

// Seta de navegação: uma ponta para avançar/voltar, duas para o avançar
// que antes executava o stage ("Executar & Continuar").
function IconChevron({ dir = "right", double = false, size = 38 }) {
  const flip = dir === "left" ? "rotate(180 8 8)" : undefined;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <g transform={flip}>
        {double ? (
          <>
            <path d="M3.5,3.2 L8.3,8 L3.5,12.8" />
            <path d="M9,3.2 L13.8,8 L9,12.8" />
          </>
        ) : (
          <path d="M6,3 L11,8 L6,13" />
        )}
      </g>
    </svg>
  );
}

// Triângulo de "tocar" — a etapa ainda não rodou nenhuma vez.
function IconPlay({ size = 38 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16"
      fill="currentColor" stroke="none" aria-hidden="true">
      <path d="M5.4,3.1 L12.9,8 L5.4,12.9 Z" />
    </svg>
  );
}

// Setas circulares — a etapa já rodou; clicar refaz e invalida o que
// veio depois. A rotação durante a execução vem da animação em
// ``.rail-btn--running``, no CSS. O desenho é o de ``icons.jsx``, no
// porte do trilho.
function IconRefresh({ size = 38 }) {
  return <IconeRefazer size={size} />;
}

// Quadrado de "parar" · aparece no hover do botão durante uma execução,
// que então a interrompe.
function IconStop({ size = 38 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16"
      fill="currentColor" stroke="none" aria-hidden="true">
      <rect x="4.6" y="4.6" width="6.8" height="6.8" rx="1" />
    </svg>
  );
}

// Círculo com exclamação — a última execução deste stage falhou.
function IconAlert({ size = 38 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <circle cx="8" cy="8" r="6.2" />
      <line x1="8" y1="4.8" x2="8" y2="8.4" />
      <line x1="8" y1="11.1" x2="8.01" y2="11.1" />
    </svg>
  );
}

// Seta para dentro de uma bandeja — exportar. Mora em ``icons.jsx``; o
// nome antigo segue exportado daqui para quem já o importava.
function IconExport({ size = 38 }) {
  return <IconDownload size={size} />;
}

/**
 * Botão de navegação dos trilhos laterais.
 *
 * Volta, avança ou executa e avança, sem rodapé: o rótulo textual vai no
 * ``title``.
 *
 * ``double`` desenha a seta dupla (``≫``), reservada ao avançar que
 * executa o stage pendente antes de trocar de etapa.
 *
 * Fora do Tab, que percorre só os campos: pelo teclado, a troca de etapa
 * é Ctrl+← / Ctrl+→.
 */
function RailNavButton({ dir, double = false, onClick, disabled, title }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className={"rail-btn rail-btn--nav" + (double ? " rail-btn--accent" : "")}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
    >
      <span className="rail-btn-face">
        <IconChevron dir={dir} double={double} />
      </span>
    </button>
  );
}

/**
 * Execução do stage da etapa, no topo do trilho direito.
 *
 * Chama ``backend.ensureStage(stageId, { force: isComplete })``, com as
 * travas de concorrência dele. O estado vive no próprio ícone: ▸ carmim quando a etapa nunca rodou, ↻ discreto
 * quando já concluída, ↻ girando durante a execução e ! quando a
 * última tentativa falhou. O texto do erro continua visível no corpo
 * da etapa (``StatusNote`` do shell); aqui ele viaja no ``title``.
 *
 * Props:
 *   - ``stageId``: stage do pipeline a mirar (ex.: ``"segment"``,
 *     ``"preprocess"``, ``"vectorize"``).
 *   - ``backend``: o objeto ``backend`` repassado pelo shell do wizard.
 *     Precisa de ``ensureStage`` + ``project.backend.completedStages``
 *     / ``currentStage`` / ``error`` + ``pipelineRunning``.
 *   - ``label``: nome da etapa em minúsculo, usado no tooltip.
 *
 * Concorrência: ``backend.pipelineRunning`` é não-nulo enquanto qualquer
 * stage roda. Durante uma execução, de qualquer etapa, o botão não
 * dispara outra: o hover mostra ■ e o clique a interrompe. A parada é
 * cooperativa, então até o backend confirmar o botão fica em
 * "Interrompendo…". ``data-stop`` tira o botão do Ctrl+Enter nesse
 * papel, para o atalho de executar nunca interromper.
 */
function RailRunButton({ stageId, backend, label, refaz = [] }) {
  const { t } = useTranslation("app");
  const [localError, setLocalError] = React.useState(null);
  const backendStatus = (backend && backend.project && backend.project.backend) || {};
  const completed = backendStatus.completedStages || [];
  const isComplete = completed.indexOf(stageId) >= 0;
  const isRunning =
    backend.pipelineRunning === stageId ||
    (backendStatus.status === "running" && backendStatus.currentStage === stageId);
  const isOtherRunning =
    !isRunning && (!!backend.pipelineRunning || backendStatus.status === "running");
  const interrompendo = (isRunning || isOtherRunning) && !!backendStatus.cancelRequested;
  const backendError = backendStatus.error;
  const errorForThis = backendError && backendError.stage === stageId ? backendError : null;

  const onClick = async () => {
    if (isRunning || isOtherRunning) {
      backend.cancelRun();
      return;
    }
    setLocalError(null);
    try {
      await backend.ensureStage(stageId, { force: isComplete });
    } catch (err) {
      setLocalError(err.message || String(err));
    }
  };

  const errorMsg = errorForThis ? mensagemDeErro(errorForThis) : localError;
  const alvo = label ? label.toLowerCase() : t("railRun.stepFallback");

  let modifier, icon, title;
  if (isRunning) {
    modifier = " rail-btn--running";
    icon = <IconRefresh />;
    title = interrompendo ? t("railRun.stopping") : t("railRun.running", { target: alvo });
  } else if (isOtherRunning) {
    modifier = " rail-btn--other";
    icon = isComplete ? <IconRefresh /> : <IconPlay />;
    title = interrompendo
      ? t("railRun.stopping")
      : t("railRun.waitOther", { stage: backend.pipelineRunning || backendStatus.currentStage || "" });
  } else if (errorMsg) {
    modifier = " rail-btn--error";
    icon = <IconAlert />;
    title = t("railRun.failed", { error: errorMsg });
  } else if (isComplete) {
    modifier = "";
    icon = <IconRefresh />;
    title = t("railRun.rerun", { target: alvo });
  } else if (refaz.length > 0) {
    modifier = " rail-btn--accent";
    icon = <IconPlay />;
    title = t("railRun.stale", { target: alvo, stages: refaz.join(" · ") });
  } else {
    modifier = " rail-btn--accent";
    icon = <IconPlay />;
    title = t("railRun.run", { target: alvo });
  }

  const paraExecucao = (isRunning || isOtherRunning) && !interrompendo;
  // Rodar qualquer stage antes do modelo invalida o modelo: os tópicos e o
  // refinamento deles somem já no início do run, e interromper não os traz
  // de volta.
  const temModelo =
    completed.includes("model") || (backendStatus.staleStages || []).includes("model");
  const avisoDeTopicos = stageId !== "model" && temModelo && !isRunning && !isOtherRunning;
  const finalTitle = paraExecucao
    ? `${title}
${t("railRun.stop")}`
    : avisoDeTopicos ? `${title}
${t("railRun.dropsTopics")}` : title;

  return (
    <button
      type="button"
      className={"rail-btn rail-btn--run rail-run-slot" + modifier + (paraExecucao ? " rail-btn--stoppable" : "")}
      onClick={onClick}
      disabled={interrompendo}
      data-stop={paraExecucao ? "1" : undefined}
      title={finalTitle}
      aria-label={paraExecucao ? t("railRun.stop") : finalTitle}
    >
      <span className="rail-btn-face">
        <span className="rail-btn-icon">{icon}</span>
        {paraExecucao && <span className="rail-btn-stop"><IconStop size={30} /></span>}
      </span>
    </button>
  );
}

// Geometria da marca do IATexto, a mesma de public/brand-mark-full.svg
// (vetorizada do desenho final do designer pelo script da marca, não
// editar à mão): 7 nós ligados por traços retos, com junções secas (o
// traço entra direto no círculo). Os traços são os do designer, que nem
// sempre passam exatamente pelo centro dos nós.
const BRAND_VIEWBOX = "0 0 200 200";
const BRAND_LARGURA = 7.379;
const BRAND_LIGACOES = [
  [48.418, 40.451, 123.459, 34.136],
  [122.858, 33.687, 167.490, 73.765],
  [123.658, 33.232, 100.095, 107.916],
  [100.237, 107.934, 160.963, 160.965],
  [100.242, 107.974, 52.083, 166.743],
  [25.876, 116.948, 50.295, 166.315],
];
const BRAND_NOS = [
  [100.219, 107.955, 34.905],
  [48.418, 40.450, 28.902],
  [123.362, 33.141, 22.850],
  [167.489, 73.765, 16.830],
  [161.098, 160.810, 28.902],
  [26.830, 116.479, 16.830],
  [51.107, 165.917, 22.850],
];

// Versão com luz (abertura do app): é o próprio ``public/brand-mark-luz.svg``,
// o mesmo arquivo do splash. Dois tons (carmim e escuro), luz a 45° do alto
// à esquerda; a sombra dos nós cresce com a altura e as ligações ficam no
// escuro. A geometria da sombra é pesada demais para morar aqui como
// constante; o arquivo vai para a raiz do build (``base: "./"``).
const BRAND_LUZ_URL = `${import.meta.env.BASE_URL}brand-mark-luz.svg`;

// Ligações da marca numa só pintura.
function CorpoDaMarca({ pintura }) {
  return (
    <g stroke={pintura} strokeWidth={BRAND_LARGURA}>
      {BRAND_LIGACOES.map(([x1, y1, x2, y2]) => <line key={`${x1},${y1},${x2},${y2}`} x1={x1} y1={y1} x2={x2} y2={y2} />)}
    </g>
  );
}

// Marca do IATexto. Sólida em ``currentColor``, para herdar a cor do
// container (inclusive no hover do botão); com ``luz``, a versão com
// profundidade (tela inicial), dentro do mesmo ``<svg>`` para o CSS que
// mira ``svg`` continuar valendo.
function BrandMark({ size = 26, luz = false }) {
  return (
    <svg width={size} height={size} viewBox={BRAND_VIEWBOX} fill="currentColor" aria-hidden="true">
      {luz ? (
        <image href={BRAND_LUZ_URL} width="200" height="200" />
      ) : (
        <>
          <CorpoDaMarca pintura="currentColor" />
          {BRAND_NOS.map(([cx, cy, r]) => <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} />)}
        </>
      )}
    </svg>
  );
}

/* ============== categorical palette — IATexto CORES_CLASSES ============== */
// ``TOPIC_PALETTE`` e ``mapaDeCoresDeTopico`` moraram aqui até o índice de
// exibição de tópicos precisar dos dois; hoje vivem em ``topicos.js``,
// junto da numeração e dos rótulos, e são reexportados daqui para os
// imports existentes não mudarem. A ordem da paleta importa: ids de
// cluster são mapeados para cores por índice em todo o app (mesmo
// mapeamento que o backend faz via ``topico_cor_mapper``). Não
// reembaralhar.

export { Field, ConfigRow, SliderValue, StepHeader, HeaderStats, TextoB, itensDoModelo, EtapaDefasadaContext, SideAid, Kv, KvGrupo,RailNavButton, RailRunButton, IconExport, BrandMark, TOPIC_PALETTE, mapaDeCoresDeTopico };
