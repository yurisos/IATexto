// texts_panel.jsx — a lista de textos representativos.
//
// Uma peça só, usada pelos modais que as redes abrem e pela aba de textos
// representativos da Etapa 07. A aba não é outra coisa: é o mesmo painel
// sem a moldura flutuante. Duplicado em dois arquivos, já havia divergido
// em fonte, paginação e marcação, e cada correção precisava ser feita
// duas vezes.
//
// A paginação é do SERVIDOR: cada página pede a sua janela e recebe o
// total exato. Buscar cinquenta para exibir cinco, e refazer a consulta
// inteira ao passar do fim, remontava no backend tudo o que já havia
// mandado.
//
// Cabeçalho fora do que rola, corpo rolando: marcadores e busca são o que
// se ajusta ENQUANTO se lê, e voltar ao topo da lista para desligar o
// itálico é o que os tornava inúteis num texto longo.

import React from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { decimal } from "./i18n/index.js";

import { useMetadataLabel } from "./metadata_mask.jsx";
import { Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA } from "./orchestration/primitives.jsx";
import { limparComEsc } from "./shortcuts.js";
import { ComEmojis, ControlesDeMarcacao, estiloDeSpan, useMarcacao } from "./text_marks.jsx";

const DEFAULT_PAGE_SIZE = PAGE_SIZE_TABELA;
// Metadados visíveis por documento antes do "+N". O comprimento de cada
// rótulo já vem limitado do backend; o que sobra é a QUANTIDADE — num
// corpus com quinze variáveis a linha ocupava mais altura que o texto.
const META_VISIVEIS = 6;
// Debounce da busca — evita disparar uma consulta por tecla digitada.
const SEARCH_DEBOUNCE_MS = 500;

const numero = (v, casas = 2) =>
  v != null && v !== "" && Number.isFinite(Number(v)) ? decimal(v, casas) : null;

// Troca espaço inseparável por espaço normal nos dois sabores da área de
// transferência.
//
// Ao serializar uma seleção para ``text/html``, o Chromium converte em
// ``&nbsp;`` o espaço que ele julga colapsável — colar no Word rendia "°"
// no lugar de cada espaço, embora ``getSelection().toString()`` (o sabor
// ``text/plain``) viesse limpo. Fundir os trechos sem marca tirou a causa
// mais comum; isto garante o resultado mesmo se o serializador decidir
// converter outro espaço, e não depende de qual navegador embala o app.
//
// Reconstrói o HTML a partir da própria seleção, então negrito, itálico e
// sublinhado das marcas continuam chegando ao Word.
// O ``preventDefault`` só acontece depois de os dois sabores entrarem na
// área de transferência: qualquer tropeço no caminho cai no ``catch`` sem
// ter cancelado nada, e o navegador copia do jeito dele. O pior caso passa
// a ser o comportamento de antes, nunca uma cópia vazia.
function normalizarCopia(evento) {
  const selecao = window.getSelection();
  if (!selecao || selecao.isCollapsed || !evento.clipboardData) return;
  try {
    const molde = document.createElement("div");
    molde.appendChild(selecao.getRangeAt(0).cloneContents());
    evento.clipboardData.setData("text/html", molde.innerHTML.replace(/&nbsp;|\u00a0/g, " "));
    evento.clipboardData.setData("text/plain", selecao.toString().replace(/\u00a0/g, " "));
    evento.preventDefault();
  } catch {
    /* deixa o navegador copiar normalmente */
  }
}

// Os metadados que cabem na linha recolhida, na ordem em que vieram.
// Os associados pelo χ² têm prioridade na ESCOLHA (são os que explicam
// por que o documento está neste tópico), mas não na exibição: reordenar
// por associação fazia a mesma variável mudar de lugar de um documento
// para outro, e a linha deixava de ser comparável entre textos.
function metadadosVisiveis(itens, aberta) {
  if (aberta || itens.length <= META_VISIVEIS) return itens;
  const indices = itens.map((_, i) => i);
  indices.sort((a, b) => (itens[b]?.associated ? 1 : 0) - (itens[a]?.associated ? 1 : 0));
  return indices.slice(0, META_VISIVEIS).sort((a, b) => a - b).map((i) => itens[i]);
}

