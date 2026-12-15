// coherence.jsx — a seção "Coerência dos tópicos", usada por duas etapas.
//
// Avalia, sob demanda, o quão semanticamente coesas são as palavras que
// descrevem cada tópico. Uma rodada = um vocabulário (N-TF-IDF, N-Simi,
// χ², C-TF-IDF) sob uma métrica (C_V, C_NPMI, C_UCI, U_MASS), e os
// resultados vão preenchendo uma matriz vocabulário × métrica que o
// backend acumula em disco.
//
// ``scope`` decide QUAL modelo está sendo avaliado, e é a única
// diferença entre os dois usos:
//
// - ``"initial"`` — aba "Coerência" da Etapa 06. O modelo como a
//   modelagem o produziu. Refinar na Etapa 07 CONGELA a matriz: ela
//   continua na tela, com os escores que valem para aquele modelo, mas
//   não aceita rodada nova nem "limpar" — o modelo inicial não está
//   mais vivo para medir. Trocar os testes exige re-executar a
//   modelagem e refinar de novo.
// - ``"final"`` — aba "Coerência dos tópicos" da Etapa 08. O modelo
//   definitivo, depois do refinamento. Aqui refinar APAGA a matriz (o
//   backend a descarta), porque a tela promete descrever o modelo que o
//   usuário tem em mãos.
//
// Cada escopo tem os seus seletores no estado do wizard e o seu snapshot
// no backend, então as duas telas não interferem uma na outra.
//
// O estado de tela mora fora deste módulo, via ``useCoherence``, na
// etapa que hospeda a aba: a aba desmonta ao alternar para outra, e
// guardar o estado aqui dentro perderia a matriz, a ordenação e uma
// varredura em andamento a cada ida e volta.

import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { decimal, localeUi } from "./i18n/index.js";

import { Field, SliderValue } from "./orchestration/wizard_ui.jsx";
import { TOPIC_PALETTE, mapaDeCoresDeTopico, mapaDeTitulosDeTopico, numeroFormatado } from "./topicos.js";
import { SectionSwitch, StatusNote } from "./orchestration/primitives.jsx";
import { MenuMais } from "./steps/refine/shared.jsx";
import { GerenciarTopicosExternosModal, ImportadorDeTopicosExternos, NotasDeAvisos } from "./external_topics.jsx";
import { BotaoLimparMedicoes, NotaDasParticoes, VistaCurva, medicoesDe, modoDaCurva, nsDoFormulario, useCurva } from "./coherence_curve.jsx";
import { imagensDeFiguras } from "./exports/imagem_plotly.js";
import { BotaoDeEnvio, FORMATOS_DE_DADOS, MenuDeDownload } from "./exports/menu_de_download.jsx";


// Os vocabulários do IATexto, na ordem do app (espelha ``ROTULOS_FONTES``
// do backend); a filiação de cada um fica no balão de ajuda. O C-TF-IDF
// do BERTopic não entra: sai pela exportação dos vocabulários e volta,
// se o usuário quiser, como conjunto externo.
const FONTES = [
  { id: "ntfidf", label: "N-TF-IDF" },
  { id: "nsimi", label: "N-Simi" },
  { id: "chi2", label: "χ²" },
];

const METRICAS = [
  { id: "c_v", label: "C_V" },
  { id: "c_npmi", label: "C_NPMI" },
  { id: "c_uci", label: "C_UCI" },
  { id: "u_mass", label: "U_MASS" },
];

const FONTE_LABEL = Object.fromEntries(FONTES.map((f) => [f.id, f.label]));
const METRICA_LABEL = Object.fromEntries(METRICAS.map((m) => [m.id, m.label]));

// Textos de ajuda dos campos do formulário. Funções que recebem ``t``
// (nunca ``i18n.t`` em constante de módulo): resolvidas no render, para
// acompanharem a troca de idioma.
const helpFonte = (t) => ({
  what: t("coherence.help.source.what"),
});

const helpMetrica = (t) => ({
  what: t("coherence.help.metric.what"),
});

const helpTopN = (t) => ({
  what: t("coherence.help.topN.what"),
});

// Janela 0 = padrão do gensim. O slider diz só "padrão"; o número da
// métrica escolhida (c_v 110, c_npmi e c_uci 10, os dois em Todas) vai ao
// lado do título, para o valor caber numa linha e o slider não
// desalinhar do de top n. U_MASS não usa janela: sem complemento.
const JANELA_PADRAO = { c_v: 110, c_npmi: 10, c_uci: 10 };
function padraoDaJanela(t, metrica) {
  if (metrica === "u_mass") return null;
  return JANELA_PADRAO[metrica]
    ? t("coherence.form.windowDefaultOne", { n: JANELA_PADRAO[metrica] })
    : t("coherence.form.windowDefaultAll");
}

// Janela como a linha de parâmetros a escreve: 0 é "padrão".
const rotuloDaJanela = (t, janela) => (janela ? janela : t("coherence.form.windowDefaultValue"));

const helpJanela = (t) => ({
  what: t("coherence.help.window.what"),
});

// Espelha os defaults de ``DEFAULT_PROJECT_STATE``. Projetos salvos
// sem esta seção chegam sem ela na primeira renderização —
// sem este fallback os selects nasceriam sem valor (React reclama de
// componente não-controlado) e os sliders receberiam NaN.
const CFG_PADRAO = {
  fonte: "ntfidf",
  metrica: "c_v",
  topN: 5,
  janela: 0,
  curvaModo: "curta",
  curvaTopN: 5,
};

// Valor de "Todos" / "Todas" nos seletores de vocabulário e métrica.
const TODOS = "*";

const fmt = (v) => decimal(v, 3);

// Sufixo de uma rodada que não foi medida agora: de onde o valor veio.
function origemDaRodada(t, run) {
  return run.reaproveitada_de ? ` · ${t(`coherence.detail.reusedFrom.${run.reaproveitada_de}`)}` : "";
}


// Seção do estado do wizard que guarda os seletores de cada escopo.
const CHAVE_ESTADO = { initial: "coherence", final: "coherenceFinal" };

// De onde um escopo herda os seletores enquanto a sua seção for ``null``
// (tela nunca usada). A Etapa 08 começa igual à Etapa 06 para as duas
// não parecerem discordar; a primeira edição ou avaliação materializa a
// seção e as separa de vez.
const CHAVE_HERANCA = { final: "coherence" };

// Config da avaliação lida do estado do wizard, com os defaults por cima.
// Os controles e o hook leem pelo mesmo caminho — é isso que faz os
// parâmetros seguirem os mesmos dos dois lados da tela.
function cfgDeCoerencia(state, scope) {
  const herdada = CHAVE_HERANCA[scope];
  const salva = state[CHAVE_ESTADO[scope]] || (herdada && state[herdada]) || {};
  return semCompleto({ ...CFG_PADRAO, ...salva });
}

// Projeto salvo com a antiga caixa "Completo" ligada abre como
// Todos × Todas, que é a mesma varredura; o campo sai do estado.
function semCompleto(cfg) {
  const { completo, ...resto } = cfg;
  return completo ? { ...resto, fonte: TODOS, metrica: TODOS } : resto;
}

