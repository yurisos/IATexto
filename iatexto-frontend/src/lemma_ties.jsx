// lemma_ties.jsx — o modal de divergências entre idiomas da Etapa 03.
//
// Em corpus multilíngue a mesma forma de superfície pode virar tokens
// diferentes em cada idioma: "genes" reduz a "gene" em português e fica
// "genes" em francês. O mapper global — o único que chega às etapas
// seguintes — precisa afirmar UM token, e afirmar o errado quebra a
// marcação inline no idioma contrariado.
//
// A política padrão é **ignorar**: a forma em conflito não é reduzida
// em idioma algum, o que faz todos concordarem. Este modal existe para o
// caso em que o usuário prefere unificar — e é só isso que ele grava, forma
// a forma. Por isso o estado persistido guarda apenas os DESVIOS do padrão.
//
// Duas regras de comportamento que vieram de decisão dele, não de gosto:
//
// 1. **Nunca abre sozinho.** Quem não quer mexer em lema nenhum não pode ser
//    interrompido por um modal a cada execução.
// 2. **Confirmar é o único caminho de escrita.** Mexer nas escolhas e fechar
//    no X não muda nada — nem o resultado, nem a invalidação do
//    pré-processamento. E confirmar sem ter mudado nada também não invalida,
//    porque o conjunto gravado é igual ao anterior.
//
// A comparação por trás da lista é do TOKEN EFETIVO (lema + stem), não do
// lema: com a stemização ligada o Snowball roda depois do lema e é ele quem
// decide o token final. Ver ``formas_divergentes`` no backend.

import { useMemo, useState } from "react";
import { useLayer } from "./layers.js";
import { useTranslation } from "react-i18next";
import { Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA } from "./orchestration/primitives.jsx";
import { localeUi } from "./i18n/index.js";
import { nomeIdioma } from "./lang_select.jsx";
import { limparComEsc } from "./shortcuts.js";

const TAMANHOS_PAGINA = PAGE_SIZES_TABELA;

// Os idiomas que aparecem em alguma divergência, na ordem em que surgem.
function idiomasDosEmpates(ties) {
  const vistos = [];
  for (const t of ties) {
    for (const lg of Object.keys(t.tokens || {})) {
      if (!vistos.includes(lg)) vistos.push(lg);
    }
  }
  return vistos;
}

// Candidatos de uma forma: os tokens distintos que os idiomas produzem,
// cada um com a lista de quem o produz. Dois idiomas podem chegar ao mesmo
// token e ainda assim a forma divergir (basta um terceiro discordar), então
// agrupar por token evita oferecer a mesma opção duas vezes.
function candidatos(tokens) {
  const porToken = new Map();
  for (const [lg, token] of Object.entries(tokens || {})) {
    if (!porToken.has(token)) porToken.set(token, []);
    porToken.get(token).push(lg);
  }
  return [...porToken.entries()].map(([token, linguas]) => ({ token, linguas }));
}

// Uma linha da tabela: a forma, quanto ela pesa e as opções de token.
function LinhaEmpate({ tie, escolha, onEscolher }) {
  const { t } = useTranslation("lang");
  const opcoes = candidatos(tie.tokens);
  return (
    <tr>
      <td style={{ fontFamily: "var(--mono)" }}>{tie.forma}</td>
      <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
        {tie.ocorrencias.toLocaleString(localeUi())}
      </td>
      <td>
        <div className="chips" style={{ gap: 4 }}>
          <button
            type="button"
            className={"chip" + (escolha ? "" : " selected")}
            title={t("ties.ignoreTitle")}
            onClick={() => onEscolher(null)}
          >
            {t("ties.ignore")}
          </button>
          {opcoes.map(({ token, linguas }) => (
            <button
              type="button"
              key={token}
              className={"chip" + (escolha === token ? " selected" : "")}
              title={t("ties.unifyInTitle", {
                token,
                languages: linguas.map(nomeIdioma).join(", "),
              })}
              onClick={() => onEscolher(token)}
            >
              {token}
              <span style={{ color: "var(--ink-4)", marginLeft: 4, fontSize: 10 }}>
                {linguas.join("/")}
              </span>
            </button>
          ))}
        </div>
      </td>
    </tr>
  );
}