// A linha de metadados de um documento, sempre na mesma ordem de
// variáveis, separadas por vírgula. O que passa de ``META_VISIVEIS`` fica
// atrás de um "+N" que abre no clique. Recolhida por padrão: quem lê os
// textos quer o texto, não o cabeçalho.
//
// A máscara de metadado entra só no texto exibido; o ``title`` fica com o
// rótulo canônico, que é a única forma de saber que modalidade está por
// baixo quando há máscara ativa.
function LinhaDeMetadados({ itens }) {
  const { t } = useTranslation("results");
  const rotular = useMetadataLabel();
  const [aberta, setAberta] = React.useState(false);
  const ocultos = itens.length - META_VISIVEIS;
  const visiveis = React.useMemo(() => metadadosVisiveis(itens, aberta), [itens, aberta]);
  return (
    <div className="txm-item__meta">
      {visiveis.map((m, i) => (
        <span key={i} className={m?.associated ? "is-associated" : undefined} title={m?.value ?? ""}>
          {rotular(m?.value ?? "")}
        </span>
      ))}
      {ocultos > 0 && (
        <button type="button" className="txm-item__meta-mais" onClick={() => setAberta(!aberta)}>
          {aberta ? t("texts.less") : `+${ocultos}`}
        </button>
      )}
    </div>
  );
}

// Um documento: rank e escores, a linha de metadados e o texto marcado.
// Metadado que o χ² associou ao tópico sai mais escuro.
//
// ``topicTagOf`` só produz algo quando o item carrega ``doc_topic_n``: na
// aba "Corpus geral", onde não há escore de tópico nenhum, e no tópico
// inicial do dendrograma pré-fusão, cujos documentos estão hoje em
// tópicos diferentes. Uma tag com o tópico atual do documento — inclusive
// "Não classificado" — situa cada texto sem trocar de tela. Sem escore
// combinado, o N-TF-IDF sozinho (o pré-fusão) ganha a linha dele.
function TextItem({ item, color, marcacao, comCor, topicTagOf }) {
  const { t } = useTranslation("results");
  const metadata = Array.isArray(item?.metadata) ? item.metadata : [];
  const spans = Array.isArray(item?.spans) ? item.spans : [];
  const escore = numero(item?.score, 3);
  const soTfidf = escore == null ? numero(item?.score_tfidf, 3) : null;
  const tag = item?.doc_topic_n != null ? topicTagOf?.(item.doc_topic_n) : null;
  return (
    <div className="txm-item">
      <div className="txm-item__head">
        <span style={{ color, fontWeight: 700 }}>#{item?.rank} · doc {item?.doc_id == null ? "·" : Number(item.doc_id) + 1}</span>
        {escore != null && (
          <span>
            {t("texts.scoreLine", {
              tfidf: numero(item?.score_tfidf) ?? "",
              simi: numero(item?.score_simi) ?? "",
              chi2: numero(item?.score_chi2) ?? "",
              score: escore,
            })}
          </span>
        )}
        {soTfidf != null && <span>{t("texts.tfidfLine", { tfidf: soTfidf })}</span>}
        {tag && (
          <span className="txm-item__topictag" style={{ color: tag.color, borderColor: tag.color }}>
            {tag.label}
          </span>
        )}
        {item?.out_of_window && <span className="txm-item__fora">{t("texts.outOfWindow")}</span>}
      </div>
      {metadata.length > 0 && <LinhaDeMetadados itens={metadata} />}
      <div className="txm-item__text">
        {spans.map((sp, i) => {
          const style = estiloDeSpan(sp?.marks, marcacao, color, { comCor, texto: sp?.text });
          // Trecho sem estilo sai como texto puro. Envolvê-lo num ``span``
          // não mudava nada na tela e criava um elemento por palavra e por
          // espaço — é o que fazia o Chromium exportar NBSP ao copiar.
          return style
            ? <span key={i} style={style}>{sp?.text ?? ""}</span>
            : <React.Fragment key={i}><ComEmojis texto={sp?.text} /></React.Fragment>;
        })}
      </div>
    </div>
  );
}

