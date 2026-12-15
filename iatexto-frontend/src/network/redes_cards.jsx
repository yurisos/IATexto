// redes_cards.jsx — faixa de cards das redes, o "+" que cria uma rede e a
// lixeira que exclui a rede em tela.
// Comum às redes de palavras do corpus e do tópico e à rede de tópicos; o
// estado mora em ``redes_estado.js``. Os mapas semânticos dos resultados e as
// AC (``planos_em_cards.jsx``) usam a mesma faixa, com os textos deles.

import React from "react";
import { useTranslation } from "react-i18next";

import { useDialogsOpcional } from "../ui_dialogs.jsx";
import { Icone } from "./chrome.jsx";
import { apagarFiltrosDaRede } from "./filters.jsx";
import { esquecerVistas } from "./layout_store.js";
import { MAX_REDES, METRICAS, noTeto, prefixoDaRede } from "./redes_estado.js";

// "1 · NPMI": o número da rede e a sigla da métrica; nos mapas
// semânticos e nas AC, "1 · 2D". A rede de tópicos, sem métrica nem
// dimensão, é só o número.
function rotuloDaRede(rede, t) {
  if (rede.config.n_dim != null) return `${rede.id} · ${rede.config.n_dim}D`;
  if (rede.config.kind == null) return String(rede.id);
  return `${rede.id} · ${t(`kindShort.${rede.config.kind}`)}`;
}

// Balão do card da rede de tópicos: os tipos de nó e o que molda o grafo,
// só o que está ligado, sem os nomes das variáveis.
function dicaDaRedeDeTopicos(rede, t) {
  const c = rede.config;
  const nPalavras = Number(c.max_palavras_por_topico) || 0;
  const selecao = c.metadados_selecionados;
  const nVariaveis = !c.exibir_metadados || selecao?.length === 0 ? 0 : Number(c.max_metadados_por_topico) || 0;
  const variaveis = selecao?.length
    ? t("redes.hintVariablesSelected", { n: nVariaveis })
    : t("redes.hintVariables", { n: nVariaveis });
  return [
    t("redes.hintTopics"),
    nPalavras > 0 ? t("redes.hintWords", { n: nPalavras }) : null,
    nVariaveis > 0 ? variaveis : null,
    Number(c.percentil_min_ligacoes) > 0 ? t("redes.hintPercentile", { p: c.percentil_min_ligacoes }) : null,
    c.arvore_maxima ? t("redes.hintMst") : null,
    c.identificar_comunidades ? t("redes.hintCommunities") : null,
  ].filter(Boolean).join(" · ");
}

// Balão do card: a métrica e o que mais distingue duas redes da mesma
// métrica (janela e top-N). O top-N é um teto ("até N termos"): o corte
// por contagem pode deixar menos; 0 é sem teto.
function dicaDaRede(rede, t) {
  const c = rede.config;
  const janela = c.janela_contexto ?? c.janela_contexto_rede;
  const topN = c.top_n_palavras == null ? null : Number(c.top_n_palavras);
  return [
    t(`kind.${c.kind}`),
    janela != null ? t("redes.windowHint", { k: janela }) : null,
    topN == null ? null : topN > 0 ? t("redes.topNHint", { n: topN }) : t("redes.topNAllHint"),
  ].filter(Boolean).join(" · ");
}

// Os cards, o "+" e a lixeira da rede em tela. Sem ``onNova`` e
// ``onExcluir`` (viewer exportado), só os cards. ``dica`` monta o balão
// de cada card e ``textos`` é o grupo das mensagens em ``network``.
function CardsDeRedes({ lado, onAtivar, onNova, onExcluir = null, dica = dicaDaRede, textos = "redes" }) {
  const { t } = useTranslation("network");
  if (!lado.redes.length && !onNova) return null;
  const ativa = lado.redes.find((r) => r.id === lado.ativa);
  const cards = <ListaDeCards lado={lado} onAtivar={onAtivar} onNova={onNova} dica={dica} textos={textos} />;
  if (!onExcluir || !ativa) return cards;
  const titulo = t(`${textos}.deleteActive`, { rede: rotuloDaRede(ativa, t) });
  return (
    <div className="redes-cards-linha">
      {cards}
      <button
        type="button"
        className="btn ghost compact btn-icon redes-cards__excluir"
        title={titulo}
        aria-label={titulo}
        onClick={onExcluir}
      >
        <Icone nome="excluir" />
      </button>
    </div>
  );
}

