// refine/fusion_manual.jsx — critério "por seleção" da aba Fusão
//
// O usuário monta uma fila de grupos e a aplica de uma vez. Há sempre um
// grupo ATIVO, e clicar numa linha põe ou tira o tópico dele: não existe
// "marcado mas ainda não agrupado", que seria um segundo estado a
// explicar. Clicar num tópico de outro grupo o move para o ativo.
//
// A fila mora em ``state.refine`` (``fusionGroups``, ``fusionActiveGroup``)
// para sobreviver a uma ida à Etapa 08 no meio da decisão. As funções que
// a transformam são puras e devolvem o patch pronto para o ``update``.
//
// O vizinho de cada linha sai das junções do dendrograma que a própria
// aba já busca: é o irmão da primeira junção da folha, que pode ser outra
// folha ou um ramo inteiro.

import React from "react";
import { useTranslation } from "react-i18next";

import { localeUi } from "../../i18n/index.js";
import { TOPIC_PALETTE } from "../../orchestration/wizard_ui.jsx";
import { numeroDeExibicao } from "../../topicos.js";
import { BotaoIcone } from "./shared.jsx";

const GRUPO_VAZIO = { topics: [], label: "" };

// Posição que cada grupo da fila terá na lista de tópicos depois da fusão,
// e com ela a cor (``TOPIC_PALETTE[posicao]``), como na fusão pelo
// dendrograma (``posicaoFinalDosGrupos``): o BERTopic renumera por
// tamanho, e em empate fica à frente o menor número de tópico. Entram na
// conta os grupos aplicáveis (2+ tópicos) e cada tópico fora deles; grupo
// de um tópico só sai com a cor desse tópico, e grupo vazio com ``null``.
// A cor de um grupo pode mudar enquanto ele cresce e passa outro tópico.
function posicoesDaFila(grupos, topicList) {
  const tamanho = new Map((topicList || []).filter((tp) => tp.n !== -1).map((tp) => [tp.n, tp.n_documents || 0]));
  const validos = filaVisivel(grupos).map((g) => g.topics.filter((n) => tamanho.has(n)));
  const unidades = [];
  const agrupados = new Set();
  validos.forEach((ns, i) => {
    if (ns.length < 2) return;
    ns.forEach((n) => agrupados.add(n));
    unidades.push({ chave: `g${i}`, total: ns.reduce((s, n) => s + tamanho.get(n), 0), menor: Math.min(...ns) });
  });
  for (const [n, total] of tamanho) if (!agrupados.has(n)) unidades.push({ chave: `t${n}`, total, menor: n });
  unidades.sort((a, b) => b.total - a.total || a.menor - b.menor);
  const posicao = new Map(unidades.map((u, i) => [u.chave, i]));
  return validos.map((ns, i) => (ns.length >= 2 ? posicao.get(`g${i}`) : ns.length === 1 ? posicao.get(`t${ns[0]}`) : null));
}

// Cor final de uma posição da lista, e o tom claro dela para o fundo das
// linhas do grupo.
function corDaPosicao(posicao) {
  return posicao == null ? null : TOPIC_PALETTE[posicao % TOPIC_PALETTE.length];
}
function tomDaCor(cor) {
  return cor ? `color-mix(in srgb, ${cor} 20%, transparent)` : undefined;
}

// Cabeçalho da coluna de grupos, o mesmo nos dois modos da aba Fusão;
// ``children`` é a ação à direita (o + da seleção).
function CabecalhoDosGrupos({ children }) {
  const { t } = useTranslation("modeling");
  return (
    <div className="fusion-groups-head">
      <span>{t("refine.fusion.groupsTitle")}</span>
      {children}
    </div>
  );
}

// A fila como a tela a mostra: nunca vazia, porque o grupo ativo existe
// antes do primeiro clique.
function filaVisivel(grupos) {
  return grupos && grupos.length ? grupos : [GRUPO_VAZIO];
}