// Fonte de um conjunto de tópicos externos (``ext:<id>``)?
const ehExterna = (fonte) => String(fonte).startsWith("ext:");

// Vocabulários que a tela oferece: os três internos e, depois deles, os
// conjuntos externos importados no projeto (resumos do backend).
function fontesDisponiveis(externos) {
  return [
    ...FONTES,
    ...(externos || []).map((e) => ({ id: e.fonte, label: e.nome, externo: true })),
  ];
}

// Nome de exibição de cada fonte. Uma fonte externa que só existe nas
// rodadas (conjunto que a lista ainda não trouxe) sai pelo nome que o
// estado da coerência guarda em ``externos``.
function rotulosDasFontes(fontes, resultado) {
  const rotulos = Object.fromEntries(
    ((resultado && resultado.externos) || []).map((e) => [`ext:${e.id}`, e.nome]),
  );
  for (const f of fontes) rotulos[f.id] = f.label;
  return rotulos;
}

// Combinações vocabulário × métrica que a escolha atual pede. Um conjunto
// externo escolhido que saiu do projeto não pede nada.
function combinacoesDe(cfg, fontesDoProjeto = FONTES) {
  const fontes =
    cfg.fonte === TODOS ? fontesDoProjeto : fontesDoProjeto.filter((f) => f.id === cfg.fonte);
  const metricas = cfg.metrica === TODOS ? METRICAS : METRICAS.filter((m) => m.id === cfg.metrica);
  return fontes.flatMap((f) => metricas.map((m) => [f, m]));
}



// Título atual de cada tópico, como a Etapa 07 o deixou — incluindo os
// rótulos que o usuário escreveu à mão.
//
// Só a avaliação do modelo definitivo usa isto. Na Etapa 06 a linha
// mostra as palavras que a rodada mediu, porque lá a pergunta é qual
// vocabulário descreve melhor os tópicos; aqui o modelo está fechado e o
// que identifica um tópico é o nome que ele ganhou.
//
// Lido da lista de tópicos a cada render, e não gravado na rodada:
// renomear na Etapa 07 não invalida a matriz (trocar rótulo não muda a
// coerência), então um título congelado no momento da medição ficaria
// desatualizado exatamente no caso que interessa.
function mapaDeTitulos(topics) {
  return mapaDeTitulosDeTopico(topics);
}


// Índice das rodadas por "fonte|métrica" para o lookup da matriz.
function indexarRuns(runs) {
  const mapa = {};
  for (const run of runs || []) mapa[`${run.fonte}|${run.metrica}`] = run;
  return mapa;
}

// Diversidade de cada fonte. Ela depende só das listas de termos (fonte
// + top n), não da métrica, então qualquer rodada da fonte serve; rodadas
// gravadas antes do campo não têm o valor.
function diversidadePorFonte(runs) {
  const mapa = {};
  for (const run of runs || []) {
    if (run.diversity != null && mapa[run.fonte] == null) mapa[run.fonte] = run.diversity;
  }
  return mapa;
}


// Posição canônica de cada vocabulário — a ordem em que os controles os
// oferecem, com os externos depois dos internos. Serve de ordenação
// default da matriz e de critério de desempate quando duas linhas empatam
// na coluna escolhida.
function ordemDasFontes(fontes) {
  return Object.fromEntries(fontes.map((f, i) => [f.id, i]));
}


// Alterna a ordenação de uma tabela seguindo a convenção do resto do app
// (ver ``handleSort`` em viz.jsx): clicar na coluna ativa inverte a
// direção, clicar em outra troca de coluna. ``dirInicial`` decide a
// primeira direção — escore começa no mais alto, rótulo no natural.
function alternarOrdem(ordem, col, dirInicial) {
  if (ordem.by === col) return { by: col, dir: ordem.dir === "desc" ? "asc" : "desc" };
  return { by: col, dir: dirInicial };
}


// Seta da coluna ativa, no mesmo vocabulário visual das outras tabelas.
function setaOrdem(ordem, col) {
  if (ordem.by !== col) return "";
  return ordem.dir === "desc" ? " ↓" : " ↑";
}


// Estilo de cabeçalho clicável: a coluna ativa fica escura e sublinhada.
function estiloCabecalho(ordem, col, align = "right", extra = {}) {
  return {
    padding: "6px 10px",
    fontFamily: "var(--mono)",
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: "0.08em",
    whiteSpace: "nowrap",
    cursor: "pointer",
    userSelect: "none",
    textAlign: align,
    color: ordem.by === col ? "var(--ink)" : "var(--ink-3)",
    borderBottom: ordem.by === col ? "2px solid var(--ink)" : "1px solid var(--line)",
    ...extra,
  };
}


