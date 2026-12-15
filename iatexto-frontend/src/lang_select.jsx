// lang_select.jsx — seleção de idioma e de fontes de stopwords.
//
// O seletor de idioma era um ``<select>`` com seis opções fixas, que na
// prática era o gate da lista inteira. Agora são ~81 idiomas vindos de
// ``GET /api/languages``, o que muda o problema: não é rolar, é ACHAR.
// Daí o combo com filtro por digitação, com os recentes no topo.
//
// A mesma matriz do backend diz, por idioma, quais fontes de stopwords o
// cobrem e se há lematizador/stemmer — é o que permite desabilitar uma
// opção COM O MOTIVO À MOSTRA. Antes essas faltas eram um ``print`` no
// stdout do backend que o usuário nunca via.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import api from "./api.js";
import { localeUi } from "./i18n/index.js";

// Chave do localStorage para os idiomas usados recentemente. Segue o
// padrão de preferência-fora-de-projeto que a app.jsx já usa: é config do
// app, não do projeto, e por isso não entra no state do wizard.
const RECENT_LANGS_LS_KEY = "iatexto.recentLangs";
const MAX_RECENTES = 5;

// Rótulos legíveis das fontes, na ordem canônica do backend.
export const ROTULOS_FONTE = {
  iatexto: "IATexto",
  iramuteq: "IRaMuTeQ",
  iso: "stopwords-iso",
  spacy: "spaCy",
};

// Ordem canônica do backend, usada enquanto ``GET /languages`` não responde.
const FONTES_FALLBACK = ["iatexto", "iramuteq", "iso", "spacy"];

// Descrições das fontes, resolvidas no render com ``t`` — não podem ser
// constante de módulo, senão congelam no idioma da carga do bundle.
const descricoesFonte = (t) => ({
  iatexto: t("sourceDesc.iatexto"),
  iramuteq: t("sourceDesc.iramuteq"),
  iso: t("sourceDesc.iso"),
  spacy: t("sourceDesc.spacy"),
});

// Fontes de lematização. Escolha ÚNICA — ver LemmaSourcePicker.
//
// A chave é ``iramuteq``, e não o nome do app: os dicionários são do
// IRaMuTeQ, só redistribuídos aqui. Projeto salvo antes da correção de
// crédito traz a chave antiga — ver ``normalizarFonteLema``.
export const ROTULOS_FONTE_LEMA = {
  iramuteq: "IRaMuTeQ",
  simplemma: "simplemma",
};

// Chaves gravadas em projetos anteriores. ``iatexto`` é de antes da correção
// de crédito; ``outro`` é de quando o dicionário do usuário era uma fonte que
// SUBSTITUÍA a embarcada — hoje ele é um overlay sobre qualquer uma, então a
// escolha volta ao default e o dicionário do projeto segue valendo por cima.
// O backend faz a mesma tradução em ``_ALIAS_LEGADO``.
const ALIAS_FONTE_LEMA = { iatexto: "iramuteq", outro: "iramuteq" };

// Descrições das fontes de lema, resolvidas no render com ``t``.
const descricoesFonteLema = (t) => ({
  iramuteq: t("lemmaSourceDesc.iramuteq"),
  simplemma: t("lemmaSourceDesc.simplemma"),
});

// Fallback para quando ``/api/languages`` não responde — backend fora do
// ar, ou sem a rota. São seis idiomas, com a capacidade que eles de fato
// têm; sem isto, uma falha de rede deixaria o combo sem opção nenhuma.
const LINGUAS_FALLBACK = [
  { code: "de", sources: ["iso"], lemmatize: true, stem: true },
  { code: "en", sources: ["iatexto"], lemmatize: true, stem: true },
  { code: "es", sources: ["iatexto"], lemmatize: true, stem: true },
  { code: "fr", sources: ["iatexto"], lemmatize: true, stem: true },
  { code: "it", sources: ["iso"], lemmatize: true, stem: true },
  { code: "pt", sources: ["iatexto"], lemmatize: true, stem: true },
];

// Cache de módulo: a matriz é estática e não depende de job, então uma
// busca por sessão basta. Guardamos a promise (não o resultado) para que
// dois componentes montando juntos não disparem dois fetches.
let promiseLinguas = null;

