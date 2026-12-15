// filters.jsx — filtros de VISUALIZAÇÃO das redes da Etapa 08 (Resultados).
//
// Nada aqui toca nos dados: o recorte é sempre sobre a rede já montada, e
// desligar um filtro devolve o desenho inteiro sem ida ao servidor. É a
// diferença em relação ao formulário de configuração, que remonta a rede
// no backend e é o lugar de mudar o que a rede É.
//
// O painel se divide como a rede se divide: **Nós** (achar, selecionar,
// esconder por comunidade ou por centralidade) e **Ligações** (esconder
// por peso e por procedência: árvore, complementares, pontes). A busca mora em Nós porque selecionar um
// nó é uma operação de nó, e não uma ferramenta à parte.
//
// Os filtros ficam guardados por projeto e por rede, e o botão do canto
// acende um ponto enquanto algum estiver ligado — filtro lembrado em
// silêncio esconderia metade da rede na visita seguinte e se leria como
// defeito.

import React from "react";
import { useTranslation } from "react-i18next";
import { decimal } from "../i18n/index.js";

import { EditableNumber, EditableText, Trilho } from "../orchestration/primitives.jsx";
import { CENTRALITIES } from "./cards.jsx";
import { Icone } from "./chrome.jsx";
import { limparComEsc } from "../shortcuts.js";
import { assinaturasDasComunidades, numeroDaComunidade, prefixoDaVersao } from "./communities.js";
import { gravarItem, lerItem } from "./filtros_armazem.js";

// Piso da opacidade no modo proporcional: em zero o nó menos central
// desapareceria, e o que se quer ali é hierarquia, não recorte.
const OPACIDADE_MINIMA = 0.05;

// Chave de tradução do nome de cada tipo de ligação, e a do rótulo do
// slider de peso. A chave vazia é a das redes de palavras, que têm um
// tipo só.
const CHAVE_DE_LIGACAO = {
  "topic-topic": "filters.edgeTopicTopic",
  "topic-word": "filters.edgeTopicWord",
  "topic-metadata": "filters.edgeTopicMetadata",
  "": "filters.minWeight",
};

const CHAVE_DE_NO = { topic: "nodeKind.topic", word: "nodeKind.word", metadata: "nodeKind.metadata" };

// As explicações saem da tela e entram no ``title`` do próprio controle:
// o painel é estreito e um parágrafo por filtro empurrava os seguintes
// para fora da vista. É o ``title`` nativo, e não o balão de ajuda do
// wizard — o balão é um botão, e num rótulo que também liga e desliga uma
// caixa ele engolia o clique que deveria marcá-la. Aqui ficam só as
// CHAVES de tradução do namespace netui.
const AJUDA = {
  medida: "filters.helpMeasure",
  opacidade: "filters.helpOpacity",
  intensidade: "filters.helpIntensity",
  corte: "filters.helpCut",
  soltos: "filters.helpIsolated",
  peso: "filters.helpWeight",
  procedencia: "filters.helpProvenance",
  reorganizar: "filters.helpReorganize",
  compartilhada: "filters.helpShared",
  comunidades: "filters.helpCommunities",
};

const FILTROS_PADRAO = {
  comunidadesOcultas: [],
  medida: "centrality_strength",
  opacidadePorCentralidade: false,
  intensidadeOpacidade: 0.85,
  corteCentralidade: 0,
  cortesDePeso: {},
  ligacoesOcultas: [],
  ocultarSoltos: true,
  reorganizar: false,
};

// Procedência das ligações entre nós do mesmo tipo (tópico↔tópico,
// termo↔termo), na ordem das caixas do painel. "ligacoes" é a rede sem
// árvore máxima, em que não há árvore nem complementares a separar.
const CATEGORIAS_DE_LIGACAO = ["arvore", "complementares", "ligacoes", "pontes"];
const CHAVE_DA_CATEGORIA = {
  arvore: "filters.edgesTree",
  complementares: "filters.edgesComplementary",
  ligacoes: "filters.edgesPlain",
  pontes: "filters.edgesBridges",
};

