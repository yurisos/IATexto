// exports/documentos.jsx — o ícone de download dos conjuntos de documentos:
// os característicos de um tópico, os do tópico inicial (folha do
// dendrograma pré-fusão) e o
// recorte da aba Corpus. O arquivo é gerado no backend, com a mesma ordem,
// busca e filtro da tela; o menu só escolhe o formato e, nos
// característicos, a quantidade.

import React from "react";
import { useTranslation } from "react-i18next";

import { FORMATOS_DE_DOCUMENTOS, MenuDeDownload } from "./menu_de_download.jsx";

// Nome da vista na dica do ícone, por tipo de conjunto.
const VISTA = {
  topic: "exports:view.names.documentsTopic",
  preFusion: "exports:view.names.documentsPreFusion",
  corpus: "exports:view.names.documentsCorpus",
};

/**
 * Menu de download de um conjunto de documentos.
 *
 * - ``conjunto``: ``topic``, ``preFusion`` ou ``corpus``.
 * - ``topicN``: o tópico (atual ou inicial); ``filtro``: o da aba Corpus.
 * - ``busca``, ``total`` e ``bytesPorItem``: da consulta corrente da tela.
 *
 * No viewer, só os característicos de um tópico, gerados no navegador
 * a partir dos documentos embutidos (``exports_offline.js``).
 */
function MenuDeDocumentos({ backend, conjunto, topicN = null, filtro = null, busca = "", total = 0, bytesPorItem = null }) {
  const { t } = useTranslation();
  const projectId = backend?.project?.id;
  if (!projectId || !backend?.api?.downloadDocumentSet) return null;
  if (backend.standalone && conjunto !== "topic") return null;
  const baixar = (formato, quantidade) =>
    backend.api.downloadDocumentSet(projectId, { conjunto, topicN, busca, quantidade, filtro }, formato);
  return (
    <MenuDeDownload
      oQue={t(VISTA[conjunto])}
      documentos={{
        formatos: FORMATOS_DE_DOCUMENTOS,
        baixar,
        total,
        bytesPorItem,
        unidade: conjunto === "corpus" ? "texts" : "documents",
        comQuantidade: conjunto !== "corpus",
      }}
    />
  );
}

export { MenuDeDocumentos };
