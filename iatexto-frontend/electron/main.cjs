// electron/main.cjs — shell desktop do IATexto.
//
// Abre o frontend (Vite/dist) em uma janela e sobe o backend FastAPI como
// processo filho, encerrando-o ao fechar o app. O suporte a GPU fica em
// ``gpu.cjs`` e o atualizador em ``atualizador.cjs``.
//
// Ciclo de vida:
//
//   app ready
//       ├── sobe o backend (iatexto-api.exe)        ─┐
//       ├── mostra a janela de carregamento          │ em paralelo
//       └── faz poll em http://localhost:8000/health ─┘
//   backend saudável
//       └── fecha a janela de carregamento, abre a janela principal
//   usuário fecha
//       ├── janela fechada → app.quit()
//       └── before-quit → mata o backend
//
// No modo dev (flag ``--dev`` setada por ``npm run electron:dev``):
//   * URL do frontend = http://localhost:5176 (hot-reload do Vite)
//   * exe do backend  = lido da env IATEXTO_BACKEND_EXE ou do caminho
//                    padrão relativo a ``../iatexto/.venv`` deste repo
//   * DevTools aberto por padrão
//
// No modo produção (sem flag ``--dev``):
//   * URL do frontend = file://path/to/dist/index.html
//   * exe do backend  = ``resources/backend/``, dentro da pasta do app
//   * DevTools desligado
//
// Logging: todo stdout/stderr do backend é redirecionado para um
// arquivo de log dentro do appData do usuário (``%APPDATA%\iatexto\
// backend.log`` no Windows) para que a depuração post-mortem não exija
// rodar a partir de um terminal.

"use strict";

const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, utilityProcess } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const { criarAtualizador } = require("./atualizador.cjs");
const { criarGpu } = require("./gpu.cjs");

// ----------------------------------------------------------------------
// Args + caminhos
// ----------------------------------------------------------------------
const isDev = process.argv.includes("--dev") || process.env.IATEXTO_DEV === "1";
const BACKEND_HOST = "127.0.0.1";
const BACKEND_PORT = Number(process.env.IATEXTO_API_PORT) || 8000;
const BACKEND_URL = `http://${BACKEND_HOST}:${BACKEND_PORT}`;
const IS_WIN = process.platform === "win32";
// O PyInstaller só põe ``.exe`` no Windows; no mac e no Linux o binário
// não tem extensão.
const BACKEND_EXE_NAME = IS_WIN ? "iatexto-api.exe" : "iatexto-api";

// ----------------------------------------------------------------------
// Modo portátil — mantém TODAS as escritas dentro de ``userdata/`` ao
// lado do exe.
// ----------------------------------------------------------------------
// Ativado automaticamente em produção (ou seja, quando ``isDev ===
// false``). Em dev deixamos os caminhos padrão do Electron intactos
// para que o cache de desenvolvimento + projetos do usuário continuem
// vivendo em ~/.iatexto e %APPDATA%, longe do repo.
//
// IMPORTANTE: ``app.setPath`` precisa rodar ANTES de qualquer código
// tocar nos caminhos afetados. Fazemos isso em tempo de carga do
// módulo, ANTES de ``app.whenReady``.
//
// Se o diretório de instalação for somente-leitura (ex.: usuário
// extraiu para Program Files), ``mkdirSync`` vai lançar — avisamos mas
// deixamos o Electron seguir com os caminhos padrão para que ao menos
// a UI renderize e o usuário veja o aviso "extraia para um local
// gravável". Endurecimento futuro: detectar somente-leitura no boot e
// mostrar um banner na UI.
//
// Por sistema:
//   * Windows e Linux (pasta extraída): ``userdata/`` ao lado do exe.
//   * Linux em AppImage: o exe roda de uma montagem somente-leitura; a
//     pasta fica ao lado do arquivo ``.AppImage`` (``APPIMAGE``).
//   * macOS: o ``.app`` é assinado e, baixado, roda de um caminho
//     aleatório somente-leitura (app translocation). Não há "ao lado do
//     exe": a pasta é fixa em ``~/Library/Application Support/IATexto``,
//     com a mesma estrutura interna do ``userdata/``.
const portableDataDir = (() => {
  if (isDev) return null;
  if (process.platform === "darwin") return path.join(app.getPath("appData"), "IATexto");
  if (process.platform === "linux" && process.env.APPIMAGE) {
    return path.join(path.dirname(process.env.APPIMAGE), "userdata");
  }
  // app.getPath("exe") retorna o caminho do IATexto.exe; o diretório
  // de dados portátil fica ao lado dele.
  const exeDir = path.dirname(app.getPath("exe"));
  return path.join(exeDir, "userdata");
})();

if (portableDataDir) {
  try {
    fs.mkdirSync(portableDataDir, { recursive: true });
    fs.mkdirSync(path.join(portableDataDir, "logs"), { recursive: true });
    // Caches do próprio Electron: cookies, GPU shader cache, prefs, etc.
    app.setPath("userData", path.join(portableDataDir, "electron"));
    app.setPath("logs", path.join(portableDataDir, "logs"));
    // Alguns pacotes sondam ``appData`` como pai de ``userData`` —
    // fixa ele também para que nada escape.
    app.setPath("appData", portableDataDir);
    // Diretório de cache (cache HTTP, cache de código, etc).
    app.setPath("sessionData", path.join(portableDataDir, "electron"));
  } catch (err) {
    console.warn(
      `[iatexto] portable data dir not writable (${portableDataDir}): ${err.message}\n` +
        "          Electron will fall back to %APPDATA%; extract the app " +
        "to a writable folder for full portability.",
    );
  }
}

// ----------------------------------------------------------------------
// App config — preferências do app (não do projeto)
// ----------------------------------------------------------------------
// No modo portátil, ``userdata/app-config.json``: o app não escreve nada
// fora da pasta extraída. O atualizador leva o ``userdata/`` inteiro para a
// versão nova; uma versão extraída à mão em outra pasta começa sem as
// preferências, e basta apontar de novo a pasta de projetos
// (``workspaceDir``), que continua onde está. Em dev, ``~/.iatexto/``.
const APP_CONFIG_PATH = portableDataDir
  ? path.join(portableDataDir, "app-config.json")
  : path.join(os.homedir(), ".iatexto", "app-config.json");

function readAppConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(APP_CONFIG_PATH, "utf-8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeAppConfig(patch) {
  const merged = { ...readAppConfig(), ...patch };
  // Chaves com valor null são removidas (usado pelo "restaurar padrão").
  for (const k of Object.keys(merged)) {
    if (merged[k] === null) delete merged[k];
  }
  fs.mkdirSync(path.dirname(APP_CONFIG_PATH), { recursive: true });
  fs.writeFileSync(APP_CONFIG_PATH, JSON.stringify(merged, null, 2), "utf-8");
  return merged;
}

// ----------------------------------------------------------------------
// Escala da interface (zoom do Chromium sobre a janela inteira)
// ----------------------------------------------------------------------
// Degraus fixos. Nos dois maiores, uma janela pequena fica estreita para
// os layouts (1100 px a 175% viram ~630 px); com a janela maximizada,
// cabem. Sem Ctrl+roda de propósito: a roda é o zoom das redes e dos
// gráficos.
const UI_ZOOM_STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75];
const TITLE_BAR_HEIGHT = 40;

// Atalho de teclado → deslocamento no degrau (0 = volta a 100%).
const ZOOM_KEYS = {
  Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1, Digit0: 0, Numpad0: 0,
};

// Escala gravada, ou 100% se não houver ou não for um dos degraus.
function uiZoom() {
  const saved = Number(readAppConfig().uiZoom);
  return UI_ZOOM_STEPS.includes(saved) ? saved : 1;
}

// Altura dos botões nativos (min/max/fechar), que não seguem o zoom.
function titleBarHeight(zoom) {
  return Math.round(TITLE_BAR_HEIGHT * zoom);
}

// Aplica a escala, grava e avisa o renderer (Configurações e ``--ui-zoom``).
function applyUiZoom(win, zoom) {
  if (!win || win.isDestroyed() || !UI_ZOOM_STEPS.includes(zoom)) return;
  win.webContents.setZoomFactor(zoom);
  if (typeof win.setTitleBarOverlay === "function") {
    win.setTitleBarOverlay({ height: titleBarHeight(zoom) });
  }
  if (uiZoom() !== zoom) writeAppConfig({ uiZoom: zoom === 1 ? null : zoom });
  win.webContents.send("iatexto:ui-zoom", zoom);
}

