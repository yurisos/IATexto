import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLayer } from "../layers.js";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { localeUi } from "../i18n/index.js";
import { useMetadataPair } from "../metadata_mask.jsx";
import { foraDoTab } from "../teclado_formularios.js";

// primitives.jsx — peças de apresentação compartilhadas por todo o wizard.
//
// Existem para tirar do estilo inline as formas que toda etapa precisa e
// cada uma reinventava do seu jeito: o aviso de estado (repetido em 23
// pontos, com dois tons de sucesso concorrentes), o cabeçalho de seção,
// a métrica gerada por um controle, o booleano liga/desliga e a camada
// flutuante de configuração. As classes vivem em ``styles.css``, na
// seção "COMPONENTES COMPARTILHADOS" — aqui fica só a estrutura.
//
// Nada neste arquivo fala com o backend nem carrega lógica de negócio.

const STATUS_KINDS = ["error", "ok", "warn", "info"];

// Faixa de aviso de estado. ``kind`` escolhe a paleta; ``mono`` mantém a
// monoespaçada usada em mensagens vindas do backend, e sai do caminho em
// texto corrido escrito para o usuário.
function StatusNote({ kind = "info", mono = true, children, style }) {
  const safeKind = STATUS_KINDS.indexOf(kind) >= 0 ? kind : "info";
  return (
    <div
      className={`status-note status-note--${safeKind}${mono ? " mono" : ""}`}
      style={style}
    >
      {children}
    </div>
  );
}

// Versão compacta do StatusNote para status inline (ex.: o estado de
// execução de um stage ao lado do título).
function StatusPill({ kind = "info", children, style }) {
  const safeKind = STATUS_KINDS.indexOf(kind) >= 0 ? kind : "info";
  return (
    <span className={`status-pill status-pill--${safeKind}`} style={style}>
      {children}
    </span>
  );
}

// Cabeçalho de bloco: título em versalete com filete, dica opcional à
// direita e um slot de ação (botão de configuração, por exemplo).
function Section({ title, hint, action }) {
  return (
    <div className="section-head">
      <h4 className="section-title">{title}</h4>
      {action}
      {hint && <span className="section-hint">{hint}</span>}
    </div>
  );
}

// Variante do cabeçalho de seção usada pelas vistas empilhadas do
// dashboard de resultados: além do cabeçalho, envolve o corpo da viz. Uma
// linha só, para não gastar altura: à esquerda o título, o ``action`` (o
// ⚙) e o ``switcher`` (os cards que trocam a vista da seção, ver
// ``SectionSwitch``); depois o ``hint``, dado curto sobre o resultado; e,
// encostado à direita, o ``aside`` (contagens e interruptores da vista).
// ``help`` põe a explicação no balão do título, que é onde ela mora: a
// linha do cabeçalho só relata estado. ``fill`` vira a seção em coluna
// elástica: o cabeçalho fica no tamanho natural e o corpo estica até o
// fim da área de viz — é o que faz o canvas das redes terminar na mesma
// linha do rail de tópicos.
function PanelSection({ title, help, hint, action, switcher, aside, children, fill = false }) {
  return (
    <div className={"r7-panel-section" + (fill ? " r7-fill-col" : "")}>
      <div className="r7-panel-section-head">
        <h3>
          {help ? <HelpTip title={title} content={help} /> : title}
          {action}
        </h3>
        {switcher}
        {hint && <span className="hint">{hint}</span>}
        {aside && <div className="r7-panel-section-aside">{aside}</div>}
      </div>
      {children}
    </div>
  );
}

