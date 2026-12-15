// electron/backend-spawner.cjs — utility process que é dono do
// processo filho do backend.
//
// Por que um processo separado: ``child_process.spawn`` no Windows pode
// bloquear seu chamador por vários segundos enquanto o image-loader do
// SO pagina um exe grande para a memória. Nosso bundle PyInstaller tem
// ~1.2 GB espalhados por centenas de DLLs/.pyds — o spawn da primeira
// execução congela o event loop do chamador o suficiente para o
// renderer do Chromium perder o IPC e o Windows marcar o splash como
// "Não respondendo".
//
// Solução: ``app.utilityProcess.fork`` roda ESTE módulo no próprio
// isolate V8. Fazemos o spawn síncrono aqui, completamente fora do
// caminho crítico do processo principal. O processo principal fala com
// a gente via ``postMessage`` — puramente assíncrono — para o renderer
// do splash ficar responsivo durante todo o cold start.
//
// Protocolo:
//   pai → aqui:  { type: "start", exe, env }
//   aqui → pai:  { type: "started", pid }            no spawn ok
//   aqui → pai:  { type: "error", message }          em falha
//   aqui → pai:  { type: "exit", code, signal }      quando o filho sai
//   pai → aqui:  { type: "stop" }                    ao fechar o app

"use strict";

const { spawn } = require("child_process");
const fs = require("node:fs");
const path = require("node:path");

let child = null;
let logFd = null;

process.parentPort.on("message", (msg) => {
  const data = msg.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "start") {
    handleStart(data);
  } else if (data.type === "stop") {
    handleStop();
  }
});

function handleStart({ exe, env, logPath }) {
  if (child) {
    process.parentPort.postMessage({
      type: "error",
      message: "backend already running",
    });
    return;
  }
  if (!fs.existsSync(exe)) {
    process.parentPort.postMessage({
      type: "error",
      message: `backend executable not found: ${exe}`,
    });
    return;
  }

  // Abre o arquivo de log aqui (no worker) — tira o I/O síncrono do
  // processo principal. Modo append para que múltiplas execuções se
  // empilhem.
  try {
    if (logPath) {
      const logDir = path.dirname(logPath);
      fs.mkdirSync(logDir, { recursive: true });
      logFd = fs.openSync(logPath, "a");
      fs.writeSync(
        logFd,
        `\n=== ${new Date().toISOString()} · spawn ${exe} ===\n`,
      );
    }
  } catch (err) {
    process.parentPort.postMessage({
      type: "error",
      message: `cannot open log: ${err.message}`,
    });
    return;
  }

  try {
    child = spawn(exe, [], {
      env: { ...process.env, ...env },
      stdio: logFd
        ? ["ignore", logFd, logFd]
        : ["ignore", "ignore", "ignore"],
      windowsHide: true,
    });
  } catch (err) {
    process.parentPort.postMessage({
      type: "error",
      message: `spawn failed: ${err.message}`,
    });
    return;
  }

  process.parentPort.postMessage({ type: "started", pid: child.pid });

  child.on("exit", (code, signal) => {
    process.parentPort.postMessage({ type: "exit", code, signal });
    if (logFd != null) {
      try {
        fs.closeSync(logFd);
      } catch (_) {
        /* melhor esforço */
      }
      logFd = null;
    }
    child = null;
  });
  child.on("error", (err) => {
    process.parentPort.postMessage({
      type: "error",
      message: `child error: ${err.message}`,
    });
  });
}

function handleStop() {
  if (!child) return;
  try {
    child.kill();
  } catch (err) {
    process.parentPort.postMessage({
      type: "error",
      message: `kill failed: ${err.message}`,
    });
  }
  child = null;
  if (logFd != null) {
    try {
      fs.closeSync(logFd);
    } catch (_) {
      /* best effort */
    }
    logFd = null;
  }
}

// Se o pai morre, leva o filho junto.
process.on("disconnect", handleStop);
process.on("exit", handleStop);
