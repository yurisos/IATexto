// coherence_curve.jsx — a vista "Curva por N" da seção de coerência.
//
// Mesma pergunta da matriz (qual vocabulário descreve melhor os tópicos?),
// vista ao longo do número de termos avaliados: o N muda a concordância
// das métricas com o julgamento humano (Lau e Baldwin, 2016), e um
// vocabulário que vence em N = 5 pode perder em N = 20.
//
// Cada medição é uma chamada (uma fonte × uma métrica × um N), e o front
// orquestra as combinações como a varredura da matriz: progresso, parar e
// contagem de falhas. Os pontos se acumulam — a série padrão inicia, os N
// avulsos completam — e o ponto mora no N EFETIVO: uma fonte cujo menor
// tópico tem 4 termos para em 4, e a nota diz isso.
//
// O estado mora em ``useCurva``, chamado de dentro de ``useCoherence``,
// para sobreviver à troca de abas como a matriz.

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { buildCurveFigure, mediaSobre, nsComuns, serieDe, SERIES } from "./charts/coherence_curve.js";
import { ligarGestosPlotly } from "./charts/gestos_plotly.js";
import { importarPlotly } from "./charts/plotly_emoji.js";
import { imagemDoGrafico } from "./exports/imagem_plotly.js";
import { MenuDeDownload } from "./exports/menu_de_download.jsx";
import { decimal, localeUi } from "./i18n/index.js";
import { StatusNote } from "./orchestration/primitives.jsx";
import { TOPIC_PALETTE } from "./topicos.js";
import { useDialogs } from "./ui_dialogs.jsx";
import { plotlyView } from "./viz.jsx";

const fmt = (v) => (v == null ? "·" : decimal(v, 3));

const ROTULOS_METRICAS = { c_v: "C_V", c_npmi: "C_NPMI", c_uci: "C_UCI", u_mass: "U_MASS" };

// Os dois gráficos da curva e o nome de arquivo de cada um.
const VISTAS_DO_GRAFICO = ["coerencia", "diversidade"];
const ARQUIVO_DA_VISTA = {
  coerencia: "coherence.curve.fileCoherence",
  diversidade: "coherence.curve.fileDiversity",
};


// Modo da curva no formulário: uma série pré-definida ou o N avulso.
// Projetos de antes do seletor guardam só ``curvaSerie``: desligada vira
// avulso; ligada, a série padrão de agora.
function modoDaCurva(cfg) {
  if (cfg.curvaModo) return cfg.curvaModo;
  return cfg.curvaSerie === false ? "avulso" : "curta";
}

// Os N que uma escolha do formulário pede.
function nsDoFormulario(cfg) {
  const modo = modoDaCurva(cfg);
  return modo === "avulso" ? [cfg.curvaTopN] : SERIES[modo];
}

// Medições que a escolha atual pede: cada combinação vocabulário ×
// métrica em cada N.
function medicoesDe(combinacoes, cfg) {
  return combinacoes.flatMap(([f, m]) => nsDoFormulario(cfg).map((n) => [f, m, n]));
}

// Cor fixa de cada vocabulário: a paleta de tópicos, na ordem em que a
// tela oferece as fontes. Os externos seguem depois dos três internos.
function coresDasFontes(fontes) {
  return Object.fromEntries(fontes.map((f, i) => [f.id, TOPIC_PALETTE[i % TOPIC_PALETTE.length]]));
}


