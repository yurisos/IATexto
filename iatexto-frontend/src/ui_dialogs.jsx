// ui_dialogs.jsx — substituto para os ``alert`` / ``prompt`` /
// ``confirm`` nativos mais um sistema de toast não-bloqueante, casando
// com o resto do visual da Workbench do IATexto (acento carmim, títulos
// em --titulo, legendas em --mono, divisórias --line).
//
// Arquitetura
// -----------
// Um provider fica na raiz da árvore React (``<DialogProvider>``) e é
// dono de três pedaços de state:
//   - ``modal``  — o diálogo de prompt ou confirm atualmente aberto (ou null)
//   - ``toasts`` — uma pilha de notificações dispensáveis
//
// Os consumidores pegam um handle estável via ``useDialogs()`` e chamam:
//   await dialogs.prompt({...})   → string ou ``null`` se cancelado
//   await dialogs.confirm({...})  → boolean
//   dialogs.toast({...})          → retorna o id do toast (sync)
//
// Por que um context em vez de nós <Modal> ad-hoc espalhados pelo app:
// os call sites (``createProject``, ``deleteProject``, recuperação de
// erro nas etapas) querem uma Promise aguardável — espelhando
// exatamente as assinaturas que estão substituindo — sem cada caller
// ter de montar o state de abrir/fechar na mão.
//
// Acessibilidade
// --------------
// - O backdrop sobrepõe tudo com role="dialog" + aria-modal.
// - Escape fecha o diálogo (resolve para cancelar).
// - O primeiro elemento focável (input no prompt, botão primary no
//   confirm) recebe foco ao abrir. Não fazemos trap de foco
//   rigorosamente — o wizard é de painel único e usuários de teclado
//   raramente dão tab para fora do modal — mas Enter no input submete e
//   Escape dispensa, o que cobre os casos comuns.

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLayer } from "./layers.js";
import { useTranslation } from "react-i18next";

const DialogContext = createContext(null);

let _toastId = 0;
const nextToastId = () => ++_toastId;

export function DialogProvider({ children }) {
  const [modal, setModal] = useState(null); // {kind: "prompt"|"confirm", config, resolve}
  const [toasts, setToasts] = useState([]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const api = useRef({
    prompt: (config) =>
      new Promise((resolve) => setModal({ kind: "prompt", config: config || {}, resolve })),
    confirm: (config) =>
      new Promise((resolve) => setModal({ kind: "confirm", config: config || {}, resolve })),
    toast: (toastConfig) => {
      const id = nextToastId();
      const cfg = toastConfig || {};
      const kind = cfg.kind || "info";
      // Erros ficam até serem dispensados; todo o resto se dispensa
      // sozinho após 5s (ou o que o caller tiver especificado).
      const ttl = cfg.ttl != null ? cfg.ttl : kind === "error" ? null : 5000;
      const toast = {
        id,
        kind,
        title: cfg.title || null,
        message: cfg.message || "",
        // Botões opcionais ``{label, onClick}`` (``action``, um só, ou
        // ``actions``, vários); clicar executa e dispensa.
        actions: cfg.actions || (cfg.action ? [cfg.action] : []),
        ttl,
      };
      setToasts((prev) => [...prev, toast]);
      if (ttl != null) {
        setTimeout(() => dismissToast(id), ttl);
      }
      return id;
    },
    dismissToast,
  }).current;

  const handleCloseModal = useCallback(
    (value) => {
      if (modal) {
        modal.resolve(value);
        setModal(null);
      }
    },
    [modal],
  );

  return (
    <DialogContext.Provider value={api}>
      {children}
      {modal && modal.kind === "prompt" && (
        <PromptDialog
          {...modal.config}
          onSubmit={(val) => handleCloseModal(val)}
          onCancel={() => handleCloseModal(null)}
        />
      )}
      {modal && modal.kind === "confirm" && (
        <ConfirmDialog
          {...modal.config}
          onConfirm={() => handleCloseModal(true)}
          onCancel={() => handleCloseModal(false)}
        />
      )}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </DialogContext.Provider>
  );
}

export function useDialogs() {
  const ctx = useContext(DialogContext);
  if (!ctx) {
    throw new Error("useDialogs() must be called inside <DialogProvider>");
  }
  return ctx;
}

// Os diálogos quando há ``<DialogProvider>``, ou ``null``: para componentes
// que também montam fora dele (o viewer exportado, testes de tela).
export function useDialogsOpcional() {
  return useContext(DialogContext);
}

// ============== Modal shell ==============

function Modal({ children, onCancel, labelledBy }) {
  // ESC dispensa, se este for o modal de cima.
  useLayer(() => onCancel && onCancel());

  // Clique no backdrop dispensa.
  const onBackdropClick = (e) => {
    if (e.target === e.currentTarget && onCancel) onCancel();
  };

  return (
    <div className="modal-backdrop" onMouseDown={onBackdropClick}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>
  );
}

// ============== Prompt ==============

function PromptDialog({
  title,
  label,
  message,
  defaultValue = "",
  placeholder = "",
  okLabel,
  cancelLabel,
  validate, // opcional: (value) => string | null  (retorna erro ou null)
  onSubmit,
  onCancel,
}) {
  const { t } = useTranslation("app");
  // Defaults traduzidos no render — nunca em default de parâmetro, para
  // acompanharem a troca de idioma.
  const tituloFinal = title === undefined ? t("modal.promptTitle") : title;
  const rotuloOk = okLabel === undefined ? t("modal.ok") : okLabel;
  const rotuloCancelar = cancelLabel === undefined ? t("common:actions.cancel") : cancelLabel;
  const [value, setValue] = useState(defaultValue);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, []);

  const submit = () => {
    const v = value.trim();
    if (validate) {
      const err = validate(v);
      if (err) {
        setError(err);
        return;
      }
    }
    onSubmit(v);
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <Modal onCancel={onCancel} labelledBy="prompt-title">
      <div className="modal-header">
        <h2 id="prompt-title" className="modal-title">
          {tituloFinal}
        </h2>
      </div>
      <div className="modal-body">
        {message && <p className="modal-message">{message}</p>}
        {label && (
          <label className="modal-label" htmlFor="prompt-input">
            {label}
          </label>
        )}
        <input
          id="prompt-input"
          ref={inputRef}
          className="input"
          type="text"
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={onKeyDown}
        />
        {error && <div className="modal-error">{error}</div>}
      </div>
      <div className="modal-actions">
        <button className="btn ghost" onClick={onCancel}>
          {rotuloCancelar}
        </button>
        <button className="btn primary" onClick={submit}>
          {rotuloOk}
        </button>
      </div>
    </Modal>
  );
}

