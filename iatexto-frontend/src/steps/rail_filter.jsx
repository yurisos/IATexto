// rail_filter.jsx — filtro do trilho de tópicos da Etapa 08.
//
// Busca no rótulo e nas palavras de topo de cada tópico (as que o resumo
// traz, não o vocabulário inteiro). Texto simples, sem acento e sem
// maiúsculas, por prefixo de palavra: "saud" acha "saúde" e "saudável".
// Vários termos separados por espaço valem como "qualquer um". No trilho
// normal é um campo; no compacto, um chip de lupa que abre o campo num
// popover.

import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Popover } from "../orchestration/primitives.jsx";
import { limparComEsc } from "../shortcuts.js";

// Minúsculas e sem acento, para comparar como o usuário digita.
function fold(text) {
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Palavras do rótulo e de topo do tópico, já dobradas.
function topicWords(tp) {
  const words = [...fold(tp.label).split(/[^\p{L}\p{N}]+/u), ...(tp.words || []).map(fold)];
  return words.filter(Boolean);
}

// Termos da busca; vazio quer dizer sem filtro.
export function filterTerms(query) {
  return fold(query).split(/\s+/).filter(Boolean);
}

// Verdadeiro se algum termo é prefixo de alguma palavra do tópico.
export function topicMatches(tp, terms) {
  if (!terms.length) return true;
  const words = topicWords(tp);
  return terms.some((term) => words.some((word) => word.startsWith(term)));
}

// Lupa do filtro.
function IconSearch() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5 14 14" />
    </svg>
  );
}

// Campo do filtro com contador e botão de limpar. Esc limpa o termo antes
// de fechar o que estiver em volta.
export function RailFilter({ query, onChange, shown, total }) {
  const { t } = useTranslation("results");
  const active = query.trim() !== "";
  return (
    <div className="r7-filter">
      <input
        type="text"
        className="r7-filter__input"
        data-find
        value={query}
        placeholder={t("rail.filter")}
        aria-label={t("rail.filter")}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={limparComEsc(query, () => onChange(""))}
      />
      {active && (
        <>
          <span className={"r7-filter__count" + (shown === 0 ? " is-empty" : "")} title={shown === 0 ? t("rail.filterNone") : undefined}>
            {t("rail.filterCount", { shown, total })}
          </span>
          <button type="button" className="r7-filter__clear" onClick={() => onChange("")} title={t("rail.clearFilter")} aria-label={t("rail.clearFilter")}>
            ×
          </button>
        </>
      )}
    </div>
  );
}

// Cabeçalho "TÓPICOS" do trilho largo com o filtro embutido: a lupa fica
// à direita do rótulo e, ao abrir, o campo ocupa a própria linha do
// cabeçalho (sem roubar uma linha extra da lista). Com termo digitado o
// campo permanece aberto; o primeiro Esc limpa o termo e o segundo, com o
// campo vazio, recolhe o campo.
// ``acao`` (opcional) fica logo depois do título, como nas seções. Na
// ponta direita, só a lupa.
export function RailTopicsHead({ label, query, onChange, shown, total, acao = null }) {
  const { t } = useTranslation("results");
  const [open, setOpen] = useState(false);
  const active = query.trim() !== "";
  const aberto = open || active;
  const fechar = () => { onChange(""); setOpen(false); };
  const limpar = limparComEsc(query, () => onChange(""));
  const onKeyDown = (e) => {
    limpar(e);
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.stopPropagation();
    fechar();
  };
  if (!aberto) {
    return (
      <div className="r7-rail-head">
        <span className="r7-rail-head__titulo">
          {label}
          {acao}
        </span>
        <span className="r7-rail-head__acoes">
          <button type="button" className="r7-rail-head__lupa" data-find onClick={() => setOpen(true)} title={t("rail.filter")} aria-label={t("rail.filter")}>
            <IconSearch />
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="r7-rail-head r7-rail-head--busca">
      <IconSearch />
      <input
        type="text"
        className="r7-rail-head__input"
        data-find
        autoFocus
        value={query}
        placeholder={t("rail.filter")}
        aria-label={t("rail.filter")}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => { if (!active) setOpen(false); }}
        onKeyDown={onKeyDown}
      />
      {active && (
        <span className={"r7-filter__count" + (shown === 0 ? " is-empty" : "")} title={shown === 0 ? t("rail.filterNone") : undefined}>
          {t("rail.filterCount", { shown, total })}
        </span>
      )}
      <button type="button" className="r7-filter__clear" onMouseDown={(e) => e.preventDefault()} onClick={fechar} title={t("rail.clearFilter")} aria-label={t("rail.clearFilter")}>
        ×
      </button>
    </div>
  );
}

// Lupa do trilho compacto: o chip abre o campo num popover ao lado.
// Com filtro ativo, o chip fica aceso e mostra a contagem no ``title``.
export function RailFilterChip({ query, onChange, shown, total }) {
  const { t } = useTranslation("results");
  const [open, setOpen] = useState(false);
  const anchorRef = useRef(null);
  const active = query.trim() !== "";
  const title = active ? `${t("rail.filter")} · ${t("rail.filterCount", { shown, total })}` : t("rail.filter");
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={"txm__tab r7-chip" + (active ? " is-active" : "")}
        data-find
        onClick={() => setOpen((v) => !v)}
        title={title}
        aria-label={title}
      >
        <IconSearch />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} side="right" minWidth={240}>
        <RailFilter query={query} onChange={onChange} shown={shown} total={total} />
      </Popover>
    </>
  );
}
