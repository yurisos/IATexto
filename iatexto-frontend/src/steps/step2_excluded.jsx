// step2_excluded.jsx — modal dos trechos excluídos pela segmentação (Etapa 02).
//
// Lista paginada do registro da ÚLTIMA execução (texto · trecho · motivo ·
// ocorrências), com filtro por motivo. Clicar numa linha fecha o modal e
// leva a prévia ao texto. O ícone do cabeçalho baixa o CSV completo, que
// inclui também os documentos descartados sem vocabulário. Esses ficam
// fora do modal: são outra escala (documentos, não sentenças) e vêm de
// outros parâmetros.

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA } from "../orchestration/primitives.jsx";
import { FORMATOS_DE_TABELA, MenuDeDownload } from "../exports/menu_de_download.jsx";
import { localeUi } from "../i18n/index.js";

const TAMANHOS_PAGINA = PAGE_SIZES_TABELA;
const MOTIVOS = ["short", "long", "noContent"];

const S = {
  fundo: { position: "fixed", top: "var(--topbar-h)", right: 0, bottom: 0, left: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300, background: "rgba(0,0,0,0.3)", backdropFilter: "blur(2px)" },
  caixa: { background: "var(--surface)", border: "1px solid var(--line-strong)", borderRadius: "var(--radius-md)", width: "var(--modal-m)", maxHeight: "82vh", display: "flex", flexDirection: "column", boxShadow: "0 8px 32px rgba(26,20,22,0.2)" },
  cabecalho: { padding: "12px 16px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", gap: 10, fontFamily: "var(--mono)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--ink-3)", fontWeight: 600 },
  defasado: { textTransform: "none", letterSpacing: 0, fontWeight: 400, color: "var(--ink-4)" },
  fechar: { background: "none", border: "none", cursor: "pointer", fontSize: 16, color: "var(--ink-3)", lineHeight: 1, padding: "0 2px" },
  numero: { fontFamily: "var(--mono)", textAlign: "right", whiteSpace: "nowrap", color: "var(--ink-3)" },
  vazio: { padding: 18, fontFamily: "var(--mono)", fontSize: 12, color: "var(--ink-4)", fontStyle: "italic" },
};

// Página do registro, refeita quando muda a página, o tamanho ou o filtro.
function usePaginaDeExcluidos(backend, jobId, motivo, pagina, porPagina) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  useEffect(() => {
    let cancelado = false;
    backend.api
      .getExcludedPassages(jobId, pagina, porPagina, motivo)
      .then((res) => !cancelado && setDados(res))
      .catch((e) => !cancelado && setErro(e.message || String(e)));
    return () => { cancelado = true; };
  }, [jobId, motivo, pagina, porPagina]);
  return { dados, erro };
}

// Chips de filtro por motivo, com a contagem de cada um; só os que existem.
function FiltroDeMotivo({ motivo, contagens, onMotivo }) {
  const { t } = useTranslation("preparation");
  const total = Object.values(contagens).reduce((a, b) => a + b, 0);
  const fmt = (n) => n.toLocaleString(localeUi());
  const opcoes = [[null, t("unit.excludedModal.all"), total], ...MOTIVOS.filter((m) => contagens[m]).map((m) => [m, t(`unit.excludedModal.reasons.${m}`), contagens[m]])];
  if (opcoes.length <= 2) return null;
  return (
    <div className="chips" style={{ gap: 4, padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
      {opcoes.map(([m, rotulo, n]) => (
        <button key={m || "all"} type="button" className={"chip" + (motivo === m ? " selected" : "")} onClick={() => onMotivo(m)}>
          {rotulo} <span style={{ color: "var(--ink-4)", marginLeft: 4 }}>{fmt(n)}</span>
        </button>
      ))}
    </div>
  );
}

// Tabela da página: o número do texto como o app o mostra (a partir de 1).
function TabelaDeExcluidos({ linhas, onIr }) {
  const { t } = useTranslation("preparation");
  return (
    <table className="app-table app-table--zebra">
      <thead>
        <tr>
          <th style={{ width: 64, textAlign: "right" }}>{t("unit.excludedModal.colText")}</th>
          <th>{t("unit.excludedModal.colPassage")}</th>
          <th style={{ width: 110 }}>{t("unit.excludedModal.colReason")}</th>
          <th style={{ width: 56, textAlign: "right" }}>{t("unit.excludedModal.colOccurrences")}</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l, i) => (
          <tr key={`${l.index}-${i}`} style={{ cursor: "pointer" }} title={t("unit.excludedModal.rowTitle", { n: l.index + 1 })} onClick={() => onIr(l.index)}>
            <td style={S.numero}>{(l.index + 1).toLocaleString(localeUi())}</td>
            <td style={{ fontFamily: "var(--serif)", fontSize: 12.5, whiteSpace: "pre-wrap" }}>{l.passage}</td>
            <td style={{ fontSize: 11.5, color: "var(--ink-3)" }}>{t(`unit.excludedModal.reason.${l.reason}`)}</td>
            <td style={S.numero}>{l.occurrences.toLocaleString(localeUi())}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ExcludedPassagesModal({ backend, jobId, stale, motivoInicial = null, onIr, onFechar }) {
  const { t } = useTranslation("preparation");
  const [motivo, setMotivo] = useState(motivoInicial);
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(PAGE_SIZE_TABELA);
  const { dados, erro } = usePaginaDeExcluidos(backend, jobId, motivo, pagina, porPagina);
  const contagens = dados?.counts || {};
  const totalGeral = Object.values(contagens).reduce((a, b) => a + b, 0);

  useEffect(() => {
    const aoTeclar = (e) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);

  const escolherMotivo = (m) => { setMotivo(m); setPagina(0); };

  return (
    <div style={S.fundo} onClick={onFechar}>
      <div style={S.caixa} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div style={S.cabecalho}>
          <span style={{ flex: 1 }}>
            {t("unit.excludedModal.title", { count: totalGeral })}
            {stale && <span style={{ ...S.defasado, marginLeft: 8 }}>{t("unit.excludedModal.stale")}</span>}
          </span>
          <MenuDeDownload
            size={15}
            oQue={t("unit.excludedModal.title", { count: totalGeral })}
            dados={{
              formatos: FORMATOS_DE_TABELA,
              baixar: (formato) => backend.api.downloadExcludedPassages(jobId, formato),
            }}
          />
          <button type="button" style={S.fechar} onClick={onFechar} aria-label={t("common:actions.close")}>×</button>
        </div>
        <FiltroDeMotivo motivo={motivo} contagens={contagens} onMotivo={escolherMotivo} />
        <div className="app-table-wrap" style={{ flex: 1, overflowY: "auto", margin: 0, border: "none", borderRadius: 0 }}>
          {erro ? <div style={S.vazio}>{erro}</div>
            : dados && dados.total === 0 ? <div style={S.vazio}>{t("unit.excludedModal.empty")}</div>
            : dados && <TabelaDeExcluidos linhas={dados.rows} onIr={onIr} />}
        </div>
        {dados && dados.total > TAMANHOS_PAGINA[0] && (
          <Pager
            className="pager--modal"
            total={dados.total}
            page={pagina}
            pageSize={porPagina}
            onPage={setPagina}
            onPageSize={(n) => { setPorPagina(n); setPagina(0); }}
            pageSizes={TAMANHOS_PAGINA}
          />
        )}
      </div>
    </div>
  );
}
