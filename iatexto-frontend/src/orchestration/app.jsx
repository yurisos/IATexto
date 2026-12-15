// app.jsx — shell: lista de projetos + wizard, ligados ao backend FastAPI.
//
// Ciclo de vida:
//   1. Mount: carrega os projetos em cache do localStorage para a UI
//      pintar instantaneamente, então dispara ``GET /api/jobs`` e
//      reconcilia.
//   2. Criar: ``POST /api/jobs`` primeiro, e só então comita localmente
//      se o backend aceitou.
//   3. Edições de state dentro do wizard: atualização local otimista +
//      um ``PATCH /api/jobs/{id}/state`` debounced (300ms) para o
//      backend ver a config mais recente quando o usuário clica Run.
//   4. Excluir: ``DELETE /api/jobs/{id}`` e então remove localmente.
//
// O wizard (``WizardView``) entrega a cada etapa o mesmo callback
// ``setState``, mais um objeto ``backend`` com o JobInfo ao vivo + a
// superfície da API, para as etapas poderem chamar
// ``backend.api.uploadCorpus(...)``, ``backend.api.runPipeline(...)``, etc.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

// Versão exibida no topbar — lida diretamente do ``package.json``. O Vite
// faz o import de JSON inline no build, então isso vira a string da versão
// atual sem custo de runtime.
import { version as APP_VERSION } from "../../package.json";
import api, { EVENTO_FALHA_NO_PROJETO } from "../api.js";
import { definirProjetoDeExport } from "../exports/arquivos.js";
import {
  DEFAULT_PROJECT_STATE,
  STEP_BACKEND_STAGE,
  STEP_DEFS,
  debounce,
  hydrateProjectState,
  jobInfoToProjectStub,
  limitesMinClusterSize,
  loadCachedProjects,
  reconcileProjects,
  saveCachedProjects,
} from "./state.jsx";
import { StepCorpus } from "../steps/step1_corpus.jsx";
import { StepLexical } from "../steps/step4_lexical.jsx";
import { StepPreproc } from "../steps/step3_preproc.jsx";
import { StepRefine } from "../steps/step7_refine.jsx";
import { StepResults } from "../steps/step8_results.jsx";
// Etapa 05 (Representação semântica) e Etapa 06 (Modelagem de tópicos).
import { StepEmbed } from "../steps/step5_embed.jsx";
import { StepTopics } from "../steps/step6_topics.jsx";
import { StepUnit } from "../steps/step2_unit.jsx";
import { DocsView, docIdForHelp } from "../docs.jsx";
import { HELP_EVENT, STEP_EVENT } from "../shortcuts.js";
import { ProjectLogModal, erroNaoVisto, marcarErroVisto } from "../project_log.jsx";
import { AvisoDeVersaoNova, SettingsModal, useAtualizacao, versaoParaAvisar } from "../app_settings.jsx";
import { RECOLHER, ReabrirColuna, SplitHandle, useRecolher, useSplit } from "../split.jsx";
import { mensagemDeErro } from "../i18n/errors.js";
import { idiomaEscolhido, setUiLanguage } from "../i18n/index.js";
import { LanguageSelector } from "../i18n/LanguageSelector.jsx";
import { useDialogs } from "../ui_dialogs.jsx";
import { StatusNote } from "./primitives.jsx";
import { ProjectsView } from "./projects_view.jsx";
import { BrandMark, EtapaDefasadaContext, RailNavButton, RailRunButton } from "./wizard_ui.jsx";
import { StepIcon } from "../StepIcons.jsx";
import { descarregarLayouts } from "../network/layout_store.js";

// Nome de projeto comparado como no backend (``chave_de_nome``): caixa e
// espaços repetidos não contam, "Projeto A" e "projeto  a" são o mesmo.
const chaveDeNome = (nome) => String(nome || "").trim().split(/\s+/).join(" ").toLowerCase();

