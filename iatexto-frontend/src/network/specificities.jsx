// specificities.jsx — vocabulário associado a um conjunto de documentos.
//
// Um conjunto dentro de uma referência que o contém (o período dentro do
// tópico, os documentos com uma categoria ou com um termo dentro do tópico
// ou do corpus) tem como vocabulário associado os termos sobrerrepresentados
// nele pelo χ² 2×2 da presença, com as margens da referência. A seção é uma
// só para todos os modais e vem em duas peças (``useSecaoDeEspecificidade``):
//
//   botão  "Vocabulário associado · N ▾" na linha do Destacar, que mostra e
//          esconde a faixa, com a frase completa no balão e, com um chip
//          escolhido, "filtrando termo ×";
//   faixa  os chips, na largura inteira, logo abaixo dessa linha. Numa
//          linha até a borda, com "+N" contando o que não coube; expandida
//          ("+N"), três linhas rolando por dentro, e "menos" volta a uma.
//
// Aberta ou fechada, uma ou três linhas: as duas escolhas ficam guardadas
// por projeto (``useExibicaoDoVocabulario``).
//
// A cor do chip é a da aba, mais forte quanto maior a significância; os
// asteriscos ficam no balão do chip, junto do n/N do termo na parte e do
// percentual esperado sem associação. Clicar num chip filtra os documentos pelo termo, que aparece no
// texto com o realce de termo procurado; clicar de novo solta.

import React from "react";
import { useTranslation } from "react-i18next";

import { FORMATOS_DE_TABELA, MenuDeDownload } from "../exports/menu_de_download.jsx";
import { baixarTabelas, rotuloDoExport, tabela } from "../exports/tabelas.js";
import { localeUi, percentual } from "../i18n/index.js";
import { useVocabularyLabel } from "../vocabulary_mask.jsx";

// O resultado de ``pedir`` (uma promessa de ``SpecificitiesResult``), pedido
// de novo quando ``chave`` muda. Sem ``pedir`` (o viewer exportado) ou com
// erro, ``null``: a seção não aparece.
function useEspecificidades(chave, pedir) {
  const [resultado, setResultado] = React.useState(null);
  const pedirRef = React.useRef(pedir);
  pedirRef.current = pedir;
  React.useEffect(() => {
    setResultado(null);
    if (!pedirRef.current) return undefined;
    let cancelado = false;
    Promise.resolve()
      .then(() => pedirRef.current())
      .then((res) => { if (!cancelado) setResultado(res); })
      .catch(() => { if (!cancelado) setResultado(null); });
    return () => { cancelado = true; };
  }, [chave]);
  return resultado;
}

// Especificidades de um modal de termo ou de variável, na aba ativa: a
// parte são os documentos com o alvo dentro do tópico da aba, ou do corpus
// inteiro na aba Corpus geral (``topicN`` nulo). O chip escolhido vale só
// para a aba em que foi escolhido: trocar de aba ou de alvo o solta.
function useChipsDoAlvo(backend, tipo, alvo, topicN, ativo = true) {
  const chave = `${tipo}:${topicN ?? "geral"}:${alvo}`;
  const pode = ativo && alvo && !backend?.standalone;
  const resultado = useEspecificidades(
    `${chave}:${pode}`,
    pode ? () => backend.api.getSpecificities(backend.project.id, topicN ?? null, tipo, alvo) : null,
  );
  const [escolha, setEscolha] = React.useState({ chave, termo: null });
  const termo = escolha.chave === chave ? escolha.termo : null;
  const escolher = React.useCallback((novo) => setEscolha({ chave, termo: novo }), [chave]);
  return { chave, resultado, termo, escolher };
}

