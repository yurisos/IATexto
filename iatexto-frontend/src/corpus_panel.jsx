// corpus_panel.jsx — a aba "Corpus": o corpus inteiro, na ordem natural.
//
// É o "corpus em cores" do IRaMuTeQ no vocabulário deste app. O leitor é o
// mesmo dos textos representativos — mesma busca, mesma paginação de
// servidor, mesmos controles de marcação, mesma cópia normalizada —, e o
// que muda é a unidade da página: aqui o item é um TEXTO, e os documentos
// dele são blocos dentro do item, cada um formatado pelo tópico em que
// caiu.
//
// Três sinais dizem a que tópico um bloco pertence, e são três porque cada
// um falha sozinho:
//
//   - a faixa colorida na margem direita, que é o que se lê de relance e o
//     que funciona num bloco sem nenhuma palavra marcada;
//   - a tag com o número do tópico, que é o que se lê quando a pergunta é
//     "qual deles?" — e que leva ao tópico no clique;
//   - as palavras marcadas na cor do tópico do bloco, que é a mesma
//     convenção dos demais leitores.
//
// O bloco que a retenção da Etapa 03 excluiu não tem tópico: faixa neutra,
// tag dizendo por que ele está fora, e nenhuma marca. É o preto do
// IRaMuTeQ — o trecho continua na tela para o corpus lido ser o corpus
// inteiro.

import React from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import {
  BotaoDeFiltro,
  FiltroDeCorpusModal,
  filtroAtivo,
  useFiltroDeCorpus,
} from "./corpus_filter.jsx";
import { MenuDeDocumentos } from "./exports/documentos.jsx";
import { Pager, PAGE_SIZES_TABELA } from "./orchestration/primitives.jsx";
import { ComEmojis, ControlesDeMarcacao, estiloDeSpan, useMarcacao } from "./text_marks.jsx";
import { limparComEsc } from "./shortcuts.js";
import { LinhaDeMetadados, normalizarCopia, usePagina } from "./texts_panel.jsx";
import { TOPICO_OUTLIER, indiceDeTopicos } from "./topicos.js";

// Faixa das tabelas do app sem o 100 (textos demais numa página), mais 1 e 5
// para corpus de textos longos. Abre em 5.
const TAMANHOS_DE_PAGINA = [1, 5, ...PAGE_SIZES_TABELA.filter((n) => n < 100)];
const PAGINA_INICIAL_CORPUS = 5;
const COR_NEUTRA = "#8a9199";

// O que a tag do bloco diz e se ela leva a algum lugar.
//
// São três casos, não dois: o tópico (número de exibição, clicável), o não
// classificado (o ``-1`` do dado, sem destino — não existe painel de
// outliers) e o trecho que a retenção excluiu (sem tópico nenhum). Todos
// ocupam a MESMA largura, senão o texto de cada bloco começa numa coluna
// diferente e a leitura corrida se perde.
function tagDoBloco(bloco, indice, t) {
  if (bloco?.doc_id == null) {
    return { texto: t("corpus.excluded"), titulo: t("corpus.excludedTitle"), cor: null, ir: false };
  }
  if (Number(bloco.topic_n) === TOPICO_OUTLIER) {
    return {
      texto: String(TOPICO_OUTLIER),
      titulo: indice.rotulo(TOPICO_OUTLIER),
      cor: indice.cor(TOPICO_OUTLIER),
      ir: false,
    };
  }
  return {
    texto: indice.numeroFormatado(bloco.topic_n),
    titulo: t("corpus.openTopic", { topic: indice.titulo(bloco.topic_n) }),
    cor: indice.cor(bloco.topic_n),
    ir: true,
  };
}

