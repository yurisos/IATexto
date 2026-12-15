// step_preproc.jsx — Etapa 03 do assistente (Pré-processamento lexical).
//
// Como contar as palavras, só para a representação lexical: caixa, acentos,
// lematização, radicalização, palavras vazias e números soltos. A regra de
// termo é fixa (termos com símbolo sempre inteiros). A limpeza do texto
// (links, @citações, emojis) é da Etapa 02. Mais o colapsável
// ``Configurações avançadas``, que expõe as configurações de BoW
// (CountVectorizer) e TF-IDF (TfidfVectorizer).
//
// Uma exceção deliberada: ``CountVectorizer.lowercase`` NÃO tem controle
// próprio aqui. Ele é o mesmo toggle de "Minusculização" do bloco de token,
// e o adapter (``api/mapping.py``) escreve os dois a partir dele. Dois
// controles independentes só permitiriam pedir um corpus tokenizado com a
// caixa preservada e contado sem ela — que era, sem querer, o que o app
// fazia antes, com a tabela lexical relatando um corpus que não é o do
// usuário.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Field, HeaderStats, Kv, KvGrupo, SideAid, SliderValue, StepHeader, TextoB } from "../orchestration/wizard_ui.jsx";
import { stageRodou, useEstatisticasDeSegmento, useItinerario } from "./itinerario.js";
import { RowSplit, StepSplit } from "../split.jsx";
import { IrPara, StatusNote, Toggle } from "../orchestration/primitives.jsx";
import {
  LemmaDictBadge,
  LemmaSourcePicker,
  ROTULOS_FONTE,
  ROTULOS_FONTE_LEMA,
  SourcePicker,
  StemLanguagePicker,
  fonteLemaCobre,
  normalizarFonteLema,
  fontesEfetivas,
  idiomasSemLema,
  idiomasSemStopwords,
  nomeIdioma,
  useIdiomasDoCorpus,
  useLanguageIndex,
  useLemmaDict,
  useLemmaTies,
} from "../lang_select.jsx";
import { LemmaTiesModal } from "../lemma_ties.jsx";
import { CustomWordsModal, CustomWordsSummary } from "../custom_words_edit.jsx";
import { LemmaDictModal } from "../lemma_dict_edit.jsx";
import { decimal, localeUi, percentual } from "../i18n/index.js";