// Ctrl+= / Ctrl+− / Ctrl+0 (e o teclado numérico) andam pelos degraus.
// Sem menu nativo, ninguém mais trata esses atalhos.
function bindZoomShortcuts(win) {
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta) || input.alt) return;
    const delta = ZOOM_KEYS[input.code];
    if (delta === undefined) return;
    event.preventDefault();
    const index = UI_ZOOM_STEPS.indexOf(uiZoom());
    const next = delta === 0 ? 1 : UI_ZOOM_STEPS[Math.min(UI_ZOOM_STEPS.length - 1, Math.max(0, index + delta))];
    applyUiZoom(win, next);
  });
}

// ----------------------------------------------------------------------
// Textos do processo principal (splash, diálogos, erros)
// ----------------------------------------------------------------------
// Mesmos catálogos da UI (``src/i18n/locales/<lang>/electron.json``, que
// o electron-builder empacota junto). O idioma é o escolhido no app: o
// renderer o informa por IPC e ele fica em ``app-config.json`` (``uiLang``)
// para o splash do próximo boot, que aparece antes da UI existir. Sem
// escolha gravada, vale o idioma do sistema; fora do registro de idiomas
// (``locales/idiomas.json``, o mesmo da UI), inglês.
const LOCALES_DIR = path.join(__dirname, "..", "src", "i18n", "locales");
const UI_LANGS = lerIdiomas();
let catalogo = null;

// Códigos do registro de idiomas; sem o arquivo, só o pt (o canônico).
function lerIdiomas() {
  try {
    return JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, "idiomas.json"), "utf-8")).map((i) => i.codigo);
  } catch (_) {
    return ["pt"];
  }
}

function uiLang() {
  const salvo = readAppConfig().uiLang;
  if (UI_LANGS.includes(salvo)) return salvo;
  const sistema = (app.getLocale() || "").toLowerCase().split(/[-_]/)[0];
  return UI_LANGS.includes(sistema) ? sistema : "en";
}

function lerCatalogo(lang) {
  try {
    return JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, lang, "electron.json"), "utf-8"));
  } catch (_) {
    return null;
  }
}

// Texto de ``"grupo.chave"`` com ``{{var}}`` interpolado; cai no pt e, por
// fim, na própria chave.
function tr(chave, params = {}) {
  if (!catalogo) catalogo = { lang: lerCatalogo(uiLang()) || {}, pt: lerCatalogo("pt") || {} };
  const achar = (raiz) => chave.split(".").reduce((n, k) => (n && typeof n === "object" ? n[k] : undefined), raiz);
  const bruto = achar(catalogo.lang) ?? achar(catalogo.pt);
  const texto = typeof bruto === "string" ? bruto : chave;
  return texto.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in params ? String(params[k]) : m));
}

function escapeHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// Pré-carregar o UMAP ao abrir o app (``aquecerUmap``). Ligado por
// padrão: só ``false`` gravado desliga. Lido ao subir o backend, então a
// troca vale na próxima abertura.
function aquecerUmap() {
  return readAppConfig().aquecerUmap !== false;
}

// Valor com que o backend em execução subiu. Backend externo (scripts de
// dev) não recebe a env e aquece sempre.
let aquecerUmapNoBoot = true;

// Suporte a GPU (``gpu.cjs``): detecção da placa, instalação do PyTorch
// CUDA e a env que o leva ao backend. O progresso vai a todas as janelas.
// O torch CUDA fica em ``userdata/torch``, dentro da pasta do app; em dev
// não se instala (o backend usa o .venv), e a pasta só existe por forma.
const gpu = criarGpu({
  isDev,
  raiz: path.join(portableDataDir || path.join(os.homedir(), ".iatexto"), "torch"),
  readAppConfig,
  writeAppConfig,
  notificar: (estado) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("iatexto:gpu-progress", estado);
  },
});

// Atualizador (``atualizador.cjs``): verifica,
// baixa e prepara a versão nova; a troca roda num script à parte depois
// que o app fecha. ``instalarAoSair`` liga o fechamento do "Reiniciar e
// instalar": sem a pergunta de fechar.
const atualizador = criarAtualizador({
  isDev,
  versaoAtual: app.getVersion(),
  idioma: () => uiLang(),
  pastaDeLogs: app.getPath("logs"),
  nomeDaAnterior,
  nomeDaDesfeita,
  readAppConfig,
  writeAppConfig,
  notificar: (estado) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("iatexto:update-progress", estado);
  },
});
let instalarAoSair = false;
// Espera depois de abrir a janela antes da verificação automática, para
// não disputar a rede e o disco com a primeira tela. Curta: o aviso de
// versão nova mora na tela inicial, que a pessoa costuma deixar logo.
const ESPERA_VERIFICACAO_MS = 2000;

// Nome da pasta da versão anterior depois da troca; no mac a extensão
// ``.app`` fica no fim, para continuar sendo um app.
function nomeDaAnterior(nome, versao) {
  return nomeDePastaDeVersao("updates.previousFolder", nome, versao);
}

// Nome da pasta da versão deixada de lado ao voltar para a anterior.
function nomeDaDesfeita(nome, versao) {
  return nomeDePastaDeVersao("updates.undoneFolder", nome, versao);
}

// Nome traduzido de uma pasta de versão; no mac o ``.app`` fica no fim.
function nomeDePastaDeVersao(chave, nome, versao) {
  const app_ = nome.endsWith(".app") ? ".app" : "";
  return `${tr(chave, { nome: path.basename(nome, app_), versao })}${app_}`;
}

// Pasta de projetos customizada, se configurada E utilizável.
function customWorkspaceDir() {
  const dir = String(readAppConfig().workspaceDir || "").trim();
  if (!dir || !path.isAbsolute(dir)) return null;
  return dir;
}

// Workspace efetivo (o que o backend vai usar) + de onde veio.
function effectiveWorkspace() {
  const custom = customWorkspaceDir();
  if (custom) return { dir: custom, isCustom: true };
  if (portableDataDir) {
    return { dir: path.join(portableDataDir, "projects"), isCustom: false };
  }
  // Dev / fallback: default do próprio backend (workspace.py).
  return { dir: path.join(os.homedir(), ".iatexto", "projects"), isCustom: false };
}

// Caminho do executável do backend.
//   * Em dev: diretório de scripts do venv montado à mão (funciona
//     quando o frontend vive no monorepo ao lado de ``../iatexto/``).
//   * Em prod: bundle PyInstaller --onedir copiado para ``resources/
//     backend/`` pela config ``extraResources`` do electron-builder.
//     ``process.resourcesPath`` é setado pelo Electron em runtime.
function resolveBackendExe() {
  if (process.env.IATEXTO_BACKEND_EXE) {
    return process.env.IATEXTO_BACKEND_EXE;
  }
  if (isDev) {
    // Layout do repo: iatexto-frontend/ e iatexto/ são irmãos. O venv
    // põe os executáveis em ``Scripts\`` no Windows e em ``bin/`` fora dele.
    return path.resolve(
      __dirname,
      "..",
      "..",
      "iatexto",
      ".venv",
      IS_WIN ? "Scripts" : "bin",
      BACKEND_EXE_NAME,
    );
  }
  // Produção: exe empacotado enviado dentro do instalador.
  return path.join(process.resourcesPath, "backend", BACKEND_EXE_NAME);
}

// ----------------------------------------------------------------------
// Arquivo de log do backend
// ----------------------------------------------------------------------
function backendLogPath() {
  // No modo portátil, o log fica ao lado do exe em userdata/logs/. Caso
  // contrário (dev ou fallback), recai no caminho de logs do Electron
  // que já redirecionamos via app.setPath.
  const dir = portableDataDir ? path.join(portableDataDir, "logs") : app.getPath("logs");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const caminho = path.join(dir, "backend.log");
  rotacionarLogUmaVez(caminho);
  return caminho;
}

// Rotação "guardar só o anterior": na primeira vez que o caminho é pedido
// nesta abertura do app, o log da sessão passada vira ``backend.prev.log``
// (substituindo o anterior a ele). Só uma vez por processo: o backend
// reinicia a quente ao trocar a pasta de projetos, e aquilo continua sendo
// a mesma sessão. Falha (arquivo preso por outra instância) só mantém o
// comportamento antigo de acrescentar.
let logRotacionado = false;
function rotacionarLogUmaVez(caminho) {
  if (logRotacionado) return;
  logRotacionado = true;
  try {
    if (!fs.existsSync(caminho)) return;
    const anterior = path.join(path.dirname(caminho), "backend.prev.log");
    fs.rmSync(anterior, { force: true });
    fs.renameSync(caminho, anterior);
  } catch (e) {
    console.log(`[iatexto] backend.log não rotacionado: ${e && e.message}`);
  }
}

