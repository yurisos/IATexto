import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconeDeDownload, useDownloadDemorado } from "../exports/menu_de_download.jsx";
import { IconUpload, IconeDeTraco } from "../icons.jsx";
import { localeUi } from "../i18n/index.js";
import { limparComEsc } from "../shortcuts.js";
import { PAGE_SIZE_TABELA, PAGE_SIZES_TABELA, Pager } from "./primitives.jsx";
import {
  STEP_BACKEND_STAGE,
  STEP_DEFS,
  computeProgress,
  formatBytes,
  formatarData,
  formatarDataCompleta,
} from "./state.jsx";

// Tela de projetos: uma tabela, uma linha por projeto, com três datas de
// significado único (criado, analisado, aberto), ordenação pelo cabeçalho
// e filtro por situação.

/* ============== ÍCONES ============== */

// Ícones das ações da linha e do cabeçalho: de traço, no mesmo quadro e
// peso do download e do upload de todo o app (``icons.jsx``), para que
// fiquem irmãos na fileira. O download vem de ``IconeDeDownload``, que
// gira num pacote demorado.

// Criar · cruz.
function PlusIcon() {
  return (
    <IconeDeTraco size={14}>
      <line x1="8" y1="2.5" x2="8" y2="13.5" />
      <line x1="2.5" y1="8" x2="13.5" y2="8" />
    </IconeDeTraco>
  );
}

// Importar · o mesmo desenho do download com a seta virada.
function UploadIcon() {
  return <IconUpload size={14} />;
}

// Renomear · lápis.
function PencilIcon() {
  return (
    <IconeDeTraco size={12}>
      <path d="M10.6,2.4 L13.6,5.4 L5.8,13.2 L2.4,13.6 L2.8,10.2 Z" />
      <line x1="9" y1="4" x2="12" y2="7" />
    </IconeDeTraco>
  );
}

// Duplicar · duas folhas sobrepostas.
function CopyIcon() {
  return (
    <IconeDeTraco size={12}>
      <rect x="5.2" y="1.8" width="8.6" height="9.4" rx="1.3" />
      <path d="M10.6,14.2 H3.5 a1.3,1.3 0 0 1 -1.3,-1.3 V4.8" />
    </IconeDeTraco>
  );
}

// Tampa e corpo da caixa de arquivar e restaurar.
function Caixa() {
  return (
    <>
      <rect x="1.6" y="2.4" width="12.8" height="3.2" rx="0.8" />
      <path d="M2.6,5.6 V12.5 a1.3,1.3 0 0 0 1.3,1.3 H12.1 a1.3,1.3 0 0 0 1.3,-1.3 V5.6" />
    </>
  );
}

// Arquivar · caixa com a tampa e uma barra (a etiqueta lacrada).
function ArchiveIcon() {
  return (
    <IconeDeTraco size={12}>
      <Caixa />
      <line x1="6.2" y1="8.6" x2="9.8" y2="8.6" />
    </IconeDeTraco>
  );
}

// Restaurar · a mesma caixa, com uma seta subindo em vez da etiqueta.
function RestoreIcon() {
  return (
    <IconeDeTraco size={12}>
      <Caixa />
      <polyline points="6.3,9.6 8,7.9 9.7,9.6" />
      <line x1="8" y1="7.9" x2="8" y2="11.8" />
    </IconeDeTraco>
  );
}

// Remover · lixeira, o ícone de excluir do app, na
// escala 16 dos vizinhos.
function TrashIcon() {
  return (
    <IconeDeTraco size={12}>
      <line x1="2" y1="4" x2="14" y2="4" />
      <polyline points="5.3,4 5.3,2.7 10.7,2.7 10.7,4" />
      <polyline points="4,4 4.7,13.3 11.3,13.3 12,4" />
      <line x1="6.7" y1="7.3" x2="6.7" y2="10.7" />
      <line x1="9.3" y1="7.3" x2="9.3" y2="10.7" />
    </IconeDeTraco>
  );
}

