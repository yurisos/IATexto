// modals.jsx — modais de textos abertos por duplo-clique nas redes.
//
// Uma moldura só (``TextsModal``) serve aos quatro: textos representativos
// do tópico, textos com a palavra, textos com a coocorrência de um par e
// textos com um valor de metadado. Todos abrem em portal, centrados na
// viewport — antes o do tópico era ``position: absolute`` dentro da tela da
// rede, e por isso saía cortado, enquanto os outros dois se ancoravam no
// centro do contêiner em vez do centro da tela.
//
// A lista, a busca e a paginação vivem em ``texts_panel.jsx``, partilhadas
// com a aba de textos representativos: a aba é o mesmo painel sem a
// moldura flutuante. Aqui fica só o que é do modal — título, abas, o
// fechar e o portal.

import React from "react";
import { useLayer } from "../layers.js";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { localeUi, percentual } from "../i18n/index.js";
import { useMetadataLabel } from "../metadata_mask.jsx";
import { useVocabularyLabel } from "../vocabulary_mask.jsx";
import { COR_OUTLIER, TOPICO_OUTLIER, indiceDeTopicos, nomeDeTopico, numeroDeExibicao, numeroFormatado } from "../topicos.js";
import { TextsPanel } from "../texts_panel.jsx";
import { MenuDeDocumentos } from "../exports/documentos.jsx";
import { edgeValue } from "./cards.jsx";
import { useChipsDoAlvo, useEspecificidades, useSecaoDeEspecificidade } from "./specificities.jsx";

// A faixa que o modelo não classificou. Grafite, e não uma cor da paleta:
// o -1 não é um tópico. Nunca vira aba (não há vocabulário característico
// nem variável associada de algo que não foi classificado) — só aparece
// como tag num item da aba "Corpus geral", identificando de onde aquele
// documento específico veio.
//
// Os nomes seguem exportados daqui porque módulos de rede os importam; a
// definição mora em ``topicos.js``, junto do resto da convenção de
// exibição.
const OUTLIER_TOPIC = TOPICO_OUTLIER;
const OUTLIER_COLOR = COR_OUTLIER;

// A aba sem recorte de tópico — todos os documentos do corpus que
// carregam o alvo, característico ou não. Cinza de propósito: ali não há
// tópico de referência, então a cor de um deles no destaque inline diria
// algo que a aba não sustenta.
const CORPUS_TOPIC = null;
const CORPUS_COLOR = "#7a8290";

// Rótulo da aba de um recorte — só o número do tópico, ou "Corpus geral".
// Nome e contagem do tópico não cabem na aba: vivem no subtítulo do modal,
// que troca junto com a aba ativa (``subtituloDoAlvo``). ``t`` vem do
// componente que monta as abas.
function rotuloDeAba(aba, t) {
  return aba.topicN === CORPUS_TOPIC ? t("modals.corpusGeneral") : String(numeroDeExibicao(aba.topicN));
}

// Cor e rótulo de cada tópico, num único lugar reusado pela fila de abas
// (``useAbasDoAlvo``) e pela tag por documento da aba "Corpus geral"
// (``TextItem``, via ``tagDoTopico``) — o que a Etapa 08 (Resultados) já tem em mãos e
// não vale pedir de novo ao servidor.
function useTopicosIndex(availableTopics) {
  const indice = React.useMemo(() => indiceDeTopicos(availableTopics), [availableTopics]);
  return React.useMemo(() => ({
    corDoTopico: indice.cor,
    rotuloDoTopico: indice.rotulo,
    tagDoTopico: indice.tag,
  }), [indice]);
}

// Fila de abas de um alvo (palavra ou categoria de metadado) para o modal
// de textos. Busca uma vez por alvo — não por aba — no endpoint que
// descreve onde ele CARACTERIZA (com contagem por tópico e os totais do
// corpus) e cai de pé quando o servidor não responde: sem contagem e sem
// a aba de Corpus geral, que é o caso do viewer exportado (``standalone``),
// onde não há backend pra perguntar e a "contagem" só existiria calculada
// sobre a amostra de ~100 textos por tópico embutida no pacote — pior que
// número nenhum. Nesse caminho a fila vem só de ``fallbackTopics``, os
// tópicos de pertença que o próprio chamador já tem em mãos.
function useAbasDoAlvo(backend, tipo, alvo, topicosIndex, fallbackTopics) {
  const { t } = useTranslation("netui");
  const [resultado, setResultado] = React.useState(null);
  const [alvoDoResultado, setAlvoDoResultado] = React.useState(null);

  React.useEffect(() => {
    if (!alvo || backend?.standalone) {
      setResultado(null);
      setAlvoDoResultado(alvo);
      return undefined;
    }
    let cancelado = false;
    const pedir = tipo === "metadata" ? backend.api.getMetadataTopics : backend.api.getWordTopics;
    pedir(backend.project.id, alvo)
      .then((res) => { if (!cancelado) { setResultado(res); setAlvoDoResultado(alvo); } })
      .catch(() => { if (!cancelado) { setResultado(null); setAlvoDoResultado(alvo); } });
    return () => { cancelado = true; };
  }, [backend, tipo, alvo]);

  return React.useMemo(() => {
    if (resultado && alvoDoResultado === alvo) {
      const abas = resultado.topics.map((t) => ({
        topicN: t.topic_n,
        topicColor: topicosIndex.corDoTopico(t.topic_n),
        label: t.label,
        docs: t.docs,
      }));
      abas.push({
        topicN: CORPUS_TOPIC,
        topicColor: CORPUS_COLOR,
        label: t("modals.corpusGeneral"),
        docs: resultado.total_docs,
      });
      return {
        abas,
        totais: {
          total: resultado.total_docs,
          classified: resultado.classified_docs,
          occurrences: resultado.total_occurrences ?? null,
        },
      };
    }
    const vistos = new Set();
    const abas = (fallbackTopics || [])
      .filter((tn) => tn != null && tn !== OUTLIER_TOPIC && !vistos.has(tn) && (vistos.add(tn), true))
      .map((tn) => ({
        topicN: tn,
        topicColor: topicosIndex.corDoTopico(tn),
        label: topicosIndex.rotuloDoTopico(tn),
        docs: null,
      }));
    return { abas, totais: null };
  }, [resultado, alvoDoResultado, alvo, fallbackTopics, topicosIndex, t]);
}