// Estado compartilhado da avaliação: a matriz acumulada, a célula
// aberta, a ordenação das tabelas e as ações. Vive na etapa que hospeda
// a aba (não dentro dos componentes) para sobreviver à troca de abas.
function useCoherence({ backend, jobId, modelComplete, state, setState, scope = "initial" }) {
  const { t } = useTranslation("results");
  const cfg = cfgDeCoerencia(state, scope);
  const [resultado, setResultado] = useState(null);
  const [rodando, setRodando] = useState(false);
  const [erro, setErro] = useState(null);
  const [selecionada, setSelecionada] = useState(null);
  // ``{ atual, total, rotulo }`` durante uma varredura; ``null`` numa
  // rodada avulsa, que é curta demais para valer progresso.
  const [progresso, setProgresso] = useState(null);
  // A varredura é um laço de requisições, não uma só: precisa de um
  // sinal fora do ciclo de render para parar entre as células — no
  // cancelamento do usuário ou quando a Etapa 06 sai de cena.
  const cancelarRef = useRef(false);
  // A ordenação das duas tabelas vive aqui, junto do resto do estado da
  // seção, para sobreviver à troca de abas como a matriz e a célula
  // aberta. Default da matriz: ordem canônica dos vocabulários. Default
  // do detalhe: do tópico menos coerente para o mais coerente — é o
  // menos coerente que interessa levar para a Etapa 07.
  const [ordemMatriz, setOrdemMatriz] = useState({ by: "fonte", dir: "asc" });
  const [ordemTopicos, setOrdemTopicos] = useState({ by: "score", dir: "asc" });
  // Conjuntos de tópicos externos do projeto (resumos), que entram no
  // seletor Vocabulário depois dos internos.
  const [externos, setExternos] = useState([]);
  const fontes = fontesDisponiveis(externos);
  // O item "Importar…" do menu chama o seletor de arquivo do importador
  // por aqui.
  const abrirImportacaoRef = useRef(null);
  // Subaba da seção: ``matriz`` (padrão) ou ``curva`` (curva por N), e o
  // estado da curva, que tem persistência própria.
  const [vista, setVista] = useState("matriz");
  const curva = useCurva({ backend, jobId, modelComplete, scope, cfg });
  const [gerenciando, setGerenciando] = useState(false);

  // Recarrega a matriz acumulada e os conjuntos externos quando a tela
  // ganha um modelo (inclusive ao reabrir o projeto). Sem modelo, o
  // backend responde 409 — nem chamamos, e a tela volta ao estado vazio.
  useEffect(() => {
    if (!modelComplete) {
      setResultado(null);
      setSelecionada(null);
      return undefined;
    }
    let cancelado = false;
    backend.api
      .getCoherence(jobId, scope)
      .then((res) => { if (!cancelado) setResultado(res); })
      .catch(() => { if (!cancelado) setResultado(null); });
    (backend.api.listExternalTopics?.(jobId) ?? Promise.resolve([]))
      .then((res) => { if (!cancelado) setExternos(res || []); })
      .catch(() => { if (!cancelado) setExternos([]); });
    return () => { cancelado = true; };
  }, [modelComplete, jobId, scope]);

  useEffect(() => () => { cancelarRef.current = true; }, []);

  // Uma célula. Devolve a chave avaliada, ou lança — quem chama decide
  // se aborta (rodada avulsa) ou anota e segue (varredura).
  const rodarCelula = async (fonte, metrica) => {
    const res = await backend.api.runCoherence(jobId, {
      fonte,
      metrica,
      top_n: cfg.topN,
      janela: cfg.janela,
      scope,
    });
    setResultado(res);
    return `${fonte}|${metrica}`;
  };

  const avaliarUma = ([f, m]) => {
    setRodando(true);
    setErro(null);
    rodarCelula(f.id, m.id)
      .then((chave) => setSelecionada(chave))
      .catch((err) => setErro(err.message || String(err)))
      .finally(() => setRodando(false));
  };

  // Varredura (Todos e/ou Todas): uma requisição por célula, em vez de
  // um único pedido gigante. A tabela preenche ao vivo, cada requisição
  // fica curta e o usuário pode parar no meio — o que já foi medido está
  // gravado em disco e permanece.
  //
  // Uma combinação que falha (um vocabulário indisponível, um tópico sem
  // palavras) não derruba a varredura: entra na conta de falhas e o laço
  // segue para a próxima.
  const avaliarVarias = async (combinacoes) => {
    setRodando(true);
    setErro(null);
    setSelecionada(null);
    cancelarRef.current = false;

    const falhas = [];
    for (let i = 0; i < combinacoes.length; i += 1) {
      if (cancelarRef.current) break;
      const [f, m] = combinacoes[i];
      setProgresso({ atual: i + 1, total: combinacoes.length, rotulo: `${f.label} · ${m.label}` });
      try {
        await rodarCelula(f.id, m.id);
      } catch (err) {
        falhas.push(`${f.label} · ${m.label}: ${err.message || String(err)}`);
      }
    }

    setProgresso(null);
    setRodando(false);
    if (falhas.length > 0) {
      setErro(
        t("coherence.sweepFailures", {
          failed: falhas.length,
          total: combinacoes.length,
          first: falhas[0],
        }),
      );
    }
  };

  // Congela os seletores herdados na primeira avaliação. Sem isto, uma
  // tela que nunca teve os campos editados continuaria espelhando a
  // outra: mexer no top n da Etapa 06 mudaria o formulário daqui sob uma
  // matriz já medida, e o clique seguinte a zeraria sem o usuário pedir.
  const materializarSeHerdado = () => {
    const chave = CHAVE_ESTADO[scope];
    if (setState && CHAVE_HERANCA[scope] && !state[chave]) {
      setState({ ...state, [chave]: cfg });
    }
  };

  // "Avaliar" da subaba ativa: células da matriz, ou medições da curva
  // (cada combinação em cada N pedido).
  const executar = () => {
    materializarSeHerdado();
    const combinacoes = combinacoesDe(cfg, fontes);
    if (combinacoes.length === 0) return undefined;
    if (vista === "curva") return curva.executar(medicoesDe(combinacoes, cfg));
    return combinacoes.length === 1 ? avaliarUma(combinacoes[0]) : avaliarVarias(combinacoes);
  };
  const cancelar = () => {
    cancelarRef.current = true;
    curva.cancelar();
  };

  // Conjunto recém-importado: entra na lista e fica escolhido no seletor
  // Vocabulário. Não avalia — isso continua sendo um clique em "Avaliar".
  const aoImportar = (resumo) => {
    setExternos((lista) => [...lista.filter((e) => e.id !== resumo.id), resumo]);
    if (setState) {
      setState({ ...state, [CHAVE_ESTADO[scope]]: { ...cfg, fonte: resumo.fonte } });
    }
  };

  // Conjunto excluído: a resposta já traz a lista que sobrou e as duas
  // matrizes e curvas sem ele; este escopo fica com as suas.
  const aoExcluir = (res) => {
    setExternos(res.conjuntos || []);
    setResultado(scope === "final" ? res.final : res.initial);
    curva.setCurva(scope === "final" ? res.curva_final : res.curva_initial);
    setSelecionada(null);
  };

  // Dados da subaba ativa, com a ficha no "Sobre": a curva leva todas as
  // janelas, fontes e métricas guardadas. O erro sobe para o menu de
  // download, que o mostra.
  const baixarDados = (formato) =>
    backend.api.downloadCoherenceData(jobId, { scope, view: vista === "curva" ? "curve" : "matrix" }, formato);

  // "Tudo (.zip)" da curva: os dois gráficos em PNG e SVG, desenhados como
  // na tela, e a planilha da curva.
  const baixarTudoDaCurva = async () => {
    const tela = curva.telaRef.current;
    if (!tela) throw new Error(t("coherence.curve.empty"));
    const imagens = await imagensDeFiguras(tela.figuras(), tela.largura());
    return backend.api.downloadCoherenceCurveAll(jobId, { scope, imagens });
  };

  const baixarVocabularios = () => backend.api.downloadCoherenceVocabularies(jobId, scope);

  const limpar = () => {
    backend.api
      .clearCoherence(jobId, scope)
      .then((res) => { setResultado(res); setSelecionada(null); })
      .catch((err) => setErro(err.message || String(err)));
  };

  // Vocabulário abre no natural; qualquer coluna de escore abre no maior.
  const ordenarMatriz = (col) =>
    setOrdemMatriz((o) => alternarOrdem(o, col, col === "fonte" ? "asc" : "desc"));
  const ordenarTopicos = (col) => setOrdemTopicos((o) => alternarOrdem(o, col, "asc"));

  // Matriz congelada: a Etapa 06 depois do primeiro refinamento. O
  // backend recusa rodar e limpar; a tela desabilita os dois antes de
  // pedir, para o usuário ver o porquê em vez de colher um erro.
  const congelado = scope === "initial" && !!(resultado && resultado.current_refined);

  return {
    resultado,
    externos,
    fontes,
    abrirImportacaoRef,
    aoImportar,
    aoExcluir,
    baixarDados,
    baixarTudoDaCurva,
    baixarVocabularios,
    gerenciando,
    setGerenciando,
    vista,
    setVista,
    curva,
    congelado,
    rodando: rodando || curva.rodando,
    progresso: curva.progresso || progresso,
    erro,
    selecionada,
    setSelecionada,
    executar,
    cancelar,
    limpar,
    ordemMatriz,
    ordenarMatriz,
    ordemTopicos,
    ordenarTopicos,
  };
}