// Liberar espaço · vassoura, para diferenciar de "remover" (lixeira):
// aqui só os artefatos processados somem, o projeto continua.
function FreeSpaceIcon() {
  return (
    <IconeDeTraco size={12}>
      <line x1="14" y1="2" x2="8.5" y2="7.5" />
      <path d="M7,6 L10,9 L6.5,14 L2,9.5 Z" />
      <line x1="7.2" y1="8.3" x2="3.5" y2="11" />
      <line x1="8.2" y1="9.3" x2="5" y2="12.5" />
    </IconeDeTraco>
  );
}

// Buscar · lupa simples.
function SearchIcon() {
  return (
    <IconeDeTraco size={12}>
      <circle cx="7" cy="7" r="4.9" />
      <line x1="10.5" y1="10.5" x2="14" y2="14" />
    </IconeDeTraco>
  );
}

/* ============== ORDENAÇÃO E FILTROS ============== */

// Ordenação da lista ({chave, direcao}) · por usuário, sobrevive a
// reloads. Busca, aba e filtros ficam de fora de propósito: são filtros
// de sessão, não algo que faça sentido reabrir já aplicado.
const SORT_LS_KEY = "iatexto.projects.sort";
const ORDEM_PADRAO = { chave: "opened", direcao: "desc" };

// Colunas ordenáveis, na ordem da tabela. Texto começa crescente;
// números e datas, decrescentes.
const COLUNAS = ["name", "documents", "topics", "method", "step", "size", "created", "analyzed", "opened"];
const COLUNAS_DE_TEXTO = new Set(["name", "method"]);
const COLUNAS_DE_DATA = { created: "createdAt", analyzed: "analyzedAt", opened: "openedAt" };
const COLUNAS_A_DIREITA = new Set(["documents", "topics", "size"]);

// Situações do filtro, na ordem dos chips. Cada projeto cai numa só.
const SITUACOES = ["all", "setup", "inProgress", "withTopics", "rebuild", "error"];

// Lê a ordenação guardada; valor ausente ou de outro formato volta ao padrão.
function lerOrdem() {
  try {
    const salvo = JSON.parse(localStorage.getItem(SORT_LS_KEY));
    if (salvo && COLUNAS.includes(salvo.chave) && ["asc", "desc"].includes(salvo.direcao)) return salvo;
  } catch { /* valor antigo ("recent") ou modo privado */ }
  return ORDEM_PADRAO;
}

// Grava a ordenação escolhida.
function gravarOrdem(ordem) {
  try { localStorage.setItem(SORT_LS_KEY, JSON.stringify(ordem)); }
  catch { /* modo privado etc. */ }
}

// Documentos do projeto: do modelo quando existe, senão da vetorização
// (Etapa 03). Antes disso, ``null``.
function documentosDo(backend) {
  return backend.topicStats?.n_documents
    ?? ((backend.completedStages || []).includes("vectorize") ? backend.nDocs : null);
}

// Situação única do projeto para o filtro, nesta precedência: erro
// pendente, reconstrução pendente, com tópicos, sem nenhuma etapa
// concluída (em configuração) e, no resto, em andamento.
function situacaoDo(backend) {
  if (backend.pendingError) return "error";
  if (backend.needsRebuild) return "rebuild";
  if (backend.topicStats) return "withTopics";
  if (!(backend.completedStages || []).length) return "setup";
  return "inProgress";
}

// Número da etapa ("06") em que o stage do erro pendente roda.
function numeroDaEtapa(stage) {
  const i = STEP_DEFS.findIndex((s) => STEP_BACKEND_STAGE[s.id] === stage);
  return i >= 0 ? String(i + 1).padStart(2, "0") : null;
}

// Valor de ordenação de um projeto numa coluna; ``null`` vai sempre ao fim.
function valorDeOrdem(p, chave, metodoTexto) {
  const backend = p.backend || {};
  if (chave === "name") return p.name.toLocaleLowerCase(localeUi());
  if (chave === "documents") return documentosDo(backend);
  if (chave === "topics") return backend.topicStats?.n_topics ?? null;
  if (chave === "method") return metodoTexto(backend) || null;
  if (chave === "step") return computeProgress(p).done;
  if (chave === "size") return backend.sizeBytes ?? null;
  return backend[COLUNAS_DE_DATA[chave]] ?? null;
}

