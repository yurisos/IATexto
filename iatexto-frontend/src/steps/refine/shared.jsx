// refine/shared.jsx — peças comuns às abas da Etapa 07
//
// A etapa foi quebrada em Tópicos · Fusão · Outliers · Máscaras, e
// cada aba mora no seu arquivo. O que sobrou aqui é o que elas usam: a
// moldura da aba (barra fixa, aviso e corpo que rola); o menu de ícone; a grade
// de "um rótulo por tópico"; e os estilos inline que já eram
// compartilhados.

import React from "react";
import { useTranslation } from "react-i18next";

import { Icone } from "../../network/chrome.jsx";
import { HelpTip, Popover } from "../../orchestration/primitives.jsx";
import { TOPIC_PALETTE } from "../../orchestration/wizard_ui.jsx";
import { localeUi } from "../../i18n/index.js";
import { numeroDeExibicao } from "../../topicos.js";

// Texto do campo vazio e do tooltip: as palavras do tópico, que é o que
// se precisa ver para nomeá-lo. O rótulo em vigor não serve, porque pode
// ser o próprio rótulo escrito à mão. A grade pré-fusão não tem palavras e
// cai no rótulo.
function palavrasDo(tp) {
  return tp.words && tp.words.length ? tp.words.join(" - ") : tp.label;
}

// Grade de inputs "um rótulo por tópico", compartilhada pelos rótulos do
// modelo atual, pelos do modelo pré-fusão e pelo escopo de tópicos das
// máscaras. Campo vazio significa "rótulo automático"; o placeholder mostra
// qual é.
//
// ``onSubmit`` liga o Enter ao lote inteiro. ``readOnly`` é o estado da
// máscara Original, que não é gravável.
//
// ``marcacao`` (``{marcados, onToggle}``) é o modo exclusão da aba
// Tópicos: cada linha ganha uma caixa de marcação, a linha inteira vira
// alvo de clique, os campos travam e os marcados saem riscados. A caixa é
// o que diz, sem texto, que o modo está ligado. Fora dele não há controle
// nenhum além do campo, então o Tab anda só de campo em campo.
//
// ``sizes`` põe o nº de documentos no fim da linha, só o número (a
// unidade fica no tooltip); ``trailing``
// (``{n: nó}``) é da grade pré-fusão, com o destino de cada tópico.
// ``legenda`` é uma linha que atravessa as colunas, no lugar do cabeçalho
// de coluna que a grade de várias colunas não comporta.
//
// O número ocupa dois dígitos alinhados à direita, como no rail da Etapa
// 08: os campos começam todos no mesmo x sem reservar folga à toa.
function LabelGrid({ topics, values, onChange, onSubmit, disabled, readOnly, marcacao, sizes, trailing, legenda }) {
  const { t } = useTranslation("modeling");
  const marcados = (marcacao && marcacao.marcados) || [];
  return (
    <div style={labelGridStyle}>
      {legenda && <div className="label-grid-legend mono">{legenda}</div>}
      {topics.map((tp, i) => {
        const color = TOPIC_PALETTE[i % TOPIC_PALETTE.length];
        const marcado = marcados.indexOf(tp.n) >= 0;
        const alternar = () => marcacao && !disabled && marcacao.onToggle(tp.n);
        return (
          <div
            key={tp.n}
            className={"topic-row" + (marcacao ? " marking" : "") + (marcado ? " selected" : "")}
            onClick={marcacao ? alternar : undefined}
          >
            {marcacao && (
              <input
                type="checkbox"
                className="topic-row-check"
                checked={marcado}
                readOnly
                tabIndex={-1}
                aria-label={palavrasDo(tp)}
              />
            )}
            <span
              className="topic-row-n mono"
              style={{
                color: marcado ? "var(--ink-4)" : color,
                textDecoration: marcado ? "line-through" : "none",
              }}
            >
              {numeroDeExibicao(tp.n)}
            </span>
            <input
              className="input mono topic-row-input"
              style={{ textDecoration: marcado ? "line-through" : "none" }}
              placeholder={palavrasDo(tp)}
              title={palavrasDo(tp)}
              value={values[tp.n] || ""}
              readOnly={readOnly || !!marcacao}
              disabled={disabled}
              tabIndex={marcacao ? -1 : undefined}
              onChange={(e) => onChange && onChange(tp.n, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && onSubmit) {
                  e.preventDefault();
                  onSubmit();
                }
              }}
            />
            {sizes && (
              <span
                className="topic-row-size mono"
                title={t("refine.docsShort", {
                  count: tp.n_documents || 0,
                  n: (tp.n_documents || 0).toLocaleString(localeUi()),
                })}
              >
                {(tp.n_documents || 0).toLocaleString(localeUi())}
              </span>
            )}
            {trailing && trailing[tp.n]}
          </div>
        );
      })}
    </div>
  );
}

