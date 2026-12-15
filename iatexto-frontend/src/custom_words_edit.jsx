// custom_words_edit.jsx — as duas listas de palavras do usuário da Etapa 03:
// stopwords personalizadas e palavras a preservar.
//
// Com muitas palavras, os chips inline tomavam a etapa inteira. Aqui elas
// viram um botão por lista (``CustomWordsSummary``) e um modal
// com uma aba por lista, na estética do editor de correções de lema.
//
// As listas moram na configuração do projeto, não num arquivo à parte: toda
// edição vai direto para ``onChange`` e é gravada na hora, como era com os
// chips. Não há rascunho a confirmar — o rascunho com revisão em bloco é o
// da Etapa 04, onde as marcações nascem das tabelas.
//
// As regras de alcance não são iguais nas duas listas, e o texto de cada aba
// diz qual vale: stopword escrita como lema remove o grupo, escrita como
// forma remove só ela; palavra a preservar é sempre literal.

import { useMemo, useState } from "react";
import { useLayer } from "./layers.js";
import { useTranslation } from "react-i18next";
import { Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA } from "./orchestration/primitives.jsx";
import { useDialogs } from "./ui_dialogs.jsx";
import { limparComEsc } from "./shortcuts.js";
import { baixarTexto, nomeDeArquivo } from "./exports/arquivos.js";
import { lerListaDePalavras, listaEmCsv, listaEmTxt, textoDoArquivo } from "./exports/listas_de_palavras.js";
import { BotaoDeEnvio, MenuDeDownload } from "./exports/menu_de_download.jsx";

const TAMANHOS_PAGINA = PAGE_SIZES_TABELA;