// Cards que trocam a vista de uma seção (Final/Pré-fusão, 2D/3D,
// Absolutas/Relativas...). Moram no cabeçalho, logo depois do ⚙: é a
// mesma pergunta do título ("qual versão disto?"), então não merece uma
// linha própria. ``options`` é uma lista de ``[chave, rótulo, bloqueio]``;
// o terceiro item, opcional, desabilita o card e vira a dica dele.
function SectionSwitch({ options, value, onChange }) {
  return (
    <div className="section-switch" role="tablist">
      {options.map(([k, label, bloqueio]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={value === k}
          className={"section-switch__opt" + (value === k ? " is-active" : "")}
          disabled={Boolean(bloqueio)}
          title={typeof bloqueio === "string" ? bloqueio : undefined}
          onClick={() => onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// Número gerado por um controle, com rótulo e dica. Reaproveita as
// classes do ``cfg-row-metric`` para que a métrica colada a um controle e
// o indicador solto numa tela tenham exatamente a mesma forma.
function Metric({ value, label, hint, pending }) {
  const hasValue = value !== null && value !== undefined && value !== "";
  return (
    <div className={"cfg-row-metric" + (pending ? " is-pending" : "")}>
      <div className="cfg-row-metric-val">{hasValue ? value : "·"}</div>
      {label && <div className="cfg-row-metric-label">{label}</div>}
      {hint && <div className="cfg-row-metric-hint">{hint}</div>}
    </div>
  );
}

// Número exibido que vira campo de digitação com UM clique — o escape
// para quando o passo do slider ao lado é grosso demais (de 2 em 2, de
// 0,5 em 0,5) e o analista quer um valor exato fora da grade. O valor
// atual entra pré-selecionado, então digitar já o substitui.
//
// ``as`` escolhe a tag do número em repouso (``div.val`` no wizard,
// ``strong`` nos formulários das redes) e ``format`` só enfeita a
// exibição — a edição sempre mostra e aceita o número cru.
function EditableNumber({
  value, min, max, inputMax, step = 1, onChange, float = false, format, disabled = false,
  as: Tag = "span", className, style, inputClassName = "val-input",
  title,
}) {
  const { t } = useTranslation("app");
  // Default traduzido resolvido no render (não no default do parâmetro),
  // para acompanhar a troca de idioma.
  const tituloFinal = title === undefined ? t("editable.numberTitle") : title;
  const [editing, setEditing] = useState(false);
  const inputRef = useRef(null);
  useEffect(() => {
    if (!editing || !inputRef.current) return;
    inputRef.current.focus();
    if (typeof editing === "string") inputRef.current.value = editing;
    else inputRef.current.select();
  }, [editing]);

  // Confirma o valor digitado, clampado a [min, teto], e sai da edição.
  //
  // O teto do digitado é ``inputMax`` quando ele existe, e não ``max``: onde
  // o trilho só desenha uma faixa usável (o teto do vocabulário para em 50
  // mil), digitar acima dela devolvia o teto do trilho sem avisar.
  const commit = (raw) => {
    const parsed = float ? parseFloat(raw) : parseInt(raw, 10);
    if (!Number.isNaN(parsed)) {
      const teto = inputMax === undefined || inputMax === null ? max : inputMax;
      const lo = min === undefined || min === null ? -Infinity : Number(min);
      const hi = teto === undefined || teto === null ? Infinity : Number(teto);
      onChange(Math.min(hi, Math.max(lo, parsed)));
    }
    setEditing(false);
  };

  // Um clique abre a edição; o ``preventDefault`` impede que o clique
  // suba como ativação do ``<label>`` que envolve alguns dos sliders e
  // roube o foco de volta para o trilho. Um ``data-semente`` (o algarismo
  // digitado no trilho, ver ``teclado_formularios.js``) abre a edição já
  // com ele no lugar do valor.
  const open = (e) => {
    const semente = e.currentTarget.dataset.semente;
    delete e.currentTarget.dataset.semente;
    if (disabled) return;
    e.preventDefault();
    setEditing(semente || true);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="number"
        className={inputClassName}
        min={min}
        max={inputMax ?? max}
        step={step}
        defaultValue={value}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(e.target.value);
          if (e.key === "Escape") { e.preventDefault(); setEditing(false); }
        }}
      />
    );
  }

  return (
    <Tag
      className={disabled ? className : [className, "val-editable"].filter(Boolean).join(" ")}
      style={style}
      title={disabled ? undefined : tituloFinal}
      onClick={open}
    >
      {format
        ? format(value)
        : float && typeof value === "number"
          ? value.toLocaleString(localeUi(), { useGrouping: false, maximumFractionDigits: 6 })
          : value}
    </Tag>
  );
}

// Texto exibido que vira campo de digitação com UM clique — o irmão do
// ``EditableNumber`` para nomes. Nasceu para os rótulos de comunidade das
// redes, em que o nome automático é um bom palpite e o usuário troca o
// que não serviu, sem precisar de um botão "editar" por linha.
//
// Confirma com Enter ou ao sair do campo, desiste com Esc. Campo vazio é
// um valor legítimo: quem apaga está dizendo "volte ao automático", e a
// decisão do que fazer com isso é de quem chamou.
// ``abrirCom="duplo"`` reserva o clique simples para o que já estava no
// elemento — numa linha que também liga e desliga alguma coisa, abrir a
// edição a cada clique tiraria o gesto principal de quem o usava.
function EditableText({
  value, onChange, placeholder, disabled = false, abrirCom = "clique",
  as: Tag = "span", className, style, inputClassName = "val-input",
  title,
}) {
  const { t } = useTranslation("app");
  // Default traduzido resolvido no render (não no default do parâmetro),
  // para acompanhar a troca de idioma.
  const tituloFinal = title === undefined
    ? (abrirCom === "duplo" ? t("editable.textTitleDouble") : t("editable.textTitleClick"))
    : title;
  const [editando, setEditando] = useState(false);
  const campoRef = useRef(null);
  useEffect(() => {
    if (!editando || !campoRef.current) return;
    campoRef.current.focus();
    campoRef.current.select();
  }, [editando]);

  const confirmar = (bruto) => {
    onChange(bruto);
    setEditando(false);
  };

  if (editando) {
    return (
      <input
        ref={campoRef}
        type="text"
        className={inputClassName}
        placeholder={placeholder}
        defaultValue={value}
        onBlur={(e) => confirmar(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") confirmar(e.target.value);
          if (e.key === "Escape") { e.preventDefault(); setEditando(false); }
        }}
      />
    );
  }

  const abrir = (e) => {
    if (disabled) return;
    e.preventDefault();
    setEditando(true);
  };

  return (
    <Tag
      className={disabled ? className : [className, "val-editable"].filter(Boolean).join(" ")}
      style={style}
      title={disabled ? undefined : tituloFinal}
      {...(abrirCom === "duplo" ? { onDoubleClick: abrir } : { onClick: abrir })}
    >
      {value || placeholder}
    </Tag>
  );
}

// Trilho de slider, no padrão único do app: carril fino preenchido até o
// valor atual e bolinha sólida sem borda. Existe para não haver duas
// estéticas de slider na mesma tela — o ``<input type="range">`` cru, com
// ``accentColor``, é desenhado pelo sistema e destoa de tudo à volta.
//
// O preenchimento sai de ``--pct`` porque o webkit não tem pseudo-elemento
// de progresso; o Firefox tem, e o CSS usa ``::-moz-range-progress`` lá.
// ``onChange`` recebe o valor já convertido em ``Number``.
function Trilho({
  value, min = 0, max = 100, step = 1, onChange, disabled = false,
  className, style, ...resto
}) {
  const lo = Number(min);
  const hi = Number(max);
  const bruto = hi > lo ? ((Number(value) - lo) / (hi - lo)) * 100 : 0;
  const pct = Math.min(100, Math.max(0, Number.isFinite(bruto) ? bruto : 0));
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      className={["app-slider", className].filter(Boolean).join(" ")}
      style={{ "--pct": `${pct}%`, ...style }}
      onChange={(e) => onChange(Number(e.target.value))}
      {...resto}
    />
  );
}

// Campo de slider compacto — rótulo, trilho e valor editável numa linha
// só (label | trilho | valor), para os formulários com muitos campos de
// escala/percentual lado a lado (as três redes vis.js da Etapa 08 (Resultados)). O
// wizard resolve o mesmo problema com ``Field`` + ``SliderValue``, mas
// reserva uma linha inteira só para o rótulo — vale a pena lá, onde os
// rótulos são frases; aqui, onde são "mín."/"máx." ou um rótulo curto,
// ele cabe ao lado do trilho e a linha extra só custava espaço.
//
// Com ``float``, o valor sai com as casas decimais do passo, fixas: "0,9"
// virando "0,85" no arraste mudava a largura da coluna e o trilho, e o
// cursor perdia o polegar no meio do arraste.
function SliderField({ label, value, onChange, min, max, step = 1, float = false, labelWidth }) {
  const casas = float ? casasDoPasso(step) : 0;
  const formatar = float
    ? (v) => (Number.isFinite(Number(v)) ? Number(v).toLocaleString(localeUi(), { useGrouping: false, minimumFractionDigits: casas, maximumFractionDigits: casas }) : v)
    : undefined;
  return (
    <div className={label ? "slider-field" : "slider-field slider-field--sem-rotulo"}>
      {label ? <span className="slider-field__label" style={labelWidth ? { width: labelWidth } : undefined}>{label}</span> : null}
      <Trilho min={min} max={max} step={step} value={value} onChange={onChange} />
      <EditableNumber as="strong" className="slider-field__valor" inputClassName="val-input val-input--inline" value={value} min={min} max={max} step={step} float={float} format={formatar} onChange={onChange} />
    </div>
  );
}

// Casas decimais de um passo (0,05 → 2; 1 → 0).
function casasDoPasso(step) {
  const texto = String(step);
  const ponto = texto.indexOf(".");
  return ponto < 0 ? 0 : texto.length - ponto - 1;
}

// Trilho com o rótulo em cima, para os nomes que não cabem ao lado dele
// numa coluna estreita ("Percentil mín. complementares"). O ``SliderField``
// põe rótulo, trilho e número na mesma linha — ótimo para "mín."/"máx.",
// mas com rótulo longo o carril ficava curto demais para ajustar.
const ROTULO_CAMPO_SLIDER = { fontSize: 11, color: "var(--ink-3)" };

function CampoSlider({ titulo, labelSt = ROTULO_CAMPO_SLIDER, ...resto }) {
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={labelSt}>{titulo}</div>
      <SliderField label="" {...resto} />
    </div>
  );
}

// Booleano liga/desliga. O rótulo visível descreve o estado ATUAL, não a
// ação — é o que o par de botões "ativar/desativar" fazia de forma
// ambígua, com um texto diferente a cada ocorrência. ``name`` é o nome do
// parâmetro controlado: fica só para leitores de tela, que senão ouviriam
// "ativada, interruptor" sem saber ativada o quê.
function Toggle({ value, onChange, name, onLabel, offLabel, disabled = false }) {
  const { t } = useTranslation("app");
  const ligado = onLabel === undefined ? t("toggle.on") : onLabel;
  const desligado = offLabel === undefined ? t("toggle.off") : offLabel;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!value}
      aria-label={name}
      className={"toggle" + (value ? " on" : "")}
      disabled={disabled}
      onClick={() => onChange(!value)}
    >
      <span className="toggle-track"><span className="toggle-thumb" /></span>
      <span className="toggle-label">{value ? ligado : desligado}</span>
    </button>
  );
}