export function LemmaTiesModal({ empates, escolhas, onConfirmar, onFechar }) {
  const { t } = useTranslation("lang");
  const ties = empates?.ties || [];
  // O rascunho nasce das escolhas gravadas — reabrir o modal traz as
  // últimas decisões, e nada sai daqui sem passar pelo Confirmar.
  const [rascunho, setRascunho] = useState(() => ({ ...(escolhas || {}) }));
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(PAGE_SIZE_TABELA);

  useLayer(onFechar);

  const idiomas = useMemo(() => idiomasDosEmpates(ties), [ties]);
  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return termo ? ties.filter((t) => t.forma.includes(termo)) : ties;
  }, [ties, busca]);
  const visiveis = filtradas.slice(pagina * porPagina, (pagina + 1) * porPagina);

  const definir = (forma, token) =>
    setRascunho((atual) => {
      const proximo = { ...atual };
      if (token === null) delete proximo[forma];
      else proximo[forma] = token;
      return proximo;
    });

  // Ação em massa sobre as formas LISTADAS (o filtro de busca vale), porque
  // é assim que uma decisão por idioma costuma ser tomada: "as que sobraram
  // em francês, unifica todas pelo português".
  const unificarPor = (lingua) =>
    setRascunho((atual) => {
      const proximo = { ...atual };
      for (const t of filtradas) {
        const token = t.tokens?.[lingua];
        if (token) proximo[t.forma] = token;
      }
      return proximo;
    });

  const desconsiderarTodas = () =>
    setRascunho((atual) => {
      const proximo = { ...atual };
      for (const t of filtradas) delete proximo[t.forma];
      return proximo;
    });

  const unificadas = Object.keys(rascunho).length;
  const mudou = useMemo(() => {
    const antes = escolhas || {};
    const chaves = new Set([...Object.keys(antes), ...Object.keys(rascunho)]);
    for (const k of chaves) if (antes[k] !== rascunho[k]) return true;
    return false;
  }, [escolhas, rascunho]);

  return (
    <div
      style={{
        position: "fixed",
        top: "var(--topbar-h)",
        right: 0,
        bottom: 0,
        left: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 300,
        background: "rgba(0,0,0,0.3)",
        backdropFilter: "blur(2px)",
      }}
      onClick={onFechar}
    >
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--line-strong)",
          borderRadius: "var(--radius-md)",
          width: "var(--modal-g)",
          maxHeight: "82vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 8px 32px rgba(26,20,22,0.2)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--line)",
            fontFamily: "var(--mono)",
            fontSize: 11,
            textTransform: "uppercase",
            letterSpacing: "0.1em",
            color: "var(--ink-3)",
            fontWeight: 600,
          }}
        >
          {t("ties.title", { count: empates?.total?.toLocaleString(localeUi()) || 0 })}
        </div>

        <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
          <p style={{ fontSize: 11, color: "var(--ink-4)", margin: "0 0 8px" }}>
            {t("ties.intro")}
          </p>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="search"
              className="input mono"
              style={{ width: 200, fontSize: 12 }}
              data-find
              placeholder={t("ties.searchPlaceholder")}
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setPagina(0);
              }}
              onKeyDown={limparComEsc(busca, () => {
                setBusca("");
                setPagina(0);
              })}
            />
            <span style={{ fontSize: 11, color: "var(--ink-4)" }}>
              {t("ties.unifyListedBy", { count: filtradas.length })}
            </span>
            <div className="chips" style={{ gap: 4 }}>
              {idiomas.map((lg) => (
                <button
                  type="button"
                  key={lg}
                  className="chip"
                  title={t("ties.adoptTokenTitle", { language: nomeIdioma(lg) })}
                  onClick={() => unificarPor(lg)}
                >
                  {nomeIdioma(lg)}
                </button>
              ))}
              <button
                type="button"
                className="chip"
                title={t("ties.ignoreAllTitle")}
                onClick={desconsiderarTodas}
              >
                {t("ties.ignoreAll")}
              </button>
            </div>
          </div>
        </div>

        <div className="app-table-wrap" style={{ flex: 1, overflowY: "auto" }}>
          <table className="app-table app-table--zebra">
            <thead>
              <tr>
                <th>{t("ties.colForm")}</th>
                <th style={{ textAlign: "right" }} title={t("ties.colOccurrencesTitle")}>
                  {t("ties.colOccurrences")}
                </th>
                <th>{t("ties.colResultingToken")}</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((tie) => (
                <LinhaEmpate
                  key={tie.forma}
                  tie={tie}
                  escolha={rascunho[tie.forma]}
                  onEscolher={(token) => definir(tie.forma, token)}
                />
              ))}
            </tbody>
          </table>
          {filtradas.length === 0 && (
            <div
              style={{
                padding: 18,
                fontFamily: "var(--mono)",
                fontSize: 12,
                color: "var(--ink-4)",
                fontStyle: "italic",
              }}
            >
              {busca ? t("ties.emptySearch", { query: busca }) : t("ties.emptyNone")}
            </div>
          )}
        </div>

        {filtradas.length > porPagina && (
          <Pager
            className="pager--modal"
            total={filtradas.length}
            page={pagina}
            pageSize={porPagina}
            onPage={setPagina}
            onPageSize={(n) => {
              setPorPagina(n);
              setPagina(0);
            }}
            pageSizes={TAMANHOS_PAGINA}
          />
        )}

        <div
          style={{
            padding: "8px 16px",
            borderTop: "1px solid var(--line)",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span style={{ fontSize: 11, color: "var(--ink-4)", flex: 1 }}>
            {unificadas === 0
              ? t("ties.footerNoneUnified")
              : t("ties.unified", {
                  count: unificadas,
                  formatted: unificadas.toLocaleString(localeUi()),
                })}
            {empates?.ties?.length < empates?.total
              ? t("ties.showingMostFrequent", { count: empates.ties.length })
              : ""}
          </span>
          <button type="button" className="chip" onClick={onFechar}>
            {t("ties.cancel")}
          </button>
          <button
            type="button"
            className={"chip" + (mudou ? " selected" : "")}
            disabled={!mudou}
            title={mudou ? t("ties.confirmTitle") : t("ties.noChangesTitle")}
            onClick={() => {
              onConfirmar(rascunho);
              onFechar();
            }}
          >
            {t("ties.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