// Comparador da ordenação atual, com nulos sempre no fim.
function comparador(ordem, metodoTexto) {
  const sinal = ordem.direcao === "asc" ? 1 : -1;
  return (a, b) => {
    const va = valorDeOrdem(a, ordem.chave, metodoTexto);
    const vb = valorDeOrdem(b, ordem.chave, metodoTexto);
    if (va == null || vb == null) return (va == null) - (vb == null);
    if (typeof va === "string") return va.localeCompare(vb, localeUi()) * sinal;
    return (va - vb) * sinal;
  };
}

/* ============== COMPONENTES ============== */

// Faixa de ações da lista de projetos: criar e importar à esquerda, o
// resumo de disco (projetos e tamanho somado) à direita.
function ProjectsActions({ projects, onCreate, onImport, importing }) {
  const { t } = useTranslation("app");
  const fileRef = useRef(null);
  const tamanhos = projects.map((p) => (p.backend || {}).sizeBytes).filter((b) => b != null);
  const total = tamanhos.length ? formatBytes(tamanhos.reduce((a, b) => a + b, 0)) : null;

  const escolherPacote = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = ""; // permite reimportar o mesmo arquivo
    onImport(file);
  };

  return (
    <div className="projects-actions">
      <button type="button" className="projects-action" onClick={onCreate}>
        <span className="projects-action-icon"><PlusIcon /></span>
        {t("projectList.create")}
      </button>
      <input ref={fileRef} type="file" accept=".zip" style={{ display: "none" }} onChange={escolherPacote} />
      <button
        type="button"
        className="projects-action"
        onClick={() => fileRef.current && fileRef.current.click()}
        disabled={importing}
      >
        <span className="projects-action-icon"><UploadIcon /></span>
        {t("projectList.import")}
      </button>
      {projects.length > 0 && (
        <div className="projects-actions-summary">
          {t("projectList.introCount", { count: projects.length })}
          {total && <> · {total}</>}
        </div>
      )}
    </div>
  );
}

// Fileira de chips de um filtro, com a contagem de cada opção. Chip com
// contagem 0 fica esmaecido, mas clicável: o filtro pode estar zerado por
// causa de outro.
function ChipsDeFiltro({ rotulo, opcoes, valor, onChange, rotuloDe, contar }) {
  return (
    <div className="projects-chips" role="group" aria-label={rotulo}>
      <span className="projects-chips-label">{rotulo}</span>
      {opcoes.map((op) => {
        const n = contar(op);
        const ativo = op === valor;
        return (
          <button
            key={op}
            type="button"
            className={"projects-chip" + (ativo ? " is-active" : "") + (!ativo && n === 0 ? " is-empty" : "")}
            aria-pressed={ativo}
            onClick={() => onChange(op)}
          >
            {rotuloDe(op)} <span className="projects-chip-count">{n}</span>
          </button>
        );
      })}
    </div>
  );
}

// Export do pacote de um projeto: um clique por vez e, se o pacote
// demorar, o ↻ girando no lugar do ícone até o "Salvar como" abrir.
function useExportDoProjeto(onExport) {
  const [exportando, setExportando] = useState(false);
  const demorado = useDownloadDemorado(exportando);
  const iniciar = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (exportando) return;
    setExportando(true);
    try {
      await onExport(id, e);
    } finally {
      setExportando(false);
    }
  };
  return { demorado, iniciar };
}

