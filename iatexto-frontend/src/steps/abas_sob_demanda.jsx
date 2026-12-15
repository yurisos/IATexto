// Barra de abas sob demanda da Etapa 08.
// A barra mostra só as abas abertas; o "+" no fim abre o catálogo dos
// resultados e o escolhido vira aba. O × oculta a aba, com confirmação; o
// resultado continua no projeto.
import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Popover } from "../orchestration/primitives.jsx";
import { useDialogsOpcional } from "../ui_dialogs.jsx";
import { Icone } from "../network/chrome.jsx";

// "Não perguntar de novo" vale enquanto o app estiver aberto: só em
// memória, nunca gravado.
let ocultarSemPerguntar = false;

// Estado do item no catálogo, em ícone: olho aberto em carmim para a aba
// aberta, olho riscado para o resultado guardado sem aba. O nome do estado
// fica no balão.
function IconeDoEstado({ estado, className = "" }) {
  const { t } = useTranslation("results");
  if (!estado) return null;
  const titulo = t(estado === "aberta" ? "catalogo.stateOpen" : "catalogo.stateHidden");
  return (
    <span className={`r7-estado r7-estado--${estado} ${className}`} title={titulo} aria-label={titulo}>
      <Icone nome={estado === "aberta" ? "olho" : "olhoRiscado"} size={14} />
    </span>
  );
}

// Abas na ordem da barra, o × de cada uma e o "+" com o catálogo no fim.
// ``abas``: ``{ chave, rotulo, titulo }``; ``catalogo``: ``{ chave, nome,
// desc, estado, indisponivel }`` ou ``null`` (o viewer não tem "+" nem ×).
function BarraDeAbas({ abas, ativa, onAtivar, catalogo, onAbrir, onOcultar }) {
  const { t } = useTranslation("results");
  const dialogs = useDialogsOpcional();
  const [aberto, setAberto] = useState(false);
  const maisRef = useRef(null);

  const ocultar = async (aba) => {
    if (!ocultarSemPerguntar && dialogs) {
      const ok = await dialogs.confirm({
        title: t("catalogo.hide.title", { nome: aba.titulo }),
        message: t("catalogo.hide.message"),
        okLabel: t("catalogo.hide.ok"),
        naoPerguntar: t("catalogo.hide.dontAsk"),
        onNaoPerguntar: () => { ocultarSemPerguntar = true; },
      });
      if (!ok) return;
    }
    onOcultar(aba.chave);
  };
  const escolher = (item) => {
    setAberto(false);
    onAbrir(item.chave);
  };

  return (
    <div className="r7-tabbar">
      {abas.map((aba) => (
        <div
          key={aba.chave}
          className={"r7-tab" + (ativa === aba.chave ? " active" : "")}
          onClick={() => onAtivar(aba.chave)}
          title={aba.titulo !== aba.rotulo ? aba.titulo : undefined}
        >
          {aba.rotulo}
          {catalogo && (
            <button
              type="button"
              className="r7-tab__fechar"
              title={t("catalogo.close", { nome: aba.titulo })}
              aria-label={t("catalogo.close", { nome: aba.titulo })}
              onClick={(e) => { e.stopPropagation(); ocultar(aba); }}
            >
              ×
            </button>
          )}
        </div>
      ))}
      {catalogo && (
        <>
          <button
            ref={maisRef}
            type="button"
            className={"section-switch__opt r7-tab-mais" + (aberto ? " open" : "")}
            title={t("catalogo.open")}
            aria-label={t("catalogo.open")}
            aria-expanded={aberto}
            onClick={() => setAberto((v) => !v)}
          >
            +
          </button>
          <Popover open={aberto} onClose={() => setAberto(false)} anchorRef={maisRef} width={340}>
            <div className="r7-catalogo" role="menu">
              {catalogo.map((item) => (
                <button
                  key={item.chave}
                  type="button"
                  role="menuitem"
                  className={"r7-catalogo__item" + (item.estado === "aberta" ? " is-aberta" : "")}
                  disabled={Boolean(item.indisponivel)}
                  title={item.indisponivel || undefined}
                  onClick={() => escolher(item)}
                >
                  <span className="r7-catalogo__nome">{item.nome}</span>
                  <IconeDoEstado estado={item.estado} className="r7-catalogo__estado" />
                  <span className="r7-catalogo__desc">{item.indisponivel || item.desc}</span>
                </button>
              ))}
            </div>
          </Popover>
        </>
      )}
    </div>
  );
}

export { BarraDeAbas, IconeDoEstado };
