// app_settings.jsx — modal "Configurações": o que é do app, não do projeto.
//
// Abre pela engrenagem do topbar. Cada seção é uma aba da navegação
// lateral, para nenhuma virar uma página rolando.
//
// Nada aqui mexe no state de projeto: idioma da UI vai para o
// localStorage (``setUiLanguage``), a pasta de projetos, a escala da
// interface, o pré-carregamento do UMAP e a GPU para o
// ``app-config.json`` do Electron (``userdata/`` no portátil), e o
// layout das telas (larguras de colunas) para o localStorage.

import React, { useCallback, useEffect, useState } from "react";
import { useLayer } from "./layers.js";
import { useTranslation } from "react-i18next";
import { version as APP_VERSION } from "../package.json";
import api from "./api.js";
import { LanguageSelector } from "./i18n/LanguageSelector.jsx";
import { Toggle } from "./orchestration/primitives.jsx";
import { useDialogs } from "./ui_dialogs.jsx";
import { resetLayout } from "./ui_prefs.js";

const SECOES = ["general", "storage", "updates", "about"];

// Modal com navegação lateral; fecha no Esc, no clique fora e em Fechar.
export function SettingsModal({ onClose, initialSection = "general" }) {
  const { t } = useTranslation("app");
  const [secao, setSecao] = useState(initialSection);

  useLayer(onClose);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="modal-header">
          <h2 id="settings-title" className="modal-title">{t("settings.title")}</h2>
        </div>
        <div className="settings-layout">
          <nav className="settings-nav" aria-label={t("settings.title")}>
            {SECOES.map((id) => (
              <button
                key={id}
                type="button"
                className={secao === id ? "active" : ""}
                aria-current={secao === id ? "page" : undefined}
                onClick={() => setSecao(id)}
              >
                {t(`settings.sections.${id}`)}
              </button>
            ))}
          </nav>
          <div className="settings-main">
            {secao === "general" && <GeneralSection />}
            {secao === "storage" && <StorageSection />}
            {secao === "updates" && <UpdatesSection />}
            {secao === "about" && <AboutSection />}
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>{t("settings.close")}</button>
        </div>
      </div>
    </div>
  );
}

// Grupo rotulado de uma seção: título (com link de ação opcional ao
// lado), conteúdo e dica opcional.
function SettingsGroup({ title, action, hint, children }) {
  return (
    <section className="settings-group">
      <h3 className="settings-group-head">{title}{action}</h3>
      {children}
      {hint && <p className="settings-hint">{hint}</p>}
    </section>
  );
}

// Aba Geral: idioma e escala da interface.
function GeneralSection() {
  const { t } = useTranslation("app");
  return (
    <>
      <SettingsGroup title={t("settings.language")}>
        <LanguageSelector />
      </SettingsGroup>
      <ScaleSettings />
    </>
  );
}

// Escala em degraus fixos. Só o Electron aplica; no navegador vale o zoom
// do próprio navegador. A seleção acompanha também os atalhos de teclado.
// O "redefinir" do título volta escala e layout das telas ao padrão.
function ScaleSettings() {
  const { t } = useTranslation("app");
  const bridge = window.iatexto?.getUiZoom ? window.iatexto : null;
  const [scale, setScale] = useState(null);

  useEffect(() => {
    if (!bridge) return undefined;
    bridge.getUiZoom().then(setScale).catch(() => {});
    return bridge.onUiZoom((zoom) => setScale((s) => (s ? { ...s, zoom } : s)));
  }, [bridge]);

  const action = <LayoutResetLink />;
  if (!bridge) return <SettingsGroup title={t("settings.scale")} action={action} />;
  if (!scale) return null;
  return (
    <SettingsGroup title={t("settings.scale")} action={action} hint={t("settings.scaleHint")}>
      <div className="chips" role="radiogroup" aria-label={t("settings.scale")}>
        {scale.steps.map((zoom) => (
          <button
            key={zoom}
            type="button"
            role="radio"
            aria-checked={zoom === scale.zoom}
            className={"chip" + (zoom === scale.zoom ? " selected" : "")}
            onClick={() => bridge.setUiZoom(zoom)}
          >
            {Math.round(zoom * 100)}%
          </button>
        ))}
      </div>
    </SettingsGroup>
  );
}

