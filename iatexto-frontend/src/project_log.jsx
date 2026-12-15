// project_log.jsx — modal "Registro": eventos do projeto aberto.
//
// Lê ``GET /api/jobs/{id}/logs`` (``<projeto>/logs/eventos.jsonl``) e mostra
// do mais recente para o mais antigo, com um ponto colorido por nível:
// cinza (informação), verde (conclusão), amarelo (aviso), vermelho (erro).
//
// Dois tipos de evento chegam do backend:
// - estruturais, com ``code`` + ``params`` (etapas, subetapas, refino,
//   exportações...), traduzidos aqui pelas chaves ``log.events.<code>``;
// - avisos e erros do pipeline e de bibliotecas, com ``mensagem`` em texto
//   original.
//
// O modal recarrega sozinho enquanto está aberto, para acompanhar uma
// execução em curso. Nada sai do app sem o usuário clicar em Copiar ou
// abrir uma pasta.
//
// "Visto": abrir o modal grava, por projeto, o ``ts`` do erro pendente
// (localStorage · conveniência desta máquina). O ponto vermelho do link
// acende quando o backend aponta um erro pendente mais novo que isso.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLayer } from "./layers.js";
import { useTranslation } from "react-i18next";
import api from "./api.js";
import { mensagemDeErro } from "./i18n/errors.js";
import { STEP_BACKEND_STAGE, STEP_DEFS, formatBytes } from "./orchestration/state.jsx";
import { useDialogs } from "./ui_dialogs.jsx";

const INTERVALO_RECARGA_MS = 3000;
const NIVEIS_PROBLEMA = new Set(["warning", "error"]);
const CODIGOS_DE_FALHA = new Set(["stage.error", "run.failed", "action.failed"]);
const CHAVES_DO_RESUMO = ["file", "texts", "columns", "documents", "vocabulary", "topics", "classified_pct"];
const VISTO_LS_PREFIX = "iatexto_log_seen_";

// Primeira etapa do wizard que corresponde a cada stage do backend
// ("model" → Etapa 06), para rotular os eventos com o nome da interface.
const ROTULO_DO_STAGE = STEP_DEFS.reduce((acc, s) => {
  const stage = STEP_BACKEND_STAGE[s.id];
  if (stage && !acc[stage]) acc[stage] = s.labelKey;
  return acc;
}, {});

// O projeto tem erro pendente que o usuário ainda não viu?
export function erroNaoVisto(project) {
  const pendente = project?.backend?.pendingError;
  if (!pendente || !pendente.ts) return false;
  let visto = null;
  try { visto = localStorage.getItem(VISTO_LS_PREFIX + project.id); } catch { /* sem storage */ }
  return !visto || pendente.ts > visto;
}

// Marca o erro pendente do projeto como visto.
export function marcarErroVisto(project) {
  const pendente = project?.backend?.pendingError;
  if (!pendente || !pendente.ts) return;
  try { localStorage.setItem(VISTO_LS_PREFIX + project.id, pendente.ts); } catch { /* sem storage */ }
}

// Rótulo de interface de um stage do backend ("model" → "06 · ...").
function rotuloDoStage(stage, t) {
  const chave = ROTULO_DO_STAGE[stage];
  return chave ? t(chave) : stage;
}

// Resumo " · 12.340 textos · 8 colunas" do evento de conclusão de etapa.
function resumoDaEtapa(params, t, locale) {
  const partes = CHAVES_DO_RESUMO.filter((k) => params[k] != null && params[k] !== "").map((k) => {
    const valor = typeof params[k] === "number" ? params[k].toLocaleString(locale) : params[k];
    return t(`log.summary.${k}`, { value: valor, count: params[k] });
  });
  return partes.length ? ` · ${partes.join(" · ")}` : "";
}

// Parâmetros prontos para interpolar: números no formato do idioma,
// listas viram texto, bytes viram "12 MB", stages viram o nome da etapa
// na interface.
function parametrosLegiveis(evento, t, locale) {
  const p = { ...(evento.params || {}) };
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === "number") p[k] = v.toLocaleString(locale);
  }
  if (Array.isArray(p.stages)) p.stages = p.stages.map((s) => rotuloDoStage(s, t)).join(" · ");
  if (Array.isArray(p.excluded)) p.excluded = p.excluded.join(", ");
  if (Array.isArray(p.langs)) p.langs = p.langs.join(", ");
  if (evento.params?.size_bytes != null) p.size = formatBytes(evento.params.size_bytes);
  if (typeof evento.params?.seconds === "number") p.seconds = formatarDuracao(evento.params.seconds, locale);
  if (p.kind) p.kind = t(`log.networks.${p.kind}`, { defaultValue: p.kind });
  if (p.method) p.method = t(`log.methods.${p.method}`, { defaultValue: p.method });
  if (p.scope) p.scope = t(`log.scopes.${p.scope}`, { defaultValue: p.scope });
  return p;
}