// O que o formulário e o botão Avaliar (que mora na linha da troca de
// vista) dividem: a configuração, quantas medições ela pede e o que
// bloqueia a rodada. Com o piso de n-gramas acima de 1 o vocabulário não
// tem palavra isolada nenhuma, e a coerência só mede coocorrência entre
// palavras isoladas: o gensim descartaria todo termo e não sobraria
// tópico a medir. Bloqueia aqui em vez de deixar a rodada falhar.
function situacaoDaAvaliacao(state, scope, coh) {
  const cfg = cfgDeCoerencia(state, scope);
  const naCurva = coh.vista === "curva";
  const nCombinacoes = combinacoesDe(cfg, coh.fontes).length;
  const nMedicoes = naCurva ? nCombinacoes * nsDoFormulario(cfg).length : nCombinacoes;
  const ngramMin = state.preproc?.ngramMin ?? 1;
  const semUnigramas = ngramMin > 1;
  return { cfg, naCurva, nMedicoes, ngramMin, semUnigramas, bloqueado: coh.congelado || semUnigramas };
}

// Formulário da avaliação, no topo da aba. Duas colunas fixas, pareando
// os controles por natureza: o que avaliar (vocabulário + métrica) na
// primeira fileira, como medir (top n + janela) na segunda. O
// ``minmax(0, 1fr)`` prende as colunas à largura disponível em vez de
// deixá-las crescer com o conteúdo dos selects. O conjunto escolhido que
// não está na lista (excluído, ou a lista ainda não chegou) fica visível
// no select, sem nada a avaliar.
function FormularioCoerencia({ state, setState, modelComplete, coh, scope }) {
  const { t } = useTranslation("results");
  const { cfg, naCurva, ngramMin, semUnigramas } = situacaoDaAvaliacao(state, scope, coh);
  const chave = CHAVE_ESTADO[scope];
  const update = (patch) => setState({ ...state, [chave]: { ...cfg, ...patch } });
  const semJanela = cfg.metrica === "u_mass";
  const congelado = coh.congelado;
  const internas = coh.fontes.filter((f) => !f.externo);
  const externas = coh.fontes.filter((f) => f.externo);
  const ausente =
    cfg.fonte !== TODOS && !coh.fontes.some((f) => f.id === cfg.fonte) ? cfg.fonte : null;

  return (
    <div style={{ flexShrink: 0, marginBottom: 14 }}>
      <div className="coh-form">
        <Field label={t("coherence.form.evaluatedVocabulary")} help={helpFonte(t)}>
          <select
            className="select"
            value={cfg.fonte}
            disabled={congelado}
            onChange={(e) => update({ fonte: e.target.value })}
          >
            {internas.map((f) => (
              <option key={f.id} value={f.id}>{f.label}</option>
            ))}
            {(externas.length > 0 || ausente) && <option disabled>──────────</option>}
            {externas.map((f) => (
              <option key={f.id} value={f.id}>{f.label}</option>
            ))}
            {ausente && (
              <option value={ausente} disabled>
                {rotulosDasFontes(coh.fontes, coh.resultado)[ausente] ||
                  t("coherence.form.missingSet")}
              </option>
            )}
            <option disabled>──────────</option>
            <option value={TODOS}>{t("coherence.form.allSources")}</option>
          </select>
        </Field>

        <Field label={t("coherence.form.metric")} tech="coherence" help={helpMetrica(t)}>
          <select
            className="select"
            value={cfg.metrica}
            disabled={congelado}
            onChange={(e) => update({ metrica: e.target.value })}
          >
            {METRICAS.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
            <option disabled>──────────</option>
            <option value={TODOS}>{t("coherence.form.allMetrics")}</option>
          </select>
        </Field>

        {naCurva ? (
          <CampoDaSerie cfg={cfg} update={update} congelado={congelado} />
        ) : (
          <Field label={t("coherence.form.topNWords")} tech="topn" help={helpTopN(t)}>
            {/* Mínimo 2: a coerência mede coocorrência entre PARES de
                palavras, e com uma palavra por tópico não há par a medir —
                o gensim devolve NaN para o modelo inteiro. O backend
                recusa pelo mesmo motivo. */}
            <SliderValue
              min={2}
              max={30}
              value={cfg.topN}
              disabled={congelado}
              onChange={(v) => update({ topN: v })}
            />
          </Field>
        )}

        {/* 0 = "padrão": cada métrica fica com o padrão do gensim. O
            controle segue visível em U_MASS, desabilitado, para não
            aparecer e sumir a cada troca de métrica. */}
        <Field
          label={t("coherence.form.contextWindow")}
          tech="window_size"
          help={helpJanela(t)}
          aside={padraoDaJanela(t, cfg.metrica)}
        >
          <SliderValue
            min={0}
            max={200}
            value={cfg.janela}
            disabled={semJanela || congelado}
            onChange={(v) => update({ janela: v })}
            formatValue={(v) => (semJanela ? "n/a" : v === 0 ? rotuloDaJanela(t, 0) : String(v))}
          />
        </Field>

      </div>

      {!modelComplete && (
        <StatusNote kind="info" mono={false} style={{ marginTop: 10 }}>
          {t("coherence.form.runModelingNote")}
        </StatusNote>
      )}
      {semUnigramas && modelComplete && !congelado && (
        <StatusNote kind="info" mono={false} style={{ marginTop: 10 }}>
          {t("coherence.note.needsUnigramsNote", {
            min: ngramMin,
            max: state.preproc?.ngramMax ?? ngramMin,
          })}
        </StatusNote>
      )}
      {congelado && (
        <StatusNote kind="info" mono={false} style={{ marginTop: 10 }}>
          {t("coherence.note.frozenNote")}
        </StatusNote>
      )}
      {coh.erro && (
        <StatusNote kind="error" style={{ marginTop: 10 }}>⚠ {coh.erro}</StatusNote>
      )}
    </div>
  );
}


// Progresso e botão Avaliar, na linha da troca de vista (Matriz / Curva
// por N), para o formulário não gastar uma fileira só com eles. Numa
// varredura o botão vira o de parar: são várias rodadas, e o que já foi
// medido fica gravado. Numa rodada avulsa não há o que cancelar, é uma
// requisição só.
function AcaoDeAvaliar({ state, modelComplete, coh, scope }) {
  const { t } = useTranslation("results");
  const { cfg, naCurva, nMedicoes, semUnigramas, bloqueado } = situacaoDaAvaliacao(state, scope, coh);
  const dica = coh.congelado
    ? t("coherence.form.frozenByRefine")
    : semUnigramas
      ? t("coherence.form.needsUnigrams")
      : modelComplete
        ? ""
        : t("coherence.form.runModelingFirst");
  const rotulo = coh.rodando
    ? t("coherence.form.evaluating")
    : nMedicoes > 1
      ? t(naCurva ? "coherence.curve.form.evaluateMeasurements" : "coherence.form.evaluateCombinations", { count: nMedicoes })
      : t("coherence.form.evaluate");
  return (
    <div className="coh-acao">
      {coh.rodando && (
        <span className="coh-progresso">
          {coh.progresso
            ? `${coh.progresso.atual}/${coh.progresso.total} · ${coh.progresso.rotulo}`
            : cfg.fonte === "chi2"
              ? t("coherence.form.chi2FirstRun")
              : t("coherence.form.measuring")}
        </span>
      )}
      {coh.rodando && coh.progresso ? (
        <button className="btn ghost" onClick={coh.cancelar}>
          {t("common:actions.cancel")}
        </button>
      ) : (
        <button
          className="btn primary"
          disabled={!modelComplete || coh.rodando || bloqueado}
          onClick={coh.executar}
          title={dica}
        >
          {rotulo}
        </button>
      )}
    </div>
  );
}


// Campo de N da curva: a caixa da série padrão e, com ela desligada, o N
// avulso que cada "Avaliar" acrescenta.
function CampoDaSerie({ cfg, update, congelado }) {
  const { t } = useTranslation("results");
  return (
    <Field
      label={t("coherence.curve.form.nLabel")}
      tech="topn"
      help={{ what: t("coherence.curve.help.series.what")  }}
    >
      <select
        className="select"
        value={modoDaCurva(cfg)}
        disabled={congelado}
        onChange={(e) => update({ curvaModo: e.target.value })}
      >
        {["curta", "longa", "avulso"].map((modo) => (
          <option key={modo} value={modo}>{t(`coherence.curve.form.mode.${modo}`)}</option>
        ))}
      </select>
      {modoDaCurva(cfg) === "avulso" && (
        <div style={{ marginTop: 10 }}>
          <SliderValue
            min={2}
            max={30}
            value={cfg.curvaTopN}
            disabled={congelado}
            onChange={(v) => update({ curvaTopN: v })}
          />
        </div>
      )}
    </Field>
  );
}


// Aviso sobre rodadas que não descrevem o modelo desta tela.
//
// Só existem em projetos avaliados por versões anteriores do app, quando
// a Etapa 06 media o modelo vivo em vez de congelar a matriz no primeiro
// refinamento. O escore está lá, mas é de outro modelo.
//
// O estado normal ("refinado, logo congelado") é dito pelo formulário,
// que é onde estão os controles que o congelamento desabilita.
function NotaDoModelo({ state, scope }) {
  const { t } = useTranslation("results");
  if (scope !== "initial") return null;
  if (!(state.runs || []).some((r) => r.refined)) return null;
  return (
    <StatusNote kind="warn" mono={false} style={{ marginTop: 8 }}>
      {t("coherence.note.refinedRuns")}
    </StatusNote>
  );
}


// Detalhe por tópico de uma célula da matriz. O gensim devolve o escore
// de cada tópico e a média deles é o escore global, então este painel
// mostra de onde a média veio — e qual tópico a está puxando para baixo.
//
// Cada linha é nomeada pelas palavras que AQUELA rodada mediu (o backend
// monta o rótulo a partir delas), e não pelo rótulo automático do
// tópico: é assim que trocar de vocabulário mostra o seu efeito.
//
// Rodada de um conjunto externo: os tópicos são do arquivo, não do modelo.
// O número é o externo (a "classe N"), sem a numeração do app, e a cor é
// neutra — as cores e os títulos da Etapa 07 são dos tópicos do modelo.
function DetalhePorTopico({ run, ordem, onOrdenar, cores, titulos, rotulos }) {
  const { t } = useTranslation("results");
  if (!run || run.per_topic.length === 0) return null;
  const externo = ehExterna(run.fonte);
  // Barra = fração do melhor tópico na escala da métrica, a mesma regra
  // da cor das células: o pior não vira barra vazia só por ser o pior.
  const melhor = Math.max(...run.per_topic.map((tp) => tp.score));
  const largura = (score) => (fracaoDoMelhor(score, melhor, run.metrica) ?? 0) * 100;
  // Tópico fora do mapa (avaliação medida sobre um modelo com outra
  // composição) ainda ganha uma cor estável, derivada do próprio número.
  const cor = (n) =>
    externo ? "var(--ink-3)" : cores[n] || TOPIC_PALETTE[n % TOPIC_PALETTE.length];
  const numero = (n) => (externo ? String(n) : numeroFormatado(n));
  const titulosDoModelo = externo ? null : titulos;
  // Rodada gravada antes de o backend parar de embutir o número no
  // rótulo: a linha já mostra o número formatado à parte, então o
  // prefixo cru (base 0) sai aqui em vez de reaparecer duplicado.
  const palavras = (tp) => String(tp.label).replace(/^-?\d+\s+-\s+/, "");
  // Sem título atual (Etapa 06, ou tópico que saiu do modelo) a linha
  // cai no rótulo da própria rodada — as palavras medidas.
  const titulo = (tp) =>
    (titulosDoModelo && titulosDoModelo[tp.n]) || tp.rotulo_externo || palavras(tp);
  const dica = (tp) =>
    titulosDoModelo && titulosDoModelo[tp.n]
      ? t("coherence.detail.evaluatedWith", { title: titulosDoModelo[tp.n], words: palavras(tp) })
      : tp.rotulo_externo
        ? t("coherence.detail.evaluatedWith", { title: tp.rotulo_externo, words: palavras(tp) })
        : palavras(tp);
  const ordenados = [...run.per_topic].sort((a, b) => {
    const va = ordem.by === "n" ? a.n : a.score;
    const vb = ordem.by === "n" ? b.n : b.score;
    return ordem.dir === "asc" ? va - vb : vb - va;
  });
  return (
    <>
      <div
        style={{
          fontFamily: "var(--mono)",
          fontSize: 10,
          color: "var(--ink-3)",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
          marginBottom: 6,
          flexShrink: 0,
        }}
      >
        {t("coherence.detail.runInfo", {
          source: rotulos[run.fonte] || run.fonte,
          metric: METRICA_LABEL[run.metrica],
          words: run.top_n_efetivo,
          window: run.janela_efetiva ?? "n/a",
        })}
        {origemDaRodada(t, run)}
      </div>
      <NotasDeAvisos avisos={run.warnings} style={{ marginBottom: 6 }} />

      {/* Cabeçalho fora da área que rola, para os controles de ordenação
          continuarem à mão numa lista longa de tópicos. */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          flexShrink: 0,
          marginRight: 6,
        }}
      >
        <span
          style={estiloCabecalho(ordem, "n", "left", { padding: "6px 8px" })}
          onClick={() => onOrdenar("n")}
        >
          {t("coherence.detail.topic")}{setaOrdem(ordem, "n")}
        </span>
        <span
          style={estiloCabecalho(ordem, "score", "right", { padding: "6px 8px" })}
          onClick={() => onOrdenar("score")}
        >
          {t("coherence.detail.score")}{setaOrdem(ordem, "score")}
        </span>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 6 }}>
        <div style={{ display: "grid", gap: 3 }}>
          {ordenados.map((tp) => (
            <div key={tp.n} style={{ position: "relative", padding: "4px 8px", overflow: "hidden" }}>
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  height: "100%",
                  width: `${largura(tp.score)}%`,
                  background: cor(tp.n),
                  opacity: 0.16,
                  pointerEvents: "none",
                }}
              />
              <div
                style={{
                  position: "relative",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <span
                  title={dica(tp)}
                  style={{
                    fontSize: 12,
                    color: "var(--ink-2)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    display: "flex",
                    alignItems: "center",
                    gap: 7,
                    minWidth: 0,
                  }}
                >
                  <span
                    style={{
                      flexShrink: 0,
                      width: 8,
                      height: 8,
                      background: cor(tp.n),
                      display: "inline-block",
                    }}
                  />
                  <span
                    style={{
                      flexShrink: 0,
                      fontFamily: "var(--mono)",
                      fontWeight: 700,
                      color: cor(tp.n),
                    }}
                  >
                    {numero(tp.n)}
                  </span>
                  {externo ? (
                    <TituloExterno tp={tp} palavras={palavras(tp)} />
                  ) : (
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                      {titulo(tp)}
                    </span>
                  )}
                </span>
                <span style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--ink)" }}>
                  {fmt(tp.score)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}


// Linha de um tópico externo no detalhe: o rótulo do arquivo, os termos
// medidos e, riscados, os originais que ficaram fora da medição.
function TituloExterno({ tp, palavras }) {
  const { t } = useTranslation("results");
  return (
    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
      {tp.rotulo_externo && <span className="coh-rotulo-ext">{tp.rotulo_externo} · </span>}
      {palavras}
      {(tp.fora || []).map((termo) => (
        <span key={termo} className="ext-termo--fora coh-fora" title={t("coherence.detail.notMeasured")}>
          {termo}
        </span>
      ))}
    </span>
  );
}


// Diversidade de cada fonte por medida (``diversity`` = TD, ``irbo``).
function irboPorFonte(runs) {
  const mapa = {};
  for (const run of runs || []) {
    if (run.irbo != null && mapa[run.fonte] == null) mapa[run.fonte] = run.irbo;
  }
  return mapa;
}


// Opacidade máxima do carmim no fundo de uma célula: o melhor da coluna.
// Clara o bastante para o número seguir legível nos dois temas.
const OPACIDADE_MAXIMA = 32;

// Fração do melhor de um valor, de 0 a 1, medida a partir do 0 verdadeiro
// de cada escala: a AUSÊNCIA de coocorrência, e não a independência.
// Assim um negativo não some, e um negativo pior fica mais claro.
//
// - C_UCI e U_MASS são médias de log (PMI; probabilidade condicional): o
//   0 verdadeiro está em −∞, e a razão das coocorrências, em média
//   geométrica, é e^(valor − melhor).
// - C_NPMI vai de −1 (nunca juntos) a 1: (valor + 1) ÷ (melhor + 1).
// - C_V, TD e IRBO vão de 0 a 1: valor ÷ melhor (negativo raro vira 0).
//
// ``null`` quando a razão não diz nada (melhor ≤ 0 nas escalas de 0 a 1).
function fracaoDoMelhor(valor, melhor, coluna) {
  if (valor == null || melhor == null) return null;
  if (coluna === "c_uci" || coluna === "u_mass") return Math.exp(Math.min(0, valor - melhor));
  if (coluna === "c_npmi") return melhor > -1 ? Math.max(0, (valor + 1) / (melhor + 1)) : null;
  if (melhor <= 0) return null;
  return Math.max(0, valor / melhor);
}

// Fundo carmim de uma célula pela fração do melhor da coluna.
function fundoDaFracao(fracao) {
  if (fracao == null) return "transparent";
  const pct = Math.round(fracao * OPACIDADE_MAXIMA);
  return `color-mix(in srgb, var(--accent) ${pct}%, transparent)`;
}

// Melhor valor de uma coluna e a fonte que o tem: o maior, em todas (no
// U_MASS o maior é o mais perto de 0). ``valores`` é ``{fonte: valor}``.
function melhorDaColuna(valores) {
  let melhor = null;
  for (const [fonte, valor] of Object.entries(valores)) {
    if (valor != null && (melhor === null || valor > melhor.valor)) melhor = { fonte, valor };
  }
  return melhor;
}

// Diferença absoluta para o melhor da coluna, com sinal.
const fmtDiferenca = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v));