// Link "redefinir", depois de confirmar: escala em 100% (só no Electron),
// larguras de colunas e painéis no padrão e painéis recolhidos reabertos.
function LayoutResetLink() {
  const { t } = useTranslation("app");
  const dialogs = useDialogs();

  const reset = async () => {
    const ok = await dialogs.confirm({
      title: t("settings.layoutResetTitle"),
      message: t("settings.layoutResetMessage"),
      okLabel: t("common:actions.reset"),
      cancelLabel: t("common:actions.cancel"),
    });
    if (!ok) return;
    resetLayout();
    window.iatexto?.setUiZoom?.(1);
    dialogs.toast({ kind: "success", title: t("settings.layoutRestored") });
  };

  return (
    <button type="button" className="settings-reset-link" data-tab-skip onClick={reset}>
      {t("common:actions.reset")}
    </button>
  );
}

// Aba Armazenamento e processamento: pasta de projetos (só o Electron
// troca de pasta), pré-carregar o UMAP e a GPU.
function StorageSection() {
  const { t } = useTranslation("app");
  const electron = typeof window !== "undefined" && window.iatexto?.isElectron;
  return (
    <>
      <SettingsGroup title={t("workspace.folderLabel")} hint={electron ? null : t("settings.workspaceBrowserOnly")}>
        {electron && <WorkspaceSettings />}
      </SettingsGroup>
      <UmapWarmupSettings />
      <GpuSettings />
    </>
  );
}