// ----------------------------------------------------------------------
// Ciclo de vida do backend
// ----------------------------------------------------------------------
//
// A chamada ``spawn()`` em si vive em um utility process para que o
// processo principal fique livre para animar o splash durante a trava
// de vários segundos do image-loader do Windows ao lançar o bundle
// PyInstaller de 1.2 GB. Veja ``electron/backend-spawner.cjs`` para o
// protocolo IPC.
let backendWorker = null;        // handle do utilityProcess
let reiniciandoBackend = false;  // restart em curso: o vigia não age
let backendIsExternal = false;   // true quando nos anexamos a um backend
                                 // que não subimos — não matar.

// HEAD/GET rápido para ver se já há um backend escutando na porta
// esperada. Útil em dev: o desenvolvedor pode ter o ``iatexto-api``
// aberto em outro terminal; subir um segundo colidiria na porta e
// confundiria o assistente.
function probeExistingBackend() {
  return new Promise((resolve) => {
    const req = http.get(
      `${BACKEND_URL}/health`,
      { timeout: 800 },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      },
    );
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

function buildBackendEnv(exe) {
  const env = {
    IATEXTO_API_HOST: BACKEND_HOST,
    IATEXTO_API_PORT: String(BACKEND_PORT),
    IATEXTO_API_RELOAD: "0",
    PYTHONUNBUFFERED: "1",
    // ``joblib.Parallel`` (usado pelo chi² dentro da geração de
    // relatório) usa por padrão o backend ``loky``, que cria workers
    // Python. Bundles PyInstaller --onedir não conseguem inicializar
    // workers — eles quebram com "executor unexpectedly terminated".
    // Força execução sequencial. O launcher também seta isso via
    // ``setdefault``, redundância de segurança.
    JOBLIB_MULTIPROCESSING: "0",
    LOKY_MAX_CPU_COUNT: "1",
    // Hash de strings fixo entre execuções. Só tem efeito se definido
    // antes de o interpretador subir, por isso vive aqui e não no
    // backend. Tira da equação qualquer ordem de iteração de ``set`` de
    // strings no pipeline. O Doc2Vec do gensim 4 não depende disso: com
    // 1 worker ele já é idêntico entre execuções.
    PYTHONHASHSEED: "42",
    // Sem telemetria do huggingface_hub: o download de um modelo leva só
    // o pedido do arquivo. A wiki (13-privacidade) afirma que o app não
    // envia dados de uso; esta variável sustenta isso.
    HF_HUB_DISABLE_TELEMETRY: "1",
    // Aquecimento do UMAP ao subir (``umap_warmup.py``), desligável nas
    // Configurações · Processamento.
    IATEXTO_AQUECER_UMAP: aquecerUmap() ? "1" : "0",
    // PyTorch CUDA (``IATEXTO_TORCH_DIR``) quando a GPU está ativada nas
    // Configurações · Processamento; senão o backend usa o torch-cpu.
    ...gpu.envDoBackend(),
  };
  aquecerUmapNoBoot = aquecerUmap();
  // Workspace do projeto — corpus, state.json, artefatos. O backend lê
  // ``IATEXTO_WORKSPACE`` em ``workspace.py:default_workspace_root``.
  // Pasta customizada (app-config.json) tem precedência sobre o
  // default portátil — é o que permite manter os projetos FORA da
  // pasta extraída e reabri-los numa versão nova.
  const customWs = customWorkspaceDir();
  if (customWs) {
    env.IATEXTO_WORKSPACE = customWs;
    try {
      fs.mkdirSync(customWs, { recursive: true });
    } catch (err) {
      console.warn(
        `[iatexto] custom workspace not writable (${customWs}): ${err.message} — falling back to default`,
      );
      delete env.IATEXTO_WORKSPACE;
    }
  }
  if (portableDataDir) {
    if (!env.IATEXTO_WORKSPACE) {
      env.IATEXTO_WORKSPACE = path.join(portableDataDir, "projects");
    }
    // Caches do HuggingFace + sentence-transformers. As duas env vars
    // são respeitadas por transformers/huggingface_hub; setamos as duas
    // porque releases mais antigos leem ``TRANSFORMERS_CACHE`` direto.
    env.HF_HOME = path.join(portableDataDir, "hf_cache");
    env.TRANSFORMERS_CACHE = path.join(portableDataDir, "hf_cache", "hub");
    env.HF_HUB_CACHE = path.join(portableDataDir, "hf_cache", "hub");
    // O spaCy guarda modelos compilados em ~/.spacy por padrão; redireciona.
    env.SPACY_DATA = path.join(portableDataDir, "spacy_data");
    // Cache de compilação do numba (UMAP/pynndescent): sem isto ia para
    // %LOCALAPPDATA%\numba, fora da pasta do app.
    env.NUMBA_CACHE_DIR = path.join(portableDataDir, "numba_cache");
    // Playwright Chromium — empacotado dentro do _internal/ do backend,
    // mas se algo for procurar de novo queremos as escritas de fallback
    // em userdata, não em %LOCALAPPDATA%.
    env.PLAYWRIGHT_BROWSERS_PATH = path.join(
      path.dirname(exe),
      "_internal",
      "playwright_browsers",
    );
    // mkdir nos alvos para o backend não precisar fazer.
    for (const d of [
      env.IATEXTO_WORKSPACE,
      env.HF_HOME,
      env.TRANSFORMERS_CACHE,
      env.SPACY_DATA,
      env.NUMBA_CACHE_DIR,
    ]) {
      try {
        fs.mkdirSync(d, { recursive: true });
      } catch (_) {
        /* diretório de instalação somente-leitura — já avisado no boot */
      }
    }
  }
  return env;
}

function startBackend() {
  const exe = resolveBackendExe();
  if (!fs.existsSync(exe)) {
    return Promise.resolve({
      ok: false,
      reason: `Backend executable not found at: ${exe}`,
    });
  }

  console.log(`[iatexto] starting backend (via utility process): ${exe}`);

  // ``saida`` resolve quando o processo do backend (ou o worker que o
  // segura) termina. A espera pelo /health a usa para falhar na hora em
  // que o backend morre, em vez de esperar um tempo fixo.
  let avisarSaida;
  const saida = new Promise((r) => {
    avisarSaida = r;
  });

  return new Promise((resolve) => {
    // ``worker`` local + handlers guardados por identidade: um worker
    // ANTIGO morrendo tarde (após um restart) não pode clobberar o
    // estado do worker novo: o timer do stopBackend mataria o worker
    // recém-criado e a promise nunca resolveria, deixando a tela em
    // "Reiniciando…" ao trocar a pasta de projetos.
    const worker = utilityProcess.fork(
      path.join(__dirname, "backend-spawner.cjs"),
      [],
      {
        // Roda no próprio isolate V8. ``serviceName`` aparece no
        // gerenciador de tarefas, ajuda na depuração.
        serviceName: "iatexto-backend-spawner",
        stdio: "ignore",
      },
    );
    backendWorker = worker;

    let resolved = false;
    const settle = (result) => {
      if (!resolved) {
        resolved = true;
        resolve(result);
      }
    };
    // Guarda-chuva: se nem "started" nem "error" chegarem (worker
    // morto no meio, spawn travado), o caller não fica pendurado.
    const guard = setTimeout(
      () => settle({ ok: false, reason: tr("errors.spawnTimeout") }),
      30000,
    );

    worker.on("message", (msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "started") {
        console.log(`[iatexto] backend pid=${msg.pid}`);
        clearTimeout(guard);
        settle({ ok: true, saida });
      } else if (msg.type === "error") {
        console.error(`[iatexto] backend spawner error: ${msg.message}`);
        clearTimeout(guard);
        settle({ ok: false, reason: msg.message });
      } else if (msg.type === "exit") {
        console.log(
          `[iatexto] backend exited code=${msg.code} signal=${msg.signal}`,
        );
        avisarSaida({ code: msg.code ?? msg.signal });
        if (backendWorker === worker) aoBackendMorrer(msg.code ?? msg.signal);
      }
    });
    worker.on("exit", (code) => {
      console.log(`[iatexto] backend worker exited code=${code}`);
      avisarSaida({ code });
      clearTimeout(guard);
      settle({ ok: false, reason: tr("errors.spawnExited", { code }) });
      if (backendWorker === worker) {
        backendWorker = null;
      }
    });

    worker.postMessage({
      type: "start",
      exe,
      env: buildBackendEnv(exe),
      logPath: backendLogPath(),
    });
  });
}

// Para o backend de forma awaitable. DESTACA a referência do módulo
// antes de qualquer coisa: timers/handlers do worker antigo nunca
// alcançam um worker novo criado por um restart subsequente.
function stopBackendAsync({ graceMs = 1500 } = {}) {
  return new Promise((resolve) => {
    if (backendIsExternal) {
      console.log("[iatexto] backend was external; not killing");
      return resolve();
    }
    const worker = backendWorker;
    backendWorker = null;
    if (!worker) return resolve();
    console.log("[iatexto] stopping backend");
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        worker.kill();
      } catch (_) {
        /* melhor esforço */
      }
      resolve();
    };
    worker.once("exit", () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    try {
      worker.postMessage({ type: "stop" });
    } catch (_) {
      return finish();
    }
    // O spawner mata o filho no "stop" mas o worker em si fica vivo —
    // derruba o worker após a graça.
    setTimeout(finish, graceMs);
  });
}

