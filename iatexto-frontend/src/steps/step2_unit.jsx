// step_unit.jsx — Etapa 02 do assistente (Preparação do texto).
//
// Duas seções: Limpeza (o que sai do texto antes de qualquer
// representação: underlines, links, #hashtags, @citações e emojis) e
// Segmentação. Critério da divisão com a Etapa 03: o que também serve ao
// modelo semântico mora aqui.
//
// À vista: idioma, limpeza, janela deslizante, sentenças por janela e passo. Em
// "Configurações avançadas": quebra de linha (ignorar · fim de sentença ·
// fim de parágrafo) e ajuste de tamanho das sentenças por lado, cujos
// padrões valem mesmo recolhidas. A coluna direita tem duas abas: a
// pré-visualização e o histograma de tamanho, este só depois de uma
// execução.

import React, { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Field, HeaderStats, Kv, KvGrupo, SideAid, SliderValue, StepHeader, TextoB } from "../orchestration/wizard_ui.jsx";
import { useItinerario } from "./itinerario.js";
import { RowSplit, StepSplit } from "../split.jsx";
import { IrPara, Toggle } from "../orchestration/primitives.jsx";
import { LangCombo, useLanguageIndex } from "../lang_select.jsx";
import { decimal, localeUi } from "../i18n/index.js";
import { HistogramaSegmentacao, tamanhosDeDocumentos } from "./step2_histogram.jsx";
import { ExcludedPassagesModal } from "./step2_excluded.jsx";

// Quebra de linha do projeto; ausente (projeto salvo antes do controle)
// vale o padrão, como no backend.
function quebraDe(u) {
  return u.lineBreak || "sentence";
}

// Mensagem de limite inválido para o tratamento escolhido, ou null. Espelha
// ``validar_tratamento`` do backend.
function erroDeLimites(u, t) {
  const { sentenceMin: min, sentenceCutTarget: alvo, sentenceMax: max } = u;
  if (u.longSentences === "split") {
    if (max < 2 * min) return t("unit.adjust.errDouble", { min, max });
    if (alvo < min || alvo > max) return t("unit.adjust.errTarget", { min, alvo, max });
  } else if (u.shortSentences !== "keep" && u.longSentences !== "keep" && min > max) {
    return t("unit.adjust.errOrder", { min, max });
  }
  return null;
}

// Novo par mín/máx arrastado no histograma, com o alvo puxado para dentro.
// Com ``split``, o máx nunca fica abaixo do dobro do mín.
function limitesArrastados(u, chave, valor) {
  const dobro = u.longSentences === "split" ? 2 : 1;
  let { sentenceMin: min, sentenceMax: max } = u;
  if (chave === "min") min = Math.max(1, Math.min(valor, Math.floor(max / dobro), 100));
  else max = Math.max(min * dobro, Math.min(valor, 2000), 2);
  const alvo = Math.min(Math.max(u.sentenceCutTarget, min), max);
  return { sentenceMin: min, sentenceMax: max, sentenceCutTarget: alvo };
}

// Inteiro digitado, confirmado no Enter ou ao sair do campo (não a cada
// tecla: um valor intermediário como "6" a caminho de "60" invalidaria os
// limites e dispararia a prévia à toa).
function CampoInteiro({ value, min, max, onChange, disabled, label }) {
  const [rascunho, setRascunho] = useState(String(value));
  useEffect(() => setRascunho(String(value)), [value]);
  const confirmar = () => {
    const n = parseInt(rascunho, 10);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    else setRascunho(String(value));
  };
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, fontFamily: "var(--mono)", fontSize: "var(--fs-meta)", color: disabled ? "var(--ink-4)" : "var(--ink-3)" }}>
      {label}
      <input
        type="number"
        className="input mono"
        style={{ width: "100%", boxSizing: "border-box", fontSize: 12, padding: "3px 6px" }}
        min={min}
        max={max}
        value={rascunho}
        disabled={disabled}
        onChange={(e) => setRascunho(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => e.key === "Enter" && confirmar()}
      />
    </label>
  );
}