// Busca, paginação e carga. ``fetchPage`` recebe {search, offset, limit,
// signal} e devolve a resposta do backend; ``fetchKey`` identifica a
// consulta corrente e, ao mudar (troca de aba, outro nó), volta para a
// primeira página; ``resetKey`` identifica o alvo e, só ele, descarta a
// lista já carregada.
function usePagina(fetchPage, fetchKey, resetKey, tamanhoInicial = DEFAULT_PAGE_SIZE) {
  const [search, setSearch] = React.useState("");
  const [debounced, setDebounced] = React.useState("");
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(tamanhoInicial);
  const [data, setData] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [search]);

  React.useEffect(() => { setPage(0); }, [fetchKey, debounced, pageSize]);

  // Só trocar de alvo descarta a lista anterior. Buscar, paginar e trocar
  // de aba não: o conteúdo antigo fica no lugar até o novo chegar, e é
  // isso que segura o tamanho do painel. A aba é o mesmo termo visto por
  // outro tópico, então mostrá-la esmaecida no intervalo não engana.
  React.useEffect(() => { setData(null); }, [resetKey ?? fetchKey]);

  // Trocar de página, de aba ou digitar na busca abandona a consulta
  // anterior. O ``abort`` libera a conexão na hora e evita baixar e
  // parsear uma resposta que ninguém vai ler.
  React.useEffect(() => {
    if (!fetchPage) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchPage({ search: debounced, offset: page * pageSize, limit: pageSize, signal: controller.signal })
      .then((res) => { if (!controller.signal.aborted) { setData(res); setLoading(false); } })
      .catch((e) => {
        if (controller.signal.aborted || e?.name === "AbortError") return;
        setError(e.message || String(e));
        setLoading(false);
      });
    return () => controller.abort();
  }, [fetchKey, debounced, page, pageSize]);

  return {
    search, setSearch, debounced,
    page, setPage, pageSize, setPageSize,
    data, error, loading,
  };
}

