// split.jsx — divisores arrastáveis entre colunas.
//
// ``useSplit`` guarda uma proporção por chave no localStorage
// (``iatexto.split.<chave>``) e volta ao padrão quando o usuário restaura
// o layout nas Configurações. ``SplitHandle`` é a alça: arrastar, setas do
// teclado e duplo clique para o padrão. ``StepSplit`` monta o layout
// configuração | resultado das etapas com a alça no vão entre as colunas.
//
// Os gráficos Plotly só se reajustam no ``resize`` da janela; por isso a
// alça dispara um ao soltar, e não a cada movimento (refazer o mapa da
// Etapa 05 a cada pixel trava o arraste).
//
// Uma coluna recolhível (``useRecolher``) some quando a alça passa da
// metade do mínimo, ou com a seta no mínimo; recolhida, só um botão a
// reabre.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LAYOUT_RESET_EVENT } from "./ui_prefs.js";

const SPLIT_PREFIX = "iatexto.split.";
const KEY_STEP = 0.02;
export const RECOLHER = -1;

// Limita ``value`` ao intervalo [min, max].
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Lê a proporção gravada; fora do intervalo ou ilegível vira o padrão.
function readSplit(key, fallback, min, max) {
  try {
    const raw = localStorage.getItem(SPLIT_PREFIX + key);
    const saved = raw === null ? NaN : Number(raw);
    return Number.isFinite(saved) && saved >= min && saved <= max ? saved : fallback;
  } catch {
    return fallback;
  }
}

// Grava a proporção; o padrão não ocupa chave. Com o localStorage
// bloqueado, a proporção vale só nesta sessão.
function writeSplit(key, value, fallback) {
  try {
    if (value === fallback) localStorage.removeItem(SPLIT_PREFIX + key);
    else localStorage.setItem(SPLIT_PREFIX + key, String(Math.round(value * 1000) / 1000));
  } catch {
    return;
  }
}

// Valor lembrado por chave (proporção ou px): ``set`` move sem gravar,
// ``commit`` grava, ``reset`` volta ao padrão. Restaurar o layout também
// volta ao padrão. ``step`` é o passo das setas do teclado; ``fit`` encaixa
// o valor em faixas permitidas (o trilho da Etapa 08 pula do compacto para o
// normal) e recebe a direção do teclado: -1, 1, ou 0 no arraste.
export function useSplit(key, { initial, min, max, step = KEY_STEP, fit = keep }) {
  const [value, setValue] = useState(() => readSplit(key, initial, min, max));
  useEffect(() => {
    setValue(readSplit(key, initial, min, max));
    const onReset = () => setValue(initial);
    window.addEventListener(LAYOUT_RESET_EVENT, onReset);
    return () => window.removeEventListener(LAYOUT_RESET_EVENT, onReset);
  }, [key, initial, min, max]);
  const fitted = useCallback((next, direction = 0) => fit(clamp(next, min, max), direction), [fit, min, max]);
  const set = useCallback((next, direction = 0) => setValue(fitted(next, direction)), [fitted]);
  const commit = useCallback((next) => writeSplit(key, clamp(next, min, max), initial), [key, initial, min, max]);
  const reset = useCallback(() => {
    setValue(initial);
    writeSplit(key, initial, initial);
  }, [key, initial]);
  return { value, set, fit: fitted, commit, reset, min, max, step };
}

// Encaixe neutro: o valor fica como veio.
function keep(value) {
  return value;
}

// Lê o estado recolhido gravado em ``chave`` (localStorage).
function readRecolhida(chave) {
  try {
    return localStorage.getItem(chave) === "1";
  } catch {
    return false;
  }
}

// Grava o estado recolhido; aberto não ocupa chave.
function writeRecolhida(chave, recolhida) {
  try {
    if (recolhida) localStorage.setItem(chave, "1");
    else localStorage.removeItem(chave);
  } catch {
    return;
  }
}

// Estado recolhido de uma coluna, lembrado em ``chave``, e a alça
// (``alca``) que o ``SplitHandle`` usa no lugar de ``split``: o valor
// ``RECOLHER`` recolhe; recolhida, a seta que alarga reabre na largura
// lembrada; no mínimo, a seta que estreita recolhe. O duplo clique na
// alça alterna (aberta recolhe, recolhida reabre) em vez de voltar à
// largura padrão; o clique simples não faz nada. Restaurar o layout
// reabre. Toda troca avisa os gráficos.
export function useRecolher(chave, split) {
  const [recolhida, setEstado] = useState(() => readRecolhida(chave));
  useEffect(() => {
    const onReset = () => setEstado(false);
    window.addEventListener(LAYOUT_RESET_EVENT, onReset);
    return () => window.removeEventListener(LAYOUT_RESET_EVENT, onReset);
  }, []);
  const setRecolhida = useCallback((valor) => {
    if (valor === recolhida) return;
    setEstado(valor);
    writeRecolhida(chave, valor);
    notifyResize();
  }, [chave, recolhida]);
  const alca = {
    ...split,
    set: (v, direction = 0) => {
      if (v === RECOLHER) return setRecolhida(true);
      setRecolhida(false);
      split.set(v, direction);
    },
    fit: (v, direction) => {
      if (recolhida) return direction > 0 ? split.value : RECOLHER;
      if (direction < 0 && split.value <= split.min) return RECOLHER;
      return split.fit(v, direction);
    },
    commit: (v) => {
      if (v !== RECOLHER) split.commit(v);
    },
    reset: () => setRecolhida(!recolhida),
  };
  return { recolhida, setRecolhida, alca };
}

