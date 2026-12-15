// main.jsx (standalone) — ponto de entrada do viewer offline.
//
// Monta só a tela de resultados (``StepResults``, a mesma da Etapa 08 do
// assistente) sobre os dados embutidos em ``window.__IATEXTO_PACKAGE__``,
// sem o assistente (Etapas 01 a 07), sem projeto persistido e sem backend —
// tudo que ``StepResults``/``ResultsCanvas`` precisam é fornecido aqui
// como um objeto ``backend`` cujo ``.api`` é o ``staticApi``.
//
// ``state``/``setState`` imitam a fatia de estado do wizard que
// ``ResultsCanvas`` lê (``state.metadata.variables`` decide quais abas
// aparecem; ``state.vizConfigs`` guarda a aba/tópico selecionados) — mas
// aqui ``setState`` só atualiza um ``useState`` local: não há projeto
// para persistir, e cada abertura do pacote começa do zero.
//
// ``ExportMenu`` (montar o pacote ao vivo) mora no cabeçalho de
// ``StepResults`` e se esconde sozinho com ``backend.standalone``; a
// pílula de máscara e a aba de coerência viram só leitura pelo mesmo flag.
//
// Layout: reaproveita as classes ``.topbar``/``.wizard-view``/
// ``.wizard-stage``/``.wizard-body``/``.panel--full`` do app principal
// (não reimplementa) para que o viewer preencha a tela do dispositivo
// exatamente como a Etapa 08 preenche a janela do app — sem essas
// classes ``.panel-main`` fica sem altura definida (herda só o
// tamanho do conteúdo) e o viewer não estica além disso. O topbar não
// tem pra onde navegar (não há "Projetos" nem outra etapa fora deste
// pacote), então mostra só a marca.

import React, { useState } from "react";
import ReactDOM from "react-dom/client";
import { Trans, useTranslation } from "react-i18next";

import i18n, { UI_LANGS } from "../i18n/index.js";
import { BrandMark } from "../orchestration/wizard_ui.jsx";
import { StepResults } from "../steps/step8_results.jsx";
import { DialogProvider } from "../ui_dialogs.jsx";
import { carregarFontesDoApp } from "../fontes_do_app.js";
import { installActiveScrollbar } from "../rolagem_ativa.js";
import { installShortcuts } from "../shortcuts.js";
import { definirExportSemServidor } from "../exports/arquivos.js";
import { definirFiltrosDaSessao } from "../network/filtros_armazem.js";
import { definirVistasFixas } from "../network/layout_store.js";
import { lerDoPacote, staticApi, temArquivoComPrefixo } from "./staticApi.js";
import "../styles.css";

// O pacote abre no idioma em que foi exportado (``lang`` embutido pelo
// backend), não no do navegador de quem o recebe. Não persiste a escolha:
// o localStorage de ``file://`` é compartilhado entre pacotes diferentes.
const idiomaDoPacote = typeof window !== "undefined" ? window.__IATEXTO_PACKAGE__?.lang : null;
if (UI_LANGS.includes(idiomaDoPacote)) i18n.changeLanguage(idiomaDoPacote);

function PacoteInvalido() {
  const { t } = useTranslation("results");
  return (
    <div
      style={{
        maxWidth: 560,
        margin: "15vh auto",
        padding: 24,
        fontFamily: "var(--sans, sans-serif)",
        color: "var(--ink, #222)",
        textAlign: "center",
        lineHeight: 1.6,
      }}
    >
      <h1 style={{ fontSize: 18, marginBottom: 8 }}>{t("standalone.corruptTitle")}</h1>
      <p>
        <Trans
          t={t}
          i18nKey="standalone.corruptText"
          values={{ file: `${t("exports:files.viewerNoHash", { project: "…" })}.html` }}
          components={{ code: <code /> }}
        />
      </p>
    </div>
  );
}

function StandaloneApp() {
  const { t } = useTranslation("results");
  const pkg = typeof window !== "undefined" ? window.__IATEXTO_PACKAGE__ : null;
  const wizardState = lerDoPacote("config.json")?.wizard_state ?? {};
  const [state, setState] = useState(wizardState);
  const projeto = pkg?.projeto || t("standalone.exportedProjectName");

  const backend = {
    api: staticApi,
    // Sinaliza pros popovers de config (AFC, UMAP, redes) que não há
    // backend pra recalcular nada — cada um usa isso pra restringir o
    // formulário aos campos que só reestilizam a figura já embutida
    // (ver ``config_popover.jsx`` e os popovers de ``step8_results.jsx``).
    standalone: true,
    // Pra abas de visualização OPCIONAL (AFC, UMAP, rede de tópicos, rede
    // de palavras do corpus, coerência) — o pacote só as embute se o
    // usuário chegou a abrir a aba/rodar a análise no app antes de
    // exportar. Sem esse aviso, a aba apareceria vazia e tentaria buscar
    // um arquivo que não existe (``ResultsCanvas`` usa isto pra nem
    // listar a aba — ver ``visibleGlobalTabs``).
    hasFile: (caminho) => Boolean(pkg?.files && Object.prototype.hasOwnProperty.call(pkg.files, caminho)),
    // Se há algum arquivo sob ``prefixo``: as redes de palavras vêm uma por
    // card (``data/word-networks/...``).
    hasFilePrefix: temArquivoComPrefixo,
    project: {
      id: "standalone",
      name: projeto,
      backend: { completedStages: ["load", "segment", "preprocess", "vectorize", "embed", "model"] },
    },
    refresh: () => {},
    ensureStage: () => Promise.resolve(),
    pipelineRunning: false,
  };

  // Mesmo formato do nome do arquivo do pacote ("Resultados -
  // <Projeto> - <data>") — a data identifica esta exportação específica
  // e sobrevive a renomear o arquivo ao extrair (vem de ``pkg.data``,
  // embutido pelo backend, não do nome do arquivo aberto).
  const titleKicker = pkg?.data
    ? t("exports:files.viewer", { project: projeto, date: pkg.data })
    : t("exports:files.viewerNoHash", { project: projeto });

  return (
    <div className="app app--viewer">
      <div className="topbar">
        <div className="brand" style={{ cursor: "default" }}>
          <BrandMark />
          <span className="brand-name">IATexto</span>
        </div>
      </div>
      <div className="wizard-view">
        <div className="wizard-stage">
          <div className="wizard-body">
            <div className="panel panel--full">
              <StepResults
                state={state}
                setState={setState}
                backend={backend}
                isActive={true}
                titleKicker={titleKicker}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Os downloads de dados saem do navegador (``exports_offline.js``): os
// menus escondem o que só o backend escreve.
definirExportSemServidor(true);

// As redes abrem como estavam na tela: congeladas no desenho salvo e com
// os filtros da exportação, guardados só nesta sessão.
definirVistasFixas(true);
definirFiltrosDaSessao(lerDoPacote("data/network-filters.json"), "standalone");

const pkgPresente =
  typeof window !== "undefined" &&
  window.__IATEXTO_PACKAGE__ &&
  window.__IATEXTO_PACKAGE__.files;

installShortcuts();
installActiveScrollbar();

// As fontes do canvas carregam antes da primeira renderização (ver
// ``fontes_do_app.js``).
carregarFontesDoApp().then(() =>
  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <DialogProvider>{pkgPresente ? <StandaloneApp /> : <PacoteInvalido />}</DialogProvider>
    </React.StrictMode>,
  ),
);