// Procedência de uma ligação, ou ``null`` nas que ligam tipos diferentes
// (tópico↔termo, tópico↔metadado), que não passam pela árvore.
function categoriaDaLigacao(aresta) {
  const tipo = aresta?.kind ?? "";
  if (tipo !== "" && tipo !== "topic-topic") return null;
  if (aresta.bridge) return "pontes";
  if (aresta.na_arvore == null) return "ligacoes";
  return aresta.na_arvore ? "arvore" : "complementares";
}

// Categorias presentes na rede, na ordem das caixas.
function categoriasDeLigacao(data) {
  const vistas = new Set((data?.edges || []).map(categoriaDaLigacao));
  return CATEGORIAS_DE_LIGACAO.filter((c) => vistas.has(c));
}

// O menu antigo (todas / só a árvore / só as complementares) guardado no
// localStorage vira as caixas: "arvore" esconde as complementares, e
// "complementares" esconde a árvore.
function migrarLigacoes(cru) {
  if (cru.ligacoesOcultas || cru.ligacoes == null) return cru;
  const { ligacoes, ...resto } = cru;
  const ocultas = ligacoes === "arvore" ? ["complementares"] : ligacoes === "complementares" ? ["arvore"] : [];
  return { ...resto, ligacoesOcultas: ocultas };
}

// O que acende o ponto de "há filtro ligado" é o DESVIO do padrão, não o
// estado ligado: ``ocultarSoltos`` vem ligado de fábrica, e acender o
// ponto por ele deixaria o aviso permanentemente aceso — um aviso que
// está sempre lá não avisa nada. ``reorganizar`` fica de fora por outro
// motivo: é como o filtro se aplica, não um recorte.
//
// As comunidades ocultas se guardam pela assinatura (ver
// ``communities.js``), e só contam as da versão do modelo na tela: as de
// um modelo anterior não escondem nada, e acenderiam o ponto à toa.
function temFiltroLigado(f, versao) {
  return Boolean(
    ocultasDaVersao(f, versao).length ||
      f.opacidadePorCentralidade ||
      f.corteCentralidade > 0 ||
      Object.values(f.cortesDePeso || {}).some((v) => v > 0) ||
      f.ligacoesOcultas?.length ||
      f.ocultarSoltos !== FILTROS_PADRAO.ocultarSoltos
  );
}

// Assinaturas das comunidades ocultas que pertencem à versão do modelo
// dada (``model_version`` da rede).
function ocultasDaVersao(f, versao) {
  const prefixo = prefixoDaVersao({ model_version: versao });
  return (f.comunidadesOcultas || []).filter((c) => String(c).startsWith(prefixo));
}

// Campos que continuam sendo de cada rede mesmo no modo compartilhado. A
// comunidade é um rótulo local — a comunidade 2 de um tópico nada tem a
// ver com a 2 de outro, e casá-las esconderia grupos sem relação. A
// seleção nem mora aqui: é estado do componente, refeito a cada rede.
const CAMPOS_PROPRIOS = ["comunidadesOcultas"];

// Separa o que vale para o grupo do que é só desta rede.
function separar(filtros) {
  const proprios = {};
  const comuns = { ...filtros };
  CAMPOS_PROPRIOS.forEach((campo) => {
    proprios[campo] = filtros[campo];
    delete comuns[campo];
  });
  return { proprios, comuns };
}

function lerCru(chave) {
  try {
    return JSON.parse(lerItem(chave)) || {};
  } catch {
    return {};
  }
}

function escrever(chave, valor) {
  try {
    gravarItem(chave, JSON.stringify(valor));
  } catch {}
}

function lerFiltros(chave) {
  return { ...FILTROS_PADRAO, ...migrarLigacoes(lerCru(chave)) };
}

// As três chaves da memória: a desta rede, a do grupo que compartilha e a
// do próprio interruptor. Sem ``grupo`` só existe a primeira, e o modo
// compartilhado nem aparece — é recurso das redes por tópico, que são as
// que se comparam entre si.
function chavesDe(escopo, grupo, projectId) {
  return {
    propria: `iatexto.netfiltros.${escopo}.${projectId}`,
    comum: grupo ? `iatexto.netfiltros.comum.${grupo}.${projectId}` : "",
    interruptor: grupo ? `iatexto.netcompartilhar.${grupo}.${projectId}` : "",
  };
}