function App() {
  const { t } = useTranslation("app");
  const dialogs = useDialogs();
  const [projects, setProjects] = useState(() => loadCachedProjects());
  const [activeId, setActiveId] = useState(null);
  // O app sempre abre na tela inicial (só a marca); a logo leva à lista.
  const [inicio, setInicio] = useState(true);
  // Documentação in-app (wiki). Abre por cima de qualquer view e
  // volta para onde o usuário estava — não mexe em activeId.
  const [docsOpen, setDocsOpen] = useState(false);
  const [docsTopic, setDocsTopic] = useState(null);
  // Registro do projeto aberto: ``null`` fechado; ``{focusTs}`` aberto,
  // rolado até o evento ``focusTs`` quando veio do "Ver detalhes" de um
  // erro. Vive aqui porque abre tanto do topo quanto do wizard.
  const [logAberto, setLogAberto] = useState(null);
  // Modal de Configurações do app (idioma, pasta de projetos, sobre).
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Só força re-render quando o erro é marcado como visto (localStorage).
  const [, setVistoVersao] = useState(0);
  const [bootError, setBootError] = useState(null);
  // Projeto cujo ``state`` está sendo buscado no backend, e se um import
  // está em curso — ambos só existem para o card mostrar que algo
  // acontece entre o clique e a troca de tela.
  const [opening, setOpening] = useState(null);
  const [importing, setImporting] = useState(false);

  // Busca a lista autoritativa de projetos uma vez no mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const jobs = await api.listJobs();
        if (cancelled) return;
        setProjects((prev) => {
          const merged = reconcileProjects(prev, jobs);
          saveCachedProjects(merged);
          return merged;
        });
      } catch (err) {
        if (!cancelled) {
          setBootError(t("app.backendUnavailable", { message: err.message }));
          // Mantém os projetos em cache visíveis — UX degradada é
          // melhor que tela em branco.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persiste toda mudança no cache local.
  useEffect(() => {
    saveCachedProjects(projects);
  }, [projects]);

  // Sair do projeto (pelo "IATexto", pela trilha ou por qualquer outro
  // caminho) grava já os layouts de rede pendentes. O ``setTimeout`` deixa
  // as redes desmontarem primeiro: é na desmontagem que elas guardam o
  // último desenho.
  useEffect(() => {
    if (!activeId) return undefined;
    return () => {
      setTimeout(() => descarregarLayouts(), 0);
    };
  }, [activeId]);

  // Fechar o app também grava. No Electron a janela espera a gravação
  // terminar; no navegador, ``keepalive`` deixa o envio sobreviver à página.
  useEffect(() => {
    const aoFecharPagina = () => descarregarLayouts({ keepalive: true });
    window.addEventListener("pagehide", aoFecharPagina);
    const soltarElectron = window.iatexto?.aoFechar?.(() => descarregarLayouts());
    return () => {
      window.removeEventListener("pagehide", aoFecharPagina);
      soltarElectron?.();
    };
  }, []);

  // No Electron, fechar a janela pede confirmação no modal do app (o main
  // espera a resposta). Cancelar é o foco inicial, como em toda ação
  // destrutiva.
  useEffect(
    () =>
      window.iatexto?.aoPedirFechar?.(() =>
        dialogs.confirm({
          title: t("closeApp.title"),
          message: t("closeApp.message"),
          okLabel: t("closeApp.confirm"),
          variant: "danger",
        }),
      ),
    [dialogs, t],
  );

  const activeProject = projects.find((p) => p.id === activeId) || null;

  // F1 abre a wiki na página da etapa em que o projeto está (ou na
  // subpágina que a tela aberta indicar, como a aba da Etapa 08); fora de
  // um projeto, na visão geral.
  const helpStep = activeProject ? (activeProject.currentStep || 0) : null;
  useEffect(() => {
    const onHelp = (e) => {
      e.preventDefault();
      setDocsTopic(helpStep == null ? null : docIdForHelp(helpStep));
      setDocsOpen(true);
    };
    window.addEventListener(HELP_EVENT, onHelp);
    return () => window.removeEventListener(HELP_EVENT, onHelp);
  }, [helpStep]);

  // Erro do diálogo de nome: vazio, ou já usado por outro projeto
  // (arquivados inclusive). O backend confere de novo e responde 409.
  const erroDeNome = (nome, exceto) => {
    if (!nome) return t("projectDialogs.nameRequired");
    const chave = chaveDeNome(nome);
    const usado = projects.some((p) => p.id !== exceto && chaveDeNome(p.name) === chave);
    return usado ? t("errors:projectNameTaken", { name: nome }) : null;
  };

  // Relê a lista do backend. Ela vem uma vez no mount; quando o backend
  // recusa um nome por já estar em uso, a tela está defasada (uma exclusão
  // que não apagou a pasta, outra janela) e o projeto escondido reaparece.
  const relerProjetos = async () => {
    try {
      const jobs = await api.listJobs();
      setProjects((prev) => reconcileProjects(prev, jobs));
    } catch {
      // Backend fora: a lista segue como está.
    }
  };

  const createProject = async () => {
    const base = t("projectDialogs.newTitle");
    let sugestao = base;
    for (let n = 2; erroDeNome(sugestao); n += 1) sugestao = `${base} ${n}`;
    const name = await dialogs.prompt({
      title: t("projectDialogs.newTitle"),
      label: t("projectDialogs.nameLabel"),
      defaultValue: sugestao,
      placeholder: t("projectDialogs.namePlaceholder"),
      okLabel: t("projectDialogs.createOk"),
      validate: (value) => erroDeNome(value),
    });
    if (name === null) return; // usuário cancelou
    try {
      const job = await api.createJob(name, DEFAULT_PROJECT_STATE());
      // Nasce hidratado: o state que o backend acabou de gravar é
      // exatamente o default que mandamos, então não há o que buscar.
      const stub = Object.assign(jobInfoToProjectStub(job), { stateHydrated: true });
      setProjects((prev) => [stub, ...prev]);
      setActiveId(stub.id);
      marcarAbertura(stub.id);
    } catch (err) {
      if (err.status === 409) relerProjetos();
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.createFailed"),
        message: err.message || String(err),
      });
    }
  };

  // Abre um projeto, garantindo antes que o ``state`` do wizard veio do
  // backend.
  //
  // A busca acontece ANTES de montar o wizard, e não dentro dele, por
  // causa do PATCH: as etapas reconciliam suas listas no mount e podem
  // disparar um ``setState`` já no primeiro render. Se isso rodasse
  // sobre os defaults, o PATCH gravaria os defaults por cima do
  // ``state.json`` bom e o backend invalidaria o pipeline inteiro —
  // exatamente o modo de falha que a hidratação existe para evitar.
  const openProject = async (id) => {
    marcarAbertura(id);
    const local = projects.find((p) => p.id === id);
    if (local && local.stateHydrated) {
      setActiveId(id);
      return;
    }
    setOpening(id);
    try {
      const remoto = await api.getJobState(id);
      setProjects((prev) => prev.map((p) => (p.id === id ? hydrateProjectState(p, remoto) : p)));
      setActiveId(id);
    } catch (err) {
      // Sem o state do backend, abrir seria pior do que não abrir: o
      // wizard mostraria uma configuração que não é a do projeto.
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.openFailedTitle"),
        message: t("projectDialogs.openFailedMessage", { message: err.message || String(err) }),
      });
    } finally {
      setOpening(null);
    }
  };

  // Grava a data "Aberto" sem segurar a abertura: se falhar, o projeto
  // abre do mesmo jeito e só a coluna da lista fica com a data antiga.
  const marcarAbertura = (id) => {
    api.markJobOpened(id)
      .then((job) => {
        const openedAt = jobInfoToProjectStub(job).backend.openedAt;
        setProjects((prev) => prev.map((p) => (
          p.id === id ? Object.assign({}, p, { backend: Object.assign({}, p.backend, { openedAt }) }) : p
        )));
      })
      .catch(() => {});
  };

  // Renomeia o projeto. Vai por ``PATCH /jobs/{id}``, que escreve só o
  // meta.json — renomear não pode custar invalidação de stage.
  const renameProject = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    const project = projects.find((p) => p.id === id);
    if (!project) return;
    const nome = await dialogs.prompt({
      title: t("projectDialogs.editTitle"),
      label: t("projectDialogs.editNameLabel"),
      defaultValue: project.name,
      okLabel: t("common:actions.save"),
      validate: (v) => erroDeNome(v, id),
    });
    if (nome === null) return;
    try {
      const job = await api.renameJob(id, nome);
      updateProject(id, { name: job.name });
    } catch (err) {
      if (err.status === 409) relerProjetos();
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.saveFailed"),
        message: err.message || String(err),
      });
    }
  };

  // Duplica o projeto — cópia completa da pasta sob um job_id novo, para
  // testar outro refino sem perder o resultado atual.
  const duplicateProject = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    try {
      const job = await api.duplicateJob(id);
      const stub = Object.assign(jobInfoToProjectStub(job), { stateHydrated: false });
      setProjects((prev) => [stub, ...prev]);
    } catch (err) {
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.duplicateFailed"),
        message: err.message || String(err),
      });
    }
  };

  // Põe de lado / traz de volta. Não toca em nada em disco — só sai (ou
  // volta a aparecer) na grade padrão da tela de projetos.
  const archiveProject = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    try {
      const job = await api.archiveJob(id);
      updateProject(id, { backend: jobInfoToProjectStub(job).backend });
    } catch (err) {
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.archiveFailed"),
        message: err.message || String(err),
      });
    }
  };

  const unarchiveProject = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    try {
      const job = await api.unarchiveJob(id);
      updateProject(id, { backend: jobInfoToProjectStub(job).backend });
    } catch (err) {
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.unarchiveFailed"),
        message: err.message || String(err),
      });
    }
  };

  // Apaga os artefatos do pipeline (mantém corpus + configuração) para
  // devolver o espaço em disco. O projeto continua reprocessável do
  // zero a qualquer momento — só os resultados já calculados somem.
  const freeSpaceProject = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    const project = projects.find((p) => p.id === id);
    const name = project ? project.name : t("projectDialogs.deleteFallbackName");
    const ok = await dialogs.confirm({
      title: t("projectDialogs.freeSpaceTitle"),
      message: t("projectDialogs.freeSpaceMessage", { name }),
      okLabel: t("projectDialogs.freeSpaceTitle"),
      cancelLabel: t("common:actions.cancel"),
      variant: "danger",
    });
    if (!ok) return;
    try {
      const job = await api.freeSpace(id);
      updateProject(id, { backend: jobInfoToProjectStub(job).backend });
    } catch (err) {
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.freeSpaceFailed"),
        message: err.message || String(err),
      });
    }
  };

  // Baixa o pacote leve do projeto — corpus, configuração, dicionário de
  // lemas, avaliações de coerência e o diário de refino.
  const exportProject = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    try {
      await api.downloadProjectZip(id);
    } catch (err) {
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.exportFailed"),
        message: err.message || String(err),
      });
    }
  };

  // Cria um projeto a partir de um pacote exportado em outra máquina.
  const importProject = async (file) => {
    if (!file) return;
    setImporting(true);
    try {
      const res = await api.importProject(file);
      const job = await api.getJob(res.job_id);
      const stub = jobInfoToProjectStub(job);
      setProjects((prev) => [stub, ...prev]);
      dialogs.toast({
        kind: "success",
        title: t("projectDialogs.importedTitle", { name: res.name }),
        message:
          t("projectDialogs.importedMessage") +
          (res.n_refine_entries
            ? " " + t("projectDialogs.importedReplay", { count: res.n_refine_entries })
            : ""),
      });
    } catch (err) {
      dialogs.toast({
        kind: "error",
        title: t("projectDialogs.importFailed"),
        message: err.message || String(err),
      });
    } finally {
      setImporting(false);
    }
  };

  // Uma resposta do backend calculada antes do "aberto" pode chegar depois
  // dele; a data de abertura nunca recua.
  const updateProject = useCallback((id, patch) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const novo = Object.assign({}, p, patch);
        if (patch.backend) {
          const aberto = Math.max(patch.backend.openedAt || 0, (p.backend || {}).openedAt || 0);
          novo.backend = Object.assign({}, patch.backend, { openedAt: aberto || null });
        }
        return novo;
      }),
    );
  }, []);

  // Atualiza o snapshot do backend de um único projeto (status/progresso/erro).
  const refreshProject = useCallback(async (id) => {
    try {
      const job = await api.getJob(id);
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          // job.name === job.job_id indica fallback de meta.json ausente;
          // preservamos o nome local em vez de sobrescrever com o UUID.
          const name = job.name !== job.job_id ? job.name : p.name;
          const novo = jobInfoToProjectStub(job).backend;
          const aberto = Math.max(novo.openedAt || 0, (p.backend || {}).openedAt || 0);
          return Object.assign({}, p, {
            name,
            backend: Object.assign({}, novo, { openedAt: aberto || null }),
          });
        }),
      );
      return job;
    } catch (err) {
      // 404 significa que o backend descartou a sessão — exibe isso.
      if (err.status === 404) {
        setProjects((prev) =>
          prev.map((p) =>
            p.id === id
              ? Object.assign({}, p, {
                  backend: Object.assign({}, p.backend || {}, {
                    status: "expired",
                    error: { message: t("app.sessionExpired") },
                  }),
                })
              : p,
          ),
        );
      }
      throw err;
    }
  }, [t]);

  // Espelha ``projects`` num ref para o polling abaixo ler o estado
  // mais recente sem precisar recriar o interval a cada render (o
  // efeito só depende de ``activeProject``).
  const projectsRef = useRef(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  // Enquanto o usuário está na grade (nenhum projeto aberto), qualquer
  // card cujo backend esteja ``running`` (execução disparada de outra
  // aba, ou deixada em andamento ao sair do wizard) fica com o
  // snapshot congelado no que era true no momento em que ele saiu —
  // nada aqui reconsulta a lista sozinho. Faz polling leve só dos
  // projetos em execução para o card acompanhar o progresso e o
  // status final (completo/erro) sem exigir reabrir o projeto.
  useEffect(() => {
    if (activeProject) return;
    const interval = setInterval(() => {
      const running = projectsRef.current.filter((p) => p.backend?.status === "running");
      running.forEach((p) => { refreshProject(p.id).catch(() => {}); });
    }, 3000);
    return () => clearInterval(interval);
  }, [activeProject, refreshProject]);

  // Uma ação do projeto que falhou (refino, exportação...) gravou erro no
  // Registro: relê o projeto para o ponto vermelho acender sem esperar
  // o próximo refresh.
  useEffect(() => {
    const aoFalhar = (e) => { refreshProject(e.detail.jobId).catch(() => {}); };
    window.addEventListener(EVENTO_FALHA_NO_PROJETO, aoFalhar);
    return () => window.removeEventListener(EVENTO_FALHA_NO_PROJETO, aoFalhar);
  }, [refreshProject]);

  const deleteProject = async (id, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    const project = projects.find((p) => p.id === id);
    const name = project ? project.name : t("projectDialogs.deleteFallbackName");
    const ok = await dialogs.confirm({
      title: t("projectDialogs.deleteTitle"),
      message: t("projectDialogs.deleteMessage", { name }),
      okLabel: t("common:actions.remove"),
      cancelLabel: t("common:actions.cancel"),
      variant: "danger",
    });
    if (!ok) return;
    try {
      await api.deleteJob(id);
    } catch (err) {
      // 404 significa que já sumiu; trata como sucesso e remove localmente.
      // Qualquer outra falha deixa o projeto na lista: a pasta segue em
      // disco, e escondê-lo só deixava o nome ocupado sem projeto à vista.
      if (err.status !== 404) {
        dialogs.toast({
          kind: "error",
          title: t("projectDialogs.deleteBackendFailed"),
          message: err.message || String(err),
        });
        return;
      }
    }
    setProjects((prev) => prev.filter((p) => p.id !== id));
  };

  const abrirRegistro = (focusTs = null) => {
    if (!activeProject) return;
    marcarErroVisto(activeProject);
    setVistoVersao((v) => v + 1);
    setLogAberto({ focusTs });
  };

  const voltarAosProjetos = () => { setInicio(false); setDocsOpen(false); setLogAberto(null); setActiveId(null); };
  const irAoInicio = () => { voltarAosProjetos(); setInicio(true); };

  return (
    <div className="app">
      <TopBar
        onHome={irAoInicio}
        onDocs={() => { setDocsTopic(null); setDocsOpen(true); }}
        onOpenSettings={() => setSettingsOpen("general")}
      />
      {bootError && (
        <StatusNote kind="error" style={{ padding: "8px 24px", border: "none", borderBottom: "1px solid var(--state-error-line)", borderRadius: 0 }}>
          ⚠ {bootError}
        </StatusNote>
      )}
      {docsOpen ? (
        <DocsView key={docsTopic ?? ""} initialTopic={docsTopic} onClose={() => setDocsOpen(false)} />
      ) : activeProject ? (
        <WizardView
          project={activeProject}
          onHome={voltarAosProjetos}
          onOpenLog={abrirRegistro}
          onUpdate={(patch) => updateProject(activeProject.id, patch)}
          onRefreshBackend={() => refreshProject(activeProject.id)}
        />
      ) : inicio ? (
        <>
          <HomeView
            onEnter={() => setInicio(false)}
            onOpenAbout={() => setSettingsOpen("about")}
            onOpenUpdates={() => setSettingsOpen("updates")}
          />
          {!settingsOpen && <AvisoDeVersaoNova onOpenUpdates={() => setSettingsOpen("updates")} />}
        </>
      ) : (
        <ProjectsView
          projects={projects}
          onOpen={openProject}
          onCreate={createProject}
          onDelete={deleteProject}
          onRename={renameProject}
          onDuplicate={duplicateProject}
          onExport={exportProject}
          onImport={importProject}
          onArchive={archiveProject}
          onUnarchive={unarchiveProject}
          onFreeSpace={freeSpaceProject}
          opening={opening}
          importing={importing}
        />
      )}
      {logAberto && activeProject && (
        <ProjectLogModal
          projectId={activeProject.id}
          projectName={activeProject.name}
          folderPath={activeProject.backend?.folderPath}
          focusTs={logAberto.focusTs}
          onClose={() => setLogAberto(null)}
        />
      )}
      {settingsOpen && <SettingsModal initialSection={settingsOpen} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

// Barra superior única do app: só o que é do app (marca, Documentação,
// Configurações). O contexto do projeto aberto mora nos flancos da
// faixa das etapas (``ProjectFlank``).
function TopBar({ onHome, onDocs, onOpenSettings }) {
  const { t } = useTranslation("app");
  return (
    <div className="topbar">
      <button className="brand" onClick={onHome} title={t("topbar.brandTitle", { version: APP_VERSION })}>
        <BrandMark />
        <span className="brand-name">IATexto</span>
      </button>
      <nav className="topbar-nav">
        <a onClick={onDocs} style={{ cursor: "pointer" }} title={`${t("common:terms.documentation")} · F1`}>{t("common:terms.documentation")}</a>
        <a onClick={onOpenSettings} style={{ cursor: "pointer" }}>{t("settings.open")}</a>
      </nav>
    </div>
  );
}

// Contexto do projeto aberto, no flanco esquerdo da faixa das etapas:
// seta de volta aos projetos (só ela navega; o nome não é clicável),
// nome truncado, pasta de saída, Registro e, só quando o backend falhou,
// o selo "Erro", que abre o Registro e some depois que o erro foi visto
// lá (sem erro pendente no Registro, fica). O Registro é um terminal com prompt:
// o relógio com seta confundia com o reexecutar do trilho.
function ProjectFlank({ project, onHome, onOpenLog }) {
  const { t } = useTranslation("app");
  const folderPath = project.backend?.folderPath;
  const backendError = project.backend?.error;
  const naoVisto = erroNaoVisto(project);
  const openFolder = useOpenFolder(folderPath);
  return (
    <div className="steps-flank">
      <button className="flank-btn flank-back" onClick={onHome} title={`${t("topbar.backToProjects")} · ${project.name}`} aria-label={t("topbar.backToProjects")}>
        <span aria-hidden="true">←</span>
        <span className="flank-project-name">{project.name}</span>
      </button>
      {folderPath && (
        <button className="flank-btn" title={t("topbar.outputFolderTitle", { path: folderPath })} aria-label={t("topbar.outputFolder")} onClick={openFolder}>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h2.764c.958 0 1.76.56 2.094 1.328L8 4H13.5A1.5 1.5 0 0 1 15 5.5v7A1.5 1.5 0 0 1 13.5 14h-11A1.5 1.5 0 0 1 1 12.5v-9z" />
          </svg>
        </button>
      )}
      <button
        className="flank-btn"
        onClick={() => onOpenLog()}
        title={naoVisto ? `${t("log.link")} · ${t("log.unseenError")}` : t("log.link")}
        aria-label={t("log.link")}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
          <path d="M4.5 6.25 6.75 8 4.5 9.75" />
          <path d="M8.5 10h3" />
        </svg>
        {naoVisto && <span className="log-alert-dot" />}
      </button>
      {backendError && (naoVisto || !project.backend?.pendingError) && (
        <button type="button" className="flank-sync" title={mensagemDeErro(backendError)} onClick={() => onOpenLog()}>
          <span className="dot" />
          {t("topbar.syncError")}
        </button>
      )}
    </div>
  );
}

// Abre a pasta de saída no Explorer (Electron) ou, no navegador, copia o
// caminho para a área de transferência.
function useOpenFolder(folderPath) {
  const { t } = useTranslation("app");
  const dialogs = useDialogs();
  return async () => {
    if (window.iatexto?.isElectron) {
      try {
        const err = await window.iatexto.openFolder(folderPath);
        if (err) {
          dialogs.toast({ kind: "error", title: t("topbar.openFolderFailed"), message: t("topbar.openFolderFailedMessage", { message: err, path: folderPath }) });
        }
      } catch (e) {
        dialogs.toast({ kind: "error", title: t("topbar.openFolderFailed"), message: e?.message ?? String(e) });
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(folderPath);
      dialogs.toast({ kind: "info", title: t("topbar.pathCopied"), message: folderPath });
    } catch {
      dialogs.toast({ kind: "info", title: t("topbar.outputFolder"), message: folderPath });
    }
  };
}

// Espera (ms) até a dica da logo aparecer: sem atividade na tela, ou com o
// ponteiro/foco parado na logo. Nunca é instantânea.
const HOME_DICA_MS = 2000;

// Tela inicial: só a marca, grande e centrada com o nome e a versão (o
// conjunto todo, para o equilíbrio visual). A logo é o botão que abre a
// lista de projetos; um balão avisa isso depois de ``HOME_DICA_MS`` sem
// atividade ou com o ponteiro/foco na logo. O "Saiba mais" abre
// Configurações › Sobre. O menu de idioma (forma compacta) fica sempre
// na linha da versão, entre ela e o "Saiba mais". Sem idioma escolhido ainda (primeira abertura), entrar
// na lista grava o idioma em uso como escolha.
// A marca é o
// ``BrandMark`` na versão com luz, a de abertura do app. Com versão nova
// (atualizador), um botão abaixo da linha da versão leva à aba
// Atualizações, onde ficam as notas e o download.
function HomeView({ onEnter, onOpenAbout, onOpenUpdates }) {
  const { t, i18n } = useTranslation("app");
  const novaVersao = versaoParaAvisar(useAtualizacao().estado);
  const [perguntarIdioma] = useState(() => !idiomaEscolhido());
  const [naLogo, setNaLogo] = useState(false);
  const [sobre, setSobre] = useState(false);
  const [ocioso, setOcioso] = useState(false);

  useEffect(() => {
    const avisar = window.iatexto?.avisarPronto;
    if (!avisar) return undefined;
    let cancelado = false;
    const fontes = document.fonts?.ready ?? Promise.resolve();
    fontes.catch(() => {}).then(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!cancelado) avisar();
      }));
    });
    return () => { cancelado = true; };
  }, []);

  useEffect(() => {
    if (!naLogo) return undefined;
    const timer = setTimeout(() => setSobre(true), HOME_DICA_MS);
    return () => { clearTimeout(timer); setSobre(false); };
  }, [naLogo]);

  useEffect(() => {
    let timer;
    const armar = () => {
      setOcioso(false);
      clearTimeout(timer);
      timer = setTimeout(() => setOcioso(true), HOME_DICA_MS);
    };
    const eventos = ["mousemove", "mousedown", "keydown", "wheel", "touchstart"];
    armar();
    eventos.forEach((e) => window.addEventListener(e, armar, { passive: true }));
    return () => {
      clearTimeout(timer);
      eventos.forEach((e) => window.removeEventListener(e, armar));
    };
  }, []);

  const entrar = () => {
    if (perguntarIdioma) setUiLanguage(i18n.resolvedLanguage || i18n.language);
    onEnter();
  };

  return (
    <main className="home-view">
      <div className="home-brand">
        <div className="home-logo-wrap">
          <button
            type="button"
            className="home-logo"
            onClick={entrar}
            onMouseEnter={() => setNaLogo(true)}
            onMouseLeave={() => setNaLogo(false)}
            onFocus={() => setNaLogo(true)}
            onBlur={() => setNaLogo(false)}
            aria-label={t("projectList.openList")}
          >
            <BrandMark size={340} luz />
          </button>
          <div className={"home-hint" + (sobre || ocioso ? " is-visible" : "")} aria-hidden="true">
            {t("projectList.openHint")}
          </div>
        </div>
        <div className="home-name"><span className="home-name-ia">IA</span>Texto</div>
        <div className="home-version">
          <span>IATexto {APP_VERSION}</span>
          <span aria-hidden="true">·</span>
          <LanguageSelector compacto />
          <span aria-hidden="true">·</span>
          <button type="button" className="home-more" onClick={onOpenAbout}>
            {t("projectList.learnMore")}
          </button>
        </div>
        {novaVersao && (
          <button type="button" className="home-more home-update" onClick={onOpenUpdates}>
            {t("projectList.updateAvailable")} · {novaVersao}
          </button>
        )}
      </div>
    </main>
  );
}