// Duração legível: "45,2 s", "2 min 05 s", "1 h 03 min". Em etapas longas
// a contagem só em segundos chega às centenas e fica difícil de ler.
export function formatarDuracao(segundos, locale) {
  if (Math.round(segundos * 10) < 600) {
    return `${segundos.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
  }
  const total = Math.round(segundos);
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const dois = (n) => String(n).padStart(2, "0");
  if (horas) return `${horas} h ${dois(minutos)} min`;
  return `${minutos} min ${dois(total % 60)} s`;
}

// Remove o que sobrou de um parâmetro ausente ("Espaço liberado · {{size}}"
// quando o tamanho não pôde ser medido).
function semLacunas(texto) {
  return texto.replace(/\s*·\s*\{\{\w+\}\}/g, "").replace(/\{\{\w+\}\}/g, "");
}

// Texto de um evento: tradução do código estrutural ou a mensagem original.
function textoDoEvento(evento, t, locale) {
  if (!evento.code) return evento.mensagem || "";
  const params = evento.params || {};
  if (CODIGOS_DE_FALHA.has(evento.code)) {
    const erro = params.error || { message: params.message };
    return t(`log.events.${evento.code}`, { message: mensagemDeErro(erro) });
  }
  const texto = semLacunas(
    t(`log.events.${evento.code}`, { ...parametrosLegiveis(evento, t, locale), defaultValue: evento.code }),
  );
  return evento.code === "stage.done" ? texto + resumoDaEtapa(params, t, locale) : texto;
}

// Data/hora local do evento; a data só aparece quando não é de hoje.
function horaDoEvento(ts, locale) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts || "";
  const hora = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  if (d.toDateString() === new Date().toDateString()) return hora;
  return `${d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" })} ${hora}`;
}

// Versão em texto puro dos eventos visíveis, para colar numa mensagem.
function eventosComoTexto(eventos, t, locale) {
  return eventos
    .map((e) => {
      const etapa = e.etapa ? ` ${e.etapa}` : "";
      const origem = e.origem ? ` (${e.origem})` : "";
      const linha = `${e.ts} [${e.nivel}]${etapa} · ${textoDoEvento(e, t, locale)}${origem}`;
      return e.detalhe ? `${linha}\n${e.detalhe}` : linha;
    })
    .join("\n");
}

// Caminho da pasta ``logs/`` dentro da pasta do projeto, no separador
// que o próprio caminho já usa.
function pastaDeLogsDoProjeto(folderPath) {
  const sep = folderPath.includes("\\") ? "\\" : "/";
  return `${folderPath.replace(/[\\/]+$/, "")}${sep}logs`;
}

// Modal do registro do projeto. ``focusTs`` (opcional) rola até o evento
// com esse ``ts`` e o destaca · é o "Ver detalhes" de um erro de etapa.
export function ProjectLogModal({ projectId, projectName, folderPath, focusTs, onClose }) {
  const { t, i18n } = useTranslation("app");
  const dialogs = useDialogs();
  const [eventos, setEventos] = useState(null);
  const [erro, setErro] = useState(null);
  const [soProblemas, setSoProblemas] = useState(false);
  const corpoRef = useRef(null);
  const focou = useRef(false);

  const carregar = useCallback(async () => {
    try {
      const res = await api.projectLogs(projectId);
      setEventos(res.events || []);
      setErro(null);
    } catch (e) {
      setErro(e?.message ?? String(e));
    }
  }, [projectId]);

  useEffect(() => {
    carregar();
    const id = setInterval(carregar, INTERVALO_RECARGA_MS);
    return () => clearInterval(id);
  }, [carregar]);

  useLayer(onClose);

  useEffect(() => {
    if (!focusTs || focou.current || !eventos || !corpoRef.current) return;
    const alvo = corpoRef.current.querySelector(`[data-ts="${CSS.escape(focusTs)}"]`);
    if (alvo) {
      alvo.scrollIntoView({ block: "center" });
      focou.current = true;
    }
  }, [eventos, focusTs]);

  const visiveis = useMemo(() => {
    const lista = (eventos || []).filter((e) => !soProblemas || NIVEIS_PROBLEMA.has(e.nivel));
    return lista.slice().reverse();
  }, [eventos, soProblemas]);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(eventosComoTexto(visiveis.slice().reverse(), t, i18n.language));
      dialogs.toast({ kind: "info", title: t("log.copied") });
    } catch (e) {
      dialogs.toast({ kind: "error", title: t("log.copyFailed"), message: e?.message ?? String(e) });
    }
  };

  const abrirPasta = async (abrir) => {
    try {
      const falha = await abrir();
      if (falha) dialogs.toast({ kind: "error", title: t("log.openFolderFailed"), message: falha });
    } catch (e) {
      dialogs.toast({ kind: "error", title: t("log.openFolderFailed"), message: e?.message ?? String(e) });
    }
  };

  const electron = window.iatexto?.isElectron;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card log-modal" role="dialog" aria-modal="true" aria-labelledby="log-title">
        <div className="modal-header log-modal-header">
          <h2 id="log-title" className="modal-title">
            {t("log.title")} <span className="log-modal-project">· {projectName}</span>
          </h2>
          <div className="segmented">
            <button className={!soProblemas ? "active" : ""} onClick={() => setSoProblemas(false)}>{t("log.filterAll")}</button>
            <button className={soProblemas ? "active" : ""} onClick={() => setSoProblemas(true)}>{t("log.filterProblems")}</button>
          </div>
        </div>
        <div className="modal-body log-modal-body" ref={corpoRef}>
          {erro && <div className="modal-error">{erro}</div>}
          {eventos === null && !erro && <p className="nota-painel nota-painel--compacta">{t("log.loading")}</p>}
          {eventos !== null && visiveis.length === 0 && (
            <p className="log-empty">{soProblemas ? t("log.emptyProblems") : t("log.empty")}</p>
          )}
          <ul className="log-list">
            {visiveis.map((e, i) => (
              <LogRow
                key={`${e.ts}-${visiveis.length - i}`}
                evento={e}
                emFoco={!!focusTs && e.ts === focusTs}
                t={t}
                locale={i18n.language}
              />
            ))}
          </ul>
        </div>
        <div className="modal-actions">
          {electron && (
            <div className="log-modal-folders">
              <button className="btn ghost" title={t("log.appLogTitle")} onClick={() => abrirPasta(() => window.iatexto.openLogsFolder())}>
                {t("log.appLog")}
              </button>
              {folderPath && (
                <button className="btn ghost" title={t("log.projectFolderTitle")} onClick={() => abrirPasta(() => window.iatexto.openFolder(pastaDeLogsDoProjeto(folderPath)))}>
                  {t("log.projectFolder")}
                </button>
              )}
            </div>
          )}
          <button className="btn ghost" onClick={copiar} disabled={!visiveis.length}>{t("log.copy")}</button>
          <button className="btn ghost" onClick={onClose}>{t("log.close")}</button>
        </div>
      </div>
    </div>
  );
}

// Uma linha do registro: ponto de nível, hora, etapa e texto; o traceback
// fica recolhido atrás de "detalhes" (aberto quando a linha está em foco).
function LogRow({ evento, emFoco, t, locale }) {
  const rotulo = evento.etapa && ROTULO_DO_STAGE[evento.etapa];
  return (
    <li className={`log-row${emFoco ? " log-row--focus" : ""}`} data-ts={evento.ts}>
      <span className={`log-dot log-dot--${evento.nivel}`} title={t(`log.levels.${evento.nivel}`, { defaultValue: evento.nivel })} />
      <span className="log-time">{horaDoEvento(evento.ts, locale)}</span>
      <div className="log-text">
        {rotulo && <span className="log-stage">{t(rotulo)}</span>}
        <span>{textoDoEvento(evento, t, locale)}</span>
        {evento.origem && <span className="log-origin"> · {evento.origem}</span>}
        {evento.detalhe && (
          <details className="log-detail" open={emFoco}>
            <summary>{t("log.details")}</summary>
            <pre>{evento.detalhe}</pre>
          </details>
        )}
      </div>
    </li>
  );
}