// Apaga do localStorage os filtros da rede excluída de ``prefixo``
// (``corpus.r3``, ``topico.r2``): os de cada vista dela e, no tópico, os
// do grupo compartilhado e o interruptor.
function apagarFiltrosDaRede(prefixo, projectId) {
  const sufixo = `.${projectId}`;
  const exatas = new Set([
    `iatexto.netfiltros.comum.${prefixo}${sufixo}`,
    `iatexto.netcompartilhar.${prefixo}${sufixo}`,
  ]);
  const daRede = (chave) =>
    exatas.has(chave) ||
    (chave.endsWith(sufixo) &&
      (chave === `iatexto.netfiltros.${prefixo}${sufixo}` || chave.startsWith(`iatexto.netfiltros.${prefixo}.`)));
  try {
    const chaves = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    chaves.filter((c) => c && daRede(c)).forEach((c) => localStorage.removeItem(c));
  } catch {}
}

function lerInterruptor(chave) {
  try {
    return Boolean(chave) && lerItem(chave) === "1";
  } catch {
    return false;
  }
}

// Estado inicial, e o de cada troca de rede: no modo compartilhado o que
// é comum vem da chave do grupo e sobrepõe o que esta rede guardou — a
// memória própria continua em disco, intocada, esperando o interruptor
// desligar.
function montarEstado(chaves) {
  const compartilhado = lerInterruptor(chaves.interruptor);
  const proprios = lerFiltros(chaves.propria);
  if (!compartilhado) return { chaves, compartilhado, filtros: proprios };
  const { comuns } = separar(lerFiltros(chaves.comum));
  return { chaves, compartilhado, filtros: { ...proprios, ...comuns } };
}

// Grava. Compartilhado, o comum vai para a chave do grupo e a memória de
// cada rede fica como estava — é ela que volta ao desmarcar —, salvo os
// campos que continuam sendo dela.
function gravarFiltros(chaves, compartilhado, filtros) {
  if (!compartilhado) {
    escrever(chaves.propria, filtros);
    return;
  }
  const { proprios, comuns } = separar(filtros);
  escrever(chaves.propria, { ...lerCru(chaves.propria), ...proprios });
  escrever(chaves.comum, comuns);
}

// Chave e valor andam no MESMO estado de propósito. Separados, o efeito
// que grava dispararia com a chave nova e os filtros antigos no primeiro
// commit depois da troca de rede, e a coocorrência herdaria em disco os
// filtros do NPMI.
//
// ``versao`` é a ``model_version`` da rede na tela, que decide quais
// comunidades ocultas guardadas ainda valem para o ponto de filtro ligado.
function useNetworkFilters(escopo, projectId, grupo = "", versao = null) {
  const chaves = chavesDe(escopo, grupo, projectId);
  const [estado, setEstado] = React.useState(() => montarEstado(chaves));
  if (estado.chaves.propria !== chaves.propria || estado.chaves.comum !== chaves.comum) {
    setEstado(montarEstado(chaves));
  }

  React.useEffect(() => {
    if (!projectId) return;
    gravarFiltros(estado.chaves, estado.compartilhado, estado.filtros);
  }, [projectId, estado]);

  const setFiltros = React.useCallback((atualizacao) => {
    setEstado((atual) => ({
      ...atual,
      filtros:
        typeof atualizacao === "function" ? atualizacao(atual.filtros) : atualizacao,
    }));
  }, []);

  // Marcar generaliza o que está na tela para as outras redes do grupo;
  // desmarcar devolve a cada uma a memória dela e deixa ESTA com o que
  // estava valendo — o usuário acabou de olhar para este recorte, trocá-lo
  // por baixo dele se leria como perda.
  const setCompartilhado = (ligado) => {
    try {
      gravarItem(estado.chaves.interruptor, ligado ? "1" : "0");
    } catch {}
    gravarFiltros(estado.chaves, ligado, estado.filtros);
    setEstado({ ...estado, compartilhado: ligado });
  };

  return {
    filtros: estado.filtros,
    setFiltros,
    ativo: temFiltroLigado(estado.filtros, versao),
    limpar: () => setFiltros({ ...FILTROS_PADRAO }),
    compartilhado: estado.compartilhado,
    setCompartilhado: grupo ? setCompartilhado : null,
  };
}

