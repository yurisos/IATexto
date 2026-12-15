// exports/aviso_de_salvo.jsx — o aviso "Salvo · <arquivo>" no rodapé depois
// de cada export salvo no app: botões para abrir o arquivo no programa
// padrão e para mostrá-lo selecionado na pasta.
//
// Só no Electron: o processo principal avisa quando um download termina,
// com o caminho escolhido no "Salvar como". No navegador (dev, viewer) a
// ponte não existe e o próprio navegador mostra o download.

import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { useDialogsOpcional } from "../ui_dialogs.jsx";

// Quanto tempo o aviso fica na tela, em ms: o bastante para alcançar um
// dos botões.
const TEMPO_DO_AVISO = 8000;

/**
 * Componente sem desenho próprio: escuta os downloads concluídos e mostra
 * o aviso. Montado uma vez, dentro do ``DialogProvider``.
 */
function AvisoDeArquivoSalvo() {
  const { t } = useTranslation("common");
  const dialogs = useDialogsOpcional();

  useEffect(() => {
    const ponte = typeof window !== "undefined" ? window.iatexto : null;
    if (!dialogs || !ponte?.onDownloadSaved) return undefined;
    const avisarFalha = (mensagem) => {
      if (mensagem) dialogs.toast({ kind: "error", title: t("savedFile.openFailed"), message: mensagem });
    };
    return ponte.onDownloadSaved(({ caminho, nome }) => {
      dialogs.toast({
        kind: "success",
        title: t("savedFile.saved"),
        message: nome,
        ttl: TEMPO_DO_AVISO,
        actions: [
          { label: t("savedFile.open"), onClick: () => ponte.openSaved(caminho).then(avisarFalha) },
          { label: t("savedFile.showInFolder"), onClick: () => ponte.showSaved(caminho).then(avisarFalha) },
        ],
      });
    });
  }, [dialogs, t]);

  return null;
}

export { AvisoDeArquivoSalvo };