// A tag, o texto marcado e a faixa colorida na margem — nesta ordem, que é
// a da tela: a faixa fica à DIREITA do documento, longe do rail de tópicos
// à esquerda, com que ela se confundia.
function BlocoDoTexto({ bloco, indice, marcacao, onSelecionarTopico }) {
  const { t } = useTranslation("results");
  const tag = tagDoBloco(bloco, indice, t);
  const cor = tag.cor || COR_NEUTRA;
  const spans = Array.isArray(bloco?.spans) ? bloco.spans : [];
  return (
    <div className="cpx-bloco" style={{ borderRightColor: cor }}>
      {tag.ir ? (
        <button
          type="button"
          className="cpx-bloco__tag"
          style={{ color: cor, borderColor: cor }}
          title={tag.titulo}
          onClick={() => onSelecionarTopico?.(bloco.topic_n)}
        >
          {tag.texto}
        </button>
      ) : (
        <span
          className={"cpx-bloco__tag is-inerte" + (tag.cor ? "" : " is-excluido")}
          style={tag.cor ? { color: cor, borderColor: cor } : undefined}
          title={tag.titulo}
        >
          {tag.texto}
        </span>
      )}
      <div className="cpx-bloco__texto">
        {spans.map((sp, i) => {
          const style = estiloDeSpan(sp?.marks, marcacao, cor, { texto: sp?.text });
          // Trecho sem estilo sai como texto puro — envolvê-lo num
          // ``span`` é o que fazia o Chromium exportar NBSP ao copiar.
          return style
            ? <span key={i} style={style}>{sp?.text ?? ""}</span>
            : <React.Fragment key={i}><ComEmojis texto={sp?.text} /></React.Fragment>;
        })}
      </div>
    </div>
  );
}

// A barra de composição do texto: uma fatia por tópico, proporcional aos
// blocos. Resume num relance o que só se saberia lendo o texto inteiro —
// se ele é coeso ou se atravessa meia dúzia de tópicos.
//
// A legenda é uma linha ao lado da barra, e não um ``title``: o balão
// nativo só aparece depois de cerca de um segundo parado, e uma barra que
// se percorre fatia a fatia precisa responder no instante do hover.
//
// A porcentagem flutua sobre a própria fatia, e não na legenda: é o
// número que a barra existe para dizer, e lê-lo não pode exigir levar o
// olho até o fim da linha. O nome do tópico, mais longo, fica na legenda.
function BarraDeComposicao({ composicao, indice }) {
  const { t } = useTranslation("results");
  const [ativa, setAtiva] = React.useState(null);
  const fatias = Array.isArray(composicao) ? composicao : [];
  if (fatias.length === 0) return null;
  const rotulo = (c) => (
    c.topic_n == null ? t("corpus.excluded") : indice.titulo(c.topic_n)
  );
  const emFoco = ativa == null ? null : fatias[ativa];
  const centroDaFatia = (i) => fatias
    .slice(0, i)
    .reduce((acc, c) => acc + c.share, fatias[i].share / 2) * 100;
  return (
    <>
      <div className="cpx-comp-wrap">
        <div
          className="cpx-comp"
          role="img"
          aria-label={t("corpus.compositionAria")}
          onMouseLeave={() => setAtiva(null)}
        >
          {fatias.map((c, i) => (
            <span
              key={i}
              className={"cpx-comp__fatia" + (ativa === i ? " is-ativa" : "")}
              style={{
                width: `${(c.share * 100).toFixed(2)}%`,
                background: c.topic_n == null ? COR_NEUTRA : indice.cor(c.topic_n),
              }}
              onMouseEnter={() => setAtiva(i)}
            />
          ))}
        </div>
        {emFoco && (
          <span className="cpx-comp__pct" style={{ left: `${centroDaFatia(ativa).toFixed(2)}%` }}>
            {t("corpus.compositionPct", { pct: (emFoco.share * 100).toFixed(0) })}
          </span>
        )}
      </div>
      <span className="cpx-comp__legenda">
        {emFoco && <span className="cpx-comp__nome">{rotulo(emFoco)}</span>}
      </span>
    </>
  );
}

