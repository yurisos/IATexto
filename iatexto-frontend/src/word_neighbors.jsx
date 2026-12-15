// word_neighbors.jsx — modal dos termos mais próximos de um termo do mapa
// semântico (Etapa 05), aberto pelo clique no termo.
//
// A proximidade é a do N-Simi da Etapa 06: o cosseno V3 nos vetores
// originais, centralizados (GET /results/embed/word-neighbors). O gráfico
// sai de uma projeção UMAP (2D/3D), então um vizinho da lista pode cair
// longe no mapa; o balão de ajuda do título do mapa avisa disso, e o
// subtítulo do modal diz em quantas dimensões o cosseno foi medido.
//
// Clicar num vizinho troca o modal para os vizinhos dele; a trilha guarda
// os termos anteriores para o "voltar".
//
// Uma consulta por termo e escopo: o pedido traz sempre o teto do seletor
// (100), e 10, 20 ou 50 são recortes dele no cliente. As respostas ficam em
// ``cache``, que o mapa mantém enquanto os dados dele não mudam: voltar,
// trocar a quantidade ou reabrir um termo não vai de novo ao backend.

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { FORMATOS_DE_TABELA, MenuDeDownload } from "./exports/menu_de_download.jsx";
import { baixarTabelas, rotuloDoExport, tabela } from "./exports/tabelas.js";
import { localeUi } from "./i18n/index.js";
import { TextsModal } from "./network/index.js";
import { SectionSwitch } from "./orchestration/primitives.jsx";
import { useVocabularyLabel } from "./vocabulary_mask.jsx";

const COR_TERMO = "#5f666d";
const QUANTIDADES = [10, 20, 50, 100];
const TETO = QUANTIDADES[QUANTIDADES.length - 1];