// Estado da curva de um escopo e as ações sobre ela.
function useCurva({ backend, jobId, modelComplete, scope, cfg }) {
  const { t } = useTranslation("results");
  const [curva, setCurva] = useState(null);
  const [rodando, setRodando] = useState(false);
  const [progresso, setProgresso] = useState(null);
  const [erro, setErro] = useState(null);
  const [vistaGrafico, setVistaGrafico] = useState("coerencia");
  const cancelarRef = useRef(false);
  // O que a vista desenhada mostra, para o "Tudo (.zip)" do cabeçalho
  // (``VistaCurva`` preenche): as duas figuras e a largura do gráfico.
  const telaRef = useRef(null);

  useEffect(() => {
    if (!modelComplete || !backend.api.getCoherenceCurve) {
      setCurva(null);
      return undefined;
    }
    let cancelado = false;
    backend.api
      .getCoherenceCurve(jobId, scope)
      .then((res) => { if (!cancelado) setCurva(res); })
      .catch(() => { if (!cancelado) setCurva(null); });
    return () => { cancelado = true; };
  }, [modelComplete, jobId, scope]);

  useEffect(() => () => { cancelarRef.current = true; }, []);

  // Mede as medições uma a uma; a que falha entra na conta e o laço segue.
  const executar = async (medicoes) => {
    setRodando(true);
    setErro(null);
    cancelarRef.current = false;
    const falhas = [];
    for (let i = 0; i < medicoes.length; i += 1) {
      if (cancelarRef.current) break;
      const [f, m, n] = medicoes[i];
      setProgresso({ atual: i + 1, total: medicoes.length, rotulo: `${f.label} · ${m.label} · N ${n}` });
      try {
        const res = await backend.api.runCoherenceCurve(jobId, {
          fonte: f.id,
          metrica: m.id,
          top_n: n,
          janela: cfg.janela,
          scope,
        });
        setCurva(res);
      } catch (err) {
        falhas.push(`${f.label} · ${m.label} · N ${n}: ${err.message || String(err)}`);
      }
    }
    setProgresso(null);
    setRodando(false);
    if (falhas.length > 0) {
      setErro(t("coherence.sweepFailures", { failed: falhas.length, total: medicoes.length, first: falhas[0] }));
    }
  };

  const cancelar = () => { cancelarRef.current = true; };

  // Limpa a janela exibida (só ela), ou só a coluna ``n`` dela.
  const limpar = (n = null) =>
    backend.api
      .clearCoherenceCurve(jobId, scope, n, cfg.janela)
      .then(setCurva)
      .catch((err) => setErro(err.message || String(err)));

  return { curva, setCurva, rodando, progresso, erro, executar, cancelar, limpar, vistaGrafico, setVistaGrafico, telaRef };
}


// Figura pronta para o Plotly: o layout e a config do app.
function figuraDoPlotly(figura) {
  const { layout, config } = plotlyView(figura, {
    width: null,
    height: figura.layout.height,
    scrollZoom: false,
  });
  return { data: figura.data, layout, config };
}

// O gráfico (Plotly, carregado sob demanda como os da Etapa 08). A figura
// é refeita a cada render; o desenho só quando o conteúdo dela muda.
function GraficoDaCurva({ figura, vista }) {
  const ref = useRef(null);
  const chave = JSON.stringify(figura);
  useEffect(() => {
    let cancelado = false;
    let plotly = null;
    let soltarGestos = () => {};
    importarPlotly().then((Plotly) => {
      if (cancelado || !ref.current) return;
      plotly = Plotly;
      const { data, layout, config } = figuraDoPlotly(figura);
      Plotly.react(ref.current, data, layout, config).then(() => {
        if (cancelado || !ref.current) return;
        soltarGestos = ligarGestosPlotly(ref.current);
      });
    });
    return () => {
      cancelado = true;
      soltarGestos();
      if (plotly && ref.current) {
        try { plotly.purge(ref.current); } catch (_) { /* já desmontado */ }
      }
    };
  }, [chave]);
  return (
    <div className="coh-curva-bloco" data-grafico>
      <div className="coh-curva-baixar">
        <MenuDeDownload size={13} imagem={imagemDoGrafico(vista)} />
      </div>
      <div ref={ref} className="coh-curva-grafico" />
    </div>
  );
}


// Pontos que a curva guarda para uma janela: os da última janela medida ou
// os guardados em ``outras_janelas``. Escores de janelas diferentes não se
// comparam, então a tela nunca as mistura.
function pontosDaJanela(curva, janela) {
  if (!curva) return [];
  if ((curva.janela ?? 0) === janela) return curva.pontos || [];
  return (curva.outras_janelas || {})[janela] || [];
}

// A curva tem ponto em alguma janela?
function temPontos(curva) {
  if (!curva) return false;
  return (curva.pontos || []).length > 0 || Object.values(curva.outras_janelas || {}).some((l) => l.length);
}

// Linhas visíveis da tabela e do gráfico: os vocabulários e as métricas
// que a escolha atual (vocabulário, métrica e janela) mostra e que têm
// pontos.
function visiveis(curva, cfg, fontes, todos) {
  const pontos = pontosDaJanela(curva, cfg.janela ?? 0);
  const comPontos = (id) => pontos.some((p) => p.fonte === id);
  const fontesVis = (cfg.fonte === todos ? fontes : fontes.filter((f) => f.id === cfg.fonte)).filter((f) =>
    comPontos(f.id),
  );
  const metricasComPontos = Object.keys(ROTULOS_METRICAS).filter((m) => pontos.some((p) => p.metrica === m));
  const metricas = cfg.metrica === todos ? metricasComPontos : metricasComPontos.filter((m) => m === cfg.metrica);
  return { pontos, fontesVis, metricas };
}