/* ============== ETAPA 03 — PRÉ-PROCESSAMENTO LEXICAL ============== */
function StepPreproc({ state, setState, backend }) {
  const { t } = useTranslation("preparation");
  const p = state.preproc;
  const update = (patch) => setState({ ...state, preproc: { ...p, ...patch }});
  const abordagemSbert = (state.embed?.approach ?? "sbert") === "sbert";

  // Idiomas do corpus: um só (Etapa 02) ou os que a coluna linguística
  // trouxe. Esta tela olhava apenas ``stopwordsLang``, que fica vazio de
  // propósito em multilíngue — e por isso anunciava "idioma indefinido" e
  // desabilitava a lematização enquanto o backend aplicava as listas e os
  // lematizadores de cada idioma. Note que desabilitar o toggle não mudava
  // o valor: ``lemmatize`` seguia ``true`` e era o que ia para o backend.
  const { idiomas, multilingue, aguardandoSegmentacao } = useIdiomasDoCorpus(state, backend);
  const hasLang = idiomas.length > 0;
  const nomesIdiomas = idiomas.map(nomeIdioma).join(", ");
  // Sem idioma do corpus não há dicionário de lemas a escolher, e o toggle
  // desabilitado não mudava o valor: um ``lemmatize`` ligado antes seguia
  // ``true`` na tela e no resumo. Desliga de fato. Em multilíngue aguardando
  // a segmentação os idiomas ainda não chegaram, e nada muda.
  useEffect(() => {
    if (!hasLang && !multilingue && p.lemmatize) update({ lemmatize: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasLang, multilingue, p.lemmatize]);

  // Matriz de capacidade vinda de ``GET /api/languages``. Com ~81 idiomas
  // disponíveis, a maioria não tem dicionário de lemas nem stemmer: os
  // toggles precisam se desabilitar sozinhos com o motivo à mostra, em vez
  // de aceitar o clique e não surtir efeito (antes o backend só avisava
  // com um ``print`` no stdout). Enquanto a matriz não chegou, nada é
  // desabilitado — evita o toggle piscar de ativo para inativo.
  const { porCodigo, pronto: linguasProntas } = useLanguageIndex();
  // Dicionário de lemas do projeto — o overlay de correções sobre a fonte
  // escolhida, e não uma terceira fonte.
  const { dictUsuario, revisaoDict, atualizarDict } = useLemmaDict(backend);
  const dictPorIdioma = dictUsuario?.byLanguage || {};

  // A lematização depende de duas coisas: existir dicionário em ALGUMA
  // fonte, e a fonte ESCOLHIDA ser uma que cubra ao menos um idioma do
  // corpus. Os dois casos desabilitam o toggle, mas com mensagens
  // diferentes — escolher o IRaMuTeQ num corpus russo e ler "não há
  // dicionário" seria enganoso, já que o simplemma tem.
  const fonteLema = normalizarFonteLema(p.lemmatizerSource) || "iramuteq";
  const lemaDisponivel = [
    ...new Set(idiomas.flatMap((lg) => porCodigo[lg]?.lemmaSources || [])),
  ];
  const temAlgumLema = lemaDisponivel.length > 0 || !!dictUsuario?.present;
  const fonteLemaValida = fonteLemaCobre(fonteLema, idiomas, porCodigo, dictPorIdioma);
  const podeLematizar = !linguasProntas || !hasLang || fonteLemaValida;
  // Ao contrário da lematização, o Snowball não depende de dicionário
  // embarcado — é regra fixa por idioma. Por isso, sem idioma do corpus,
  // ele continua utilizável: o usuário escolhe explicitamente o idioma do
  // Snowball no ``StemLanguagePicker`` (ver mais abaixo), em vez de
  // depender da Etapa 02.
  const podeStemizar =
    !linguasProntas || !hasLang || idiomas.some((lg) => porCodigo[lg]?.stem);
  // O toggle ligado não basta sem idioma do corpus: falta escolher qual
  // Snowball usar. Sem isso a Etapa 03 diria "normalização lexical ativa"
  // enquanto o backend, sem idioma nenhum para decidir, devolve o texto
  // intocado.
  const stemEfetivo = p.stemming && (hasLang || !!p.stemLanguage);
  // Nenhuma fonte marcada é escolha explícita (só as personalizadas valem),
  // não falta de cobertura: os avisos de idioma sem lista não se aplicam.
  const semFontes = (p.stopwordsSources || []).length === 0;
  const fontesComEfeito = fontesEfetivas(p.stopwordsSources || [], idiomas, porCodigo);
  const semFonteParaIdioma =
    linguasProntas && hasLang && !semFontes && fontesComEfeito.length === 0;
  // Em multilíngue o normal é cobrir uns idiomas e outros não: em vez de um
  // sim/não, a tela nomeia quem ficou de fora.
  const semStopwords = semFontes
    ? []
    : idiomasSemStopwords(p.stopwordsSources || [], idiomas, porCodigo);
  const semLema = idiomasSemLema(fonteLema, idiomas, porCodigo, dictPorIdioma);
  // Divergências entre idiomas — só existem em multilíngue, e só quando
  // alguma redução está ligada: sem lematizar nem stemizar, o token efetivo
  // é o mesmo em todos os idiomas e não há o que divergir.
  // A configuração de NORMALIZAÇÃO LEXICAL que produz a lista: lema, stem e
  // as correções do usuário. Qualquer uma das três muda quais formas
  // divergem e em que token — e é a mesma chave que separa "a contagem
  // mudou porque você editou o dicionário" de "mudou porque você ligou a
  // stemização".
  const chaveReducao = `${p.lemmatize ? fonteLema : "-"}|${p.stemming ? "stem" : "-"}`;
  const empates = useLemmaTies(
    backend,
    multilingue && (p.lemmatize || p.stemming),
    `${chaveReducao}|${revisaoDict}`
  );
  const [empatesModalOpen, setEmpatesModalOpen] = useState(false);
  const [dictModalOpen, setDictModalOpen] = useState(false);
  // Aba em que o modal das palavras do usuário abre; ``null`` = fechado.
  const [palavrasModalAba, setPalavrasModalAba] = useState(null);
  const escolhasEmpates = p.lemmaTies || {};
  const nUnificadas = Object.keys(escolhasEmpates).length;
  // As formas em conflito, para o editor do dicionário marcá-las: editar o
  // lema de uma delas muda a divergência, e ver isso enquanto edita é mais
  // útil que descobrir depois.
  const formasDivergentes = useMemo(
    () => new Set((empates?.ties || []).map((t) => t.forma)),
    [empates]
  );
  // Efeito das edições do dicionário sobre as divergências. O total antes da
  // última edição é guardado para dizer quantas ela criou ou resolveu — era
  // o medo dele ao pedir a edição, e a resposta é um número, não um aviso.
  //
  // A atribuição é comparada CONTRA A MESMA configuração de redução: ligar a
  // stemização também muda a contagem (o Snowball faz idiomas concordarem
  // que o lema separava), e a frase "suas edições resolveram 1 divergência"
  // naquele caso era simplesmente falsa. Mudou a configuração, o número
  // recomeça do zero e nada é atribuído a ninguém.
  const totalEmpates = empates?.ready && !empates.carregando ? empates.total : null;
  const empatesAntesRef = useRef(null);
  const [deltaEmpates, setDeltaEmpates] = useState(null);
  useEffect(() => {
    if (totalEmpates === null) return;
    const antes = empatesAntesRef.current;
    empatesAntesRef.current = { chaveReducao, revisaoDict, total: totalEmpates };
    if (!antes) return;
    if (antes.chaveReducao !== chaveReducao) {
      setDeltaEmpates(null);
      return;
    }
    if (antes.revisaoDict === revisaoDict) return;
    setDeltaEmpates(totalEmpates === antes.total ? null : totalEmpates - antes.total);
  }, [totalEmpates, chaveReducao, revisaoDict]);

  // Dados da pré-visualização · o resumo lateral tira deles a contagem de
  // termos ignorados.
  const [previewData, setPreviewData] = useState(null);


  const keepwords = p.customKeepwords || [];

  // Idiomas realmente detectados no corpus multilíngue — mesmo padrão
  // usado em StepUnit (Etapa 02): lê da API após o stage segment ter
  // rodado, para exibir os valores únicos da coluna linguística em vez
  // de repetir o placeholder "multilíngue". Os documentos sem vocabulário
  // são contados pelo stage ``vectorize``, que roda com a Etapa 04: antes
  // dele o cabeçalho mostra só o total, sem afirmar quantos são válidos.
  const segStats = useEstatisticasDeSegmento(backend);
  const preprocDone = stageRodou(backend, "preprocess");
  const validosContados = stageRodou(backend, "vectorize");
  const itinerario = useItinerario(backend, segStats);
  const fmt = (n) => (n || 0).toLocaleString(localeUi());
  const nVazios = validosContados ? segStats?.n_segmentos_excluidos || 0 : 0;
  const itemIdioma = {
    id: "lang",
    prio: 1,
    node: <TextoB k="preparation:preproc.hdr.lang" v={{ lang: segStats?.linguas_utilizadas?.join(", ") || p.stopwordsLang }} />,
    title: t("preproc.hdr.langTip"),
  };

  return (
    <>
      <div className="panel-main panel-main--fixed">
        <StepHeader
          kicker={t("preproc.kicker")}
          about={<Trans t={t} i18nKey="preproc.about" components={{ b: <strong /> }} />}
          context={
            segStats && preprocDone ? (
              <HeaderStats
                items={[
                  validosContados ? {
                    id: "valid",
                    node: (
                      <TextoB
                        k={segStats.foi_segmentado ? "preparation:preproc.hdr.valid" : "preparation:preproc.hdr.validNoSeg"}
                        v={{ n: fmt(segStats.n_segmentos - nVazios) }}
                      />
                    ),
                    title: [t("preproc.hdr.validTip"), itinerario].filter(Boolean).join("\n"),
                  } : {
                    id: "docs",
                    node: (
                      <TextoB
                        k="common:stepHeader.documents"
                        v={{ count: segStats.n_segmentos, n: fmt(segStats.n_segmentos) }}
                      />
                    ),
                    title: [t("preproc.hdr.validPendingTip"), itinerario].filter(Boolean).join("\n"),
                  },
                  nVazios > 0 && {
                    id: "empty",
                    prio: 2,
                    node: <TextoB k="preparation:preproc.hdr.empty" v={{ count: nVazios, n: fmt(nVazios) }} />,
                    title: t("preproc.hdr.emptyTip"),
                  },
                  itemIdioma,
                ]}
              />
            ) : (
              <HeaderStats items={[{ id: "notRun", node: t("common:stepHeader.notRun") }, itemIdioma]} />
            )
          }
        />

        <div className="step-body step-body--fill">
          <StepSplit chave="preproc">

            {/* Coluna esquerda — configurações compactas */}
            <div className="preproc-cfg step-split-cfg">
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr", gap: 20}}>
                <div>
                  <div className="embed-col-title" style={{marginTop: 0}}>{t("preproc.sections.orthographic")}</div>

                  <Field
                    label={t("preproc.lowercase.label")}
                    help={{
                      what: t("preproc.lowercase.what"),
                    }}
                  >
                    <Toggle
                      value={p.lowercase}
                      name={t("preproc.lowercase.label")}
                      onChange={(v) => update({ lowercase: v })}
                      onLabel={t("preproc.lowercase.onLabel")}
                      offLabel={t("preproc.lowercase.offLabel")}
                    />
                  </Field>

                  <Field
                    label={t("preproc.stripDiacritics.label")}
                    help={{
                      what: t("preproc.stripDiacritics.what"),
                    }}
                  >
                    <Toggle
                      value={p.stripDiacritics}
                      name={t("preproc.stripDiacritics.label")}
                      onChange={(v) => update({ stripDiacritics: v })}
                      onLabel={t("preproc.stripDiacritics.onLabel")}
                      offLabel={t("preproc.stripDiacritics.offLabel")}
                    />
                  </Field>

                  <div className="embed-col-title" style={{marginTop: 20}}>{t("preproc.sections.lexical")}</div>

                  <Field
                    label={t("preproc.lemmatize.label")}
                    tech="lemmatization"
                    help={{
                      what: t("preproc.lemmatize.what"),
                    }}
                  >
                    <Toggle
                      value={p.lemmatize}
                      name={t("preproc.lemmatize.label")}
                      onChange={(v) => update({ lemmatize: v })}
                      disabled={!hasLang || !podeLematizar}
                      onLabel={t("toggle.on")}
                      offLabel={t("preproc.lemmatize.offLabel")}
                    />
                    {!hasLang ? (
                      <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                        {aguardandoSegmentacao
                          ? t("preproc.multilingualWaitSeg")
                          : t("preproc.noLangDefined")}
                      </span>
                    ) : !podeLematizar && !temAlgumLema ? (
                      <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                        {t("preproc.noLemmaDict", { langs: nomesIdiomas })}
                        {podeStemizar ? t("preproc.stemAlternative") : ""}
                      </span>
                    ) : !podeLematizar ? (
                      <span style={{ fontSize: 11, color: "var(--warn)", display: "block", marginTop: 4 }}>
                        {t("preproc.lemmaSourceNoCover", {
                          source: ROTULOS_FONTE_LEMA[fonteLema] || fonteLema,
                          langs: nomesIdiomas,
                          alternatives:
                            lemaDisponivel
                              .filter((f) => f !== fonteLema)
                              .map((f) => ROTULOS_FONTE_LEMA[f] || f)
                              .join(t("preproc.orSeparator")) || t("preproc.otherSource"),
                        })}
                      </span>
                    ) : semLema.length > 0 ? (
                      /* Em multilíngue o parcial é o caso normal: lematiza
                         os idiomas que a fonte cobre e deixa os outros nas
                         formas originais. Nomear quais evita a leitura de
                         que a etapa falhou. */
                      <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                        {t("preproc.partialLemma", { langs: semLema.map(nomeIdioma).join(", ") })}
                      </span>
                    ) : null}

                    {/* Uma fonte só. Unir dois dicionários de lema não
                        significaria nada — eles discordam sobre o mesmo
                        token e o desempate seria arbitrário. Também não há
                        fallback: se a escolhida não cobre o idioma, o
                        aviso acima diz qual cobriria. */}
                    <div style={{ marginTop: 8 }}>
                      <LemmaSourcePicker
                        value={fonteLema}
                        onChange={(fonte) => update({ lemmatizerSource: fonte })}
                        lang={idiomas}
                        disabled={!hasLang}
                      />
                    </div>
                  </Field>
                  <Field
                    label={t("preproc.stemmingField.label")}
                    tech="stemming"
                    help={{
                      what: t("preproc.stemmingField.what"),
                    }}
                  >
                    <Toggle
                      value={p.stemming}
                      name={t("preproc.stemmingField.label")}
                      onChange={(v) => update({ stemming: v })}
                      disabled={!podeStemizar}
                      onLabel={t("toggle.on")}
                      offLabel={t("toggle.off")}
                    />
                    {!hasLang ? (
                      /* Ao contrário da lematização, o Snowball não depende de
                         dicionário embarcado — é regra fixa por idioma, então
                         basta o usuário DIZER qual idioma usar. Por isso, sem
                         idioma do corpus, o toggle continua ativo e, ligado,
                         oferece o seletor abaixo, em vez de pedir para voltar à
                         Etapa 02. Desligado, o seletor não aparece. */
                      p.stemming && <>
                        <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                          {aguardandoSegmentacao
                            ? t("preproc.multilingualWaitSegShort")
                            : t("preproc.stemNoCorpusLang")}
                        </span>
                        <StemLanguagePicker
                          value={p.stemLanguage}
                          onChange={(lg) => update({ stemLanguage: lg })}
                        />
                        {p.stemming && !p.stemLanguage && (
                          <span style={{ fontSize: 11, color: "var(--warn)", display: "block", marginTop: 4 }}>
                            {t("preproc.stemNoLanguageChosen")}
                          </span>
                        )}
                      </>
                    ) : !podeStemizar ? (
                      <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                        {t("preproc.noStemmer", { langs: nomesIdiomas })}
                      </span>
                    ) : null}
                  </Field>

                  {/* Fica DEPOIS dos dois toggles de propósito: os dois JUNTOS
                      são a normalização lexical, e tanto a correção do
                      usuário quanto a divergência são decisões sobre o TOKEN
                      FINAL — o que sobra depois do lema e do stem. Com a
                      stemização ligada é o Snowball que decide esse token,
                      então pendurar qualquer um dos dois na lematização
                      mentiria. E nenhum dos modais abre sozinho: quem não
                      quer mexer nisso não pode ser interrompido a cada
                      execução.

                      NÃO é condicionado a haver idioma definido: as correções
                      são um dicionário forma→token, e sem idioma elas são a
                      ÚNICA normalização possível — esconder o acesso a elas
                      justamente aí era o pior momento para esconder. */}
                  <Field
                    label={t("preproc.lexicalNormLabel")}
                    help={{
                      what: t("preproc.lexicalNormWhat"),
                    }}
                  >
                    <LemmaDictBadge
                      dictUsuario={dictUsuario}
                      onEditar={() => setDictModalOpen(true)}
                    />
                    {empates?.ready && empates.total > 0 && (
                      <div style={{ marginTop: 8 }}>
                        {/* Enquanto recalcula, o número em cache é o da
                            configuração ANTERIOR e a lista do modal
                            também — mostrar qualquer um dos dois é o que
                            fazia "desliguei a stemização e não voltou". */}
                        <button
                          type="button"
                          className="chip"
                          style={{ cursor: empates.carregando ? "progress" : "pointer" }}
                          disabled={empates.carregando}
                          onClick={() => setEmpatesModalOpen(true)}
                          title={
                            empates.carregando
                              ? t("preproc.tiesRecalculating")
                              : t("preproc.tiesChipTitle")
                          }
                        >
                          {t("preproc.tiesChip", {
                            n: empates.carregando ? "…" : empates.total.toLocaleString(localeUi()),
                          })}
                        </button>
                        {!empates.carregando && nUnificadas > 0 && (
                          <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                            <Trans
                              t={t}
                              i18nKey="preproc.tiesUnified"
                              components={{ b: <strong /> }}
                              count={nUnificadas}
                              values={{ count: nUnificadas.toLocaleString(localeUi()) }}
                            />
                          </span>
                        )}
                        {/* Efeito da última edição do dicionário sobre a
                            lista. Só aparece quando a configuração de
                            redução não mudou junto — ver ``deltaEmpates``. */}
                        {!empates.carregando && deltaEmpates !== null && (
                          <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 2 }}>
                            <Trans
                              t={t}
                              i18nKey={deltaEmpates > 0 ? "preproc.tiesDeltaCreated" : "preproc.tiesDeltaResolved"}
                              components={{ b: <strong /> }}
                              count={Math.abs(deltaEmpates)}
                            />
                          </span>
                        )}
                      </div>
                    )}
                    {/* Zero divergências é resultado, não ausência de
                        informação: ligar a stemização faz idiomas
                        concordarem, e sem esta linha o chip some sem
                        explicação. */}
                    {empates?.ready && empates.total === 0 && !empates.carregando && (
                      <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 8 }}>
                        {t("preproc.tiesNone", { langs: nomesIdiomas })}
                      </span>
                    )}
                    {empates?.carregando && !(empates.ready && empates.total > 0) && (
                      <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 8 }}>
                        {t("preproc.tiesRecalculatingNote")}
                      </span>
                    )}
                  </Field>

                </div>

                <div>
                  <div className="embed-col-title" style={{marginTop: 0}}>{t("preproc.sections.vocabFilters")}</div>

                  <Field
                    label={t("preproc.stopwordsField.label")}
                    tech="stopwords"
                    help={{
                      what: t("preproc.stopwordsField.what"),
                    }}
                  >
                    <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:6}}>
                      <Toggle
                        value={p.stopwords}
                        name={t("preproc.stopwordsField.label")}
                        onChange={(v) => update({ stopwords: v })}
                        onLabel={t("preproc.stopwordsField.onLabel")}
                        offLabel={t("preproc.stopwordsField.offLabel")}
                      />
                    </div>
                    {!hasLang && p.stopwords && (
                      <span style={{ fontSize: 11, color: "var(--warn)", display: "block", marginTop: 4 }}>
                        {aguardandoSegmentacao
                          ? t("preproc.swMultilingualWait")
                          : t("preproc.swNoLang")}
                      </span>
                    )}
                    {hasLang && p.stopwords && multilingue && (
                      <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                        <Trans
                          t={t}
                          i18nKey="preproc.swMultilingualInfo"
                          components={{ b: <strong /> }}
                          values={{ langs: nomesIdiomas }}
                        />
                      </span>
                    )}
                  </Field>

                  {/* Não existe uma lista de stopwords normativa: cada
                      projeto recorta o seu conjunto e os recortes divergem
                      bastante. Marcar mais de uma fonte une as listas para
                      o idioma escolhido — união entre FONTES, nunca entre
                      idiomas. */}
                  <Field
                    label={t("preproc.swSources.label")}
                    help={{
                      what: t("preproc.swSources.what"),
                    }}
                  >
                    <SourcePicker
                      value={p.stopwordsSources || ["iatexto"]}
                      onChange={(fontes) => update({ stopwordsSources: fontes })}
                      lang={idiomas}
                      disabled={!p.stopwords}
                    />
                    {semFontes && p.stopwords ? (
                      <span style={{ fontSize: 11, color: p.customStopwords.length ? "var(--ink-4)" : "var(--warn)", display: "block", marginTop: 6 }}>
                        {p.customStopwords.length
                          ? t("preproc.swNoSourcesCustomOnly")
                          : t("preproc.swNoSourcesNothing")}
                      </span>
                    ) : semFonteParaIdioma ? (
                      <span style={{ fontSize: 11, color: "var(--warn)", display: "block", marginTop: 6 }}>
                        {t("preproc.swNoSourceForLang", { langs: nomesIdiomas })}
                      </span>
                    ) : semStopwords.length > 0 && p.stopwords ? (
                      <span style={{ fontSize: 11, color: "var(--warn)", display: "block", marginTop: 6 }}>
                        {t("preproc.swPartial", { langs: semStopwords.map(nomeIdioma).join(", ") })}
                      </span>
                    ) : null}
                  </Field>

                  {/* As duas listas do usuário são a mesma decisão vista
                      dos dois lados — o que sai além da lista do idioma e o
                      que fica apesar dela —, então dividem um campo só. O
                      helper explica cada lado; a cor do botão repete a da
                      marcação na Etapa 04. */}
                  <Field
                    label={t("preproc.customStopwords.label")}
                    help={{
                      what: t("preproc.customWords.fieldWhat"),
                    }}
                  >
                    <div className="chips">
                      <CustomWordsSummary
                        tipo="stop"
                        palavras={p.customStopwords}
                        onEditar={() => setPalavrasModalAba("stop")}
                      />
                      <CustomWordsSummary
                        tipo="keep"
                        palavras={keepwords}
                        onEditar={() => setPalavrasModalAba("keep")}
                      />
                    </div>
                  </Field>

                  {/* Número solto é filtrado do vocabulário como as palavras
                      vazias; ficava numa seção própria ("Termos") ao lado
                      dos termos com símbolo, que saíram da tela. */}
                  <Field
                    label={t("preproc.numbers.label")}
                    help={{
                      what: t("preproc.numbers.what"),
                    }}
                  >
                    <Toggle
                      value={p.removeNumbers !== false}
                      name={t("preproc.numbers.label")}
                      onChange={(v) => update({ removeNumbers: v })}
                      onLabel={t("preproc.numbers.onLabel")}
                      offLabel={t("preproc.numbers.offLabel")}
                    />
                  </Field>

                  <div className="embed-col-title" style={{marginTop: 20}}>{t("preproc.sections.vocabSize")}</div>

                  <Field
                    label={t("preproc.minFreq.label")}
                    tech="min_df"
                    help={{
                      what: t("preproc.minFreq.what"),
                    }}
                  >
                    <SliderValue
                      min={1} max={20}
                      value={p.minFreq}
                      onChange={(v) => update({ minFreq: v })}
                    />
                  </Field>

                  <Field
                    label={t("preproc.maxDf.label")}
                    tech="max_df"
                    help={{
                      what: t("preproc.maxDf.what"),
                    }}
                  >
                    <SliderValue
                      min={0.5} max={1.0} step={0.01} float
                      value={p.maxDf ?? 1.0}
                      onChange={(v) => update({ maxDf: v })}
                      formatValue={(v) => decimal(v)}
                    />
                  </Field>

                  <Field
                    label={t("preproc.maxFeatures.label")}
                    tech="max_features"
                    help={{
                      what: t("preproc.maxFeatures.what"),
                    }}
                  >
                    <SliderValue
                      min={0} max={Math.max(50000, p.maxFeatures || 0)} step={1000}
                      inputMax={1000000}
                      value={p.maxFeatures}
                      onChange={(v) => update({ maxFeatures: v })}
                      formatValue={(v) => (v > 0 ? v.toLocaleString(localeUi()) : "∞")}
                    />
                  </Field>
                  
                </div>
              </div>

              <details className="advanced-block">
                <summary>{t("common:terms.advancedSettings")}</summary>
                <div className="advanced-body">
                    <div className="embed-col-title" style={{marginTop: 0}}>{t("preproc.sections.vectorization")}</div>
                  <div style={{display:"grid",gridTemplateColumns:"1fr", gap: 12}}>
                    {/* Dois sliders, e não um segmentado de presets: a faixa
                        tem 15 combinações válidas de 1 a 5, e o que muda o
                        resultado é tanto o piso (2–2 exclui as palavras
                        isoladas) quanto o teto. Cada slider empurra o outro
                        para manter mín ≤ máx. */}
                    <Field
                      label={t("preproc.ngrams.label")}
                      tech="ngram_range"
                      help={{
                        what: t("preproc.ngrams.what"),
                      }}
                    >
                      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
                        <SliderValue
                          min={1} max={5} step={1}
                          value={p.ngramMin ?? 1}
                          onChange={(v) => update({ ngramMin: v, ngramMax: Math.max(v, p.ngramMax ?? 1) })}
                          formatValue={(v) => t("preproc.ngrams.from", { v })}
                        />
                        <SliderValue
                          min={1} max={5} step={1}
                          value={p.ngramMax ?? 1}
                          onChange={(v) => update({ ngramMax: v, ngramMin: Math.min(v, p.ngramMin ?? 1) })}
                          formatValue={(v) => t("preproc.ngrams.to", { v })}
                        />
                      </div>
                    </Field>

                    {/* Só o SBERT representa um documento sem vocabulário da
                        análise (codifica o texto original); no LSA ele vira o
                        vetor zero e no Doc2Vec fica com vetor aleatório. Fora
                        do SBERT o toggle mostra o valor EFETIVO, ligado, que é
                        o que o backend aplica (``filtro_de_vocabulario_ativo``). */}
                    <Field
                      label={t("preproc.onlyValidDocuments.label")}
                      help={{
                        what: t("preproc.onlyValidDocuments.what"),
                      }}
                    >
                      <Toggle
                        value={abordagemSbert ? p.onlyValidDocuments !== false : true}
                        name={t("preproc.onlyValidDocuments.label")}
                        onChange={(v) => update({ onlyValidDocuments: v })}
                        disabled={!abordagemSbert}
                        onLabel={t("toggle.on")}
                        offLabel={t("toggle.off")}
                      />
                      {!abordagemSbert && (
                        <span style={{ fontSize: 11, color: "var(--ink-4)", display: "block", marginTop: 4 }}>
                          {t("preproc.onlyValidDocuments.sbertOnly")}
                        </span>
                      )}
                    </Field>
                  </div>

                  {/* TF-IDF (TfidfVectorizerConfig). Aplica às estatísticas
                      lexicais E ao backend LSA_TFIDF. */}
                  <div className="embed-col-title" style={{marginTop: 24}}>TF-IDF</div>
                  <div style={{display:"grid",gridTemplateColumns:"1fr", gap: 12}}>
                    <Field
                      label={t("preproc.tfidfNorm.label")}
                      tech="norm"
                      help={{
                        what: t("preproc.tfidfNorm.what"),
                      }}
                    >
                      <div className="segmented">
                        <button
                          className={p.tfidfNorm === "l2" ? "active" : ""}
                          onClick={() => update({ tfidfNorm: "l2" })}
                        >
                          {t("preproc.tfidfNorm.l2Default")}
                        </button>
                        <button
                          className={p.tfidfNorm === "l1" ? "active" : ""}
                          onClick={() => update({ tfidfNorm: "l1" })}
                        >
                          L1
                        </button>
                        <button
                          className={p.tfidfNorm === "none" ? "active" : ""}
                          onClick={() => update({ tfidfNorm: "none" })}
                        >
                          {t("preproc.tfidfNorm.none")}
                        </button>
                      </div>
                    </Field>

                    <Field
                      label={t("preproc.useIdf.label")}
                      tech="use_idf"
                      help={{
                        what: t("preproc.useIdf.what"),
                      }}
                    >
                      <Toggle
                        value={p.tfidfUseIdf}
                        name={t("preproc.useIdf.label")}
                        onChange={(v) => update({ tfidfUseIdf: v })}
                        onLabel={t("toggle.on")}
                        offLabel={t("toggle.off")}
                      />
                    </Field>

                    <Field
                      label={t("preproc.smoothIdf.label")}
                      tech="smooth_idf"
                      help={{
                        what: t("preproc.smoothIdf.what"),
                      }}
                    >
                      <Toggle
                        value={p.tfidfSmoothIdf}
                        name={t("preproc.smoothIdf.label")}
                        onChange={(v) => update({ tfidfSmoothIdf: v })}
                        onLabel={t("toggle.on")}
                        offLabel={t("toggle.off")}
                      />
                    </Field>

                    <Field
                      label={t("preproc.sublinearTf.label")}
                      tech="sublinear_tf"
                      help={{
                        what: t("preproc.sublinearTf.what"),
                      }}
                    >
                      <Toggle
                        value={p.tfidfSublinearTf}
                        name={t("preproc.sublinearTf.label")}
                        onChange={(v) => update({ tfidfSublinearTf: v })}
                        onLabel={t("toggle.on")}
                        offLabel={t("toggle.off")}
                      />
                    </Field>
                  </div>

                  {/* CountVectorizer internals — raramente tocados. */}
                  {/* <div className="embed-col-title" style={{marginTop: 24}}>CountVectorizer — internos</div>
                  <p className="muted small" style={{ fontSize: 11.5, color: "var(--ink-3)", marginTop: -8, marginBottom: 12 }}>
                    Configurações raramente alteradas. Defaults cobrem 99% dos casos.
                  </p>
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr", gap: 22}}>
                    <Field
                      label="binary (one-hot)"
                      help="Quando ativo, produz vetores one-hot (1 se a palavra aparece, 0 se não) em vez de contagens. O backend LSA_BIN força isso pra true automaticamente — toggle aqui afeta os outros caminhos."
                    >
                      <div className="segmented">
                        <button className={p.cvBinary ? "active" : ""} onClick={() => update({ cvBinary: true })}>ativar</button>
                        <button className={!p.cvBinary ? "active" : ""} onClick={() => update({ cvBinary: false })}>desativar</button>
                      </div>
                    </Field>

                    <Field
                      label="encoding"
                      help="Hint de codificação passado pro scikit-learn. UTF-8 cobre quase tudo; troque só se seu corpus tem encoding declarado em latin-1/cp1252/ascii."
                    >
                      <select
                        className="select"
                        value={p.cvEncoding || "utf-8"}
                        onChange={e => update({ cvEncoding: e.target.value })}
                      >
                        <option value="utf-8">utf-8 (default)</option>
                        <option value="latin-1">latin-1</option>
                        <option value="cp1252">cp1252</option>
                        <option value="ascii">ascii</option>
                      </select>
                    </Field>
                  </div> */}
                </div>
              </details>
            </div>

            {/* Coluna direita — pré-visualização sticky */}
            <PreprocPreview preproc={p} cleaning={state.unit?.cleaning || null} backend={backend} onDataChange={setPreviewData} />
          </StepSplit>
        </div>
      </div>

      <SideAid>
        <div className="side-block">
          <h4>{t("preproc.summaryTitle")}</h4>
          {/* Um grupo por seção do formulário, com o título em minúscula
              como nos outros Resumos. Rótulos em português; o nome técnico
              (scikit-learn) fica no balão da linha. ``binary``,
              ``token_pattern`` e ``encoding`` estão fora porque o bloco
              "CountVectorizer · internos" está desativado no painel. */}
          {(() => {
            const sec = (chave) => {
              const s = t(`preproc.sections.${chave}`);
              return s.charAt(0).toLocaleLowerCase(localeUi()) + s.slice(1);
            };
            return (
              <>
                <KvGrupo titulo={sec("orthographic")}>
                  <Kv k={t("preproc.kv.case")} v={p.lowercase ? t("preproc.kv.lower") : t("preproc.kv.original")} />
                  <Kv k={t("preproc.kv.diacritics")} v={p.stripDiacritics ? t("preproc.kv.removed") : t("preproc.kv.preserved")} />
                </KvGrupo>
                <KvGrupo titulo={sec("lexical")}>
                  <Kv k={t("preproc.kv.lemmatization")} v={p.lemmatize ? ROTULOS_FONTE_LEMA[fonteLema] || fonteLema : "·"} />
                  <Kv k={t("preproc.kv.stemming")} v={stemEfetivo ? t("preproc.kv.active") : "·"} />
                  {dictUsuario?.entries > 0 && (
                    <Kv k={t("preproc.kv.lemmaDict")} v={t("preproc.entryCount", { count: dictUsuario.entries })} />
                  )}
                </KvGrupo>
                <KvGrupo titulo={sec("vocabFilters")}>
                  {p.stopwords && fontesComEfeito.length > 0 && (
                    <Kv k={t("preproc.kv.stopwordLists")} v={fontesComEfeito.map((f) => ROTULOS_FONTE[f] || f).join(" · ")} />
                  )}
                  <Kv k={t("preproc.kv.stopwords")} v={t("preproc.termCount", { count: previewData?.effective_stopwords?.length || 0 })} />
                  {(p.customKeepwords || []).length > 0 && (
                    <Kv k={t("preproc.kv.keepwords")} v={t("preproc.termCount", { count: p.customKeepwords.length })} />
                  )}
                  <Kv k={t("preproc.kv.numbers")} v={p.removeNumbers !== false ? t("preproc.numbers.onLabel") : t("preproc.numbers.offLabel")} />
                </KvGrupo>
                <KvGrupo titulo={sec("vocabSize")}>
                  <Kv k={t("preproc.kv.minFreq")} v={t("preproc.docCount", { count: p.minFreq })} title="min_df" />
                  <Kv k={t("preproc.kv.maxFreq")} v={`${percentual(p.maxDf ?? 1.0, 1)}% docs`} title="max_df" />
                  <Kv k={t("preproc.kv.vocabMax")} v={p.maxFeatures > 0 ? p.maxFeatures.toLocaleString(localeUi()) : t("preproc.kv.noCap")} title="max_features" />
                </KvGrupo>
                <KvGrupo titulo={sec("vectorization")}>
                  <Kv k={t("preproc.kv.ngrams")} v={`${p.ngramMin ?? 1}–${p.ngramMax}`} title="ngram_range" />
                  <Kv k={t("preproc.kv.onlyValidDocuments")} v={!abordagemSbert || p.onlyValidDocuments !== false ? t("toggle.on") : t("toggle.off")} />
                </KvGrupo>
                <KvGrupo titulo="TF-IDF">
                  <Kv k={t("preproc.kv.tfidfNorm")} v={p.tfidfNorm} title="norm" />
                  <Kv k={t("preproc.kv.tfidfIdf")} v={p.tfidfUseIdf ? t("preproc.kv.activeM") : t("preproc.kv.inactive")} title="use_idf" />
                  <Kv k={t("preproc.kv.tfidfSmooth")} v={p.tfidfSmoothIdf ? t("preproc.kv.activeM") : t("preproc.kv.inactive")} title="smooth_idf" />
                  <Kv k={t("preproc.kv.tfidfSublinear")} v={p.tfidfSublinearTf ? "log(TF)" : "·"} title="sublinear_tf" />
                </KvGrupo>
              </>
            );
          })()}
        </div>
      </SideAid>

      {empatesModalOpen && (
        <LemmaTiesModal
          empates={empates}
          escolhas={escolhasEmpates}
          onConfirmar={(escolhas) => update({ lemmaTies: escolhas })}
          onFechar={() => setEmpatesModalOpen(false)}
        />
      )}

      {palavrasModalAba && (
        <CustomWordsModal
          stopwords={p.customStopwords}
          keepwords={keepwords}
          abaInicial={palavrasModalAba}
          onChange={update}
          onFechar={() => setPalavrasModalAba(null)}
        />
      )}

      {dictModalOpen && (
        <LemmaDictModal
          backend={backend}
          idiomas={idiomas}
          dictUsuario={dictUsuario}
          formasDivergentes={formasDivergentes}
          fonteLema={fonteLema}
          lematizando={!!p.lemmatize}
          stemizando={!!p.stemming}
          minusculizando={!!p.lowercase}
          onMudou={atualizarDict}
          onFechar={() => setDictModalOpen(false)}
        />
      )}
    </>
  );
}