// Grupo de botões de escolha única, com os botões de largura igual e a
// largura total limitada à da coluna: os seletores do ajuste ficam
// alinhados entre si e não vazam quando a coluna estreita.
function Escolha({ valor, opcoes, onChange }) {
  const igual = { display: "grid", gridTemplateColumns: `repeat(${opcoes.length}, minmax(0, 1fr))`, width: "100%", maxWidth: 300, boxSizing: "border-box" };
  return (
    <div className="segmented segmented--small" style={igual}>
      {opcoes.map(([v, rotulo]) => (
        <button key={v} className={valor === v ? "active" : ""} onClick={() => onChange(v)}>
          {rotulo}
        </button>
      ))}
    </div>
  );
}

// Ajuste de sentenças: a faixa de tamanho (mín · alvo do corte · máx) numa
// linha só, e o tratamento de cada lado num seletor de mesma largura. O
// campo que o tratamento escolhido não usa fica esmaecido.
function AjusteDeSentencas({ u, update }) {
  const { t } = useTranslation("preparation");
  const erro = erroDeLimites(u, t);
  return (
    <>
      <Field
        label={t("unit.adjust.range")}
        help={{ what: t("unit.adjust.what")  }}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, maxWidth: 300 }}>
          <CampoInteiro
            label={t("unit.adjust.min")}
            value={u.sentenceMin}
            min={1}
            max={100}
            disabled={u.shortSentences === "keep"}
            onChange={(v) => update({ sentenceMin: v })}
          />
          <CampoInteiro
            label={t("unit.adjust.target")}
            value={u.sentenceCutTarget}
            min={1}
            max={1000}
            disabled={u.longSentences !== "split"}
            onChange={(v) => update({ sentenceCutTarget: v })}
          />
          <CampoInteiro
            label={t("unit.adjust.max")}
            value={u.sentenceMax}
            min={2}
            max={2000}
            disabled={u.longSentences === "keep"}
            onChange={(v) => update({ sentenceMax: v })}
          />
        </div>
        {erro && <div style={{ fontSize: 11, color: "var(--state-error-ink)", marginTop: 4 }}>{erro}</div>}
      </Field>
      <Field label={t("unit.adjust.shortLabel")} help={{ what: t("unit.adjust.shortWhat") }}>
        <Escolha
          valor={u.shortSentences}
          onChange={(v) => update({ shortSentences: v })}
          opcoes={[["merge", t("unit.adjust.merge")], ["exclude", t("unit.adjust.exclude")], ["keep", t("unit.adjust.keep")]]}
        />
      </Field>
      <Field label={t("unit.adjust.longLabel")} help={{ what: t("unit.adjust.longWhat") }}>
        <Escolha
          valor={u.longSentences}
          onChange={(v) => update({ longSentences: v })}
          opcoes={[["split", t("unit.adjust.split")], ["exclude", t("unit.adjust.exclude")], ["keep", t("unit.adjust.keep")]]}
        />
      </Field>
    </>
  );
}

// Estilo das marcas do ajuste na prévia, nas cores do histograma: trecho
// excluído riscado em cinza, curta fundida sublinhada em verde-azulado.
// O corte de uma longa é um traço carmim, desenhado à parte.
const ESTILO_MARCA = {
  excluded: { color: "var(--ink-4)", textDecoration: "line-through" },
  merged: { textDecorationLine: "underline", textDecorationStyle: "dotted", textDecorationColor: "var(--teal)", textUnderlineOffset: 3 },
};

// Rótulo do balão de uma marca: o motivo, para o excluído.
function rotuloDaMarca(m, t) {
  return t(`unit.preview.marks.${m.kind === "excluded" ? m.reason : m.kind}`);
}

// O que a limpeza tira: apagado, com o motivo no balão. O underline,
// que vira espaço, fica à vista com o balão da troca.
const ESTILO_LIMPEZA = { color: "var(--ink-4)", textDecoration: "line-through", textDecorationColor: "var(--ink-4)" };