// Põe ``ns`` no grupo ativo, tirando-os de onde estivessem.
function colocarNoGrupo(grupos, ativo, ns) {
  const fila = filaVisivel(grupos).map((g) => ({ ...g, topics: g.topics.filter((t) => !ns.includes(t)) }));
  const alvo = Math.min(ativo, fila.length - 1);
  fila[alvo] = { ...fila[alvo], topics: [...fila[alvo].topics, ...ns] };
  return { fusionGroups: fila, fusionActiveGroup: alvo };
}

// Tira ``n`` do grupo ativo se ele estiver lá; senão, põe.
function alternarNoGrupo(grupos, ativo, n) {
  const fila = filaVisivel(grupos);
  const alvo = Math.min(ativo, fila.length - 1);
  if (!fila[alvo].topics.includes(n)) return colocarNoGrupo(fila, alvo, [n]);
  const copia = fila.map((g, i) => (i === alvo ? { ...g, topics: g.topics.filter((t) => t !== n) } : g));
  return { fusionGroups: copia, fusionActiveGroup: alvo };
}

// O botão ≈ alterna como a linha: se o tópico e o vizinho já estão todos
// no grupo ativo, saem dele; senão, entram.
function alternarVizinhos(grupos, ativo, ns) {
  const fila = filaVisivel(grupos);
  const alvo = Math.min(ativo, fila.length - 1);
  if (!ns.every((n) => fila[alvo].topics.includes(n))) return colocarNoGrupo(fila, alvo, ns);
  const copia = fila.map((g, i) => (i === alvo ? { ...g, topics: g.topics.filter((t) => !ns.includes(t)) } : g));
  return { fusionGroups: copia, fusionActiveGroup: alvo };
}

function novoGrupo(grupos) {
  const fila = filaVisivel(grupos);
  return { fusionGroups: [...fila, GRUPO_VAZIO], fusionActiveGroup: fila.length };
}

function removerGrupo(grupos, ativo, i) {
  const fila = filaVisivel(grupos).filter((_, j) => j !== i);
  const novoAtivo = ativo > i ? ativo - 1 : ativo;
  return { fusionGroups: fila, fusionActiveGroup: Math.max(0, Math.min(novoAtivo, fila.length - 1)) };
}

function comRotulo(grupos, i, rotulo) {
  return { fusionGroups: filaVisivel(grupos).map((g, j) => (j === i ? { ...g, label: rotulo } : g)) };
}

// O que a fila produziria: contagem antes e depois, o maior tópico
// resultante de um grupo e os grupos que ficariam de fora por terem um
// tópico só. Tópicos que saíram do modelo desde que a fila foi montada
// são ignorados.
function resumoDaFila(grupos, topicList) {
  const topicos = (topicList || []).filter((tp) => tp.n !== -1);
  const tamanho = Object.fromEntries(topicos.map((tp) => [tp.n, tp.n_documents]));
  const validos = filaVisivel(grupos).map((g, i) => ({
    ...g,
    i,
    topics: g.topics.filter((n) => n in tamanho),
  }));
  const aplicaveis = validos.filter((g) => g.topics.length >= 2);
  const fundidos = aplicaveis.reduce((s, g) => s + g.topics.length - 1, 0);
  let maior = null;
  for (const g of aplicaveis) {
    const docs = g.topics.reduce((s, n) => s + tamanho[n], 0);
    if (!maior || docs > maior.docs) maior = { docs, grupo: g.i };
  }
  return {
    antes: topicos.length,
    depois: topicos.length - fundidos,
    aplicaveis,
    maior,
    pendentes: validos.filter((g) => g.topics.length === 1).map((g) => g.i),
  };
}