// Caminho síncrono do app-quit (before-quit não espera promises).
function stopBackend() {
  void stopBackendAsync();
}

// Reinicia o backend em quente — usado quando o usuário troca a pasta
// de projetos (a env ``IATEXTO_WORKSPACE`` só é lida no boot do
// processo). Para o worker atual, espera a porta liberar, sobe de novo
// e aguarda o /health. Backend externo (dev em terminal separado) não
// é nosso pra matar — retorna erro pedindo restart manual.
async function restartBackend() {
  if (backendIsExternal) {
    return { ok: false, reason: tr("errors.externalBackend") };
  }
  reiniciandoBackend = true;
  try {
    await stopBackendAsync();
    await esperarPortaLivre();
    const started = await startBackend();
    if (!started.ok) return started;
    try {
      await waitForBackendHealth({ saida: started.saida });
    } catch (err) {
      return { ok: false, reason: tr("errors.restartNoResponse", { error: err.message || err }) };
    }
    return { ok: true };
  } finally {
    reiniciandoBackend = false;
  }
}

// O filho (uvicorn) pode demorar a soltar a porta mesmo após o worker
// cair: espera a porta ficar livre de fato antes de re-bindar (máx. ~10 s).
async function esperarPortaLivre() {
  for (let i = 0; i < 25; i++) {
    if (!(await probeExistingBackend())) return;
    await new Promise((r) => setTimeout(r, 400));
  }
}

// Vigia do backend: morte sem pedido (stop/restart), com a janela
// principal aberta. Na GPU, a causa provável é o CUDA (crash nativo no
// meio da Etapa 05, que nenhum ``except`` pega): desliga a GPU e sobe de
// novo na CPU, em vez de deixar a tela em "Failed to fetch". Na CPU, não
// há para onde voltar, e o erro já chega à tela pela requisição.
function aoBackendMorrer(code) {
  if (reiniciandoBackend || !mainWindow || !gpu.subiuNaGpu()) return;
  void voltarParaCpu(tr("errors.gpuBackendMorreu", { code }));
}

// Teto da espera pelo /health enquanto o processo do backend segue vivo.
// Não é a estimativa da subida: a espera acaba antes, quando o backend
// responde ou morre. Só cobre o processo travado. A primeira abertura de
// uma pasta nova passa de 90 s em máquinas com antivírus, que verifica os
// ~23 mil arquivos do pacote na primeira leitura.
const TETO_SUBIDA_BACKEND_MS = 10 * 60 * 1000;
// A partir daqui o splash diz que a subida está demorando.
const AVISO_SUBIDA_LENTA_MS = 60000;

// Poll do health-check. Resolve no primeiro 200; rejeita quando o backend
// termina (``saida``, com ``err.saida = { code }``) ou no teto.
function waitForBackendHealth({
  timeoutMs = TETO_SUBIDA_BACKEND_MS,
  intervalMs = 400,
  saida = null,
} = {}) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    let acabou = false;
    let timer = null;
    const terminar = (fn, valor) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(timer);
      fn(valor);
    };
    if (saida) {
      saida.then((info) => {
        const err = new Error(`Backend exited (code ${info.code}) before becoming healthy.`);
        err.saida = info;
        terminar(reject, err);
      });
    }
    const tick = () => {
      if (acabou) return;
      const req = http.get(
        `${BACKEND_URL}/health`,
        { timeout: 1500 },
        (res) => {
          res.resume();
          if (res.statusCode === 200) return terminar(resolve);
          retry();
        },
      );
      req.on("error", retry);
      req.on("timeout", () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (acabou) return;
      if (Date.now() - start > timeoutMs) {
        return terminar(reject, new Error("Backend did not become healthy in time."));
      }
      timer = setTimeout(tick, intervalMs);
    };
    tick();
  });
}

// ----------------------------------------------------------------------
// Windows
// ----------------------------------------------------------------------
let loadingWindow = null;
let mainWindow = null;

// Ícone das janelas (barra de tarefas), gerado
// a partir da marca; no app empacotado o .exe já carrega o mesmo .ico, e em
// dev é ele que tira a barra de tarefas do ícone genérico do Electron.
// Fora do Windows o Electron não lê .ico: o Linux usa o PNG, e o mac
// ignora o ícone da janela (vale o do .app).
const APP_ICON = path.join(__dirname, "..", "build", IS_WIN ? "icon.ico" : "icon.png");

// Carmim do app (``--accent`` de styles.css), repetido aqui porque o
// splash não carrega o CSS do front.
const SPLASH_ACCENT = "#972931";

// Marca do IATexto na versão com luz (``brand-mark-luz.svg``, a mesma da
// tela inicial) como data URI para o splash, que é uma página ``data:`` e
// não alcança arquivos por caminho relativo. Vazio se o arquivo não
// existir: o splash segue sem a marca.
function marcaDoSplash() {
  try {
    const svg = fs.readFileSync(path.join(__dirname, "..", isDev ? "public" : "dist", "brand-mark-luz.svg"), "utf-8");
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  } catch (_) {
    return "";
  }
}

// Faces das fontes do app que o splash usa,
// embutidas como data URI pelo mesmo motivo da marca. O electron-builder
// empacota só estas (``files`` do electron-builder.yml). Sem o arquivo, a
// face some e o CSS cai na genérica do fim da pilha.
const FONTES_DO_SPLASH = [
  { familia: "IATexto Marca", peso: 700, arquivo: "marca-700" },
  { familia: "IATexto Sans", peso: 600, arquivo: "sans-600" },
  { familia: "IATexto Sans", peso: 400, arquivo: "sans-400" },
  { familia: "IATexto Sans", peso: 500, arquivo: "sans-500" },
  { familia: "IATexto Mono", peso: 400, arquivo: "mono-400" },
];

function fontesDoSplash() {
  return FONTES_DO_SPLASH.map(({ familia, peso, arquivo }) => {
    try {
      const woff2 = fs.readFileSync(path.join(__dirname, "..", "src", "assets", "fonts", "iatexto", `${arquivo}.woff2`));
      return `@font-face{font-family:"${familia}";font-weight:${peso};font-style:normal;
        src:url(data:font/woff2;base64,${woff2.toString("base64")}) format("woff2")}`;
    } catch (_) {
      return "";
    }
  }).join("\n");
}

// CSS comum ao splash e à página de erro de arranque: os tokens e o fundo
// quadriculado da tela inicial, para a passagem do splash ao app ser
// contínua.
function cssDoSplash() {
  return `${fontesDoSplash()}
  :root{--bg:#f5f4f1;--ink:#1a1416;--ink-3:#5a5154;--ink-4:#92878b;--line:#e0dcd7;
    --accent:${SPLASH_ACCENT};--accent-2:#6d0d27;--danger:#962a2a;
    --marca:"IATexto Marca",serif;--titulo:"IATexto Sans",sans-serif;
    --sans:"IATexto Sans",sans-serif;--mono:"IATexto Mono",monospace}
  html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);font-family:var(--sans);
    -webkit-app-region:drag;user-select:none;overflow:hidden}
  body::before{content:"";position:fixed;inset:0;pointer-events:none;background-size:25px 25px;
    background-image:linear-gradient(to right,rgba(15,30,46,0.025) 1px,transparent 1px),
      linear-gradient(to bottom,rgba(15,30,46,0.025) 1px,transparent 1px)}
  body::after{content:"";position:fixed;inset:0;border:1px solid var(--line);pointer-events:none}
  .wrap{position:relative;height:100%;box-sizing:border-box;padding:28px;display:flex;
    flex-direction:column;align-items:center;justify-content:center;text-align:center}
  .fechar{-webkit-app-region:no-drag;margin-top:18px;padding:6px 18px;font:500 12px var(--sans);
    color:#fff;background:var(--accent);border:0;border-radius:4px;cursor:pointer}
  .fechar:hover{background:var(--accent-2)}`;
}