// Botões de ação de uma linha. Arquivado: só Restaurar e Remover, porque
// o primeiro passo com um projeto posto de lado é trazê-lo de volta. Sem
// "Liberar espaço", um vão do mesmo tamanho mantém os outros no lugar.
function AcoesDaLinha({ p, temProcessado, handlers }) {
  const { t } = useTranslation("app");
  const exportar = useExportDoProjeto(handlers.onExport);
  const botao = (chave, onClick, Icone, perigo = false) => (
    <button
      type="button"
      className={"card-action" + (perigo ? " card-action--danger" : "")}
      title={t(`projectList.${chave}CardTitle`, { name: p.name })}
      aria-label={t(`projectList.${chave}CardAria`, { name: p.name })}
      onClick={(e) => onClick(p.id, e)}
    >
      <Icone />
    </button>
  );
  const botaoDeExport = (
    <button
      type="button"
      className={"card-action" + (exportar.demorado ? " is-gerando" : "")}
      title={exportar.demorado ? t("common:downloadMenu.generating") : t("projectList.exportCardTitle", { name: p.name })}
      aria-label={t("projectList.exportCardAria", { name: p.name })}
      aria-busy={exportar.demorado || undefined}
      onClick={(e) => exportar.iniciar(p.id, e)}
    >
      <IconeDeDownload size={12} demorado={exportar.demorado} />
    </button>
  );
  if ((p.backend || {}).archived) {
    return (
      <div className="projects-row-actions">
        {botao("restore", handlers.onUnarchive, RestoreIcon)}
        {botao("remove", handlers.onDelete, TrashIcon, true)}
      </div>
    );
  }
  return (
    <div className="projects-row-actions">
      {botao("edit", handlers.onRename, PencilIcon)}
      {botao("duplicate", handlers.onDuplicate, CopyIcon)}
      {botaoDeExport}
      {temProcessado ? botao("freeSpace", handlers.onFreeSpace, FreeSpaceIcon) : <span className="card-action-gap" />}
      {botao("archive", handlers.onArchive, ArchiveIcon)}
      {botao("remove", handlers.onDelete, TrashIcon, true)}
    </div>
  );
}

// Texto de cada coluna de dados de um projeto, como a célula mostra. A
// linha e a medição das larguras (``Medidor``) usam o mesmo texto.
function textosDaLinha(p, t, locale, agora, metodoTexto) {
  const backend = p.backend || {};
  const stats = backend.topicStats;
  const nDocs = documentosDo(backend);
  const prog = computeProgress(p);
  const data = (c) => formatarData(backend[COLUNAS_DE_DATA[c]], t, locale, agora);
  return {
    documents: nDocs != null ? nDocs.toLocaleString(locale) : "·",
    topics: stats ? t("projectList.topicsCell", { topics: stats.n_topics, pct: Math.round(stats.classified_pct) }) : "·",
    method: metodoTexto(backend) || "·",
    step: `${prog.done}/${prog.total}`,
    size: formatBytes(backend.sizeBytes) || "·",
    created: data("created"),
    analyzed: data("analyzed"),
    opened: data("opened"),
  };
}

// Classe da célula de cada coluna de dados (fonte e alinhamento).
function classeDaCelula(c) {
  if (COLUNAS_DE_DATA[c]) return "projects-cell-date";
  if (c === "method") return "projects-cell-text";
  if (c === "step") return "projects-cell-step";
  return "projects-cell-num";
}

// Conteúdo da célula da Etapa: a barra de progresso e "feitas/total".
function ConteudoDaEtapa({ texto, pct }) {
  return (
    <span className="projects-step">
      <span className="projects-step-bar"><span style={{ width: `${pct}%` }} /></span>
      {texto}
    </span>
  );
}

// Célula de data: formato curto na célula, data e hora completas no balão.
function CelulaDeData({ coluna, ts, texto, ordenando }) {
  const { t } = useTranslation("app");
  const completa = formatarDataCompleta(ts, localeUi());
  return (
    <td
      className={`projects-cell-date projects-c-${coluna}` + (ordenando ? " is-sorted" : "")}
      title={t(`projectList.dateTitle.${coluna}`, { data: completa ?? t("projectList.dateNever") })}
    >
      {texto}
    </td>
  );
}