// Vizinho de cada folha: ``{n: {topicos, distancia}}``. As junções vêm
// em ordem crescente de distância, então a primeira que contém a folha é
// a mais próxima.
function vizinhosDoDendrograma(dados) {
  if (!dados || !dados.leaves || !dados.joins) return {};
  const n = dados.leaves.length;
  const folhasDe = (id) =>
    id < n ? [dados.leaves[id].n] : [...folhasDe(dados.joins[id - n].a), ...folhasDe(dados.joins[id - n].b)];
  const saida = {};
  for (const j of dados.joins) {
    for (const [lado, outro] of [[j.a, j.b], [j.b, j.a]]) {
      if (lado < n && !(dados.leaves[lado].n in saida)) {
        saida[dados.leaves[lado].n] = { topicos: folhasDe(outro), distancia: j.distance };
      }
    }
  }
  return saida;
}

// A coluna de grupos da seleção, no formato da coluna da fusão pelo
// dendrograma (cor final, tópicos, documentos), mais o que só a seleção
// tem: o grupo ativo (contorno; clicar ativa), o rótulo, o ✕ e o + no
// cabeçalho. Grupo vazio leva a dica no lugar dos tópicos.
function ColunaDeGrupos({ fila, ativo, cores, tamanhos, onChange, disabled }) {
  const { t } = useTranslation("modeling");
  const ultimoVazio = fila[fila.length - 1].topics.length === 0;
  return (
    <>
      <CabecalhoDosGrupos>
        <BotaoIcone
          icone="mais"
          titulo={t("refine.fusionManual.newGroup")}
          onClick={() => onChange(novoGrupo(fila))}
          disabled={disabled || ultimoVazio}
        />
      </CabecalhoDosGrupos>
      <ol className="fusion-groups mono">
        {fila.map((g, i) => {
          const docs = g.topics.reduce((s, n) => s + (tamanhos[n] || 0), 0);
          return (
            <li
              key={i}
              className={"fusion-group" + (i === ativo ? " active" : "")}
              style={{ background: tomDaCor(cores[i]) }}
              onClick={() => onChange({ fusionActiveGroup: i })}
            >
              <span className="fusion-group-line">
                <span
                  className={"fusion-groups-swatch" + (cores[i] ? "" : " empty")}
                  style={cores[i] ? { background: cores[i] } : undefined}
                />
                <span className="fusion-groups-topics">
                  <b>G{i + 1}</b>{" "}
                  {g.topics.length ? (
                    g.topics.map(numeroDeExibicao).join("+")
                  ) : (
                    <span className="fusion-group-hint">{t("refine.fusionManual.emptyHint")}</span>
                  )}
                </span>
                {g.topics.length > 0 && (
                  <span className="fusion-groups-docs">
                    {t("refine.docsShort", { count: docs, n: docs.toLocaleString(localeUi()) })}
                  </span>
                )}
                <button
                  type="button"
                  className="fusion-chip-x"
                  title={t("refine.fusionManual.removeGroup")}
                  aria-label={t("refine.fusionManual.removeGroup")}
                  disabled={disabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(removerGrupo(fila, ativo, i));
                  }}
                >
                  ✕
                </button>
              </span>
              <input
                className="input"
                value={g.label}
                placeholder={t("refine.fusionManual.labelPlaceholder")}
                title={t("refine.fusionManual.labelTitle")}
                disabled={disabled}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onChange(comRotulo(fila, i, e.target.value))}
              />
            </li>
          );
        })}
      </ol>
    </>
  );
}

