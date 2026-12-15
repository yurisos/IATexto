// chrome.jsx — a moldura dos menus das redes da Etapa 08 (Resultados).
//
// Três menus, cada um com um assunto: filtrar o que aparece (lateral
// esquerda), configurar como a rede é desenhada (lateral direita) e
// exportar (cartão no canto inferior direito). O botão é um ícone
// translúcido que só ganha corpo sob o mouse ou com o painel aberto —
// sobre o desenho, um botão opaco compete com os nós.
//
// Os dois laterais são ITENS DE FLEX ao lado do canvas, e portanto o
// encolhem em vez de cobri-lo: eles são altos (a busca com a lista de
// resultados, os seis sliders do solver) e flutuando esconderiam
// justamente a rede que se está ajustando. O de exportação é curto e
// flutua, para não roubar largura por causa de três botões.
//
// A borda de cada lateral é a alça dos divisores do app (``split.jsx``):
// arrastar muda a largura, arrastar além da metade do mínimo ou dar duplo
// clique fecha. Fechado, só o ícone reabre: uma faixa na beira do desenho
// disputaria o arraste e o duplo clique do próprio canvas. Cada lado tem
// uma largura só, a mesma nas três redes, como o painel de ajuda.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { hasOpenLayer } from "../layers.js";
import { RECOLHER, SplitHandle, useSplit } from "../split.jsx";

const LARGURA_LIMITES = { initial: 250, min: 200, max: 480, step: 20 };
const FRACAO_MAX = 0.4;
const LARGURA_EVENT = "iatexto:largura-lateral";

// Traçados de 24×24, em contorno, herdando ``currentColor``. Inline em vez
// de biblioteca de ícones: são poucos.
const TRACADOS = {
  busca: ["M11 11m-7 0a7 7 0 1014 0 7 7 0 10-14 0", "M16.5 16.5L21 21"],
  config: [
    "M12 15a3 3 0 100-6 3 3 0 000 6z",
    "M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 008 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.6 15a1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.6a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z",
  ],
  filtro: ["M22 3H2l8 9.46V19l4 2v-8.54L22 3z"],
  exportar: ["M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4", "M7 10l5 5 5-5", "M12 15V3"],
  ajustar: [
    "M8 3v3a2 2 0 01-2 2H3",
    "M21 8h-3a2 2 0 01-2-2V3",
    "M3 16h3a2 2 0 012 2v3",
    "M16 21v-3a2 2 0 012-2h3",
  ],
  excluir: ["M3 6h18", "M8 6V4h8v2", "M6 6l1 14h10l1-14", "M10 11v5", "M14 11v5"],
  restaurar: ["M3 12a9 9 0 109-9 9 9 0 00-6.36 2.64L3 8", "M3 3v5h5"],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  mais: ["M12 5v14", "M5 12h14"],
  olho: ["M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z", "M12 12m-3 0a3 3 0 106 0 3 3 0 10-6 0"],
  olhoRiscado: ["M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z", "M12 12m-3 0a3 3 0 106 0 3 3 0 10-6 0", "M3 3l18 18"],
};

