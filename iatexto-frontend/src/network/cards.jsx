// cards.jsx — cartões de nó e de aresta das três redes vis.js.
//
// Um NodeCard e um EdgeCard servem às três redes. Cada rede monta um
// "modelo de card" com o que o seu backend devolve, e o cartão desenha
// só as seções presentes: identidade e ligações em todas, palavras χ²
// na rede de tópicos, comunidade e tópicos de pertença na do corpus,
// vocabulário característico na do tópico.
//
// Os símbolos n/N/f/F opõem o recorte do tópico ao corpus, então a caixa
// é semântica e nunca pode passar por text-transform, que apagaria a
// distinção que carregam. A base também importa: tudo que é estatística
// do modelo de tópicos conta apenas os documentos retidos na análise
// (sem outliers); só a rede global de palavras usa o corpus inteiro,
// porque lá os textos outliers são visitáveis.

import React from "react";
import { useTranslation } from "react-i18next";

import i18n, { decimal, localeUi, percentual } from "../i18n/index.js";
import { useMetadataLabel } from "../metadata_mask.jsx";
import { useVocabularyLabel } from "../vocabulary_mask.jsx";
import { TOPIC_PALETTE, indiceDeTopicos, mapaDeCoresDeTopico, numeroDeExibicao, rotuloOutlier } from "../topicos.js";
import { numeroDaComunidade } from "./communities.js";
import { esquecerNuvensDosNos } from "./node_cloud.js";

// Tradução de reserva para o que é montado FORA do render React — os
// modelos e os tooltips DOM que as três redes chamam imperativamente. Os
// componentes passam o ``t`` do hook; sem ele, vale o i18n do módulo.
const tt = (chave, opcoes) => i18n.t(`netui:${chave}`, opcoes);
// O mesmo contrato de ``nomeDeTopico`` (número 1-based de exibição; os não
// classificados por nome), mas com o "Tópico N" passando pelo i18n.
const nomeDeTopicoTraduzido = (n, t = tt) => {
  const numero = numeroDeExibicao(n);
  return numero == null ? rotuloOutlier() : t("cards.topicN", { n: numero });
};
// Chave de tradução do significado de cada símbolo estatístico.
const SYM_KEY = {
  n: "sym.n",
  N: "sym.nUpper",
  f: "sym.f",
  F: "sym.fUpper",
  "n%": "sym.nPct",
  "f%": "sym.fPct",
  "N-TF-IDF": "sym.ntfidf",
  "N-Simi": "sym.nsimi",
  "χ²": "sym.chi2",
};
const SYM_STYLE = { textTransform: "none", letterSpacing: 0 };
const SYM_CSS = "text-transform:none;letter-spacing:0";
// Cada medida em duas versões: o bruto diz "central quanto" e é o único
// comparável entre redes; o escalado diz "quão perto do mais central
// desta rede". Grau conta parceiros, força soma os pesos das ligações, e
// grau-força interpola as duas (Opsahl et al., 2010).
// O segundo elemento é a CHAVE de tradução do nome, não o nome: o par é
// consumido também pelo painel de filtros, que traduz na hora de exibir.
const CENTRALITIES = [
  ["centrality_degree", "centrality.degree"],
  ["centrality_strength", "centrality.strength"],
  ["centrality_opsahl", "centrality.opsahl"],
  ["centrality_closeness", "centrality.closeness"],
  ["centrality_betweenness", "centrality.betweenness"],
  ["centrality_eigenvector", "centrality.eigenvector"],
];
const CENTRALITY_BASE_HINT = {
  completo: "centrality.baseFull",
  desenhado: "centrality.baseDrawn",
};
const EDGE_KIND_KEY = {
  "topic-topic": "edgeKind.topicTopic",
  "topic-word": "edgeKind.topicWord",
  "topic-metadata": "edgeKind.topicMetadata",
  npmi: "edgeKind.npmi",
  coocorrencia: "edgeKind.cooccurrence",
  semantica: "edgeKind.semantic",
  jaccard: "edgeKind.jaccard",
};
// Chaves de tradução dos hints de escala das ligações — resolvidas por
// ``tt`` no instante do uso (mesmo padrão dos tooltips DOM).
const EDGE_SCALE_KEY = {
  similaridade: "edgeScale.similarity",
  chi2Metadado: "edgeScale.chi2Metadata",
  chi2Palavra: "edgeScale.chi2Word",
};

// O que o clique numa ligação abre, por tipo; as redes de palavras abrem
// os documentos com os dois termos.
const EDGE_TEXTS_KEY = {
  "topic-topic": "cards.topicComparison",
  "topic-word": "cards.topicDocsWithWord",
  "topic-metadata": "cards.topicDocsWithCategory",
};

const fmt3 = (v) => (typeof v === "number" ? decimal(v, 3) : "·");
const fmt2 = (v) => decimal(v, 2);

// Fundo do balão de uma ligação sem cor própria (entre comunidades).
const COR_DO_BALAO_NEUTRO = "#92878b";

// Escapa texto vindo do corpus antes de entrar no innerHTML dos tooltips
function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

