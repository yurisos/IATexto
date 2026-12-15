// step_lexical.jsx — Etapa 04 do assistente (Estatísticas lexicais).
//
// A etapa serve para o usuário verificar os efeitos do pré-processamento
// no vocabulário antes de seguir para a modelagem. Conteúdo principal: duas
// tabelas paginadas (stats_vocabulario_df + df_stopwords). Dispara
// automaticamente o estágio de vetorização na montagem quando o corpus está
// presente mas o estágio ainda não rodou.
//
// As duas tabelas também alimentam as listas do usuário da Etapa 03: uma
// linha do vocabulário pode ser marcada como stopword, e uma stopword
// reconhecida como palavra válida. As marcações ficam pendentes até a
// revisão em bloco — ver ``lexical_marks.jsx``.

import React, { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { HeaderStats, Kv, KvGrupo, SideAid, StepHeader, TextoB } from "../orchestration/wizard_ui.jsx";
import { StepSplit } from "../split.jsx";
import { MarcaDeForma, Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA, StatusNote } from "../orchestration/primitives.jsx";
import { decimal, localeUi, percentual } from "../i18n/index.js";
import { limparComEsc } from "../shortcuts.js";
import {
  PendingMarksBar,
  acaoDaPreservacao,
  dicaDoMotivo,
  planejarAplicacao,
  useLexicalMarks,
} from "./lexical_marks.jsx";
import { execucaoRefaz } from "./itinerario.js";
import { FORMATOS_DE_TABELA, MenuDeDownload } from "../exports/menu_de_download.jsx";

const VOCAB_PAGE_SIZES = PAGE_SIZES_TABELA;
// Coluna do botão de marcação: largura do conteúdo e sem folga à direita,
// para o botão ficar colado à palavra.
const PAD_ESTREITA = "2px 0 2px 6px";

// Tabela de dados genérica usada por VocabularyStatsTable e StopwordsTable —
// skin e comportamento de rolagem/hover padrão do app (``.app-table``),
// cabeçalho ordenável por clique. A paginação em si fica por conta de quem
// chama, via o `Pager` compartilhado logo abaixo da tabela.
function SortableTable({ columns, rows, density = "normal", sortBy, sortDir, onSort, rowClassName, onRowClick }) {
  const { t } = useTranslation("preparation");
  const cellPad = density === "compact" ? "4px 8px" : "6px 10px";
  return (
    // Sem altura fixa: a coluna já é limitada pela altura do painel
    // (``grid-template-rows: minmax(0,1fr)`` em ``.step-split``), então um
    // teto em pixels só deixava a tabela parando no meio da div com espaço
    // vazio abaixo. ``flex: 1`` + ``minHeight: 0`` faz a tabela ocupar o que
    // sobra e rolar por dentro, com o ``Pager`` ancorado embaixo.
    <div className="app-table-wrap" style={{ flex: 1, minHeight: 0 }}>
      <table className="app-table" style={{ fontSize: density === "compact" ? 11.5 : 12.5 }}>
        <thead>
          <tr>
            {columns.map((c, i) => {
              const active = sortBy && c.sortKey && c.sortKey === sortBy;
              const canSort = !!c.sortKey && !!onSort;
              return (
                <th
                  key={i}
                  onClick={canSort ? () => onSort(c.sortKey) : undefined}
                  title={c.title}
                  style={{
                    textAlign: c.align || "left",
                    padding: c.estreita ? PAD_ESTREITA : cellPad,
                    width: c.estreita ? 1 : undefined,
                    color: active ? "var(--accent)" : undefined,
                    fontWeight: active ? 600 : undefined,
                    cursor: canSort ? "pointer" : "default",
                    userSelect: "none",
                  }}
                >
                  {c.label}
                  {active && <span style={{ marginLeft: 3 }}>{sortDir === "asc" ? "↑" : "↓"}</span>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                style={{
                  padding: 18,
                  textAlign: "center",
                  fontFamily: "var(--mono)",
                  fontSize: 11,
                  color: "var(--ink-4)",
                  fontStyle: "italic",
                }}
              >
                {t("lexical.noPageData")}
              </td>
            </tr>
          ) : (
            rows.map((row, i) => (
              <tr
                key={i}
                className={rowClassName ? rowClassName(row) : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                style={onRowClick ? { cursor: "pointer" } : undefined}
              >
                {columns.map((c, j) => (
                  <td
                    key={j}
                    style={{
                      padding: c.estreita ? PAD_ESTREITA : cellPad,
                      width: c.estreita ? 1 : undefined,
                      textAlign: c.align || "left",
                      fontFamily: c.mono ? "var(--mono)" : "var(--sans)",
                      color: c.muted ? "var(--ink-3)" : "var(--ink)",
                    }}
                  >
                    {c.render ? c.render(row) : row[c.key]}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}


// Botão da coluna de marcação. Desligado, fica apagado até o hover da
// linha, para a coluna não competir com os dados.
// Uma forma da coluna "Formas originais", com a contagem. O emoji é maior,
// leva o nome no balão e, clicado, vai para a área de transferência: assim
// ele entra no dicionário de correções da Etapa 03 sem ser digitado.
// O app já grava a forma sem o seletor
// de variação, que o servidor também tira.
function FormaDaTabela({ forma }) {
  const { t } = useTranslation("preparation");
  const [copiada, setCopiada] = useState(false);
  const contagem = ` (${forma.contagem.toLocaleString(localeUi())})`;
  if (!forma.nome_emoji) return <>{forma.forma}{contagem}</>;
  const copiar = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(forma.forma.replace(/\uFE0F/g, "")).then(() => {
      setCopiada(true);
      setTimeout(() => setCopiada(false), 1200);
    }).catch(() => {});
  };
  return (
    <>
      <button
        type="button"
        className="emoji-no-texto lex-forma-emoji"
        title={`${forma.nome_emoji} · ${t(copiada ? "lexical.emojiCopied" : "lexical.emojiCopy")}`}
        onClick={copiar}
      >
        {forma.forma}
      </button>
      {contagem}
    </>
  );
}

function BotaoMarca({ tipo, ativo, disabled, title, onClick }) {
  return (
    <button
      type="button"
      className={`lex-mark lex-mark--${tipo}` + (ativo ? " is-on" : "")}
      disabled={disabled}
      title={title}
      aria-pressed={ativo}
      onClick={(e) => {
        // A linha inteira também marca; sem isto o clique no botão subiria
        // até ela e a marcação seria desfeita no mesmo gesto.
        e.stopPropagation();
        onClick();
      }}
    >
      {tipo === "stop" ? "⊘" : "✓"}
    </button>
  );
}


function VocabularyStatsTable({ backend, vectorizeReady, showOcorrencias, marcadas, onMarcar, travada, onConsulta }) {
  const { t } = useTranslation("preparation");
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sortBy, setSortBy] = useState("frequencia");
  const [sortDir, setSortDir] = useState("desc");
  const [pageSize, setPageSize] = useState(PAGE_SIZE_TABELA);
  useEffect(() => { onConsulta?.({ q: debouncedQuery, sortBy, sortDir }); }, [debouncedQuery, sortBy, sortDir]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const handleSort = (key) => {
    if (key === sortBy) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(key);
      setSortDir(key === "palavra" || key === "formas" ? "asc" : "desc");
    }
    setPage(0);
  };

  const refaz = execucaoRefaz(backend, "vectorize");
  useEffect(() => {
    if (!vectorizeReady || !backend?.project?.id || refaz) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    backend.api
      .getVocabularyStats(backend.project.id, page, pageSize, debouncedQuery, sortBy, sortDir)
      .then((res) => { if (!cancelled) setData(res); })
      .catch((e) => { if (!cancelled) setError(e.message || String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [vectorizeReady, backend?.project?.id, page, pageSize, debouncedQuery, refaz, sortBy, sortDir]);

  if (!vectorizeReady) return null;
  if (error) {
    return <StatusNote kind="error">⚠ {error}</StatusNote>;
  }

  // Coluna "Formas originais" — renderizada só quando lemma/stem
  // ativos. Mostra as formas que colapsaram no lema/stem COM sua
  // contagem de ocorrências (ex.: "correndo (5), correu (3)"); "+N"
  // quando há mais formas distintas do que o backend envia (cap 6).
  // Em corpus multilíngue a mesma forma de superfície pode virar dois
  // tokens diferentes — "genes" reduz a "gene" em português e permanece
  // "genes" em francês —, e as duas linhas ficam lado a lado sem nada que
  // explique por que existem duas. A marca de idioma é o que as distingue.
  // Fora do multilíngue o backend manda a lista vazia e a marca some.
  // Mais de um idioma DISTINTO na página, não "algum idioma marcado": em
  // corpus monolíngue o backend também preenche ``linguas`` (com a única
  // língua da execução), e a marca aparecia em toda linha sem distinguir
  // nada — só poluindo a coluna com um "pt" repetido 204 vezes.
  const multilingue =
    new Set((data?.rows || []).flatMap((r) => r.linguas || [])).size > 1;
  const columns = [
    {
      key: "palavra",
      label: t("common:terms.word"),
      sortKey: "palavra",
      render: (r) => (
        <>
          {r.nome_emoji
            ? <span className="emoji-no-texto" title={r.nome_emoji}>{r.palavra}</span>
            : r.palavra}
          {multilingue && (r.linguas || []).length > 0 && (
            <span
              className="lang-tag"
              title={t("lexical.tokenLangTitle", { langs: (r.linguas || []).join(", ") })}
            >
              {(r.linguas || []).join("·")}
            </span>
          )}
          <MarcaDeForma
            palavra={r.palavra}
            reduzPara={r.reduz_para}
            formaEStopword={r.forma_e_stopword}
          />
        </>
      ),
    },
    { key: "frequencia", label: "F", title: t("lexical.colFTitle"), align: "right", mono: true, sortKey: "frequencia", render: (r) => r.frequencia.toLocaleString(localeUi()) },
    { key: "contingencia", label: "N", title: t("lexical.colNTitle"), align: "right", mono: true, sortKey: "contingencia", render: (r) => r.contingencia.toLocaleString(localeUi()) },
    { key: "tfidf_medio", label: "TF-IDF", title: t("lexical.colTfidfTitle"), align: "right", mono: true, sortKey: "tfidf", render: (r) => decimal(r.tfidf_medio, 3) },
  ];
  if (showOcorrencias) {
    columns.splice(1, 0, {
      key: "formas_associadas",
      label: t("lexical.colOriginalForms"),
      sortKey: "formas",
      render: (r) => {
        const formas = r.formas_associadas || [];
        const nFormas = r.n_formas || 0;
        if (formas.length === 0) return "·";
        const restante = nFormas - formas.length;
        return (
          <span style={{ fontSize: 12, color: "var(--ink-2)", lineHeight: 1.4 }}>
            {formas.map((f, i) => (
              <React.Fragment key={f.forma}>
                {i > 0 && ", "}
                <FormaDaTabela forma={f} />
              </React.Fragment>
            ))}
            {restante > 0 && (
              <span
                style={{ color: "var(--ink-4)", marginLeft: 4 }}
                title={t("lexical.moreForms", { count: restante, total: nFormas.toLocaleString(localeUi()) })}
              >
                +{restante.toLocaleString(localeUi())}
              </span>
            )}
          </span>
        );
      },
    });
  }
  if (onMarcar) {
    columns.unshift({
      key: "_marca",
      label: "",
      estreita: true,
      render: (r) => (
        <BotaoMarca
          tipo="stop"
          ativo={!!marcadas?.[r.palavra]}
          disabled={travada}
          title={t(marcadas?.[r.palavra] ? "lexical.marks.unmark" : "lexical.marks.markStop")}
          onClick={() => onMarcar(r)}
        />
      ),
    });
  }

  return (
    // Coluna em flex para a tabela poder crescer até o pé do painel: a busca
    // e o ``Pager`` ficam com a altura que pedem, a tabela leva o resto.
    // ``flex: 1`` e não ``height: 100%`` — o pai (``.lexical-col``) já é flex,
    // e 100% ali somaria a altura do título e faria a coluna transbordar.
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {/* L2 — campo de busca acima da tabela. */}
      <div style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 10 }}>
        <input
          type="search"
          className="input mono"
          style={{ width: 240, minWidth: 0, flex: "0 1 auto", fontSize: 12 }}
          data-find
          placeholder={t("lexical.searchWord")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={limparComEsc(query, () => setQuery(""))}
        />
        {loading && (
          <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--accent)" }}>↻</span>
        )}
      </div>
      {data && data.rows.length > 0 ? (
        <>
          <SortableTable
            columns={columns}
            rows={data.rows}
            sortBy={sortBy}
            sortDir={sortDir}
            onSort={handleSort}
            rowClassName={(r) => (marcadas?.[r.palavra] ? "lex-row--stop" : undefined)}
            onRowClick={travada ? undefined : onMarcar}
          />
          <Pager
            total={data.total}
            page={page}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={(n) => { setPageSize(n); setPage(0); }}
            pageSizes={VOCAB_PAGE_SIZES}
          />
        </>
      ) : data && data.rows.length === 0 ? (
        <div style={{ padding: 18, fontFamily: "var(--mono)", fontSize: 12, color: "var(--ink-4)", fontStyle: "italic" }}>
          {debouncedQuery
            ? t("lexical.noWordMatch", { query: debouncedQuery })
            : t("lexical.emptyVocab")}
        </div>
      ) : loading ? (
        <div className="nota-painel">{t("lexical.loadingVocab")}</div>
      ) : null}
    </div>
  );
}


// Título do botão de marcação de uma stopword reconhecida: diz o que a
// marcação vai gravar, ou por que ela não é possível.
function tituloDaMarcaKeep(t, linha, ativa) {
  if (ativa) return t("lexical.marks.unmark");
  const acao = acaoDaPreservacao(linha);
  if (acao === "bloqueada") return t("lexical.marks.blockedDiscard");
  if (acao === "tiraPersonalizada") return t("lexical.marks.markKeepDropsCustom");
  return t("lexical.marks.markKeep");
}


function StopwordsTable({ backend, preprocessReady, marcadas, onMarcar, travada, onConsulta }) {
  const { t } = useTranslation("preparation");
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sortBy, setSortBy] = useState("contagem");
  const [sortDir, setSortDir] = useState("desc");
  const [pageSize, setPageSize] = useState(PAGE_SIZE_TABELA);
  useEffect(() => { onConsulta?.({ q: debouncedQuery, sortBy, sortDir }); }, [debouncedQuery, sortBy, sortDir]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const handleSort = (key) => {
    if (key === sortBy) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(key);
      setSortDir(key === "stopword" ? "asc" : "desc");
    }
    setPage(0);
  };

  const refaz = execucaoRefaz(backend, "preprocess");
  useEffect(() => {
    if (!preprocessReady || !backend?.project?.id || refaz) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    backend.api
      .getVocabularyStopwords(backend.project.id, page, pageSize, debouncedQuery, sortBy, sortDir)
      .then((res) => { if (!cancelled) setData(res); })
      .catch((e) => { if (!cancelled) setError(e.message || String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [preprocessReady, backend?.project?.id, page, pageSize, debouncedQuery, refaz, sortBy, sortDir]);

  if (!preprocessReady) return null;
  if (error) {
    return <StatusNote kind="error">⚠ {error}</StatusNote>;
  }
  if (loading && !data) {
    return <div className="nota-painel nota-painel--compacta">{t("common:actions.loading")}</div>;
  }
  if (!data) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 10 }}>
        <input
          type="search"
          className="input mono"
          style={{ width: 240, minWidth: 0, flex: "0 1 auto", fontSize: 12 }}
          data-find
          placeholder={t("lexical.searchStopword")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={limparComEsc(query, () => setQuery(""))}
        />
        {loading && (
          <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--accent)" }}>↻</span>
        )}
      </div>
      {data.rows.length === 0 ? (
        <div style={{ padding: 18, fontFamily: "var(--mono)", fontSize: 12, color: "var(--ink-4)", fontStyle: "italic" }}>
          {debouncedQuery ? t("lexical.noStopwordMatch", { query: debouncedQuery }) : t("lexical.noStopwords")}
        </div>
      ) : (
        <>
          <SortableTable
            rowClassName={(r) => (marcadas?.[r.stopword] ? "lex-row--keep" : undefined)}
            onRowClick={onMarcar && !travada ? (r) => r.motivo !== "descarte" && onMarcar(r) : undefined}
            columns={[
              ...(onMarcar
                ? [{
                    key: "_marca",
                    label: "",
                    estreita: true,
                    render: (r) => (
                      <BotaoMarca
                        tipo="keep"
                        ativo={!!marcadas?.[r.stopword]}
                        disabled={travada || r.motivo === "descarte"}
                        title={tituloDaMarcaKeep(t, r, !!marcadas?.[r.stopword])}
                        onClick={() => onMarcar(r)}
                      />
                    ),
                  }]
                : []),
              {
                key: "stopword",
                label: t("lexical.colStopword"),
                sortKey: "stopword",
                // O motivo da remoção fica na dica, não numa coluna: só a
                // forma descartada no dicionário ganha marca visível, porque
                // é a única que não pode ser marcada como válida.
                render: (r) => (
                  <span title={dicaDoMotivo(t, r)} style={{ cursor: r.motivo ? "help" : undefined }}>
                    {r.stopword}
                    {r.motivo === "descarte" && (
                      <span style={{ color: "var(--ink-4)", marginLeft: 6 }}>∅</span>
                    )}
                  </span>
                ),
              },
              { key: "contagem", label: "F", title: t("lexical.colFDiscardedTitle"), align: "right", mono: true, sortKey: "contagem", render: (r) => r.contagem.toLocaleString(localeUi()) },
            ]}
            rows={data.rows}
            sortBy={sortBy}
            sortDir={sortDir}
            onSort={handleSort}
          />
          <Pager
            total={data.total}
            page={page}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={(n) => { setPageSize(n); setPage(0); }}
            pageSizes={VOCAB_PAGE_SIZES}
          />
        </>
      )}
    </div>
  );
}

/* ============== ETAPA 04 — ESTATÍSTICAS LEXICAIS ============== */
// Vocabulário : stopwords. Uma proporção para cada estado do painel
// lateral: recolhido, sobra largura e o vocabulário (seis colunas) a usa.
// O vocabulário removido tem só forma e F: desce até ``LEXICAL_MIN_COL``.
const LEXICAL_SPLIT_OPEN = { initial: 2 / 3, min: 0.4, max: 0.9 };
const LEXICAL_SPLIT_CLOSED = { initial: 3 / 4, min: 0.4, max: 0.9 };
const LEXICAL_MIN_COL = 200;

// Ocorrências cobertas pelo vocabulário retido, na base da unidade de
// análise: dos documentos quando houve segmentação, dos textos quando não.
function ocorrenciasRetidas(summary) {
  const segmentado = summary.n_segments > 0 && summary.n_segments !== summary.n_textos;
  return segmentado ? (summary.ocorrencias_segmentado || 0) : (summary.ocorrencias_inicial || 0);
}

function StepLexical({ state, setState, backend, sideCollapsed = false }) {
  const { t } = useTranslation("preparation");
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState(null);

  const backendStatus = backend.project.backend || {};
  const completedStages = backendStatus.completedStages || [];
  const hasCorpus = !!backendStatus.hasCorpus;
  const vectorizeReady = completedStages.indexOf("vectorize") >= 0;
  const preprocessReady = completedStages.indexOf("preprocess") >= 0;
  const isRunning = backend.pipelineRunning === "vectorize";
  const resumoRefaz = execucaoRefaz(backend, "vectorize");
  const consultaDuranteExecucao = !!backend.pipelineRunning && !resumoRefaz;
  // Depois de aplicar as marcações (ou de mexer na Etapa 03) as tabelas
  // somem até a próxima execução; o aviso diz por quê.
  const staleStages = backendStatus.staleStages || [];
  const desatualizada =
    !vectorizeReady && (staleStages.includes("preprocess") || staleStages.includes("vectorize"));
  const { marcas, alternarStop, alternarKeep, descartar } = useLexicalMarks(backend?.project?.id);
  const [aplicando, setAplicando] = useState(false);
  const [erroAplicar, setErroAplicar] = useState(null);
  // Busca e ordem de cada tabela, para o download sair como na tela.
  const [consultaVocab, setConsultaVocab] = useState({});
  const [consultaRemovido, setConsultaRemovido] = useState({});
  const preproc = state?.preproc || {};
  const marcacaoAtiva = !!preproc.stopwords && typeof setState === "function";

  // Aplicar só grava as listas; a configuração muda, o pré-processamento
  // fica desatualizado e a execução é decisão do usuário. As linhas do
  // vocabulário passam antes pelo servidor, que as traduz para os tokens de
  // antes do stem — é isso que vai para a lista, não a linha.
  const aplicarMarcas = async () => {
    const linhas = Object.keys(marcas.stop);
    setAplicando(true);
    setErroAplicar(null);
    try {
      const resolucao = linhas.length
        ? (await backend.api.resolveStopCandidates(backend.project.id, linhas)).linhas || {}
        : {};
      const listas = planejarAplicacao(
        resolucao,
        marcas,
        preproc.customStopwords || [],
        preproc.customKeepwords || []
      );
      setState({ ...state, preproc: { ...preproc, ...listas } });
      descartar();
    } catch (e) {
      setErroAplicar(e.message || String(e));
    } finally {
      setAplicando(false);
    }
  };

  React.useEffect(() => {
    if (!vectorizeReady || !backend?.project?.id || resumoRefaz) return undefined;
    let cancelled = false;
    setSummary(null);
    backend.api
      .getLexical(backend.project.id, "freq", 1)
      .then((res) => { if (!cancelled) setSummary(res); })
      .catch((e) => { if (!cancelled) setSummaryError(e.message || String(e)); });
    return () => { cancelled = true; };
  }, [vectorizeReady, backend?.project?.id, resumoRefaz]);

  return (
    <>
      <div className={"panel-main panel-main--fixed" + (consultaDuranteExecucao ? " panel-main--consulta" : "")}>
        <StepHeader
          kicker={t("lexical.kicker")}
          about={<Trans t={t} i18nKey="lexical.about" components={{ b: <strong />, em: <em /> }} />}
          context={
            summary ? (
              <HeaderStats
                items={[
                  {
                    id: "terms",
                    node: (
                      <TextoB
                        k="preparation:lexical.hdr.terms"
                        v={{
                          retained: summary.vocab_size.toLocaleString(localeUi()),
                          original: summary.vocab_size_original.toLocaleString(localeUi()),
                          pct: percentual(summary.vocab_size, summary.vocab_size_original),
                        }}
                      />
                    ),
                    title: t("lexical.hdr.termsTip"),
                  },
                  summary.ocorrencias_vocabulario_original > 0 && {
                    id: "occ",
                    prio: 1,
                    node: (
                      <TextoB
                        k="preparation:lexical.hdr.occurrences"
                        v={{ pct: percentual(ocorrenciasRetidas(summary), summary.ocorrencias_vocabulario_original) }}
                      />
                    ),
                    title: t("lexical.hdr.occurrencesTip"),
                  },
                ]}
              />
            ) : (
              t("common:stepHeader.notRun")
            )
          }
        />

        <div className="step-body step-body--fill">
          {desatualizada && (
            <div className="callout" style={{ marginBottom: 10 }}>
              <Trans t={t} i18nKey="lexical.marks.staleHint" components={{ b: <strong /> }} />
            </div>
          )}
          {marcacaoAtiva && vectorizeReady && (
            <PendingMarksBar
              marcas={marcas}
              aplicando={aplicando}
              travada={consultaDuranteExecucao}
              erro={erroAplicar}
              onAplicar={aplicarMarcas}
              onDescartar={descartar}
            />
          )}
          <StepSplit
            chave={sideCollapsed ? "lexical.sideClosed" : "lexical.sideOpen"}
            limits={sideCollapsed ? LEXICAL_SPLIT_CLOSED : LEXICAL_SPLIT_OPEN}
            gap={16}
            minCol={LEXICAL_MIN_COL}
            recolhivel={false}
            className="step-split--lexical"
          >
            <div className="lexical-col">
              <div className="lexical-col-title">
                {t("lexical.corpusVocabTitle")}
                {vectorizeReady && (
                  <MenuDeDownload
                    size={13}
                    oQue={t("lexical.corpusVocabTitle")}
                    dados={{
                      formatos: FORMATOS_DE_TABELA,
                      baixar: (formato) => backend.api.downloadVocabularyData(backend.project.id, consultaVocab, formato),
                    }}
                  />
                )}
              </div>
              {!vectorizeReady && !hasCorpus && (
                <div className="callout">
                  <Trans t={t} i18nKey="lexical.uploadFirst" components={{ b: <strong /> }} />
                </div>
              )}
              {!vectorizeReady && hasCorpus && isRunning && (
                <div className="callout" style={{display:"flex", alignItems:"center", gap:10}}>
                  <span style={{fontFamily:"var(--mono)", color:"var(--accent)"}}>↻</span>
                  {t("lexical.computing")}
                </div>
              )}
              {!vectorizeReady && hasCorpus && !isRunning && !desatualizada && (
                <div className="callout">
                  <Trans t={t} i18nKey="lexical.runHint" components={{ b: <strong /> }} />
                </div>
              )}
              {vectorizeReady && (
                <VocabularyStatsTable
                  backend={backend}
                  vectorizeReady={vectorizeReady}
                  showOcorrencias={!!(state?.preproc?.lemmatize || state?.preproc?.stemming)}
                  marcadas={marcas.stop}
                  onMarcar={marcacaoAtiva ? alternarStop : undefined}
                  travada={consultaDuranteExecucao}
                  onConsulta={setConsultaVocab}
                />
              )}
            </div>

            <div className="lexical-col">
              <div className="lexical-col-title">
                {t("lexical.recognizedStopwords")}
                {preprocessReady && (
                  <MenuDeDownload
                    size={13}
                    oQue={t("lexical.recognizedStopwords")}
                    dados={{
                      formatos: FORMATOS_DE_TABELA,
                      baixar: (formato) => backend.api.downloadRemovedVocabularyData(backend.project.id, consultaRemovido, formato),
                    }}
                  />
                )}
              </div>
              {preprocessReady ? (
                <StopwordsTable
                  backend={backend}
                  preprocessReady={preprocessReady}
                  marcadas={marcas.keep}
                  onMarcar={marcacaoAtiva && vectorizeReady ? alternarKeep : undefined}
                  travada={consultaDuranteExecucao}
                  onConsulta={setConsultaRemovido}
                />
              ) : (
                <div className="callout">
                  <Trans t={t} i18nKey="lexical.preprocFirst" components={{ b: <strong /> }} />
                </div>
              )}
            </div>
          </StepSplit>
        </div>
      </div>

      <SideAid>
        <div className="side-block">
          <h4>{t("lexical.summaryTitle")}</h4>
          {(() => {
            if (!summary) {
              return (
                <>
                  <Kv k={t("lexical.kv.texts")} v="·" />
                  <KvGrupo titulo={t("lexical.kv.vocab")} valor="·">
                    <Kv k={t("lexical.kv.original")} v="·" />
                  </KvGrupo>
                </>
              );
            }
            const fmt = (n) => (n || 0).toLocaleString(localeUi());
            const trulySegmented = summary.n_segments > 0 && summary.n_segments !== summary.n_textos;
            // Com exclusões, documentos deixam de coincidir com as unidades
            // de partida mesmo sem segmentação, e a linha passa a informar.
            const nExcluidos = summary.n_excluidos || 0;
            const showDocuments = trulySegmented || nExcluidos > 0;
            const pctVocab = percentual(summary.vocab_size, summary.vocab_size_original);
            const ocorBase = ocorrenciasRetidas(summary);
            const pctOcor = percentual(ocorBase, summary.ocorrencias_vocabulario_original);
            return (
              <>
                {/* Textos soltos, como na Etapa 02; documentos com o total
                    gerado e, quando há exclusão, o que sai e o que fica. Sem
                    segmentação nem exclusão, documento = texto e a linha some.
                    Vocabulário e ocorrências levam no título o que fica
                    retido, que é o número que segue na análise. */}
                <Kv k={t("lexical.kv.texts")} v={fmt(summary.n_textos)} />
                {showDocuments && (
                  <KvGrupo titulo={t("lexical.kv.documents")} valor={fmt(trulySegmented ? summary.n_segments : summary.n_textos)}>
                    {nExcluidos > 0 && <Kv k={t("lexical.kv.noVocab")} v={fmt(nExcluidos)} title={t("lexical.kv.excludedHint")} />}
                    {nExcluidos > 0 && <Kv k={t("lexical.kv.analyzed")} v={fmt(summary.n_documentos)} />}
                  </KvGrupo>
                )}
                <KvGrupo titulo={t("lexical.kv.vocab")} valor={fmt(summary.vocab_size)}>
                  <Kv k={t("lexical.kv.original")} v={fmt(summary.vocab_size_original)} />
                  <Kv k={t("lexical.kv.pctRetained")} v={`${pctVocab}%`} />
                </KvGrupo>
                <KvGrupo titulo={t("lexical.kv.occurrences")} valor={fmt(ocorBase)}>
                  {summary.ocorrencias_vocabulario_original > 0 && (
                    <Kv k={t("lexical.kv.occOriginal")} v={fmt(summary.ocorrencias_vocabulario_original)} />
                  )}
                  <Kv k={t("lexical.kv.pctOccRetained")} v={`${pctOcor}%`} />
                </KvGrupo>
                <KvGrupo titulo={t("lexical.kv.occMean")}>
                  <Kv k={t("lexical.kv.perText")} v={decimal(summary.media_ocorrencias_por_texto || 0, 1)} />
                  {showDocuments && <Kv k={t("lexical.kv.perDoc")} v={decimal(summary.media_ocorrencias_por_documento || 0, 1)} />}
                </KvGrupo>
              </>
            );
          })()}
          {summaryError && (
            <div className="meta-mono" style={{ marginTop: 6, color: "var(--state-error-ink)" }}>⚠ {summaryError}</div>
          )}
        </div>
      </SideAid>
    </>
  );
}


export { StepLexical };