// Campo numérico que mostra sempre duas casas (1.50, não 1.5), para quem
// arrasta o corte ou o limiar acompanhar as variações pequenas. Enquanto
// tem o foco, o texto é o que se digita; o valor só vai para cima quando
// é um número, e sair do campo volta às duas casas.
function NumeroDuasCasas({ value, onChange, min, max, disabled, className = "input mono" }) {
  const [texto, setTexto] = React.useState(null);
  return (
    <input
      type="number"
      className={className}
      min={min}
      max={max}
      step={0.01}
      disabled={disabled}
      value={texto ?? (Number.isFinite(value) ? value.toFixed(2) : "")}
      onFocus={(e) => setTexto(e.target.value)}
      onBlur={() => setTexto(null)}
      onChange={(e) => {
        setTexto(e.target.value);
        const v = parseFloat(e.target.value);
        if (Number.isFinite(v)) onChange(v);
      }}
    />
  );
}

// Normaliza o rascunho de rótulos da UI para o formato do backend:
// {topic_n(number): "rótulo"}, sem entradas vazias.
function cleanLabels(labels) {
  return Object.fromEntries(
    Object.entries(labels || {})
      .filter(([, v]) => v && v.trim().length > 0)
      .map(([k, v]) => [Number(k), v.trim()]),
  );
}

// Mesma limpeza, mas com a chave em texto — é o que o PATCH da máscara
// espera, já que os escopos futuros são chaveados por termo e modalidade.
function cleanLabelsStr(labels) {
  return Object.fromEntries(
    Object.entries(labels || {})
      .filter(([, v]) => v && v.trim().length > 0)
      .map(([k, v]) => [String(k), v.trim()]),
  );
}

// Moldura de toda aba da etapa. Só o corpo rola: a barra (à esquerda o
// título, que abre o balão de ajuda, e os cards de troca de vista; à
// direita, a linha de estado logo antes das ações), o aviso de
// sucesso ou erro e o cabeçalho opcional ficam parados, para os botões
// principais estarem sempre à vista, seja qual for o tamanho da lista.
//
// Com ``switcher``, o título nomeia a escolha que os cards fazem; sem ele,
// diz o que o corpo mostra.
//
// O aviso vale para o estado em que a ação terminou: quando ``draft``
// muda (o usuário voltou a editar), ele sai. É o que o distingue de um
// aviso de ontem, que ninguém lê e todo mundo precisa fechar.
function RefinePane({ title, help, acao, switcher, info, actions, success, error, draft, head, children }) {
  const [visto, setVisto] = React.useState(draft);
  React.useEffect(() => {
    setVisto(draft);
  }, [success, error]);
  const valeAinda = visto === draft;
  return (
    <div className="refine-pane">
      <div className="refine-pane-bar">
        <span className="refine-pane-title">
          <HelpTip title={title} content={help} />
        </span>
        {acao}
        {switcher}
        <span className="refine-pane-gap" />
        {info && <span className="refine-pane-info mono">{info}</span>}
        {actions}
      </div>
      {valeAinda && success && <div className="status-note status-note--ok mono refine-pane-msg">✓ {success}</div>}
      {valeAinda && error && <div style={{ ...errorStyle, marginTop: 0, marginBottom: 8 }}>⚠ {error}</div>}
      {head && <div className="refine-pane-head">{head}</div>}
      <div className="refine-pane-body">{children}</div>
    </div>
  );
}