// Mostra original e resultado do pipeline com a
// config atual. Debounce de 300ms. Falhas viram um aviso discreto.
// Navegação entre documentos via docIndex state — setas ‹ › ao lado
// do label "Original". total_docs vem do backend para habilitar/
// desabilitar as setas nos extremos.
//
// Preenche a coluna de resultado parcial: as duas caixas dividem a altura
// disponível e rolam por dentro.
// Tradução dos motivos de remoção que o backend devolve em cada faixa
// anotada. Vira o tooltip nativo da palavra riscada — a marcação em si
// é igual para todos os motivos, para o texto continuar legível.
// Função (e não constante de módulo) para reavaliar na troca de idioma.
const getCutReasons = (t) => ({
  stopword: t("preproc.cutReasons.stopword"),
  number: t("preproc.cutReasons.number"),
  link: t("preproc.cutReasons.link"),
  hashtag: t("preproc.cutReasons.hashtag"),
  mention: t("preproc.cutReasons.mention"),
  emoji: t("preproc.cutReasons.emoji"),
  empty: t("preproc.cutReasons.empty"),
});

// Motivos da limpeza da Etapa 02: a prévia da 03 os mostra só apagados,
// sem risco, com a dica de onde saíram.
const DA_ETAPA_02 = new Set(["link", "hashtag", "mention", "emoji"]);