// Avisa os gráficos que o espaço mudou, no quadro seguinte, quando o React
// já aplicou a largura nova.
export function notifyResize() {
  requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
}

// Alça de um divisor. ``toValue`` converte a posição do ponteiro (px a
// partir da borda esquerda de ``containerRef``) no valor do split.
// ``reverse`` é para valores que crescem para a esquerda (a largura do
// painel lateral), e assim a seta segue a direção da alça. Com
// ``axis="y"`` a alça divide em linhas (uma altura): a posição conta do
// topo de ``containerRef`` e as setas são para cima e para baixo.
// ``children`` (o botão de reabrir) fica dentro da alça e não a arrasta.
// A alça fica fora do Tab, que percorre só os campos; as setas valem
// depois de um clique nela.
export function SplitHandle({ split, containerRef, toValue, reverse = false, axis = "x", className = "", title, children }) {
  const { t } = useTranslation("app");
  const scale = split.max <= 1 ? 100 : 1;
  const dragging = useRef(false);
  const latest = useRef(split.value);
  latest.current = split.value;
  const vertical = axis === "y";
  const bodyClass = vertical ? "is-splitting-row" : "is-splitting";

  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    document.body.classList.add(bodyClass);
  };
  const onPointerMove = (e) => {
    if (!dragging.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    split.set(vertical ? toValue(e.clientY - rect.top, rect.height) : toValue(e.clientX - rect.left, rect.width));
  };
  const onPointerUp = (e) => {
    if (!dragging.current) return;
    dragging.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.classList.remove(bodyClass);
    split.commit(latest.current);
    notifyResize();
  };
  const onKeyDown = (e) => {
    const direction = (vertical ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 })[e.key];
    if (direction === undefined) return;
    const delta = direction * split.step * (reverse ? -1 : 1);
    e.preventDefault();
    const next = split.fit(latest.current + delta, direction * (reverse ? -1 : 1));
    split.set(next);
    split.commit(next);
    notifyResize();
  };
  const onDoubleClick = () => {
    split.reset();
    notifyResize();
  };

  return (
    <div
      className={"split-handle " + (vertical ? "split-handle--row " : "") + className}
      role="separator"
      aria-orientation={vertical ? "horizontal" : "vertical"}
      aria-valuemin={Math.round(split.min * scale)}
      aria-valuemax={Math.round(split.max * scale)}
      aria-valuenow={Math.round(split.value * scale)}
      aria-label={title || t("split.handle")}
      title={title || t("split.handle")}
      tabIndex={-1}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onDoubleClick={(e) => e.target === e.currentTarget && onDoubleClick()}
    >
      {children}
    </div>
  );
}

// Botão que reabre uma coluna recolhida. ``lado`` é o da coluna; a seta
// aponta para onde ela volta.
export function ReabrirColuna({ lado, label, onClick, className = "" }) {
  return (
    <button
      type="button"
      className={"split-reopen split-reopen--" + lado + " " + className}
      onClick={onClick}
      title={label}
      aria-label={label}
    >
      {lado === "esquerda" ? "›" : "‹"}
    </button>
  );
}

const STEP_SPLIT_LIMITS = { initial: 1 / 3, min: 0.2, max: 0.7 };