// Pasta de projetos (workspace) · Electron-only. No modo portátil o
// default fica DENTRO da pasta extraída, então trocar de versão
// "deixava os projetos para trás". Aqui o usuário aponta uma pasta
// externa (ex.: Documentos); a escolha vai para o app-config.json
// (``userdata/``, dentro da pasta do app: numa versão nova, basta apontar
// a pasta de novo) e o main process reinicia o backend em quente com a env nova. v1 NÃO migra
// projetos automaticamente · só avisa que os antigos ficam onde estão.
function WorkspaceSettings() {
  const { t } = useTranslation("app");
  const dialogs = useDialogs();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setInfo(await window.iatexto.getWorkspaceInfo());
    } catch { /* IPC indisponível · esconde o bloco */ }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  if (!info) return null;

  const finish = (res, successMsg) => {
    if (res.canceled) return;
    if (!res.ok) {
      dialogs.toast({ kind: "error", title: t("workspace.changeFailed"), message: res.reason || t("workspace.unknownError") });
      return;
    }
    dialogs.toast({ kind: "success", title: successMsg, message: res.dir });
    // Backend reiniciou apontando pra outra pasta · recarrega o app
    // pra lista de projetos refletir o novo workspace.
    setTimeout(() => window.location.reload(), 900);
  };

  const change = async (action, confirmConfig, successMsg) => {
    const ok = await dialogs.confirm({ ...confirmConfig, cancelLabel: t("common:actions.cancel") });
    if (!ok) return;
    setBusy(true);
    try {
      finish(await action(), successMsg);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const choose = () => change(() => window.iatexto.chooseWorkspace(), {
    title: t("workspace.changeTitle"),
    message: t("workspace.changeMessage", { dir: info.dir }),
    okLabel: t("workspace.chooseOk"),
  }, t("workspace.changed"));

  const reset = () => change(() => window.iatexto.resetWorkspace(), {
    title: t("workspace.resetTitle"),
    message: t("workspace.resetMessage", { dir: info.defaultDir }),
    okLabel: t("workspace.resetOk"),
  }, t("workspace.restored"));

  return (
    <div className="settings-workspace">
      <div className="settings-kicker">
        {info.isCustom ? t("workspace.kindCustom") : t("workspace.kindDefault")}
      </div>
      <code className="settings-path">{info.dir}</code>
      <p className={"settings-hint" + (busy ? " settings-hint--busy" : "")}>
        {busy ? t("workspace.busyNote") : t("workspace.idleNote")}
      </p>
      <div className="settings-actions">
        <button className="btn ghost" onClick={choose} disabled={busy}>
          {busy ? t("workspace.restarting") : t("workspace.changeBtn")}
        </button>
        {info.isCustom && (
          <button className="btn ghost" onClick={reset} disabled={busy}>
            {t("workspace.resetBtn")}
          </button>
        )}
      </div>
    </div>
  );
}

// Pré-carregar o UMAP ao abrir o app. A escolha vai para o
// app-config.json e o Electron a passa ao backend quando o sobe, por isso
// vale só na próxima abertura. No navegador o backend vem do script de
// dev, que sempre aquece.
function UmapWarmupSettings() {
  const { t } = useTranslation("app");
  const bridge = window.iatexto?.getUmapWarmup ? window.iatexto : null;
  const [estado, setEstado] = useState(null);

  useEffect(() => {
    if (!bridge) return;
    bridge.getUmapWarmup().then(setEstado).catch(() => {});
  }, [bridge]);

  const trocar = async (enabled) => {
    setEstado((e) => ({ ...e, enabled }));
    try {
      setEstado(await bridge.setUmapWarmup(enabled));
    } catch { /* IPC indisponível · mantém o que foi clicado */ }
  };

  if (!bridge) return <SettingsGroup title={t("settings.umapWarmup")} hint={t("settings.umapWarmupBrowserOnly")} />;
  if (!estado) return null;
  return (
    <SettingsGroup title={t("settings.umapWarmup")} hint={t("settings.umapWarmupHint")}>
      <Toggle value={estado.enabled} onChange={trocar} name={t("settings.umapWarmup")} />
    </SettingsGroup>
  );
}

// GB com uma casa, no formato do idioma da interface.
function gb(bytes, lang) {
  return (bytes / 1e9).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

// GPU NVIDIA para a Etapa 05 (``electron/gpu.cjs``). O Electron detecta a
// placa, baixa o PyTorch CUDA e o passa ao backend; o backend em execução
// diz se a GPU responde (``api.getTorch``). Ligar ou desligar reinicia o
// mecanismo de análise. Em dev o torch vem do .venv: só a detecção da
// placa.
function GpuSettings() {
  const { t, i18n } = useTranslation("app");
  const dialogs = useDialogs();
  const bridge = window.iatexto?.getGpuState ? window.iatexto : null;
  const [estado, setEstado] = useState(null);
  const [torch, setTorch] = useState(null);
  const [busy, setBusy] = useState(false);

  const atualizar = useCallback(async (opcoes) => {
    try {
      setEstado(await bridge.getGpuState(opcoes));
    } catch { /* IPC indisponível · esconde o bloco */ }
    api.getTorch().then(setTorch).catch(() => setTorch(null));
  }, [bridge]);

  useEffect(() => {
    if (!bridge) return undefined;
    atualizar();
    return bridge.onGpuProgress((leve) => setEstado((e) => (e ? { ...e, ...leve } : e)));
  }, [bridge, atualizar]);

  if (!bridge) return <SettingsGroup title={t("settings.gpu.title")} hint={t("settings.gpu.browserOnly")} />;
  if (!estado) return null;

  const reiniciar = async (acao) => {
    setBusy(true);
    try {
      return await acao();
    } finally {
      setBusy(false);
      atualizar();
    }
  };

  const trocar = async (ligada) => {
    const ok = await dialogs.confirm({
      title: t("settings.gpu.confirmTitle"),
      message: t("settings.gpu.confirmMessage"),
      okLabel: t("settings.gpu.confirmOk"),
      cancelLabel: t("common:actions.cancel"),
    });
    if (!ok) return;
    const res = await reiniciar(() => bridge.setGpuActive(ligada));
    if (res.ok) return;
    if (res.backendFora) {
      dialogs.toast({ kind: "error", title: t("settings.gpu.backendDownTitle"), message: t("settings.gpu.backendDown", { motivo: res.reason || "?" }) });
      return;
    }
    const motivo = res.motivo || (res.torch ? (res.torch.erro || res.torch.aviso) : res.reason);
    dialogs.toast({ kind: "error", title: t("settings.gpu.failedTitle"), message: motivo || t("settings.gpu.failedFallback") });
  };

  const remover = async () => {
    const ok = await dialogs.confirm({
      title: t("settings.gpu.removeTitle"),
      message: t("settings.gpu.removeMessage", { gb: gb(estado.pacote.bytesInstalado, i18n.language), pasta: estado.pasta }),
      okLabel: t("settings.gpu.remove"),
      cancelLabel: t("common:actions.cancel"),
    });
    if (!ok) return;
    await reiniciar(() => bridge.removeGpu());
    dialogs.toast({ kind: "success", title: t("settings.gpu.removed") });
  };

  return (
    <SettingsGroup title={t("settings.gpu.title")}>
      <GpuCard placa={estado.placa} onRedetect={() => atualizar({ redetectar: true })} />
      {estado.placa && !estado.dev && (
        <GpuInstall estado={estado} torch={torch} busy={busy} onToggle={trocar} onRemove={remover} bridge={bridge} />
      )}
    </SettingsGroup>
  );
}

// Placa detectada (nome, memória, driver) ou a falta dela.
function GpuCard({ placa, onRedetect }) {
  const { t, i18n } = useTranslation("app");
  if (!placa) {
    return (
      <>
        <p className="settings-hint">{t("settings.gpu.noCard")}</p>
        <div className="settings-actions">
          <button className="btn ghost" onClick={onRedetect}>{t("settings.gpu.detectAgain")}</button>
        </div>
      </>
    );
  }
  return (
    <table className="settings-kv">
      <tbody>
        <tr><td>{t("settings.gpu.card")}</td><td>{placa.nome}</td></tr>
        {placa.vramMb && <tr><td>{t("settings.gpu.memory")}</td><td>{gb(placa.vramMb * 2 ** 20, i18n.language)} GB</td></tr>}
        {placa.driver && <tr><td>{t("settings.gpu.driver")}</td><td>{placa.driver}</td></tr>}
      </tbody>
    </table>
  );
}

// Instalação (download com progresso), uso (liga/desliga) e remoção.
function GpuInstall({ estado, torch, busy, onToggle, onRemove, bridge }) {
  const { t, i18n } = useTranslation("app");
  const { tarefa, erro, instalado, pacote } = estado;

  if (tarefa) {
    const pct = tarefa.total ? Math.floor((100 * tarefa.recebido) / tarefa.total) : 0;
    return (
      <>
        <p className="settings-hint settings-hint--busy">
          {t(`settings.gpu.tasks.${tarefa.tipo}`, {
            pct,
            feito: gb(tarefa.recebido, i18n.language),
            total: gb(tarefa.total, i18n.language),
          })}
        </p>
        {tarefa.tipo === "baixando" && <div className="settings-progress"><span style={{ width: `${pct}%` }} /></div>}
        {(tarefa.tipo === "baixando" || tarefa.tipo === "espaco") && (
          <div className="settings-actions">
            <button className="btn ghost" onClick={() => bridge.cancelGpuInstall()}>{t("settings.gpu.cancel")}</button>
          </div>
        )}
      </>
    );
  }

  const falha = erro && <p className="settings-hint settings-hint--error">{t(`settings.gpu.erros.${erro.codigo}`, erro.params || {})}</p>;
  if (!instalado) {
    return (
      <>
        <p className="settings-hint">{t("settings.gpu.notInstalled")}</p>
        {falha}
        <div className="settings-actions">
          <button className="btn ghost" onClick={() => bridge.installGpu()}>
            {t("settings.gpu.install", { gb: gb(pacote.bytes, i18n.language) })}
          </button>
        </div>
        <p className="settings-hint">{t("settings.gpu.installHint", { gb: gb(pacote.bytesInstalado, i18n.language) })}</p>
        {estado.outrasVersoes.length > 0 && <p className="settings-hint">{t("settings.gpu.oldVersions")}</p>}
      </>
    );
  }

  return (
    <>
      <div className="settings-actions">
        <Toggle value={estado.ativa} onChange={onToggle} name={t("settings.gpu.use")} disabled={busy} />
        <span className="settings-hint">{t("settings.gpu.use")}</span>
      </div>
      <p className={"settings-hint" + (busy ? " settings-hint--busy" : "")}>
        {busy ? t("settings.gpu.restarting") : <GpuStatus estado={estado} torch={torch} />}
      </p>
      {!busy && falha}
      <p className="settings-hint">{t("settings.gpu.useHint")}</p>
      <div className="settings-actions">
        <button className="btn ghost" onClick={onRemove} disabled={busy}>{t("settings.gpu.remove")}</button>
      </div>
    </>
  );
}

// Uma linha com o que o backend em execução está usando.
function GpuStatus({ estado, torch }) {
  const { t } = useTranslation("app");
  if (torch?.gpuDisponivel) return t("settings.gpu.statusOn", { gpu: torch.gpu });
  if (estado.ativaNoBoot) return t("settings.gpu.statusFailed", { motivo: torch?.erro || torch?.aviso || "?" });
  return t("settings.gpu.statusOff");
}

// Versão do app. Interface e mecanismo de análise saem sempre com a mesma
// versão; a do backend só aparece se divergir, sinal de instalação
// misturada ou corrompida. ``children``: o que vem abaixo no grupo.
function VersionGroup({ children }) {
  const { t } = useTranslation("app");
  const [backend, setBackend] = useState(null);

  useEffect(() => {
    api.health()
      .then((r) => setBackend(r?.version || null))
      .catch(() => setBackend(null));
  }, []);

  return (
    <SettingsGroup title={t("settings.version")}>
      <table className="settings-kv">
        <tbody>
          <tr><td>IATexto</td><td>{APP_VERSION}</td></tr>
        </tbody>
      </table>
      {backend && backend !== APP_VERSION && (
        <p className="settings-hint settings-hint--error">{t("settings.versionMismatch", { backend })}</p>
      )}
      {children}
    </SettingsGroup>
  );
}

// Aba Sobre: versão do app, site, citação e licenças.
function AboutSection() {
  const { t } = useTranslation("app");
  return (
    <>
      <VersionGroup>
        {APP_VERSION.includes("-beta") && <p className="settings-hint">{t("settings.betaNotice")}</p>}
      </VersionGroup>
      {/* No Electron, setWindowOpenHandler (main.cjs) intercepta
          target=_blank e abre no navegador do sistema. */}
      <SettingsGroup title={t("common:terms.site")}>
        <a href="https://iatexto.com.br/" target="_blank" rel="noreferrer">iatexto.com.br</a>
      </SettingsGroup>
      <CiteGroup />
      <SettingsGroup title={t("settings.licenses")}>
        <ul className="settings-list">
          <li>{t("settings.licenseBackend")}</li>
          <li>{t("settings.licenseUi")}</li>
          <li>{t("settings.licenseDocs")}</li>
        </ul>
      </SettingsGroup>
    </>
  );
}

// Estado do atualizador (``electron/atualizador.cjs``), acompanhado ao
// vivo; ``null`` fora do Electron. Usado aqui e no aviso do topbar.
export function useAtualizacao() {
  const bridge = window.iatexto?.getUpdateState ? window.iatexto : null;
  const [estado, setEstado] = useState(null);
  useEffect(() => {
    if (!bridge) return undefined;
    bridge.getUpdateState().then(setEstado).catch(() => {});
    return bridge.onUpdateProgress(setEstado);
  }, [bridge]);
  return { bridge, estado };
}

// Versão nova a anunciar no topbar: disponível ou pronta, e não a mesma
// que já falhou ao abrir nem a que a pessoa desfez (essas só aparecem na
// aba Atualizações).
export function versaoParaAvisar(estado) {
  if (!estado?.disponivel || !["disponivel", "pronta"].includes(estado.fase)) return null;
  const versao = estado.disponivel.versao;
  return versao === estado.falhou || versao === estado.desfeita ? null : versao;
}

const mb = (bytes) => Math.round(bytes / 2 ** 20);

// Aba Atualizações: versão instalada,
// verificar ao abrir, verificar agora, notas da versão, baixar com o app
// aberto, "Reiniciar e instalar" e a volta para a versão anterior. Fora
// do Electron, só a versão.
function UpdatesSection() {
  const { t } = useTranslation("app");
  const dialogs = useDialogs();
  const { bridge, estado } = useAtualizacao();
  if (!bridge || !estado) return <VersionGroup />;

  const ocupado = ["verificando", "baixando", "conferindo", "extraindo"].includes(estado.fase);
  const trocar = async (acao, falha) => {
    const res = await acao();
    if (res?.ok) return;
    const chave = res?.codigo === "processando" ? "settings.updates.busyProcessing" : falha;
    dialogs.toast({ kind: "error", title: t("settings.sections.updates"), message: t(chave) });
  };

  const auto = t("settings.updates.auto");
  const verificar = !ocupado && estado.fase !== "pronta" && (
    <button className="btn ghost" onClick={() => bridge.checkUpdate()}>{t("settings.updates.check")}</button>
  );
  return (
    <>
      <VersionGroup>
        <div className="settings-actions">
          <Toggle value={estado.aoAbrir} onChange={(v) => bridge.setUpdateAuto(v)} name={auto} onLabel={auto} offLabel={auto} />
        </div>
        <UpdateStatus estado={estado} bridge={bridge} onInstall={() => trocar(bridge.installUpdate, "settings.updates.errors.naoPronta")} verificar={verificar} />
        {estado.erro && (
          <p className="settings-hint settings-hint--error">{t(`settings.updates.errors.${estado.erro.codigo}`, estado.erro.params || {})}</p>
        )}
        {verificar && estado.fase !== "disponivel" && <div className="settings-actions">{verificar}</div>}
      </VersionGroup>
      <PreviousVersionGroup versao={estado.anterior} disabled={ocupado} onRevert={() => trocar(bridge.revertUpdate, "settings.updates.previous.failed")} />
    </>
  );
}

// Volta para a versão guardada na pasta ao lado, depois de confirmar.
function PreviousVersionGroup({ versao, disabled, onRevert }) {
  const { t } = useTranslation("app");
  const dialogs = useDialogs();
  if (!versao) return null;
  const voltar = async () => {
    const ok = await dialogs.confirm({
      title: t("settings.updates.previous.confirmTitle", { versao }),
      message: t("settings.updates.previous.confirmMessage", { versao }),
      okLabel: t("settings.updates.previous.confirmOk"),
      cancelLabel: t("common:actions.cancel"),
    });
    if (ok) onRevert();
  };
  return (
    <SettingsGroup title={t("settings.updates.previous.title")}>
      <p className="settings-hint">{t("settings.updates.previous.hint", { versao })}</p>
      <div className="settings-actions">
        <button className="btn ghost" onClick={voltar} disabled={disabled}>{t("settings.updates.previous.revert", { versao })}</button>
      </div>
    </SettingsGroup>
  );
}

// Linha de situação e a ação de cada fase; com versão disponível, o
// "Verificar" divide a linha com o "Baixar" (primário por último).
function UpdateStatus({ estado, bridge, onInstall, verificar }) {
  const { t } = useTranslation("app");
  const { fase, disponivel } = estado;
  if (fase === "verificando") return <p className="settings-hint settings-hint--busy">{t("settings.updates.checking")}</p>;
  if (fase === "atualizado") return <p className="settings-hint">{t("settings.updates.upToDate")}</p>;
  if (fase === "baixando") {
    const pct = estado.total ? Math.floor((100 * estado.recebido) / estado.total) : 0;
    return (
      <>
        <p className="settings-hint settings-hint--busy">{t("settings.updates.downloading", { pct, feito: mb(estado.recebido), total: mb(estado.total) })}</p>
        <div className="settings-progress"><span style={{ width: `${pct}%` }} /></div>
        <div className="settings-actions">
          <button className="btn ghost" onClick={() => bridge.cancelUpdate()}>{t("settings.updates.cancel")}</button>
        </div>
      </>
    );
  }
  if (fase === "conferindo" || fase === "extraindo") {
    return <p className="settings-hint settings-hint--busy">{t(fase === "conferindo" ? "settings.updates.verifying" : "settings.updates.extracting")}</p>;
  }
  if (fase === "pronta" && disponivel) {
    return (
      <>
        <p className="settings-hint">{t("settings.updates.ready", { versao: disponivel.versao })}</p>
        <UpdateNotes notas={disponivel.notas} />
        <div className="settings-actions">
          <button className="btn" onClick={onInstall}>{t("settings.updates.install")}</button>
        </div>
        <p className="settings-hint">{t("settings.updates.installHint")}</p>
      </>
    );
  }
  if (fase === "disponivel" && disponivel) {
    const link = estado.modo === "link";
    return (
      <>
        <p className="settings-hint">{t("settings.updates.available", { versao: disponivel.versao })}</p>
        <UpdateNotes notas={disponivel.notas} />
        <div className="settings-actions">
          {verificar}
          <button className="btn" onClick={() => bridge.downloadUpdate()}>
            {link ? t("settings.updates.openSite") : t("settings.updates.download", { mb: mb(disponivel.bytes) })}
          </button>
        </div>
        {link && <p className="settings-hint">{t("settings.updates.linkHint")}</p>}
      </>
    );
  }
  return null;
}

// Última versão anunciada no popup da tela inicial: cada uma aparece uma
// vez; depois fica o link abaixo da logo.
const CHAVE_VERSAO_ANUNCIADA = "iatexto.atualizacao.anunciada";

// Popup de versão nova na tela inicial. ``onOpenUpdates`` leva à aba
// Atualizações, onde o download é acompanhado e instalado.
export function AvisoDeVersaoNova({ onOpenUpdates }) {
  const { bridge, estado } = useAtualizacao();
  const [anunciada, setAnunciada] = useState(() => localStorage.getItem(CHAVE_VERSAO_ANUNCIADA));
  const versao = versaoParaAvisar(estado);
  if (!versao || versao === anunciada) return null;
  const fechar = () => {
    localStorage.setItem(CHAVE_VERSAO_ANUNCIADA, versao);
    setAnunciada(versao);
  };
  return <PopupDeVersao bridge={bridge} estado={estado} onClose={fechar} onOpenUpdates={onOpenUpdates} />;
}

// O modal do aviso: versão, notas e a ação da fase. No modo ``link`` o
// botão abre o site, sem passar pela aba.
function PopupDeVersao({ bridge, estado, onClose, onOpenUpdates }) {
  const { t } = useTranslation("app");
  useLayer(onClose);
  const { fase, modo, disponivel } = estado;
  const link = modo === "link";
  const baixar = () => {
    onClose();
    if (fase === "disponivel") bridge.downloadUpdate();
    if (!link) onOpenUpdates();
  };
  let rotulo = t("settings.sections.updates");
  if (fase === "disponivel") {
    rotulo = link ? t("settings.updates.openSite") : t("settings.updates.download", { mb: mb(disponivel.bytes) });
  }
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="update-popup-title">
        <div className="modal-header">
          <h2 id="update-popup-title" className="modal-title">{t("settings.updates.available", { versao: disponivel.versao })}</h2>
        </div>
        <div className="modal-body">
          <UpdateNotes notas={disponivel.notas} />
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>{t("settings.close")}</button>
          <button className="btn primary" onClick={baixar} autoFocus>{rotulo}</button>
        </div>
      </div>
    </div>
  );
}

// Notas da versão (texto simples do manifesto, no idioma da interface).
function UpdateNotes({ notas }) {
  const { t } = useTranslation("app");
  if (!notas) return null;
  return (
    <div className="settings-hint settings-notes">
      <div className="settings-kicker">{t("settings.updates.notes")}</div>
      <p>{notas}</p>
    </div>
  );
}

// Ano das referências: o do build, que o Vite injeta (vite.config.js),
// como a versão vem do package.json. Os READMEs não repetem ano nem
// versão: mandam copiar a referência daqui.
const ANO_CITACAO = import.meta.env.IATEXTO_ANO_BUILD;
const AUTOR_CITACAO = "Sousa, Y. S. O.";
const SITE_CITACAO = "https://iatexto.com.br";

// Referência APA do software (com a versão em uso). Título, "Versão" e o
// tipo seguem o idioma da interface.
function CiteGroup() {
  const { t } = useTranslation("app");
  const software = {
    titulo: t("settings.citeTitle"),
    resto: `(${t("settings.citeVersion")} ${APP_VERSION}) [${t("settings.citeType")}]. ${SITE_CITACAO}`,
  };
  return (
    <SettingsGroup title={t("settings.howToCite")}>
      <CiteRef label={t("settings.citeSoftware")} citacao={software} />
    </SettingsGroup>
  );
}

// Uma referência: rótulo e texto com o título em itálico (selecionável).
function CiteRef({ label, citacao }) {
  return (
    <div className="settings-cite">
      <div className="settings-kicker">{label}</div>
      <p className="settings-cite-text">
        {AUTOR_CITACAO} ({ANO_CITACAO}). <em>{citacao.titulo}</em> {citacao.resto}
      </p>
    </div>
  );
}