// Abas de um modal aberto de um ponto EXATO — uma célula da tabela de
// Associações (χ²): o tópico da coluna e o Corpus geral, e mais nenhum.
// A fila de ``useAbasDoAlvo`` lista só onde o termo CARACTERIZA, e uma
// célula significativa de um tópico em que o termo não entrou no top-N
// abria em outro tópico. Aqui o tópico vale mesmo sem associação, e
// ``docs`` pode ser 0 (a lista então diz que não há texto, e as abas
// ficam). ``recorte.topicN`` nulo (coluna Característica ou Total) deixa
// só o Corpus geral.
const CHI2_CRITICO = 3.841;

function abasDoRecorte(recorte, totais, topicosIndex, t) {
  const abas = [];
  if (recorte.topicN != null) {
    abas.push({
      topicN: recorte.topicN,
      topicColor: topicosIndex.corDoTopico(recorte.topicN),
      label: topicosIndex.rotuloDoTopico(recorte.topicN),
      docs: recorte.docs ?? null,
      chi2: recorte.chi2 ?? null,
    });
  }
  abas.push({
    topicN: CORPUS_TOPIC,
    topicColor: CORPUS_COLOR,
    label: t("modals.corpusGeneral"),
    docs: totais?.total ?? null,
  });
  return abas;
}