// Botão "Fechar" do splash em estado de erro: a janela não tem moldura,
// então sem ele não haveria como fechá-la com o mouse.
function botaoFecharDoSplash() {
  return `<button class="fechar" onclick="window.close()">${escapeHtml(tr("splash.close"))}</button>`;
}

// Splash de carregamento: marca, nome e uma linha de estado que o processo
// principal troca por ``setStage`` (via ``executeJavaScript``). A barra é
// indeterminada e animada só por CSS: segue se mexendo mesmo quando o
// processo principal trava alguns segundos ao lançar o backend
// empacotado, e não promete um progresso ou um tempo que não se conhece.
// A nota de "primeira abertura" só aparece enquanto o app nunca chegou à
// tela inicial nesta pasta (``jaAbriu`` no app-config). A largura da
// janela é a que cabe o subtítulo numa linha só, sem quebra.
function createLoadingWindow() {
  loadingWindow = new BrowserWindow({
    width: 600,
    height: 390,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    backgroundColor: "#f5f4f1",
    icon: APP_ICON,
    title: "IATexto",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const h = (chave, params) => escapeHtml(tr(chave, params));
  const marca = marcaDoSplash();
  const primeiraAbertura = !readAppConfig().jaAbriu;
  const rotulosDeEstagio = JSON.stringify({
    probe: tr("splash.stageProbe"),
    spawn: tr("splash.stageSpawn"),
    health: tr("splash.stageHealth"),
    healthSlow: tr("splash.stageHealthSlow"),
    window: tr("splash.stageWindow"),
  }).replace(/</g, "\\u003c");
  loadingWindow.loadURL(
    "data:text/html;charset=utf-8," +
      encodeURIComponent(`
<!doctype html><html lang="${uiLang()}"><head><meta charset="utf-8"><title>IATexto</title><style>
  ${cssDoSplash()}
  .mark{width:150px;height:auto}
  h1{margin:-6px 0 0;font-family:var(--marca);font-size:38px;font-weight:700;
    letter-spacing:-0.015em;line-height:1;color:var(--accent)}
  .ia{color:#661820}
  .tagline{margin-top:10px;white-space:nowrap;font-size:13px;color:var(--ink-3)}
  .bar{position:relative;width:220px;height:2px;margin-top:30px;background:var(--line);
    border-radius:1px;overflow:hidden}
  .bar::before{content:"";position:absolute;top:0;bottom:0;left:0;width:35%;
    background:var(--accent);animation:deslizar 1.4s ease-in-out infinite}
  @keyframes deslizar{from{transform:translateX(-100%)}to{transform:translateX(290%)}}
  @media (prefers-reduced-motion:reduce){.bar::before{width:100%;opacity:0.5;animation:none}}
  .status{margin-top:12px;min-height:15px;max-width:440px;font-family:var(--mono);
    font-size:11px;color:var(--ink-3)}
  .nota{margin-top:4px;font-family:var(--mono);font-size:10px;color:var(--ink-4)}
  .versao{position:absolute;left:0;right:0;bottom:14px;font-family:var(--mono);
    font-size:10px;color:var(--ink-4)}
  body.erro .bar,body.erro .nota{display:none}
  body.erro .status{color:var(--danger);user-select:text;-webkit-app-region:no-drag}
</style></head><body>
  <div class="wrap">
    ${marca ? `<img class="mark" src="${marca}" alt="">` : ""}
    <h1><span class="ia">IA</span>Texto</h1>
    <div class="tagline">Análise de Dados Textuais com Lexicometria e Aprendizado de Máquina</div>
    <div class="bar"></div>
    <div class="status" id="status">${h("splash.preparing")}</div>
    <div class="nota" id="nota" hidden>${h("splash.firstRun")}</div>
    <div id="close-slot"></div>
    <div class="versao">${h("splash.version", { version: app.getVersion() })}</div>
  </div>
  <script>
    const STAGE_LABELS=${rotulosDeEstagio};
    const PRIMEIRA=${primeiraAbertura};
    window.setStage=(stage)=>{
      document.getElementById("status").textContent=STAGE_LABELS[stage]||stage;
      document.getElementById("nota").hidden=!(PRIMEIRA&&stage==="health");    };
    window.setError=(msg)=>{
      document.body.classList.add("erro");
      document.getElementById("status").innerHTML=msg;
      document.getElementById("close-slot").innerHTML=${JSON.stringify(botaoFecharDoSplash())};
    };
  </script>
</body></html>`),
  );
}

// Empurra uma atualização de estágio para o splash. Melhor esforço —
// se o splash já fechou (corrida com a janela principal) descartamos
// silenciosamente.
function setSplashStage(stage) {
  if (!loadingWindow || loadingWindow.isDestroyed()) return;
  loadingWindow.webContents
    .executeJavaScript(`window.setStage(${JSON.stringify(stage)})`)
    .catch(() => {});
}

function setSplashError(msg) {
  if (!loadingWindow || loadingWindow.isDestroyed()) return;
  loadingWindow.webContents
    .executeJavaScript(`window.setError(${JSON.stringify(msg)})`)
    .catch(() => {});
}

// Tetos da espera pelo aviso do renderer. Se ele nunca vier (erro ao montar
// o React, build sem o aviso), a janela aparece mesmo assim. O primeiro
// conta do fim de cada carregamento da página, não da criação da janela:
// o Vite de dev, a frio, leva mais que isso só para servir os módulos, e a
// janela aparecia vazia. O segundo cobre a página que nunca termina de
// carregar.
const ESPERA_APOS_CARREGAR_MS = 20000;
const ESPERA_MAXIMA_RENDERER_MS = 180000;

// Mantém a janela principal escondida, com o splash à frente, até o
// renderer avisar que a tela de entrada está pintada. O ``ready-to-show``
// sozinho vem no primeiro paint, que ainda é o fundo vazio. Um recarregar
// no meio (o Vite recarrega ao otimizar dependências novas) rearma o teto.
function mostrarQuandoRendererPronto(win) {
  let mostrada = false;
  let timerCarga = null;
  let timerTeto = null;
  const encerrar = () => {
    mostrada = true;
    clearTimeout(timerCarga);
    clearTimeout(timerTeto);
    ipcMain.removeListener("iatexto:renderer-pronto", aoAviso);
  };
  const mostrar = () => {
    if (mostrada) return;
    encerrar();
    if (!win.isDestroyed()) win.show();
    if (loadingWindow && !loadingWindow.isDestroyed()) {
      loadingWindow.close();
      loadingWindow = null;
    }
    if (!readAppConfig().jaAbriu) writeAppConfig({ jaAbriu: true });
  };
  const aoAviso = (evento) => {
    if (evento.sender === win.webContents) mostrar();
  };
  ipcMain.on("iatexto:renderer-pronto", aoAviso);
  win.webContents.on("did-finish-load", () => {
    if (mostrada) return;
    clearTimeout(timerCarga);
    timerCarga = setTimeout(mostrar, ESPERA_APOS_CARREGAR_MS);
  });
  timerTeto = setTimeout(mostrar, ESPERA_MAXIMA_RENDERER_MS);
  win.once("closed", encerrar);
}

// Em dev, o Vite pode ainda não estar ouvindo ou estar reiniciando: tenta
// de novo a cada segundo em vez de deixar a janela na página de erro do
// Chromium. O código -3 (ERR_ABORTED) é a navegação cortada por outra, não
// uma falha.
function carregarViteComRetentativa(win, url) {
  win.webContents.on("did-fail-load", (_evento, codigo, _descricao, _url, principal) => {
    if (!principal || codigo === -3) return;
    setTimeout(() => {
      if (!win.isDestroyed()) win.loadURL(url);
    }, 1000);
  });
  win.loadURL(url);
}

function createMainWindow() {
  const zoom = uiZoom();
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: "#efedea",
    icon: APP_ICON,
    show: false,
    // ``titleBarStyle: "hidden"`` esconde a barra
    // nativa mas mantém os controles do sistema; ``titleBarOverlay``
    // posiciona min/max/close em cima do topbar React (com cores
    // que combinam com o ``--accent``). Renderer usa
    // ``-webkit-app-region: drag`` para tornar o topbar arrastável.
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#972931",          // --accent
      symbolColor: "#fce7ec",    // tinta sobre o accent
      height: titleBarHeight(zoom), // alinha com .topbar height
    },
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.cjs"),
      zoomFactor: zoom,
    },
  });
  bindZoomShortcuts(mainWindow);

  // Abre links externos no navegador padrão do usuário, não em uma nova
  // janela Electron — mantém o shell focado no app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  if (isDev) {
    carregarViteComRetentativa(mainWindow, process.env.IATEXTO_DEV_URL || "http://localhost:5176/");
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
    // No app empacotado o DevTools fica fechado. ``IATEXTO_DEVTOOLS=1``
    // o abre para diagnosticar um build (caminho ``file://``, render em
    // branco, falha de fetch).
    if (process.env.IATEXTO_DEVTOOLS === "1") {
      mainWindow.webContents.openDevTools({ mode: "detach" });
    }
  }

  mostrarQuandoRendererPronto(mainWindow);

  segurarFechamento(mainWindow);

  mainWindow.on("closed", () => {
    mainWindow = null;
    if (instalarAoSair) app.quit();
  });
}