// Um texto: cabeçalho (número, contagem de documentos, composição e
// variáveis) e os blocos em ordem natural.
//
// O número mostrado é o do dado MAIS UM, pela mesma razão que o tópico 0
// aparece como "1": o app conta a partir de um em tudo que o analista lê.
function TextoDoCorpus({ item, indice, marcacao, onSelecionarTopico }) {
  const { t } = useTranslation("results");
  const metadata = Array.isArray(item?.metadata) ? item.metadata : [];
  const blocos = Array.isArray(item?.blocks) ? item.blocks : [];
  return (
    <div className="cpx-texto">
      <div className="cpx-texto__head">
        <span className="cpx-texto__n">
          {t("corpus.textN", { n: (Number(item?.text_n) || 0) + 1 })}
        </span>
        <span className="cpx-texto__docs">{t("corpus.docCount", { count: item?.n_docs ?? 0 })}</span>
        <BarraDeComposicao composicao={item?.composition} indice={indice} />
      </div>
      {metadata.length > 0 && <LinhaDeMetadados itens={metadata} />}
      {blocos.map((b, i) => (
        <BlocoDoTexto
          key={i}
          bloco={b}
          indice={indice}
          marcacao={marcacao}
          onSelecionarTopico={onSelecionarTopico}
        />
      ))}
    </div>
  );
}

// Salto direto a um texto pelo número, no rodapé junto da paginação — é
// navegação, e navegação mora onde estão os botões de página.
//
// Traduz número de texto em número de PÁGINA, então respeita o tamanho de
// página corrente e continua certo depois de uma busca reduzir a lista —
// o salto é sobre a posição na lista exibida, não sobre o id do texto.
function SaltoParaTexto({ total, pageSize, onPage }) {
  const { t } = useTranslation("results");
  const [valor, setValor] = React.useState("");
  const saltar = (e) => {
    e.preventDefault();
    const n = parseInt(valor, 10);
    if (!Number.isFinite(n) || n < 1 || n > total) return;
    onPage(Math.floor((n - 1) / pageSize));
    setValor("");
  };
  return (
    <form className="cpx-salto" onSubmit={saltar}>
      <label htmlFor="cpx-salto-n">{t("corpus.goTo")}</label>
      <input
        id="cpx-salto-n"
        type="number"
        min={1}
        max={total || 1}
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        placeholder={t("corpus.goToPlaceholder")}
      />
    </form>
  );
}

// O resumo do topo: quantos textos a consulta corrente devolveu, e por
// que são esses. É UMA linha só — busca, filtro e corpus inteiro dizem a
// mesma coisa de três jeitos, e duas delas na tela ao mesmo tempo era o
// mesmo número escrito duas vezes.
function resumoDaConsulta(t, { p, total, ativo }) {
  if (p.debounced.trim()) return t("corpus.matchCount", { count: total });
  return ativo ? t("corpus.filteredCount", { count: total }) : t("corpus.summary", { count: total });
}