// Linha de associação do alvo com o tópico da aba: direção e
// significância do χ² (p < 0,05 acima de 3,841 em módulo), com a cor de
// estado correspondente. Só existe na aba de tópico aberta pela tabela de
// Associações, que é quem conhece o escore da célula.
function AssociacaoNoTopico({ chi2 }) {
  const { t } = useTranslation("netui");
  if (chi2 == null || !Number.isFinite(chi2)) return null;
  const valor = chi2.toLocaleString(localeUi(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const significativo = Math.abs(chi2) > CHI2_CRITICO;
  const tipo = !significativo ? "ns" : chi2 > 0 ? "pos" : "neg";
  const chave = { pos: "modals.assocPositive", neg: "modals.assocNegative", ns: "modals.assocNone" }[tipo];
  return (
    <div className={`txm__assoc txm__assoc--${tipo}`}>
      {t(chave)} · χ² = {valor}{significativo ? ` · ${t("modals.assocSig")}` : ""}
    </div>
  );
}

// "tópico 37", como o tópico aparece nos pares ("educ ↔ tópico 37").
function topicoNoPar(topicN, t) {
  return t("modals.topicInPair", { n: numeroDeExibicao(topicN) });
}

// ``n/N · %`` com n e percentual em negrito, o padrão do app.
function Proporcao({ parte, total }) {
  return (
    <>
      <b>{parte.toLocaleString(localeUi())}</b>/{total.toLocaleString(localeUi())} · <b>{percentual(parte, total)}%</b>
    </>
  );
}

// Título do modal de termo ou de categoria. Na aba de um tópico, o par e
// quanto do alvo o tópico concentrou: dos N documentos classificados com o
// alvo, n estão no tópico ("EDUC ↔ tópico 37 · 41/179 · 22,9%"). No Corpus
// geral, só o N. É o F que saiu: o que se lê aqui é a distribuição entre
// tópicos, e ela é por documento. Sem resposta do servidor (standalone)
// não há número confiável, e fica só o par.
function tituloDoAlvo(base, aba, totais, t) {
  if (aba && aba.topicN !== CORPUS_TOPIC) {
    const par = `${base} ↔ ${topicoNoPar(aba.topicN, t)}`;
    if (aba.docs == null || !totais?.classified) return par;
    return <>{par} · <Proporcao parte={aba.docs} total={totais.classified} /></>;
  }
  if (!totais || totais.classified == null) return base;
  return <>{base} · N = <b>{totais.classified.toLocaleString(localeUi())}</b></>;
}

// Teto de caracteres do rótulo do tópico dentro do subtítulo. O rótulo
// automático são sete palavras coladas por " - "; o corte recua até a
// última fronteira para não partir palavra, e as reticências dizem que há
// mais. O CSS (``.txm__linha``) ainda corta o que sobrar, mas só o rótulo:
// o tamanho do tópico ao lado fica sempre visível.
const MAX_ROTULO_NO_SUBTITULO = 60;

function rotuloCurto(label) {
  const texto = String(label || "");
  if (texto.length <= MAX_ROTULO_NO_SUBTITULO) return texto;
  const corte = texto.slice(0, MAX_ROTULO_NO_SUBTITULO);
  const fronteira = Math.max(corte.lastIndexOf(" - "), corte.lastIndexOf(" "));
  return `${(fronteira > 0 ? corte.slice(0, fronteira) : corte).trimEnd()}…`;
}

// Tamanho de cada tópico entre os classificados, da lista viva de tópicos:
// é a proporção esperada contra a qual se lê o percentual do título.
function useTamanhosDosTopicos(availableTopics) {
  return React.useMemo(() => ({
    total: totalClassificado(availableTopics),
    doTopico: (topicN) => (availableTopics || []).find((tp) => tp.n === topicN)?.n_documents ?? null,
  }), [availableTopics]);
}

// "Tópico 37 · escol - aul - alun… · 119/8.629 · 1,4%", como o cabeçalho
// da Etapa 08 descreve o tópico ativo: o tópico e o tamanho dele entre os
// classificados. É o título do modal de tópico e o subtítulo dos de termo,
// categoria e par. Rótulo ausente ou igual ao nome (o fallback do índice)
// deixa só o nome. ``extra`` vai depois dos números, também fora do corte.
function LinhaDoTopico({ topicN, rotulo, tamanhos, extra = null }) {
  const docs = tamanhos.doTopico(topicN);
  const base = nomeDeTopico(topicN);
  const curto = rotuloCurto(rotulo);
  const nome = curto && curto !== base && numeroDeExibicao(topicN) != null ? `${base} · ${curto}` : base;
  return (
    <span className="txm__linha">
      <span className="txm__linha-rotulo" title={rotulo || undefined}>{nome}</span>
      {docs != null && tamanhos.total > 0 && (
        <span className="txm__linha-numeros">&nbsp;· <Proporcao parte={docs} total={tamanhos.total} /></span>
      )}
      {extra && <span className="txm__linha-numeros">&nbsp;· {extra}</span>}
    </span>
  );
}

// Subtítulo do modal de termo ou de categoria, dependente da aba ativa. Na
// aba de um tópico, o tópico e o tamanho dele (``LinhaDoTopico``). Na aba
// "Corpus geral", quantos dos documentos com o alvo o modelo classificou,
// a única leitura que o título não dá, já que a aba lista também os não
// classificados.
function subtituloDoAlvo(aba, totais, tamanhos, t) {
  if (!aba) return null;
  if (aba.topicN === CORPUS_TOPIC) {
    if (!totais?.total) return null;
    return <><Proporcao parte={totais.classified} total={totais.total} /> {t("modals.classified")}</>;
  }
  return <LinhaDoTopico topicN={aba.topicN} rotulo={aba.label} tamanhos={tamanhos} />;
}

// Respiro entre a moldura do painel da etapa e o modal, igual em cima e
// embaixo.
const RESPIRO_NO_PAINEL = 4;

// Encaixa o modal no painel da etapa (``.panel``): começa o respiro abaixo
// da linha do cabeçalho da etapa (``.step-title-row``), que fica visível,
// e termina o mesmo respiro antes da última linha de conteúdo do corpo
// (fim do ``.panel-main`` menos o recuo interno). Centrado só na janela,
// o modal terminava muito antes do fim do painel, porque o painel não é
// centrado na janela: a fileira de etapas fica acima dele. Sem cabeçalho,
// o respiro conta do topo do painel; sem painel visível (fora do
// assistente), vale a altura do CSS.
function useEncaixeNoPainel() {
  const [encaixe, setEncaixe] = React.useState(null);
  React.useLayoutEffect(() => {
    const visivel = (el) => el.getClientRects().length > 0;
    const painel = [...document.querySelectorAll(".panel")].find(visivel);
    if (!painel) return undefined;
    const cabecalho = [...painel.querySelectorAll(".step-title-row")].find(visivel);
    const corpo = [...painel.querySelectorAll(".panel-main")].find(visivel);
    const medir = () => {
      const r = painel.getBoundingClientRect();
      const topo = (cabecalho ? cabecalho.getBoundingClientRect().bottom : r.top) + RESPIRO_NO_PAINEL;
      const fim = corpo
        ? corpo.getBoundingClientRect().bottom - parseFloat(getComputedStyle(corpo).paddingBottom || "0")
        : r.bottom;
      const altura = fim - RESPIRO_NO_PAINEL - topo;
      setEncaixe(altura > 200 ? { top: topo, height: altura } : null);
    };
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(painel);
    if (cabecalho) obs.observe(cabecalho);
    window.addEventListener("resize", medir);
    return () => { obs.disconnect(); window.removeEventListener("resize", medir); };
  }, []);
  return encaixe ? { top: encaixe.top, height: encaixe.height, transform: "translateX(-50%)" } : null;
}

// Moldura do modal: título, abas e o botão de fechar. A lista em si é o
// ``TextsPanel``, o mesmo da aba de textos representativos — o modal é
// esse painel dentro de uma janela flutuante, e nada além disso.
// O download fica logo à direita do título, como nas seções: ``acaoDoTitulo``
// é um ícone pronto; ``downloadNoTitulo`` recebe a consulta do painel
// (busca, total) e é desenhado ali por portal.
function TextsModal({ title, subtitle, color = "#5a7a8c", tabs, activeTab, onTabChange, fetchPage, fetchKey, resetKey, emptyLabel, projectId, comCor = true, semMarcacao = false, itemUnico = false, topicTagOf, onData, extras, downloadNoTitulo = null, acaoDoTitulo = null, faixa, onClose, children }) {
  const { t } = useTranslation("netui");
  const [tituloSlot, setTituloSlot] = React.useState(null);
  const extrasDoPainel = downloadNoTitulo
    ? (consulta) => (tituloSlot ? createPortal(downloadNoTitulo(consulta), tituloSlot) : null)
    : extras;
  useLayer(onClose);
  // ← → passam de aba (dando a volta); ↑ ↓ ficam com a rolagem do texto.
  // Só o modal de cima responde, e não com o foco num campo (a busca).
  const boxRef = React.useRef(null);
  const encaixe = useEncaixeNoPainel();
  const abasRef = React.useRef(null);
  abasRef.current = { tabs, activeTab, onTabChange };
  React.useEffect(() => {
    const onKey = (e) => {
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const { tabs: abas, activeTab: ativa, onTabChange: trocar } = abasRef.current;
      if (!trocar || !abas || abas.length < 2) return;
      const modais = document.querySelectorAll(".txm");
      if (modais[modais.length - 1] !== boxRef.current) return;
      if (e.target?.closest?.("input, textarea, select, [contenteditable=\"true\"]")) return;
      e.preventDefault();
      trocar((ativa + (e.key === "ArrowRight" ? 1 : -1) + abas.length) % abas.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return createPortal(
    <>
      <div className="txm-overlay" onClick={onClose} />
      <div ref={boxRef} className="txm" style={{ borderColor: color, ...encaixe }} role="dialog" aria-modal="true">
        <div className="txm__head">
          <div style={{ minWidth: 0 }}>
            <div className="txm__title-linha">
              <div className="txm__title" style={{ color }} title={typeof title === "string" ? title : undefined}>{title}</div>
              <span ref={setTituloSlot} className="txm__title-acao" style={{ color }}>{acaoDoTitulo}</span>
            </div>
            {subtitle && <div className="txm__subtitle">{subtitle}</div>}
          </div>
          <button className="txm__close" onClick={onClose} aria-label={t("common:actions.close")}>×</button>
        </div>

        {tabs && tabs.length > 1 && (
          <div className="txm__tabs">
            {tabs.map((tab, i) => (
              <button
                key={tab.key ?? i}
                type="button"
                className={i === activeTab ? "txm__tab is-active" : "txm__tab"}
                style={{ borderColor: tab.color, background: i === activeTab ? tab.color : undefined, color: i === activeTab ? "#fff" : tab.color }}
                onClick={() => onTabChange?.(i)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {children}

        {fetchPage && (
          <TextsPanel
            fetchPage={fetchPage}
            fetchKey={fetchKey}
            resetKey={resetKey}
            color={color}
            emptyLabel={emptyLabel ?? t("modals.noTextFound")}
            projectId={projectId}
            comCor={comCor}
            semMarcacao={semMarcacao}
            itemUnico={itemUnico}
            topicTagOf={topicTagOf}
            onData={onData}
            extras={extrasDoPainel}
            faixa={faixa}
          />
        )}
      </div>
    </>,
    document.body
  );
}

// Quantos documentos o modelo classificou, somados da lista viva de
// tópicos — o N do subtítulo do modal de tópico. A faixa de outliers
// nunca entra: ela não é um tópico, e a participação de cada tópico na
// Etapa 08 já é sobre os classificados.
function totalClassificado(availableTopics) {
  return (availableTopics || []).reduce(
    (soma, tp) => (tp.n === OUTLIER_TOPIC ? soma : soma + (tp.n_documents ?? 0)),
    0
  );
}

// Título dos modais de um tópico: "Tópico 16 · públic - red - polit ·
// 119/8.629 · 1,4%", a mesma linha do cabeçalho da Etapa 08. O rótulo vem
// do índice, nunca do rótulo do nó da rede: o do nó já embute o número
// ("16.públic.red.polit") e o título o mostraria duas vezes.
function TituloDoTopico({ topicN, topicosIndex, tamanhos }) {
  return <LinhaDoTopico topicN={topicN} rotulo={topicosIndex.rotuloDoTopico(topicN)} tamanhos={tamanhos} />;
}


// Ícone de download do conjunto de documentos de um modal de tópico (atual
// ou inicial), com a busca e o total da consulta do painel.
function downloadDoModal(backend, conjunto, topicN) {
  return ({ busca, total, data }) => (
    <MenuDeDocumentos
      backend={backend}
      conjunto={conjunto}
      topicN={topicN}
      busca={busca}
      total={total}
      bytesPorItem={data?.bytes_per_doc}
    />
  );
}

// Textos representativos do tópico — duplo-clique num nó-tópico. O título
// espelha o cabeçalho da Etapa 08, com o tamanho do tópico no padrão
// n/N · % dos outros títulos, e não há subtítulo: o que a lista é fica
// implícito, como nos outros modais — quem chegou aqui por duplo-clique no
// nó já sabe.
function TopicTextsModal({ backend, availableTopics, topicN, topicColor, onClose }) {
  const { t } = useTranslation("netui");
  const projectId = backend?.project?.id;
  const topicosIndex = useTopicosIndex(availableTopics);
  const tamanhos = useTamanhosDosTopicos(availableTopics);
  return (
    <TextsModal
      title={<TituloDoTopico topicN={topicN} topicosIndex={topicosIndex} tamanhos={tamanhos} />}
      color={topicColor}
      fetchKey={`topic:${topicN}`}
      fetchPage={(opts) => backend.api.getHighlightedTexts(projectId, topicN, opts)}
      emptyLabel={t("modals.topicHasNoTexts")}
      projectId={projectId}
      downloadNoTitulo={downloadDoModal(backend, "topic", topicN)}
      onClose={onClose}
    />
  );
}

// Quantos destinos o subtítulo do tópico inicial lista antes do "+N".
const MAX_DESTINOS_NO_SUBTITULO = 5;

// "hoje em 3 (210) · 5 (108) · Não classificados (12)": para onde os
// documentos do tópico inicial foram. "Não classificados" são os que uma
// exclusão feita depois da fusão tirou dos tópicos. ``comContagem``
// prefixa "330 documentos", quando o título não traz o n/N.
function subtituloDoTopicoInicial(folha, t, comContagem) {
  const destinos = folha.destinos || [];
  const visiveis = destinos
    .slice(0, MAX_DESTINOS_NO_SUBTITULO)
    .map((d) => `${numeroFormatado(d.n)} (${d.docs.toLocaleString(localeUi())})`);
  const resto = destinos.length - visiveis.length;
  if (resto > 0) visiveis.push(`+${resto}`);
  const docs = comContagem ? t("modals.docCount", { count: folha.count }) : null;
  const destino = visiveis.length ? t("modals.nowIn", { destinos: visiveis.join(" · ") }) : null;
  return [docs, destino].filter(Boolean).join(" · ") || null;
}

// Documentos de um tópico do modelo anterior à fusão — clique numa folha
// do dendrograma pré-fusão. O tópico já não existe: cada documento leva a
// tag do tópico em que está hoje, e o subtítulo diz como o tópico inicial
// se repartiu. Marca e ordem são as das palavras do próprio tópico
// inicial (N-TF-IDF recalculado no backend), não as do tópico atual.
// O título traz o tamanho do tópico inicial no padrão n/N · %, sobre
// ``totalDasFolhas``: a soma das folhas do dendrograma, que são os
// classificados no momento da fusão (fundir não muda quem foi
// classificado). O total de hoje misturaria duas bases.
function PreFusionTopicModal({ backend, availableTopics, folha, totalDasFolhas = 0, topicColor, onClose }) {
  const { t } = useTranslation("netui");
  const projectId = backend?.project?.id;
  const topicosIndex = useTopicosIndex(availableTopics);
  const nome = t("modals.initialTopic", { n: numeroDeExibicao(folha.n) });
  const rotulo = rotuloCurto(folha.label);
  const comTotal = totalDasFolhas > 0 && folha.count != null;
  return (
    <TextsModal
      title={(
        <span className="txm__linha">
          <span className="txm__linha-rotulo" title={folha.label || undefined}>{rotulo ? `${nome} · ${rotulo}` : nome}</span>
          {comTotal && (
            <span className="txm__linha-numeros">&nbsp;· <Proporcao parte={folha.count} total={totalDasFolhas} /></span>
          )}
        </span>
      )}
      subtitle={subtituloDoTopicoInicial(folha, t, !comTotal)}
      color={topicColor}
      fetchKey={`pre-fusion:${folha.n}`}
      fetchPage={(opts) => backend.api.getPreFusionTexts(projectId, folha.n, opts)}
      emptyLabel={t("modals.topicHasNoTexts")}
      projectId={projectId}
      topicTagOf={topicosIndex.tagDoTopico}
      downloadNoTitulo={downloadDoModal(backend, "preFusion", folha.n)}
      onClose={onClose}
    />
  );
}

// Balão do botão "Vocabulário associado": o que é comparado com o quê, com
// o tópico e o conjunto reais. ``conjunto`` já vem redigido ("com o termo
// x", "do período y"); ``topicN`` nulo é a aba Corpus geral.
function dicaDoVocabulario(t, topicN, conjunto) {
  return topicN === CORPUS_TOPIC
    ? t("specificity.tipCorpus", { conjunto })
    : t("specificity.tipTopic", { n: numeroDeExibicao(topicN), conjunto });
}

// Documentos de um tópico num período da série temporal — clique num
// ponto da linha. É um modal de tópico como os outros, restrito aos
// documentos do período: ordem pelo Escore do tópico, as marcas e a cor
// por convergência de sempre. O título é o do modal de tópico; o
// subtítulo, o peso do período no tópico ("2020 · 37/440 · 8,4%"), sobre
// os documentos do tópico que têm data (``alvo.totalDoTopico``), a mesma
// base da fatia do tópico no balão do ponto. O vocabulário associado são os termos
// sobrerrepresentados no período diante do tópico inteiro (χ²); cada chip
// filtra os documentos. ``config`` são os parâmetros de cálculo da série,
// que o backend repete para contar os mesmos documentos do ponto.
function TimeSeriesPointModal({ backend, availableTopics, alvo, config, topicColor, onClose }) {
  const { t } = useTranslation("netui");
  const projectId = backend?.project?.id;
  const topicosIndex = useTopicosIndex(availableTopics);
  const tamanhos = useTamanhosDosTopicos(availableTopics);
  const especificidades = useEspecificidades(
    `${alvo.topicN}:${alvo.x}:${JSON.stringify(config)}`,
    backend?.standalone
      ? null
      : () => backend.api.getTimeSeriesTerms(projectId, alvo.topicN, alvo.x, config),
  );
  const [termo, setTermo] = React.useState(null);
  const secao = useSecaoDeEspecificidade({
    projectId,
    backend,
    chave: `${alvo.topicN}:${alvo.x}`,
    resultado: especificidades,
    parte: "period",
    resto: "topic",
    cor: topicColor,
    dica: t("specificity.tipTopic", {
      n: numeroDeExibicao(alvo.topicN),
      conjunto: t("specificity.set.period", { alvo: alvo.periodo }),
    }),
    escolhido: termo,
    onEscolher: setTermo,
  });
  return (
    <TextsModal
      title={<TituloDoTopico topicN={alvo.topicN} topicosIndex={topicosIndex} tamanhos={tamanhos} />}
      subtitle={alvo.totalDoTopico > 0
        ? <>{alvo.periodo} · <Proporcao parte={alvo.n} total={alvo.totalDoTopico} /></>
        : t("modals.periodSubtitle", {
          periodo: alvo.periodo,
          docs: t("modals.docCount", { count: alvo.n }),
        })}
      color={topicColor}
      fetchKey={`time-series:${alvo.topicN}:${alvo.x}:${termo ?? ""}`}
      resetKey={`time-series:${alvo.topicN}:${alvo.x}`}
      fetchPage={(opts) => backend.api.getTimeSeriesTexts(projectId, alvo.topicN, alvo.x, config, { ...opts, term: termo })}
      emptyLabel={t("modals.noTextInPeriod")}
      projectId={projectId}
      extras={secao.botao}
      faixa={secao.faixa}
      onClose={onClose}
    />
  );
}

// Um documento do corpus — clique num ponto do mapa UMAP.
//
// O único modal que abre com um alvo já conhecido: não há fila de abas
// nem busca, porque o alvo é um documento e não um termo. O tópico vai
// junto do índice porque o viewer exportado precisa dele para saber em
// que amostra procurar; ao vivo o servidor o resolve sozinho. O índice é
// 0-based (chave da rota); o título mostra o número de exibição. O
// subtítulo diz de que tópico o documento é, como nos demais modais
// (``LinhaDoTopico``); o não classificado sai só com o nome.
function DocumentTextModal({ backend, availableTopics, docIndex, topicN, topicColor, onClose }) {
  const { t } = useTranslation("netui");
  const projectId = backend?.project?.id;
  const topicosIndex = useTopicosIndex(availableTopics);
  const tamanhos = useTamanhosDosTopicos(availableTopics);
  return (
    <TextsModal
      title={t("modals.documentTitle", { id: Number(docIndex) + 1 })}
      subtitle={topicN === OUTLIER_TOPIC
        ? nomeDeTopico(topicN)
        : <LinhaDoTopico topicN={topicN} rotulo={topicosIndex.rotuloDoTopico(topicN)} tamanhos={tamanhos} />}
      color={topicColor}
      fetchKey={`document:${docIndex}`}
      fetchPage={(opts) => backend.api.getDocumentText(projectId, docIndex, { ...opts, topicN })}
      emptyLabel={t("modals.documentNotInPackage")}
      projectId={projectId}
      itemUnico
      onClose={onClose}
    />
  );
}

// Textos que contêm a palavra — duplo-clique num nó de palavra, linha da
// tabela de vocabulário ou de Associações (χ²). A fila de abas é do modal,
// não do chamador: ``useAbasDoAlvo`` busca no servidor onde a palavra
// CARACTERIZA, e ``fallbackTopics`` (tópicos de pertença que o chamador já
// tem em mãos) sustenta a tela até a resposta chegar, ou no lugar dela em
// standalone. Com ``recorte`` (a tabela de Associações) as abas são as de
// ``abasDoRecorte`` e a consulta só serve aos totais do título.
function WordTextsModal({ backend, availableTopics, topicN: topicNInicial, node, topicColor, recorte = null, onClose }) {
  const { t } = useTranslation("netui");
  const projectId = backend?.project?.id;
  const palavra = String(node?.word ?? "");
  // Só o título passa pela máscara: ``palavra`` é a chave da consulta e do
  // cache, e traduzi-la buscaria um termo que o backend não conhece.
  const rotularTermo = useVocabularyLabel();
  const topicosIndex = useTopicosIndex(availableTopics);
  const tamanhos = useTamanhosDosTopicos(availableTopics);
  const fallbackTopics = recorte ? [] : topicNInicial != null ? [topicNInicial] : (node?.topic_connections || []);
  const doAlvo = useAbasDoAlvo(backend, "word", palavra, topicosIndex, fallbackTopics);
  const totais = doAlvo.totais;
  const abas = recorte ? abasDoRecorte(recorte, totais, topicosIndex, t) : doAlvo.abas;

  const [topicoEscolhido, setTopicoEscolhido] = React.useState(undefined);
  const alvoDaAba = topicoEscolhido !== undefined ? topicoEscolhido : topicNInicial;
  let activeTab = abas.findIndex((a) => a.topicN === alvoDaAba);
  if (activeTab < 0) activeTab = 0;
  const atual = abas[activeTab] || null;
  const cor = atual?.topicColor || topicColor;
  const chips = useChipsDoAlvo(backend, "word", palavra, atual?.topicN, Boolean(atual));
  const secao = useSecaoDeEspecificidade({
    projectId,
    backend,
    chave: chips.chave,
    resultado: chips.resultado,
    parte: "term",
    resto: atual?.topicN === CORPUS_TOPIC ? "corpus" : "topic",
    alvo: rotularTermo(palavra),
    cor,
    dica: dicaDoVocabulario(t, atual?.topicN, t("specificity.set.term", { alvo: rotularTermo(palavra) })),
    escolhido: chips.termo,
    onEscolher: chips.escolher,
  });

  return (
    <TextsModal
      title={tituloDoAlvo(rotularTermo(palavra).toUpperCase(), atual, totais, t)}
      subtitle={subtituloDoAlvo(atual, totais, tamanhos, t)}
      color={cor}
      tabs={abas.map((aba) => ({ key: aba.topicN ?? "geral", label: rotuloDeAba(aba, t), color: aba.topicColor }))}
      activeTab={activeTab}
      onTabChange={(i) => setTopicoEscolhido(abas[i]?.topicN)}
      fetchKey={`word:${atual?.topicN ?? "geral"}:${palavra}:${chips.termo ?? ""}`}
      resetKey={`word:${palavra}`}
      fetchPage={(opts) => {
        const pedido = { ...opts, term: chips.termo };
        return atual?.topicN != null
          ? backend.api.getWordTexts(projectId, atual.topicN, palavra, pedido)
          : backend.api.getWordTextsGlobal(projectId, palavra, pedido);
      }}
      emptyLabel={atual?.topicN != null && recorte ? t("modals.noTextWithWordInTopic") : t("modals.noTextWithWord")}
      projectId={projectId}
      semMarcacao={atual?.topicN === CORPUS_TOPIC}
      topicTagOf={topicosIndex.tagDoTopico}
      extras={secao.botao}
      faixa={secao.faixa}
      onClose={onClose}
    >
      <AssociacaoNoTopico chi2={atual?.chi2} />
    </TextsModal>
  );
}

// Textos com os dois termos de uma ligação entre palavras. A fila de abas
// continua vindo do chamador: não existe "χ² do par", então não há
// endpoint que descreva onde a coocorrência caracteriza — o que dá para
// dizer é em que tópicos as duas palavras caracterizam ao mesmo tempo, e
// isso o chamador já tem.
//
// Com ``janela`` (a da rede), a lista abre com os documentos em que o par
// aparece a até ``janela`` termos, que são o N da ligação, e o título diz
// quanto isso é dos documentos com os dois termos em qualquer posição:
// "FAMÍL ↔ SOCORR · 2/21 · 9,5%". As contagens vêm da resposta da aba
// ativa, então nenhuma aba diverge da própria lista. O chip "+N fora da
// janela" acrescenta os demais, marcados; no texto, a ocorrência que tem o
// outro termo por perto tem realce cheio, e a isolada, leve.
function EdgeTextsModal({ backend, availableTopics, topicN: topicNProp, edge, janela = null, topicColor, tabs, activeTab = 0, onTabChange, onClose }) {
  const { t } = useTranslation("netui");
  const projectId = backend?.project?.id;
  const topicosIndex = useTopicosIndex(availableTopics);
  const tamanhos = useTamanhosDosTopicos(availableTopics);
  const abas = tabs && tabs.length ? tabs : null;
  const atual = abas ? abas[activeTab] : null;
  const topicN = abas ? atual?.topicN : topicNProp;
  const a = String(edge?.wordA ?? "");
  const b = String(edge?.wordB ?? "");
  const [todos, setTodos] = React.useState(false);
  const [resposta, setResposta] = React.useState(null);
  // Mesma separação do modal de palavra: a máscara no título, o termo
  // canônico na consulta e na chave de cache.
  const rotularTermo = useVocabularyLabel();
  const par = `${rotularTermo(a).toUpperCase()} ↔ ${rotularTermo(b).toUpperCase()}`;
  const comJanela = janela != null && resposta?.pair_near != null && resposta?.pair_any > 0;
  let titulo = par;
  if (comJanela) titulo = <>{par} · <Proporcao parte={resposta.pair_near} total={resposta.pair_any} /></>;
  else if (edge?.n != null && janela == null) titulo = <>{par} · N = <b>{edge.n.toLocaleString(localeUi())}</b></>;
  const distancia = janela != null ? t("modals.pairWindow", { k: janela }) : null;
  const subtitulo = topicN != null && topicN !== CORPUS_TOPIC
    ? <LinhaDoTopico topicN={topicN} rotulo={topicosIndex.rotuloDoTopico(topicN)} tamanhos={tamanhos} extra={distancia} />
    : distancia ? t("modals.pairCorpus", { distancia }) : t("modals.textsWithBothTerms");
  const foraDaJanela = comJanela ? resposta.pair_any - resposta.pair_near : 0;
  const chip = foraDaJanela > 0 && (
    <button
      type="button"
      className={"txm__chip-janela" + (todos ? " is-on" : "")}
      aria-pressed={todos}
      title={t("modals.outOfWindowHint", { k: janela })}
      onClick={() => setTodos((v) => !v)}
    >
      {t("modals.outOfWindowChip", { count: foraDaJanela })}
    </button>
  );
  return (
    <TextsModal
      title={titulo}
      subtitle={subtitulo}
      color={atual?.topicColor || topicColor}
      tabs={abas?.map((aba) => ({
        key: aba.topicN ?? "geral",
        label: rotuloDeAba(aba, t),
        color: aba.topicColor,
      }))}
      activeTab={activeTab}
      onTabChange={onTabChange}
      fetchKey={`edge:${topicN ?? "geral"}:${a}:${b}:${janela ?? ""}:${todos}`}
      resetKey={`edge:${a}:${b}`}
      fetchPage={(opts) => {
        const pedido = { ...opts, janela, todos };
        return topicN != null
          ? backend.api.getEdgeTexts(projectId, topicN, a, b, pedido)
          : backend.api.getEdgeTextsGlobal(projectId, a, b, pedido);
      }}
      onData={setResposta}
      extras={chip || null}
      emptyLabel={t("modals.noTextWithBoth")}
      projectId={projectId}
      semMarcacao={topicN === CORPUS_TOPIC}
      topicTagOf={topicosIndex.tagDoTopico}
      onClose={onClose}
    />
  );
}

// Textos que carregam uma categoria de metadado — mesmo padrão de
// ``WordTextsModal``, com as abas vindas de ``useAbasDoAlvo`` (tipo
// "metadata"): os tópicos que o χ² associou à variável, mais Corpus geral.
// ``recorte`` como no modal de palavra.
function MetadataTextsModal({ backend, availableTopics, topicN: topicNInicial, value, topicColor, recorte = null, onClose }) {
  const { t } = useTranslation("netui");
  const projectId = backend?.project?.id;
  const topicosIndex = useTopicosIndex(availableTopics);
  const tamanhos = useTamanhosDosTopicos(availableTopics);
  const fallbackTopics = !recorte && topicNInicial != null ? [topicNInicial] : [];
  const doAlvo = useAbasDoAlvo(backend, "metadata", value, topicosIndex, fallbackTopics);
  const totais = doAlvo.totais;
  const abas = recorte ? abasDoRecorte(recorte, totais, topicosIndex, t) : doAlvo.abas;
  // Só o título passa pela máscara: ``value`` é a chave da consulta e do
  // cache, e traduzi-la buscaria uma categoria que o backend não conhece.
  const rotularMeta = useMetadataLabel();

  const [topicoEscolhido, setTopicoEscolhido] = React.useState(undefined);
  const alvoDaAba = topicoEscolhido !== undefined ? topicoEscolhido : topicNInicial;
  let activeTab = abas.findIndex((a) => a.topicN === alvoDaAba);
  if (activeTab < 0) activeTab = 0;
  const atual = abas[activeTab] || null;
  const chips = useChipsDoAlvo(backend, "metadata", value, atual?.topicN, Boolean(atual));
  const secao = useSecaoDeEspecificidade({
    projectId,
    backend,
    chave: chips.chave,
    resultado: chips.resultado,
    parte: "category",
    resto: atual?.topicN === CORPUS_TOPIC ? "corpus" : "topic",
    alvo: `*${rotularMeta(value)}`,
    cor: atual?.topicColor || topicColor,
    dica: dicaDoVocabulario(t, atual?.topicN, t("specificity.set.category", { alvo: `*${rotularMeta(value)}` })),
    escolhido: chips.termo,
    onEscolher: chips.escolher,
  });

  return (
    <TextsModal
      title={tituloDoAlvo(`*${rotularMeta(value)}`, atual, totais, t)}
      subtitle={subtituloDoAlvo(atual, totais, tamanhos, t)}
      color={atual?.topicColor || topicColor}
      tabs={abas.map((aba) => ({ key: aba.topicN ?? "geral", label: rotuloDeAba(aba, t), color: aba.topicColor }))}
      activeTab={activeTab}
      onTabChange={(i) => setTopicoEscolhido(abas[i]?.topicN)}
      fetchKey={`meta:${atual?.topicN ?? "geral"}:${value}:${chips.termo ?? ""}`}
      resetKey={`meta:${value}`}
      fetchPage={(opts) => {
        const pedido = { ...opts, term: chips.termo };
        return atual?.topicN != null
          ? backend.api.getMetadataTexts(projectId, atual.topicN, value, pedido)
          : backend.api.getMetadataTextsGlobal(projectId, value, pedido);
      }}
      emptyLabel={atual?.topicN != null && recorte ? t("modals.noTextWithCategoryInTopic") : t("modals.noTextWithCategory")}
      projectId={projectId}
      semMarcacao={atual?.topicN === CORPUS_TOPIC}
      topicTagOf={topicosIndex.tagDoTopico}
      extras={secao.botao}
      faixa={secao.faixa}
      onClose={onClose}
    >
      <AssociacaoNoTopico chi2={atual?.chi2} />
    </TextsModal>
  );
}

// Painel comparativo de dois tópicos — clique numa aresta
// tópico↔tópico. Não há "textos dos dois": cada documento pertence a um
// tópico só, então o que a ligação significa é a similaridade e o
// vocabulário que os dois compartilham. O subtítulo sai de ``edgeValue``,
// o mesmo do card e do tooltip, para os três não discordarem de novo.
function TopicPairModal({ pair, onClose }) {
  const { t } = useTranslation("netui");
  const { a, b, edge } = pair;
  const valor = edgeValue(edge);
  const setB = new Set(b.words || []);
  const comuns = (a.words || []).filter((w) => setB.has(w));
  const soA = (a.words || []).filter((w) => !setB.has(w));
  const setA = new Set(a.words || []);
  const soB = (b.words || []).filter((w) => !setA.has(w));
  const lista = (palavras) => palavras.length ? palavras.join(", ") : "·";
  return (
    <TextsModal
      title={a.n != null && b.n != null ? `${topicoNoPar(a.n, t)} ↔ ${topicoNoPar(b.n, t)}` : t("edgeKind.topicTopic")}
      subtitle={valor.scale ? `${valor.label} · ${valor.scale}` : valor.label}
      color={a.color}
      onClose={onClose}
    >
      <div className="txm__body txm__pair">
        <div className="txm-pair__heads">
          <span style={{ color: a.color }}>{a.label}</span>
          <span className="txm-pair__sep">·</span>
          <span style={{ color: b.color }}>{b.label}</span>
        </div>
        <div className="txm-pair__block">
          <div className="txm-pair__sec">{t("modals.wordsInCommon", { n: comuns.length })}</div>
          <div>{lista(comuns)}</div>
        </div>
        <div className="txm-pair__block">
          <div className="txm-pair__sec" style={{ color: a.color }}>{t("modals.onlyIn", { label: a.label, n: soA.length })}</div>
          <div>{lista(soA)}</div>
        </div>
        <div className="txm-pair__block">
          <div className="txm-pair__sec" style={{ color: b.color }}>{t("modals.onlyIn", { label: b.label, n: soB.length })}</div>
          <div>{lista(soB)}</div>
        </div>
      </div>
    </TextsModal>
  );
}

export {
  DocumentTextModal,
  EdgeTextsModal,
  MetadataTextsModal,
  OUTLIER_COLOR,
  OUTLIER_TOPIC,
  PreFusionTopicModal,
  TextsModal,
  TimeSeriesPointModal,
  TopicPairModal,
  TopicTextsModal,
  WordTextsModal,
};