// Número de tópicos medidos por partição, quando um conjunto externo foi
// medido sobre outro número de tópicos que os vocabulários do IATexto (que
// partilham a partição do modelo). ``itens`` são rodadas da matriz ou
// pontos da curva (``fonte`` e ``n_topics``); ``rotulos`` o nome de cada
// fonte. ``null`` quando não há o que comparar.
function particoesDiferentes(itens, rotulos) {
  const maximo = (lista) => (lista.length ? Math.max(...lista.map((i) => i.n_topics)) : null);
  const internos = maximo(itens.filter((i) => !String(i.fonte).startsWith("ext:")));
  if (internos == null) return null;
  const externas = [...new Set(itens.map((i) => i.fonte).filter((f) => String(f).startsWith("ext:")))]
    .map((f) => [f, maximo(itens.filter((i) => i.fonte === f))])
    .filter(([, n]) => n !== internos);
  if (!externas.length) return null;
  return [["IATexto", internos], ...externas.map(([f, n]) => [rotulos[f] || f, n])];
}

// Nota de estado de ``particoesDiferentes``: os números de tópicos e a
// ressalva de que escores sobre partições diferentes não se comparam.
function NotaDasParticoes({ itens, rotulos }) {
  const { t } = useTranslation("results");
  const particoes = particoesDiferentes(itens, rotulos);
  if (!particoes) return null;
  const fontes = particoes
    .map(([source, count]) => t("coherence.note.partitionItem", { source, count }))
    .join(" · ");
  return <div className="coh-nota">{t("coherence.note.partitions", { fontes })}</div>;
}


// Notas de estado: linhas que pararam antes do N pedido, N acima dos
// termos que os vocabulários internos têm e partições de tamanhos
// diferentes.
function NotasDaCurva({ pontos, fontesVis, cfg, topNWords }) {
  const { t } = useTranslation("results");
  const paradas = fontesVis
    .map((f) => {
      const curtos = pontos.filter((p) => p.fonte === f.id && p.n_pedido > p.n_efetivo);
      return curtos.length ? [f, Math.max(...curtos.map((p) => p.n_efetivo))] : null;
    })
    .filter(Boolean);
  const acima = nsDoFormulario(cfg).filter((n) => n > topNWords);
  return (
    <>
      {paradas.map(([f, n]) => (
        <div key={f.id} className="coh-nota">
          {t("coherence.curve.note.stops", { source: f.label, n })}
        </div>
      ))}
      {acima.length > 0 && (
        <div className="coh-nota">
          {t("coherence.curve.note.aboveTopN", { max: topNWords, valores: acima.join(" · ") })}
        </div>
      )}
      <NotaDasParticoes
        itens={pontos.filter((p) => fontesVis.some((f) => f.id === p.fonte))}
        rotulos={Object.fromEntries(fontesVis.map((f) => [f.id, f.label]))}
      />
    </>
  );
}


// Cabeçalho de uma coluna de N, com o × que tira aquele N da curva.
function CabecalhoN({ n, onRemover, colSpan = 1 }) {
  const { t } = useTranslation("results");
  return (
    <th colSpan={colSpan} style={{ textAlign: "right", whiteSpace: "nowrap" }}>
      N={n}
      {onRemover && (
        <button
          type="button"
          className="link-acao coh-remover-n"
          title={t("coherence.curve.table.removeN", { n })}
          aria-label={t("coherence.curve.table.removeN", { n })}
          onClick={() => onRemover(n)}
        >
          ×
        </button>
      )}
    </th>
  );
}


// Cabeçalho da coluna de média: só "média", com o conjunto de N sobre o
// qual ela foi tirada no balão (a série inteira não cabe no título).
function CabecalhoMedia({ ns, colSpan = 1 }) {
  const { t } = useTranslation("results");
  const dica = ns.length
    ? t("coherence.curve.table.mean", { valores: ns.join(" · ") })
    : t("coherence.curve.table.meanNone");
  return (
    <th colSpan={colSpan} style={{ textAlign: "right" }} title={dica}>
      {t("coherence.curve.table.meanShort")}
    </th>
  );
}


