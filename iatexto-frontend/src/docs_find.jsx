// docs_find.jsx — busca no texto da página aberta da wiki.
//
// O campo fica no cabeçalho do conteúdo, marcado com ``data-find``: o
// Ctrl+F leva a ele com o cursor sobre o texto (sobre a barra lateral, à
// busca de tópicos; repetir o atalho alterna entre os dois). As
// ocorrências são pintadas com a CSS Custom Highlight API, sem mexer no DOM
// que o react-markdown desenha: ``docs-find`` para todas e
// ``docs-find-atual`` para a da vez. A comparação ignora caixa e acentos.
// Enter vai à próxima, Shift+Enter à anterior; Esc limpa o campo.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { limparComEsc } from "./shortcuts.js";

const TEM_HIGHLIGHT = typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight !== "undefined";

// Texto sem acentos e em minúsculas, com o índice de origem de cada
// caractere, para levar a posição do achado de volta ao nó de texto.
function dobrar(texto) {
  let s = "";
  const idx = [];
  for (let i = 0; i < texto.length; i++) {
    const f = texto[i].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (let k = 0; k < f.length; k++) {
      s += f[k];
      idx.push(i);
    }
  }
  return { s, idx };
}

// Ranges de todas as ocorrências de ``termo`` nos nós de texto de ``raiz``,
// na ordem do documento. Um achado não atravessa a fronteira entre dois
// nós (um trecho em negrito no meio da palavra, por exemplo).
function acharOcorrencias(raiz, termo) {
  const alvo = dobrar(termo.trim()).s;
  if (!raiz || !alvo) return [];
  const ranges = [];
  const andador = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  for (let no = andador.nextNode(); no; no = andador.nextNode()) {
    const { s, idx } = dobrar(no.nodeValue);
    for (let p = s.indexOf(alvo); p !== -1; p = s.indexOf(alvo, p + alvo.length)) {
      const r = document.createRange();
      r.setStart(no, idx[p]);
      r.setEnd(no, idx[p + alvo.length - 1] + 1);
      ranges.push(r);
    }
  }
  return ranges;
}

// Rola ``caixa`` para deixar o range no terço de cima da área visível.
function mostrar(caixa, range) {
  if (!caixa || !range) return;
  const r = range.getBoundingClientRect();
  const c = caixa.getBoundingClientRect();
  if (r.top < c.top || r.bottom > c.bottom) caixa.scrollTop += r.top - c.top - c.height / 3;
}

// Pinta as ocorrências e a atual; sem ocorrências, limpa as duas camadas.
function pintar(ranges, atual) {
  if (!TEM_HIGHLIGHT) return;
  if (!ranges.length) {
    CSS.highlights.delete("docs-find");
    CSS.highlights.delete("docs-find-atual");
    return;
  }
  CSS.highlights.set("docs-find", new Highlight(...ranges));
  CSS.highlights.set("docs-find-atual", new Highlight(ranges[atual]));
}

// Campo de busca na página. ``corpoRef`` aponta a área que rola com o
// texto; ``pagina`` muda quando outro tópico abre, e a busca é refeita nele.
function DocsFind({ corpoRef, pagina }) {
  const { t } = useTranslation("app");
  const [termo, setTermo] = useState("");
  const [ranges, setRanges] = useState([]);
  const [atual, setAtual] = useState(0);
  const atualRef = useRef(0);

  useEffect(() => {
    const achados = acharOcorrencias(corpoRef.current, termo);
    setRanges(achados);
    setAtual(0);
    atualRef.current = 0;
    pintar(achados, 0);
    if (achados.length) mostrar(corpoRef.current, achados[0]);
  }, [termo, pagina, corpoRef]);

  useEffect(() => () => pintar([], 0), []);

  const ir = useCallback((passo) => {
    if (!ranges.length) return;
    const n = (atualRef.current + passo + ranges.length) % ranges.length;
    atualRef.current = n;
    setAtual(n);
    pintar(ranges, n);
    mostrar(corpoRef.current, ranges[n]);
  }, [ranges, corpoRef]);

  const limpar = limparComEsc(termo, () => setTermo(""));
  const onKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      ir(e.shiftKey ? -1 : 1);
      return;
    }
    limpar(e);
  };

  const contagem = !termo.trim()
    ? null
    : ranges.length
      ? t("docs.findCount", { current: atual + 1, total: ranges.length })
      : t("docs.findNone");

  return (
    <div className="docs-find">
      <input
        className="docs-search docs-find-input"
        type="search"
        data-find
        placeholder={t("docs.findPlaceholder")}
        value={termo}
        onChange={(e) => setTermo(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {contagem && <span className="docs-find-count">{contagem}</span>}
      <button type="button" className="docs-find-btn" onClick={() => ir(-1)} disabled={!ranges.length} title={t("docs.findPrev")} aria-label={t("docs.findPrev")}>↑</button>
      <button type="button" className="docs-find-btn" onClick={() => ir(1)} disabled={!ranges.length} title={t("docs.findNext")} aria-label={t("docs.findNext")}>↓</button>
    </div>
  );
}

export { DocsFind };
