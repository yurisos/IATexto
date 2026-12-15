// main.jsx — ponto de entrada do Vite.
//
// Monta o componente ``App`` em ``#root`` e puxa a folha de estilo
// global. Todo o resto cascateia daqui através de imports de módulos
// ES (sem mais globais em ``window``).

import React from "react";
import ReactDOM from "react-dom/client";

import "./i18n/index.js";
import App from "./orchestration/app.jsx";
import { AvisoDeArquivoSalvo } from "./exports/aviso_de_salvo.jsx";
import { DialogProvider } from "./ui_dialogs.jsx";
import { carregarFontesDoApp } from "./fontes_do_app.js";
import { followUiZoom } from "./ui_prefs.js";
import { installActiveScrollbar } from "./rolagem_ativa.js";
import { installShortcuts } from "./shortcuts.js";
import "./styles.css";

followUiZoom();
installShortcuts();
installActiveScrollbar();

// As fontes do canvas carregam antes da primeira renderização (ver
// ``fontes_do_app.js``).
carregarFontesDoApp().then(() =>
  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <DialogProvider>
        <App />
        <AvisoDeArquivoSalvo />
      </DialogProvider>
    </React.StrictMode>,
  ),
);
