// electron/preload.cjs — roda em contexto isolado ANTES do JS do
// renderer, tem acesso a um subconjunto limitado do Node + a API
// ``contextBridge``.
//
// O app React fala com o backend por HTTP. A ponte IPC expõe só o que
// depende do sistema (abrir pastas, preferências, GPU, atualização): o
// renderer não pode abrir arquivos nem rodar subprocessos diretamente.

"use strict";

const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("iatexto", {
  // Marcador que o app React pode farejar para saber que está rodando
  // dentro do Electron e não em uma aba de navegador comum. Útil para
  // esconder recursos só-de-navegador (ex.: o banner "Sobre a
  // persistência") e mostrar os só-de-desktop (Quit, About → comandos
  // de menu).
  isElectron: true,
  platform: process.platform,

  // Abre a pasta local do projeto (botão ao lado do nome do projeto).
  //
  // Em Electron 14+ (contextIsolation true por default), o módulo
  // ``shell`` importado direto no preload pode silenciosamente
  // falhar dependendo da política de sandbox. O caminho canônico
  // é IPC: renderer chama via ``window.iatexto.openFolder(path)``,
  // que dispara ``ipcRenderer.invoke``; o handler no main faz
  // ``shell.openPath`` e devolve a string de erro (vazia em
  // sucesso). O caller deve checar ``isElectron`` antes de mostrar
  // o botão.
  openFolder: (path) => ipcRenderer.invoke("iatexto:open-folder", path),

  // Pasta do ``backend.log`` geral (botão "Log do app" do Registro).
  openLogsFolder: () => ipcRenderer.invoke("iatexto:open-logs-folder"),

  // Idioma da UI para o processo principal (splash, diálogos, erros).
  setUiLanguage: (lang) => ipcRenderer.invoke("iatexto:set-ui-lang", lang),

  // Escala da interface (zoom da janela). ``getUiZoom`` devolve
  // ``{zoom, steps}``; ``onUiZoom`` avisa toda troca, inclusive pelos
  // atalhos de teclado, e devolve a função que desliga o aviso.
  getUiZoom: () => ipcRenderer.invoke("iatexto:get-ui-zoom"),
  setUiZoom: (zoom) => ipcRenderer.invoke("iatexto:set-ui-zoom", zoom),
  onUiZoom: (callback) => {
    const listener = (_event, zoom) => callback(zoom);
    ipcRenderer.on("iatexto:ui-zoom", listener);
    return () => ipcRenderer.removeListener("iatexto:ui-zoom", listener);
  },

  // Caminho no disco de um arquivo escolhido no seletor ou arrastado
  // (``null`` se não houver), e a releitura desse arquivo para o botão de
  // recarregar da Etapa 01. ``readCorpusFile`` devolve ``{name, data}`` ou
  // ``{error}``; o main só lê as extensões aceitas como corpus.
  filePath: (file) => {
    try {
      return webUtils.getPathForFile(file) || null;
    } catch {
      return null;
    }
  },
  readCorpusFile: (filePath) => ipcRenderer.invoke("iatexto:read-corpus-file", filePath),

  // Arquivo do corpus do projeto aberto (``null`` sem projeto ou sem
  // caminho conhecido): a janela "Salvar como" dos exports abre na pasta
  // dele.
  setExportSource: (filePath) => ipcRenderer.invoke("iatexto:set-export-source", filePath),

  // Export salvo: ``onDownloadSaved``
  // recebe ``{caminho, nome}`` a cada download concluído e devolve a função
  // que desliga o aviso; ``openSaved`` abre o arquivo no programa padrão e
  // ``showSaved`` o mostra selecionado na pasta. As duas devolvem "" em
  // sucesso ou a mensagem de erro, e só valem para arquivos salvos nesta
  // sessão.
  onDownloadSaved: (callback) => {
    const listener = (_event, salvo) => callback(salvo);
    ipcRenderer.on("iatexto:download-concluido", listener);
    return () => ipcRenderer.removeListener("iatexto:download-concluido", listener);
  },
  openSaved: (caminho) => ipcRenderer.invoke("iatexto:open-saved", caminho),
  showSaved: (caminho) => ipcRenderer.invoke("iatexto:show-saved", caminho),

  // Pré-carregar o UMAP ao abrir o app (Configurações · Processamento).
  // Fica no app-config.json e vale na próxima abertura. As duas devolvem
  // ``{enabled, running}``: a escolha gravada e a do backend em execução.
  getUmapWarmup: () => ipcRenderer.invoke("iatexto:get-umap-warmup"),
  setUmapWarmup: (ligado) => ipcRenderer.invoke("iatexto:set-umap-warmup", ligado),

  // GPU (Configurações · Processamento), ver ``electron/gpu.cjs``.
  // ``onGpuProgress`` recebe o estado leve durante a instalação e devolve
  // a função que cancela a inscrição.
  getGpuState: (opcoes) => ipcRenderer.invoke("iatexto:get-gpu-state", opcoes),
  installGpu: () => ipcRenderer.invoke("iatexto:gpu-install"),
  cancelGpuInstall: () => ipcRenderer.invoke("iatexto:gpu-cancel"),
  removeGpu: () => ipcRenderer.invoke("iatexto:gpu-remove"),
  setGpuActive: (ligada) => ipcRenderer.invoke("iatexto:gpu-set-active", ligada),
  onGpuProgress: (cb) => {
    const handler = (_event, estado) => cb(estado);
    ipcRenderer.on("iatexto:gpu-progress", handler);
    return () => ipcRenderer.removeListener("iatexto:gpu-progress", handler);
  },

  // Atualizador (Configurações · Sobre e aviso de versão nova), ver
  // ``electron/atualizador.cjs``. ``onUpdateProgress`` recebe o estado a
  // cada mudança e devolve a função que cancela a inscrição.
  getUpdateState: () => ipcRenderer.invoke("iatexto:get-update-state"),
  checkUpdate: () => ipcRenderer.invoke("iatexto:update-check"),
  downloadUpdate: () => ipcRenderer.invoke("iatexto:update-download"),
  cancelUpdate: () => ipcRenderer.invoke("iatexto:update-cancel"),
  installUpdate: () => ipcRenderer.invoke("iatexto:update-install"),
  revertUpdate: () => ipcRenderer.invoke("iatexto:update-revert"),
  setUpdateAuto: (ligada) => ipcRenderer.invoke("iatexto:update-set-auto", ligada),
  onUpdateProgress: (cb) => {
    const handler = (_event, estado) => cb(estado);
    ipcRenderer.on("iatexto:update-progress", handler);
    return () => ipcRenderer.removeListener("iatexto:update-progress", handler);
  },

  // Pasta de projetos (workspace) fora da pasta extraída — a escolha
  // fica no app-config.json (``userdata/`` no portátil); os projetos
  // nela continuam lá ao trocar de versão. ``choose``/``reset`` reiniciam o backend em quente;
  // o caller deve recarregar a lista de projetos depois.
  getWorkspaceInfo: () => ipcRenderer.invoke("iatexto:get-workspace-info"),
  chooseWorkspace: () => ipcRenderer.invoke("iatexto:choose-workspace"),
  resetWorkspace: () => ipcRenderer.invoke("iatexto:reset-workspace"),

  // Avisa o main que a primeira tela já está pintada (com fontes): só então
  // a janela principal aparece e o splash fecha, sem tela em branco.
  avisarPronto: () => ipcRenderer.send("iatexto:renderer-pronto"),

  // Ao pedirem para fechar a janela, o main chama ``perguntar`` (que
  // devolve uma promise de boolean) e só fecha se ela der ``true``; erro
  // conta como sim. Devolve a função que desliga a pergunta.
  aoPedirFechar: (perguntar) => {
    const ouvinte = async () => {
      let ok = true;
      try {
        ok = (await perguntar()) === true;
      } finally {
        ipcRenderer.send("iatexto:resposta-fechar", ok);
      }
    };
    ipcRenderer.on("iatexto:confirmar-fechar", ouvinte);
    ipcRenderer.send("iatexto:confirmacao-ao-fechar", true);
    return () => {
      ipcRenderer.removeListener("iatexto:confirmar-fechar", ouvinte);
      ipcRenderer.send("iatexto:confirmacao-ao-fechar", false);
    };
  },

  // Antes de a janela fechar, o main chama ``gravar`` (que pode devolver
  // uma promise) e espera ela terminar, até um teto de poucos segundos.
  // Devolve a função que desliga o aviso.
  aoFechar: (gravar) => {
    const ouvinte = async () => {
      try {
        await gravar();
      } finally {
        ipcRenderer.send("iatexto:pronto-para-fechar");
      }
    };
    ipcRenderer.on("iatexto:antes-de-fechar", ouvinte);
    ipcRenderer.send("iatexto:aviso-ao-fechar", true);
    return () => {
      ipcRenderer.removeListener("iatexto:antes-de-fechar", ouvinte);
      ipcRenderer.send("iatexto:aviso-ao-fechar", false);
    };
  },
});
