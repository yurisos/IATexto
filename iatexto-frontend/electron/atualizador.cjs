// electron/atualizador.cjs — atualizador do app portátil.
//
// Verifica o manifesto (``atualizacao.json``: endereço do site, que
// redireciona para o ``latest.json`` da release mais nova no GitHub),
// confere a assinatura ed25519, compara a versão do sistema atual,
// baixa o arquivo com o app aberto (retomável, sha256), extrai numa pasta
// de preparo ao lado da pasta do app (``<pasta>.atualizacao``) e, no
// "Reiniciar e instalar", lança o script de troca (``trocar-versao.ps1``
// ou ``.sh``), que age depois de o app fechar.
//
// A pasta de preparo fica FORA da pasta do app, para a troca ser só
// renomear no mesmo disco, e ao lado dela, para nada sair da pasta que a
// pessoa escolheu. Sem permissão de escrita ali (ou em dev), o modo é
// ``link``: avisa e abre a página de download no navegador.
//
// Erros vão para a tela como ``{ codigo, params }``; o texto mora no
// i18n (``settings.updates.errors.<codigo>``).

"use strict";

const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const manifesto = require("./manifesto.cjs");

const CONFIG = require("./atualizacao.json");
// A versão extraída ocupa algumas vezes o arquivo compactado; folga além disso.
const FATOR_EXTRAIDO = 4;
const FOLGA_BYTES = 500 * 1024 * 1024;
const INTERVALO_RELATO_MS = 250;
const TETO_CONSULTA_MS = 20000;
// A troca sai logo depois de ver a marca; a pasta de preparo só é apagada
// depois disso.
const ESPERA_LIMPEZA_MS = 20000;
// Prazo para o script de troca dar sinal de vida (a 1a linha do log).
const ESPERA_INICIO_TROCA_MS = 15000;