// Símbolo estatístico em serifa itálica — a caixa é o dado, não estilo
function Sym({ children, meaning }) {
  const { t } = useTranslation("netui");
  const chave = SYM_KEY[children];
  return <span style={SYM_STYLE} title={meaning || (chave ? t(chave) : undefined)}>{children}</span>;
}

// Mesmo símbolo em HTML, para os tooltips DOM que o vis.js renderiza
function symHtml(s, meaning) {
  const hint = meaning || (SYM_KEY[s] ? tt(SYM_KEY[s]) : null);
  return `<span style="${SYM_CSS}"${hint ? ` title="${esc(hint)}"` : ""}>${esc(s)}</span>`;
}

// Converte topic_connections em entradas com rótulo e cor do tópico
function topicEntries(ns, availableTopics, topicColorMap, t = tt) {
  if (!ns?.length) return null;
  const list = availableTopics || [];
  const cores = topicColorMap || mapaDeCoresDeTopico(list);
  return ns.map((n) => ({
    n,
    label: list.find((tp) => tp.n === n)?.label || nomeDeTopicoTraduzido(n, t),
    color: cores[n] || TOPIC_PALETTE[0],
  }));
}

// Só devolve o bloco de centralidades quando o nó de fato as traz
function centralitiesOf(node) {
  return CENTRALITIES.some(([k]) => typeof node?.[k] === "number") ? node : null;
}

// Comunidade de pertença numa linha só — "3 - crime e violência". O número
// casa com a coluna ``comunidade`` dos arquivos exportados e o nome é o
// rótulo corrente, que o usuário renomeia em tela sem remontar a rede.
//
// ``semId`` é o caso da rede do corpus colorida por tópico de pertença: ali
// a "comunidade" é o tópico, o rótulo dele já começa pelo próprio número, e
// repeti-lo diria duas vezes a mesma coisa. Sem nome não sobra nada que se
// leia, e o bloco não aparece.
function communityOf(id, { label, nomes, semId } = {}, t = tt) {
  if (id == null) return null;
  const nome = nomes?.[id];
  const titulo = label || t("cards.community");
  if (semId) return nome ? { label: titulo, value: nome } : null;
  const numero = numeroDaComunidade(id);
  return { label: titulo, value: nome ? `${numero} - ${nome}` : String(numero) };
}

// Modelo de card de um nó da rede de tópicos enriquecida
function enrichedNodeModel(node, { availableTopics, topicColorMap, centralityBase, comunidade, rotularMeta, rotularTermo, t = tt } = {}) {
  const color = node._color || "#5a7a8c";
  if (node.kind === "topic") {
    // O título sai do índice de tópicos, e não de ``node.label``: o rótulo
    // que veio com a rede foi montado quando ela foi construída, e o card
    // tem de mostrar o nome corrente do tópico.
    const rotuloCorrente = indiceDeTopicos(availableTopics).rotulo(node.topic_n);
    return {
      color,
      kindLabel: node.topic_n != null ? nomeDeTopicoTraduzido(node.topic_n, t) : t("cards.topic"),
      title: node.topic_n != null ? rotuloCorrente : node.label,
      counts: [{ sym: "N", value: node.count, hint: t("cards.docsHint"), meaning: t("cards.docsInTopicMeaning") }],
      centralities: centralitiesOf(node),
      centralityBase,
      community: communityOf(node.community, comunidade, t),
      topicN: node.topic_n,
      words: node.top_words,
      wordsTfidf: new Set(node.words_tfidf || []),
      wordsSimi: new Set(node.words_simi || []),
      wordsChi2: new Set(node.words_chi2 || []),
      metadata: (node.top_metadata || []).map((m) => (rotularMeta ? rotularMeta(m) : m)),
      textsLabel: t("cards.representativeTexts"),
    };
  }
  if (node.kind === "word") {
    return {
      color,
      kindLabel: t("cards.characteristicWord"),
      // Mesma regra do metadado abaixo: o título passa pela máscara e
      // ``node.label`` continua canônico, que é o que abre o modal de
      // textos da palavra.
      title: rotularTermo ? rotularTermo(node.label) : node.label,
      counts: [
        { sym: "N", value: node.count, hint: t("cards.docsHint") },
        ...(node.f_count != null ? [{ sym: "F", value: node.f_count, hint: t("cards.occurrencesHint") }] : []),
      ],
      topics: topicEntries(node.topic_connections, availableTopics, topicColorMap, t),
      topicsLabel: t("cards.associatedTopicsChi2"),
      textsLabel: t("cards.textsWithWord"),
    };
  }
  return {
    color,
    kindLabel: t("cards.metadataVariable"),
    // O título passa pela máscara de metadado; ``node.label`` continua
    // canônico e é ele que abre o modal de textos da modalidade.
    title: `*${rotularMeta ? rotularMeta(node.label) : node.label}`,
    counts: [{ sym: "N", value: node.count, hint: t("cards.docsHint"), meaning: t("cards.docsWithCategoryMeaning") }],
    topics: topicEntries(node.topic_connections, availableTopics, topicColorMap, t),
    topicsLabel: t("cards.associatedTopicsChi2"),
    textsLabel: t("cards.textsWithCategory"),
  };
}