// A faixa de cards com o "+".
function ListaDeCards({ lado, onAtivar, onNova, dica, textos }) {
  const { t } = useTranslation("network");
  const cheio = noTeto(lado);
  return (
    <div className="section-switch redes-cards" role="tablist">
      {lado.redes.map((rede) => (
        <button
          key={rede.id}
          type="button"
          role="tab"
          aria-selected={rede.id === lado.ativa}
          className={
            "section-switch__opt"
            + (rede.config.kind == null && rede.config.n_dim == null ? " redes-cards__numero" : "")
            + (rede.id === lado.ativa ? " is-active" : "")
          }
          title={dica(rede, t)}
          onClick={() => onAtivar(rede.id)}
        >
          {rotuloDaRede(rede, t)}
        </button>
      ))}
      {onNova && (
        <button
          type="button"
          className="section-switch__opt redes-cards__nova"
          disabled={cheio}
          title={cheio ? t(`${textos}.limit`, { n: MAX_REDES }) : t(`${textos}.add`)}
          aria-label={t(`${textos}.add`)}
          onClick={onNova}
        >
          +
        </button>
      )}
    </div>
  );
}

// Seletor da métrica no topo do formulário. Ao editar uma rede ele fica
// travado: a métrica é parte da identidade da rede.
function SeletorDeMetrica({ value, onChange, travado, inputSt, labelSt }) {
  const { t } = useTranslation("network");
  return (
    <div style={{ marginBottom: 10 }} title={travado ? t("redes.metricLocked") : undefined}>
      <span style={labelSt}>{t("form.networkType")}</span>
      <select style={inputSt} value={value} disabled={travado} onChange={(e) => onChange(e.target.value)}>
        {METRICAS.map((m) => (
          <option key={m} value={m}>{t(`form.kindLong.${m}`)}</option>
        ))}
      </select>
    </div>
  );
}

// Exclusão de uma rede: pede confirmação e, aceita, tira a rede da lista
// (``remover``) e apaga o que ela gravou: vistas, física, filtros e o
// resultado em disco (a rede de tópicos não grava resultado). A vista
// sai da memória depois que a rede desmontou, para a última gravação dela
// não recriar o arquivo.
function useExcluirRede(backend, nomeDoLado) {
  const { t } = useTranslation("network");
  const dialogs = useDialogsOpcional();
  const mensagem = t(nomeDoLado === "topicos" ? "redes.deleteMessageTopics" : "redes.deleteMessage");
  return async (rede, remover) => {
    const titulo = t("redes.deleteTitle", { rede: rotuloDaRede(rede, t) });
    const ok = dialogs
      ? await dialogs.confirm({
          title: titulo,
          message: mensagem,
          okLabel: t("redes.delete"),
          cancelLabel: t("common:actions.cancel"),
          variant: "danger",
        })
      : window.confirm(`${titulo}

${mensagem}`);
    if (!ok) return false;
    remover();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const projectId = backend?.project?.id;
    const prefixo = prefixoDaRede(nomeDoLado, rede.id);
    if (projectId) {
      esquecerVistas(projectId, [prefixo, `fisica.${prefixo}`]);
      apagarFiltrosDaRede(prefixo, projectId);
      backend.api.deleteWordNetwork?.(projectId, prefixo).catch(() => {});
    }
    return true;
  };
}

export { CardsDeRedes, SeletorDeMetrica, dicaDaRede, dicaDaRedeDeTopicos, rotuloDaRede, useExcluirRede };