// Um trecho do original, de ``inicio`` a ``fim``, com as faixas da limpeza
// que caem nele.
function comLimpeza(texto, inicio, fim, limpeza, t, chave) {
  const partes = [];
  let cursor = inicio;
  limpeza.forEach((m, i) => {
    const a = Math.max(m.start, cursor);
    const b = Math.min(m.end, fim);
    if (b <= a) return;
    if (a > cursor) partes.push(texto.slice(cursor, a));
    partes.push(
      <span key={`${chave}-${i}`} title={t(`unit.preview.cleaned.${m.reason}`)} style={ESTILO_LIMPEZA}>
        {texto.slice(a, b)}
      </span>,
    );
    cursor = b;
  });
  if (cursor < fim) partes.push(texto.slice(cursor, fim));
  return partes;
}

// Texto original com as marcas do ajuste (``marks`` da prévia, ordenadas
// e sem sobreposição; uma marca que começa antes do cursor é ignorada) e
// as da limpeza (``limpeza``), que podem cair dentro de qualquer trecho.
function OriginalMarcado({ texto, marcas, limpeza = [] }) {
  const { t } = useTranslation("preparation");
  const partes = [];
  let cursor = 0;
  marcas.forEach((m, i) => {
    if (m.start < cursor) return;
    partes.push(...comLimpeza(texto, cursor, m.start, limpeza, t, `a${i}`));
    if (m.kind === "cut") {
      partes.push(<span key={i} title={rotuloDaMarca(m, t)} style={{ color: "var(--accent)", fontWeight: 700, padding: "0 1px" }}>¦</span>);
    } else {
      partes.push(
        <span key={i} title={rotuloDaMarca(m, t)} style={ESTILO_MARCA[m.kind]}>
          {comLimpeza(texto, m.start, m.end, limpeza, t, `m${i}`)}
        </span>,
      );
    }
    cursor = m.end;
  });
  partes.push(...comLimpeza(texto, cursor, texto.length, limpeza, t, "fim"));
  return <>{partes}</>;
}

// Os seletores da limpeza, como chips (``unit.cleaning``).
const CHIPS_DA_LIMPEZA = ["underlines", "links", "hashtags", "references"];