// Comunidades presentes na rede, em ordem. Nó sem comunidade não entra —
// e nunca é escondido pelo filtro, porque não foi classificado.
function comunidadesDaRede(data) {
  const vistas = new Set();
  (data?.nodes || []).forEach((n) => {
    if (n.community != null) vistas.add(n.community);
  });
  return [...vistas].sort((a, b) => a - b);
}

// Tipos de ligação presentes, na ordem em que os sliders os apresentam.
// A rede de palavras devolve ``[""]`` — um tipo só, um slider só.
function tiposDeLigacao(data) {
  const vistos = new Set((data?.edges || []).map((e) => e.kind ?? ""));
  const ordem = ["topic-topic", "topic-word", "topic-metadata", ""];
  return ordem.filter((tipo) => vistos.has(tipo));
}

// Maior peso de cada tipo de ligação, sem as pontes: similaridade entre
// tópicos e χ² de palavra vivem em escalas incomparáveis, e o corte de
// cada slider é uma fração do maior do seu tipo (0,3 = 30% do maior).
function maioresPesos(arestas) {
  const maiores = {};
  (arestas || []).forEach((e) => {
    if (e.bridge) return;
    const tipo = e.kind ?? "";
    maiores[tipo] = Math.max(maiores[tipo] ?? 0, Number(e.weight ?? 0));
  });
  return maiores;
}

// Vizinhos de cada nó, por posição. Serve à herança de centralidade.
function adjacencia(data) {
  const mapa = {};
  (data?.edges || []).forEach((e) => {
    (mapa[e.source] ||= []).push(e.target);
    (mapa[e.target] ||= []).push(e.source);
  });
  return mapa;
}

// Resolve os filtros contra os dados uma vez por mudança, em vez de a cada
// nó pintado. ``opacidadeDoNo`` devolve ``null`` quando o modo
// proporcional está desligado, para o destaque usar a opacidade de origem.
//
// Nó sem a medida escolhida HERDA a média dos vizinhos que a têm — na rede
// de tópicos, palavra e metadado não têm centralidade, e apagá-los por
// isso jogaria fora metade do desenho para responder a uma pergunta que
// não era sobre eles. Herdando, a palavra fica tão visível quanto os
// tópicos a que pertence, que é o que ela de fato representa ali.
function criarRecorte(data, filtros) {
  const nos = data?.nodes || [];
  const arestas = data?.edges || [];
  const ocultas = new Set(filtros.comunidadesOcultas || []);
  const assinaturas = assinaturasDasComunidades(data);
  const ligacoesOcultas = new Set(filtros.ligacoesOcultas || []);
  const usaCentralidade = filtros.opacidadePorCentralidade || filtros.corteCentralidade > 0;
  const maiores = maioresPesos(arestas);
  const vizinhos = usaCentralidade ? adjacencia(data) : null;

  const proprio = (indice) => {
    const valor = nos[indice]?.[filtros.medida];
    return typeof valor === "number" ? valor : null;
  };

  const cache = new Map();
  const centralidadeDe = (indice) => {
    if (cache.has(indice)) return cache.get(indice);
    let valor = proprio(indice);
    if (valor == null) {
      const dos = (vizinhos?.[indice] || []).map(proprio).filter((v) => v != null);
      valor = dos.length ? dos.reduce((a, b) => a + b, 0) / dos.length : null;
    }
    cache.set(indice, valor);
    return valor;
  };

  const noPassa = (indice) => {
    const no = nos[indice];
    if (!no) return false;
    if (no.community != null && ocultas.has(assinaturas.get(no.community))) return false;
    if (!usaCentralidade || filtros.corteCentralidade <= 0) return true;
    const valor = centralidadeDe(indice);
    return valor == null || valor >= filtros.corteCentralidade;
  };

  // O corte de peso vale também para a ponte, pelo peso com sinal: quem
  // desbasta as ligações fracas não quer de volta uma ponte mais fraca
  // ainda (com corte > 0 a negativa some). O maior do tipo segue sem as
  // pontes.
  const arestaPassa = (indice) => {
    const aresta = arestas[indice];
    if (!aresta) return false;
    const categoria = categoriaDaLigacao(aresta);
    if (categoria && ligacoesOcultas.has(categoria)) return false;
    const tipo = aresta.kind ?? "";
    const corte = filtros.cortesDePeso?.[tipo] ?? 0;
    return corte <= 0 || Number(aresta.weight ?? 0) >= corte * (maiores[tipo] ?? 0);
  };

  // Menor e maior centralidade da rede, para a opacidade usar a faixa
  // inteira: medidas concentradas no alto (proximidade de 0,6 a 1) deixavam
  // o menos central com 60% mesmo na intensidade máxima.
  let faixa = null;
  const faixaDaCentralidade = () => {
    if (faixa) return faixa;
    let min = Infinity;
    let max = -Infinity;
    nos.forEach((_, i) => {
      const v = centralidadeDe(i);
      if (v == null) return;
      min = Math.min(min, v);
      max = Math.max(max, v);
    });
    faixa = max > min ? { min, max } : { min: 0, max: 1 };
    return faixa;
  };

  // ``intensidade`` diz o quanto a diferença aparece: em 0 todo nó fica
  // cheio, em 1 o menos central chega ao piso e o mais central fica cheio
  // (acima da opacidade de base da caixa e do texto).
  const opacidadeDoNo = (indice) => {
    if (!filtros.opacidadePorCentralidade) return null;
    const valor = centralidadeDe(indice);
    if (valor == null) return null;
    const { min, max } = faixaDaCentralidade();
    const relativo = Math.min(1, Math.max(0, (valor - min) / (max - min)));
    return Math.max(OPACIDADE_MINIMA, 1 - filtros.intensidadeOpacidade * (1 - relativo));
  };

  return {
    noPassa,
    arestaPassa,
    opacidadeDoNo,
    ocultarSoltos: filtros.ocultarSoltos,
    reorganizar: filtros.reorganizar,
  };
}

