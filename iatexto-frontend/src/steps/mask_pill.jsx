// mask_pill.jsx — indicador de máscara ativa no cabeçalho da Etapa 08
//
// Os exports seguem a máscara ativa, então ela precisa ser visível e
// trocável sem voltar para a Etapa 07. A pílula fica à esquerda do menu
// de exportação e **some quando a ativa é Original**: o cabeçalho volta a
// ser o de sempre, e a presença dela já é o sinal de que os rótulos
// exibidos não são os canônicos.

import React from "react";
import { useTranslation } from "react-i18next";
import { avisarMascaraMudou, useMascaraMudou } from "../mask_bus.js";

// Pílula + popover com as máscaras e a cobertura de cada uma.
function MaskPill({ backend, totalTopics }) {
  const { t } = useTranslation("results");
  const [doc, setDoc] = React.useState(null);
  const [aberto, setAberto] = React.useState(false);
  const [ocupado, setOcupado] = React.useState(false);
  const caixa = React.useRef(null);
  const api = backend.api;
  const id = backend.project.id;

  // A Etapa 08 não remonta ao voltar a ser a etapa ativa, então criar,
  // renomear ou excluir uma máscara na Etapa 07 só chega aqui pelo aviso.
  const carregar = React.useCallback(
    () =>
      api
        .getMasks(id)
        .then(setDoc)
        .catch(() => undefined),
    [api, id],
  );

  React.useEffect(() => {
    carregar();
  }, [carregar]);
  useMascaraMudou(carregar);

  // Clique fora fecha o popover — é um menu de cabeçalho, não um modal.
  React.useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => {
      if (caixa.current && !caixa.current.contains(e.target)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  const ativa = doc && doc.active;
  if (!ativa) return null;

  // No viewer exportado a máscara vem aplicada no pacote e não há com
  // quem trocar: a pílula só informa, sem menu.
  if (backend.standalone) {
    return (
      <span className="mask-pill mask-pill--fixa">
        <span className="mask-pill-k">{t("maskPill.kicker")}</span>
        <span className="mask-pill-v">{ativa}</span>
      </span>
    );
  }

  const trocar = async (nome) => {
    setOcupado(true);
    try {
      const res = await backend.api.setActiveMask(backend.project.id, nome);
      setDoc(res.masks);
      setAberto(false);
      avisarMascaraMudou();
    } catch {
      setAberto(false);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <span className="mask-pill-wrap" ref={caixa}>
      <button
        type="button"
        className="mask-pill"
        onClick={() => setAberto((v) => !v)}
        disabled={ocupado}
        title={t("maskPill.title")}
      >
        <span className="mask-pill-k">{t("maskPill.kicker")}</span>
        <span className="mask-pill-v">{ativa}</span>
        <span className="mask-pill-caret">▾</span>
      </button>
      {aberto && (
        <div className="mask-pop">
          <button type="button" className="mask-pop-item" onClick={() => trocar(null)}>
            <span>{t("maskPill.original")}</span>
            <span className="mask-pop-count">·</span>
          </button>
          {(doc.masks || []).map((m) => (
            <button
              type="button"
              key={m.name}
              className={"mask-pop-item" + (m.name === ativa ? " active" : "")}
              onClick={() => trocar(m.name)}
            >
              <span>
                {m.name}
                {m.stale && " ⚠"}
              </span>
              <span className="mask-pop-count">
                {(m.coverage && m.coverage.topics) || 0}/{totalTopics || 0}
              </span>
            </button>
          ))}
          <div className="mask-pop-foot">{t("maskPill.editHint")}</div>
        </div>
      )}
    </span>
  );
}

export { MaskPill };