function formatarChi2(valor) {
  return valor.toLocaleString(localeUi(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Balão de um chip na leitura n/N das tabelas de vocabulário: dos N
// documentos da referência com o termo do chip, n estão na parte ("12/20
// docs com "aluno" no tópico têm "escola""); o esperado sem associação é o
// peso da parte na referência, igual para todos os chips. ``rotulo`` é o
// termo do chip e ``alvo`` o do modal, já com as máscaras. Os parâmetros de
// proporção na parte e no resto seguem para en/es, que ainda têm o texto
// anterior.
function dicaDoChip(tm, rotulo, resultado, parte, resto, alvo, t) {
  const fora = resultado.reference - resultado.part;
  return t("specificity.chipTip", {
    n: tm.n.toLocaleString(localeUi()),
    N: tm.N.toLocaleString(localeUi()),
    termo: rotulo,
    onde: t(`specificity.where.${resto}`),
    naParte: t(`specificity.in.${parte}`, { alvo }),
    pct: percentual(tm.n, tm.N),
    pctEsperado: percentual(resultado.part, resultado.reference),
    pctParte: percentual(tm.n, resultado.part),
    nParte: tm.n.toLocaleString(localeUi()),
    daParte: t(`specificity.of.${parte}`),
    pctResto: percentual(tm.N - tm.n, fora),
    nResto: (tm.N - tm.n).toLocaleString(localeUi()),
    noResto: t(`specificity.rest.${resto}`),
    chi2: formatarChi2(tm.chi2),
    sig: tm.sig,
  });
}

// Quantos filhos de ``el`` estão na primeira linha. Recalcula quando a
// largura muda (janela, escala), para o "+N" contar o que de fato ficou de
// fora.
function useQuantosCabem(ref, dependencia) {
  const [cabem, setCabem] = React.useState(Infinity);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const medir = () => {
      const filhos = [...el.children];
      if (!filhos.length) return;
      const topo = filhos[0].offsetTop;
      setCabem(filhos.filter((f) => f.offsetTop === topo).length);
    };
    medir();
    const observador = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    observador?.observe(el);
    return () => observador?.disconnect();
  }, [dependencia]);
  return cabem;
}

// Como a seção aparece: ``visivel`` (o botão abre e fecha a faixa) e
// ``expandida`` (uma linha ou três). As duas escolhas valem por projeto,
// para todos os modais e abas, e voltam na próxima sessão, como a
// marcação (``useMarcacao`` em text_marks.jsx). Chave própria no
// localStorage: a da marcação é gravada inteira pelo painel de textos, que
// apagaria o que fosse escrito nela por aqui.
const EXIBICAO_PADRAO = { visivel: true, expandida: false };

function lerExibicao(chave) {
  try {
    const guardado = JSON.parse(localStorage.getItem(chave));
    return guardado && typeof guardado === "object"
      ? { ...EXIBICAO_PADRAO, ...guardado }
      : { ...EXIBICAO_PADRAO };
  } catch {
    return { ...EXIBICAO_PADRAO };
  }
}

function useExibicaoDoVocabulario(projectId) {
  const chave = `iatexto.vocabularioAssociado.${projectId}`;
  const [estado, setEstado] = React.useState(() => ({ chave, exibicao: lerExibicao(chave) }));
  if (estado.chave !== chave) setEstado({ chave, exibicao: lerExibicao(chave) });
  React.useEffect(() => {
    if (!projectId) return;
    try {
      localStorage.setItem(estado.chave, JSON.stringify(estado.exibicao));
    } catch {}
  }, [projectId, estado]);
  const alternar = React.useCallback((campo) => {
    setEstado((atual) => ({ ...atual, exibicao: { ...atual.exibicao, [campo]: !atual.exibicao[campo] } }));
  }, []);
  return [estado.exibicao, alternar];
}

// A faixa de chips. Os que a linha recolhida esconde saem também da ordem
// do Tab, para o foco não cair num chip invisível. "+N" expande para três
// linhas; "menos" volta a uma.
// O vocabulário associado em arquivo: a lista inteira, sobre e
// sub-representados, com n/N, o esperado sem associação e o χ². O "Sobre"
// leva a frase do botão, que diz o conjunto e a referência.
function baixarVocabularioAssociado(backend, resultado, alvo, dica, rotularTermo, formato) {
  const fracao = resultado.reference ? resultado.part / resultado.reference : 0;
  const comRotulo = [...resultado.terms, ...(resultado.under || [])].some((tm) => rotularTermo(tm.term) !== tm.term);
  const linha = (tm, sentido) => [
    tm.term,
    ...(comRotulo ? [rotularTermo(tm.term)] : []),
    rotuloDoExport(`cols.${sentido}`),
    tm.n,
    tm.N,
    Math.round(tm.N * fracao * 100) / 100,
    tm.chi2,
    tm.sig || null,
  ];
  const linhas = [
    ...resultado.terms.map((tm) => linha(tm, "over")),
    ...(resultado.under || []).map((tm) => linha(tm, "under")),
  ];
  const colunas = ["term", ...(comRotulo ? ["termLabel"] : []), "association", "nPart", "NRef", "expected", "chi2", "sig"];
  return baixarTabelas(backend, {
    vista: "associatedVocabulary",
    recorte: alvo,
    parametros: [
      [rotuloDoExport("about.set"), dica],
      [rotuloDoExport("about.reference"), resultado.reference],
      ["n", resultado.part],
    ],
    tabelas: [tabela("associated", colunas, linhas)],
  }, formato);
}

function FaixaDeChips({ resultado, parte, resto, alvo, cor, expandida, onExpandir, escolhido, onEscolher, backend, dica }) {
  const { t } = useTranslation("netui");
  const rotularTermo = useVocabularyLabel();
  const listaRef = React.useRef(null);
  const termos = resultado.terms;
  const cabem = useQuantosCabem(listaRef, termos);
  const ocultos = Math.max(0, termos.length - cabem);
  return (
    <div className="txm__espec" style={cor ? { "--cor-termo": cor } : undefined}>
      <div ref={listaRef} className={"txm__espec-lista" + (expandida ? " is-aberta" : "")}>
        {termos.map((tm, i) => {
          const ativo = tm.term === escolhido;
          const escondido = !expandida && i >= cabem;
          return (
            <button
              key={tm.term}
              type="button"
              className={`txm__termo is-n${tm.sig.length}` + (ativo ? " is-ativo" : "")}
              aria-pressed={ativo}
              tabIndex={escondido ? -1 : undefined}
              title={dicaDoChip(tm, rotularTermo(tm.term), resultado, parte, resto, alvo, t)}
              onClick={() => onEscolher(ativo ? null : tm.term)}
            >
              {rotularTermo(tm.term)}
            </button>
          );
        })}
      </div>
      {(expandida || ocultos > 0) && (
        <button type="button" className="txm__espec-mais" onClick={onExpandir}>
          {expandida ? t("specificity.less") : t("specificity.more", { count: ocultos })}
        </button>
      )}
    </div>
  );
}

// O botão da linha do Destacar, que mostra e esconde a faixa, e, com um
// chip escolhido, o filtro ativo (que segue valendo com a faixa fechada).
function BotaoDaSecao({ total, dica, visivel, onMostrar, escolhido, onEscolher, backend, resultado, alvo }) {
  const { t } = useTranslation("netui");
  const rotularTermo = useVocabularyLabel();
  return (
    <span className="txm__espec-botoes">
      <button
        type="button"
        className="txm__espec-rotulo"
        title={total ? dica : `${dica} ${t("specificity.empty")}`}
        aria-expanded={Boolean(total) && visivel}
        disabled={!total}
        onClick={onMostrar}
      >
        {t("specificity.label")}
        <span className="txm__espec-n">· {total.toLocaleString(localeUi())}</span>
        {total > 0 && <span aria-hidden="true">{visivel ? "▾" : "▸"}</span>}
      </button>
      {total > 0 && backend && !backend.standalone && (
        <MenuDeDownload
          oQue={rotuloDoExport("names.associatedVocabulary")}
          size={13}
          dados={{
            formatos: FORMATOS_DE_TABELA,
            baixar: (formato) => baixarVocabularioAssociado(backend, resultado, alvo, dica, rotularTermo, formato),
          }}
        />
      )}
      {escolhido && (
        <span className="txm__espec-filtro">
          {t("specificity.filtering")}
          <button
            type="button"
            className="txm__espec-pilula"
            title={t("specificity.clearFilter")}
            onClick={() => onEscolher(null)}
          >
            {rotularTermo(escolhido)} ×
          </button>
        </span>
      )}
    </span>
  );
}

// A seção de um modal: ``{ botao, faixa }``, os dois nulos quando a parte é
// vazia ou igual à referência (sem complemento não há o que comparar).
// ``parte`` ("period", "category" ou "term") e ``resto`` ("topic" ou
// "corpus") escolhem os textos do balão dos chips; ``alvo`` é o rótulo
// exibido do termo ou da categoria do modal (o período dispensa); ``dica``
// é o balão do botão; ``cor`` é a da aba; ``projectId`` guarda a exibição.
// ``backend`` (opcional) liga o download da lista na faixa.
function useSecaoDeEspecificidade({ projectId, chave, resultado, parte, resto, alvo, cor, dica, escolhido, onEscolher, backend = null }) {
  const [exibicao, alternar] = useExibicaoDoVocabulario(projectId);
  if (!resultado || !resultado.part || resultado.part >= resultado.reference) {
    return { botao: null, faixa: null };
  }
  const total = resultado.terms?.length ?? 0;
  return {
    botao: (
      <BotaoDaSecao
        total={total}
        dica={dica}
        visivel={exibicao.visivel}
        onMostrar={() => alternar("visivel")}
        escolhido={escolhido}
        onEscolher={onEscolher}
        backend={backend}
        resultado={resultado}
        alvo={alvo}
      />
    ),
    faixa: total && exibicao.visivel ? (
      <FaixaDeChips
        key={chave}
        resultado={resultado}
        parte={parte}
        resto={resto}
        alvo={alvo}
        cor={cor}
        expandida={exibicao.expandida}
        onExpandir={() => alternar("expandida")}
        escolhido={escolhido}
        onEscolher={onEscolher}
        backend={backend}
        dica={dica}
      />
    ) : null,
  };
}

export { useChipsDoAlvo, useEspecificidades, useSecaoDeEspecificidade };