// ============== Confirm ==============

function ConfirmDialog({
  title,
  message = "",
  okLabel,
  cancelLabel,
  variant = "primary", // "primary" | "danger"
  // Rótulo da caixa "não perguntar de novo", opcional; confirmar com ela
  // marcada chama ``onNaoPerguntar``, e a promessa segue resolvendo boolean.
  naoPerguntar,
  onNaoPerguntar,
  onConfirm,
  onCancel,
}) {
  const { t } = useTranslation("app");
  const [semPerguntar, setSemPerguntar] = useState(false);
  const confirmar = () => {
    if (semPerguntar) onNaoPerguntar?.();
    onConfirm();
  };
  // Defaults traduzidos no render — nunca em default de parâmetro, para
  // acompanharem a troca de idioma.
  const tituloFinal = title === undefined ? t("common:actions.confirm") : title;
  const rotuloOk = okLabel === undefined ? t("common:actions.confirm") : okLabel;
  const rotuloCancelar = cancelLabel === undefined ? t("common:actions.cancel") : cancelLabel;
  const okRef = useRef(null);

  useEffect(() => {
    // Foca o botão de cancelar por padrão para que um Enter perdido não
    // dispare uma ação destrutiva; o usuário precisa dar tab
    // explicitamente para o lado de confirmar. Padrão de segurança comum
    // para diálogos de exclusão.
    if (variant !== "danger" && okRef.current) {
      okRef.current.focus();
    }
  }, [variant]);

  return (
    <Modal onCancel={onCancel} labelledBy="confirm-title">
      <div className="modal-header">
        <h2 id="confirm-title" className="modal-title">
          {tituloFinal}
        </h2>
      </div>
      <div className="modal-body">
        {message && <p className="modal-message">{message}</p>}
        {naoPerguntar && (
          <label className="modal-check">
            <input type="checkbox" checked={semPerguntar} onChange={(e) => { setSemPerguntar(e.target.checked); okRef.current?.focus(); }} />
            {naoPerguntar}
          </label>
        )}
      </div>
      <div className="modal-actions">
        <button className="btn ghost" onClick={onCancel} autoFocus={variant === "danger"}>
          {rotuloCancelar}
        </button>
        <button
          ref={okRef}
          className={variant === "danger" ? "btn danger" : "btn primary"}
          onClick={confirmar}
        >
          {rotuloOk}
        </button>
      </div>
    </Modal>
  );
}

// ============== Toasts ==============

function ToastContainer({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-container" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }) {
  const { t } = useTranslation("app");
  const icon = {
    info: "·",
    warning: "!",
    error: "⚠",
    success: "✓",
  }[toast.kind] || "·";
  return (
    <div className={`toast toast-${toast.kind}`}>
      <span className="toast-icon" aria-hidden="true">
        {icon}
      </span>
      <div className="toast-body">
        {toast.title && <div className="toast-title">{toast.title}</div>}
        <div className="toast-message">{toast.message}</div>
        {toast.actions.length > 0 && (
          <div className="toast-actions">
            {toast.actions.map((acao) => (
              <button
                key={acao.label}
                className="toast-action"
                onClick={() => { acao.onClick(); onDismiss(); }}
              >
                {acao.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <button className="toast-close" aria-label={t("common:actions.close")} onClick={onDismiss}>
        ✕
      </button>
    </div>
  );
}