/* ============== PREVIEW DE SEGMENTAÇÃO ============== */
// ``docIndex`` mora na etapa: o modal de trechos excluídos leva a prévia
// ao texto de uma linha. Sem ``cabecalho`` (dentro de uma aba que já diz
// "Pré-visualização"), o indicador de carregamento vai para a linha do
// Original.
function SegmentPreview({ unit, lang, backend, docIndex, setDocIndex, cabecalho = true }) {
  const { t } = useTranslation("preparation");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef(null);
  const reqIdRef = useRef(0);
  const totalDocs = data?.total_docs ?? null;
  const marcas = data?.marks || [];

  useEffect(() => {
    if (!backend?.project?.id) return undefined;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const myReq = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      backend.api
        .previewSegment(backend.project.id, unit, 5000, docIndex, lang)
        .then((res) => { if (myReq === reqIdRef.current) setData(res); })
        .catch((e) => { if (myReq === reqIdRef.current) setError(e.message || String(e)); })
        .finally(() => { if (myReq === reqIdRef.current) setLoading(false); });
    }, 300);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [backend?.project?.id, docIndex, JSON.stringify(unit), lang]);

  const navRow = (
    <div className="preview-label">
      <span>
        {t("preview.original")}
        {!cabecalho && loading && <span style={{ fontWeight: 400, marginLeft: 8, color: "var(--ink-4)" }}>…</span>}
      </span>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        {totalDocs !== null && (
          <>
            <IrPara id="unit-ir-para" total={totalDocs} disabled={loading} onIr={(n) => setDocIndex(n - 1)} />
            <span className="meta-mono" style={{ color: "var(--ink-4)", marginLeft: 6 }}>
              {docIndex + 1}/{totalDocs}
            </span>
          </>
        )}
        <button
          onClick={() => setDocIndex(i => Math.max(0, i - 1))}
          disabled={docIndex === 0 || loading}
          style={{ background: "none", border: "1px solid var(--line)", cursor: docIndex === 0 ? "not-allowed" : "pointer", padding: "1px 6px", fontFamily: "var(--mono)", fontSize: 11, color: docIndex === 0 ? "var(--ink-4)" : "var(--ink-2)", lineHeight: 1.4 }}
        >‹</button>
        <button
          onClick={() => setDocIndex(i => totalDocs !== null ? Math.min(totalDocs - 1, i + 1) : i + 1)}
          disabled={(totalDocs !== null && docIndex >= totalDocs - 1) || loading}
          style={{ background: "none", border: "1px solid var(--line)", cursor: (totalDocs !== null && docIndex >= totalDocs - 1) ? "not-allowed" : "pointer", padding: "1px 6px", fontFamily: "var(--mono)", fontSize: 11, color: (totalDocs !== null && docIndex >= totalDocs - 1) ? "var(--ink-4)" : "var(--ink-2)", lineHeight: 1.4 }}
        >›</button>
      </div>
    </div>
  );

  const noProject = !backend?.project?.id;

  return (
    <div className="preview-panel step-split-view" style={{ flex: 1, minHeight: 0 }}>
      {cabecalho && (
        <div className="preproc-preview-header" style={{ flexShrink: 0 }}>
          {t("preview.title")}
          {loading && <span style={{ fontWeight: 400, marginLeft: 8, color: "var(--ink-4)" }}>…</span>}
        </div>
      )}

      {noProject ? (
        <p style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-4)", margin: 0 }}>
          {t("unit.uploadFirst")}
        </p>
      ) : error ? (
        <p style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--state-error-ink)", margin: 0 }}>
          {error}
        </p>
      ) : (
        <RowSplit chave="unit-preview" className="preview-body">
          {/* Original */}
          <div className="preview-slot">
            {navRow}
            <div className="preview-box" style={{ background: "var(--surface)" }}>
              {data ? <OriginalMarcado texto={data.original} marcas={marcas} limpeza={data.cleaned || []} /> : <span style={{ color: "var(--ink-4)" }}>·</span>}
            </div>
          </div>

          {/* Segmentado */}
          <div className="preview-slot">
            <div className="preview-label">
              <span>
                {t("unit.segmented")}
                {data && (
                  <span style={{ fontWeight: 400, marginLeft: 6, color: "var(--ink-4)" }}>
                    {t("unit.segmentCount", { count: data.segments.length })}
                  </span>
                )}
              </span>
            </div>
            <div className="preview-box" style={{ background: "white", whiteSpace: "normal" }}>
              {data ? (
                data.segments.length === 0 ? (
                  <span style={{ color: "var(--ink-4)" }}>{t("unit.noSegments")}</span>
                ) : (
                  data.segments.map((seg, i) => (
                    <div key={i} style={{ marginBottom: i < data.segments.length - 1 ? 10 : 0, paddingBottom: i < data.segments.length - 1 ? 10 : 0, borderBottom: i < data.segments.length - 1 ? "1px solid var(--line)" : "none" }}>
                      <span className="meta-mono" style={{ color: "var(--ink-4)", display: "block", marginBottom: 3 }}>
                        #{i + 1}
                      </span>
                      <span style={{ fontFamily: "var(--serif)", fontSize: 12, lineHeight: 1.5, color: "var(--ink)" }}>
                        {comLimpeza(seg, 0, seg.length, data.segments_cleaned?.[i] || [], t, `s${i}`)}
                      </span>
                    </div>
                  ))
                )
              ) : (
                <span style={{ color: "var(--ink-4)" }}>·</span>
              )}
            </div>
          </div>
        </RowSplit>
      )}
    </div>
  );
}