// Tempo máximo que o fechamento espera o renderer gravar o que tem
// pendente (layouts das redes). Passado isso, fecha mesmo assim: um
// renderer travado não pode prender o app aberto.
const ESPERA_MAXIMA_AO_FECHAR_MS = 3000;

// Segura o "close" da janela principal: pede ao renderer a confirmação
// (fechar por acidente perde o contexto da análise, então é tratado como
// ação destrutiva, no modal do próprio app) e, confirmado, pede que grave
// o que está pendente antes de deixar fechar. O backend morre no
// before-quit, que vem DEPOIS deste close, então a gravação ainda o
// encontra vivo.
//
// Cada passo só acontece se o renderer o pediu (``aoPedirFechar`` e
// ``aoFechar`` do preload): um renderer que não responde faria o
// fechamento travar ou esperar o teto — é o caso de um app irmão que
// copie este arquivo sem o front. Recarregar a página zera os pedidos; o
// front refaz os seus. Renderer destruído fecha direto, sem perguntar.
function segurarFechamento(win) {
  let liberado = false;
  let esperando = false;
  let pedidos = 0;
  let confirmantes = 0;
  ipcMain.on("iatexto:aviso-ao-fechar", (evento, ligado) => {
    if (evento.sender === win.webContents) pedidos = Math.max(0, pedidos + (ligado ? 1 : -1));
  });
  ipcMain.on("iatexto:confirmacao-ao-fechar", (evento, ligado) => {
    if (evento.sender === win.webContents) confirmantes = Math.max(0, confirmantes + (ligado ? 1 : -1));
  });
  win.webContents.on("did-navigate", () => {
    pedidos = 0;
    confirmantes = 0;
  });
  const fechar = () => {
    liberado = true;
    if (!win.isDestroyed()) win.close();
  };
  win.on("close", (event) => {
    if (liberado || win.webContents.isDestroyed()) return;
    event.preventDefault();
    if (esperando) return;
    esperando = true;
    const perguntar = confirmantes > 0 && !instalarAoSair;
    void (perguntar ? confirmarFechamento(win) : Promise.resolve(true)).then((ok) => {
      if (!ok) esperando = false;
      else if (pedidos === 0) fechar();
      else gravarAntesDeFechar(win, fechar);
    });
  });
}

// Pede ao renderer que pergunte "fechar o app?" e resolve com a resposta.
// Sem teto de tempo (é o usuário decidindo), mas o renderer cair ou
// recarregar conta como confirmação, para nunca prender o app aberto.
function confirmarFechamento(win) {
  return new Promise((resolve) => {
    const wc = win.webContents;
    const terminar = (ok) => {
      ipcMain.removeListener("iatexto:resposta-fechar", aoResponder);
      wc.removeListener("render-process-gone", aoCair);
      wc.removeListener("did-navigate", aoCair);
      resolve(ok);
    };
    const aoResponder = (evento, ok) => {
      if (evento.sender === wc) terminar(ok === true);
    };
    const aoCair = () => terminar(true);
    ipcMain.on("iatexto:resposta-fechar", aoResponder);
    wc.on("render-process-gone", aoCair);
    wc.on("did-navigate", aoCair);
    wc.send("iatexto:confirmar-fechar");
  });
}

// Avisa o renderer, espera o "pronto" (ou o teto) e chama ``fechar``.
function gravarAntesDeFechar(win, fechar) {
  let pronto = false;
  let timer = null;
  const liberar = () => {
    if (pronto) return;
    pronto = true;
    clearTimeout(timer);
    ipcMain.removeListener("iatexto:pronto-para-fechar", aoPronto);
    fechar();
  };
  const aoPronto = (evento) => {
    if (evento.sender === win.webContents) liberar();
  };
  ipcMain.on("iatexto:pronto-para-fechar", aoPronto);
  timer = setTimeout(liberar, ESPERA_MAXIMA_AO_FECHAR_MS);
  win.webContents.send("iatexto:antes-de-fechar");
}

// ----------------------------------------------------------------------
// Ciclo de vida do app
// ----------------------------------------------------------------------
async function bootstrap() {
  createLoadingWindow();
  // Pequeno atraso para o renderer da janela de splash ter tempo de
  // registrar ``window.setStage`` antes de começarmos a disparar
  // atualizações nele.
  await new Promise((r) => setTimeout(r, 350));
  setSplashStage("probe");

  // Reutiliza um backend externo se já houver um saudável na porta.
  // Esse é o caso comum em dev (``iatexto-api`` rodando em outro
  // terminal) e evita um crash por colisão de porta. O trade-off: o
  // shell não vai matar esse backend ao fechar, que é o que o usuário
  // geralmente quer — ele subiu manualmente, ele vai parar.
  const externalAlive = await probeExistingBackend();
  if (externalAlive) {
    console.log("[iatexto] reusing external backend on " + BACKEND_URL);
    backendIsExternal = true;
    setSplashStage("window");
    createMainWindow();
    return;
  }

  let subida = await subirNoBoot();
  if (!subida.ok && gpu.subiuNaGpu()) {
    // Trava de segurança: com a GPU ligada, um backend que não sobe
    // deixaria o app travado neste erro a cada abertura. Desliga a GPU e
    // tenta de novo na CPU; a aba Processamento mostra o motivo.
    await stopBackendAsync();
    await esperarPortaLivre();
    gpu.desativarPorFalha(subida.motivo);
    subida = await subirNoBoot();
  }
  if (!subida.ok) {
    subida.mostrar();
    return;
  }
  atualizador.aoSubir();
  setSplashStage("window");
  createMainWindow();
  setTimeout(() => {
    if (readAppConfig().verificarAtualizacoes !== false) void atualizador.verificar({ automatico: true });
  }, ESPERA_VERIFICACAO_MS);
}

// Sobe o backend e espera o /health, com os estágios do splash. Na falha,
// devolve o motivo e ``mostrar``, que põe o erro no splash.
async function subirNoBoot() {
  setSplashStage("spawn");
  const start = await startBackend();
  if (!start.ok) return { ok: false, motivo: start.reason, mostrar: () => mostrarFalhaNoSplash(start.reason) };

  setSplashStage("health");
  // A espera acompanha o processo: segue enquanto o backend estiver vivo
  // (imports de PyTorch + transformers, e o antivírus na primeira
  // abertura) e falha na hora se ele terminar.
  const avisoLento = setTimeout(() => setSplashStage("healthSlow"), AVISO_SUBIDA_LENTA_MS);
  try {
    await waitForBackendHealth({ saida: start.saida });
    return { ok: true };
  } catch (err) {
    console.error(`[iatexto] backend health check failed: ${err.message}`);
    const log = backendLogPath().replace(/\\/g, "/");
    const texto = err.saida
      ? tr("errors.backendExited", { code: err.saida.code, log })
      : tr("errors.healthTimeout", { minutes: TETO_SUBIDA_BACKEND_MS / 60000, log });
    return { ok: false, motivo: err.message, mostrar: () => setSplashError(escapeHtml(texto)) };
  } finally {
    clearTimeout(avisoLento);
  }
}