// Uma linha da tabela. O clique em qualquer ponto abre o projeto; o nome é
// um botão para o mesmo efeito chegar pelo teclado.
function LinhaDoProjeto({ p, ordem, agora, abrindo, metodoTexto, handlers }) {
  const { t } = useTranslation("app");
  const backend = p.backend || {};
  const prog = computeProgress(p);
  const etapaDoErro = backend.pendingError ? numeroDaEtapa(backend.pendingError.etapa) : null;
  const tx = textosDaLinha(p, t, localeUi(), agora, metodoTexto);
  return (
    <tr
      className={"projects-row" + (backend.archived ? " is-archived" : "")}
      onClick={() => handlers.onOpen(p.id)}
    >
      <td className="projects-cell-name">
        <button
          type="button"
          className="projects-name"
          onClick={(e) => { e.stopPropagation(); handlers.onOpen(p.id); }}
        >
          {p.name}
        </button>
        {backend.needsRebuild && <span className="projects-tag projects-tag--warn">{t("projectList.tagRebuild")}</span>}
        {backend.pendingError && (
          <span className="projects-tag projects-tag--error">
            {etapaDoErro ? t("projectList.tagErrorStep", { etapa: etapaDoErro }) : t("projectList.tagError")}
          </span>
        )}
      </td>
      <td className="projects-cell-num">{tx.documents}</td>
      <td className="projects-cell-num">{tx.topics}</td>
      <td className="projects-cell-text projects-c-method">{tx.method}</td>
      <td className="projects-cell-step">
        {abrindo ? t("projectList.opening") : <ConteudoDaEtapa texto={tx.step} pct={prog.pct} />}
      </td>
      <td className="projects-cell-num projects-c-size">{tx.size}</td>
      {["created", "analyzed", "opened"].map((c) => (
        <CelulaDeData key={c} coluna={c} ts={backend[COLUNAS_DE_DATA[c]]} texto={tx[c]} ordenando={ordem.chave === c} />
      ))}
      <td className="projects-cell-actions">
        <AcoesDaLinha p={p} temProcessado={(backend.completedStages || []).length > 0} handlers={handlers} />
      </td>
    </tr>
  );
}

// Seta da ordenação, sempre presente e invisível fora da coluna que
// ordena. Em coluna alinhada à direita vem antes do rótulo, para o
// rótulo alinhar com os números.
function SetaDeOrdem({ ativa, direcao, antes = false }) {
  const seta = ativa && direcao === "asc" ? "↑" : "↓";
  return (
    <span aria-hidden="true" className={"projects-th-arrow" + (ativa ? "" : " is-off")}>
      {antes ? `${seta} ` : ` ${seta}`}
    </span>
  );
}

// Cabeçalho da tabela: cada coluna é um botão que ordena por ela.
function CabecalhoDaTabela({ ordem, onOrdenar }) {
  const { t } = useTranslation("app");
  return (
    <thead>
      <tr>
        {COLUNAS.map((c) => {
          const ativa = ordem.chave === c;
          const ariaSort = ativa ? (ordem.direcao === "asc" ? "ascending" : "descending") : "none";
          return (
            <th key={c} aria-sort={ariaSort} className={`projects-c-${c}` + (COLUNAS_A_DIREITA.has(c) ? " is-right" : "")}>
              <button
                type="button"
                className={"projects-th" + (ativa ? " is-sorted" : "")}
                title={COLUNAS_DE_DATA[c] ? t(`projectList.colHint.${c}`) : undefined}
                onClick={() => onOrdenar(c)}
              >
                {COLUNAS_A_DIREITA.has(c) && <SetaDeOrdem ativa={ativa} direcao={ordem.direcao} antes />}
                {t(`projectList.col.${c}`)}
                {!COLUNAS_A_DIREITA.has(c) && <SetaDeOrdem ativa={ativa} direcao={ordem.direcao} />}
              </button>
            </th>
          );
        })}
        <th><span className="sr-only">{t("projectList.col.actions")}</span></th>
      </tr>
    </thead>
  );
}

/* ============== LARGURAS DAS COLUNAS ============== */

