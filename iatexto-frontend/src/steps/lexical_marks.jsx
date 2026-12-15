// lexical_marks.jsx — marcações da Etapa 04 que viram entradas das listas do
// usuário na Etapa 03.
//
// É na Etapa 04 que o usuário vê o que a normalização juntou e o que saiu
// como stopword, então é ali que ele decide: uma linha do vocabulário vira
// stopword, uma stopword reconhecida vira palavra válida. As marcações são um
// RASCUNHO — ficam pendentes, visíveis nas próprias tabelas, e são gravadas
// nas listas em bloco ao aplicar. Aplicar só grava: o pré-processamento
// fica desatualizado e o usuário decide quando executar de novo.
//
// As duas marcações não gravam a mesma coisa:
//
// - **Linha do vocabulário → stopword.** A linha é o token FINAL, e a lista
//   age antes do stem e da remoção de acentos. O backend traduz a linha para
//   os tokens de decisão (``escol`` → ``escola``, ``escolar``), que removem
//   o grupo inteiro de cada lema.
// - **Stopword reconhecida → válida.** A linha é a forma escrita, e a palavra
//   a preservar é literal: resgata só ela. Quando a forma saiu por uma
//   personalizada escrita exatamente assim e que não leva mais nada, o jeito
//   limpo é tirá-la da lista de personalizadas. Forma descartada por uma
//   correção ``forma → ∅`` não pode ser marcada: a correção vence a
//   preservação, e o caminho é o dicionário de correções.
//
// O rascunho fica no navegador, por projeto: sobrevive à troca de etapa e ao
// fechamento do app, e nunca vai para o servidor.

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

const VAZIO = { stop: {}, keep: {} };

function chaveDoRascunho(projectId) {
  return `iatexto.lexicalMarks.${projectId}`;
}

function lerRascunho(projectId) {
  if (!projectId) return VAZIO;
  try {
    const bruto = window.localStorage.getItem(chaveDoRascunho(projectId));
    const lido = bruto ? JSON.parse(bruto) : null;
    return lido && lido.stop && lido.keep ? lido : VAZIO;
  } catch {
    return VAZIO;
  }
}

function gravarRascunho(projectId, marcas) {
  if (!projectId) return;
  try {
    const chave = chaveDoRascunho(projectId);
    if (Object.keys(marcas.stop).length || Object.keys(marcas.keep).length) {
      window.localStorage.setItem(chave, JSON.stringify(marcas));
    } else {
      window.localStorage.removeItem(chave);
    }
  } catch {
    // Sem armazenamento (janela privada, dados bloqueados): o rascunho
    // vale só enquanto a etapa estiver aberta.
  }
}

// Rascunho de marcações do projeto. ``stop`` é indexado pela linha do
// vocabulário e guarda a frequência (para o impacto na revisão); ``keep`` é
// indexado pela forma e guarda o motivo da remoção, que decide o que a
// aplicação grava.
export function useLexicalMarks(projectId) {
  const [marcas, setMarcas] = useState(() => lerRascunho(projectId));

  useEffect(() => setMarcas(lerRascunho(projectId)), [projectId]);

  const mudar = useCallback(
    (fn) =>
      setMarcas((atual) => {
        const novas = fn(atual);
        gravarRascunho(projectId, novas);
        return novas;
      }),
    [projectId]
  );

  const alternarStop = useCallback(
    (linha) =>
      mudar((atual) => {
        const stop = { ...atual.stop };
        if (stop[linha.palavra]) delete stop[linha.palavra];
        else stop[linha.palavra] = { palavra: linha.palavra, frequencia: linha.frequencia || 0 };
        return { ...atual, stop };
      }),
    [mudar]
  );

  const alternarKeep = useCallback(
    (linha) =>
      mudar((atual) => {
        const keep = { ...atual.keep };
        if (keep[linha.stopword]) delete keep[linha.stopword];
        else
          keep[linha.stopword] = {
            forma: linha.stopword,
            contagem: linha.contagem || 0,
            motivo: linha.motivo || null,
            via: linha.via || null,
            grupo: linha.grupo || 0,
          };
        return { ...atual, keep };
      }),
    [mudar]
  );

  const descartar = useCallback(() => mudar(() => VAZIO), [mudar]);

  return { marcas, alternarStop, alternarKeep, descartar };
}