// Layout de duas colunas das etapas com divisor. Com um filho só (a outra
// coluna não tem o que mostrar) vira coluna única, sem alça. ``limits``
// fixa a proporção da primeira coluna; ``gap`` é a largura da alça, que
// ocupa o vão entre as colunas. As frações vão ao CSS multiplicadas por
// 1000: quando uma coluna bate no mínimo (``minCol``, 260px por padrão)
// ela sai da conta, e se a fração que sobra fosse menor que 1 a grade só
// repartiria essa parte do espaço livre, deixando um vão vazio à direita.
// Com ``recolhivel``, a primeira coluna recolhe (``useRecolher``) e segue
// montada, oculta, para não perder o estado dos controles.
export function StepSplit({ chave, limits = STEP_SPLIT_LIMITS, gap = 20, minCol = 260, recolhivel = true, className = "", children }) {
  const { t } = useTranslation("app");
  const columns = React.Children.toArray(children);
  const split = useSplit(chave, limits);
  const { recolhida, setRecolhida, alca } = useRecolher(SPLIT_PREFIX + chave + ".recolhida", split);
  const ativa = recolhivel && columns.length >= 2;
  const ref = useRef(null);
  if (columns.length < 2) {
    return <div className={"step-split step-split--single " + className}>{columns}</div>;
  }
  const fechada = ativa && recolhida;
  const first = split.value;
  const style = {
    gridTemplateColumns: fechada
      ? "minmax(0, 1fr)"
      :`minmax(${minCol}px, ${first * 1000}fr) ${gap}px minmax(${minCol}px, ${(1 - first) * 1000}fr)`,
  };
  const toValue = (x, width) => {
    const px = x - gap / 2;
    if (ativa && px < Math.max(minCol, split.min * (width - gap)) / 2) return RECOLHER;
    return px / (width - gap);
  };
  return (
    <div
      ref={ref}
      className={"step-split step-split--resizable" + (fechada ? " step-split--recolhida" : "") + " " + className}
      style={style}
    >
      {columns[0]}
      <SplitHandle
        split={ativa ? alca : split}
        containerRef={ref}
        toValue={toValue}
        title={fechada ? t("split.handleReabrir") : ativa ? t("split.handleRecolher") : undefined}
      >
        {fechada && (
          <ReabrirColuna lado="esquerda" label={t("split.reabrirConfig")} onClick={() => setRecolhida(false)} />
        )}
      </SplitHandle>
      {columns[1]}
    </div>
  );
}

const ROW_SPLIT_LIMITS = { initial: 0.5, min: 0.15, max: 0.85 };

// Duas linhas com divisor arrastável entre elas (as caixas "original" e
// "resultado" das prévias das Etapas 02 e 03). ``limits`` fixa a proporção
// da primeira linha; ``gap`` é a altura da alça.
export function RowSplit({ chave, limits = ROW_SPLIT_LIMITS, gap = 8, className = "", children }) {
  const [primeira, segunda] = React.Children.toArray(children);
  const split = useSplit(chave, limits);
  const ref = useRef(null);
  const linha = (fracao) => ({ flex: `${fracao} 1 0`, minHeight: 0, display: "flex", flexDirection: "column" });
  const toValue = (y, height) => (y - gap / 2) / (height - gap);
  return (
    <div ref={ref} className={className} style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, gap: 0 }}>
      <div style={linha(split.value)}>{primeira}</div>
      <SplitHandle split={split} containerRef={ref} toValue={toValue} axis="y" />
      <div style={linha(1 - split.value)}>{segunda}</div>
    </div>
  );
}

const RAIL_COMPACT = 56;
const RAIL_MIN = 180;
const RAIL_SNAP = 140;

// Encaixe do trilho: abaixo de ``RAIL_MIN`` não há largura livre, só a
// coluna compacta de chips. No arraste, o meio do caminho decide; nas
// setas, a direção.
function fitRail(value, direction) {
  if (value >= RAIL_MIN) return value;
  if (direction > 0) return RAIL_MIN;
  if (direction < 0) return RAIL_COMPACT;
  return value < RAIL_SNAP ? RAIL_COMPACT : RAIL_MIN;
}

// O mínimo é a coluna compacta: um valor gravado abaixo dele (o antigo
// "recolhido", largura zero) cai no padrão.
const RAIL_LIMITS = { initial: 260, min: RAIL_COMPACT, max: 480, step: 20, fit: fitRail };

// Trilho lateral com dois estados: normal (largura livre) e compacto
// (``rail("compact")``, só chips), escolhidos pela alça no vão. Como nas
// colunas recolhíveis, o duplo clique na alça alterna: normal vira
// compacto, compacto volta à última largura normal, lembrada em
// ``<chave>.aberto`` (sem ela, o padrão).
export function RailSplit({ chave, className = "", gap = 20, rail, children }) {
  const { t } = useTranslation("app");
  const split = useSplit(chave, RAIL_LIMITS);
  const ref = useRef(null);
  const compacto = split.value < RAIL_MIN;
  const chaveAberto = chave + ".aberto";
  const alca = {
    ...split,
    commit: (v) => {
      split.commit(v);
      if (v >= RAIL_MIN) writeSplit(chaveAberto, v, RAIL_LIMITS.initial);
    },
    reset: () => {
      const v = compacto ? readSplit(chaveAberto, RAIL_LIMITS.initial, RAIL_MIN, RAIL_LIMITS.max) : RAIL_COMPACT;
      split.set(v);
      split.commit(v);
    },
  };
  const style = { gridTemplateColumns: `${split.value}px ${gap}px minmax(0, 1fr)`, columnGap: 0 };
  return (
    <div ref={ref} className={className} style={style}>
      {rail(compacto ? "compact" : "normal")}
      <SplitHandle
        split={alca}
        containerRef={ref}
        toValue={(x) => x - gap / 2}
        title={t(compacto ? "split.handleReabrir" : "split.handleRecolher")}
      />
      {children}
    </div>
  );
}