// Modelo de card de um nó das redes de palavras (corpus ou tópico)
// ``semTextos``: no viewer exportado (rede de palavras do corpus), uma
// palavra sem ``topic_connections`` não tem para onde abrir o modal de
// textos (ver ``openWordTexts`` em ``words_corpus.jsx``) — sem isso o
// hover ainda prometeria os textos, e o clique abriria o card.
function wordNodeModel(node, { scope = "corpus", color, vocabRow, availableTopics, topicColorMap, comunidade, centralityBase, semTextos = false, rotularTermo, t = tt } = {}) {
  const isTopic = scope === "topic";
  const marks = vocabRow || {};
  return {
    color: color || "#5a7a8c",
    kindLabel: isTopic ? t("cards.topicWord") : t("cards.corpusWord"),
    // Só o título passa pela máscara. ``node.word`` continua canônico: é
    // ele que abre o modal de textos e que casa com a linha do vocabulário.
    title: rotularTermo ? rotularTermo(node.word) : node.word,
    titleStyle: vocabRow
      ? {
          fontWeight: marks.chi2 != null ? 700 : 500,
          fontStyle: marks.w_simi != null ? "italic" : "normal",
          textDecoration: marks.w_tfidf != null ? "underline" : "none",
        }
      : null,
    counts: [{
      sym: isTopic ? "n" : "N",
      value: node.count,
      hint: t("cards.docsHint"),
      meaning: isTopic ? undefined : t("sym.corpusN"),
    }],
    sig: vocabRow?.sig || null,
    vocab: vocabRow || null,
    centralities: centralitiesOf(node),
    centralityBase,
    community: communityOf(node.community, comunidade, t),
    topics: isTopic ? null : topicEntries(node.topic_connections, availableTopics, topicColorMap, t),
    topicsLabel: t("cards.belongingTopics"),
    textsLabel: semTextos ? null : t("cards.textsWithWord"),
  };
}