const rotuloSt = { display: "block", fontSize: 12, color: "var(--ink-2)", marginTop: 8 };
const caixaSt = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  fontSize: 12,
  color: "var(--ink-2)",
  margin: "8px 0 0",
  cursor: "pointer",
};
const seletorSt = { display: "block", width: "100%", marginTop: 4, boxSizing: "border-box" };

// Seletor com setas: passar para a medida seguinte ou anterior sem abrir
// a lista. Comparar centralidades é olhar a mesma rede sob seis lentes em
// sequência, e reabrir o menu a cada troca quebra justamente a sequência.
function SeletorComSetas({ valor, opcoes, onChange }) {
  const { t } = useTranslation("netui");
  const indice = Math.max(0, opcoes.findIndex(([chave]) => chave === valor));
  const andar = (passo) => onChange(opcoes[(indice + passo + opcoes.length) % opcoes.length][0]);
  return (
    <div className="net-seletor">
      <button type="button" onClick={() => andar(-1)} title={t("filters.prevMeasure")} aria-label={t("filters.prevMeasure")}>‹</button>
      <select value={valor} onChange={(e) => onChange(e.target.value)}>
        {opcoes.map(([chave, nome]) => (
          <option key={chave} value={chave}>{nome}</option>
        ))}
      </select>
      <button type="button" onClick={() => andar(1)} title={t("filters.nextMeasure")} aria-label={t("filters.nextMeasure")}>›</button>
    </div>
  );
}

// Slider 0–1 com o valor ao lado, no padrão do app. O número aceita
// clique para digitar: o passo é de 0,01 e acertar um valor exato
// arrastando é impraticável.
function Corte({ label, valor, onChange, ajuda }) {
  return (
    <label style={rotuloSt} title={ajuda}>
      <span style={{ display: "flex", justifyContent: "space-between" }}>
        {label}
        <EditableNumber
          as="strong"
          inputClassName="val-input val-input--inline"
          value={valor}
          min={0}
          max={1}
          step={0.01}
          float
          format={(v) => decimal(v)}
          onChange={onChange}
        />
      </span>
      <Trilho min={0} max={1} step={0.01} value={valor} onChange={onChange} />
    </label>
  );
}

// Comparação sem acento nem caixa: quem procura "grafico" quer achar
// "gráfico", e o vocabulário do corpus é acentuado.
function achatar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