// Tabela da vista Coerência: uma linha por vocabulário (e por métrica,
// com "Todas"), uma coluna por N e a média sobre os N comuns.
function TabelaCoerencia({ pontos, fontesVis, metricas, onRemover }) {
  const { t } = useTranslation("results");
  const linhas = fontesVis.flatMap((f) =>
    metricas
      .map((m) => ({ f, m, serie: serieDe(pontos, f.id, "score", m) }))
      .filter((l) => l.serie.length),
  );
  const ns = [...new Set(linhas.flatMap((l) => l.serie.map(([n]) => n)))].sort((a, b) => a - b);
  const comuns = nsComuns(linhas.map((l) => l.serie));
  return (
    <table className="app-table">
      <thead>
        <tr>
          <th>{t("coherence.matrix.vocabulary")}</th>
          {ns.map((n) => <CabecalhoN key={n} n={n} onRemover={onRemover} />)}
          <CabecalhoMedia ns={comuns} />
        </tr>
      </thead>
      <tbody>
        {linhas.map(({ f, m, serie }) => {
          const porN = new Map(serie);
          return (
            <tr key={`${f.id}|${m}`}>
              <td>
                {f.label}
                {metricas.length > 1 && <span className="coh-metrica"> · {ROTULOS_METRICAS[m]}</span>}
                {f.externo && <span className="ext-marca">ext</span>}
              </td>
              {ns.map((n) => <td key={n} className="coh-num">{fmt(porN.get(n))}</td>)}
              <td className="coh-num coh-media">{fmt(mediaSobre(serie, comuns))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}


// Tabela da vista Diversidade: TD e IRBO lado a lado em cada N.
function TabelaDiversidade({ pontos, fontesVis, onRemover }) {
  const { t } = useTranslation("results");
  const linhas = fontesVis
    .map((f) => ({ f, td: serieDe(pontos, f.id, "td"), irbo: serieDe(pontos, f.id, "irbo") }))
    .filter((l) => l.td.length);
  const ns = [...new Set(linhas.flatMap((l) => l.td.map(([n]) => n)))].sort((a, b) => a - b);
  const comuns = nsComuns(linhas.map((l) => l.td));
  return (
    <table className="app-table">
      <thead>
        <tr>
          <th rowSpan={2}>{t("coherence.matrix.vocabulary")}</th>
          {ns.map((n) => <CabecalhoN key={n} n={n} onRemover={onRemover} colSpan={2} />)}
          <CabecalhoMedia ns={comuns} colSpan={2} />
        </tr>
        <tr>
          {[...ns, "media"].flatMap((n) => [
            <th key={`${n}-td`} style={{ textAlign: "right" }}>TD</th>,
            <th key={`${n}-irbo`} style={{ textAlign: "right" }}>IRBO</th>,
          ])}
        </tr>
      </thead>
      <tbody>
        {linhas.map(({ f, td, irbo }) => {
          const tdN = new Map(td);
          const irboN = new Map(irbo);
          return (
            <tr key={f.id}>
              <td>
                {f.label}
                {f.externo && <span className="ext-marca">ext</span>}
              </td>
              {ns.flatMap((n) => [
                <td key={`${n}-td`} className="coh-num">{fmt(tdN.get(n))}</td>,
                <td key={`${n}-irbo`} className="coh-num">{fmt(irboN.get(n))}</td>,
              ])}
              <td className="coh-num coh-media">{fmt(mediaSobre(td, comuns))}</td>
              <td className="coh-num coh-media">{fmt(mediaSobre(irbo, comuns))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}


// Legenda da curva, na linha do cabeçalho e não sob os gráficos: um item
// por vocabulário, com a cor e o traço da linha, pelo nome curto quando
// houver. Clicar esconde ou mostra a linha em todos os
// painéis.
function LegendaDaCurva({ fontes, cores, ocultas, onAlternar }) {
  return (
    <div className="coh-legenda">
      {fontes.map((f) => (
        <button
          key={f.id}
          type="button"
          className={`coh-legenda-item${ocultas.has(f.id) ? " oculta" : ""}`}
          aria-pressed={!ocultas.has(f.id)}
          title={f.label}
          onClick={() => onAlternar(f.id)}
        >
          <span
            className="coh-legenda-traco"
            style={{ borderTopColor: cores[f.id], borderTopStyle: f.externo ? "dotted" : "solid" }}
          />
          {f.curto || f.label}
        </button>
      ))}
    </div>
  );
}


// "limpar" das medições, da matriz ou da curva: link de texto, como o
// "restaurar" e o "desfazer fusão" das barras (a lixeira é só excluir), com
// confirmação no diálogo e quantas saem.
function BotaoLimparMedicoes({ titulo, pergunta, onConfirmar }) {
  const { t } = useTranslation("results");
  const dialogs = useDialogs();
  const limpar = async () => {
    const ok = await dialogs.confirm({
      title: pergunta,
      message: t("coherence.clearAction.message"),
      okLabel: t("coherence.clearAction.ok"),
      variant: "danger",
    });
    if (ok) onConfirmar();
  };
  return (
    <button type="button" className="link-acao coh-limpar" title={titulo} onClick={limpar}>
      {t("misc.clear")}
    </button>
  );
}


// A vista inteira, abaixo do formulário. A barra (parâmetros, legenda,
// Coerência/Diversidade e a lixeira) fica parada; gráfico, notas e tabela
// rolam por baixo. O aproveitamento (% classificados) vai no balão dos
// parâmetros, para a legenda caber na mesma linha. ``editavel`` falso
// (matriz congelada, viewer) tira o × e a lixeira.
function VistaCurva({ curvaCoh, cfg, fontes, todos, topNWords, editavel }) {
  const { t } = useTranslation("results");
  const [ocultas, setOcultas] = useState(() => new Set());
  const blocoRef = useRef(null);
  const { pontos, fontesVis, metricas } = visiveis(curvaCoh.curva, cfg, fontes, todos);
  if (!fontesVis.length || !metricas.length) {
    curvaCoh.telaRef.current = null;
    const chave = temPontos(curvaCoh.curva) ? "notMeasured" : "empty";
    return <div className="coh-vazio">{t(`coherence.curve.${chave}`)}</div>;
  }
  const cores = coresDasFontes(fontes);
  const vista = curvaCoh.vistaGrafico;
  const alternar = (id) =>
    setOcultas((atual) => {
      const novas = new Set(atual);
      if (novas.has(id)) novas.delete(id);
      else novas.add(id);
      return novas;
    });
  const montar = (qual) =>
    buildCurveFigure(pontos, {
      vista: qual,
      fontes: fontesVis.filter((f) => !ocultas.has(f.id)),
      legenda: false,
      metricas,
      corDe: (id) => cores[id],
      rotuloMetrica: (m) => ROTULOS_METRICAS[m],
      rotuloEixoN: t("coherence.curve.axisN"),
      height: qual === "coerencia" && metricas.length > 2 ? 560 : 380,
    });
  const figura = montar(vista);
  curvaCoh.telaRef.current = {
    figuras: () =>
      VISTAS_DO_GRAFICO.map((qual) => ({ nome: t(ARQUIVO_DA_VISTA[qual]), ...figuraDoPlotly(montar(qual)) })),
    largura: () => blocoRef.current?.querySelector(".coh-curva-grafico")?.clientWidth || 900,
  };
  const onRemover = editavel ? (n) => curvaCoh.limpar(n) : null;
  const aproveitamento = curvaCoh.curva.aproveitamento != null
    ? t("coherence.matrix.classified", { pct: Number(curvaCoh.curva.aproveitamento).toLocaleString(localeUi()) })
    : undefined;
  return (
    <>
      <div className="coh-curva-topo">
        <span className="meta-mono" title={aproveitamento}>
          {t("coherence.curve.params", {
            window: cfg.janela ? cfg.janela : t("coherence.form.windowDefaultValue"),
          })}
        </span>
        <LegendaDaCurva fontes={fontesVis} cores={cores} ocultas={ocultas} onAlternar={alternar} />
        <div className="segmented">
          {VISTAS_DO_GRAFICO.map((v) => (
            <button
              key={v}
              type="button"
              className={vista === v ? "active" : ""}
              onClick={() => curvaCoh.setVistaGrafico(v)}
            >
              {t(`coherence.curve.view.${v}`)}
            </button>
          ))}
        </div>
        {editavel && (
          <BotaoLimparMedicoes
            titulo={t("coherence.clearAction.curve")}
            pergunta={t("coherence.clearAction.curveConfirm", { count: (curvaCoh.curva.pontos || []).length })}
            onConfirmar={() => curvaCoh.limpar()}
          />
        )}
      </div>
      <div className="coh-curva" ref={blocoRef}>
        <GraficoDaCurva figura={figura} vista={t(ARQUIVO_DA_VISTA[vista])} />
        <NotasDaCurva pontos={pontos} fontesVis={fontesVis} cfg={cfg} topNWords={topNWords} />
        <div className="app-table-wrap coh-curva-tabela">
          {vista === "diversidade" ? (
            <TabelaDiversidade pontos={pontos} fontesVis={fontesVis} onRemover={onRemover} />
          ) : (
            <TabelaCoerencia pontos={pontos} fontesVis={fontesVis} metricas={metricas} onRemover={onRemover} />
          )}
        </div>
        {curvaCoh.erro && <StatusNote kind="error" style={{ marginTop: 8 }}>⚠ {curvaCoh.erro}</StatusNote>}
      </div>
    </>
  );
}


export { BotaoLimparMedicoes, NotaDasParticoes, VistaCurva, coresDasFontes, medicoesDe, modoDaCurva, nsDoFormulario, particoesDiferentes, useCurva };