// Matriz de idiomas do backend, com estado de carga. Devolve sempre um
// conjunto utilizável: em caso de falha cai no fallback acima e limpa o
// cache, para que a próxima montagem tente de novo (o backend pode ainda
// estar subindo quando a primeira tela monta).
export function useLanguages() {
  const [estado, setEstado] = useState({
    linguas: [],
    fontes: [],
    fontesLema: [],
    padrao: "iatexto",
    pronto: false,
  });

  useEffect(() => {
    let cancelado = false;
    if (!promiseLinguas) promiseLinguas = api.getLanguages();
    promiseLinguas
      .then((res) => {
        if (cancelado) return;
        setEstado({
          linguas: res.languages || [],
          fontes: res.sources || [],
          fontesLema: res.lemmaSources || [],
          padrao: res.defaultSource || "iatexto",
          pronto: true,
        });
      })
      .catch(() => {
        promiseLinguas = null;
        if (cancelado) return;
        setEstado({
          linguas: LINGUAS_FALLBACK,
          fontes: FONTES_FALLBACK,
          fontesLema: ["iramuteq", "simplemma"],
          padrao: "iatexto",
          pronto: true,
        });
      });
    return () => {
      cancelado = true;
    };
  }, []);

  return estado;
}

// Índice ``código -> linha da matriz``, para consulta O(1) nas validações.
export function useLanguageIndex() {
  const { linguas, fontes, fontesLema, padrao, pronto } = useLanguages();
  const porCodigo = useMemo(() => {
    const mapa = {};
    for (const linha of linguas) mapa[linha.code] = linha;
    return mapa;
  }, [linguas]);
  return { linguas, porCodigo, fontes, fontesLema, padrao, pronto };
}

// Nome do idioma no idioma da UI. ``Intl.DisplayNames`` cobre os ~81
// códigos sem precisarmos manter uma tabela de rótulos à mão; quando o
// runtime não conhece o código, devolvemos o próprio código. Cache por
// locale — o objeto é caro de criar e a troca de idioma é rara.
const displayNamesCache = {};
function obterDisplayNames() {
  const locale = localeUi();
  if (!(locale in displayNamesCache)) {
    try {
      displayNamesCache[locale] = new Intl.DisplayNames([locale], { type: "language" });
    } catch {
      displayNamesCache[locale] = null;
    }
  }
  return displayNamesCache[locale];
}

export function nomeIdioma(codigo) {
  if (!codigo) return "";
  try {
    const nome = obterDisplayNames()?.of(codigo);
    return nome && nome !== codigo ? nome : codigo;
  } catch {
    return codigo;
  }
}

// Rótulo completo usado nas listas: "português (pt)".
function rotuloIdioma(codigo) {
  const nome = nomeIdioma(codigo);
  return nome === codigo ? codigo : `${nome} (${codigo})`;
}

export function lerRecentes() {
  try {
    const bruto = JSON.parse(localStorage.getItem(RECENT_LANGS_LS_KEY) || "[]");
    return Array.isArray(bruto) ? bruto.filter((c) => /^[a-z]{2}$/.test(c)) : [];
  } catch {
    return [];
  }
}

// Registra um idioma como recente (MRU, sem repetição, teto de 5).
export function registrarRecente(codigo) {
  if (!codigo) return;
  try {
    const lista = [codigo, ...lerRecentes().filter((c) => c !== codigo)].slice(0, MAX_RECENTES);
    localStorage.setItem(RECENT_LANGS_LS_KEY, JSON.stringify(lista));
  } catch {
    /* localStorage cheio ou desabilitado — recentes é conveniência, não estado. */
  }
}

// Monta as seções da lista: recentes e o resto, em ordem alfabética. Os
// recursos de cada idioma não aparecem na lista: o que o idioma ESCOLHIDO
// tem é dito ao lado do combo. Com filtro digitado a divisão some — o
// usuário já disse o que procura. ``t`` vem do componente: os títulos das
// seções são texto de UI.
function agruparOpcoes(linguas, filtro, t) {
  const termo = filtro.trim().toLowerCase();
  const casa = (linha) =>
    !termo ||
    linha.code.startsWith(termo) ||
    nomeIdioma(linha.code).toLowerCase().includes(termo);
  const visiveis = linguas
    .filter(casa)
    .sort((a, b) => nomeIdioma(a.code).localeCompare(nomeIdioma(b.code)));
  if (termo) return [{ titulo: null, itens: visiveis }];

  const recentes = lerRecentes();
  const porCodigo = {};
  for (const linha of visiveis) porCodigo[linha.code] = linha;
  const emRecentes = recentes.map((c) => porCodigo[c]).filter(Boolean);
  const usados = new Set(emRecentes.map((l) => l.code));
  const resto = visiveis.filter((l) => !usados.has(l.code));

  return [
    { titulo: t("combo.groupRecent"), itens: emRecentes },
    { titulo: t("combo.groupAll"), itens: resto },
  ].filter((secao) => secao.itens.length > 0);
}