// Fábrica do módulo. ``versaoAtual``: a do app; ``idioma()``: o da
// interface (notas da versão); ``pastaDeLogs``: onde guardar o log da
// troca; ``nomeDaAnterior(nome, versao)``: nome da pasta da versão
// anterior; ``nomeDaDesfeita(nome, versao)``: o da versão deixada de lado
// ao voltar para a anterior; ``notificar`` recebe o estado a cada mudança.
function criarAtualizador({ isDev, versaoAtual, idioma, pastaDeLogs, nomeDaAnterior, nomeDaDesfeita, readAppConfig, writeAppConfig, notificar }) {
  const pastaDoApp = process.platform === "darwin" ? path.resolve(process.execPath, "..", "..", "..") : path.dirname(process.execPath);
  const exeRelativo = path.relative(pastaDoApp, process.execPath);
  const preparo = `${pastaDoApp}.atualizacao`;
  const arquivoEstado = path.join(preparo, "estado.json");
  const pastaExtraida = path.join(preparo, "extraido");
  const marca = path.join(preparo, "ok.json");
  const logDaTroca = path.join(preparo, "troca.log");
  // O site (redireciona para a release mais nova) e, se ele falhar, o
  // GitHub direto: a assinatura vale igual venha de onde vier.
  const enderecos = process.env.IATEXTO_URL_ATUALIZACAO
    ? [process.env.IATEXTO_URL_ATUALIZACAO]
    : [CONFIG.url, CONFIG.urlReserva].filter(Boolean);

  let fase = "parado";
  let disponivel = null;
  let tarefa = null;
  let erro = null;
  let trocaPreparada = null;

  // Estado para a tela.
  function estado() {
    return {
      fase,
      versaoAtual,
      modo: modo(),
      aoAbrir: readAppConfig().verificarAtualizacoes !== false,
      disponivel: disponivel && {
        versao: disponivel.versao,
        bytes: disponivel.bytes,
        notas: manifesto.notasNoIdioma(disponivel.manifesto, idioma()),
      },
      recebido: tarefa?.recebido ?? 0,
      total: tarefa?.total ?? 0,
      erro,
      falhou: readAppConfig().atualizacaoFalhou || null,
      desfeita: readAppConfig().versaoDesfeita || null,
      anterior: modo() === "completo" ? versaoAnterior()?.versao || null : null,
      paginaDeDownload: CONFIG.paginaDeDownload,
    };
  }

  function relatar() {
    notificar(estado());
  }

  function mudar(novaFase) {
    fase = novaFase;
    relatar();
  }

  // ``completo`` (baixa e instala) ou ``link`` (só avisa): em dev, ou sem
  // como escrever ao lado da pasta do app (ex.: Program Files, app
  // translocation do mac).
  let modoEmCache;
  function modo() {
    if (modoEmCache) return modoEmCache;
    modoEmCache = isDev || !CONFIG.chavePublica || !podeEscreverAoLado() ? "link" : "completo";
    return modoEmCache;
  }

  // Testa a escrita sem deixar rastro: a pasta de preparo criada só para
  // o teste é apagada em seguida.
  function podeEscreverAoLado() {
    const teste = path.join(preparo, `.teste-${process.pid}`);
    const existia = fs.existsSync(preparo);
    try {
      fs.mkdirSync(preparo, { recursive: true });
      fs.writeFileSync(teste, "");
      fs.rmSync(teste, { force: true });
      if (!existia) fs.rmdirSync(preparo);
      return true;
    } catch (_) {
      return false;
    }
  }

  function lerEstadoPreparado() {
    try {
      return JSON.parse(fs.readFileSync(arquivoEstado, "utf-8"));
    } catch (_) {
      return null;
    }
  }

  // Consulta o manifesto em cada endereço, em ordem, até um responder com
  // forma e assinatura válidas; sem nenhum, o erro do último.
  async function buscarManifesto() {
    let falha;
    for (const url of enderecos) {
      try {
        return await buscarManifestoEm(url);
      } catch (e) {
        falha = e;
      }
    }
    throw falha;
  }

  // Consulta o manifesto num endereço e confere forma e assinatura.
  async function buscarManifestoEm(url) {
    const resposta = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TETO_CONSULTA_MS) });
    if (!resposta.ok) throw Object.assign(new Error(`HTTP ${resposta.status}`), { codigo: "consulta", params: { motivo: `HTTP ${resposta.status}` } });
    const dados = await resposta.json();
    if (manifesto.problemasDoManifesto(dados).length || !manifesto.assinaturaValida(dados, CONFIG.chavePublica)) {
      throw Object.assign(new Error("assinatura"), { codigo: "assinatura" });
    }
    return dados;
  }

  // Verifica se há versão nova para este sistema. ``automatico``: a
  // verificação ao abrir, que não mostra erro de rede (sem internet é
  // normal).
  async function verificar({ automatico = false } = {}) {
    if (tarefa || fase === "verificando" || fase === "pronta") return estado();
    erro = null;
    mudar("verificando");
    try {
      const dados = await buscarManifesto();
      const entrada = manifesto.entradaMaisNova(dados, versaoAtual);
      disponivel = entrada && { ...entrada, manifesto: dados };
      const preparado = lerEstadoPreparado();
      if (!entrada) mudar("atualizado");
      else if (preparado?.versao === entrada.versao && fs.existsSync(preparado.pasta)) mudar("pronta");
      else mudar("disponivel");
    } catch (e) {
      erro = automatico ? null : { codigo: e.codigo || "consulta", params: e.params || { motivo: e.message } };
      mudar("parado");
    }
    return estado();
  }

  async function bytesLivres() {
    try {
      const s = await fs.promises.statfs(preparo);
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

  // Baixa para ``.part``, retomando do que existe, e renomeia ao terminar.
  async function baixarArquivo(destino, sinal) {
    const parcial = `${destino}.part`;
    let inicio = tamanhoDe(parcial);
    if (inicio > disponivel.bytes) {
      fs.rmSync(parcial, { force: true });
      inicio = 0;
    }
    const resposta = await fetch(disponivel.url, { headers: inicio ? { Range: `bytes=${inicio}-` } : {}, signal: sinal });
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
    await pipeline(Readable.fromWeb(resposta.body), contador, fs.createWriteStream(parcial, { flags: inicio ? "a" : "w" }), { signal: sinal });
    fs.renameSync(parcial, destino);
  }

  // sha256 do arquivo contra o manifesto assinado; o errado é apagado.
  async function conferir(arquivo) {
    const hash = crypto.createHash("sha256");
    await pipeline(fs.createReadStream(arquivo), hash);
    if (hash.digest("hex") !== disponivel.sha256) {
      fs.rmSync(arquivo, { force: true });
      throw Object.assign(new Error("sha256"), { codigo: "sha256" });
    }
  }

  // Programa e argumentos que extraem o arquivo do sistema: 7za (levado
  // no app) no Windows, tar no Linux, ditto no mac.
  function comandoDeExtracao(arquivo, destino) {
    if (process.platform === "win32") return [path.join(process.resourcesPath, "7za.exe"), ["x", "-y", `-o${destino}`, arquivo]];
    if (process.platform === "darwin") return ["/usr/bin/ditto", ["-x", "-k", arquivo, destino]];
    return ["tar", ["-xzf", arquivo, "-C", destino]];
  }

  // Extrai em ``extraido/`` e confere que a pasta única de dentro é um
  // IATexto da versão anunciada (exe presente, versão do package.json).
  async function extrair(arquivo) {
    fs.rmSync(pastaExtraida, { recursive: true, force: true });
    fs.mkdirSync(pastaExtraida, { recursive: true });
    const [programa, args] = comandoDeExtracao(arquivo, pastaExtraida);
    await new Promise((resolve, reject) => {
      const proc = spawn(programa, args, { windowsHide: true, stdio: "ignore" });
      proc.on("error", reject);
      proc.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`extração saiu com ${code}`))));
    }).catch((e) => {
      throw Object.assign(e, { codigo: "extrair", params: { motivo: e.message } });
    });
    const itens = fs.readdirSync(pastaExtraida);
    const pasta = itens.length === 1 ? path.join(pastaExtraida, itens[0]) : null;
    if (!pasta || !fs.existsSync(path.join(pasta, exeRelativo)) || versaoExtraida(pasta) !== disponivel.versao) {
      throw Object.assign(new Error("conteúdo"), { codigo: "conteudo" });
    }
    return pasta;
  }

  // Versão gravada no package.json de dentro do app.asar extraído (o fs
  // do Electron lê dentro do asar).
  function versaoExtraida(pasta) {
    const recursos = process.platform === "darwin" ? path.join(pasta, "Contents", "Resources") : path.join(pasta, "resources");
    try {
      return JSON.parse(fs.readFileSync(path.join(recursos, "app.asar", "package.json"), "utf-8")).version;
    } catch (_) {
      return null;
    }
  }

  // Baixa, confere e extrai em segundo plano; a tela acompanha pelo
  // ``notificar``. No modo ``link`` não faz nada (quem chama abre o site).
  function baixar() {
    if (modo() !== "completo" || tarefa || fase !== "disponivel") return estado();
    const controle = new AbortController();
    tarefa = { recebido: 0, total: disponivel.bytes, controle };
    erro = null;
    const arquivo = path.join(preparo, disponivel.arquivo);
    (async () => {
      fs.mkdirSync(preparo, { recursive: true });
      fs.rmSync(arquivoEstado, { force: true });
      const falta = fs.existsSync(arquivo) ? 0 : disponivel.bytes - tamanhoDe(`${arquivo}.part`);
      const preciso = falta + disponivel.bytes * FATOR_EXTRAIDO + FOLGA_BYTES;
      const livres = await bytesLivres();
      if (livres !== null && livres < preciso) {
        throw Object.assign(new Error("espaço"), { codigo: "espaco", params: { precisaGb: (preciso / 1e9).toFixed(1), livresGb: (livres / 1e9).toFixed(1) } });
      }
      if (!fs.existsSync(arquivo)) {
        mudar("baixando");
        await baixarArquivo(arquivo, controle.signal);
      }
      mudar("conferindo");
      await conferir(arquivo);
      mudar("extraindo");
      const pasta = await extrair(arquivo);
      fs.rmSync(arquivo, { force: true });
      fs.writeFileSync(arquivoEstado, JSON.stringify({ versao: disponivel.versao, pasta }));
      tarefa = null;
      mudar("pronta");
    })().catch((e) => {
      tarefa = null;
      if (controle.signal.aborted) return mudar("disponivel");
      erro = { codigo: e.codigo || "download", params: e.params || { motivo: e.message } };
      mudar("disponivel");
    });
    return estado();
  }

  // Interrompe o download; o ``.part`` fica para retomar.
  function cancelar() {
    if (tarefa) tarefa.controle.abort();
    return estado();
  }

  // Copia o script de troca para a pasta de preparo e zera marca e log.
  function copiarScript() {
    const windows = process.platform === "win32";
    fs.mkdirSync(preparo, { recursive: true });
    const script = path.join(preparo, windows ? "trocar-versao.ps1" : "trocar-versao.sh");
    const texto = fs.readFileSync(path.join(__dirname, path.basename(script)), "utf-8");
    // O PowerShell 5.1 só lê UTF-8 (acentos dos caminhos e do log) com BOM.
    fs.writeFileSync(script, windows ? `\ufeff${texto}` : texto, { mode: 0o755 });
    fs.rmSync(marca, { force: true });
    fs.rmSync(logDaTroca, { force: true });
    return script;
  }

  // Pasta irmã da do app, pelo nome guardado na configuração.
  const irma = (nome) => path.join(path.dirname(pastaDoApp), nome);

  // Guarda o que ``lancarTroca`` precisa para instalar a versão pronta. A
  // configuração (que viaja com ``userdata/``) passa a apontar para a nova
  // versão anterior; a de antes, e a de uma volta, ficam para descartar
  // depois que a troca der certo: fica só uma versão anterior.
  function prepararTroca() {
    const preparado = lerEstadoPreparado();
    if (fase !== "pronta" || !preparado || !fs.existsSync(preparado.pasta)) return false;
    const script = copiarScript();
    const anterior = nomeDaAnterior(path.basename(pastaDoApp), versaoAtual);
    const cfg = readAppConfig();
    const descartar = [cfg.pastaAnterior, cfg.pastaDesfeita].filter((n) => n && n !== anterior);
    writeAppConfig({ pastaAnterior: anterior, pastaDesfeita: null, versaoDesfeita: null, pastasADescartar: descartar });
    trocaPreparada = { script, nova: preparado.pasta, anterior: irma(anterior), versao: preparado.versao };
    return true;
  }

  // Versão anterior guardada ao lado (``{ versao, pasta }``) ou ``null``.
  // Lida uma vez: só muda numa troca, que fecha o app.
  let anteriorEmCache;
  function versaoAnterior() {
    if (anteriorEmCache !== undefined) return anteriorEmCache;
    const nome = readAppConfig().pastaAnterior;
    const pasta = nome && irma(nome);
    const versao = pasta && fs.existsSync(path.join(pasta, exeRelativo)) ? versaoExtraida(pasta) : null;
    anteriorEmCache = versao ? { versao, pasta } : null;
    return anteriorEmCache;
  }

  // Prepara a volta para a versão anterior: a mesma troca, com os papéis
  // invertidos (a atual vai para a pasta "desfeita"). Dados que a versão
  // anterior tenha criado, se aberta à parte, são postos de lado, nunca
  // apagados: o script não junta duas ``userdata/``.
  function prepararVolta() {
    const alvo = versaoAnterior();
    if (!alvo || tarefa || modo() !== "completo") return false;
    const script = copiarScript();
    const dadosNoAlvo = path.join(alvo.pasta, "userdata");
    if (process.platform !== "darwin" && fs.existsSync(dadosNoAlvo)) fs.renameSync(dadosNoAlvo, `${dadosNoAlvo}-${Date.now()}`);
    const desfeita = nomeDaDesfeita(path.basename(pastaDoApp), versaoAtual);
    writeAppConfig({ pastaAnterior: null, pastaDesfeita: desfeita, versaoDesfeita: versaoAtual });
    trocaPreparada = { script, nova: alvo.pasta, anterior: irma(desfeita), versao: alvo.versao };
    return true;
  }

  // Apaga as versões anteriores marcadas para descarte (depois de uma
  // troca que deu certo). Pasta com ``userdata/`` dentro (aberta à parte)
  // fica: tem dados de alguém.
  function descartarPastasVelhas() {
    const nomes = readAppConfig().pastasADescartar || [];
    if (!nomes.length) return;
    writeAppConfig({ pastasADescartar: null });
    for (const nome of nomes) {
      const pasta = irma(nome);
      if (path.basename(nome) !== nome || pasta === pastaDoApp || fs.existsSync(path.join(pasta, "userdata"))) continue;
      fs.rm(pasta, { recursive: true, force: true }, () => {});
    }
  }

  // Lança o script de troca com o app ainda aberto (ele espera este
  // processo sair antes de mexer em qualquer coisa) e resolve com ``true``
  // quando o script grava a primeira linha do log. Sem esse sinal o app
  // não fecha: melhor um erro na tela que fechar sem trocar.
  async function lancarTroca() {
    if (!trocaPreparada) return false;
    const t = trocaPreparada;
    if (process.platform === "win32") {
      lancarNoWindows([
        "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", t.script,
        "-Atual", pastaDoApp, "-Nova", t.nova, "-Anterior", t.anterior, "-Exe", exeRelativo,
        "-AppPid", String(process.pid), "-Marca", marca, "-Log", logDaTroca, "-Versao", t.versao,
      ]);
    } else {
      const moverDados = process.platform === "darwin" ? "0" : "1";
      spawn("/bin/sh", [t.script, pastaDoApp, t.nova, t.anterior, exeRelativo, String(process.pid), marca, logDaTroca, t.versao, moverDados],
        { detached: true, stdio: "ignore", cwd: preparo }).unref();
    }
    const limite = Date.now() + ESPERA_INICIO_TROCA_MS;
    while (Date.now() < limite) {
      if (fs.existsSync(logDaTroca)) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }

  // PowerShell por ``cmd /c start``. Lançado direto pelo Electron ele não
  // serve: destacado (sem console) sai com 0 sem rodar o script; preso ao
  // app, morre junto quando o app fecha. O ``cmd`` não vai destacado: assim
  // ganha um console oculto, herdado pelo PowerShell e pelo app reaberto
  // (destacado, o Windows abriria um terminal visível, que ``-WindowStyle
  // Hidden`` não esconde no Terminal do Windows). Caminhos vão entre aspas
  // (o Windows não aceita aspas em nome de arquivo; "&", "(" e acentos
  // passam, conferido).
  function lancarNoWindows(argumentos) {
    const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const linha = `/d /s /c "start "" /b ${[powershell, ...argumentos].map((a) => `"${a}"`).join(" ")}"`;
    spawn(process.env.ComSpec || "cmd.exe", [linha], { stdio: "ignore", windowsHide: true, cwd: preparo, windowsVerbatimArguments: true }).unref();
  }

  // No boot, depois de o backend responder. Aberto pela troca: grava a
  // marca (a troca dá certo), descarta versões anteriores velhas e apaga
  // a preparação logo depois, guardando o log. Reaberto pelo desfazer:
  // registra a versão que não abriu (numa instalação) ou avisa que a volta
  // não deu certo. Fora isso, apaga preparação velha (versão já instalada).
  function aoSubir() {
    const marcaPedida = process.env.IATEXTO_MARCA_ATUALIZACAO;
    const falhou = process.env.IATEXTO_ATUALIZACAO_FALHOU;
    delete process.env.IATEXTO_MARCA_ATUALIZACAO;
    delete process.env.IATEXTO_ATUALIZACAO_FALHOU;
    if (marcaPedida) {
      try {
        fs.writeFileSync(marcaPedida, JSON.stringify({ versao: versaoAtual }));
      } catch (_) {
        /* sem a marca, a troca volta para a anterior */
      }
      writeAppConfig({ atualizacaoFalhou: null });
      setTimeout(() => {
        limparPreparo();
        descartarPastasVelhas();
      }, ESPERA_LIMPEZA_MS).unref?.();
      return;
    }
    if (falhou && manifesto.compararVersoes(falhou, versaoAtual) > 0) {
      writeAppConfig({ atualizacaoFalhou: falhou });
      erro = { codigo: "trocaFalhou", params: { versao: falhou } };
    } else if (falhou) {
      writeAppConfig({ versaoDesfeita: null });
      erro = { codigo: "voltaFalhou", params: { versao: falhou, atual: versaoAtual } };
    }
    const preparado = lerEstadoPreparado();
    if (fs.existsSync(preparo) && preparado && manifesto.compararVersoes(preparado.versao, versaoAtual) <= 0) limparPreparo();
  }

  // Guarda o log da troca em ``logs/`` e apaga a pasta de preparo.
  function limparPreparo() {
    try {
      if (fs.existsSync(logDaTroca)) fs.copyFileSync(logDaTroca, path.join(pastaDeLogs, "atualizacao.log"));
    } catch (_) {
      /* o log é só para diagnóstico */
    }
    fs.rm(preparo, { recursive: true, force: true }, () => {});
  }

  // Liga ou desliga a verificação ao abrir (padrão: ligada).
  function definirAoAbrir(ligada) {
    writeAppConfig({ verificarAtualizacoes: ligada ? null : false });
    return estado();
  }

  return { estado, verificar, baixar, cancelar, prepararTroca, prepararVolta, lancarTroca, aoSubir, definirAoAbrir };
}

module.exports = { criarAtualizador };
