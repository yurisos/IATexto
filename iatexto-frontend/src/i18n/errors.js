// Mensagens de erro vindas do backend, no idioma da UI.
//
// O backend manda erros acionáveis com código (``{code, params, message}``,
// ver ``iatexto/src/iatexto/i18n.py``) e o texto sai de ``errors.json``.
// Erro sem código é falha interna: vira a frase genérica traduzida, com o
// texto técnico original entre parênteses para quem for dar suporte.

import i18n from "./index.js";

export function mensagemDeErro(erro) {
  if (!erro) return "";
  if (typeof erro === "string") return i18n.t("errors:unexpected", { detail: erro });
  if (erro.code) {
    return i18n.t(`errors:${erro.code}`, { ...(erro.params || {}), defaultValue: erro.message || erro.code });
  }
  const tecnico = erro.message || erro.type || JSON.stringify(erro);
  return i18n.t("errors:unexpected", { detail: tecnico });
}
