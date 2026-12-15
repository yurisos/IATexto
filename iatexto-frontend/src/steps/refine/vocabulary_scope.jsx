// refine/vocabulary_scope.jsx — o escopo "Vocabulário" da máscara
//
// O problema aqui não é a chave — o termo canônico já viaja em todos os
// payloads — e sim o tamanho. O vocabulário de um corpus real passa de mil
// termos, e nenhuma máscara vai traduzir todos: abrir o editor com o
// vocabulário inteiro é entregar mil campos vazios a quem quer nomear
// vinte palavras.
//
// Por isso o editor abre no **núcleo**: a união dos termos característicos
// dos tópicos. A ordem é escolha do usuário: **por tópico** (padrão), que
// traduz um tema de cada vez; **alfabética**, para achar um termo que já
// se sabe qual é; e **por N**, o nº de documentos classificados em que o
// termo ocorre, que põe no alto o que mais se lê.
//
// O que está fora do núcleo continua alcançável pela mesma busca da aba:
// enquanto se digita, os termos do vocabulário inteiro que casam e não
// estão na lista aparecem como "+ termo", sem Enter. O import de CSV
// aceita qualquer termo.
//
// Duas travas que a tela precisa honrar:
//
//   1. A máscara é de exibição pura e **nunca agrega**. Dois termos podem
//      receber o mesmo rótulo, e nesse caso eles continuam sendo dois
//      termos nos dados — a tela AVISA a colisão em vez de proibi-la,
//      porque juntar duas palavras numa é decisão de análise, não de
//      rótulo.
//   2. Rótulo de termo que saiu da seleção atual **nunca é podado
//      sozinho**: o termo volta assim que o ``min_df`` volta, e apagar a
//      tradução por causa de uma mudança reversível seria destruir
//      trabalho humano. O aviso relata quantos são e oferece a limpeza —
//      quem decide é o usuário.

import React from "react";
import { useTranslation } from "react-i18next";

import { localeUi } from "../../i18n/index.js";
import { numeroDeExibicao } from "../../topicos.js";
import { labelGridStyle, noteStyle } from "./shared.jsx";

// Teto de termos desenhados de uma vez. O núcleo passa de mil num corpus
// grande, e mil inputs numa página travam a digitação. O que tem rótulo
// entra sempre, fora do teto: esconder o trabalho já feito seria pior que
// esconder o que falta.
const MAX_TERMOS_NA_TELA = 250;

// Espera entre a última tecla e a consulta ao vocabulário inteiro.
const ATRASO_DA_BUSCA_MS = 300;

// Núcleo e auditoria da máscara ativa. O núcleo depende do modelo (o refit
// reconstrói o vocabulário característico), a auditoria depende do que está
// GRAVADO — por isso ela recarrega a cada troca de máscara e a cada gravação.
function useVocabularyCore(backend, ativa, versao) {
  const [nucleo, setNucleo] = React.useState(null);
  const [auditoria, setAuditoria] = React.useState(null);
  const [erro, setErro] = React.useState(null);
  const id = backend.project.id;
  React.useEffect(() => {
    let cancelado = false;
    backend.api
      .getVocabularyCore(id)
      .then((doc) => !cancelado && setNucleo(doc))
      .catch((e) => !cancelado && setErro(e.message || String(e)));
    return () => {
      cancelado = true;
    };
  }, [id]);
  React.useEffect(() => {
    let cancelado = false;
    if (!ativa) {
      setAuditoria(null);
      return undefined;
    }
    backend.api
      .getVocabularyAudit(id, ativa)
      .then((doc) => !cancelado && setAuditoria(doc))
      .catch(() => !cancelado && setAuditoria(null));
    return () => {
      cancelado = true;
    };
  }, [id, ativa, versao]);
  return { nucleo, auditoria, erro };
}

// Quantos termos o editor mostra ao todo — o denominador da cobertura deste
// escopo. É o núcleo mais o que a máscara já nomeia fora dele, que é
// exatamente a lista que a tela desenha.
function contarTermos(nucleo, values) {
  const noNucleo = new Set(((nucleo && nucleo.terms) || []).map((t) => t.term));
  const extras = Object.keys(values || {}).filter((termo) => !noNucleo.has(termo));
  return noNucleo.size + extras.length;
}

// Dois termos com o mesmo rótulo. A máscara não agrega: os dois continuam
// separados nos dados, e só a leitura fica ambígua — daí o aviso.
function colisoes(values) {
  const porRotulo = new Map();
  for (const rotulo of Object.values(values || {})) {
    const limpo = String(rotulo || "").trim();
    if (limpo) porRotulo.set(limpo, (porRotulo.get(limpo) || 0) + 1);
  }
  return [...porRotulo.entries()].filter(([, n]) => n > 1).map(([rotulo]) => rotulo);
}