// O que uma marcação de stopword reconhecida grava. Tirar da lista de
// personalizadas só quando a entrada é a própria forma e não leva mais nada:
// com grupo, tirá-la traria de volta formas que o usuário não marcou.
export function acaoDaPreservacao(marca) {
  if (marca.motivo === "descarte") return "bloqueada";
  if (marca.motivo === "personalizada" && !marca.via && !(marca.grupo > 0)) return "tiraPersonalizada";
  return "preserva";
}

// As listas depois de aplicar o rascunho. As remoções entram primeiro e as
// preservações por último, para uma forma marcada como válida ganhar de uma
// linha marcada como stopword no mesmo lote.
export function planejarAplicacao(resolucao, marcas, stopAtuais, keepAtuais) {
  const stop = [...stopAtuais];
  let keep = [...keepAtuais];
  const acrescentar = (lista, palavra) => {
    if (!lista.includes(palavra)) lista.push(palavra);
  };
  for (const palavra of Object.keys(marcas.stop)) {
    const linha = resolucao?.[palavra];
    if (!linha) continue;
    linha.tokens.forEach((token) => acrescentar(stop, token));
    const formas = new Set(linha.formas.map((f) => f.toLowerCase()));
    keep = keep.filter((w) => !formas.has(w));
  }
  let stopFinal = stop;
  for (const marca of Object.values(marcas.keep)) {
    const forma = marca.forma.toLowerCase();
    const acao = acaoDaPreservacao(marca);
    if (acao === "tiraPersonalizada") stopFinal = stopFinal.filter((w) => w !== forma);
    else if (acao === "preserva") acrescentar(keep, forma);
  }
  return { customStopwords: stopFinal, customKeepwords: keep };
}

// Texto da dica de uma stopword reconhecida: por que ela saiu.
export function dicaDoMotivo(t, linha) {
  if (!linha.motivo) return undefined;
  if (linha.motivo === "descarte") return t("lexical.marks.reason.discard");
  if (linha.motivo === "personalizada") {
    if (linha.via) return t("lexical.marks.reason.customVia", { via: linha.via });
    return linha.grupo > 0
      ? t("lexical.marks.reason.customGroup", { count: linha.grupo })
      : t("lexical.marks.reason.custom");
  }
  return linha.via
    ? t("lexical.marks.reason.listVia", { via: linha.via })
    : t("lexical.marks.reason.list");
}

// Barra das pendências, acima das tabelas. A revisão é a própria tabela: o
// usuário vê cada linha marcada enquanto marca e desmarca, então basta
// aplicar ou descartar o lote.
export function PendingMarksBar({ marcas, aplicando, travada, erro, onAplicar, onDescartar }) {
  const { t } = useTranslation("preparation");
  const nStop = Object.keys(marcas.stop).length;
  const nKeep = Object.keys(marcas.keep).length;
  if (!nStop && !nKeep) return null;
  return (
    <div className="lexical-marks-bar">
      <span className="lexical-marks-bar__count">
        {[
          nStop ? t("lexical.marks.pendingStop", { count: nStop }) : null,
          nKeep ? t("lexical.marks.pendingKeep", { count: nKeep }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        {erro && <span style={{ color: "var(--warn)", marginLeft: 8 }}>⚠ {erro}</span>}
      </span>
      <button type="button" className="chip" onClick={onDescartar} disabled={aplicando || travada}>
        {t("lexical.marks.discard")}
      </button>
      <button
        type="button"
        className="chip selected"
        onClick={onAplicar}
        disabled={aplicando || travada}
        title={t("lexical.marks.applyTitle")}
      >
        {aplicando ? "↻" : t("lexical.marks.apply")}
      </button>
    </div>
  );
}