// Nota de rodapé na palavra de uma linha de vocabulário que é, ela mesma,
// uma forma do texto que a normalização manda para OUTRO lugar.
//
// Os dicionários de lema são encadeados e a lematização aplica um passo só:
// "avancées" vira "avancée", que vira "avancé", que vira "avancer". O token
// "avancé" da linha é feito de "avancée", enquanto a forma "avancé" que
// aparece no texto vai para "avancer" e produz outra linha. As duas ficam
// lado a lado parecendo falha de deduplicação, e a saída — escrever a
// correção no dicionário do projeto — não ocorre a ninguém sem o aviso.
//
// Usada pelas duas tabelas de vocabulário (Etapa 04 e a do tópico), que
// recebem os mesmos dois campos do servidor.
function MarcaDeForma({ palavra, reduzPara, formaEStopword }) {
  const { t } = useTranslation("preparation");
  if (formaEStopword) {
    return (
      <span
        className="forma-tag"
        title={t("preproc.formTag.stopwordTitle", { word: palavra })}
      >
        ·stopword
      </span>
    );
  }
  if (!reduzPara) return null;
  return (
    <span
      className="forma-tag"
      title={t("preproc.formTag.reducesTitle", { word: palavra, target: reduzPara })}
    >
      →{reduzPara}
    </span>
  );
}

// Rodapé de paginação padrão do app: seletor de itens por página, range
// exato ("início–fim de total") e primeira/anterior/próxima/última. Nasceu
// em ``texts_panel.jsx`` (o único lugar que tinha o total exato vindo do
// servidor para calcular o range) e foi generalizado para qualquer tabela
// ou lista paginada pelo servidor — ``pageSizes`` deixa cada consumidor
// escolher sua própria faixa de tamanhos. ``extra`` é o vão do meio, para
// o controle de navegação que só uma lista tem — hoje o "ir para" da aba
// de corpus, que sem ele sobraria numa linha própria acima do rodapé.
// ``className`` acrescenta uma variante (``pager--modal`` no rodapé de modal).
// ``PAGE_SIZES_TABELA`` é a faixa única das tabelas do app (começam em
// ``PAGE_SIZE_TABELA``). Os leitores de texto (lista de textos, aba Corpus)
// têm linhas longas e mantêm faixas menores, passadas em ``pageSizes``.
const PAGE_SIZES_TABELA = [10, 20, 50, 100];
const PAGE_SIZE_TABELA = 20;
const DEFAULT_PAGE_SIZES = [5, 10, 15, 20];
function Pager({ total, page, pageSize, onPage, onPageSize, pageSizes = DEFAULT_PAGE_SIZES, extra = null, className = "" }) {
  const { t } = useTranslation("app");
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const inicio = total ? page * pageSize + 1 : 0;
  const fim = Math.min((page + 1) * pageSize, total);
  const primeira = page === 0;
  const ultima = page >= totalPages - 1;
  return (
    <div className={className ? `pager ${className}` : "pager"}>
      <label className="pager__size">
        <span className="pager__size-label">{t("pager.perPage")}</span>
        <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {pageSizes.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      {extra}
      <div className="pager__nav">
        <span className="pager__range">{t("pager.range", { from: inicio, to: fim, total })}</span>
        <button type="button" className="pager__end" disabled={primeira} onClick={() => onPage(0)} title={t("pager.first")}>|‹</button>
        <button type="button" disabled={primeira} onClick={() => onPage(page - 1)} title={t("pager.prev")}>‹</button>
        <button type="button" disabled={ultima} onClick={() => onPage(page + 1)} title={t("pager.next")}>›</button>
        <button type="button" className="pager__end" disabled={ultima} onClick={() => onPage(totalPages - 1)} title={t("pager.last")}>›|</button>
      </div>
    </div>
  );
}

// "Ir para [nº]": salto direto a um item pelo número (1 a ``total``), no
// mesmo desenho do salto da aba Corpus (``.cpx-salto``). ``onIr`` recebe o
// número digitado; fora do intervalo, nada acontece.
function IrPara({ id, total, onIr, disabled = false }) {
  const { t } = useTranslation("results");
  const [valor, setValor] = useState("");
  const ir = (e) => {
    e.preventDefault();
    const n = parseInt(valor, 10);
    if (!Number.isFinite(n) || n < 1 || n > total) return;
    onIr(n);
    setValor("");
  };
  return (
    <form className="cpx-salto" onSubmit={ir}>
      <label htmlFor={id}>{t("corpus.goTo")}</label>
      <input
        id={id}
        type="number"
        min={1}
        max={total || 1}
        value={valor}
        disabled={disabled}
        onChange={(e) => setValor(e.target.value)}
        placeholder={t("corpus.goToPlaceholder")}
      />
    </form>
  );
}

const BOTOES_DE_ESCOLHA = '[role="switch"], .segmented > button';
const FOCUSABLE ="input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex=\"-1\"])";

// Paradas do Tab visíveis dentro de ``root``, na ordem do DOM: as mesmas
// de ``teclado_formularios.js``, sem os títulos com balão nem o que o Tab
// pula.
function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null && el.tabIndex >= 0 && !foraDoTab(el));
}