// Pinta o trecho original com a anotação do backend: o que o pipeline
// descarta aparece riscado e esmaecido, o que muda de forma (lema ou
// radical) ganha sublinhado fino com o resultado no tooltip. Sem faixas
// — anotação falhou — cai para o texto cru, sem marcação nenhuma.
function AnnotatedOriginal({ spans, text }) {
  const { t } = useTranslation("preparation");
  if (!spans || !spans.length) return text || "·";
  const cutReasons = getCutReasons(t);
  return spans.map((s, i) => {
    if (s.kind === "removed" && DA_ETAPA_02.has(s.reason)) {
      return (
        <span key={i} className="pv-etapa02" title={t("preproc.removedInStep02", { reason: cutReasons[s.reason] })}>
          {s.text}
        </span>
      );
    }
    if (s.kind === "removed") {
      return (
        <span key={i} className="pv-cut" title={t("preproc.removedTitle", { reason: cutReasons[s.reason] || s.reason })}>
          {s.text}
        </span>
      );
    }
    if (s.kind === "kept" && s.form) {
      return (
        <span key={i} className="pv-morph" title={t("preproc.becomesTitle", { form: s.form })}>
          {s.text}
        </span>
      );
    }
    return <span key={i}>{s.text}</span>;
  });
}

// Conta quantas palavras do trecho sobrevivem ao pipeline. Alimenta o
// contador da barra "Processado" — o único número da tela que mede o
// efeito conjunto dos filtros sem precisar rodar a etapa.
function countKept(spans) {
  if (!spans || !spans.length) return null;
  let kept = 0;
  let total = 0;
  for (const s of spans) {
    if (s.kind === "kept") kept += 1;
    if (s.kind === "kept" || (s.kind === "removed" && !DA_ETAPA_02.has(s.reason))) total += 1;
  }
  return total ? { kept, total, pct: (kept / total) * 100 } : null;
}


