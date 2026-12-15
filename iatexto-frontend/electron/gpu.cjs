// electron/gpu.cjs — suporte a GPU (NVIDIA) para a Etapa 05.
//
// O backend empacotado carrega o PyTorch de uma pasta ao lado do exe
// (``torch-cpu/``, ver ``iatexto/packaging/rthook_torch_externo.py``).
// Para a GPU, este módulo baixa do servidor oficial do PyTorch o wheel
// CUDA da MESMA versão (``torch-cuda.json``: URL, sha256 e tamanhos),
// descompacta em ``userdata/torch/<versão>``, dentro da pasta do app
// (portátil: nada fica fora dela), e, com a GPU ativada, a passa ao backend por
// ``IATEXTO_TORCH_DIR``.
//
// Estado: a placa vem do ``nvidia-smi``, sem depender do torch; o que foi
// instalado vem do disco; a escolha (``gpuAtiva``) do app-config.json.
// Se a GPU funciona quem diz é o backend em execução
// (``GET /api/sistema/torch``), consultado pelo main depois de reiniciar.
//
// Erros vão para a tela como ``{ codigo, params }``; o texto mora no
// i18n (``settings.gpu.erros.<codigo>``).

"use strict";

const { execFile, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const PACOTE = require("./torch-cuda.json");
const NOME = `${PACOTE.versao}+${PACOTE.variante}`;
// Folga além do download e da pasta instalada, para o disco não encher.
const FOLGA_BYTES = 500 * 1024 * 1024;
// Intervalo mínimo entre dois relatos de progresso para a tela.
const INTERVALO_RELATO_MS = 250;

// Fábrica do módulo. ``raiz`` é a pasta das versões instaladas (no app
// portátil, ``userdata/torch``); ``readAppConfig``/``writeAppConfig`` são
// os do main; ``notificar`` recebe o estado leve (sem a placa) a cada
// mudança.
function criarGpu({ isDev, raiz, readAppConfig, writeAppConfig, notificar }) {
  const pastaFinal = path.join(raiz, NOME);
  const arquivoWhl = path.join(raiz, `torch-${NOME}.whl`);
  let tarefa = null;
  let erro = null;
  let ativaNoBoot = false;
  let placaEmCache;

  // Estado sem consultar a placa: o que muda durante uma instalação.
  function estadoLeve() {
    return {
      tarefa: tarefa && { tipo: tarefa.tipo, recebido: tarefa.recebido, total: tarefa.total },
      erro,
      instalado: instalado(),
      ativa: ativa(),
      ativaNoBoot,
    };
  }

  function relatar() {
    notificar(estadoLeve());
  }

  // Estado completo para a aba Processamento.
  async function estado({ redetectar = false } = {}) {
    if (redetectar || placaEmCache === undefined) placaEmCache = await detectarPlaca();
    return {
      ...estadoLeve(),
      dev: isDev,
      placa: placaEmCache,
      pacote: { versao: NOME, bytes: PACOTE.bytes, bytesInstalado: PACOTE.bytesInstalado },
      pasta: pastaFinal,
      outrasVersoes: outrasVersoes(),
    };
  }

  // Placa NVIDIA pelo ``nvidia-smi`` (vem com o driver), ou ``null``. O
  // wheel do ``torch-cuda.json`` é ``win_amd64`` e a descompactação usa o
  // ``tar.exe`` do Windows: fora de Windows x64 não há o que instalar, e a
  // placa é dada como ausente.
  function detectarPlaca() {
    if (process.platform !== "win32" || process.arch !== "x64") return Promise.resolve(null);
    return new Promise((resolve) => {
      execFile(
        "nvidia-smi",
        ["--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"],
        { timeout: 8000, windowsHide: true },
        (err, stdout) => {
          if (err) return resolve(null);
          const [nome, memoria, driver] = String(stdout).split(/\r?\n/)[0].split(",").map((s) => s.trim());
          resolve(nome ? { nome, vramMb: Number(memoria) || null, driver: driver || null } : null);
        },
      );
    });
  }

  // Versão gravada no ``torch/version.py`` de uma pasta, sem importar nada.
  function versaoDaPasta(pasta) {
    try {
      const texto = fs.readFileSync(path.join(pasta, "torch", "version.py"), "utf-8");
      const achado = texto.match(/^__version__\s*=\s*['"]([^'"]+)['"]/m);
      return achado ? achado[1] : null;
    } catch (_) {
      return null;
    }
  }

  function instalado() {
    return versaoDaPasta(pastaFinal) === NOME;
  }

  function ativa() {
    return !isDev && readAppConfig().gpuAtiva === true && instalado();
  }

  // Pastas de versões anteriores (o app atualizou o torch): só ocupam disco.
  function outrasVersoes() {
    try {
      return fs.readdirSync(raiz, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== NOME)
        .map((e) => e.name);
    } catch (_) {
      return [];
    }
  }

  // Env do backend: a pasta CUDA só quando ativada e instalada. Guarda com
  // que escolha o backend subiu, para a tela dizer quando falta reiniciar.
  function envDoBackend() {
    ativaNoBoot = ativa();
    return ativaNoBoot ? { IATEXTO_TORCH_DIR: pastaFinal } : {};
  }

  // Bytes livres no disco da pasta, ou ``null`` se não der para medir.
  async function bytesLivres() {
    try {
      const s = await fs.promises.statfs(raiz);
      return s.bavail * s.bsize;
    } catch (_) {
      return null;
    }
  }

  function tamanhoDe(arquivo) {
    try {
      return fs.statSync(arquivo).size;
    } catch (_) {
      return 0;
    }
  }

  // Baixa o wheel para ``.part``, retomando do que já existe, e renomeia
  // ao terminar. Relata o progresso no máximo a cada INTERVALO_RELATO_MS.
  async function baixar(sinal) {
    const parcial = `${arquivoWhl}.part`;
    let inicio = tamanhoDe(parcial);
    if (inicio > PACOTE.bytes) {
      fs.rmSync(parcial, { force: true });
      inicio = 0;
    }
    const resposta = await fetch(PACOTE.url, {
      headers: inicio ? { Range: `bytes=${inicio}-` } : {},
      signal: sinal,
    });
    if (resposta.status !== 200 && resposta.status !== 206) {
      throw Object.assign(new Error(`HTTP ${resposta.status}`), { codigo: "download", params: { motivo: `HTTP ${resposta.status}` } });
    }
    if (resposta.status === 200) inicio = 0;
    tarefa.recebido = inicio;
    let ultimo = 0;
    const contador = new Transform({
      transform(pedaco, _enc, cb) {
        tarefa.recebido += pedaco.length;
        if (Date.now() - ultimo > INTERVALO_RELATO_MS) {
          ultimo = Date.now();
          relatar();
        }
        cb(null, pedaco);
      },
    });
    await pipeline(
      Readable.fromWeb(resposta.body),
      contador,
      fs.createWriteStream(parcial, { flags: inicio ? "a" : "w" }),
      { signal: sinal },
    );
    fs.renameSync(parcial, arquivoWhl);
  }

  // sha256 do wheel; o arquivo errado é apagado para a próxima tentativa.
  async function conferir() {
    const hash = crypto.createHash("sha256");
    await pipeline(fs.createReadStream(arquivoWhl), hash);
    if (hash.digest("hex") !== PACOTE.sha256) {
      fs.rmSync(arquivoWhl, { force: true });
      throw Object.assign(new Error("sha256"), { codigo: "sha256" });
    }
  }

  // Descompacta o wheel (um zip) com o ``tar.exe`` do Windows numa pasta
  // temporária e só a põe no lugar se a versão bater.
  async function descompactar() {
    const temporaria = `${pastaFinal}.tmp`;
    fs.rmSync(temporaria, { recursive: true, force: true });
    fs.mkdirSync(temporaria, { recursive: true });
    const tar = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
    await new Promise((resolve, reject) => {
      const proc = spawn(tar, ["-xf", arquivoWhl, "-C", temporaria], { windowsHide: true });
      proc.on("error", reject);
      proc.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`tar saiu com ${code}`))));
    }).catch((e) => {
      throw Object.assign(e, { codigo: "descompactar", params: { motivo: e.message } });
    });
    if (versaoDaPasta(temporaria) !== NOME) {
      throw Object.assign(new Error("versão"), { codigo: "versao" });
    }
    fs.rmSync(pastaFinal, { recursive: true, force: true });
    fs.renameSync(temporaria, pastaFinal);
    fs.rmSync(arquivoWhl, { force: true });
    for (const antiga of outrasVersoes()) fs.rmSync(path.join(raiz, antiga), { recursive: true, force: true });
  }

  // Instala em segundo plano: espaço, download, conferência, descompactação.
  // Não espera o fim (a tela acompanha pelo ``notificar``); outra chamada
  // durante uma instalação não faz nada.
  function instalar() {
    if (isDev || tarefa || instalado()) return estadoLeve();
    const controle = new AbortController();
    tarefa = { tipo: "espaco", recebido: 0, total: PACOTE.bytes, controle };
    erro = null;
    relatar();
    (async () => {
      fs.mkdirSync(raiz, { recursive: true });
      const falta = fs.existsSync(arquivoWhl) ? 0 : PACOTE.bytes - tamanhoDe(`${arquivoWhl}.part`);
      const preciso = falta + PACOTE.bytesInstalado + FOLGA_BYTES;
      const livres = await bytesLivres();
      if (livres !== null && livres < preciso) {
        throw Object.assign(new Error("espaço"), {
          codigo: "espaco",
          params: { precisaGb: (preciso / 1e9).toFixed(1), livresGb: (livres / 1e9).toFixed(1) },
        });
      }
      if (!fs.existsSync(arquivoWhl)) {
        tarefa.tipo = "baixando";
        tarefa.recebido = tamanhoDe(`${arquivoWhl}.part`);
        relatar();
        await baixar(controle.signal);
      }
      tarefa.tipo = "conferindo";
      relatar();
      await conferir();
      tarefa.tipo = "instalando";
      relatar();
      await descompactar();
    })()
      .catch((e) => {
        if (controle.signal.aborted) return;
        erro = { codigo: e.codigo || "download", params: e.params || { motivo: e.message } };
      })
      .finally(() => {
        tarefa = null;
        relatar();
      });
    return estadoLeve();
  }

  // Interrompe o download; o ``.part`` fica para retomar depois.
  function cancelar() {
    if (tarefa) tarefa.controle.abort();
    tarefa = null;
    relatar();
    return estadoLeve();
  }

  // Apaga tudo o que foi baixado (esta versão e as anteriores) e desativa.
  // Quem chama reinicia o backend se ele subiu com a GPU.
  function remover() {
    cancelar();
    writeAppConfig({ gpuAtiva: null });
    fs.rmSync(raiz, { recursive: true, force: true });
    erro = null;
    relatar();
    return estadoLeve();
  }

  // Grava a escolha; vale no próximo boot do backend.
  function definirAtiva(ligada) {
    if (ligada) erro = null;
    writeAppConfig({ gpuAtiva: ligada ? true : null });
  }

  // Se o backend em execução subiu com o torch CUDA.
  function subiuNaGpu() {
    return ativaNoBoot;
  }

  // Trava de segurança: o backend com a GPU não subiu, não respondeu ou
  // morreu. Desliga a GPU no app-config (o próximo boot já vem na CPU,
  // mesmo que o app seja fechado agora) e guarda o motivo para a aba.
  function desativarPorFalha(motivo) {
    writeAppConfig({ gpuAtiva: null });
    erro = { codigo: "falhou", params: { motivo: motivo || "?" } };
    relatar();
  }

  return { estado, envDoBackend, instalar, cancelar, remover, definirAtiva, subiuNaGpu, desativarPorFalha };
}

module.exports = { criarGpu };