// Estilo e balão de uma célula numérica: o fundo pela fração do melhor, o
// melhor em negrito e, no balão, a diferença absoluta para ele. Com uma
// fonte só na coluna não há com o que comparar.
function comparacaoDaCelula(t, valor, melhor, coluna, rotulos, nFontes) {
  if (valor == null || !melhor || nFontes < 2) return { style: {}, title: null };
  const ehMelhor = valor === melhor.valor;
  return {
    style: {
      background: fundoDaFracao(fracaoDoMelhor(valor, melhor.valor, coluna)),
      fontWeight: ehMelhor ? 600 : 400,
    },
    title: ehMelhor
      ? t("coherence.matrix.best")
      : t("coherence.matrix.diffToBest", {
          diff: fmtDiferenca(valor - melhor.valor),
          source: rotulos[melhor.fonte] || melhor.fonte,
        }),
  };
}

// Valores de uma coluna da matriz por fonte: o escore da rodada, numa
// métrica; a medida, na diversidade.
function valoresDaColuna(fontes, porChave, coluna, diversidade, irbo) {
  const valores = {};
  for (const f of fontes) {
    if (coluna === "diversity") valores[f.id] = diversidade[f.id] ?? null;
    else if (coluna === "irbo") valores[f.id] = irbo[f.id] ?? null;
    else valores[f.id] = porChave[`${f.id}|${coluna}`]?.score ?? null;
  }
  return valores;
}