// Busca por rótulo com seleção. Marcar acumula: cada nó marcado leva a
// vizinhança direta dele para o destaque, e é assim que se compara dois
// pontos distantes da rede sem ficar clicando de um lado para o outro.
// Prefixo vem antes de ocorrência no meio da palavra — quem digita "cas"
// quer "casa" antes de "fracasso". Com texto digitado, o Esc só limpa a
// busca (o ``preventDefault`` faz o Esc da rede ignorar essa tecla); o
// seguinte já fecha o menu.
function BuscaDeNo({ itens, selecao, onAlternar, onLimparSelecao }) {
  const { t } = useTranslation("netui");
  const [termo, setTermo] = React.useState("");
  // O tipo só é dito quando há mais de um: nas redes de palavras todo nó
  // é palavra, e repetir isso em cada linha seria ruído.
  const mostrarTipo = React.useMemo(
    () => new Set((itens || []).map((i) => i.kind)).size > 1,
    [itens],
  );
  // O que está EM DESTAQUE nunca sai da lista, com ou sem busca: o modo
  // de trabalho é procurar, marcar, procurar outra coisa, marcar — e a
  // cada busca nova os marcados de antes sumiam, sem nenhum lugar para
  // desmarcá-los senão clicando no nó lá na rede.
  const linhas = React.useMemo(() => {
    const alvo = achatar(termo).trim();
    const marcados = (itens || []).filter((item) => selecao.includes(item.id));
    if (!alvo) return marcados;
    const casam = (itens || []).filter(
      (item) => !selecao.includes(item.id) && achatar(item.label).includes(alvo),
    );
    casam.sort((a, b) => achatar(a.label).indexOf(alvo) - achatar(b.label).indexOf(alvo));
    return [...marcados, ...casam.slice(0, 60)];
  }, [termo, itens, selecao]);

  const buscou = Boolean(termo.trim());
  const semAchados = buscou && linhas.length === selecao.length;

  return (
    <>
      <input
        type="search"
        data-find
        value={termo}
        placeholder={t("common:actions.search")}
        onChange={(e) => setTermo(e.target.value)}
        onKeyDown={limparComEsc(termo, () => setTermo(""))}
        style={{ ...seletorSt, marginTop: 0, padding: "5px 7px", fontSize: 12 }}
      />
      {semAchados && (
        <p className="net-corner-panel__note">{t("filters.noOtherNode")}</p>
      )}
      {linhas.length > 0 && (
        <div style={{ marginTop: 8, maxHeight: 200, overflowY: "auto" }}>
          {linhas.map((item) => {
            const marcado = selecao.includes(item.id);
            return (
              <label
                key={item.id}
                title={item.label}
                className={`net-busca-linha net-busca-linha--${item.kind || "word"}${
                  marcado ? " is-marcada" : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={marcado}
                  onChange={() => onAlternar(item.id)}
                />
                <span className="net-busca-linha__rotulo">{item.label}</span>
                {mostrarTipo && (
                  <span className="net-busca-linha__tipo">{CHAVE_DE_NO[item.kind] ? t(CHAVE_DE_NO[item.kind]) : ""}</span>
                )}
              </label>
            );
          })}
        </div>
      )}
      {selecao.length > 0 && (
        <div className="net-busca-resumo">
          <span title={t("filters.selectedHint")}>
            {t("filters.selectedCount", { count: selecao.length })}
          </span>
          <button type="button" onClick={onLimparSelecao}>{t("filters.clearSelection")}</button>
        </div>
      )}
    </>
  );
}

// Uma comunidade: a caixa que a mostra ou esconde, a cor, o número e o
// nome. A bolinha só aparece quando a comunidade tem cor no desenho — na
// rede de tópicos ela não tem (as cores ali são por tópico), e um ponto
// de cor arbitrária diria uma correspondência que não existe.
//
// O número fica visível ao lado do nome porque é ele que sai na coluna
// ``comunidade`` dos arquivos: sem o número na tela, não haveria como
// casar o que se lê aqui com o que se abre no Gephi.
function ItemDeComunidade({ id, cor, rotulo, renomeado, visivel, onToggle, onRenomear, onRestaurar }) {
  const { t } = useTranslation("netui");
  return (
    <label className="net-comunidade">
      <input type="checkbox" checked={visivel} onChange={onToggle} />
      {cor && <span className="net-comunidade__cor" style={{ background: cor }} />}
      <span className="net-comunidade__id">{numeroDaComunidade(id)}</span>
      <EditableText
        abrirCom="duplo"
        className="net-comunidade__nome"
        inputClassName="val-input net-comunidade__campo"
        value={rotulo}
        placeholder={t("communities.fallbackName", { id: numeroDaComunidade(id) })}
        onChange={(nome) => onRenomear(id, nome)}
      />
      {renomeado && (
        <button
          type="button"
          className="net-comunidade__auto"
          title={t("filters.restoreAutoLabel")}
          onClick={(e) => { e.preventDefault(); onRestaurar(id); }}
        >
          <Icone nome="restaurar" size={12} />
        </button>
      )}
    </label>
  );
}

// Seção "Nós": achar e selecionar, esconder por comunidade, marcar por
// centralidade.
function SecaoDeNos({
  filtros,
  set,
  itensDeBusca,
  selecao,
  onAlternarNo,
  onLimparSelecao,
  comunidades,
  onAlternarComunidade,
}) {
  const { t } = useTranslation("netui");
  const ocultas = filtros.comunidadesOcultas || [];
  const oculta = (id) => ocultas.includes(comunidades.assinatura(id));
  const nOcultas = comunidades.ids.filter(oculta).length;
  return (
    <>
      <h5>{t("filters.nodes")}</h5>
      <BuscaDeNo
        itens={itensDeBusca}
        selecao={selecao}
        onAlternar={onAlternarNo}
        onLimparSelecao={onLimparSelecao}
      />

      {comunidades.ids.length > 0 && (
        <>
          <div className="net-subsecao">
            <h6 title={t(AJUDA.comunidades)}>{t("filters.communities")}</h6>
            <span className="net-atalhos">
              <button
                type="button"
                className={nOcultas === 0 ? "is-ativo" : undefined}
                onClick={() => set("comunidadesOcultas")([])}
              >
                {t("filters.communityAll")}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                className={nOcultas === comunidades.ids.length ? "is-ativo" : undefined}
                onClick={() => set("comunidadesOcultas")(comunidades.ids.map(comunidades.assinatura))}
              >
                {t("filters.communityNone")}
              </button>
            </span>
          </div>
          <div className="net-comunidades">
            {comunidades.ids.map((id) => (
              <ItemDeComunidade
                key={id}
                id={id}
                cor={comunidades.cor(id)}
                rotulo={comunidades.rotulos[id] || ""}
                renomeado={comunidades.renomeados[id] != null}
                visivel={!oculta(id)}
                onToggle={() => onAlternarComunidade(id)}
                onRenomear={comunidades.renomear}
                onRestaurar={comunidades.restaurar}
              />
            ))}
          </div>
        </>
      )}

      <div style={{ ...rotuloSt, marginTop: 10 }} title={t(AJUDA.medida)}>
        {t("filters.centrality")}
        <SeletorComSetas
          valor={filtros.medida}
          opcoes={CENTRALITIES.map(([chave, chaveDoNome]) => [chave, t(chaveDoNome)])}
          onChange={set("medida")}
        />
      </div>
      <label style={caixaSt} title={t(AJUDA.opacidade)}>
        <input
          type="checkbox"
          checked={filtros.opacidadePorCentralidade}
          onChange={(e) => set("opacidadePorCentralidade")(e.target.checked)}
        />
        {t("filters.proportionalOpacity")}
      </label>
      {filtros.opacidadePorCentralidade && (
        <Corte
          label={t("filters.intensity")}
          valor={filtros.intensidadeOpacidade}
          onChange={set("intensidadeOpacidade")}
          ajuda={t(AJUDA.intensidade)}
        />
      )}
      <Corte
        label={t("filters.scoreCut")}
        valor={filtros.corteCentralidade}
        onChange={set("corteCentralidade")}
        ajuda={t(AJUDA.corte)}
      />


    </>
  );
}

// Seção "Ligações": mostrar ou esconder cada procedência (árvore,
// complementares, pontes), numa linha de caixas, e esconder por peso, um
// slider por tipo.
function SecaoDeLigacoes({ filtros, set, tipos, categorias = [] }) {
  const { t } = useTranslation("netui");
  const cortes = filtros.cortesDePeso || {};
  const ocultas = filtros.ligacoesOcultas || [];
  const definirCorte = (tipo) => (valor) =>
    set("cortesDePeso")({ ...cortes, [tipo]: valor });
  const alternar = (categoria) => (e) =>
    set("ligacoesOcultas")(
      e.target.checked ? ocultas.filter((c) => c !== categoria) : [...ocultas, categoria],
    );
  return (
    <>
      <h5>{t("filters.edges")}</h5>
      {categorias.length > 0 && (
        <div className="net-procedencias" title={t(AJUDA.procedencia)}>
          {categorias.map((categoria) => (
            <label key={categoria} className="net-procedencia">
              <input
                type="checkbox"
                checked={!ocultas.includes(categoria)}
                onChange={alternar(categoria)}
              />
              {t(CHAVE_DA_CATEGORIA[categoria])}
            </label>
          ))}
        </div>
      )}
      {tipos.length > 1 && <h6>{t("filters.minWeight")}</h6>}
      {tipos.map((tipo) => (
        <Corte
          key={tipo}
          label={CHAVE_DE_LIGACAO[tipo] != null ? t(CHAVE_DE_LIGACAO[tipo]) : tipo}
          valor={cortes[tipo] ?? 0}
          onChange={definirCorte(tipo)}
          ajuda={t(AJUDA.peso)}
        />
      ))}
    </>
  );
}

// Painel da lateral esquerda.
function FilterPanel({
  filtros,
  setFiltros,
  itensDeBusca,
  selecao,
  onAlternarNo,
  onLimparSelecao,
  comunidades,
  tipos,
  categorias,
  compartilhado,
  setCompartilhado,
}) {
  const { t } = useTranslation("netui");
  const set = (campo) => (valor) => setFiltros((f) => ({ ...f, [campo]: valor }));

  // Guarda a assinatura da comunidade, não o número, e descarta as de
  // outras versões do modelo, que já não correspondem a nada na tela.
  const alternarComunidade = (id) =>
    setFiltros((f) => {
      const chave = comunidades.assinatura(id);
      if (!chave) return f;
      const prefixo = chave.slice(0, chave.indexOf("|") + 1);
      const atuais = (f.comunidadesOcultas || []).filter((c) => String(c).startsWith(prefixo));
      return {
        ...f,
        comunidadesOcultas: atuais.includes(chave)
          ? atuais.filter((c) => c !== chave)
          : [...atuais, chave],
      };
    });

  return (
    <>
      {setCompartilhado && (
        <label
          className={`net-compartilhar${compartilhado ? " is-ligada" : ""}`}
          title={t(AJUDA.compartilhada)}
        >
          <input
            type="checkbox"
            checked={compartilhado}
            onChange={(e) => setCompartilhado(e.target.checked)}
          />
          {t("filters.sharedConfig")}
        </label>
      )}

      <SecaoDeNos
        filtros={filtros}
        set={set}
        itensDeBusca={itensDeBusca}
        selecao={selecao}
        onAlternarNo={onAlternarNo}
        onLimparSelecao={onLimparSelecao}
        comunidades={comunidades}
        onAlternarComunidade={alternarComunidade}
      />

      <SecaoDeLigacoes
        filtros={filtros}
        set={set}
        tipos={tipos}
        categorias={categorias}
      />

      <label style={{ ...caixaSt, marginTop: 10 }} title={t(AJUDA.soltos)}>
        <input
          type="checkbox"
          checked={filtros.ocultarSoltos}
          onChange={(e) => set("ocultarSoltos")(e.target.checked)}
        />
        {t("filters.hideIsolated")}
      </label>
      <label style={{ ...caixaSt, marginTop: 10 }} title={t(AJUDA.reorganizar)}>
        <input
          type="checkbox"
          checked={filtros.reorganizar}
          onChange={(e) => set("reorganizar")(e.target.checked)}
        />
        {t("filters.reorganize")}
      </label>
    </>
  );
}

export {
  FILTROS_PADRAO,
  FilterPanel,
  apagarFiltrosDaRede,
  categoriaDaLigacao,
  categoriasDeLigacao,
  comunidadesDaRede,
  criarRecorte,
  tiposDeLigacao,
  useNetworkFilters,
};