// Botão só de ícone da barra: o traço do
// ``Icone``, com o nome da ação no title e no aria-label.
function BotaoIcone({ icone, titulo, onClick, disabled }) {
  return (
    <button
      type="button"
      className="btn ghost compact btn-icon"
      title={titulo}
      aria-label={titulo}
      disabled={disabled}
      onClick={onClick}
    >
      <Icone nome={icone} />
    </button>
  );
}

// Triângulo de "executar" em SVG: o glifo "▶" vira emoji (quadrado cinza)
// no Windows; o SVG herda a cor do texto do botão.
function PlayIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true" style={{ marginRight: 6 }}>
      <path d="M1.5 0.5 9 5 1.5 9.5z" />
    </svg>
  );
}

// Edição pendente na barra: sem alteração, nada;
// com alteração, "n alterações · descartar" no relato e o primário no fim.
// Devolve ``{info, acao}`` para a aba encaixar cada parte no seu lugar.
function edicaoPendente({ count, busy, disabled, applyLabel, onApply, onDiscard, t }) {
  if (!count && !busy) return { info: null, acao: null };
  return {
    info: count ? (
      <span>
        {t("refine.pendingN", { count })}
        {" · "}
        <button type="button" className="link-acao" onClick={onDiscard} disabled={disabled}>
          {t("refine.discardLink")}
        </button>
      </span>
    ) : null,
    acao: (
      <button className="btn primary compact" onClick={onApply} disabled={disabled}>
        {busy ? `↻ ${t("refine.saving")}` : <><PlayIcon />{applyLabel}</>}
      </button>
    ),
  };
}

// Menu de ações de uma aba. ``itens`` é ``[{label, onClick, danger,
// disabled}]``; um item falso é pulado, o que deixa o chamador escrever
// ``cond && {...}`` sem filtrar. O botão é um ``Icone`` (``menu`` por
// padrão). Ação destrutiva não mora aqui: fica à vista, num botão próprio;
// "limpar", que só marca o rascunho, é exceção.
// ``gatilho`` (``{className, label}``) troca o botão de ícone por outro
// desenho, como o card "+" da aba Máscaras.
function MenuMais({ itens, disabled, icone = "menu", titulo, gatilho }) {
  const { t } = useTranslation("modeling");
  const [aberto, setAberto] = React.useState(false);
  const ref = React.useRef(null);
  const visiveis = itens.filter(Boolean);
  if (!visiveis.length) return null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={gatilho ? gatilho.className : "btn ghost compact btn-icon"}
        title={titulo || t("refine.more")}
        aria-label={titulo || t("refine.more")}
        aria-expanded={aberto}
        disabled={disabled}
        onClick={() => setAberto((v) => !v)}
      >
        {gatilho ? gatilho.label : <Icone nome={icone} />}
      </button>
      <Popover open={aberto} onClose={() => setAberto(false)} anchorRef={ref} minWidth={220}>
        <div className="refine-menu">
          {visiveis.map((item) => (
            <button
              key={item.label}
              type="button"
              className={"refine-menu-item" + (item.danger ? " danger" : "")}
              disabled={item.disabled}
              onClick={() => {
                setAberto(false);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}

const errorStyle = {
  marginTop: 10,
  padding: "8px 12px",
  background: "var(--state-error-bg)",
  border: "1px solid var(--state-error-line)",
  color: "var(--state-error-ink)",
  fontFamily: "var(--mono)",
  fontSize: 11,
};

// Número de colunas pela largura disponível, não fixo: rótulo de tópico é
// texto livre e costuma ser longo, então cada campo precisa de espaço real.
// A rolagem é a do corpo da moldura, que é a única da aba.
const labelGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
  gap: "8px 18px",
  padding: "4px 0",
};

const noteStyle = {
  marginTop: 12,
  padding: "8px 12px",
  background: "#fff",
  border: "1px dashed var(--line-strong)",
  fontFamily: "var(--mono)",
  fontSize: 11,
  lineHeight: 1.5,
  color: "var(--ink-3)",
};

export {
  BotaoIcone,
  LabelGrid,
  MenuMais,
  NumeroDuasCasas,
  PlayIcon,
  RefinePane,
  cleanLabels,
  cleanLabelsStr,
  edicaoPendente,
  errorStyle,
  labelGridStyle,
  noteStyle,
  palavrasDo,
};