/* ============== ETAPA 02 — PREPARAÇÃO DO TEXTO ============== */
function StepUnit({ state, setState, backend }) {
  const { t } = useTranslation("preparation");
  const u = state.unit;
  const update = (patch) => setState({ ...state, unit: { ...u, ...patch }});
  // Trava do passo: nunca maior que as sentenças por janela (senão sentenças
  // ficam de fora). Os sliders já se puxam um ao outro; isto corrige estado
  // antigo.
  useEffect(() => {
    if (u.applyWindow && u.windowStep > u.windowSize) update({ windowStep: u.windowSize });
  }, [u.applyWindow, u.windowStep, u.windowSize]);
  const limpeza = u.cleaning || {};
  const updateLimpeza = (patch) => update({ cleaning: { ...limpeza, ...patch } });
  // A escolha de idioma é feita aqui e gravada em
  // state.preproc.stopwordsLang, a fonte da verdade do schema para o
  // mapeamento do backend. ``linguisticaVar`` é a coluna marcada com
  // type="linguística" na Etapa 01 — quando presente, sinaliza o modo
  // multilíngue.
  const updateLang = (lang) =>
    setState({ ...state, preproc: { ...state.preproc, stopwordsLang: lang } });
  const linguisticaVar = (state.metadata?.variables || []).find(
    (v) => v.type === "linguística"
  );

  // Contagens reais da segmentação, lidas do backend depois que o estágio
  // roda; antes disso, ``—``.
  // Defasada, a etapa ainda tem os artefatos da última execução: o
  // histograma os mostra com a marca de defasado.
  const [segStats, setSegStats] = useState(null);
  const completed = (backend?.project?.backend?.completedStages) || [];
  const segmentStale = ((backend?.project?.backend?.staleStages) || []).includes("segment");
  const segmentDone = completed.indexOf("segment") >= 0 || segmentStale;
  const jobId = backend?.project?.id;
  const quebra = quebraDe(u);
  const setQuebra = (v) => update({ lineBreak: v, segmentParagraphs: v === "paragraph" });
  const [avancadas, setAvancadas] = useState(false);
  // Aba da coluna direita. Tamanhos só existe com a distribuição de uma
  // execução; sem ela, a vista cai na prévia.
  const [aba, setAba] = useState("previa");
  useEffect(() => {
    if (!segmentDone || !jobId) {
      setSegStats(null);
      return undefined;
    }
    let cancelled = false;
    backend.api
      .getSegmentStats(jobId)
      .then((res) => {
        if (!cancelled) setSegStats(res);
      })
      .catch(() => {
        if (!cancelled) setSegStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [segmentDone, segmentStale, jobId, completed.join()]);

  const contagem = (segStats && segStats.contagem_sentencas) || {};
  const contagemLimpeza = (segStats && segStats.contagem_limpeza) || {};
  const tamanhos = segStats ? tamanhosDeDocumentos(segStats.distribuicao) : null;
  const fmt = (n) => (n || 0).toLocaleString(localeUi());
  const semConteudo = (contagem.sem_conteudo || 0) + (contagem.textos_sem_conteudo || 0);
  const nExcluidos = (contagem.excluidas || 0) + semConteudo;
  const porTexto = segStats?.documentos_por_texto || null;
  const temTamanhos = !!segStats?.distribuicao?.documentos;
  const abaVista = temTamanhos ? aba : "previa";
  // Abrir as avançadas leva à aba do histograma, onde se arrastam o mín e
  // o máx das sentenças; fechar não mexe na aba.
  const abrirAvancadas = (aberto) => {
    setAvancadas(aberto);
    if (aberto && temTamanhos) setAba("tamanhos");
  };
  const itinerario = useItinerario(backend, segStats);
  const [docIndex, setDocIndex] = useState(0);
  // Motivo com que o modal de trechos excluídos abre; undefined = fechado.
  const [modalExcluidos, setModalExcluidos] = useState(undefined);
  const abrirExcluidos = (motivo = null) => setModalExcluidos(motivo);

  const lang = state.preproc?.stopwordsLang || "";
  // Fontes de stopwords que cobrem o idioma escolhido, para a linha de
  // status ao lado do combo. A escolha das fontes em si mora na Etapa 03,
  // junto do toggle que as consome.
  const { porCodigo } = useLanguageIndex();
  const fontesDoIdioma = (lang && porCodigo[lang]?.sources) || [];

  return (
    <>
      <div className="panel-main panel-main--fixed">
        <StepHeader
          kicker={t("unit.kicker")}
          about={<Trans t={t} i18nKey="unit.about" components={{ b: <strong /> }} />}
          context={
            segStats ? (
              <HeaderStats
                items={[
                  {
                    id: "docs",
                    node: (
                      <TextoB
                        k={segStats.foi_segmentado ? "preparation:unit.hdr.documents" : "preparation:unit.hdr.noSeg"}
                        v={{ docs: fmt(segStats.n_segmentos), texts: fmt(segStats.n_textos) }}
                      />
                    ),
                    title: [t("unit.hdr.documentsTip"), itinerario].filter(Boolean).join("\n"),
                  },
                  nExcluidos > 0 && {
                    id: "excluded",
                    prio: 1,
                    node: <TextoB k="preparation:unit.hdr.excluded" v={{ count: nExcluidos, n: fmt(nExcluidos) }} />,
                    title: t("unit.hdr.excludedTip"),
                  },
                ]}
              />
            ) : (
              <HeaderStats
                items={[
                  { id: "notRun", node: t("common:stepHeader.notRun") },
                  {
                    id: "lang",
                    prio: 1,
                    node: <TextoB k="preparation:preproc.hdr.lang" v={{ lang: lang || t("unit.langUndefined") }} />,
                  },
                ]}
              />
            )
          }
        />

        <div className="step-body step-body--fill">
          <StepSplit chave="unit">

            {/* Coluna esquerda — configs */}
            <div className="unit-cfg step-split-cfg">
              <div className="embed-col-title" style={{ marginTop: 0 }}>{t("unit.general")}</div>
              {/* Idioma do corpus. Mono-língua via dropdown;
                  multi-língua ativada automaticamente quando uma variável
                  em Banco de Dados está marcada como type="linguística"
                  (sem necessidade de digitar o nome da coluna em Pré-proc). */}
              <Field
                label={t("unit.langField.label")}
                help={{
                  what: t("unit.langField.what"),
                }}
              >
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  {/* São os ~81 idiomas que alguma fonte
                      de stopwords cobre, vindos de ``GET /api/languages``.
                      Em modo multilíngue o combo sai de cena: o idioma de
                      cada texto vem da coluna linguística, linha a linha. */}
                  {linguisticaVar ? (
                    <span className="lang-combo-trigger is-empty" style={{ width: 230 }}>
                      {t("unit.multilingual")}
                    </span>
                  ) : (
                    <LangCombo value={lang} onChange={updateLang} width={230} />
                  )}
                  {linguisticaVar ? (
                    <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-3)" }}>
                      <Trans
                        t={t}
                        i18nKey="unit.multilingualColumn"
                        components={{ c: <code /> }}
                        values={{ name: linguisticaVar.name }}
                      />
                    </span>
                  ) : (
                    <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-3)" }}>
                      {lang
                        ? fontesDoIdioma.length
                          ? t("unit.sourcesCount", { count: fontesDoIdioma.length })
                          : t("unit.sourcesNone")
                        : ""}
                    </span>
                  )}
                </div>
              </Field>

              <div className="embed-col-title" style={{ marginTop: 18 }}>{t("unit.cleaning")}</div>
              <Field
                label={t("unit.removalOf.label")}
                help={{ what: t("unit.removalOf.what")  }}
              >
                <div className="chips">
                  {CHIPS_DA_LIMPEZA.map((k) => (
                    <span
                      key={k}
                      className={"chip" + (limpeza[k] ? " selected" : "")}
                      style={{ cursor: "pointer" }}
                      onClick={() => updateLimpeza({ [k]: !limpeza[k] })}
                    >
                      {limpeza[k] ? "✓ " : ""}{t(`unit.removals.${k}`)}
                    </span>
                  ))}
                </div>
              </Field>
              <Field
                label={t("unit.emojis.label")}
                help={{ what: t("unit.emojis.what")  }}
              >
                <Toggle
                  value={!!limpeza.emojisAsContent}
                  name={t("unit.emojis.label")}
                  onChange={(v) => updateLimpeza({ emojisAsContent: v })}
                  onLabel={t("unit.emojis.onLabel")}
                  offLabel={t("unit.emojis.offLabel")}
                />
              </Field>

              <div className="embed-col-title" style={{ marginTop: 18 }}>{t("unit.segmentation")}</div>
              {/* Sem números na coluna: os documentos estão no cabeçalho da
                  etapa e as sentenças no Resumo. Só a sobreposição, que é
                  efeito ao vivo do passo, vira nota sob ele (padrão das
                  notas de estado da Etapa 03). */}
              <Field
                label={t("unit.applyWindow.label")}
                help={{ what: t("unit.applyWindow.what")  }}
              >
                <Toggle
                  value={u.applyWindow}
                  name={t("unit.applyWindow.label")}
                  onChange={(v) => update({ applyWindow: v })}
                  onLabel={t("toggle.on")}
                  offLabel={t("toggle.off")}
                />
              </Field>

              {u.applyWindow && (
                <>
                  <Field
                    label={t("unit.windowSize.label")}
                    help={{ what: t("unit.windowSize.what")  }}
                  >
                    <SliderValue
                      min={1}
                      max={10}
                      value={u.windowSize}
                      onChange={(v) => update({ windowSize: v, windowStep: Math.min(u.windowStep, v) })}
                    />
                  </Field>
                  <Field
                    label={t("unit.windowStep.label")}
                    help={{ what: t("unit.windowStep.what")  }}
                  >
                    <SliderValue
                      min={1}
                      max={10}
                      value={Math.min(u.windowStep, u.windowSize)}
                      onChange={(v) => update({ windowStep: v, windowSize: Math.max(u.windowSize, v) })}
                    />
                    <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                      {u.windowStep >= u.windowSize
                        ? t("unit.windowStep.noOverlap")
                        : t("unit.windowStep.overlap", { count: u.windowSize - u.windowStep })}
                    </span>
                  </Field>
                </>
              )}

              <details
                className="advanced-block"
                open={avancadas}
                onToggle={(e) => abrirAvancadas(e.currentTarget.open)}
              >
                <summary>{t("common:terms.advancedSettings")}</summary>
                <div className="advanced-body">
                  <Field
                    label={t("unit.lineBreak.label")}
                    help={{ what: t("unit.lineBreak.what")  }}
                  >
                    <Escolha
                      valor={quebra}
                      onChange={setQuebra}
                      opcoes={["ignore", "sentence", "paragraph"].map((v) => [v, t(`unit.lineBreak.${v}`)])}
                    />
                  </Field>
                  {u.applyWindow && <AjusteDeSentencas u={u} update={update} />}
                </div>
              </details>
            </div>

            {/* Coluna direita — duas abas, como na Etapa 06: a prévia do
                texto e o histograma de tamanhos. A prévia fica montada
                escondida, para não refazer a requisição a cada troca. */}
            <div className="step-split-view">
              <div className="viz-tabs" style={{ flexShrink: 0 }}>
                <div className={abaVista === "previa" ? "viz-tab active" : "viz-tab"} onClick={() => setAba("previa")}>
                  {t("preview.title")}
                </div>
                <div
                  className={"viz-tab" + (abaVista === "tamanhos" ? " active" : "") + (temTamanhos ? "" : " disabled")}
                  onClick={() => temTamanhos && setAba("tamanhos")}
                  title={temTamanhos ? t("unit.hist.title") : t("unit.tabs.sizesUnavailable")}
                  aria-disabled={!temTamanhos}
                >
                  {t("unit.tabs.sizes")}
                </div>
              </div>
              {abaVista === "tamanhos" && (
                <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
                  <HistogramaSegmentacao
                    stats={segStats}
                    unit={u}
                    lineBreak={quebra}
                    stale={segmentStale}
                    onLimites={(chave, valor) => update(limitesArrastados(u, chave, valor))}
                    onAbrirExcluidos={() => abrirExcluidos()}
                    backend={backend}
                  />
                </div>
              )}
              <div style={{ display: abaVista === "previa" ? "flex" : "none", flexDirection: "column", flex: 1, minHeight: 0 }}>
                <SegmentPreview unit={u} lang={lang} backend={backend} docIndex={docIndex} setDocIndex={setDocIndex} cabecalho={false} />
              </div>
            </div>
          </StepSplit>
        </div>
      </div>

      <SideAid>
        <div className="side-block">
          <h4>{t("unit.summaryTitle")}</h4>
          <Kv k={t("unit.kv.texts")} v={segStats ? segStats.n_textos.toLocaleString(localeUi()) : "·"} />
          {/* O que a limpeza tirou do corpus (S1), só os tipos ligados. */}
          {Object.keys(contagemLimpeza).length > 0 && (
            <KvGrupo titulo={t("unit.kv.cleaned")}>
              {["links", "hashtags", "references", "emails", "emojis"]
                .filter((k) => contagemLimpeza[k] > 0)
                .map((k) => <Kv key={k} k={t(`unit.kv.cleanedItems.${k}`)} v={fmt(contagemLimpeza[k])} />)}
            </KvGrupo>
          )}
          {contagem.sentencas > 0 && (
            <KvGrupo titulo={t("unit.kv.sentences")} valor={fmt(contagem.sentencas)}>
              <Kv k={t("unit.kv.shortCount")} v={fmt(contagem.curtas)} />
              <Kv k={t("unit.kv.longCount")} v={fmt(contagem.longas)} />
              {contagem.excluidas > 0 && <Kv k={t("unit.kv.excludedCount")} v={fmt(contagem.excluidas)} />}
              {semConteudo > 0 && <Kv k={t("unit.kv.noContent")} v={fmt(semConteudo)} />}
            </KvGrupo>
          )}
          {contagem.sentencas === 0 && semConteudo > 0 && <Kv k={t("unit.kv.noContent")} v={fmt(semConteudo)} />}
          <Kv k={t("unit.kv.segments")} v={segStats ? segStats.n_segmentos.toLocaleString(localeUi()) : "·"} />
          {/* Documentos por texto e ocorrências por documento na mesma
              forma: intervalo, mediana e média (a média sozinha esconde o
              texto que vira centenas de documentos). */}
          {porTexto ? (
            <KvGrupo titulo={t("unit.kv.docsPerText")}>
              <Kv k={t("unit.kv.kvRange")} v={t("unit.kv.docRangeValue", { min: fmt(porTexto.minimo), max: fmt(porTexto.maximo) })} />
              <Kv k={t("unit.kv.kvMedian")} v={decimal(porTexto.mediana, 1)} />
              <Kv k={t("unit.kv.kvMean")} v={decimal(porTexto.media, 1)} />
            </KvGrupo>
          ) : (
            <Kv k={t("unit.kv.docsPerText")} v="·" />
          )}
          {tamanhos && (
            <KvGrupo titulo={t("unit.kv.occPerDoc")}>
              <Kv k={t("unit.kv.kvRange")} v={t("unit.kv.docRangeValue", { min: fmt(tamanhos.menor), max: fmt(tamanhos.maior) })} />
              <Kv k={t("unit.kv.kvMedian")} v={fmt(tamanhos.mediana)} />
              <Kv k={t("unit.kv.kvMean")} v={decimal(tamanhos.media, 1)} />
            </KvGrupo>
          )}
          <KvGrupo
            titulo={t("unit.kv.unit")}
            valor={
              quebra === "paragraph" && u.applyWindow
                ? t("unit.unitValues.paragraphWindow")
                : u.applyWindow
                ? t("unit.unitValues.window")
                : quebra === "paragraph"
                ? t("unit.unitValues.paragraph")
                : t("unit.unitValues.wholeText")
            }
          >
            {u.applyWindow && (
              <Kv k={t("unit.kv.windowSize")} v={t("unit.kv.windowSizeValue", { count: u.windowSize })} />
            )}
            {u.applyWindow && <Kv k={t("unit.kv.windowStep")} v={u.windowStep} />}
          </KvGrupo>
          <Kv
            k={t("unit.kv.language")}
            v={segStats?.linguas_utilizadas?.length > 0 ? segStats.linguas_utilizadas.join(", ") : lang}
          />
        </div>
      </SideAid>
      {modalExcluidos !== undefined && (
        <ExcludedPassagesModal
          backend={backend}
          jobId={jobId}
          stale={segmentStale}
          motivoInicial={modalExcluidos}
          onIr={(i) => { setDocIndex(i); setAba("previa"); setModalExcluidos(undefined); }}
          onFechar={() => setModalExcluidos(undefined)}
        />
      )}
    </>
  );
}

export { OriginalMarcado, SegmentPreview, StepUnit };