// Separa por vírgula, quebra de linha ou ponto e vírgula. A quebra de linha
// é o que permite colar uma coluna de planilha ou um .txt de uma vez.
export function separarPalavras(bruto) {
  return (bruto || "")
    .split(/[,;\n\r]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
}

const LISTAS = {
  stop: { chave: "customStopwords", cor: "var(--accent)", marca: "" },
  keep: { chave: "customKeepwords", cor: "#1f5b34", marca: "✓ " },
};

// O gatilho do modal naquela aba, no lugar dos chips. Aparece SELECIONADO
// quando a lista tem palavras — a mesma leitura dos chips de fonte ("isto
// está em vigor") —, e as palavras em si ficam na dica, não na tela. As
// cores são as da Etapa 04: carmim tira a palavra, verde a mantém.
export function CustomWordsSummary({ tipo, palavras, onEditar, disabled }) {
  const { t } = useTranslation("preparation");
  const n = palavras.length;
  return (
    <button
      type="button"
      className={`chip chip--${tipo}` + (n ? " selected" : "")}
      onClick={onEditar}
      disabled={disabled}
      title={n ? palavras.join(", ") : t(`preproc.customWords.editTitle.${tipo}`)}
    >
      {t(`preproc.customWords.button.${tipo}`)}
    </button>
  );
}

// O modal. ``aba`` inicial vem de qual resumo foi clicado; as duas listas
// chegam juntas porque a aba de cada uma mostra quando a palavra também está
// na outra — nesse caso ela fica preservada, e é bom ver isso onde se edita.
export function CustomWordsModal({ stopwords, keepwords, abaInicial = "stop", onChange, onFechar }) {
  const { t } = useTranslation("preparation");
  const [aba, setAba] = useState(abaInicial);
  const [busca, setBusca] = useState("");
  const [entrada, setEntrada] = useState("");
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(PAGE_SIZE_TABELA);
  const dialogs = useDialogs();

  useLayer(onFechar);

  const listas = { stop: stopwords, keep: keepwords };
  const atual = listas[aba];
  const outra = new Set(listas[aba === "stop" ? "keep" : "stop"]);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const base = [...atual].sort((a, b) => a.localeCompare(b));
    return q ? base.filter((w) => w.includes(q)) : base;
  }, [atual, busca]);
  const ultimaPagina = Math.max(0, Math.ceil(filtradas.length / porPagina) - 1);
  const paginaVisivel = Math.min(pagina, ultimaPagina);
  const linhas = filtradas.slice(paginaVisivel * porPagina, (paginaVisivel + 1) * porPagina);

  const gravar = (novas) => onChange({ [LISTAS[aba].chave]: novas });
  const adicionar = () => {
    const novas = separarPalavras(entrada);
    if (!novas.length) return;
    gravar(Array.from(new Set([...atual, ...novas])));
    setEntrada("");
  };
  const remover = (w) => gravar(atual.filter((x) => x !== w));
  const limpar = async () => {
    const ok = await dialogs.confirm({
      title: t("preproc.customWords.clearConfirmTitle"),
      message: t(`preproc.customWords.clearConfirmMessage.${aba}`, { count: atual.length }),
      okLabel: t("preproc.customWords.clear"),
      variant: "danger",
    });
    if (ok) gravar([]);
  };
  // Soma as palavras do arquivo à lista da aba aberta, como o "adicionar".
  const importar = async (arquivo) => {
    let lidas;
    try {
      lidas = lerListaDePalavras(await textoDoArquivo(arquivo), arquivo.name);
    } catch (erro) {
      dialogs.toast({ kind: "error", title: t("preproc.customWords.importFailed"), message: String(erro?.message || erro) });
      return;
    }
    if (!lidas.length) {
      dialogs.toast({ kind: "error", title: t("preproc.customWords.importFailed"), message: t("preproc.customWords.importEmpty") });
      return;
    }
    const jaTinha = new Set(atual);
    const novas = lidas.filter((w) => !jaTinha.has(w));
    if (novas.length) gravar([...atual, ...novas]);
    dialogs.toast({
      kind: "success",
      title: t("preproc.customWords.imported", { count: novas.length }),
      message: novas.length < lidas.length ? t("preproc.customWords.importedRepeated", { count: lidas.length - novas.length }) : undefined,
    });
  };
  const baixarLista = (formato) => {
    const nome = nomeDeArquivo({ vista: t(`exports:files.customWords.${aba}`), ext: formato });
    if (formato === "csv") baixarTexto(listaEmCsv(atual, t("preproc.customWords.csvHeader")), nome, "text/csv;charset=utf-8");
    else baixarTexto(listaEmTxt(atual), nome);
  };
  const trocarAba = (nova) => {
    setAba(nova);
    setBusca("");
    setPagina(0);
  };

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
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span
            style={{
              flex: 1,
              fontFamily: "var(--mono)",
              fontSize: 11,
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              color: "var(--ink-3)",
              fontWeight: 600,
            }}
          >
            {t("preproc.customWords.title")}
          </span>
          <BotaoDeEnvio
            aceita=".txt,.csv"
            titulo={t(`preproc.customWords.import.${aba}`)}
            onArquivo={importar}
          />
          <MenuDeDownload
            oQue={t(`preproc.customWords.listName.${aba}`)}
            disabled={atual.length === 0}
            dados={{ formatos: ["txt", "csv"], baixar: baixarLista }}
          />
        </div>

        <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
          <div className="chips" style={{ gap: 4, marginBottom: 8 }}>
            {Object.keys(LISTAS).map((tipo) => (
              <button
                type="button"
                key={tipo}
                className={`chip chip--${tipo}` + (aba === tipo ? " selected" : "")}
                onClick={() => trocarAba(tipo)}
              >
                {t(`preproc.customWords.tab.${tipo}`)}
                <span style={{ marginLeft: 4, fontSize: 10, opacity: 0.6 }}>
                  {listas[tipo].length}
                </span>
              </button>
            ))}
          </div>
          <p style={{ fontSize: 11, color: "var(--ink-4)", margin: "0 0 8px" }}>
            {t(aba === "stop" ? "preproc.customStopwords.what" : "preproc.keepwords.what")}
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="input mono"
              style={{ flex: 1, fontSize: 12 }}
              placeholder={t(
                aba === "stop" ? "preproc.customStopwords.placeholder" : "preproc.keepwords.placeholder"
              )}
              value={entrada}
              onChange={(e) => setEntrada(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  adicionar();
                }
              }}
              onPaste={(e) => {
                const colado = e.clipboardData.getData("text");
                if (!/[\n\r]/.test(colado)) return;
                e.preventDefault();
                setEntrada((atualEntrada) => `${atualEntrada}${atualEntrada ? ", " : ""}${separarPalavras(colado).join(", ")}`);
              }}
            />
            <button type="button" className="chip" onClick={adicionar} disabled={!entrada.trim()}>
              {t("preproc.customWords.add")}
            </button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
            <input
              type="search"
              className="input mono"
              style={{ width: 180, fontSize: 12 }}
              data-find
              placeholder={t("preproc.customWords.search")}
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
            {atual.length > 0 && (
              <button
                type="button"
                className="chip"
                onClick={limpar}
              >
                {t("preproc.customWords.clear")}
              </button>
            )}
          </div>
        </div>

        <div className="app-table-wrap" style={{ flex: 1, overflowY: "auto" }}>
          <table className="app-table app-table--zebra">
            <tbody>
              {linhas.map((w) => (
                <tr key={w}>
                  <td style={{ fontFamily: "var(--mono)" }}>
                    <span style={{ color: LISTAS[aba].cor }}>{LISTAS[aba].marca}</span>
                    {w}
                    {outra.has(w) && (
                      <span
                        title={t("preproc.customWords.inBothTitle")}
                        style={{ color: "var(--warn)", marginLeft: 6, cursor: "help" }}
                      >
                        ⚠
                      </span>
                    )}
                  </td>
                  <td style={{ width: 1, textAlign: "right" }}>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => remover(w)}
                      title={t("preproc.customWords.removeTitle")}
                      style={{ padding: "1px 7px" }}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {linhas.length === 0 && (
            <div
              style={{
                padding: 18,
                fontFamily: "var(--mono)",
                fontSize: 12,
                color: "var(--ink-4)",
                fontStyle: "italic",
              }}
            >
              {busca
                ? t("preproc.customWords.emptySearch", { query: busca })
                : t(`preproc.customWords.none.${aba}`)}
            </div>
          )}
        </div>

        {filtradas.length > TAMANHOS_PAGINA[0] && (
          <Pager
            className="pager--modal"
            total={filtradas.length}
            page={paginaVisivel}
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
            {t("preproc.customWords.footer")}
          </span>
          <button type="button" className="chip" onClick={onFechar}>
            {t("preproc.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