// Combo de idioma: campo que filtra por digitação + lista rolável.
//
// ``value`` é o código ISO 639-1 (ou ""). ``onChange`` recebe o código
// escolhido; o registro em recentes acontece aqui para que todo caller
// herde o comportamento.
//
// ``somente`` restringe os idiomas oferecidos, e ``simples`` tira o que só
// faz sentido para o idioma do CORPUS: a opção "indefinido", as fontes ao
// lado de cada idioma, as seções e o registro em recentes. É o modo do
// seletor do Snowball, onde a pergunta é outra.
export function LangCombo({
  value,
  onChange,
  disabled,
  placeholder,
  width = 230,
  somente,
  simples = false,
  rotuloVazio,
}) {
  const { t } = useTranslation("lang");
  const { linguas: todas, porCodigo, pronto } = useLanguageIndex();
  const linguas = useMemo(() => (somente ? todas.filter(somente) : todas), [todas, somente]);
  const [aberto, setAberto] = useState(false);
  const [filtro, setFiltro] = useState("");
  const containerRef = useRef(null);

  useEffect(() => {
    if (!aberto) return undefined;
    const aoClicarFora = (ev) => {
      if (containerRef.current && !containerRef.current.contains(ev.target)) setAberto(false);
    };
    document.addEventListener("mousedown", aoClicarFora);
    return () => document.removeEventListener("mousedown", aoClicarFora);
  }, [aberto]);

  const secoes = useMemo(() => {
    if (!simples) return agruparOpcoes(linguas, filtro, t);
    const termo = filtro.trim().toLowerCase();
    const itens = linguas
      .filter(
        (l) => !termo || l.code.startsWith(termo) || nomeIdioma(l.code).toLowerCase().includes(termo)
      )
      .sort((a, b) => nomeIdioma(a.code).localeCompare(nomeIdioma(b.code)));
    return itens.length ? [{ titulo: null, itens }] : [];
  }, [linguas, filtro, t, simples]);

  const escolher = (codigo) => {
    if (codigo && !simples) registrarRecente(codigo);
    onChange(codigo);
    setAberto(false);
    setFiltro("");
  };

  const aoTeclar = (ev) => {
    if (ev.key === "Escape") {
      if (aberto) ev.preventDefault();
      setAberto(false);
      setFiltro("");
    } else if (ev.key === "Enter") {
      const primeira = secoes[0]?.itens?.[0];
      if (primeira) escolher(primeira.code);
      ev.preventDefault();
    }
  };

  const rotuloAtual = value ? rotuloIdioma(value) : rotuloVazio || t("combo.undefinedOption");

  return (
    <div className="lang-combo" ref={containerRef} style={{ width }}>
      <button
        type="button"
        className={`lang-combo-trigger${value ? "" : " is-empty"}`}
        onClick={() => !disabled && setAberto((v) => !v)}
        disabled={disabled}
      >
        <span>{rotuloAtual}</span>
        <span className="lang-combo-caret">▾</span>
      </button>

      {aberto && (
        <div className="lang-combo-pop">
          <input
            className="input lang-combo-search"
            autoFocus
            value={filtro}
            placeholder={placeholder || t("combo.searchPlaceholder")}
            onChange={(e) => setFiltro(e.target.value)}
            onKeyDown={aoTeclar}
          />
          <div className="lang-combo-list">
            {!pronto && <div className="lang-combo-empty">{t("combo.loadingLanguages")}</div>}
            {pronto && secoes.length === 0 && (
              <div className="lang-combo-empty">{t("combo.noMatch", { filter: filtro })}</div>
            )}
            {!simples && (
              <button
                type="button"
                className={`lang-combo-item${value ? "" : " selected"}`}
                onClick={() => escolher("")}
              >
                <span>{t("combo.undefinedOption")}</span>
              </button>
            )}
            {secoes.map((secao) => (
              <div key={secao.titulo || "filtrados"}>
                {secao.titulo && <div className="lang-combo-group">{secao.titulo}</div>}
                {secao.itens.map((linha) => (
                  <button
                    type="button"
                    key={linha.code}
                    className={`lang-combo-item${linha.code === value ? " selected" : ""}`}
                    onClick={() => escolher(linha.code)}
                  >
                    <span>{rotuloIdioma(linha.code)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      {pronto && value && !simples && !porCodigo[value] && (
        <div className="lang-combo-warn">
          <Trans
            t={t}
            i18nKey="combo.noSourceCovers"
            values={{ code: value }}
            components={{ code: <code /> }}
          />
        </div>
      )}
    </div>
  );
}

// Fileira de chips de fonte, compartilhada pelos dois seletores.
//
// Uma fonte que não cobre o idioma atual aparece desabilitada com o motivo,
// em vez de ser aceita e não surtir efeito. Desmarcar tudo é permitido:
// com o toggle ligado e nenhuma fonte, só as stopwords personalizadas valem.
function ChipPicker({ lista, disponiveis, value, onChange, rotulos, descricoes, lang, inativo }) {
  const { t } = useTranslation("lang");
  const alternar = (fonte) => {
    const marcada = value.includes(fonte);
    // Reconstrói na ordem canônica: para lemas, essa ordem É a precedência.
    onChange(
      marcada
        ? value.filter((f) => f !== fonte)
        : lista.filter((f) => value.includes(f) || f === fonte)
    );
  };

  return (
    <div className="chips source-picker">
      {lista.map((fonte) => {
        const semIdioma = comoLista(lang).length === 0;
        const cobre = semIdioma || disponiveis.includes(fonte);
        const marcada = value.includes(fonte);
        const desabilitada = inativo || !cobre;
        const motivo = !cobre
          ? t("chips.doesNotCover", {
              source: rotulos[fonte] || fonte,
              languages: comoLista(lang).map(rotuloIdioma).join(", "),
            })
          : descricoes[fonte];
        return (
          <button
            type="button"
            key={fonte}
            className={`chip${marcada && cobre ? " selected" : ""}${desabilitada ? " chip--off" : ""}`}
            title={motivo}
            disabled={desabilitada}
            onClick={() => alternar(fonte)}
          >
            {rotulos[fonte] || fonte}
          </button>
        );
      })}
    </div>
  );
}

// Fontes de stopwords: as marcadas são UNIDAS para o idioma escolhido.
export function SourcePicker({ value, onChange, lang, disabled }) {
  const { t } = useTranslation("lang");
  const { porCodigo, fontes, pronto } = useLanguageIndex();
  return (
    <ChipPicker
      lista={fontes.length > 0 ? fontes : FONTES_FALLBACK}
      // Em corpus multilíngue a fonte vale se cobre PELO MENOS UM idioma —
      // quais ficam de fora é dito em texto, ao lado dos chips.
      disponiveis={[
        ...new Set(comoLista(lang).flatMap((lg) => porCodigo[lg]?.sources || [])),
      ]}
      value={value}
      onChange={onChange}
      rotulos={ROTULOS_FONTE}
      descricoes={descricoesFonte(t)}
      lang={lang}
      inativo={disabled || !pronto}
    />
  );
}

// Fontes de lematização: escolha ÚNICA, comportamento de rádio.
//
// Não há união nem precedência aqui. Unir dois dicionários de lema não
// significaria nada — eles discordariam sobre o mesmo token, e o
// desempate seria arbitrário. Quando a fonte escolhida não cobre o idioma
// também não há fallback silencioso: a lematização desliga e a Etapa 03
// diz qual fonte teria dicionário, para o usuário trocar sabendo.
//
// A fonte ``outro`` não entra aqui: ela é o próprio botão de dicionário
// logo abaixo, que serve de chip quando há arquivo enviado. Dois lugares
// para a mesma escolha — um chip riscado e um botão — era o que fazia a
// coluna parecer ter dois controles para uma decisão só.
export function LemmaSourcePicker({ value, onChange, lang, disabled }) {
  const { t } = useTranslation("lang");
  const { porCodigo, fontesLema, pronto } = useLanguageIndex();
  const base = fontesLema.length > 0 ? fontesLema : ["iramuteq", "simplemma", "outro"];
  const lista = base.filter((fonte) => fonte !== "outro");
  const idiomas = comoLista(lang);
  const embarcadas = new Set(idiomas.flatMap((lg) => porCodigo[lg]?.lemmaSources || []));

  return (
    <div className="chips source-picker">
      {lista.map((fonte) => {
        const cobre = idiomas.length === 0 || embarcadas.has(fonte);
        const inativa = disabled || !pronto || !cobre;
        const motivo = !cobre
          ? t("chips.noDictionaryFor", {
              source: ROTULOS_FONTE_LEMA[fonte],
              languages: idiomas.map(rotuloIdioma).join(", "),
            })
          : descricoesFonteLema(t)[fonte];
        return (
          <button
            type="button"
            key={fonte}
            className={`chip${value === fonte && cobre ? " selected" : ""}${inativa ? " chip--off" : ""}`}
            title={motivo}
            disabled={inativa}
            onClick={() => onChange(fonte)}
          >
            {ROTULOS_FONTE_LEMA[fonte] || fonte}
          </button>
        );
      })}
    </div>
  );
}

// Chips para escolher o idioma do Snowball quando o corpus NÃO TEM idioma
// definido — nem em Etapa 02, nem por coluna linguística.
//
// Ao contrário da lematização, o Snowball não depende de dicionário
// embarcado: é um algoritmo por regras fixas, só precisa saber QUAL idioma
// aplicar. Por isso a estemização pode funcionar sem idioma do corpus, desde
// que o usuário diga aqui qual usar — os ~15 idiomas que o Snowball cobre,
// vindos de ``GET /languages`` (``stem: true``), não uma lista hardcoded.
export function StemLanguagePicker({ value, onChange, disabled }) {
  const { t } = useTranslation("lang");
  return (
    <div style={{ marginTop: 6 }}>
      <LangCombo
        value={value || ""}
        onChange={onChange}
        disabled={disabled}
        somente={temStemmer}
        simples
        rotuloVazio={t("combo.chooseStemLanguage")}
      />
    </div>
  );
}

// Fora do componente para ser a mesma função a cada render: é dependência
// do ``useMemo`` que filtra a lista dentro do ``LangCombo``.
function temStemmer(linha) {
  return !!linha.stem;
}

// Nome atual da fonte de lemas. A dos dicionários do IRaMuTeQ chamava-se
// ``iatexto`` até a correção de crédito, e projeto salvo antes disso ainda
// guarda a chave antiga — sem traduzir, o seletor abriria sem nenhuma
// fonte marcada.
export function normalizarFonteLema(fonte) {
  return ALIAS_FONTE_LEMA[fonte] || fonte;
}

// Normaliza "um idioma ou uma lista" para lista — as duas telas passam ora
// um código só (monolíngue), ora o conjunto vindo da coluna linguística.
function comoLista(idiomas) {
  if (Array.isArray(idiomas)) return idiomas.filter(Boolean);
  return idiomas ? [idiomas] : [];
}

// A fonte de lemas escolhida cobre PELO MENOS UM idioma do corpus?
// O overlay do projeto conta como cobertura: um idioma sem dicionário
// embarcado passa a ser lematizável se o usuário escreveu entradas para ele,
// porque o overlay sozinho já é um dicionário. ``dictPorIdioma`` é o
// ``byLanguage`` de ``GET /lemma-dict``; a chave ``*`` é o dicionário plano
// dos projetos antigos, que vale para todos.
function temOverlay(lg, dictPorIdioma) {
  const porIdioma = dictPorIdioma || {};
  return !!(porIdioma[lg] || porIdioma["*"]);
}

export function fonteLemaCobre(fonte, idiomas, porCodigo, dictPorIdioma) {
  return comoLista(idiomas).some(
    (lg) => (porCodigo[lg]?.lemmaSources || []).includes(fonte) || temOverlay(lg, dictPorIdioma)
  );
}

// Idiomas do corpus que a fonte de lemas escolhida NÃO cobre. Em corpus
// multilíngue o normal é lematizar uns e outros não — a Etapa 03 precisa
// dizer quais, em vez de reduzir tudo a um sim/não.
export function idiomasSemLema(fonte, idiomas, porCodigo, dictPorIdioma) {
  return comoLista(idiomas).filter(
    (lg) => !(porCodigo[lg]?.lemmaSources || []).includes(fonte) && !temOverlay(lg, dictPorIdioma)
  );
}

// Idiomas do corpus que nenhuma das fontes de stopwords marcadas cobre.
export function idiomasSemStopwords(value, idiomas, porCodigo) {
  return comoLista(idiomas).filter(
    (lg) => !(value || []).some((f) => (porCodigo[lg]?.sources || []).includes(f))
  );
}

// Idiomas do corpus, unificando os dois modos de escolha.
//
// Monolíngue: o código escolhido na Etapa 02. Multilíngue (variável marcada
// como "linguística" na Etapa 01): os idiomas que a segmentação encontrou de
// fato na coluna. A Etapa 03 não tinha essa noção — olhava só
// ``stopwordsLang``, que fica vazio de propósito em multilíngue, e por isso
// anunciava "idioma indefinido" e desabilitava a lematização enquanto o
// backend aplicava as listas e os lematizadores de todos os idiomas.
export function useIdiomasDoCorpus(state, backend) {
  const multilingue = !!(state.metadata?.variables || []).find((v) => v.type === "linguística");
  const monoLang = (state.preproc?.stopwordsLang || "").trim();
  const [doCorpus, setDoCorpus] = useState(null);
  const jobId = backend?.project?.id;
  const segmentDone = (backend?.project?.backend?.completedStages || []).indexOf("segment") >= 0;

  useEffect(() => {
    if (!multilingue || !segmentDone || !jobId) {
      setDoCorpus(null);
      return undefined;
    }
    let cancelado = false;
    backend.api
      .getSegmentStats(jobId)
      .then((res) => !cancelado && setDoCorpus(res?.linguas_utilizadas || []))
      .catch(() => !cancelado && setDoCorpus(null));
    return () => {
      cancelado = true;
    };
  }, [multilingue, segmentDone, jobId]);

  return {
    idiomas: multilingue ? doCorpus || [] : monoLang ? [monoLang] : [],
    multilingue,
    // Em multilíngue os idiomas só são conhecidos depois da segmentação.
    aguardandoSegmentacao: multilingue && !doCorpus,
  };
}

// Envio/remoção do dicionário de lemas do projeto.
//
// Fica sempre visível, e não só quando a fonte "outro" está escolhida:
// é preciso enviar o arquivo ANTES de poder escolher essa fonte, então
// esconder o controle criaria um impasse.
//
// Com arquivo enviado, o botão vira o chip da fonte ``outro``: marcá-lo
// escolhe o dicionário do usuário como lematizador. Trocar o arquivo
// fica no "trocar" ao lado, para o clique no chip ter um só
// significado — selecionar. O rótulo não usa o nome do arquivo porque
// o ``GET`` do dicionário não o devolve: ao reabrir o projeto o chip
// mudaria de nome sozinho.
// Indicador discreto de que a fonte escolhida está customizada, com o
// gatilho do editor.
//
// O dicionário do projeto é um overlay: a fonte continua sendo a que está
// selecionada acima, e o que muda é só que algumas formas têm lema próprio —
// daí "customizado" ao lado, e não uma fonte da lista.
export function LemmaDictBadge({ dictUsuario, onEditar }) {
  const { t } = useTranslation("lang");
  const pares = dictUsuario?.entries || 0;
  // Selecionado quando há correções em vigor, como os botões das listas de
  // palavras do usuário. O rótulo nomeia o ESTADO, e não a ação: dizendo só
  // "editar", o botão aceso não se distinguia de um botão qualquer, e a
  // contagem — a única coisa que responde "mexi nisso?" — ficava escondida
  // na dica.
  return (
    <div style={{ marginTop: 6 }}>
      <button
        type="button"
        className={"chip" + (pares > 0 ? " selected" : "")}
        onClick={onEditar}
        title={t("badge.editTitle", { format: t("badge.dictFormat") })}
      >
        {pares > 0
          ? t("badge.corrections", { count: pares, formatted: pares.toLocaleString(localeUi()) })
          : t("badge.noCorrections")}
      </button>
    </div>
  );
}

// Divergências entre idiomas do corpus multilíngue.
//
// Formas que ocorrem em mais de um idioma e recebem TOKENS EFETIVOS
// diferentes neles — lema seguido de stem, não só lema. Por padrão ficam sem
// redução em idioma algum, que é o que mantém o mapper global coerente com o
// texto e a marcação inline funcionando; o modal da Etapa 03 permite unificar
// forma a forma.
//
// ``chave`` entra nas dependências porque a lista depende da configuração de
// redução: trocar a fonte de lemas ou ligar a stemização muda quais formas
// divergem e em que tokens. Sem ela a contagem na tela continuaria a da
// configuração anterior.
export function useLemmaTies(backend, ativo, chave = "") {
  const jobId = backend?.project?.id;
  const segmentDone = (backend?.project?.backend?.completedStages || []).indexOf("segment") >= 0;
  const [empates, setEmpates] = useState(null);

  useEffect(() => {
    if (!ativo || !jobId || !segmentDone) {
      setEmpates(null);
      return undefined;
    }
    let cancelado = false;
    // Enquanto a resposta não chega, o número na tela é o da configuração
    // ANTERIOR. Marcar como ``carregando`` em vez de zerar evita o chip
    // sumir e voltar a cada toggle, e permite a Etapa 03 dizer que aquele
    // número ainda não é o desta configuração.
    setEmpates((atual) =>
      atual
        ? { ...atual, carregando: true }
        : { ready: false, total: 0, ties: [], carregando: true }
    );
    // O endpoint relê ``session.state``, e o PATCH da tela é debounced: sem
    // este flush a resposta é a da configuração anterior.
    Promise.resolve(backend.syncState ? backend.syncState() : null)
      .catch(() => null)
      .then(() => (cancelado ? null : backend.api.getLemmaTies(jobId)))
      .then((res) => !cancelado && res && setEmpates({ ...res, carregando: false }))
      .catch(() => !cancelado && setEmpates(null));
    return () => {
      cancelado = true;
    };
  }, [ativo, jobId, segmentDone, chave]);

  return empates;
}

// Dicionário de lemas do usuário para o projeto aberto.
//
// É por projeto, não por app: o vocabulário que justifica um dicionário
// próprio costuma ser do corpus específico. Por isso não vai para o
// ``localStorage`` nem para o state do wizard — o arquivo vive na pasta do
// projeto e o backend resolve o caminho sozinho.
export function useLemmaDict(backend) {
  const jobId = backend?.project?.id;
  const [dictUsuario, setDictUsuario] = useState(null);
  // Contador de escritas. A contagem de entradas não serve como sinal de
  // mudança: corrigir o token de uma forma já listada mantém o total
  // idêntico, e quem depende do dicionário (a lista de divergências) nunca
  // recalculava. É o revisor que diz "mudou", não o tamanho.
  const [revisaoDict, setRevisaoDict] = useState(0);

  useEffect(() => {
    if (!jobId) {
      setDictUsuario(null);
      return undefined;
    }
    let cancelado = false;
    backend.api
      .getLemmaDict(jobId)
      .then((res) => !cancelado && setDictUsuario(res))
      .catch(() => !cancelado && setDictUsuario(null));
    return () => {
      cancelado = true;
    };
  }, [jobId]);

  // O editor grava por diff e o backend devolve o estado novo; quem chama
  // repassa para cá, em vez de o hook refazer o GET. É o que mantém a
  // contagem da Etapa 03 e a lista de divergências em dia sem uma ida extra
  // ao servidor a cada tecla.
  const atualizarDict = (estado) => {
    setDictUsuario(estado);
    setRevisaoDict((n) => n + 1);
  };

  return { dictUsuario, revisaoDict, atualizarDict };
}

// Fontes marcadas que de fato têm lista para o idioma. A UI usa isto para
// avisar quando a seleção do usuário ficou sem efeito depois de trocar o
// idioma — o backend ignora fonte sem cobertura em silêncio.
export function fontesEfetivas(value, idiomas, porCodigo) {
  const lista = comoLista(idiomas);
  if (lista.length === 0) return [];
  return (value || []).filter((f) =>
    lista.some((lg) => (porCodigo[lg]?.sources || []).includes(f))
  );
}