// A lista de tópicos à esquerda e a coluna de grupos à direita, no mesmo
// esqueleto da fusão pelo dendrograma. Cada linha leva o tom da cor final
// do grupo em que está. ``dendro`` são os dados do dendrograma, que a aba
// já carrega para o outro modo; daqui sai o vizinho de cada tópico.
function FusionPicker({ topicList, grupos, ativo, onChange, disabled, dendro }) {
  const vizinhos = React.useMemo(() => vizinhosDoDendrograma(dendro), [dendro]);
  const fila = filaVisivel(grupos);
  const ativoReal = Math.min(ativo || 0, fila.length - 1);
  const grupoDe = {};
  fila.forEach((g, i) => g.topics.forEach((n) => (grupoDe[n] = i)));
  const topicos = topicList.filter((tp) => tp.n !== -1);
  const tamanhos = Object.fromEntries(topicos.map((tp) => [tp.n, tp.n_documents || 0]));
  const cores = posicoesDaFila(fila, topicList).map(corDaPosicao);

  const aoClicar = (n) => {
    if (!disabled) onChange(alternarNoGrupo(fila, ativoReal, n));
  };

  return (
    <div className="fusion-dendro-layout">
      <ListaDaSelecao
        topicos={topicos}
        grupoDe={grupoDe}
        cores={cores}
        ativo={ativoReal}
        vizinhos={vizinhos}
        fila={fila}
        onClicar={aoClicar}
        onChange={onChange}
        disabled={disabled}
      />
      <aside className="fusion-dendro-side">
        <ColunaDeGrupos
          fila={fila}
          ativo={ativoReal}
          cores={cores}
          tamanhos={tamanhos}
          onChange={onChange}
          disabled={disabled}
        />
      </aside>
    </div>
  );
}

// As linhas de tópicos da seleção: clicar põe ou tira do grupo ativo, e o
// botão ≈ junta o tópico e o vizinho da árvore no grupo ativo.
function ListaDaSelecao({ topicos, grupoDe, cores, ativo: ativoReal, vizinhos, fila, onClicar: aoClicar, onChange, disabled }) {
  const { t } = useTranslation("modeling");
  return (
    <div className="fusion-list">
      {topicos.map((tp, idx) => {
        const g = grupoDe[tp.n];
        const viz = vizinhos[tp.n];
        const juntos = Boolean(viz) && g === ativoReal && viz.topicos.every((n) => grupoDe[n] === ativoReal);
        return (
          <div
            key={tp.n}
            role="button"
            tabIndex={0}
            className={"fusion-row" + (g === ativoReal ? " in-active" : "")}
            style={g !== undefined ? { background: tomDaCor(cores[g]) } : undefined}
            aria-disabled={disabled || undefined}
            onClick={() => aoClicar(tp.n)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                aoClicar(tp.n);
              }
            }}
          >
            <span className="fusion-row-n mono" style={{ color: TOPIC_PALETTE[idx % TOPIC_PALETTE.length] }}>
              {numeroDeExibicao(tp.n)}
            </span>
            <span className="fusion-row-label" title={tp.label}>
              {tp.label}
              {tp.words && tp.words.length > 0 && (
                <span className="fusion-row-words"> · {tp.words.slice(0, 3).join(", ")}</span>
              )}
            </span>
            <span className="fusion-row-group mono">{g !== undefined ? `G${g + 1}` : ""}</span>
            <span className="fusion-row-size mono">
              {t("refine.fusionManual.docs", {
                count: tp.n_documents,
                n: (tp.n_documents || 0).toLocaleString(localeUi()),
              })}
            </span>
            {viz ? (
              <button
                type="button"
                className={"fusion-row-near mono" + (juntos ? " on" : "")}
                aria-pressed={juntos}
                title={t(juntos ? "refine.fusionManual.nearTitleRemove" : "refine.fusionManual.nearTitle", {
                  group: ativoReal + 1,
                })}
                disabled={disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(alternarVizinhos(fila, ativoReal, [tp.n, ...viz.topicos]));
                }}
              >
                ≈{" "}
                {viz.topicos.length <= 3
                  ? viz.topicos.map(numeroDeExibicao).join("+")
                  : t("refine.fusionManual.nearMany", { count: viz.topicos.length })}{" "}
                · {viz.distancia.toLocaleString(localeUi(), { maximumFractionDigits: 2 })}
              </button>
            ) : (
              <span />
            )}
          </div>
        );
      })}
    </div>
  );
}

export {
  CabecalhoDosGrupos,
  FusionPicker,
  alternarNoGrupo,
  alternarVizinhos,
  colocarNoGrupo,
  filaVisivel,
  novoGrupo,
  posicoesDaFila,
  removerGrupo,
  resumoDaFila,
  vizinhosDoDendrograma,
};