// Camada flutuante em portal para ``body``, com posição calculada a
// partir do retângulo do gatilho (``anchorRef``). Fecha com clique fora
// ou Esc. Antes disto o popover era ``position: absolute`` dentro da
// própria árvore — qualquer coluna com ``overflow: hidden`` (ou
// ``overflow-x: hidden``, como as colunas estreitas de configuração)
// recortava o balão, e perto da borda direita ele também podia nascer
// parcialmente fora da viewport. O portal resolve o recorte; o cálculo
// de posição com clamp resolve o vazamento pela borda.
// ``width`` fixa a medida do balão; ``minWidth`` só estabelece um piso e
// deixa o resto por conta do conteúdo. A diferença importa porque o balão
// é ``position: fixed`` e portanto se dimensiona por ``max-content``: com
// só um piso, um formulário de colunas largas cresce indefinidamente até
// o teto de viewport, que não é medida de projeto nenhuma. Menus de campo
// único seguem no piso; os de formulário passam ``width``.
function Popover({ open, onClose, children, minWidth = 260, width: larguraFixa, anchorRef, side = "left" }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  // Enquanto ``false``, o balão já está no DOM (para medir sua altura
  // real) mas invisível — evita o flash na posição errada que a
  // estimativa fixa de antes produzia.
  const [ready, setReady] = useState(false);
  useLayer(onClose, { open, restoreFocus: false });

  // 1ª fase: assim que abre, posiciona um palpite (logo abaixo do
  // gatilho) só para o balão entrar no DOM e virar mensurável.
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      setReady(false);
      return;
    }
    if (!anchorRef?.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const margin = 16;
    const width = larguraFixa ?? minWidth;
    const maxLeft = window.innerWidth - width - margin;
    const candidate = side === "right" ? rect.right + 6 : rect.left;
    const left = Math.min(Math.max(candidate, margin), Math.max(maxLeft, margin));
    setPos({ top: rect.bottom + 6, left });
  }, [open, anchorRef, minWidth, larguraFixa, side]);

  // 2ª fase: com o balão já renderizado (``ref.current`` existe),
  // mede a altura real e decide abrir para cima/baixo e recorta a
  // esquerda pela largura real — não pela estimativa de ``minWidth``.
  // Sem isto, conteúdo mais alto que os ~220px chutados podia decidir
  // abrir para baixo quando não cabia, ou para cima sem saber que
  // também não cabia ali, deixando o balão parcialmente fora da tela.
  //
  // O ``maxHeight`` sai da folga geométrica do lado escolhido, não da
  // altura do conteúdo, e o lado de cima é ancorado pelo ``bottom``: com
  // essas duas coisas o balão fica incapaz de vazar mesmo crescendo
  // *depois* de posicionado — a medição roda uma vez por abertura, e
  // marcar "Metadados" no menu da AFC, por exemplo, acrescenta um bloco
  // inteiro de variáveis que antes empurrava o rodapé para fora da tela.
  useLayoutEffect(() => {
    if (!open || !pos || ready || !ref.current || !anchorRef?.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const popRect = ref.current.getBoundingClientRect();
    const margin = 16;
    const gap = 6;
    const width = popRect.width || larguraFixa || minWidth;
    const maxLeft = window.innerWidth - width - margin;
    const candidate = side === "right" ? rect.right + gap : rect.left;
    const left = Math.min(Math.max(candidate, margin), Math.max(maxLeft, margin));
    const below = window.innerHeight - rect.bottom - gap - margin;
    const above = rect.top - gap - margin;
    // Cabendo embaixo, abre embaixo; senão em cima. Não cabendo em
    // nenhum dos dois, fica no lado mais folgado e o conteúdo rola.
    const openBelow = popRect.height <= below || below >= above;
    setPos(openBelow
      ? { top: rect.bottom + gap, left, maxHeight: below }
      : { bottom: window.innerHeight - rect.top + gap, left, maxHeight: above });
    setReady(true);
  }, [open, pos, ready, anchorRef, minWidth, side]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (
        ref.current && !ref.current.contains(e.target) &&
        anchorRef?.current && !anchorRef.current.contains(e.target)
      ) {
        onClose();
      }
    };
    // Scroll/resize invalidam a medição — recomeça da 1ª fase. O
    // ``maxHeight`` sai junto: com ele posto, a nova medição leria a
    // altura já recortada no lugar da natural, e a escolha do lado sairia
    // enviesada para baixo.
    const reposition = () => {
      setReady(false);
      setPos((p) => (p && p.maxHeight != null ? { ...p, maxHeight: null } : p));
    };
    // ``scroll`` não borbulha, então só chega ao listener do ``window``
    // pela fase de captura — e essa fase também vê a rolagem do PRÓPRIO
    // popover (o form interno, ou a lista de metadados, ambos com overflow
    // próprio). Sem este filtro, rolar o conteúdo reabre a 1ª fase a cada
    // evento: o balão pisca invisível, é remedido e reposicionado — e como
    // nada limita a largura por cima, cada remedição podia render um
    // pouco mais larga que a anterior, numa rede que só cresce.
    const onWindowScroll = (e) => {
      if (ref.current && ref.current.contains(e.target)) return;
      reposition();
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onWindowScroll, true);
    window.addEventListener("resize", reposition);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onWindowScroll, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open, onClose, anchorRef]);

  // Ao ficar visível, o foco entra no primeiro campo: o balão vive em
  // portal no fim do ``body``, e sem isto o Tab seguia do gatilho para o
  // resto da página. Ao fechar, o foco volta ao gatilho, a menos que já
  // tenha ido para outro lugar (o clique fora que fechou o balão). São
  // dois efeitos porque ``ready`` também cai a cada rolagem (remedição),
  // e isso não é fechar.
  useEffect(() => {
    if (!open || !ready || !ref.current || ref.current.contains(document.activeElement)) return;
    focusables(ref.current)[0]?.focus();
  }, [open, ready]);
  useEffect(() => {
    if (!open) return undefined;
    const anchor = anchorRef?.current;
    return () => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && anchor && document.body.contains(anchor)) anchor.focus({ preventScroll: true });
    };
  }, [open, anchorRef]);

  // Tab e Shift+Tab circulam dentro do balão.
  const onKeyDownTrap = (e) => {
    if (e.key !== "Tab" || e.defaultPrevented || !ref.current) return;
    const items = focusables(ref.current);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!open || !pos) return null;
  return createPortal(
    <div
      ref={ref}
      className="popover"
      onKeyDown={onKeyDownTrap}
      style={{
        position: "fixed", top: pos.top, bottom: pos.bottom, left: pos.left,
        minWidth: larguraFixa ?? minWidth,
        width: larguraFixa ?? undefined,
        maxHeight: pos.maxHeight ?? undefined,
        visibility: ready ? "visible" : "hidden",
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

// Menu de parâmetros num popover: a camada flutuante acima mais a moldura
// que todo menu de configuração repetia por conta própria — título, envio
// por Enter e o par de ações. Cada tela entrega só os seus campos.
//
// ``width`` acompanha o conteúdo: um menu de duas colunas e catorze campos
// e outro com um único número não têm por que ter a mesma medida. O que é
// igual em todos é a moldura.
// ``fixarLargura`` distingue os dois regimes do ``Popover``: um menu de
// campo único cresce com o conteúdo a partir de ``width`` como piso; um
// formulário de colunas usa ``width`` como medida exata, senão não há o
// que force as colunas a caber — elas é que decidem a largura do balão.
function ConfigPopover({
  open, onClose, anchorRef, title,
  submitLabel, width = 260, fixarLargura = false, onSubmit, children, side = "left",
}) {
  const { t } = useTranslation("app");
  // Defaults traduzidos resolvidos no render (não no default do
  // parâmetro), para acompanhar a troca de idioma.
  const tituloFinal = title === undefined ? t("configPopover.title") : title;
  const rotuloEnvio = submitLabel === undefined ? t("common:actions.apply") : submitLabel;
  const latest = useRef({ onSubmit, onClose });
  latest.current = { onSubmit, onClose };
  const submit = () => {
    latest.current.onSubmit();
    latest.current.onClose();
  };

  // Enter envia, também num <select> fechado (aberto, a lista é que recebe
  // o Enter para escolher; fechado, o Enter só a reabriria), num
  // interruptor e numa opção de grupo, que se trocam pelo espaço e pelas
  // setas. Num botão de ação (Cancelar), vale o botão; Ctrl+Enter envia
  // de qualquer campo. O envio
  // espera um tique: o mesmo Enter confirma o campo em edição (o
  // \`\`EditableNumber\`\` grava no seu próprio keydown), e enviar na hora
  // aplicava o valor anterior, porque o \`\`onSubmit\`\` desta renderização
  // ainda não viu o que foi digitado. Depois do tique vale o mais recente.
  // O campo perde o foco antes, para os que só ajustam o valor no ``blur``
  // (limites mínimo e máximo) também valerem.
  const onKeyDown = (e) => {
    const acao = e.target.tagName === "BUTTON" && !e.target.matches(BOTOES_DE_ESCOLHA);
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey || !acao)) {
      e.preventDefault();
      e.target.blur?.();
      setTimeout(submit, 0);
    }
  };

  return (
    <Popover
      open={open}
      onClose={onClose}
      anchorRef={anchorRef}
      minWidth={fixarLargura ? undefined : width}
      width={fixarLargura ? width : undefined}
      side={side}
    >
      {/* Largura vem do ``min-width`` do popover e altura do ``max-height``
          que ele calcula a partir do espaço livre na tela; o formulário só
          preenche (``min-height: 0`` é o que deixa um item flex encolher
          abaixo do próprio conteúdo). Era um ``70vh`` fixo no formulário,
          que ignorava a posição do gatilho e por isso vazava a tela quando
          o menu abria na metade de baixo.

          Quem rola é só a faixa dos campos: título e ações ficam presos nas
          pontas, senão "Aplicar" desce junto com o conteúdo e some — o que
          dói mais agora que a altura acompanha o espaço disponível e pode
          ser bem menor que a lista de parâmetros. ``overflowX`` precisa ser
          explícito: com ``overflow-y: auto`` e ``overflow-x: visible``, o
          CSS promove o eixo horizontal a ``auto`` sozinho, e qualquer sobra
          de subpixel já desenha uma barra de rolagem — que aqui nunca tem
          para onde rolar. */}
      {/* Sem a validação do navegador: número fora da faixa ou do passo é
          ajustado ao aplicar (``lerNaFaixa``), e não recusado. */}
      <form
        noValidate
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        onKeyDown={onKeyDown}
        style={{ width: "100%", flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column" }}
      >
        <div className="popover-title">{tituloFinal}</div>
        <div style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", overflowX: "hidden" }}>
          {children}
        </div>
        {/* Primário por último, à direita, como nos modais. */}
        <div className="popover-actions">
          <button type="button" className="btn ghost" data-tab-skip onClick={onClose}>{t("common:actions.cancel")}</button>
          <button type="submit" className="btn primary">{rotuloEnvio}</button>
        </div>
      </form>
    </Popover>
  );
}

// Largura/altura mínimas aceitas nos campos de dimensão. Abaixo disso o
// Plotly desenha um gráfico sem área de plotagem útil, então o valor é
// elevado ao mínimo em vez de recusado. Acima do máximo, rebaixado.
const PLOT_DIM_MIN_WIDTH = 200;
const PLOT_DIM_MIN_HEIGHT = 150;
const PLOT_DIM_MAX = 4000;

// Lê um campo numérico de menu ⚙ dentro da faixa: vazio ou inválido vira
// ``padrao``; fora da faixa, a ponta mais próxima, sem aviso.
function lerNaFaixa(raw, min, max, padrao, { inteiro = true } = {}) {
  const n = inteiro ? parseInt(raw, 10) : parseFloat(raw);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(Math.max(n, min), max);
}

// Lê um campo de dimensão do ``PlotDimensions``: campo vazio (ou valor
// não-numérico) significa automático, e automático é ``null`` — é assim
// que os componentes de viz distinguem "acompanhe o painel" de "use esta
// medida". Valores válidos abaixo do mínimo sobem para ele.
function parsePlotDimension(raw, min = PLOT_DIM_MIN_WIDTH) {
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(Math.max(parsed, min), PLOT_DIM_MAX);
}

// Par largura × altura de um gráfico Plotly, na mesma forma em todos os
// menus ⚙. Antes cada tela escrevia o seu: três redações de rótulo, duas
// disposições, e "vazio" querendo dizer coisas diferentes em cada uma
// (ora a largura do painel, ora 1024, ora 900). Aqui vazio quer dizer
// automático nos dois campos, sempre.
//
// ``heightAuto`` esconde o campo de altura para os gráficos que a
// calculam sozinhos a partir dos dados — hoje só o dendrograma, cuja
// altura cresce com o número de tópicos e ficaria ilegível se fixada.
function PlotDimensions({ width, onWidthChange, height, onHeightChange, heightAuto = false }) {
  const { t } = useTranslation("app");
  return (
    <div className="plot-dims">
      <div className="popover-caption">{t("plotDims.caption")}</div>
      <div className={"plot-dims-grid" + (heightAuto ? " is-single" : "")}>
        <label className="plot-dims-field">
          <span className="plot-dims-label">{t("plotDims.width")}</span>
          <input
            type="number"
            className="popover-input"
            min={PLOT_DIM_MIN_WIDTH}
            max="4000"
            step="50"
            placeholder={t("plotDims.auto")}
            value={width}
            onChange={(e) => onWidthChange(e.target.value)}
          />
        </label>
        {!heightAuto && (
          <label className="plot-dims-field">
            <span className="plot-dims-label">{t("plotDims.height")}</span>
            <input
              type="number"
              className="popover-input"
              min={PLOT_DIM_MIN_HEIGHT}
              max="4000"
              step="50"
              placeholder={t("plotDims.auto")}
              value={height}
              onChange={(e) => onHeightChange(e.target.value)}
            />
          </label>
        )}
      </div>
    </div>
  );
}

// Lê o campo "Visíveis" do ``PlotLabels``: vazio ou inválido vira 0, que
// quer dizer "só o espaço limita".
function parseLimiteRotulos(valor) {
  return Math.min(Math.max(parseInt(valor, 10) || 0, 0), 2000);
}

// Colunas marcadas no seletor de variáveis. ``selecao`` nula = todas.
function variaveisMarcadas(variaveis, selecao) {
  const colunas = variaveis.map((v) => v.column || v.name);
  return selecao == null ? colunas : colunas.filter((c) => selecao.includes(c));
}

// Quantas categorias de uma variável aberta aparecem antes do "+ N
// categorias".
const CATEGORIAS_VISIVEIS = 10;

// Categorias de análise por coluna original, para o seletor de variáveis:
// ``{coluna: [{rotulo, label, n}]}``, da maior para a menor, só nas
// variáveis com mais de uma categoria (a booleana de dummy única não abre).
// Lidas do inventário de rótulos quando ``ativo`` (o menu aberto); sem a rota
// (ou com erro) o seletor fica só com as variáveis.
function useCategoriasDasVariaveis(backend, ativo) {
  const [categorias, setCategorias] = useState({});
  const api = backend && backend.api;
  const id = backend && backend.project && backend.project.id;
  useEffect(() => {
    if (!ativo || !api || !api.getMetadataLabels || !id) return undefined;
    let vivo = true;
    api
      .getMetadataLabels(id)
      .then((inv) => vivo && setCategorias(categoriasDoInventario(inv)))
      .catch(() => vivo && setCategorias({}));
    return () => {
      vivo = false;
    };
  }, [api, id, ativo]);
  return categorias;
}

// O inventário de rótulos no formato do seletor (ver o hook acima).
function categoriasDoInventario(inventario) {
  const porColuna = {};
  for (const v of (inventario && inventario.variables) || []) {
    if (v.group !== "analysis" || (v.values || []).length < 2) continue;
    porColuna[v.original || v.name] = v.values
      .map((c) => ({ rotulo: c.display, label: c.label, variavel: v.name, n: c.n ?? 0 }))
      .sort((a, b) => b.n - a.n);
  }
  return porColuna;
}

// Estado de uma variável no seletor: "todas" (marcada, nenhuma categoria
// excluída), "parte" (marcada com exclusões) ou "nenhuma".
function estadoDaVariavel(marcada, cats, excluidas) {
  if (!marcada) return "nenhuma";
  return (cats || []).some((c) => excluidas.has(c.rotulo)) ? "parte" : "todas";
}

// Caixa de três estados: o ▣ é o ``indeterminate`` nativo.
function CaixaTriestado({ estado, onChange }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = estado === "parte";
  }, [estado]);
  return <input ref={ref} type="checkbox" checked={estado === "todas"} onChange={onChange} />;
}

// Lista de variáveis de um menu ⚙ (AC e rede de tópicos): a caixa da variável marca ou limpa todas as categorias dela, e ▸/▾
// abre a lista das categorias (N de documentos à direita, da maior para a
// menor; acima de ``CATEGORIAS_VISIVEIS``, "+ N categorias"). ``selecao``:
// nula com todas marcadas, lista vazia com nenhuma. ``excluidas``: rótulos
// de categoria tirados de variáveis marcadas; sem ``categorias`` o seletor
// é só de variáveis.
function SeletorDeVariaveis({ variaveis, selecao, onChange, rotulo, categorias = {}, excluidas = [], onExcluidasChange }) {
  const { t } = useTranslation("app");
  const [abertas, setAbertas] = useState(() => new Set());
  const [inteiras, setInteiras] = useState(() => new Set());
  const marcadas = variaveisMarcadas(variaveis, selecao);
  const fora = new Set(excluidas || []);
  const todas = marcadas.length === variaveis.length && fora.size === 0;
  const comCategorias = Boolean(onExcluidasChange);

  const emitir = (novasMarcadas, novasFora) => {
    onChange(novasMarcadas.length === variaveis.length ? null : novasMarcadas);
    if (comCategorias) onExcluidasChange([...novasFora]);
  };
  const semAsDaColuna = (col) => new Set([...fora].filter((r) => !(categorias[col] || []).some((c) => c.rotulo === r)));
  const alternarVariavel = (col) => {
    const estado = estadoDaVariavel(marcadas.includes(col), categorias[col], fora);
    const outras = marcadas.filter((c) => c !== col);
    emitir(estado === "todas" ? outras : [...outras, col], semAsDaColuna(col));
  };
  const alternarCategoria = (col, rotuloCat) => {
    const cats = categorias[col] || [];
    const marcada = marcadas.includes(col);
    const novasFora = marcada ? new Set(fora) : new Set([...semAsDaColuna(col), ...cats.map((c) => c.rotulo)]);
    if (novasFora.has(rotuloCat)) novasFora.delete(rotuloCat);
    else novasFora.add(rotuloCat);
    if (cats.every((c) => novasFora.has(c.rotulo))) {
      emitir(marcadas.filter((c) => c !== col), new Set([...novasFora].filter((r) => !cats.some((c) => c.rotulo === r))));
      return;
    }
    emitir(marcada ? marcadas : [...marcadas, col], novasFora);
  };
  const alternarConjunto = (setter, col) =>
    setter((atual) => {
      const novo = new Set(atual);
      if (novo.has(col)) novo.delete(col);
      else novo.add(col);
      return novo;
    });

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
        <span style={{ fontSize: 11, color: "var(--ink-3)" }}>{rotulo}</span>
        <button
          type="button"
          style={ESTILO_LINK_SELETOR}
          onClick={() => emitir(todas ? [] : variaveis.map((v) => v.column || v.name), new Set())}
        >
          {t(todas ? "variableSelect.clear" : "variableSelect.selectAll")}
        </button>
      </div>
      <div style={{ maxHeight: abertas.size ? 300 : 120, overflowY: "auto", paddingRight: 4 }}>
        {variaveis.map((v) => {
          const col = v.column || v.name;
          const cats = comCategorias ? categorias[col] : null;
          const aberta = Boolean(cats) && abertas.has(col);
          return (
            <div key={col}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 5 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", flex: 1, minWidth: 0 }}>
                  <CaixaTriestado estado={estadoDaVariavel(marcadas.includes(col), cats, fora)} onChange={() => alternarVariavel(col)} />
                  <span style={{ color: "var(--ink-2)", fontSize: 12, overflowWrap: "anywhere" }}>{v.name || v.column}</span>
                </label>
                {cats && (
                  <button
                    type="button"
                    aria-expanded={aberta}
                    aria-label={t(aberta ? "variableSelect.collapse" : "variableSelect.expand")}
                    title={t(aberta ? "variableSelect.collapse" : "variableSelect.expand")}
                    style={{ ...ESTILO_LINK_SELETOR, textDecoration: "none", width: 16 }}
                    onClick={() => alternarConjunto(setAbertas, col)}
                  >
                    {aberta ? "▾" : "▸"}
                  </button>
                )}
              </div>
              {aberta && (
                <ListaDeCategorias
                  cats={cats}
                  inteira={inteiras.has(col)}
                  onInteira={() => alternarConjunto(setInteiras, col)}
                  marcada={marcadas.includes(col)}
                  fora={fora}
                  onAlternar={(r) => alternarCategoria(col, r)}
                />
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

const ESTILO_LINK_SELETOR = { background: "none", border: "none", cursor: "pointer", color: "var(--ink-3)", fontSize: 11, padding: 0, textDecoration: "underline" };

// As categorias de uma variável aberta, recuadas sob ela. A categoria passa
// pela máscara de rótulos ativa (fora do provider, sai como está).
function ListaDeCategorias({ cats, inteira, onInteira, marcada, fora, onAlternar }) {
  const { t } = useTranslation("app");
  const par = useMetadataPair();
  const visiveis = inteira ? cats : cats.slice(0, CATEGORIAS_VISIVEIS);
  const resto = cats.length - CATEGORIAS_VISIVEIS;
  return (
    <div style={{ paddingLeft: 20, marginBottom: 4 }}>
      {visiveis.map((c) => (
        <label key={c.rotulo} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4, cursor: "pointer" }}>
          <input type="checkbox" checked={marcada && !fora.has(c.rotulo)} onChange={() => onAlternar(c.rotulo)} />
          <span style={{ color: "var(--ink-2)", fontSize: 12, flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
            {par(c.rotulo, c.variavel, c.label)[1]}
          </span>
          <span style={{ color: "var(--ink-3)", fontSize: 11, fontVariantNumeric: "tabular-nums" }}>{Number(c.n).toLocaleString(localeUi())}</span>
        </label>
      ))}
      {resto > 0 && (
        <button type="button" style={{ ...ESTILO_LINK_SELETOR, textDecoration: "none" }} onClick={onInteira}>
          {inteira ? t("variableSelect.showLess") : t("variableSelect.showMore", { count: resto })}
        </button>
      )}
    </div>
  );
}

// Rótulos de palavras nos planos (mapa semântico e AFC), na mesma forma
// nos dois menus ⚙: quantos podem aparecer por vista e a folga mínima
// entre dois rótulos (``FOLGAS_ROTULO`` de src/charts/rotulos.js). Na AC,
// ``onLimiteVariaveisChange`` acrescenta o limite próprio das variáveis: os
// dois limites lado a lado e a folga, que vale para ambos, numa linha só.
function PlotLabels({ limite, onLimiteChange, folga, onFolgaChange, limiteVariaveis, onLimiteVariaveisChange }) {
  const { t } = useTranslation("app");
  const campoLimite = (rotulo, valor, onChange, title) => (
    <label className="plot-dims-field" title={title}>
      <span className="plot-dims-label">{rotulo}</span>
      <input
        type="number"
        className="popover-input"
        min="0"
        max="2000"
        step="10"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
  const campoFolga = (classe) => (
    <label className={classe}>
      <span className="plot-dims-label">{t("plotLabels.gap")}</span>
      <select className="popover-input" value={folga} onChange={(e) => onFolgaChange(e.target.value)}>
        <option value="compacta">{t("plotLabels.gapCompact")}</option>
        <option value="normal">{t("plotLabels.gapNormal")}</option>
        <option value="espacada">{t("plotLabels.gapWide")}</option>
        <option value="muito_espacada">{t("plotLabels.gapExtraWide")}</option>
      </select>
    </label>
  );
  if (onLimiteVariaveisChange) {
    return (
      <div className="plot-dims">
        <div className="popover-caption">{t("plotLabels.visibleSection")}</div>
        <div className="plot-dims-grid">
          {campoLimite(t("common:terms.words"), limite, onLimiteChange, t("plotLabels.visibleHint"))}
          {campoLimite(t("common:terms.variables"), limiteVariaveis, onLimiteVariaveisChange, t("plotLabels.visibleHint"))}
        </div>
        {campoFolga("plot-dims-inline")}
      </div>
    );
  }
  return (
    <div className="plot-dims">
      <div className="popover-caption">{t("plotLabels.section")}</div>
      <div className="plot-dims-grid">
        {campoLimite(t("plotLabels.visible"), limite, onLimiteChange)}
        {campoFolga("plot-dims-field")}
      </div>
    </div>
  );
}

// Pontos dos planos (mapas semânticos e AC): a escala, que multiplica o
// tamanho automático, e a opacidade, em porcentagem. Só mudam a vista, então
// valem também no viewer exportado. ``linhas``: [{ rotulo?, escala, onEscala,
// opacidade, onOpacidade }], uma por grupo de pontos; com um grupo só, sem
// ``rotulo``.
const PONTOS_ESCALA = { min: 0.25, max: 2, step: 0.25 };
const PONTOS_OPACIDADE = { min: 5, max: 100, step: 5 };
function parseEscalaPontos(valor) {
  return lerNaFaixa(valor, PONTOS_ESCALA.min, PONTOS_ESCALA.max, 1, { inteiro: false });
}
// Da porcentagem do campo à fração da config, e de volta.
function parseOpacidade(valor, padrao) {
  return lerNaFaixa(valor, PONTOS_OPACIDADE.min, PONTOS_OPACIDADE.max, padrao * 100) / 100;
}
function opacidadeNoCampo(fracao) {
  return Math.round(fracao * 100);
}
function PlotPoints({ linhas }) {
  const { t } = useTranslation("app");
  const campo = (rotulo, linha, faixa, valor, onChange) => (
    <input
      type="number"
      className="popover-input"
      {...faixa}
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      aria-label={linha.rotulo ? `${linha.rotulo} · ${rotulo}` : rotulo}
    />
  );
  const comRotulos = linhas.some((l) => l.rotulo);
  return (
    <div className="plot-dims">
      <div className="popover-caption">{t("plotPoints.section")}</div>
      <div className={"plot-points-grid" + (comRotulos ? " com-rotulos" : "")}>
        {comRotulos && <span />}
        <span className="plot-dims-label">{t("plotPoints.scale")}</span>
        <span className="plot-dims-label">{t("plotPoints.opacity")}</span>
        {linhas.map((linha, i) => (
          <React.Fragment key={linha.rotulo ?? i}>
            {comRotulos && <span className="plot-dims-label">{linha.rotulo}</span>}
            {campo(t("plotPoints.scale"), linha, PONTOS_ESCALA, linha.escala, linha.onEscala)}
            {campo(t("plotPoints.opacity"), linha, PONTOS_OPACIDADE, linha.opacidade, linha.onOpacidade)}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

// Bloco exibido no lugar da visualização antes da primeira execução: as
// que custam caro (rede, UMAP, AFC, série temporal) não rodam sozinhas ao
// abrir a aba, pedem os parâmetros primeiro.
function ConfigPrompt({ children, onOpen, label }) {
  const { t } = useTranslation("app");
  const rotulo = label === undefined ? t("configPrompt.label") : label;
  return (
    <div className="config-prompt">
      <div>{children}</div>
      <button type="button" className="btn primary" data-config onClick={onOpen} title={`${rotulo} · Enter`}>{rotulo}</button>
    </div>
  );
}

// Botão ⚙ que abre um menu de configuração ancorado nele. Devolve o ``ref``
// do gatilho ao ``ConfigPopover`` pelo render prop, que é o que o cálculo
// de posição do Popover precisa.
function ConfigTrigger({ open, onToggle, title, children }) {
  const anchorRef = useRef(null);
  return (
    <span ref={anchorRef} style={{ position: "relative", display: "inline-block" }}>
      <button
        type="button"
        className={"config-trigger" + (open ? " open" : "")}
        title={title ? `${title} · Enter` : undefined}
        onClick={onToggle}
      >
        ⚙
      </button>
      {children(anchorRef)}
    </span>
  );
}

// Corpo da ajuda. O nome técnico do parâmetro entra como subtítulo do
// balão, não ao lado do rótulo na tela: quem precisa da correspondência
// com a literatura encontra ali, e quem não precisa não lê dois títulos
// para cada controle.
//
// ``content`` aceita uma string solta ou ``{ what }``, o texto que define
// o controle. Padrões e recomendações práticas ficam na wiki e no manual.
// As quebras de linha do texto são mantidas (listas de opções).
function HelpBody({ title, tech, content, pinned = false }) {
  const structured = typeof content !== "string";
  return (
    <div className={"help-body" + (pinned ? " is-pinned" : "")}>
      <div className="help-body-title">{title}</div>
      {tech && <div className="help-body-tech">{tech}</div>}
      {structured ? (
        content.what && <p>{content.what}</p>
      ) : (
        <p>{content}</p>
      )}
    </div>
  );
}

// O próprio rótulo do controle é o gatilho da ajuda: passar o mouse abre
// o balão em 150ms, e um clique o FIXA — enquanto fixado, tirar o mouse
// não fecha, que é o que permite ir até o balão e selecionar o texto para
// copiar. Fecha com Esc, com clique fora ou com novo clique no rótulo,
// os três já tratados pelo ``Popover``.
//
// Substitui o tooltip por ``::after``, que levava ~1s para aparecer, era
// recortado por qualquer coluna com ``overflow: hidden`` e não podia ser
// alcançado pelo teclado nem ter o texto selecionado.
function HelpTip({ title, tech, content, className }) {
  const [open, setOpen] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  const timer = useRef(null);
  const anchorRef = useRef(null);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const openSoon = () => {
    cancel();
    if (!open) timer.current = setTimeout(() => setOpen(true), 150);
  };
  // Sair com o mouse só fecha o balão de passagem; o fixado fica.
  const leave = () => {
    cancel();
    if (!pinned) setOpen(false);
  };
  const close = () => {
    cancel();
    setPinned(false);
    setOpen(false);
  };
  // O clique fixa o balão já aberto pelo hover, e o segundo desfixa.
  const togglePin = () => {
    cancel();
    if (pinned) {
      setPinned(false);
      setOpen(false);
      return;
    }
    setPinned(true);
    setOpen(true);
  };

  useEffect(() => cancel, []);

  return (
    <span className="help-tip" ref={anchorRef} onMouseEnter={openSoon} onMouseLeave={leave}>
      <button
        type="button"
        tabIndex={-1}
        className={"help-tip-label" + (className ? ` ${className}` : "") + (open ? " is-open" : "")}
        aria-expanded={open}
        onClick={togglePin}
        onFocus={() => setOpen(true)}
        onBlur={leave}
      >
        {title}
      </button>
      <Popover open={open} onClose={close} minWidth={320} anchorRef={anchorRef}>
        <HelpBody title={title} tech={tech} content={content} pinned={pinned} />
      </Popover>
    </span>
  );
}

export { StatusNote, StatusPill, Section, PanelSection, SectionSwitch, Metric, EditableNumber, EditableText, Trilho, SliderField, CampoSlider, Toggle, MarcaDeForma, Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA, IrPara, Popover, ConfigPopover, ConfigPrompt, ConfigTrigger, HelpTip, PlotDimensions, PlotLabels, PlotPoints, SeletorDeVariaveis, useCategoriasDasVariaveis, variaveisMarcadas, opacidadeNoCampo, parseEscalaPontos, parseOpacidade, parseLimiteRotulos, parsePlotDimension, lerNaFaixa, PLOT_DIM_MIN_HEIGHT, PLOT_DIM_MIN_WIDTH };