// Similaridade com três casas, no formato do idioma da interface.
function formatarSimilaridade(v) {
  return v.toLocaleString(localeUi(), { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

// Escala das barras: a fração da maior similaridade da lista exibida. O
// cosseno tem 0 com significado (nenhuma afinidade), então a barra diz
// "metade do mais próximo", e o último da lista não some só por ser o
// último, como no MinMax de antes. Negativo vira barra vazia.
function escalaDaLista(vizinhos) {
  const maior = Math.max(0, ...vizinhos.map((v) => v.similarity));
  return (s) => (maior > 0 ? Math.max(0, s / maior) * 100 : 0);
}

// Uma linha da lista: posição, termo (clicável), barra, valor e F.
function LinhaDoVizinho({ posicao, vizinho, largura, rotularTermo, mostrarFora, onAbrir, t }) {
  const fora = mostrarFora && !vizinho.in_map;
  return (
    <li className={"wnb__row" + (fora ? " is-out" : "")}>
      <span className="wnb__pos">{posicao}</span>
      <button type="button" className="wnb__termo" title={t("wordNeighbors.openNeighbor")} onClick={onAbrir}>
        {rotularTermo(vizinho.word)}
      </button>
      <span className="wnb__barra"><span style={{ width: `${largura}%` }} /></span>
      <span className="wnb__valor">{formatarSimilaridade(vizinho.similarity)}</span>
      <span className="wnb__f" title={t("wordNeighbors.freqTitle")}>F {vizinho.freq}</span>
      {mostrarFora && (
        <span className="wnb__fora" title={fora ? t("wordNeighbors.outOfMapTitle") : undefined}>
          {fora ? t("wordNeighbors.outOfMap") : ""}
        </span>
      )}
    </li>
  );
}

// Os ``k`` vizinhos listados em arquivo: posição, termo (e o rótulo, com
// máscara), cosseno, F e, no escopo do vocabulário, se o termo está no mapa.
function baixarVizinhos(backend, dados, k, rotularTermo, formato, escopo) {
  const exibidos = dados.neighbors.slice(0, k);
  const comRotulo = exibidos.some((v) => rotularTermo(v.word) !== v.word);
  const foraDoMapa = dados.scope === "vocabulario";
  const colunas = ["rank", "term", ...(comRotulo ? ["termLabel"] : []), "cosine", "occurrences", ...(foraDoMapa ? ["inMap"] : [])];
  const sim = rotuloDoExport("cols.yes");
  const nao = rotuloDoExport("cols.no");
  const linhas = exibidos.map((v, i) => [
    i + 1,
    v.word,
    ...(comRotulo ? [rotularTermo(v.word)] : []),
    v.similarity,
    v.freq,
    ...(foraDoMapa ? [v.in_map ? sim : nao] : []),
  ]);
  return baixarTabelas(backend, {
    vista: "neighbors",
    recorte: dados.word,
    parametros: [
      [rotuloDoExport("about.term"), dados.word],
      [rotuloDoExport("about.reference"), escopo],
      ["k", exibidos.length],
      ["dims", dados.dims],
    ],
    tabelas: [tabela("neighbors", colunas, linhas)],
  }, formato);
}

// ``filtros`` são os do mapa (minN, maxN, topN): definem
// quem está "no mapa". ``cache`` (um Map) guarda as respostas por escopo
// e termo; sem ele, o modal guarda as suas.
function WordNeighborsModal({ backend, word, filtros, cache, onClose }) {
  const { t } = useTranslation("viz");
  const rotularTermo = useVocabularyLabel();
  const [trilha, setTrilha] = useState([word]);
  const [k, setK] = useState(20);
  const [escopo, setEscopo] = useState("mapa");
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(null);
  const atual = trilha[trilha.length - 1];
  const anterior = trilha.length > 1 ? trilha[trilha.length - 2] : null;
  const pid = backend?.project?.id;
  const chaveFiltros = JSON.stringify(filtros ?? {});
  const [cacheProprio] = useState(() => new Map());
  const respostas = cache ?? cacheProprio;

  useEffect(() => {
    if (!pid) return undefined;
    const chave = `${escopo}\u0000${atual}`;
    const guardada = respostas.get(chave);
    if (guardada) {
      setDados(guardada);
      setErro(null);
      setCarregando(false);
      return undefined;
    }
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    backend.api
      .getWordNeighbors(pid, atual, { k: TETO, scope: escopo, ...(filtros ?? {}) })
      .then((r) => {
        respostas.set(chave, r);
        if (cancelado) return;
        setDados(r);
        setCarregando(false);
      })
      .catch((e) => {
        if (cancelado) return;
        setErro(e.message || String(e));
        setCarregando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [pid, atual, escopo, chaveFiltros, respostas]);

  const vigente = dados && dados.word === atual ? dados : null;
  const titulo = vigente
    ? t("wordNeighbors.title", { term: rotularTermo(atual), n: vigente.count, f: vigente.freq })
    : rotularTermo(atual);
  const subtitulo = vigente
    ? t("wordNeighbors.subtitle", { dims: vigente.dims })
    : t("wordNeighbors.subtitleLoading");

  let corpo;
  if (erro) corpo = <div className="txm__error">{t("wordNeighbors.loadError", { message: erro })}</div>;
  else if (!dados) corpo = <div className="nota-painel nota-painel--compacta">{t("wordNeighbors.loading")}</div>;
  else if (!dados.neighbors.length) corpo = <div className="nota-painel nota-painel--compacta">{t("wordNeighbors.empty")}</div>;
  else {
    const exibidos = dados.neighbors.slice(0, k);
    const largura = escalaDaLista(exibidos);
    corpo = (
      <ol className={"wnb" + (dados.scope === "vocabulario" ? " wnb--fora" : "")}>
        {exibidos.map((v, i) => (
          <LinhaDoVizinho
            key={v.word}
            posicao={i + 1}
            vizinho={v}
            largura={largura(v.similarity)}
            rotularTermo={rotularTermo}
            mostrarFora={dados.scope === "vocabulario"}
            onAbrir={() => setTrilha((tr) => [...tr, v.word])}
            t={t}
          />
        ))}
      </ol>
    );
  }

  return (
    <TextsModal
      title={titulo}
      subtitle={subtitulo}
      color={COR_TERMO}
      onClose={onClose}
      acaoDoTitulo={(!vigente || vigente.neighbors?.length > 0) && (
        <MenuDeDownload
          oQue={rotuloDoExport("names.neighbors")}
          aguardando={!vigente}
          dados={{
            formatos: FORMATOS_DE_TABELA,
            baixar: (formato) => baixarVizinhos(backend, vigente, k, rotularTermo, formato,
              t(vigente.scope === "vocabulario" ? "wordNeighbors.scopeAll" : "wordNeighbors.scopeMap")),
          }}
        />
      )}
    >
      <div className="txm__topo wnb__topo">
        {anterior != null && (
          <button
            type="button"
            className="wnb__voltar"
            title={t("wordNeighbors.backTitle", { word: rotularTermo(anterior) })}
            onClick={() => setTrilha((tr) => tr.slice(0, -1))}
          >
            ← {rotularTermo(anterior)}
          </button>
        )}
        <SectionSwitch
          options={[["mapa", t("wordNeighbors.scopeMap")], ["vocabulario", t("wordNeighbors.scopeAll")]]}
          value={escopo}
          onChange={setEscopo}
        />
        <SectionSwitch options={QUANTIDADES.map((q) => [q, String(q)])} value={k} onChange={setK} />
      </div>
      <div className={"txm__body" + (carregando && dados ? " is-stale" : "")}>{corpo}</div>
    </TextsModal>
  );
}

export { WordNeighborsModal };