function Icone({ nome, size = 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {(TRACADOS[nome] || []).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

function BotaoDeMenu({ estilo, aberto, titulo, onToggle, icone, marcado, dentro = false, find = false }) {
  return (
    <button
      type="button"
      data-find={find || undefined}
      className={`net-corner-btn${aberto ? " is-open" : ""}${dentro ? " is-dentro" : ""}`}
      style={estilo}
      title={titulo}
      aria-label={titulo}
      aria-expanded={aberto}
      onClick={onToggle}
    >
      <Icone nome={icone} />
      {marcado && <span className="net-corner-btn__dot" />}
    </button>
  );
}

// Comando solto num canto do desenho: o mesmo botão translúcido dos
// menus, sem painel atrás. "Ajustar à tela" mora aqui e não numa lista
// dentro do menu direito porque é o gesto que mais se repete ao ler uma
// rede — abrir um painel para alcançar um botão era o caminho mais longo
// possível para o comando mais curto.
function BotaoDeCanto({ icone, titulo, onClick, estilo }) {
  return (
    <button
      type="button"
      className="net-corner-btn"
      style={estilo}
      title={titulo}
      aria-label={titulo}
      onClick={onClick}
    >
      <Icone nome={icone} />
    </button>
  );
}

// Menu de lateral. Devolve o botão flutuante quando fechado e o painel
// quando aberto, e precisa ser irmão do canvas na ordem certa: antes dele
// para ``lado="esquerda"``, depois para ``lado="direita"`` — é a ordem no
// DOM que põe o painel de cada lado. ``marcado`` acende um ponto no botão;
// sem ele, um filtro ligado esconderia metade da rede sem nada na tela
// dizendo por quê.
//
// Aberto, o botão vira o cabeçalho do painel: fica no MESMO ponto da tela
// que ocupava fechado, agora com o título ao lado. Empurrá-lo para fora do
// painel — que era o que se fazia — move o alvo debaixo do ponteiro que
// acabou de clicar nele, e ainda o joga sobre o desenho.
// A lateral esquerda é a dos filtros, onde mora a busca de nós: fechada, o
// botão dela atende o Ctrl+F (``shortcuts.js`` abre o painel e leva o foco
// à busca).
function LateralMenu({ lado, icone, titulo, aberto, onToggle, largura, marcado = false, acao, children }) {
  const borda = lado === "esquerda" ? "borderRight" : "borderLeft";
  const alca = useAlcaDaLateral(lado, largura, onToggle);
  const botao = (dentro) => (
    <BotaoDeMenu
      find={lado === "esquerda" && !dentro}
      estilo={dentro ? undefined : { top: 10, [lado === "esquerda" ? "left" : "right"]: 10 }}
      aberto={aberto}
      titulo={titulo}
      onToggle={onToggle}
      icone={icone}
      marcado={marcado}
      dentro={dentro}
    />
  );
  // ``acao`` é o comando do próprio menu (limpar os filtros). Mora no
  // cabeçalho, como link de texto à direita, igual ao "redefinir" da
  // Física: a lixeira é só excluir, e um botão de largura cheia dentro do
  // painel tiraria a altura de uma lista inteira.
  const rotulo = (
    <h4 className="net-corner-panel__title">
      {titulo}
      {acao && (
        <button
          type="button"
          className="net-lateral__acao"
          title={acao.titulo}
          onClick={acao.onClick}
        >
          {acao.rotulo}
        </button>
      )}
    </h4>
  );
  // Cabeçalho fora do que rola, e não grudado por ``sticky``: assim o
  // botão tem a mesma geometria aberto e fechado, e o corpo começa
  // abaixo dele em vez de passar por baixo — era o que cortava o
  // primeiro controle da lista.
  const painel = aberto && (
    <div
      ref={alca.painelRef}
      className={`net-lateral${alca.recolhendo ? " is-recolhendo" : ""}`}
      style={{ width: largura.value, maxWidth: `${FRACAO_MAX * 100}%`, [borda]: "1px solid var(--line)" }}
    >
      <div className={`net-lateral__cab net-lateral__cab--${lado}`}>
        {lado === "esquerda" ? <>{botao(true)}{rotulo}</> : <>{rotulo}{botao(true)}</>}
      </div>
      <div className="net-lateral__corpo">{children}</div>
      <SplitHandle
        split={alca.split}
        containerRef={alca.caixaRef}
        toValue={alca.toValue}
        reverse={lado === "direita"}
        className={`net-lateral__alca net-lateral__alca--${lado}`}
        title={alca.dica}
      />
    </div>
  );
  if (aberto) return painel;
  return botao(false);
}

// Largura de uma lateral (``lado``), em px, lembrada no localStorage
// (``iatexto.split.net.filtros`` / ``net.config``). As redes montadas e
// escondidas nos outros cards ouvem o ``LARGURA_EVENT`` de quem gravou e
// acompanham a largura nova. O pai chama o hook porque a lateral esquerda
// também posiciona o cartão do nó e o botão de ajustar (``larguraDoCanto``).
function useLarguraDoMenu(lado) {
  const chave = lado === "esquerda" ? "net.filtros" : "net.config";
  const split = useSplit(chave, LARGURA_LIMITES);
  const { set, commit } = split;
  useEffect(() => {
    const onOutra = (e) => {
      if (e.detail.chave === chave) set(e.detail.valor);
    };
    window.addEventListener(LARGURA_EVENT, onOutra);
    return () => window.removeEventListener(LARGURA_EVENT, onOutra);
  }, [chave, set]);
  return {
    ...split,
    commit: (valor) => {
      commit(valor);
      window.dispatchEvent(new CustomEvent(LARGURA_EVENT, { detail: { chave, valor } }));
    },
  };
}

const MENUS_FECHADOS = { filtros: false, config: false };

// Estado das duas laterais, independentes: cada ícone abre e fecha a sua;
// o Esc fecha as duas (``fecharMenus``).
function useMenusLaterais() {
  const [menus, setMenus] = useState(MENUS_FECHADOS);
  const alternarMenu = (nome) => setMenus((atual) => ({ ...atual, [nome]: !atual[nome] }));
  const fecharMenus = () => setMenus(MENUS_FECHADOS);
  return { menus, alternarMenu, fecharMenus, algumAberto: menus.filtros || menus.config };
}

// Distância do canto esquerdo do desenho até o que flutua nele, com a
// lateral esquerda aberta: a largura dela, sem passar do teto de 40%.
function larguraDoCanto(largura) {
  return `calc(min(${largura.value}px, ${FRACAO_MAX * 100}%) + 10px)`;
}

// A alça da borda de uma lateral. Arrastar abaixo da metade do mínimo só
// marca o painel (``recolhendo``) e ele fecha ao soltar: fechar no meio do
// arraste desmontaria a alça com o ponteiro capturado. A seta que estreita,
// já no mínimo, fecha; o duplo clique (``reset``) também. A caixa da rede,
// referência da posição do ponteiro, é o pai do painel.
function useAlcaDaLateral(lado, largura, fechar) {
  const { t } = useTranslation("app");
  const [recolhendo, setRecolhendo] = useState(false);
  const painelRef = useRef(null);
  const caixaRef = useMemo(() => ({
    get current() {
      return painelRef.current?.parentElement || null;
    },
  }), []);
  const split = {
    ...largura,
    value: recolhendo ? RECOLHER : largura.value,
    set: (v) => {
      setRecolhendo(v === RECOLHER);
      if (v !== RECOLHER) largura.set(v);
    },
    fit: (v, direcao) => (direcao < 0 && largura.value <= largura.min ? RECOLHER : largura.fit(v, direcao)),
    commit: (v) => {
      if (v !== RECOLHER) return largura.commit(v);
      setRecolhendo(false);
      fechar();
    },
    reset: fechar,
  };
  const toValue = (x, total) => {
    const px = lado === "esquerda" ? x : total - x;
    return px < largura.min / 2 ? RECOLHER : Math.min(px, total * FRACAO_MAX);
  };
  return { split, painelRef, caixaRef, toValue, recolhendo, dica: t("split.handleRecolher") };
}

// Esc na rede, enquanto ela está à vista e nada se abre por cima dela
// (modal, popover). Quem chama decide o que cada Esc desfaz; as três redes
// repetem o clique no fundo em etapas: primeiro fecha o menu aberto, depois
// o cartão do nó, por último o destaque. Assim buscar um nó, marcá-lo e
// apertar Esc fecha o menu e mantém o nó em destaque. ``onEscape`` devolve
// falso quando não havia nada a desfazer, e o Esc segue para o próximo
// degrau (tirar o foco do controle).
function useNetworkEscape(boxRef, onEscape) {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || hasOpenLayer()) return;
      const box = boxRef.current;
      if (!box || box.offsetParent === null) return;
      if (latest.current()) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [boxRef]);
}

export { BotaoDeCanto, Icone, LateralMenu, larguraDoCanto, useLarguraDoMenu, useMenusLaterais, useNetworkEscape };