// ``onData`` recebe cada resposta do backend; ``extras`` são controles a
// mais na linha do topo, antes dos de marcação (ou uma função que os
// desenha a partir da consulta corrente, ``{ busca, total, data }``: o
// download dos documentos precisa dela); ``faixa`` é uma linha
// inteira logo abaixo dela, antes da busca (os chips do vocabulário
// associado).
//
// O painel. ``comCor`` desliga o destaque por convergência (a caixa ao lado
// de "Destacar"); hoje todos os modais o mostram, inclusive os de termo,
// em que o termo procurado passa a ter contorno em vez de fundo.
// ``emptyLabel`` sem valor cai no texto padrão traduzido do namespace.
//
// ``itemUnico`` é o painel servindo UM documento — o clique num ponto do
// mapa UMAP. Some a busca (buscar dentro de um texto é o Ctrl+F do
// navegador) e some a paginação (não há segunda página); fica o que
// importa ali, que são os controles de marcação sobre o texto marcado.
//
// ``headerSlot``: nó do cabeçalho da seção (a aba da Etapa 08) onde o
// resumo e os controles de marcação vão, à direita do título. Sem ele,
// como nos modais, ficam numa linha própria no topo do painel.
function TextsPanel({
  headerSlot = null,
  fetchPage,
  fetchKey,
  resetKey,
  color = "#5a7a8c",
  emptyLabel = null,
  projectId,
  comCor = true,
  semMarcacao = false,
  itemUnico = false,
  resumo,
  className = "",
  topicTagOf,
  onData,
  extras = null,
  faixa = null,
}) {
  const { t } = useTranslation("results");
  const [marcacao, alternarMarcacao] = useMarcacao(projectId);
  const p = usePagina(fetchPage, fetchKey, resetKey);
  const corpoRef = React.useRef(null);

  // Volta ao topo da lista a cada página — sem isso a leitura recomeça no
  // meio do texto onde a rolagem tinha parado.
  React.useEffect(() => { corpoRef.current?.scrollTo({ top: 0 }); }, [p.page, fetchKey]);

  // Quem monta o painel pode precisar da resposta além da lista: o modal
  // de coocorrência tira dela as duas contagens do título.
  React.useEffect(() => { onData?.(p.data); }, [p.data]);

  const total = p.data?.total ?? 0;
  const itens = p.data?.items || [];
  const buscando = p.search !== p.debounced;
  // Só a primeira carga esvazia o corpo; as seguintes reaproveitam a lista
  // anterior esmaecida, para o painel não encolher e voltar a crescer.
  const primeiraCarga = p.loading && !p.data;
  const dica = buscando || p.loading
    ? (p.search.trim() ? t("texts.searching") : t("texts.loading"))
    : (p.debounced.trim() ? t("texts.matchCount", { count: total }) : " ");

  const topo = (
    <>
      {resumo ? <div className="txm__resumo">{resumo(total, p.debounced.trim())}</div> : null}
      {p.data?.amostra ? (
        <div className="txm__resumo">
          {t("texts.packageSample", { n: p.data.amostra.incluidos, total: p.data.amostra.total })}
        </div>
      ) : null}
      <ControlesDeMarcacao
        marcacao={marcacao}
        onAlternar={alternarMarcacao}
        comCor={comCor}
        oculto={semMarcacao}
      />
      {typeof extras === "function" ? extras({ busca: p.debounced.trim(), total, data: p.data }) : extras}
    </>
  );

  return (
    <div className={`txm-painel ${className}`.trim()}>
      {headerSlot ? createPortal(topo, headerSlot) : <div className="txm__topo">{topo}</div>}
      {faixa}

      {!itemUnico && (
        <div className="txm__search">
          <input
            type="text"
            data-find
            placeholder={t("texts.searchPlaceholder")}
            value={p.search}
            onChange={(e) => p.setSearch(e.target.value)}
            onKeyDown={limparComEsc(p.search, () => p.setSearch(""))}
          />
          <div className="txm__hint">{dica}</div>
        </div>
      )}

      <div
        className={p.loading && p.data ? "txm__body is-stale" : "txm__body"}
        ref={corpoRef}
        onCopy={normalizarCopia}
      >
        {p.error && <div className="txm__error">⚠ {p.error}</div>}
        {primeiraCarga && !p.error && <div className="nota-painel nota-painel--compacta">{t("texts.loadingTexts")}</div>}
        {!primeiraCarga && !p.error && !total && (
          <div className="txm__note">
            {p.debounced.trim() ? t("texts.emptySearch") : (emptyLabel ?? t("texts.empty"))}
          </div>
        )}
        {!p.error && itens.map((item, i) => (
          <TextItem
            key={item?.doc_id ?? i}
            item={item}
            color={color}
            marcacao={marcacao}
            comCor={comCor}
            topicTagOf={topicTagOf}
          />
        ))}
      </div>

      {!p.error && !itemUnico && total > 0 && (
        <Pager
          total={total}
          page={p.page}
          pageSize={p.pageSize}
          onPage={p.setPage}
          onPageSize={p.setPageSize}
          pageSizes={PAGE_SIZES_TABELA}
        />
      )}
    </div>
  );
}

// ``LinhaDeMetadados``, ``normalizarCopia`` e ``usePagina`` saem daqui
// para a aba "Corpus" (``corpus_panel.jsx``), que é o mesmo leitor com
// outra unidade de página: lá o item é um TEXTO e os documentos são
// blocos dentro dele. Reimplementá-los é como este arquivo e o modal das
// redes começaram — duplicados, divergindo em fonte, paginação e
// marcação, com cada correção feita duas vezes.
export { LinhaDeMetadados, TextsPanel, normalizarCopia, usePagina };