// O painel. ``onSelecionarTopico`` é o cross-click para o rail; sem ele as
// tags viram rótulos sem ação. ``headerSlot``: nó do cabeçalho da seção
// onde o resumo e a marcação vão, à direita do título; sem ele, ficam numa
// linha própria no topo do painel.
function CorpusPanel({ backend, availableTopics, projectId, onSelecionarTopico, headerSlot = null, acaoSlot = null }) {
  const { t } = useTranslation("results");
  const [marcacao, alternarMarcacao] = useMarcacao(projectId);
  const indice = React.useMemo(() => indiceDeTopicos(availableTopics), [availableTopics]);
  const corpoRef = React.useRef(null);

  const [filtro, setFiltro] = useFiltroDeCorpus(projectId, availableTopics);
  const [modalAberto, setModalAberto] = React.useState(false);
  const [facetas, setFacetas] = React.useState(null);
  const ativo = filtroAtivo(filtro);

  const fetchPage = React.useCallback(
    (opts) => backend.api.getCorpusTexts(projectId, { ...opts, filtro }),
    [backend, projectId, filtro],
  );
  // O filtro entra na chave da consulta, e não só no fetch: trocar de
  // recorte é trocar de universo, e a página tem de voltar para a
  // primeira — como acontece ao digitar na busca. Só os eixos entram: a
  // assinatura do modelo que o filtro carrega junto não muda consulta
  // nenhuma, e na chave ela faria a primeira página ser pedida duas vezes.
  const chave = `corpus:${projectId}:${JSON.stringify([
    filtro.topics, filtro.meta, filtro.minDocs, filtro.maxDocs, filtro.diversity,
  ])}`;
  const p = usePagina(fetchPage, chave, `corpus:${projectId}`, PAGINA_INICIAL_CORPUS);

  // As facetas são as mesmas para o projeto inteiro: uma leitura, na
  // primeira vez que o modal abre.
  React.useEffect(() => {
    if (!modalAberto || facetas) return;
    backend.api.getCorpusFacets(projectId).then(setFacetas).catch(() => setFacetas(null));
  }, [modalAberto, facetas, backend, projectId]);

  React.useEffect(() => { corpoRef.current?.scrollTo({ top: 0 }); }, [p.page]);

  const total = p.data?.total ?? 0;
  const itens = p.data?.items || [];
  const buscando = p.search !== p.debounced;
  const primeiraCarga = p.loading && !p.data;
  // A dica dentro do campo só existe enquanto a consulta corre: parada, ela
  // repetiria o resumo do topo.
  const dica = buscando || p.loading
    ? (p.search.trim() ? t("texts.searching") : t("texts.loading"))
    : " ";

  // O download leva o recorte da tela: a busca e o filtro de 4 eixos.
  // Com ``acaoSlot`` (a aba Corpus), ele fica ao lado do título da seção,
  // como nas outras vistas; sem, fecha a linha do topo.
  const download = (
    <MenuDeDocumentos
      backend={backend}
      conjunto="corpus"
      filtro={filtro}
      busca={p.debounced.trim()}
      total={total}
      bytesPorItem={p.data?.bytes_per_text}
    />
  );
  const topo = (
    <>
      <div className="txm__resumo">{resumoDaConsulta(t, { p, total, ativo })}</div>
      <ControlesDeMarcacao marcacao={marcacao} onAlternar={alternarMarcacao} />
      {!acaoSlot && download}
    </>
  );

  return (
    <div className="txm-painel cpx-painel">
      {headerSlot ? createPortal(topo, headerSlot) : <div className="txm__topo">{topo}</div>}
      {acaoSlot && createPortal(download, acaoSlot)}

      <div className="txm__search">
        <div className="cpx-busca">
          <BotaoDeFiltro ativo={ativo} onClick={() => setModalAberto(true)} />
          <input
            type="text"
            data-find
            placeholder={t("corpus.searchPlaceholder")}
            value={p.search}
            onChange={(e) => p.setSearch(e.target.value)}
            onKeyDown={limparComEsc(p.search, () => p.setSearch(""))}
          />
        </div>
        <div className="txm__hint">{dica}</div>
      </div>

      {modalAberto && (
        <FiltroDeCorpusModal
          facetas={facetas}
          indice={indice}
          topicos={availableTopics || []}
          filtro={filtro}
          onAplicar={(novo) => { setFiltro(novo); setModalAberto(false); }}
          onClose={() => setModalAberto(false)}
        />
      )}

      <div
        className={p.loading && p.data ? "txm__body is-stale" : "txm__body"}
        ref={corpoRef}
        onCopy={normalizarCopia}
      >
        {p.error && <div className="txm__error">⚠ {p.error}</div>}
        {primeiraCarga && !p.error && <div className="nota-painel nota-painel--compacta">{t("corpus.loading")}</div>}
        {!primeiraCarga && !p.error && !total && (
          <div className="txm__note">
            {p.debounced.trim() ? t("corpus.emptySearch") : t("corpus.empty")}
          </div>
        )}
        {!p.error && itens.map((item) => (
          <TextoDoCorpus
            key={item?.text_n}
            item={item}
            indice={indice}
            marcacao={marcacao}
            onSelecionarTopico={onSelecionarTopico}
          />
        ))}
      </div>

      {!p.error && total > 0 && (
        <Pager
          total={total}
          page={p.page}
          pageSize={p.pageSize}
          onPage={p.setPage}
          onPageSize={p.setPageSize}
          pageSizes={TAMANHOS_DE_PAGINA}
          extra={<SaltoParaTexto total={total} pageSize={p.pageSize} onPage={p.setPage} />}
        />
      )}
    </div>
  );
}

export { CorpusPanel };