/* ============== WIZARD VIEW ============== */

// Faixa de reconstrução — só aparece em projeto que veio de um pacote.
//
// O pacote é leve de propósito: traz o corpus e a configuração, não os
// artefatos do pipeline (são eles que fazem um projeto pesar centenas de
// MB). Refazer as etapas é determinístico — a semente do state é a mesma
// que gerou o original —, mas é caro e pode exigir baixar o modelo de
// embeddings nesta máquina, então quem dispara é o usuário, não o mount.
//
// Depois que o run termina, a mesma faixa relata o replay do diário de
// refino: é o único ponto em que o usuário fica sabendo que as fusões,
// exclusões e rótulos da máquina de origem voltaram.
function RebuildBanner({ project, running, onRebuild }) {
  const { t } = useTranslation("app");
  const backend = project.backend || {};
  const replay = backend.refineReplay;
  if (!backend.needsRebuild && !replay) return null;

  if (!backend.needsRebuild) {
    if (!replay.total) return null;
    const falhou = !!replay.error;
    return (
      <StatusNote kind={falhou ? "warn" : "ok"} mono={false} style={{ margin: "12px 24px 0" }}>
        {falhou
          ? t("rebuild.partial", { applied: replay.applied, total: replay.total, error: mensagemDeErro(replay.error_detail ?? replay.error) })
          : t("rebuild.replayed", { applied: replay.applied, total: replay.total })}
      </StatusNote>
    );
  }

  return (
    <StatusNote kind="info" mono={false} style={{ margin: "12px 24px 0", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 420px", minWidth: 0, lineHeight: 1.55 }}>
        <b>{t("rebuild.pendingTitle")}</b>
        <div style={{ color: "var(--ink-2)" }}>
          {t("rebuild.pendingBody")}
        </div>
      </div>
      <button className="btn" onClick={onRebuild} disabled={running}>
        {running ? t("rebuild.rebuilding") : t("rebuild.rebuildBtn")}
      </button>
    </StatusNote>
  );
}
// Ordem dos stages do pipeline, para listar o que uma execução refaz.
const PIPELINE_STAGES = ["load", "segment", "preprocess", "vectorize", "embed", "model"];

// Chave do localStorage para o estado recolhido da SideAid.
// Preferência por usuário, com escopo no chrome do wizard — não por
// projeto.
const SIDE_COLLAPSED_LS_KEY = "iatexto.wizard.sideCollapsed";
// Largura da SideAid em px. Uma só para todas as etapas: é o mesmo painel
// de ajuda, e larguras diferentes por etapa fariam o conteúdo pular.
const SIDE_WIDTH = { initial: 320, min: 240, max: 560, step: 20 };

function WizardView({ project, onUpdate, onRefreshBackend, onHome, onOpenLog }) {
  const { t } = useTranslation("app");
  const dialogs = useDialogs();
  // SideAid recolhida (Etapas 01-07): pela alça além da metade do mínimo,
  // ou por →. Lembrada no localStorage; "Restaurar layout" reabre. A
  // Etapa 08 não tem SideAid (``panel--full``).
  const sideWidth = useSplit("side", SIDE_WIDTH);
  const {
    recolhida: sideCollapsed,
    setRecolhida: setSideCollapsed,
    alca: sideHandle,
  } = useRecolher(SIDE_COLLAPSED_LS_KEY, sideWidth);
  const panelRef = useRef(null);
  // O PATCH em si, sem debounce. Isolado porque as duas formas de gravar
  // (a debounced e o flush síncrono do ``syncState``) precisam propagar o
  // ``completedStages`` de volta: é ele que diz o que a gravação invalidou.
  //
  // A resposta só vale se o state enviado ainda é o último editado. Com o
  // load de um arquivo grande, um PATCH leva segundos; se o usuário editou
  // nesse meio-tempo, aplicar a resposta antiga punha na tela um status que
  // já não corresponde à configuração (na Etapa 01, uma coluna excluída
  // voltava como fonte de texto). O PATCH da edição mais nova traz o certo.
  const ultimoStateEditadoRef = useRef(null);
  const pushState = async (jobId, state) => {
    ultimoStateEditadoRef.current = state;
    const job = await api.updateJobState(jobId, state);
    if (ultimoStateEditadoRef.current === state) {
      onUpdate({ backend: jobInfoToProjectStub(job).backend });
    }
    return job;
  };

  // PATCH /state debounced — dispara 300ms após a última edição.
  const pushStateRef = useRef(pushState);
  pushStateRef.current = pushState;
  const patchStateRef = useRef(null);
  if (patchStateRef.current === null) {
    patchStateRef.current = debounce(async (jobId, state) => {
      try {
        await pushStateRef.current(jobId, state);
      } catch (err) {
        // Engole — o state local permanece, o backend vai re-sincronizar
        // na próxima ação explícita. Exibe só no Run.
        console.warn("PATCH /state failed:", err);
      }
    }, 300);
  }

  // Flush do PATCH debounced, para quem vai LER do backend um cálculo que
  // depende da configuração atual.
  //
  // Os endpoints de divergências e de lookup de lema releem
  // ``session.state``, não o state da tela. Sem este flush, ligar a
  // stemização e consultar em seguida devolvia a resposta da configuração
  // ANTERIOR — a tela ficava sempre um toggle atrás, e desligar a
  // stemização não trazia a contagem de volta.
  //
  // Chamadas concorrentes compartilham o mesmo PATCH em voo — a Etapa 03
  // dispara duas leituras (divergências e lookup) no mesmo toggle —, mas
  // só quando é o MESMO state: reaproveitar um PATCH de um toggle anterior
  // reintroduziria a defasagem que este flush existe para eliminar.
  const syncInFlightRef = useRef(null);
  const syncState = () => {
    const emVoo = syncInFlightRef.current;
    if (emVoo && emVoo.state === project.state) return emVoo.promessa;
    if (patchStateRef.current && patchStateRef.current.cancel) {
      patchStateRef.current.cancel();
    }
    const registro = { state: project.state };
    registro.promessa = pushState(project.id, project.state).finally(() => {
      if (syncInFlightRef.current === registro) syncInFlightRef.current = null;
    });
    syncInFlightRef.current = registro;
    return registro.promessa;
  };

  // ``setState`` é para edições reais de config (sliders, selects,
  // uploads de arquivo). Atualiza o state local E debounce um PATCH
  // /state para o backend, para o próximo /run ver a config fresca.
  const setState = (newState) => {
    ultimoStateEditadoRef.current = newState;
    onUpdate({ state: newState });
    patchStateRef.current(project.id, newState);
  };
  // ``setStateLocalOnly`` é para flags de UI internas ao wizard com as
  // quais o backend não se importa (principalmente o bookkeeping de
  // navegação ``completed`` por etapa). Disparar um PATCH aqui
  // invalidaria o ``completed_stages`` do backend e apagaria o modelo
  // recém-finalizado: os gráficos piscariam e sumiriam.
  const setStateLocalOnly = (newState) => {
    onUpdate({ state: newState });
  };
  const setStep = (i) => onUpdate({ currentStep: i });

  // Faz clamp do índice de etapa persistido para o tamanho atual de
  // STEP_DEFS, para que projetos salvos sob um layout de wizard mais
  // antigo (ex.: antes da fusão Corpus + Metadados que reduziu a
  // contagem de etapas de 8 para 7) não quebrem com
  // ``STEP_DEFS[7].id is undefined``.
  const current = Math.min(
    Math.max(project.currentStep || 0, 0),
    STEP_DEFS.length - 1,
  );
  const step = STEP_DEFS[current];

  // Rastreia qualquer execução de backend em andamento iniciada pelo
  // wizard (disparo ao avançar da Etapa 04, ou auto-disparo no mount da
  // Etapa 05). O rodapé e as etapas individuais consultam isto para a
  // UI ficar consistente.
  const [pipelineRunning, setPipelineRunning] = useState(null); // null | "vectorize" | "all" | ...
  const [pipelineError, setPipelineError] = useState(null);
  // Guarda para que chamadas concorrentes de ensureStage (ex.: mount da
  // etapa + avançar) não disparem o pipeline duas vezes.
  const ensuringRef = useRef(false);

  const markComplete = () => {
    const newState = Object.assign({}, project.state);
    newState[step.id] = Object.assign({}, newState[step.id], { completed: true });
    setStateLocalOnly(newState);
  };

  // Espera o backend sair do estado ``running``, fazendo polling a cada
  // 1.5s. Retorna o snapshot final do job quando o status muda para
  // qualquer coisa diferente de ``running`` (ok, error, etc.).
  // Sem timeout: etapas pesadas (embedding, modelagem) podem levar muito
  // tempo; o usuário cancela fechando a janela se necessário.
  const pollUntilDone = async () => {
    for (;;) {
      const job = await onRefreshBackend();
      if (!job || job.status !== "running") return job;
      await new Promise((r) => setTimeout(r, 1500));
    }
  };

  // Toast da falha de etapa com atalho para o Registro, aberto já no erro.
  // Hoje a mensagem da etapa só aparecia no tooltip do botão de executar.
  const avisarFalhaDeEtapa = (msg, focusTs) => {
    dialogs.toast({
      kind: "error",
      title: t("log.stageFailedTitle"),
      message: msg,
      action: { label: t("log.seeDetails"), onClick: () => onOpenLog(focusTs) },
    });
  };

  // Público para os componentes de etapa via ``backend.ensureStage`` —
  // dispara o target de pipeline solicitado se ele ainda não rodou,
  // caso contrário é no-op. Idempotente e seguro para concorrência (uma
  // segunda chamada enquanto uma está em andamento apenas aguarda a
  // execução em andamento).
  // ``force`` permite re-executar um stage já em completedStages.
  // Sem force: no-op idempotente se já completo (uso original — auto-fire
  // ao avançar entre steps). Com force: backend invalida target +
  // downstream e roda novamente (o ↻ do trilho direito).
  const ensureStage = async (target, { force = false } = {}) => {
    setPipelineError(null);
    const completed =
      (project.backend && project.backend.completedStages) || [];
    if (!force && completed.indexOf(target) >= 0) return;
    if (ensuringRef.current) {
      // Espera a chamada em execução terminar, e então retorna.
      while (ensuringRef.current) {
        await new Promise((r) => setTimeout(r, 250));
      }
      return;
    }
    ensuringRef.current = true;
    setPipelineRunning(target);
    try {
      // Faz flush do PATCH debounced para o backend ver a config final
      // antes de o /run começar.
      await syncState();
      await api.runPipeline(project.id, target, { force });
      const job = await pollUntilDone();
      // pollUntilDone só espera sair de ``running`` — um run que terminou
      // em ``error`` (ex.: clusterização degenerada por min_cluster_size
      // alto demais) voltava aqui silencioso, sem setar pipelineError, e
      // o usuário via "rodei e não mudou nada". Trata erro do backend
      // como falha: mostra a mensagem em destaque e relança.
      if (job && job.status === "error") {
        const msg = job.error ? mensagemDeErro(job.error) : t("wizard.stageFailed");
        setPipelineError(msg);
        avisarFalhaDeEtapa(msg, job.pending_error?.ts);
        throw new Error(msg);
      }
    } catch (err) {
      setPipelineError(err.message || String(err));
      throw err;
    } finally {
      setPipelineRunning(null);
      ensuringRef.current = false;
    }
  };

  // Interrompe o run em curso, de qualquer etapa. O ``ensureStage`` que o
  // disparou segue no polling e termina sem erro quando o backend para.
  const cancelRun = async () => {
    try {
      await api.cancelRun(project.id);
      await onRefreshBackend();
    } catch (err) {
      dialogs.toast({ kind: "error", message: err.message || String(err) });
    }
  };

  // Auto-executa a etapa de estatísticas lexicais na PRIMEIRA visita,
  // evitando o clique extra no botão "Executar etapa". Nunca numa
  // revisita nem com etapas defasadas: aí quem decide rodar é o usuário,
  // pelo botão de executar da etapa.
  useEffect(() => {
    if (step.id !== "lexical") return;
    if (!project.backend) return;
    if (project.state.lexical && project.state.lexical.completed) return;
    if ((project.backend.staleStages || []).length > 0) return;
    const completed = project.backend.completedStages || [];
    if (completed.indexOf("vectorize") >= 0) return;
    ensureStage("vectorize");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  // ``minClusterSize`` começa em 1% dos documentos assim que o vectorize
  // os conta, em qualquer etapa. Só enquanto o usuário não mexeu no slider
  // (``minClusterSizeAuto``) e o modelo nunca rodou: depois disso, mudar o
  // valor sozinho defasaria um modelo que o usuário já viu.
  const nDocsAtual = project.backend && project.backend.nDocs;
  const minClusterSizeAuto = !!(project.state.topics && project.state.topics.minClusterSizeAuto);
  useEffect(() => {
    if (!minClusterSizeAuto || !nDocsAtual) return;
    const b = project.backend || {};
    if ((b.completedStages || []).includes("model") || (b.staleStages || []).includes("model")) return;
    const { inicial } = limitesMinClusterSize(nDocsAtual);
    const topicos = project.state.topics;
    if (topicos.minClusterSize === inicial) return;
    const minSamples = Math.min(topicos.minSamples, Math.max(3, inicial));
    setState({ ...project.state, topics: { ...topicos, minClusterSize: inicial, minSamples } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nDocsAtual, minClusterSizeAuto]);

  // Projeto aberto para os exports: o nome entra nos arquivos gerados no
  // front e o caminho do corpus (Etapa 01, Electron) é a pasta em que o
  // "Salvar como" abre. Sair do projeto limpa os dois.
  const caminhoDoCorpus = project.state.corpus?.files?.[0]?.path || null;
  useEffect(() => {
    definirProjetoDeExport({ nome: project.name, caminhoDoCorpus });
  }, [project.name, caminhoDoCorpus]);
  useEffect(() => () => definirProjetoDeExport({}), []);

  const STEP_REQUIRED_STAGE = {
    unit: "segment",
    preproc: "preprocess",
    lexical: "vectorize",
    embed: "embed",
    topics: "model",
  };

  // Nome de cada stage como o usuário o lê no botão de execução
  // ("Executar pré-processamento"). Estava espalhado como prop ``label``
  // em cada etapa, o que deixava o mesmo stage com nomes diferentes.
  // Resolvido via ``t`` dentro do render para re-traduzir na troca de
  // idioma (nunca em constante de módulo).
  const STAGE_LABEL = {
    segment: t("wizard.stageLabels.segment"),
    preprocess: t("wizard.stageLabels.preprocess"),
    vectorize: t("wizard.stageLabels.vectorize"),
    embed: t("wizard.stageLabels.embed"),
    model: t("wizard.stageLabels.model"),
  };

  // Avançar só avança. Executar o stage é a ação separada do trilho
  // direito — o antigo "Executar e continuar" fazia as duas coisas num
  // clique e levava o usuário para a etapa seguinte sem que ele visse o
  // resultado da que acabara de rodar, que é justamente onde as decisões
  // desta ferramenta são tomadas.
  const next = () => {
    markComplete();
    if (current < STEP_DEFS.length - 1) setStep(current + 1);
  };
  const prev = () => { if (current > 0) setStep(current - 1); };

  // ``STEP_BACKEND_STAGE`` (de state.jsx) mapeia cada step de UI para o
  // stage do backend que o "desbloqueia" para navegação. Permite ir
  // direto a Resultados em projetos reabertos mesmo quando o
  // localStorage foi limpo — basta o backend confirmar que o stage
  // correspondente rodou com sucesso. É o mesmo mapa que o
  // ``computeProgress`` da lista de projetos usa, para que a trilha daqui e a barra
  // de progresso de lá não possam divergir.
  const backendDone = new Set((project.backend && project.backend.completedStages) || []);
  const staleStagesAtuais = (project.backend && project.backend.staleStages) || [];
  const furthestReachable = (() => {
    for (let i = 0; i < STEP_DEFS.length; i++) {
      const stepId = STEP_DEFS[i].id;
      const localDone = project.state[stepId] && project.state[stepId].completed;
      const stage = STEP_BACKEND_STAGE[stepId];
      const backendStageDone = backendDone.has(stage) || staleStagesAtuais.includes(stage);
      if (!localDone && !backendStageDone) return i;
    }
    return STEP_DEFS.length - 1;
  })();
  const unlocked = (i) => i <= Math.max(furthestReachable, current);

  // Ctrl+← / Ctrl+→ (``STEP_EVENT``): vai à etapa vizinha, se liberada.
  // Nas pontas e diante de etapa bloqueada não faz nada.
  const passoDeEtapa = useRef(null);
  passoDeEtapa.current = (dir) => {
    const alvo = current + dir;
    if (alvo < 0 || alvo >= STEP_DEFS.length || !unlocked(alvo)) return false;
    setStep(alvo);
    return true;
  };
  useEffect(() => {
    const onStep = (e) => { if (passoDeEtapa.current(e.detail)) e.preventDefault(); };
    window.addEventListener(STEP_EVENT, onStep);
    return () => window.removeEventListener(STEP_EVENT, onStep);
  }, []);

  // Etapa desatualizada: o stage que ela exibe já rodou, mas os
  // parâmetros mudaram depois — ``staleStages`` do backend, ou, em projeto
  // anterior à invalidação adiada, o flag local ``completed`` de uma etapa
  // cujo stage foi apagado. Nada roda sozinho ao chegar nela: dá para
  // navegar entre etapas desatualizadas ajustando parâmetros, e o botão de
  // executar da etapa refaz, de uma vez, tudo que falta até ela. O card
  // marcado e a tela sem resultados já sinalizam a defasagem; o tooltip
  // do botão lista o que será refeito.
  const staleSet = new Set(staleStagesAtuais);
  const etapaJaExecutada = (stepId) => {
    const stage = STEP_BACKEND_STAGE[stepId];
    if (!stage) return false;
    if (backendDone.has(stage) || staleSet.has(stage)) return true;
    return !!(project.state[stepId] && project.state[stepId].completed);
  };
  const stageDaEtapa = STEP_BACKEND_STAGE[step.id];
  const etapaDesatualizada =
    !!stageDaEtapa && stageDaEtapa !== "load" &&
    !backendDone.has(stageDaEtapa) && etapaJaExecutada(step.id);
  const stagesARefazer = etapaDesatualizada
    ? PIPELINE_STAGES.slice(0, PIPELINE_STAGES.indexOf(stageDaEtapa) + 1)
        .filter((s) => !backendDone.has(s) && STAGE_LABEL[s])
    : [];

  const canAdvance = (() => {
    if (step.id === "corpus") {
      return (
        project.state.corpus.files.length > 0 ||
        (project.backend && project.backend.hasCorpus)
      );
    }
    // Na primeira passada, cada etapa com stage só libera o avançar
    // depois que o stage correspondente rodou; até lá a seta dupla
    // executa e avança. Etapa já executada e hoje desatualizada avança
    // sem executar: o usuário ajusta as etapas seguintes e executa só na
    // que quiser ver.
    const requiredStage = STEP_REQUIRED_STAGE[step.id];
    if (requiredStage) {
      return backendDone.has(requiredStage) || etapaJaExecutada(step.id);
    }
    // Etapas sem stage (refine, results) não têm gate.
    return true;
  })();

  const backend = {
    api,
    project,
    refresh: onRefreshBackend,
    // As etapas chamam isto quando precisam que um stage específico do
    // pipeline esteja concluído antes de poderem renderizar dados (ex.:
    // StepLexical precisa de ``vectorize``). Idempotente + seguro para
    // concorrência.
    ensureStage,
    // Flush do PATCH /state debounced. Obrigatório antes de qualquer GET
    // cujo resultado dependa da configuração da tela (divergências,
    // lookup de token) — ver ``syncState``.
    syncState,
    pipelineRunning,
    cancelRun,
  };

  return (
    <div className="wizard-view">
      <RebuildBanner
        project={project}
        running={!!pipelineRunning}
        onRebuild={() => ensureStage("model").catch(() => {})}
      />
      <div className="wizard-sticky" style={{ "--steps-n": STEP_DEFS.length }}>
      <ProjectFlank project={project} onHome={onHome} onOpenLog={onOpenLog} />

      <div className="steps-row">
        {STEP_DEFS.map((s, i) => {
          const localDone = project.state[s.id] && project.state[s.id].completed;
          const backendStage = STEP_BACKEND_STAGE[s.id];
          const backendDoneForStep = !!(backendStage && backendDone.has(backendStage));
          const done = !!localDone || backendDoneForStep;
          const stale = !!(
            (localDone || staleSet.has(backendStage)) && backendStage && !backendDoneForStep
          );
          const locked = !unlocked(i);
          return (
            <div
              key={s.id}
              className={"step-card" + (current === i ? " active" : "") + (done ? " complete" : "") + (stale ? " stale" : "") + (locked ? " locked" : "")}
              onClick={() => { if (!locked) setStep(i); }}
              title={`${i + 1}. ${t(s.labelKey)}${locked ? t("wizard.lockedSuffix") : ""}`}
              aria-label={t(s.labelKey)}
            >
              <div className="num">
                <StepIcon id={s.id} size={31} />
              </div>
              {stale && <span className="stale-mark">⚠</span>}
              {done && !stale && <span className="check">✓</span>}
            </div>
          );
        })}
      </div>
      </div>{/* wizard-sticky */}

      <div className="wizard-stage">

      <div className="wizard-rail wizard-rail--left">
        <RailNavButton
          dir="left"
          onClick={prev}
          disabled={current === 0 || !!pipelineRunning}
          title={current === 0 ? t("wizard.firstStep") : t("wizard.backTo", { step: t(STEP_DEFS[current - 1].labelKey) })}
        />
      </div>

      <div className="wizard-body">
        {(() => {
          // Etapa 08 (Resultados) não tem SideAid — usa panel--full. Outras etapas
          // (01 a 07) podem ter o SideAid recolhido via o botão flutuante
          // na divisória.
          const isResults = step.id === "results";
          // Congela a área de configuração enquanto um stage roda — mexer
          // nos controles deixaria a config dessincronizada do que está
          // sendo processado. A SideAid e os trilhos laterais ficam
          // livres. ``pipelineRunning`` cobre o disparo via RailRunButton;
          // o status do backend cobre execuções em andamento ao reabrir.
          const isProcessing =
            !!pipelineRunning ||
            (project.backend && project.backend.status === "running");
          const panelClass =
            "panel" +
            (isResults ? " panel--full" : (sideCollapsed ? " panel--side-collapsed" : "")) +
            (isProcessing ? " panel--processing" : "");
          // A alça segue na borda direita com a SideAid recolhida: arrastá-la
          // para a esquerda reabre o painel, como o botão.
          const sideToValue = (x, width) =>
            width - x < SIDE_WIDTH.min / 2 ? RECOLHER : width - x;
          return (
            <div
              ref={panelRef}
              className={panelClass}
              style={isResults ? undefined : { "--side-w": (sideCollapsed ? 0 : sideWidth.value) + "px" }}
            >
              {!isResults && (
                <SplitHandle
                  split={sideHandle}
                  containerRef={panelRef}
                  toValue={sideToValue}
                  reverse
                  className="split-handle--side"
                  title={t(sideCollapsed ? "split.handleReabrir" : "split.handleRecolher")}
                />
              )}
              {!isResults && sideCollapsed && (
                <ReabrirColuna
                  lado="direita"
                  className="panel-side-toggle"
                  label={t("wizard.showSide")}
                  onClick={() => setSideCollapsed(false)}
                />
              )}
              <EtapaDefasadaContext.Provider value={etapaDesatualizada}>
              {step.id === "corpus" && <StepCorpus state={project.state} setState={setState} backend={backend} />}
              {step.id === "unit" && <StepUnit state={project.state} setState={setState} backend={backend} />}
              {step.id === "preproc" && <StepPreproc state={project.state} setState={setState} backend={backend} />}
              {step.id === "lexical" && <StepLexical state={project.state} setState={setState} backend={backend} sideCollapsed={sideCollapsed} />}
              {step.id === "embed" && <StepEmbed state={project.state} setState={setState} backend={backend} />}
              {step.id === "topics" && <StepTopics state={project.state} setState={setState} backend={backend} />}
              {/* Refinamento usa ``setStateLocalOnly``: ``state.refine`` é
                  memória de UI (slider de outliers, critério de fusão,
                  rótulos em digitação) — é removido antes do PATCH /state
                  de qualquer forma. Usar o ``setState`` que dispara PATCH
                  fazia um clique no critério de fusão potencialmente
                  invalidar o modelo e derrubar a tela para "Aguardando
                  modelagem". Local-only elimina o PATCH (e o risco). */}
              {step.id === "refine" && <StepRefine state={project.state} setState={setStateLocalOnly} backend={backend} />}
              {/* Resultados fica sempre montado (oculto via CSS quando não é a
                  etapa ativa) em vez de condicional como as demais etapas:
                  desmontar/remontar destrói o estado interno das redes
                  (vis.js, configs já aplicadas, posição/zoom), obrigando o
                  usuário a reconfigurar e reexecutar a cada troca de etapa. */}
              <div style={{ display: isResults ? undefined : "none" }}>
                <StepResults state={project.state} setState={setState} backend={backend} isActive={isResults} />
              </div>
              </EtapaDefasadaContext.Provider>
            </div>
          );
        })()}

        {pipelineError && (
          <StatusNote kind="error" style={{ margin: "8px 0" }}>
            ⚠ {pipelineError}
          </StatusNote>
        )}
      </div>

      {/* Trilho direito: avançar centralizado na altura do painel e, no
          pé, a ação de executar a etapa — ou o menu Exportar na Etapa 08,
          que não tem stage e deixa esse slot livre. */}
      <div className="wizard-rail wizard-rail--right">
        {current < STEP_DEFS.length - 1 && (() => {
            const requiredStage = STEP_REQUIRED_STAGE[step.id];
            // canAdvance, para etapas com stage, já reflete se o stage está
            // em completedStages. Quando ainda não está, a própria seta
            // dupla executa o stage primeiro — não há dois controles
            // concorrendo pela mesma ação.
            const needsExecution = !!requiredStage && !canAdvance;
            const corpusBlocked = step.id === "corpus" && !canAdvance;
            const proxima = t(STEP_DEFS[current + 1].labelKey);
            const tooltip = corpusBlocked
              ? t("wizard.corpusRequired")
              : needsExecution
              ? t("wizard.runAndAdvance", { stage: STAGE_LABEL[requiredStage], step: proxima })
              : t("wizard.continueTo", { step: proxima });
            const handleClick = async () => {
              if (needsExecution) {
                try {
                  await backend.ensureStage(requiredStage, { force: false });
                  next();
                } catch (err) {
                  console.error("Erro ao executar stage:", err);
                }
              } else {
                next();
              }
            };
            return (
              <RailNavButton
                dir="right"
                double={needsExecution}
                onClick={handleClick}
                disabled={corpusBlocked || !!pipelineRunning}
                title={tooltip}
              />
            );
          })()}
        {(() => {
          const requiredStage = STEP_REQUIRED_STAGE[step.id];
          if (!requiredStage) return null;
          return (
            <RailRunButton
              stageId={requiredStage}
              backend={backend}
              label={STAGE_LABEL[requiredStage]}
              refaz={stagesARefazer.map((s) => STAGE_LABEL[s].toLowerCase())}
            />
          );
        })()}
      </div>

      </div>{/* wizard-stage */}
    </div>
  );
}

export default App;