// Erro de spawn na janela de carregamento, com o motivo em bloco copiável.
function mostrarFalhaNoSplash(reason) {
  if (loadingWindow && !loadingWindow.isDestroyed()) {
    loadingWindow.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(`
<!doctype html><html lang="${uiLang()}"><head><meta charset="utf-8"><style>
${cssDoSplash()}
h1{margin:0;font-family:var(--titulo);font-size:20px;font-weight:600;color:var(--danger)}
pre{margin:16px 0 0;max-width:440px;max-height:180px;overflow:auto;padding:12px 14px;
  box-sizing:border-box;font-family:var(--mono);font-size:11px;color:var(--ink-3);
  background:#fff;border:1px solid var(--line);border-left:3px solid var(--accent);
  text-align:left;white-space:pre-wrap;word-break:break-all;
  user-select:text;-webkit-app-region:no-drag}
</style></head><body>
<div class="wrap">
  <h1>${escapeHtml(tr("errors.startFailedTitle"))}</h1>
  <pre>${escapeHtml(reason)}</pre>
  ${botaoFecharDoSplash()}
</div>
</body></html>`),
    );
  }
}

// Esconde o menu nativo padrão (Arquivo / Editar / Exibir / Janela /
// Ajuda). O assistente é totalmente autocontido — não há comandos de
// menu a expor, e os placeholders vazios parecem amadores. ``F12`` /
// ``Ctrl+Shift+I`` continuam funcionando para o DevTools porque são
// tratados diretamente pelo webContents do BrowserWindow.
//
// No macOS não dá para ficar sem menu: Cmd+C/V/X/A/Z só funcionam nos
// campos de texto se houver um menu Editar, e Cmd+Q vem do menu do app.
// Os dois são papéis prontos do Electron, com os rótulos do sistema.
Menu.setApplicationMenu(
  process.platform === "darwin"
    ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }])
    : null,
);

// ``app.setName`` sobrescreve o campo ``name`` do package.json usado
// nos títulos de janela e na barra de tarefas. Sem isso, a janela de
// splash mostra "iatexto-frontend (Não está respondendo)" quando
// ocupada.
app.setName("IATexto");

// Identidade da aplicação no Windows (mesmo ``appId`` do electron-builder):
// agrupa as janelas na barra de tarefas e faz valer o ícone do app em vez
// do genérico do Electron.
app.setAppUserModelId("org.iatexto.workbench");

// Handlers IPC — mantidos aqui, perto de app.whenReady, para que
// estejam armados antes de qualquer renderer poder dispará-los.
//
// ``iatexto:open-folder``: o renderer pede ao processo principal
// para abrir o Explorer / Finder em um dado caminho. ``shell.openPath``
// retorna string vazia em sucesso e uma mensagem de erro caso
// contrário — repassamos isso ao renderer para a UI logar/toastar.
ipcMain.handle("iatexto:open-folder", async (_event, path) => {
  if (!path || typeof path !== "string") return tr("errors.emptyPath");
  try {
    const err = await shell.openPath(path);
    return err; // "" em sucesso, mensagem em falha
  } catch (e) {
    return e && e.message ? e.message : String(e);
  }
});

// ``iatexto:open-logs-folder``: abre a pasta do ``backend.log`` geral (o
// botão "Log do app" do Registro). Mesmo contrato do open-folder: "" em
// sucesso, mensagem em falha.
ipcMain.handle("iatexto:open-logs-folder", async () => {
  try {
    return await shell.openPath(path.dirname(backendLogPath()));
  } catch (e) {
    return e && e.message ? e.message : String(e);
  }
});

// Idioma escolhido na UI: vale na hora para diálogos e erros, e fica
// gravado para o splash do próximo boot.
ipcMain.handle("iatexto:set-ui-lang", async (_event, lang) => {
  if (!UI_LANGS.includes(lang)) return;
  if (readAppConfig().uiLang !== lang) writeAppConfig({ uiLang: lang });
  catalogo = null;
});

// Escala da interface: degrau atual + lista, e troca vinda das
// Configurações (os atalhos de teclado passam direto pelo
// ``bindZoomShortcuts``).
// Releitura do arquivo de corpus pelo botão de recarregar da Etapa 01. Só
// as extensões que a Etapa 01 aceita: a ponte não serve para ler qualquer
// arquivo do disco.
const CORPUS_EXTENSIONS = [".txt", ".docx", ".json", ".csv", ".xlsx"];
ipcMain.handle("iatexto:read-corpus-file", async (_event, filePath) => {
  if (typeof filePath !== "string" || !CORPUS_EXTENSIONS.includes(path.extname(filePath).toLowerCase())) {
    return { error: "EXTENSION" };
  }
  try {
    return { name: path.basename(filePath), data: await fs.promises.readFile(filePath) };
  } catch (err) {
    return { error: err.code || String(err) };
  }
});

ipcMain.handle("iatexto:get-ui-zoom", async () => ({ zoom: uiZoom(), steps: UI_ZOOM_STEPS }));
ipcMain.handle("iatexto:set-ui-zoom", async (event, zoom) => {
  applyUiZoom(BrowserWindow.fromWebContents(event.sender), Number(zoom));
});

// Pré-carregamento do UMAP. Só grava; o backend lê ao subir. Devolve
// ``{enabled, running}``: a escolha gravada e a do backend em execução.
function estadoAquecerUmap() {
  return { enabled: aquecerUmap(), running: aquecerUmapNoBoot };
}
ipcMain.handle("iatexto:get-umap-warmup", async () => estadoAquecerUmap());
ipcMain.handle("iatexto:set-umap-warmup", async (_event, ligado) => {
  writeAppConfig({ aquecerUmap: ligado ? null : false });
  return estadoAquecerUmap();
});

// GPU (Configurações · Processamento). Instalar e cancelar só disparam:
// o progresso chega por ``iatexto:gpu-progress``.
ipcMain.handle("iatexto:get-gpu-state", async (_event, opcoes) => gpu.estado(opcoes || {}));
ipcMain.handle("iatexto:gpu-install", async () => gpu.instalar());
ipcMain.handle("iatexto:gpu-cancel", async () => gpu.cancelar());

// Remove o que foi baixado; se o backend estava na GPU, volta para a CPU.
ipcMain.handle("iatexto:gpu-remove", async () => {
  const naGpu = (await gpu.estado()).ativaNoBoot;
  gpu.remover();
  const restart = naGpu ? await restartBackend() : { ok: true };
  return { ...restart, estado: await gpu.estado() };
});

// Liga ou desliga a GPU: grava, reinicia o backend e pergunta a ele qual
// torch carregou. Ligada sem GPU que responda, ou com um backend que nem
// subiu (DLL do CUDA que derruba o processo, teste que trava), desfaz e
// volta para a CPU, devolvendo o motivo para a tela.
ipcMain.handle("iatexto:gpu-set-active", async (_event, ligada) => {
  gpu.definirAtiva(ligada);
  const restart = await restartBackend();
  const torch = restart.ok ? await consultarTorch() : null;
  if (!ligada || (torch && torch.gpuDisponivel)) {
    return { ...restart, torch, estado: await gpu.estado() };
  }
  const motivo = (torch && (torch.erro || torch.aviso)) || restart.reason || tr("errors.gpuSemResposta");
  return { ...(await voltarParaCpu(motivo)), torch };
});

// Desliga a GPU por falha e reinicia o backend na CPU. ``backendFora``
// avisa a tela quando nem a CPU subiu: aí não dá para dizer que voltou.
async function voltarParaCpu(motivo) {
  console.warn(`[iatexto] GPU desativada: ${motivo}`);
  gpu.desativarPorFalha(motivo);
  const restart = await restartBackend();
  return {
    ok: false,
    motivo,
    backendFora: !restart.ok,
    reason: restart.ok ? motivo : restart.reason,
    estado: await gpu.estado(),
  };
}

// ``GET /api/sistema/torch`` do backend em execução, ou ``null``.
function consultarTorch() {
  return getJsonDoBackend("/api/sistema/torch");
}

// Atualizador (Configurações · Sobre). Baixar só dispara: o progresso
// chega por ``iatexto:update-progress``. No modo ``link`` (dev, pasta sem
// permissão de escrita) baixar abre a página de download no navegador.
ipcMain.handle("iatexto:get-update-state", async () => atualizador.estado());
ipcMain.handle("iatexto:update-check", async () => atualizador.verificar());
ipcMain.handle("iatexto:update-cancel", async () => atualizador.cancelar());
ipcMain.handle("iatexto:update-set-auto", async (_event, ligada) => atualizador.definirAoAbrir(ligada === true));
ipcMain.handle("iatexto:update-download", async () => {
  const estado = atualizador.estado();
  if (estado.modo === "link") {
    await shell.openExternal(estado.paginaDeDownload);
    return estado;
  }
  return atualizador.baixar();
});