function PreprocPreview({ preproc, cleaning, backend, onDataChange }) {
  const { t } = useTranslation("preparation");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [docIndex, setDocIndex] = useState(0);
  const timerRef = useRef(null);
  const reqIdRef = useRef(0);

  const totalDocs = data?.total_docs ?? null;
  const kept = useMemo(() => countKept(data?.spans), [data]);

  useEffect(() => {
    onDataChange?.(data);
  }, [data, onDataChange]);

  useEffect(() => {
    if (!backend?.project?.id) return undefined;
    // Debounce on-change: limita a taxa de disparo a ~3 req/s.
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const myReq = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      backend.api
        .previewPreproc(backend.project.id, preproc, 5000, docIndex, cleaning)
        .then((res) => {
          // Guard contra respostas obsoletas (ordem de chegada).
          if (myReq === reqIdRef.current) setData(res);
        })
        .catch((e) => {
          if (myReq === reqIdRef.current) setError(e.message || String(e));
        })
        .finally(() => {
          if (myReq === reqIdRef.current) setLoading(false);
        });
    }, 300);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [backend?.project?.id, docIndex, JSON.stringify(preproc), JSON.stringify(cleaning)]);

  const navRow = (
    <div className="preview-label">
      <span>{t("preview.original")}</span>
      <div style={{ display:"flex", alignItems:"center", gap:4 }}>
        {totalDocs !== null && (
          <>
            <IrPara id="preproc-ir-para" total={totalDocs} disabled={loading} onIr={(n) => setDocIndex(n - 1)} />
            <span className="meta-mono" style={{ color: "var(--ink-4)", marginLeft: 6 }}>
              {docIndex + 1}/{totalDocs}
            </span>
          </>
        )}
        <button
          onClick={() => setDocIndex(i => Math.max(0, i - 1))}
          disabled={docIndex === 0 || loading}
          style={{ background:"none", border:"1px solid var(--line)", cursor: docIndex === 0 ? "not-allowed" : "pointer", padding:"1px 6px", fontFamily:"var(--mono)", fontSize:11, color: docIndex === 0 ? "var(--ink-4)" : "var(--ink-2)", lineHeight:1.4 }}
        >‹</button>
        <button
          onClick={() => setDocIndex(i => totalDocs !== null ? Math.min(totalDocs - 1, i + 1) : i + 1)}
          disabled={(totalDocs !== null && docIndex >= totalDocs - 1) || loading}
          style={{ background:"none", border:"1px solid var(--line)", cursor: (totalDocs !== null && docIndex >= totalDocs - 1) ? "not-allowed" : "pointer", padding:"1px 6px", fontFamily:"var(--mono)", fontSize:11, color: (totalDocs !== null && docIndex >= totalDocs - 1) ? "var(--ink-4)" : "var(--ink-2)", lineHeight:1.4 }}
        >›</button>
      </div>
    </div>
  );

  return (
    <div className="preview-panel step-split-view">
      <div className="preproc-preview-header" style={{ flexShrink: 0 }}>
        <span>
          {t("preview.title")}
          {loading && <span style={{ fontWeight: 400, marginLeft: 8, color: "var(--ink-4)" }}>…</span>}
        </span>
        {kept && (
          <span className="pv-legend">
            <span className="pv-cut">{t("preproc.legendStruck")}</span> {t("preproc.legendRemoved")} ·{" "}
            <span className="pv-morph">{t("preproc.legendUnderlined")}</span> {t("preproc.legendChanged")}
          </span>
        )}
      </div>
      {error && (
        <StatusNote kind="error" style={{ marginBottom: 8 }}>
          ⚠ {error}
        </StatusNote>
      )}
      <RowSplit chave="preproc-preview" className="preview-body">
        <div className="preview-slot">
          {navRow}
          <div className="preview-box" style={{ background: "var(--surface)" }}>
            {data?.original
              ? <AnnotatedOriginal spans={data.spans} text={data.original} />
              : (loading ? "…" : "·")}
          </div>
        </div>
        <div className="preview-slot">
          <div className="preview-label">
            <span>{t("preproc.processed")}{data?.lingua_usada ? ` · ${data.lingua_usada}` : ""}</span>
            {kept && (
              <span
                className="meta-mono"
                style={{ color: "var(--ink-4)" }}
                title={t("preproc.keptTitle")}
              >
                {t("preproc.keptStats", { kept: kept.kept, total: kept.total, pct: kept.pct.toFixed(0) })}
              </span>
            )}
          </div>
          <div className="preview-box" style={{ background: "white" }}>
            {loading ? t("preproc.calculating") : data?.processed || "·"}
          </div>
        </div>
      </RowSplit>
    </div>
  );
}


export { StepPreproc };