// A lista desenhada: o núcleo na ordem que o backend mandou, mais os termos
// que só existem na máscara (vindos da busca ou de um CSV), marcados como
// extras para que a tela possa dizer de onde vieram.
function montarLista(nucleo, values, extras) {
  const doNucleo = (nucleo && nucleo.terms) || [];
  const vistos = new Set(doNucleo.map((t) => t.term));
  const fora = [...Object.keys(values || {}), ...extras]
    .filter((termo) => termo && !vistos.has(termo))
    .filter((termo, i, todos) => todos.indexOf(termo) === i)
    .map((termo) => ({ term: termo, topics: 0, topic_ids: [], n_docs: 0, extra: true }));
  return [...fora, ...doNucleo];
}

// Chave alfabética sem acento, a mesma do backend.
function chaveAlfabetica(termo) {
  return termo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// A lista em seções, na ordem pedida. "Por tópico" abre uma seção por
// tópico (o primeiro que o termo caracteriza), com os termos por N dentro
// dela; os extras, que não caracterizam tópico nenhum, vêm antes. As
// outras ordens são uma seção só, sem título.
function emSecoes(lista, ordem, topicList) {
  const porN = (a, b) => (b.n_docs || 0) - (a.n_docs || 0) || chaveAlfabetica(a.term).localeCompare(chaveAlfabetica(b.term));
  if (ordem === "alpha") {
    return [{ chave: "tudo", entradas: [...lista].sort((a, b) => chaveAlfabetica(a.term).localeCompare(chaveAlfabetica(b.term))) }];
  }
  if (ordem === "n") return [{ chave: "tudo", entradas: [...lista].sort(porN) }];
  const rotuloDe = Object.fromEntries((topicList || []).map((tp) => [tp.n, tp.label]));
  const secoes = new Map();
  for (const entrada of lista) {
    const topico = entrada.topic_ids && entrada.topic_ids.length ? entrada.topic_ids[0] : null;
    const chave = topico == null ? "extra" : String(topico);
    if (!secoes.has(chave)) secoes.set(chave, { chave, topico, entradas: [] });
    secoes.get(chave).entradas.push(entrada);
  }
  return [...secoes.values()]
    .sort((a, b) => (a.topico == null ? -1 : b.topico == null ? 1 : a.topico - b.topico))
    .map((s) => ({ ...s, rotulo: s.topico == null ? null : rotuloDe[s.topico], entradas: s.entradas.sort(porN) }));
}

// Casa a busca pelo termo e pelo rótulo em edição, e o filtro por estado.
function casa(entrada, alvo, atual, filtro) {
  const rotulado = !!String(atual || "").trim();
  if (filtro === "pending" && rotulado) return false;
  if (filtro === "done" && !rotulado) return false;
  if (!alvo) return true;
  return entrada.term.toLowerCase().includes(alvo) || String(atual || "").toLowerCase().includes(alvo);
}

// Termos do vocabulário inteiro que casam a busca e não estão na lista.
// Consulta a tabela paginada da Etapa 04, que já filtra por substring,
// depois de uma pausa na digitação.
function useSugestoes(backend, busca, jaNaLista) {
  const [achados, setAchados] = React.useState([]);
  const alvo = busca.trim();
  React.useEffect(() => {
    if (alvo.length < 2) {
      setAchados([]);
      return undefined;
    }
    let cancelado = false;
    const timer = setTimeout(() => {
      backend.api
        .getVocabularyStats(backend.project.id, 0, 30, alvo)
        .then((pagina) => !cancelado && setAchados((pagina.rows || []).map((r) => r.palavra)))
        .catch(() => !cancelado && setAchados([]));
    }, ATRASO_DA_BUSCA_MS);
    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [backend.project.id, alvo]);
  return achados.filter((p) => !jaNaLista(p));
}

// O editor inteiro do escopo.
// ``filterValues`` é a foto do rascunho que o filtro e a busca leem (ver
// ``MasksTab``); os campos mostram ``values``, o rascunho vivo.
function VocabularyScope({ backend, nucleo, auditoria, erro, busca, filtro, ordem, topicList, values, filterValues, onChange, onSubmit, disabled }) {
  const { t } = useTranslation("modeling");
  const [extras, setExtras] = React.useState([]);
  const completa = nucleo ? montarLista(nucleo, values, extras) : [];
  const sugestoes = useSugestoes(backend, busca, (termo) => completa.some((e) => e.term === termo));

  if (erro) return <div style={noteStyle}>⚠ {erro}</div>;
  if (!nucleo) return <div className="nota-painel nota-painel--compacta">{t("refine.masks.vocabulary.loading")}</div>;

  const alvo = busca.trim().toLowerCase();
  const foto = filterValues || values;
  const lista = completa.filter((e) => casa(e, alvo, foto[e.term], filtro));
  const comRotulo = lista.filter((e) => foto[e.term]);
  const semRotulo = lista.filter((e) => !foto[e.term]).slice(0, MAX_TERMOS_NA_TELA);
  const visiveis = new Set([...comRotulo, ...semRotulo]);
  const escondidos = lista.length - visiveis.size;
  const secoes = emSecoes(lista.filter((e) => visiveis.has(e)), ordem, topicList);
  const duplicados = colisoes(values);

  return (
    <>
      <div className="mask-vocab-hint mono">
        {t("refine.masks.vocabulary.coreHint", {
          count: (nucleo.terms || []).length,
          total: (nucleo.vocabulary_total || 0).toLocaleString(localeUi()),
        })}
      </div>

      {sugestoes.length > 0 && (
        <div className="mask-vocab-suggest mono">
          {t("refine.masks.vocabulary.outsideCore")}
          {sugestoes.map((p) => (
            <button
              key={p}
              type="button"
              className="btn ghost"
              disabled={disabled}
              onClick={() => setExtras((atuais) => [...atuais, p])}
            >
              + {p}
            </button>
          ))}
        </div>
      )}

      {duplicados.length > 0 && (
        <div className="status-note status-note--warn mono" style={{ marginBottom: 8 }}>
          ⚠ {t("refine.masks.vocabulary.collision", { labels: duplicados.join(" · ") })}
        </div>
      )}

      {auditoria && auditoria.outside.length > 0 && (
        <div className="status-note status-note--warn mono" style={{ marginBottom: 8 }}>
          <span title={auditoria.outside.join(" · ")}>
            ⚠ {t("refine.masks.vocabulary.outsideTitle", { count: auditoria.outside.length })}{" "}
            {auditoria.outside.slice(0, 12).join(" · ")}
            {auditoria.outside.length > 12 && " …"}
          </span>{" "}
          <button
            type="button"
            className="btn ghost"
            style={{ fontSize: 11 }}
            disabled={disabled}
            onClick={() => onChange && auditoria.outside.forEach((termo) => onChange(termo, ""))}
          >
            {t("refine.masks.vocabulary.prune", { count: auditoria.outside.length })}
          </button>
        </div>
      )}

      {lista.length ? (
        <div style={labelGridStyle}>
          {secoes.map((secao) => (
            <React.Fragment key={secao.chave}>
              {ordem === "topic" && (
                <div className="mask-vocab-section mono">
                  {secao.topico == null ? (
                    t("refine.masks.vocabulary.extraSection")
                  ) : (
                    <>
                      <b>{numeroDeExibicao(secao.topico)}</b> {secao.rotulo}
                    </>
                  )}
                </div>
              )}
              {secao.entradas.map((entrada) => (
                <Termo
                  key={entrada.term}
                  entrada={entrada}
                  valor={values[entrada.term] || ""}
                  onChange={onChange}
                  onSubmit={onSubmit}
                  disabled={disabled}
                />
              ))}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div style={noteStyle}>{t("refine.masks.vocabulary.noMatch")}</div>
      )}

      {escondidos > 0 && (
        <div style={noteStyle}>{t("refine.masks.vocabulary.truncated", { count: escondidos })}</div>
      )}
    </>
  );
}

// Um termo: o canônico à esquerda, com o N ao lado, e o rótulo da máscara
// à direita. Campo vazio herda o canônico — mesmo contrato dos tópicos e
// dos metadados.
function Termo({ entrada, valor, onChange, onSubmit, disabled }) {
  const { t } = useTranslation("modeling");
  const titulo = entrada.extra
    ? t("refine.masks.vocabulary.extraTitle")
    : t("refine.masks.vocabulary.termTitle", {
        n: (entrada.n_docs || 0).toLocaleString(localeUi()),
        topics: (entrada.topic_ids || []).map(numeroDeExibicao).join(", "),
      });
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <span className="mask-meta-modality" title={titulo}>
        {entrada.term}
        {!entrada.extra && <span className="mask-meta-var-count"> {entrada.n_docs || 0}</span>}
      </span>
      <input
        className="input mono"
        style={{ flex: 1, minWidth: 0, fontSize: 12, padding: "4px 8px" }}
        placeholder={entrada.term}
        title={titulo}
        value={valor}
        disabled={disabled}
        onChange={(e) => onChange && onChange(entrada.term, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
      />
    </div>
  );
}

export { VocabularyScope, colisoes, contarTermos, emSecoes, montarLista, useVocabularyCore };
