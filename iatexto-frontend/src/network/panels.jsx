// panels.jsx — download das redes da Etapa 08: o ícone do cabeçalho do card
// (``MenuDaRede``) e o registro que cada desenho faz para ser exportado
// (``useExportDaRede``).
//
// O ícone mora no cabeçalho da seção e o desenho, no corpo, com uma rede
// por card (as outras ficam montadas e escondidas). Em vez de passar refs
// pela árvore, cada desenho pendura no próprio elemento (``.r7-net-box``,
// marcado com ``data-rede-exportavel``) as funções de exportar, e o ícone
// procura a rede visível do bloco. Os menus de canto do desenho moram em
// ``chrome.jsx``; os conteúdos, em ``physics.jsx`` e ``filters.jsx``.

import React, { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { nomeDeArquivo as nomeDeArquivoUnico } from "../exports/arquivos.js";
import { MenuDeDownload } from "../exports/menu_de_download.jsx";
import i18n from "../i18n/index.js";
import { EXPORT_SCALES } from "./export.js";

const rotuloSt = { display: "block", fontSize: 12, color: "var(--ink-2)", marginBottom: 8 };
const seletorSt = { display: "block", width: "100%", marginTop: 4, boxSizing: "border-box" };

// Formatos dos dados de uma rede: GraphML, nós e ligações em
// planilha ou CSV (``.zip``) e JSON node-link.
const FORMATOS_DE_REDE = ["graphml", "xlsx", "csv", "json"];

// Nome do arquivo baixado no padrão único (``exports/arquivos.js``): a
// primeira parte é a vista, as outras o recorte.
function nomeDeArquivo(partes, extensao) {
  const [vista, ...recorte] = (partes || []).filter((p) => p != null && p !== "");
  return nomeDeArquivoUnico({ vista, recorte, ext: extensao });
}

// O que a rede visível do bloco de ``ancora`` registrou, ou ``null``. Sem
// layout (testes), fica a primeira do bloco.
function redeDoBloco(ancora) {
  const bloco = ancora?.closest?.(".r7-panel-section");
  const redes = [...(bloco?.querySelectorAll("[data-rede-exportavel]") || [])];
  const visivel = redes.find((el) => el.offsetParent !== null) || redes[0];
  return visivel?.__exportarRede?.current || null;
}

// O registro da rede, ou o erro que o menu mostra como aviso.
function exigirRede(ancora) {
  const rede = redeDoBloco(ancora);
  if (!rede) throw new Error(i18n.t("common:downloadMenu.noPlot"));
  return rede;
}

// Ref de callback para o ``.r7-net-box`` de um desenho: pendura nele o
// registro de exportação, sempre com os valores do último render.
// ``api``: ``{ escala, setEscala, enquadramento, setEnquadramento,
// dicaDoTamanho, salvarPng(), exportarDados(formato, modo) }``.
function useExportDaRede(api) {
  const ref = useRef(api);
  ref.current = api;
  return useCallback((el) => {
    if (el) el.__exportarRede = ref;
  }, []);
}

// Enquadramento e resolução do PNG, lidos da rede visível e gravados nela
// (são escolhas da vista dessa rede, que ficam guardadas com ela).
function ControlesDaImagem({ anchorRef }) {
  const { t } = useTranslation("netui");
  const rede = redeDoBloco(anchorRef.current);
  const [escala, setEscala] = useState(rede?.escala ?? EXPORT_SCALES[0]);
  const [enquadramento, setEnquadramento] = useState(rede?.enquadramento ?? "atual");
  if (!rede) return null;
  return (
    <div className="download-menu__controls">
      <label style={rotuloSt}>
        {t("export.framing")}
        <select
          value={enquadramento}
          onChange={(e) => { setEnquadramento(e.target.value); rede.setEnquadramento(e.target.value); }}
          style={seletorSt}
        >
          <option value="atual">{t("export.currentView")}</option>
          <option value="inteira">{t("export.wholeNetwork")}</option>
        </select>
      </label>
      <label style={rotuloSt}>
        {t("export.resolution")}
        <select
          value={escala}
          onChange={(e) => { setEscala(Number(e.target.value)); rede.setEscala(Number(e.target.value)); }}
          style={seletorSt}
        >
          {EXPORT_SCALES.map((s) => (
            <option key={s} value={s}>{t("export.scaleFactor", { n: s })}</option>
          ))}
        </select>
        {rede.dicaDoTamanho?.(escala) && (
          <span className="net-corner-panel__note">{rede.dicaDoTamanho(escala)}</span>
        )}
      </label>
    </div>
  );
}

// Ícone de download do cabeçalho de uma rede. A imagem e os dados descrevem
// a rede visível do card, com os parâmetros dela. ``comDados`` é falso no
// viewer, que não tem backend para montar os arquivos.
function MenuDaRede({ oQue, comDados = true }) {
  return (
    <MenuDeDownload
      oQue={oQue}
      imagem={{
        formatos: ["png"],
        controles: (anchorRef) => <ControlesDaImagem anchorRef={anchorRef} />,
        baixar: (_formato, ancora) => exigirRede(ancora).salvarPng(),
      }}
      dados={comDados ? {
        formatos: FORMATOS_DE_REDE,
        variasTabelas: true,
        completo: true,
        baixar: (formato, modo, ancora) => exigirRede(ancora).exportarDados(formato, modo),
      } : null}
    />
  );
}

export { MenuDaRede, nomeDeArquivo, useExportDaRede };