// Colunas de dados medidas (o Nome fica com o que sobra), a ordem em que
// saem quando falta espaço e o que não se mede.
const COLUNAS_MEDIDAS = COLUNAS.filter((c) => c !== "name");
const ORDEM_DE_SAIDA = ["method", "created", "size"];
const LARGURA_DAS_ACOES = 172;
const PISO_DO_NOME = 180;
const FOLGA = 12;
// Coluna de conteúdo de largura constante (barra + "8/8") não precisa de
// folga para variações do texto.
const FOLGA_POR_COLUNA = { step: 0 };
const LIMITES = [56, 260];

// Tabela invisível, em layout automático, com o cabeçalho (seta incluída)
// e o texto de todos os projetos numa linha só: a largura de cada coluna
// dela é a que a coluna real precisa. Fora da árvore de acessibilidade.
// O essencial do layout vai inline: sem ele (CSS ainda não aplicado), ela
// seria medida como tabela comum esticada, com colunas iguais e largas.
const ESTILO_DO_MEDIDOR = {
  position: "fixed", left: 0, top: 0, width: "auto", minWidth: 0,
  tableLayout: "auto", visibility: "hidden", pointerEvents: "none",
};
const Medidor = React.memo(function Medidor({ medidorRef, cabecalhos, linhas }) {
  return (
    <table ref={medidorRef} className="app-table projects-table projects-medidor" style={ESTILO_DO_MEDIDOR} aria-hidden="true">
      <thead>
        <tr>
          {COLUNAS_MEDIDAS.map((c) => (
            <th key={c} data-coluna={c}><span className="projects-th">{cabecalhos[c]} ↓</span></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {linhas.map((l, i) => (
          <tr key={i}>
            {COLUNAS_MEDIDAS.map((c) => (
              <td key={c} className={classeDaCelula(c)}>
                {c === "step" ? <ConteudoDaEtapa texto={l[c]} pct={100} /> : l[c]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
});

// Lê no medidor a largura de cada coluna, com folga e limites. Mede todos
// os projetos (não só a página nem só o filtro): ordenar, filtrar ou
// paginar não mexe nas colunas. Sem medida (jsdom), fica a do CSS.
function useLargurasMedidas(medidorRef, chave) {
  const [larguras, setLarguras] = useState(null);
  useLayoutEffect(() => {
    const medir = () => {
      const ths = medidorRef.current?.querySelectorAll("th[data-coluna]") || [];
      const novas = {};
      for (const th of ths) {
        if (!th.offsetWidth) return;
        const folga = FOLGA_POR_COLUNA[th.dataset.coluna] ?? FOLGA;
        novas[th.dataset.coluna] = Math.min(LIMITES[1], Math.max(LIMITES[0], Math.ceil(th.offsetWidth) + folga));
      }
      setLarguras((velhas) => (JSON.stringify(velhas) === JSON.stringify(novas) ? velhas : novas));
    };
    medir();
    document.fonts?.ready?.then(medir);
  }, [medidorRef, chave]);
  return larguras;
}

// Colunas que saem, na ``ORDEM_DE_SAIDA``, até a tabela caber no espaço
// do contêiner sem rolar; sem mais o que tirar, ela rola. Desconta o vão
// da barra de rolagem dos dois lados (``scrollbar-gutter: both-edges``).
function useColunasOcultas(wrapRef, larguras) {
  const [ocultas, setOcultas] = useState([]);
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || !larguras || typeof ResizeObserver === "undefined") return undefined;
    const ajustar = () => {
      const vao = Math.max(0, wrap.offsetWidth - wrap.clientWidth - 2);
      const disponivel = wrap.clientWidth - vao;
      let total = COLUNAS_MEDIDAS.reduce((s, c) => s + larguras[c], LARGURA_DAS_ACOES + PISO_DO_NOME);
      const fora = [];
      for (const c of ORDEM_DE_SAIDA) {
        if (total <= disponivel) break;
        fora.push(c);
        total -= larguras[c];
      }
      setOcultas((velhas) => (velhas.join() === fora.join() ? velhas : fora));
    };
    const observador = new ResizeObserver(ajustar);
    observador.observe(wrap);
    ajustar();
    return () => observador.disconnect();
  }, [wrapRef, larguras]);
  return ocultas;
}

// Liga medidor, larguras e colunas ocultas: devolve o que o ``<table>``,
// o ``<colgroup>`` e o ``Medidor`` precisam.
function useLayoutDaTabela(projects, t, agora, metodoTexto) {
  const medidorRef = useRef(null);
  const wrapRef = useRef(null);
  const locale = localeUi();
  const unicas = new Set(projects.map((p) => JSON.stringify(textosDaLinha(p, t, locale, agora, metodoTexto))));
  const cabecalhos = Object.fromEntries(COLUNAS_MEDIDAS.map((c) => [c, t(`projectList.col.${c}`)]));
  const chave = JSON.stringify({ linhas: [...unicas].map((s) => JSON.parse(s)), cabecalhos });
  const medidor = useMemo(() => JSON.parse(chave), [chave]);
  const larguras = useLargurasMedidas(medidorRef, chave);
  const ocultas = useColunasOcultas(wrapRef, larguras);
  const minimo = larguras
    ? COLUNAS_MEDIDAS.filter((c) => !ocultas.includes(c)).reduce((s, c) => s + larguras[c], LARGURA_DAS_ACOES + PISO_DO_NOME)
    : null;
  return { medidorRef, wrapRef, medidor, larguras, ocultas, minimo };
}

// Barra de abas e busca, acima dos chips.
function BarraDeFiltros({ contagens, showArchived, onAba, search, onSearch }) {
  const { t } = useTranslation("app");
  return (
    <div className="projects-toolbar">
      <div className="projects-tabs">
        <button type="button" className={"tab" + (!showArchived ? " active" : "")} onClick={() => onAba(false)}>
          {t("projectList.tabActive")}{contagens.ativos ? ` (${contagens.ativos})` : ""}
        </button>
        {contagens.arquivados > 0 && (
          <button type="button" className={"tab" + (showArchived ? " active" : "")} onClick={() => onAba(true)}>
            {t("projectList.tabArchived")} ({contagens.arquivados})
          </button>
        )}
      </div>
      <div className="projects-toolbar-right">
        <div className="search-field">
          <SearchIcon />
          <input
            type="search"
            data-find
            placeholder={t("projectList.searchPlaceholder")}
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={limparComEsc(search, () => onSearch(""))}
          />
        </div>
      </div>
    </div>
  );
}

// Estado da tela: aba, busca, filtros, ordenação e página. Trocar de aba
// volta a situação para "todos"; qualquer filtro novo volta à página 1.
function useFiltrosDaLista() {
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [situacao, setSituacao] = useState("all");
  const [ordem, setOrdem] = useState(lerOrdem);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_TABELA);
  useEffect(() => { setPage(0); }, [search, showArchived, situacao, ordem, pageSize]);
  const ordenar = (chave) => {
    const nova = ordem.chave === chave
      ? { chave, direcao: ordem.direcao === "asc" ? "desc" : "asc" }
      : { chave, direcao: COLUNAS_DE_TEXTO.has(chave) ? "asc" : "desc" };
    setOrdem(nova);
    gravarOrdem(nova);
  };
  const trocarAba = (arquivados) => { setShowArchived(arquivados); setSituacao("all"); };
  return {
    search, setSearch, showArchived, trocarAba, situacao, setSituacao,
    ordem, ordenar, page, setPage, pageSize, setPageSize,
  };
}

// Aplica busca e situação; devolve a filtrada, já ordenada, e a contagem
// de cada chip de situação (sobre a lista só com aba e busca).
function filtrarProjetos(projects, f, metodoTexto) {
  const termo = f.search.trim().toLowerCase();
  const base = projects
    .filter((p) => !!(p.backend || {}).archived === f.showArchived)
    .filter((p) => !termo || p.name.toLowerCase().includes(termo));
  const naSituacao = (p, s) => s === "all" || situacaoDo(p.backend || {}) === s;
  const visiveis = base
    .filter((p) => naSituacao(p, f.situacao))
    .sort(comparador(f.ordem, metodoTexto));
  const contarSituacao = (s) => base.filter((p) => naSituacao(p, s)).length;
  return { visiveis, contarSituacao, termo };
}

// A tela de projetos.
function ProjectsView({
  projects,
  onOpen,
  onCreate,
  onDelete,
  onRename,
  onDuplicate,
  onExport,
  onImport,
  onArchive,
  onUnarchive,
  onFreeSpace,
  opening,
  importing,
}) {
  const { t } = useTranslation("app");
  const f = useFiltrosDaLista();
  const agora = Date.now();
  const metodoTexto = (backend) => [
    backend.embedApproach && t(`projectList.approach.${backend.embedApproach}`, backend.embedApproach),
    backend.clusteringMethod && t(`projectList.clustering.${backend.clusteringMethod}`, backend.clusteringMethod),
  ].filter(Boolean).join(" · ");
  const { visiveis, contarSituacao, termo } = filtrarProjetos(projects, f, metodoTexto);
  const layout = useLayoutDaTabela(projects, t, agora, metodoTexto);
  const ativos = projects.filter((p) => !(p.backend || {}).archived).length;
  const contagens = { ativos, arquivados: projects.length - ativos };
  const pagina = visiveis.slice(f.page * f.pageSize, (f.page + 1) * f.pageSize);
  const handlers = { onOpen, onDelete, onRename, onDuplicate, onExport, onArchive, onUnarchive, onFreeSpace };
  const filtrando = termo || f.situacao !== "all";
  const vazio = filtrando
    ? (termo ? t("projectList.noneFoundForSearch", { query: f.search.trim() }) : t("projectList.noneForFilters"))
    : t("projectList.allArchived");

  return (
    <div className="projects-view">
      <div className="projects-header">
        <h1>{t("projectList.title")}</h1>
      </div>
      <div className="projects-main">
        <ProjectsActions projects={projects} onCreate={onCreate} onImport={onImport} importing={importing} />
        {projects.length === 0 ? (
          <div className="projects-empty">{t("projectList.emptyNoProjects")}</div>
        ) : (
          <>
            <BarraDeFiltros
              contagens={contagens}
              showArchived={f.showArchived}
              onAba={f.trocarAba}
              search={f.search}
              onSearch={f.setSearch}
            />
            <div className="projects-filters">
              <ChipsDeFiltro
                rotulo={t("projectList.situation.label")}
                opcoes={SITUACOES}
                valor={f.situacao}
                onChange={f.setSituacao}
                rotuloDe={(s) => t(`projectList.situation.${s}`)}
                contar={contarSituacao}
              />
            </div>
            <Medidor medidorRef={layout.medidorRef} cabecalhos={layout.medidor.cabecalhos} linhas={layout.medidor.linhas} />
            <div ref={layout.wrapRef} className="app-table-wrap projects-table-wrap">
              <table
                className={"app-table projects-table" + layout.ocultas.map((c) => ` sem-${c}`).join("")}
                style={layout.minimo ? { minWidth: layout.minimo } : undefined}
              >
                <colgroup>
                  {COLUNAS.map((c) => (
                    <col
                      key={c}
                      className={`projects-col-${c}`}
                      style={layout.larguras?.[c] ? { width: layout.larguras[c] } : undefined}
                    />
                  ))}
                  <col className="projects-col-actions" />
                </colgroup>
                <CabecalhoDaTabela ordem={f.ordem} onOrdenar={f.ordenar} />
                <tbody>
                  {pagina.map((p) => (
                    <LinhaDoProjeto
                      key={p.id}
                      p={p}
                      ordem={f.ordem}
                      agora={agora}
                      abrindo={opening === p.id}
                      metodoTexto={metodoTexto}
                      handlers={handlers}
                    />
                  ))}
                  {visiveis.length === 0 && (
                    <tr><td colSpan={COLUNAS.length + 1} className="projects-empty-row">{vazio}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pager
              total={visiveis.length}
              page={f.page}
              pageSize={f.pageSize}
              onPage={f.setPage}
              onPageSize={f.setPageSize}
              pageSizes={PAGE_SIZES_TABELA}
            />
          </>
        )}
      </div>
    </div>
  );
}

export { ProjectsView, situacaoDo };