// Número no separador do idioma, com ``casas`` decimais fixas.
function num(v, casas = 2) {
  return Number(v).toLocaleString(localeUi(), { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

// Valor de uma ligação tópico↔tópico ou tópico↔metadado. Entre tópicos,
// só a similaridade bruta, em toda ligação (ponte ou não): a fração do
// maior serve só à espessura. No tópico↔metadado, "bruto | escalado",
// como as centralidades: o χ² bruto não tem teto e o escalado (÷ maior da
// rede, 0–1) dá a leitura relativa. O comparativo de tópicos
// (``TopicPairModal``) usa o mesmo.
function edgeValue(edge) {
  if (edge?.weight_raw == null || edge?.weight_scaled == null) return { label: edge?.label || "·", scale: null };
  if (edge.kind === "topic-topic") return { label: `Sim = ${num(edge.weight_raw, 3)}`, scale: null };
  return {
    label: `χ² = ${num(edge.weight_raw, 2)} | ${num(edge.weight_scaled)}`,
    scale: tt(EDGE_SCALE_KEY.chi2Metadado),
  };
}

// Escore da ligação tópico↔termo: a média das três lentes divididas pelo
// maior do tópico. Só ela tem escore; entre tópicos e com variável o
// número é a própria medida.
function escoreDaLigacao(edge, tipo) {
  if (tipo !== "topic-word" || edge?.weight == null) return null;
  return tt("edgeScore", { valor: num(edge.weight) });
}

// Linha única do balão de hover: o escore no tópico↔termo, a similaridade
// bruta entre tópicos e o χ² bruto com variável.
function resumoDaLigacao(edge, tipo) {
  if (tipo === "topic-word") return escoreDaLigacao(edge, tipo);
  if (edge?.weight_raw == null) return null;
  if (tipo === "topic-topic") return `Sim = ${num(edge.weight_raw, 3)}`;
  if (tipo === "topic-metadata") return `χ² = ${num(edge.weight_raw, 2)}`;
  return null;
}

// Escores do tópico↔termo, um por linha, e as notas de escala: cada lente
// com o valor que entrou na média (dividido pelo maior do tópico), ao lado
// do bruto quando há um. O N-TF-IDF já nasce dividido. Pacote antigo, sem
// os campos, cai nas linhas do rótulo montado no backend.
function linhasDoTopicoTermo(edge) {
  if (edge.tfidf === undefined) {
    return { linhas: String(edge.label || "").split("\n").filter(Boolean), notas: [tt(EDGE_SCALE_KEY.chi2Palavra)] };
  }
  const linhas = [];
  if (edge.tfidf != null) linhas.push(`N-TF-IDF = ${num(edge.tfidf)}`);
  if (edge.simi != null) {
    linhas.push(edge.simi_scaled != null ? `N-Simi = ${num(edge.simi)} | ${num(edge.simi_scaled)}` : `N-Simi = ${num(edge.simi)}`);
  }
  if (edge.chi2 != null) linhas.push(`χ² = ${num(edge.chi2)} | ${num(edge.chi2_scaled)}`);
  return {
    linhas,
    notas: [tt("edgeNote.normalizedInTopic"), tt(EDGE_SCALE_KEY.chi2Palavra), tt("edgeNote.scoreMean")],
  };
}

// Medida que dá nome a cada rede de palavras, e o valor dela na ligação.
const MEDIDA_DA_REDE = {
  npmi: { nome: "NPMI", de: (e) => e.npmi ?? e.weight, casas: 2 },
  coocorrencia: { nome: "N", de: (e) => e.n_docs ?? e.weight, casas: 0 },
  semantica: { nome: "Sim", de: (e) => e.simi ?? e.weight, casas: 2 },
  jaccard: { nome: "Jacc", de: (e) => e.jaccard ?? e.weight, casas: 2 },
};

// As quatro medidas do par numa rede de palavras. A da rede vai no título
// do hover e, no card, em negrito entre as quatro linhas, sempre na mesma
// ordem; medida ausente (pacote antigo) aparece como "·". ``janela`` é a
// janela de contexto da rede, em que a coocorrência, o NPMI e o Jaccard
// são contados.
function medidasDoParDeTermos(edge, tipo, janela) {
  const daRede = MEDIDA_DA_REDE[tipo];
  const valores = { coocorrencia: edge.n_docs, npmi: edge.npmi, jaccard: edge.jaccard, semantica: edge.simi };
  valores[tipo] = daRede.de(edge);
  const linhas = ["coocorrencia", "npmi", "jaccard", "semantica"].map((chave) => {
    const m = MEDIDA_DA_REDE[chave];
    const valor = valores[chave] != null ? num(valores[chave], m.casas) : "·";
    return { texto: `${m.nome} = ${valor}`, forte: chave === tipo };
  });
  const notas = [];
  if (tipo === "semantica" || edge.simi != null) notas.push(tt("edgeNote.simScaled"));
  if (janela) notas.push(tt("edgeNote.window", { k: janela }));
  return {
    medida: daRede ? `${daRede.nome} = ${num(daRede.de(edge), daRede.casas)}` : null,
    linhas,
    notas,
  };
}

// Um lado do par: o termo ou a categoria como estão na tela, ou "tópico N".
function ladoDoPar(rotulo, topicN, cor) {
  return {
    texto: topicN != null ? tt("modals.topicInPair", { n: numeroDeExibicao(topicN) }) : rotulo,
    cor: cor || "var(--ink-2)",
    topico: topicN != null,
  };
}

// Modelo de hover e card de uma ligação, comum às três redes. O título é
// o par ("educ ↔ tópico 37", o tópico sempre à direita) e, quando há n,
// quanto do termo ou da categoria o tópico concentrou: ``n/N · %``, com N =
// documentos classificados com o termo (``totalN``, a contagem do nó). Nas
// redes de palavras o título leva a medida da rede. O hover fica nisso e
// no escore; o card soma cada métrica numa linha e as notas de escala.
function edgeModel(edge, opts = {}) {
  const { from, to, fromColor, toColor, fromTopic = null, toTopic = null, totalN = null, kind, janela = null, semTextos = false, t = tt } = opts;
  const tipo = edge?.kind || kind;
  let a = ladoDoPar(from, fromTopic, fromColor);
  let b = ladoDoPar(to, toTopic, toColor);
  if (a.topico && !b.topico) [a, b] = [b, a];

  const daRedeDePalavras = MEDIDA_DA_REDE[tipo] != null;
  const proporcao = !daRedeDePalavras && edge?.n_docs != null && totalN
    ? { parte: edge.n_docs, total: totalN } : null;
  let corpo = { linhas: [], notas: [] };
  let medida = null;
  if (tipo === "topic-word") corpo = linhasDoTopicoTermo(edge);
  else if (tipo === "topic-topic" || tipo === "topic-metadata") {
    const { label, scale } = edgeValue(edge);
    corpo = { linhas: [label], notas: scale ? [scale] : [] };
  } else if (daRedeDePalavras) ({ medida, ...corpo } = medidasDoParDeTermos(edge, tipo, janela));
  else corpo = { linhas: [edge?.label || "·"], notas: [] };

  if (edge?.bridge) corpo = { ...corpo, notas: [...corpo.notas, tt("edgeNote.bridge")] };
  const sig = edge?.sig || null;
  if (sig) {
    const i = corpo.linhas.findIndex((l) => l.startsWith("χ²"));
    if (i >= 0) corpo.linhas[i] = { texto: corpo.linhas[i], sig };
  }
  const chaveDoTipo = EDGE_KIND_KEY[tipo];
  return {
    a,
    b,
    proporcao,
    medida,
    escore: daRedeDePalavras ? null : escoreDaLigacao(edge, tipo),
    resumo: daRedeDePalavras ? null : resumoDaLigacao(edge, tipo),
    linhas: corpo.linhas,
    notas: corpo.notas,
    common: edge?.common || null,
    kindLabel: chaveDoTipo ? t(chaveDoTipo) : t("edgeKind.fallback"),
    textsLabel: semTextos ? null : t(EDGE_TEXTS_KEY[tipo] ?? "modals.textsWithBothTerms"),
  };
}

// Rótulo em caixa alta com o χ² preservado — o uppercase do CSS o
// converteria em Χ² (chi maiúsculo), que é outro símbolo
function CapsLabel({ text }) {
  return (
    <>
      {String(text).split("χ²").map((part, i) => (
        <React.Fragment key={i}>{i > 0 && <Sym>χ²</Sym>}{part}</React.Fragment>
      ))}
    </>
  );
}

// Mesma proteção do χ² nos rótulos em caixa alta dos tooltips
function capsHtml(text) {
  return String(text).split("χ²").map(esc).join(symHtml("χ²"));
}

// Cabeçalho de seção — caixa alta, por isso nunca envolve símbolos
function SectionHead({ children }) {
  return <div className="net-card__sec"><CapsLabel text={children} /></div>;
}

// Linha de contagens do cabeçalho — "n = 120 documentos · F = 431"
function CountLine({ counts, sig }) {
  return (
    <div className="net-card__counts">
      {counts.map((c, i) => (
        <span key={c.sym}>
          {i > 0 && <span className="net-card__sep">·</span>}
          <Sym meaning={c.meaning}>{c.sym}</Sym> = {c.value}
          {c.hint && <span className="net-card__unit"> {c.hint}</span>}
        </span>
      ))}
      {sig && <span className="net-card__sig">{sig}</span>}
    </div>
  );
}

// Grade n/N/f/F do vocabulário característico, com os pesos abaixo
function VocabSection({ vocab, color }) {
  const { t } = useTranslation("netui");
  const cell = (sym) => (
    <div className="net-card__gridhead"><Sym>{sym}</Sym></div>
  );
  return (
    <div className="net-card__block" style={{ borderColor: `${color}40` }}>
      <SectionHead>{t("cards.characteristicVocabulary")}</SectionHead>
      <div className="net-card__grid">
        {cell("f")}{cell("F")}{cell("f%")}
        <div>{vocab.f}</div><div>{vocab.F}</div><div>{percentual(vocab.f, vocab.F)}%</div>
        {cell("n")}{cell("N")}{cell("n%")}
        <div>{vocab.n}</div><div>{vocab.N}</div><div>{percentual(vocab.n, vocab.N)}%</div>
      </div>
      <div className="net-card__kvs">
        <span><Sym>N-TF-IDF</Sym></span><span>{fmt2(vocab.w_tfidf)}</span>
        <span><Sym>N-Simi</Sym></span><span>{fmt2(vocab.w_simi)}</span>
        <span><Sym>χ²</Sym></span><span>{fmt2(vocab.chi2)}</span>
      </div>
      {vocab.ocorrencias && (
        <div className="net-card__forms">
          <span className="net-card__unit">{t("cards.forms")}</span>{vocab.ocorrencias}
        </div>
      )}
    </div>
  );
}

// Marcação de uma palavra característica pelos métodos que a selecionam —
// mesma convenção dos textos representativos, para não haver dois códigos
// tipográficos concorrentes no app.
function markStyle(word, model) {
  return {
    fontWeight: model.wordsChi2?.has(word) ? 700 : 400,
    fontStyle: model.wordsSimi?.has(word) ? "italic" : "normal",
    textDecoration: model.wordsTfidf?.has(word) ? "underline" : "none",
  };
}

// Lista única de palavras características, marcada por método, com a
// nuvem do tópico abaixo quando houver. A nuvem não mostra a marcação
// dos três métodos, por isso a lista não sai.
function WordsSection({ model, color }) {
  const { t } = useTranslation("netui");
  return (
    <div className="net-card__block" style={{ borderColor: `${color}40` }}>
      <SectionHead>{t("cards.characteristicWords")}</SectionHead>
      <div className="net-card__words">
        {model.words.map((w, i) => (
          <span key={w}>
            {i > 0 && ", "}
            <span style={markStyle(w, model)}>{w}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// Variáveis de metadado associadas ao tópico por χ², a mesma lista do hover.
function MetadataSection({ metadata, color }) {
  const { t } = useTranslation("netui");
  return (
    <div className="net-card__block" style={{ borderColor: `${color}40` }}>
      <SectionHead>{t("cards.associatedVariables")}</SectionHead>
      <div className="net-card__words">{metadata.join(", ")}</div>
    </div>
  );
}

// Esquece as nuvens guardadas dos nós da rede. A chave é o número do
// tópico, e o número deixa de nomear o mesmo tópico a cada modelo novo e a
// cada fusão, exclusão ou redução de outliers da Etapa 07.
function esquecerNuvensDeTopico() {
  esquecerNuvensDosNos();
}

// Centralidades na mesma ordem nas três redes, em "bruto | 0–1"
function CentralitySection({ node, color, base }) {
  const { t } = useTranslation("netui");
  return (
    <div className="net-card__block" style={{ borderColor: `${color}40` }}>
      <SectionHead>{t("centrality.section")}</SectionHead>
      <div className="net-card__kvs">
        {CENTRALITIES.map(([key, labelKey]) => (
          <React.Fragment key={key}>
            <span>{t(labelKey)}</span>
            <span>{fmt3(node[`${key}_raw`])} | {fmt3(node[key])}</span>
          </React.Fragment>
        ))}
      </div>
      <div className="net-card__note">
        {t(CENTRALITY_BASE_HINT[base] ?? CENTRALITY_BASE_HINT.completo)}
      </div>
    </div>
  );
}

// Tópicos aos quais o nó pertence — cada um abre os textos da palavra
// na aba daquele tópico, e não o detalhe do tópico
function TopicSection({ topics, label, color, onTopicTexts }) {
  const { t } = useTranslation("netui");
  return (
    <div className="net-card__block" style={{ borderColor: `${color}40` }}>
      <SectionHead>{label}</SectionHead>
      <div className="net-card__topics">
        {topics.map((tp, i) => (
          <div
            key={tp.n}
            className={onTopicTexts ? "net-card__topic is-clickable" : "net-card__topic"}
            style={{ color: tp.color }}
            onClick={onTopicTexts ? () => onTopicTexts(tp.n, i) : undefined}
            title={onTopicTexts ? t("cards.topicTextsWithWord") : undefined}
          >
            {tp.label}
          </div>
        ))}
      </div>
    </div>
  );
}

// Card de nó — moldura comum; desenha só as seções que o modelo trouxe
function NodeCard({ model, onClose, onTopicTexts, onOpenTexts, onOpenDetail }) {
  const { t } = useTranslation("netui");
  const { color } = model;
  return (
    <div className="net-card" style={{ borderColor: color }}>
      <div className="net-card__head">
        <div style={{ minWidth: 0 }}>
          {model.kindLabel && (
            onOpenDetail
              ? <button type="button" className="net-card__kind is-clickable" onClick={onOpenDetail} title={t("cards.openTopicDetail")}>
                  <CapsLabel text={model.kindLabel} />
                </button>
              : <div className="net-card__kind"><CapsLabel text={model.kindLabel} /></div>
          )}
          {onOpenTexts && model.textsLabel ? (
            <button
              type="button"
              className="net-card__title is-clickable"
              style={{ color, ...(model.titleStyle || {}) }}
              onClick={() => onOpenTexts()}
              title={t("cards.textsLinkTitle", { label: model.textsLabel })}
            >
              {model.title}
            </button>
          ) : (
            <div className="net-card__title" style={{ color, ...(model.titleStyle || {}) }}>{model.title}</div>
          )}
          {model.counts?.length > 0 && <CountLine counts={model.counts} sig={model.sig} />}
        </div>
        <button className="net-card__close" onClick={onClose} aria-label={t("common:actions.close")}>×</button>
      </div>
      {model.vocab && <VocabSection vocab={model.vocab} color={color} />}
      {model.topics && (
        <TopicSection topics={model.topics} label={model.topicsLabel} color={color} onTopicTexts={onTopicTexts} />
      )}
      {model.words?.length > 0 && <WordsSection model={model} color={color} />}
      {model.metadata?.length > 0 && <MetadataSection metadata={model.metadata} color={color} />}
      {model.community && (
        <div className="net-card__block" style={{ borderColor: `${color}40` }}>
          <SectionHead>{model.community.label}</SectionHead>
          <div className="net-card__words">{model.community.value}</div>
        </div>
      )}
      {model.centralities && (
        <CentralitySection node={model.centralities} color={color} base={model.centralityBase} />
      )}
    </div>
  );
}

// Título de uma ligação no card, numa linha: o par, com ``n/N · %`` (n e
// % em negrito) quando há. Se não couber, o par é que encolhe com
// reticências; os números ficam inteiros. A medida da rede de palavras
// não entra aqui: ela está em negrito nas linhas logo abaixo. Os dois
// lados levam a cor do nó.
function TituloDoPar({ model }) {
  return (
    <span className="net-card__par-linha">
      <span className="net-card__par-nomes">
        <span style={{ color: model.a.cor }}>{model.a.texto}</span>
        <span className="net-card__unit"> ↔ </span>
        <span style={{ color: model.b.cor }}>{model.b.texto}</span>
      </span>
      {model.proporcao && (
        <span className="net-card__par-numeros">
          &nbsp;· <b>{model.proporcao.parte.toLocaleString(localeUi())}</b>/{model.proporcao.total.toLocaleString(localeUi())} · <b>{percentual(model.proporcao.parte, model.proporcao.total)}%</b>
        </span>
      )}
    </span>
  );
}

// Card de aresta: o par como título (clicável para os textos da ligação,
// quando há), o escore e cada métrica numa linha, e as notas de escala.
// Tópico↔tópico abre o comparativo, e não textos: cada documento pertence
// a um tópico só.
function EdgeCard({ model, onClose, onOpenTexts }) {
  const { t } = useTranslation("netui");
  return (
    <div className="net-card net-card--edge">
      <div className="net-card__head">
        <div style={{ minWidth: 0 }}>
          <div className="net-card__kind"><CapsLabel text={model.kindLabel} /></div>
          {onOpenTexts ? (
            <button type="button" className="net-card__title net-card__title--par is-clickable" onClick={() => onOpenTexts()} title={t("cards.seeMoreEdge")}>
              <TituloDoPar model={model} />
            </button>
          ) : (
            <div className="net-card__title net-card__title--par"><TituloDoPar model={model} /></div>
          )}
        </div>
        <button className="net-card__close" onClick={onClose} aria-label={t("common:actions.close")}>×</button>
      </div>
      {(model.escore || model.linhas.length > 0) && (
        <div className="net-card__block net-card__metricas">
          {model.escore && <div>{model.escore}</div>}
          {model.linhas.map((linha) => (typeof linha === "string"
            ? <div key={linha}>{linha}</div>
            : (
              <div key={linha.texto}>
                {linha.forte ? <b>{linha.texto}</b> : linha.texto}
                {linha.sig && <span className="net-card__sig" title={t("cards.sigHint")}> {linha.sig}</span>}
              </div>
            )))}
        </div>
      )}
      {model.common?.length > 0 && (
        <div className="net-card__block">
          <SectionHead>{t("modals.wordsInCommon", { n: model.common.length })}</SectionHead>
          <div className="net-card__words">{model.common.join(", ")}</div>
        </div>
      )}
      {model.notas.map((nota) => <div key={nota} className="net-card__hint">{nota}</div>)}
    </div>
  );
}

// Painel de nó da rede de tópicos — duplo clique num nó
function EnrichedNodeInfoPanel({ node, availableTopics, topicColorMap, centralityBase, comunidade, onClose, onTopicTexts, onOpenTexts, onOpenDetail }) {
  const { t } = useTranslation("netui");
  const rotularMeta = useMetadataLabel();
  const rotularTermo = useVocabularyLabel();
  return (
    <NodeCard
      model={enrichedNodeModel(node, { availableTopics, topicColorMap, centralityBase, comunidade, rotularMeta, rotularTermo, t })}
      onClose={onClose}
      onTopicTexts={onTopicTexts}
      onOpenTexts={onOpenTexts}
      onOpenDetail={node.kind === "topic" ? onOpenDetail : null}
    />
  );
}

// Painel de nó das redes de palavras — duplo clique num nó
function NodeInfoPanel({ node, topicColor, scope, vocabRow, availableTopics, topicColorMap, comunidade, centralityBase, onClose, onTopicTexts, onOpenTexts }) {
  const { t } = useTranslation("netui");
  const rotularTermo = useVocabularyLabel();
  return (
    <NodeCard
      model={wordNodeModel(node, { scope, color: topicColor, vocabRow, availableTopics, topicColorMap, comunidade, centralityBase, rotularTermo, t })}
      onClose={onClose}
      onTopicTexts={onTopicTexts}
      onOpenTexts={onOpenTexts}
    />
  );
}

// Painel de aresta — duplo clique numa ligação, nas três redes
// ``par`` são as opções do par em ``edgeModel`` (lados, tópicos, N, janela).
function EdgeInfoPanel({ edge, par, kind, onClose, onOpenTexts }) {
  const { t } = useTranslation("netui");
  return (
    <EdgeCard
      model={edgeModel(edge, { ...par, kind, t })}
      onClose={onClose}
      onOpenTexts={onOpenTexts}
    />
  );
}

// Monta o tooltip DOM que o vis.js posiciona, com o fundo da cor do nó
function tipElement(color, html) {
  const el = document.createElement("div");
  el.className = "net-tip";
  el.style.background = color;
  el.innerHTML = html;
  return el;
}

// Linha de contagens do tooltip, no mesmo formato do card
function tipCounts(counts, sig) {
  const parts = counts.map((c) => `${symHtml(c.sym, c.meaning)} = ${esc(c.value)}`);
  const sigStr = sig ? ` <span class="net-tip__sig">${esc(sig)}</span>` : "";
  return `<div class="net-tip__counts">${parts.join(" &middot; ")}${sigStr}</div>`;
}

// Variáveis de metadado associadas ao tópico por χ². Vêm do teste
// inteiro, não das ligações desenhadas: o desenho limita quantos
// metadados entram por tópico, e o hover que mostrasse só esses diria
// que as demais não são significativas.
function tipMetadata(metadados) {
  return (
    `<div class="net-tip__sec">${esc(tt("cards.associatedVariables"))}</div>` +
    `<div class="net-tip__words">${metadados.map((m) => esc(m)).join(", ")}</div>`
  );
}

// Lista marcada de palavras características no tooltip. Nas redes só as
// ``limite`` primeiras: a lista inteira e a nuvem ficam no card.
function tipWords(model, limite = null) {
  const palavras = limite ? model.words.slice(0, limite) : model.words;
  const spans = palavras.map((w) => {
    const st = markStyle(w, model);
    return `<span style="font-weight:${st.fontWeight};font-style:${st.fontStyle};text-decoration:${st.textDecoration}">${esc(w)}</span>`;
  });
  return (
    `<div class="net-tip__sec">${esc(tt("cards.characteristicWords"))}</div>` +
    `<div class="net-tip__words">${spans.join(", ")}</div>`
  );
}

// Última linha do balão: o que cada gesto abre. Nas redes, o clique abre o
// modal e o duplo clique o card; sem modal, o clique abre o card. Nos
// gráficos (``cliqueSimples``: UMAP, AFC) não há card, só o modal.
function tipHint(textsLabel, cliqueSimples = false) {
  let dica;
  if (cliqueSimples) dica = textsLabel ? tt("cards.clickHint", { label: textsLabel }) : null;
  else dica = textsLabel ? tt("cards.netGestureHint", { label: textsLabel }) : tt("cards.netCardHint");
  return dica ? `<div class="net-tip__hint">${esc(dica)}</div>` : "";
}

// Palavras do tópico que cabem no hover de uma rede.
const PALAVRAS_NO_HOVER = 8;

// Corpo comum dos tooltips: a leitura rápida do nó. O card é um
// superconjunto dele, e o que é de parar e comparar fica só no card: a
// grade n/N/f/F, os pesos, a significância, F, a comunidade e as
// centralidades. Do lado das contagens, o hover guarda só o número de
// documentos.
//
// Nos gráficos (``cliqueSimples``) não há card, e a lista de palavras
// segue inteira. A linha de tipo só fica neles: nas redes o próprio
// título já diz o tipo ("Tópico 39", o termo, "*" na variável), e o card
// a mantém.
function tipBody(model, extras = {}) {
  let html = "";
  if (model.kindLabel && extras.cliqueSimples) html +=`<div class="net-tip__kind">${capsHtml(model.kindLabel)}</div>`;
  html += `<div class="net-tip__title" style="font-weight:${model.titleStyle?.fontWeight ?? 700};font-style:${model.titleStyle?.fontStyle ?? "normal"};text-decoration:${model.titleStyle?.textDecoration ?? "none"}">${esc(model.title)}</div>`;
  const docs = (model.counts || []).filter((c) => c.sym === "N" || c.sym === "n");
  if (docs.length) html += tipCounts(docs);
  if (model.topics?.length)
    html += `<div class="net-tip__sec">${esc(model.topicsLabel)}: ${model.topics.length}</div>`;
  if (model.words?.length) html += tipWords(model, extras.cliqueSimples ? null : PALAVRAS_NO_HOVER);
  if (extras.metadados?.length) html += tipMetadata(extras.metadados);
  html += tipHint(model.textsLabel && !extras.semTextos ? model.textsLabel : null, extras.cliqueSimples);
  return html;
}

// Tooltip de hover de um nó da rede de tópicos
function buildEnrichedTopicNodeTooltip(node, color, extras = {}) {
  const model = enrichedNodeModel(
    { ...node, _color: color },
    { comunidade: extras.comunidade, rotularMeta: extras.rotularMeta, rotularTermo: extras.rotularTermo },
  );
  return tipElement(color, tipBody(model, extras));
}

// Tooltip de hover de um nó das redes de palavras
function buildNodeTooltip(node, color, vocabRow, scope = vocabRow ? "topic" : "corpus", extras = {}) {
  const model = wordNodeModel(node, {
    scope, color, vocabRow, comunidade: extras.comunidade, semTextos: extras.semTextos,
    rotularTermo: extras.rotularTermo,
  });
  return tipElement(color, tipBody(model, extras));
}

// Tooltip de hover de uma aresta, nas três redes: o par com ``n/N · %``
// ou a medida da rede de palavras, o escore normalizado (rede de tópicos)
// e a dica de gesto. As métricas, uma por linha, ficam no card. O fundo
// é ``opts.cor``, a cor da ligação ou a do tópico dela, como o balão do
// nó; cinza quando a ligação não tem cor própria.
function buildEdgeTooltip(edge, opts = {}) {
  const model = edgeModel(edge, opts);
  const prop = model.proporcao
    ? ` · <b>${esc(model.proporcao.parte.toLocaleString(localeUi()))}</b>/${esc(model.proporcao.total.toLocaleString(localeUi()))} · <b>${esc(percentual(model.proporcao.parte, model.proporcao.total))}%</b>`
    : "";
  const medida = model.medida ? ` · ${esc(model.medida)}` : "";
  const titulo = `<div class="net-tip__title net-tip__title--par">${esc(model.a.texto)} ↔ ${esc(model.b.texto)}${prop}${medida}</div>`;
  const escore = model.resumo ? `<div class="net-tip__counts">${esc(model.resumo)}</div>` : "";
  return tipElement(opts.cor || COR_DO_BALAO_NEUTRO, `${titulo}${escore}${tipHint(model.textsLabel)}`);
}

export {
  CENTRALITIES,
  EdgeCard,
  EdgeInfoPanel,
  EnrichedNodeInfoPanel,
  NodeCard,
  NodeInfoPanel,
  buildEdgeTooltip,
  buildEnrichedTopicNodeTooltip,
  buildNodeTooltip,
  edgeModel,
  edgeValue,
  enrichedNodeModel,
  esc,
  esquecerNuvensDeTopico,
  tipBody,
  tipCounts,
  tipElement,
  wordNodeModel,
};