// Célula de TD ou IRBO: só leitura, com a mesma comparação das métricas.
function CelulaDeDiversidade({ valor, comparacao, cell }) {
  return (
    <td
      style={{ ...cell, color: "var(--ink-3)", ...comparacao.style }}
      title={comparacao.title || undefined}
    >
      {valor == null ? "·" : fmt(valor)}
    </td>
  );
}


// Matriz vocabulário × métrica. Cada célula avaliada é clicável e abre o
// detalhe por tópico daquela rodada; as vazias mostram um traço.
//
// Sem escore agregado entre métricas: as escalas e os sinais diferem.
// Cada coluna se compara com o melhor dela (``comparacaoDaCelula``): a
// cor dá a ordem de grandeza e o balão, a diferença exata.
function MatrizCoerencia({
  state,
  selecionada,
  onSelecionar,
  onLimpar,
  congelado,
  ordem,
  onOrdenar,
  scope,
  fontesDoProjeto,
  rotulos,
}) {
  const { t } = useTranslation("results");
  const runs = state.runs || [];
  const porChave = indexarRuns(runs);
  // Linhas possíveis: os vocabulários do projeto e, no fim, um externo
  // que só exista nas rodadas.
  const avulsas = [...new Set(runs.map((r) => r.fonte))]
    .filter((id) => !fontesDoProjeto.some((f) => f.id === id))
    .map((id) => ({ id, label: rotulos[id] || id, externo: ehExterna(id) }));
  const candidatas = [...fontesDoProjeto, ...avulsas];
  const ORDEM_FONTES = ordemDasFontes(candidatas);
  const metricas = METRICAS.filter((m) => runs.some((r) => r.metrica === m.id));
  const diversidade = diversidadePorFonte(runs);
  const irbo = irboPorFonte(runs);
  const temDiversidade = Object.keys(diversidade).length > 0;
  // Cabeçalho em duas linhas: os grupos "Coerência" e "Diversidade" em
  // cima, as colunas embaixo.
  const colunasCoerencia = metricas.length;
  const aproveitamentoExt = Object.fromEntries(
    (state.externos || []).map((e) => [`ext:${e.id}`, e.aproveitamento]),
  );
  const cell = { padding: "6px 10px", fontFamily: "var(--mono)", fontSize: 12, textAlign: "right" };

  // Valor de uma linha na coluna escolhida. ``null`` = célula não
  // avaliada, que a ordenação sempre joga para o fim.
  const valorNaColuna = (fonteId) => {
    if (ordem.by === "fonte") return ORDEM_FONTES[fonteId];
    if (ordem.by === "diversity") return diversidade[fonteId] ?? null;
    if (ordem.by === "irbo") return irbo[fonteId] ?? null;
    const run = porChave[`${fonteId}|${ordem.by}`];
    return run ? run.score : null;
  };

  const fontes = candidatas.filter((f) => runs.some((r) => r.fonte === f.id)).sort((a, b) => {
    const va = valorNaColuna(a.id);
    const vb = valorNaColuna(b.id);
    if (va === null && vb === null) return ORDEM_FONTES[a.id] - ORDEM_FONTES[b.id];
    if (va === null) return 1;
    if (vb === null) return -1;
    if (va === vb) return ORDEM_FONTES[a.id] - ORDEM_FONTES[b.id];
    return ordem.dir === "asc" ? va - vb : vb - va;
  });

  // Melhor de cada coluna e quantas fontes ela tem, para a comparação.
  const colunas = [...metricas.map((m) => m.id), "diversity", "irbo"];
  const resumoDasColunas = Object.fromEntries(
    colunas.map((coluna) => {
      const valores = valoresDaColuna(fontes, porChave, coluna, diversidade, irbo);
      const n = Object.values(valores).filter((v) => v != null).length;
      return [coluna, { melhor: melhorDaColuna(valores), n }];
    }),
  );
  const comparar = (valor, coluna) =>
    comparacaoDaCelula(
      t, valor, resumoDasColunas[coluna].melhor, coluna, rotulos, resumoDasColunas[coluna].n,
    );

  return (
    <div style={{ flexShrink: 0, marginBottom: 12 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 6,
        }}
      >
        <span className="meta-mono">
          {t("coherence.matrix.params", {
            topN: state.top_n,
            window: rotuloDaJanela(t, state.janela),
          })}
          {state.aproveitamento != null &&
            ` · ${t("coherence.matrix.classified", {
              pct: Number(state.aproveitamento).toLocaleString(localeUi()),
            })}`}
        </span>
        {!congelado && onLimpar && (
          <BotaoLimparMedicoes
            titulo={t("coherence.clearAction.matrix")}
            pergunta={t("coherence.clearAction.matrixConfirm", { count: (state.runs || []).length })}
            onConfirmar={onLimpar}
          />
        )}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="app-table">
          <thead>
            <tr>
              <th
                rowSpan={2}
                style={estiloCabecalho(ordem, "fonte", "left")}
                onClick={() => onOrdenar("fonte")}
              >
                {t("coherence.matrix.vocabulary")}{setaOrdem(ordem, "fonte")}
              </th>
              {colunasCoerencia > 0 && (
                <th colSpan={colunasCoerencia} className="coh-grupo" style={{ textAlign: "center" }}>
                  {t("coherence.matrix.coherence")}
                </th>
              )}
              {temDiversidade && (
                <th colSpan={2} className="coh-grupo" style={{ textAlign: "center" }}>
                  {t("coherence.matrix.diversity")}
                </th>
              )}
            </tr>
            <tr>
              {metricas.map((m) => (
                <th
                  key={m.id}
                  style={estiloCabecalho(ordem, m.id)}
                  onClick={() => onOrdenar(m.id)}
                  title={t("coherence.matrix.sortByMetric", { metric: m.label })}
                >
                  {m.label}{setaOrdem(ordem, m.id)}
                </th>
              ))}
              {temDiversidade && (
                <>
                  <th
                    style={estiloCabecalho(ordem, "diversity")}
                    onClick={() => onOrdenar("diversity")}
                    title={t("coherence.matrix.diversityHint")}
                  >
                    TD{setaOrdem(ordem, "diversity")}
                  </th>
                  <th
                    style={estiloCabecalho(ordem, "irbo")}
                    onClick={() => onOrdenar("irbo")}
                    title={t("coherence.matrix.irboHint")}
                  >
                    IRBO{setaOrdem(ordem, "irbo")}
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {fontes.map((f) => (
              <tr key={f.id} style={{ borderTop: "1px solid var(--line)" }}>
                <td style={{ ...cell, textAlign: "left", color: "var(--ink)" }}>
                  {f.label}
                  {f.externo && (
                    <span
                      className="ext-marca"
                      title={
                        aproveitamentoExt[f.id] != null
                          ? t("coherence.matrix.externalClassified", {
                              pct: Number(aproveitamentoExt[f.id]).toLocaleString(localeUi()),
                            })
                          : t("coherence.matrix.externalClassifiedNone")
                      }
                    >
                      ext
                    </span>
                  )}
                </td>
                {metricas.map((m) => {
                  const chave = `${f.id}|${m.id}`;
                  const run = porChave[chave];
                  const ativa = selecionada === chave;
                  const comparacao = comparar(run ? run.score : null, m.id);
                  return (
                    <td
                      key={m.id}
                      onClick={run ? () => onSelecionar(ativa ? null : chave) : undefined}
                      style={{
                        ...cell,
                        cursor: run ? "pointer" : "default",
                        color: run ? "var(--ink)" : "var(--ink-4)",
                        ...comparacao.style,
                        boxShadow: ativa ? "inset 0 0 0 1.5px var(--ink-3)" : "none",
                      }}
                      title={
                        run
                          ? [
                              comparacao.title,
                              t("coherence.matrix.cellInfo", {
                                words: run.top_n_efetivo,
                                window: run.janela_efetiva ?? "n/a",
                              }) + origemDaRodada(t, run),
                            ].filter(Boolean).join("\n")
                          : t("coherence.matrix.notEvaluated")
                      }
                    >
                      {run ? fmt(run.score) : "·"}
                      {run && run.top_n_efetivo !== state.top_n ? "*" : ""}
                    </td>
                  );
                })}
                {temDiversidade && (
                  <>
                    <CelulaDeDiversidade
                      valor={diversidade[f.id]}
                      comparacao={comparar(diversidade[f.id], "diversity")}
                      cell={cell}
                    />
                    <CelulaDeDiversidade
                      valor={irbo[f.id]}
                      comparacao={comparar(irbo[f.id], "irbo")}
                      cell={cell}
                    />
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {runs.some((r) => r.top_n_efetivo !== state.top_n) && (
        <div style={{ fontSize: 11, color: "var(--ink-4)", marginTop: 6 }}>
          {t("coherence.matrix.fewerWordsNote")}
        </div>
      )}
      <NotaDoModelo state={state} scope={scope} />
    </div>
  );
}


// Vocabulários da curva: os do projeto e, no fim, um externo que só
// exista nos pontos (conjunto que a lista ainda não trouxe).
function fontesDaCurva(coh) {
  const externos = (coh.curva.curva && coh.curva.curva.externos) || [];
  const avulsos = externos
    .filter((e) => !coh.fontes.some((f) => f.id === `ext:${e.id}`))
    .map((e) => ({ id: `ext:${e.id}`, label: e.nome, externo: true }));
  return [...coh.fontes, ...avulsos];
}


// A subaba ativa tem algo medido para exportar?
function temAlgoParaExportar(coh) {
  if (coh.vista === "curva") return !!(coh.curva.curva && coh.curva.curva.pontos.length);
  return !!(coh.resultado && coh.resultado.runs.length);
}


// Ícone de download da seção: os dados da
// subaba ativa, o "Tudo (.zip)" da curva e os vocabulários dos tópicos no
// formato da importação de externos. A Etapa 06 congelada não exporta os
// vocabulários: o modelo vivo já é o refinado.
function DownloadDaCoerencia({ coh, modelComplete }) {
  const { t } = useTranslation("results");
  const temDados = temAlgoParaExportar(coh);
  const naCurva = coh.vista === "curva";
  const extras = [
    naCurva && temDados && {
      chave: "tudo",
      rotulo: t("coherence.download.all"),
      titulo: t("coherence.download.allTip"),
      baixar: coh.baixarTudoDaCurva,
    },
    modelComplete && !coh.congelado && {
      chave: "vocabularios",
      rotulo: t("coherence.download.vocabularies"),
      titulo: t("coherence.download.vocabulariesTip"),
      baixar: coh.baixarVocabularios,
    },
  ].filter(Boolean);
  return (
    <MenuDeDownload
      oQue={t("coherence.download.what")}
      disabled={!temDados && extras.length === 0}
      extras={extras}
      dados={
        temDados
          ? {
              formatos: FORMATOS_DE_DADOS,
              baixar: coh.baixarDados,
              variasTabelas: !naCurva,
            }
          : undefined
      }
    />
  );
}


// O ícone de download e o menu "⋯" da seção, com as ações sobre os
// vocabulários. Moram no cabeçalho de quem hospeda a aba (a fileira de
// abas da Etapa 06, o cabeçalho da seção na Etapa 08). A matriz congelada
// não mede nada, mas importar continua permitido — o conjunto vale também
// para a Etapa 08.
function MenuDaCoerencia({ coh, modelComplete, backend, jobId }) {
  const { t } = useTranslation("results");
  return (
    <div className="coh-menu">
      <BotaoDeEnvio
        titulo={t("coherence.menu.importTip")}
        disabled={!modelComplete}
        abrir={() => coh.abrirImportacaoRef.current && coh.abrirImportacaoRef.current()}
      />
      <DownloadDaCoerencia coh={coh} modelComplete={modelComplete} />
      {coh.externos.length > 0 && (
        <MenuMais
          titulo={t("coherence.menu.title")}
          itens={[{ label: t("coherence.menu.manage"), onClick: () => coh.setGerenciando(true) }]}
        />
      )}
      <ImportadorDeTopicosExternos
        api={backend.api}
        jobId={jobId}
        abrirRef={coh.abrirImportacaoRef}
        onImportado={coh.aoImportar}
      />
      {coh.gerenciando && (
        <GerenciarTopicosExternosModal
          api={backend.api}
          jobId={jobId}
          conjuntos={coh.externos}
          onExcluido={coh.aoExcluir}
          onClose={() => coh.setGerenciando(false)}
        />
      )}
    </div>
  );
}


// A aba "Coerência" inteira: formulário no topo, matriz logo abaixo
// (ambos fixos) e o detalhe por tópico embaixo, rolando por dentro.
// ``somenteLeitura`` (viewer exportado) tira o formulário e o "limpar":
// lá não há como medir, só ler as rodadas embutidas.
function CoherenceTab({ state, setState, modelComplete, coh, scope = "initial", topics, somenteLeitura = false }) {
  const { t } = useTranslation("results");
  const runs = coh.resultado ? coh.resultado.runs || [] : [];
  const porChave = indexarRuns(runs);
  const selecionado = coh.selecionada ? porChave[coh.selecionada] : null;
  const cores = mapaDeCoresDeTopico(topics);
  // Títulos atuais só no modelo definitivo — ver ``mapaDeTitulos``.
  const titulos = scope === "final" ? mapaDeTitulos(topics) : null;
  const rotulos = rotulosDasFontes(coh.fontes, coh.resultado);
  const naCurva = coh.vista === "curva";

  return (
    <>
      <div className="coh-subabas">
        <SectionSwitch
          options={[
            ["matriz", t("coherence.curve.tab.matrix")],
            ["curva", t("coherence.curve.tab.curve")],
          ]}
          value={coh.vista}
          onChange={coh.setVista}
        />
        {!somenteLeitura && (
          <AcaoDeAvaliar state={state} modelComplete={modelComplete} coh={coh} scope={scope} />
        )}
      </div>
      {!somenteLeitura && (
        <FormularioCoerencia
          state={state}
          setState={setState}
          modelComplete={modelComplete}
          coh={coh}
          scope={scope}
        />
      )}

      {naCurva ? (
        <VistaCurva
          curvaCoh={coh.curva}
          cfg={
            somenteLeitura
              ? {
                  ...cfgDeCoerencia(state, scope),
                  fonte: TODOS,
                  metrica: TODOS,
                  janela: coh.curva.curva?.janela ?? 0,
                }
              : cfgDeCoerencia(state, scope)
          }
          fontes={fontesDaCurva(coh)}
          todos={TODOS}
          topNWords={state.topics?.topNWords ?? 10}
          editavel={!somenteLeitura && !coh.congelado}
        />
      ) : runs.length === 0 ? (
        // Sem modelo, e com a matriz congelada sem nada medido, o
        // formulário já mostra o aviso — repetir aqui seria dizer a mesma
        // coisa duas vezes na mesma tela.
        modelComplete && !coh.congelado && (
          <div style={{ fontSize: 12.5, color: "var(--ink-4)", lineHeight: 1.5, maxWidth: 520 }}>
            {t("coherence.emptyIntro")}
            {scope === "final" ? t("coherence.emptyFinal") : t("coherence.emptyInitial")}
          </div>
        )
      ) : (
        <>
          <MatrizCoerencia
            state={coh.resultado}
            selecionada={coh.selecionada}
            onSelecionar={coh.setSelecionada}
            onLimpar={somenteLeitura ? null : coh.limpar}
            congelado={coh.congelado}
            ordem={coh.ordemMatriz}
            onOrdenar={coh.ordenarMatriz}
            scope={scope}
            fontesDoProjeto={coh.fontes}
            rotulos={rotulos}
          />
          <NotaDasParticoes itens={runs} rotulos={rotulos} />
          {selecionado ? (
            <DetalhePorTopico
              run={selecionado}
              ordem={coh.ordemTopicos}
              onOrdenar={coh.ordenarTopicos}
              cores={cores}
              titulos={titulos}
              rotulos={rotulos}
            />
          ) : (
            <div style={{ fontSize: 12, color: "var(--ink-4)" }}>
              {t("coherence.clickCell")}
            </div>
          )}
        </>
      )}
    </>
  );
}


export { CoherenceTab, FONTES, FONTE_LABEL, MenuDaCoerencia, useCoherence };