// "Reiniciar e instalar" e "Voltar para a versão anterior": recusa com uma
// etapa rodando (a troca fecha o backend), prepara o script e fecha a
// janela pelo caminho normal (a tela grava o pendente com o backend vivo;
// ``app.quit`` direto mataria o backend antes); o "closed" sai do app. O
// script é lançado antes de fechar e espera o app sair: se não der sinal,
// nada fecha.
async function trocarDeVersao(preparar) {
  const projetos = await getJsonDoBackend("/api/jobs");
  if (Array.isArray(projetos) && projetos.some((p) => p.status === "running")) return { ok: false, codigo: "processando" };
  if (!preparar() || !(await atualizador.lancarTroca())) return { ok: false, codigo: "naoPronta" };
  instalarAoSair = true;
  if (mainWindow) mainWindow.close();
  else app.quit();
  return { ok: true };
}

ipcMain.handle("iatexto:update-install", () => trocarDeVersao(() => atualizador.prepararTroca()));
ipcMain.handle("iatexto:update-revert", () => trocarDeVersao(() => atualizador.prepararVolta()));

// GET de uma rota do backend em execução, já em JSON, ou ``null``.
function getJsonDoBackend(rota) {
  return new Promise((resolve) => {
    const req = http.get(`${BACKEND_URL}${rota}`, { timeout: 30000 }, (res) => {
      let corpo = "";
      res.setEncoding("utf-8");
      res.on("data", (pedaco) => { corpo += pedaco; });
      res.on("end", () => {
        try {
          resolve(JSON.parse(corpo));
        } catch (_) {
          resolve(null);
        }
      });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
  });
}

// Pasta de projetos (workspace) — info + troca + restaurar padrão.
//
// ``get-workspace-info``: pasta efetiva atual + se é customizada +
// qual seria o default (pra UI do "restaurar padrão").
ipcMain.handle("iatexto:get-workspace-info", async () => {
  const eff = effectiveWorkspace();
  const def = portableDataDir
    ? path.join(portableDataDir, "projects")
    : path.join(os.homedir(), ".iatexto", "projects");
  return { dir: eff.dir, isCustom: eff.isCustom, defaultDir: def };
});

// ``choose-workspace``: diálogo nativo de pasta → grava no
// app-config.json → reinicia o backend em
// quente com a env nova. Os projetos da pasta antiga NÃO são movidos
// — a UI avisa.
ipcMain.handle("iatexto:choose-workspace", async () => {
  const win = BrowserWindow.getFocusedWindow();
  const res = await dialog.showOpenDialog(win, {
    title: tr("dialogs.chooseWorkspace"),
    properties: ["openDirectory", "createDirectory"],
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true };
  const dir = res.filePaths[0];
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
  } catch (e) {
    return { ok: false, reason: tr("errors.folderNotWritable", { error: e.message || e }) };
  }
  writeAppConfig({ workspaceDir: dir });
  const restart = await restartBackend();
  if (!restart.ok) return { ok: false, dir, reason: restart.reason };
  return { ok: true, dir };
});

// ``reset-workspace``: remove a customização e volta ao default
// (portátil ou ~/.iatexto/projects), reiniciando o backend.
ipcMain.handle("iatexto:reset-workspace", async () => {
  writeAppConfig({ workspaceDir: null });
  const eff = effectiveWorkspace();
  const restart = await restartBackend();
  if (!restart.ok) return { ok: false, reason: restart.reason };
  return { ok: true, dir: eff.dir };
});

// ----------------------------------------------------------------------
// "Salvar como" dos exports
// ----------------------------------------------------------------------
// Todo download do renderer (backend, Plotly, redes, arquivos gerados no
// front) passa pelo ``will-download``. Sem caminho definido, o Electron já
// abre a janela de salvar; aqui só escolhemos a pasta em que ela abre: a
// última escolhida no projeto aberto, senão a do arquivo original do
// corpus dele, senão a última pasta usada em qualquer projeto, senão
// Downloads. A pasta escolhida vale por projeto (pelo caminho do corpus):
// abrir outro projeto não leva os arquivos para a pasta do anterior.

// Caminho do arquivo do corpus do projeto aberto, enviado pelo renderer.
let origemDoExport = null;

ipcMain.handle("iatexto:set-export-source", async (_event, caminho) => {
  origemDoExport = typeof caminho === "string" && caminho ? caminho : null;
});

// ``dir`` se ele existe e é pasta; ``null`` em qualquer outro caso.
function pastaExistente(dir) {
  try {
    return dir && fs.statSync(dir).isDirectory() ? dir : null;
  } catch (_) {
    return null;
  }
}

// Quantos projetos a memória de pastas guarda (os mais recentes).
const MAX_PASTAS_POR_PROJETO = 50;

// Pasta em que a janela "Salvar como" abre.
function pastaPadraoDoExport() {
  const config = readAppConfig();
  const doProjeto = origemDoExport ? (config.exportDirsByProject || {})[origemDoExport] : null;
  return (
    pastaExistente(doProjeto) ||
    pastaExistente(origemDoExport && path.dirname(origemDoExport)) ||
    pastaExistente(config.lastExportDir) ||
    app.getPath("downloads")
  );
}

// Grava a pasta escolhida como a última em geral e a do projeto aberto.
function lembrarPastaDoExport(dir) {
  const config = readAppConfig();
  const porProjeto = { ...(config.exportDirsByProject || {}) };
  if (origemDoExport) {
    delete porProjeto[origemDoExport];
    porProjeto[origemDoExport] = dir;
  }
  const chaves = Object.keys(porProjeto);
  for (const chave of chaves.slice(0, Math.max(0, chaves.length - MAX_PASTAS_POR_PROJETO))) delete porProjeto[chave];
  writeAppConfig({ lastExportDir: dir, exportDirsByProject: porProjeto });
}

// Arquivos salvos nesta sessão: os únicos que o renderer pode pedir para
// abrir ou mostrar na pasta, para a ponte não virar um "abra
// qualquer caminho".
const arquivosSalvos = new Set();

// Liga a pasta padrão a cada download, grava a pasta escolhida quando o
// arquivo termina de salvar e avisa a janela, que mostra "Salvo · <nome>"
// com Abrir e Mostrar na pasta. Download cancelado não avisa.
function ligarSalvarComo() {
  session.defaultSession.on("will-download", (_event, item, webContents) => {
    item.setSaveDialogOptions({ defaultPath: path.join(pastaPadraoDoExport(), item.getFilename()) });
    item.once("done", (_e, estado) => {
      const caminho = item.getSavePath();
      if (estado !== "completed" || !caminho) return;
      lembrarPastaDoExport(path.dirname(caminho));
      arquivosSalvos.add(caminho);
      if (webContents && !webContents.isDestroyed()) {
        webContents.send("iatexto:download-concluido", { caminho, nome: path.basename(caminho) });
      }
    });
  });
}

// Abre um arquivo salvo no programa padrão. "" em sucesso, mensagem em
// falha (arquivo apagado ou movido, sem programa associado).
ipcMain.handle("iatexto:open-saved", async (_event, caminho) => {
  if (!arquivosSalvos.has(caminho)) return tr("errors.emptyPath");
  try {
    return await shell.openPath(caminho);
  } catch (e) {
    return e && e.message ? e.message : String(e);
  }
});

// Mostra um arquivo salvo selecionado no Explorer/Finder. Sem o arquivo
// (apagado ou movido), abre a pasta dele, se ainda existir.
ipcMain.handle("iatexto:show-saved", async (_event, caminho) => {
  if (!arquivosSalvos.has(caminho)) return tr("errors.emptyPath");
  try {
    if (fs.existsSync(caminho)) {
      shell.showItemInFolder(caminho);
      return "";
    }
    return await shell.openPath(path.dirname(caminho));
  } catch (e) {
    return e && e.message ? e.message : String(e);
  }
});

app.whenReady().then(ligarSalvarComo);
app.whenReady().then(bootstrap);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", stopBackend);

// Handler de clique no dock do macOS — reabre se todas as janelas
// foram fechadas.
app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) bootstrap();
});

// Garantia forte: se o Electron sair inesperadamente, mata o backend.
process.on("exit", stopBackend);
process.on("SIGINT", () => {
  stopBackend();
  process.exit(0);
});
