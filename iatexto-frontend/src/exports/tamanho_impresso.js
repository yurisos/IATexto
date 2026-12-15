// exports/tamanho_impresso.js — o tamanho do PNG exportado no menu de
// download: os pixels e o tamanho impresso que a densidade gravada
// (``png_dpi.js``) declara.

import i18n, { localeUi } from "../i18n/index.js";
import { DPI_DE_EXPORTACAO, POLEGADA_EM_CM } from "./png_dpi.js";

// "5.120 × 3.200 px · ≈ 21,7 × 13,5 cm a 600 dpi".
function tamanhoImpresso(larguraPx, alturaPx, dpi = DPI_DE_EXPORTACAO) {
  const loc = localeUi();
  const px = (v) => Math.round(v).toLocaleString(loc);
  const cm = (v) => ((v / dpi) * POLEGADA_EM_CM).toLocaleString(loc, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  return i18n.t("common:downloadMenu.printSize", {
    px: `${px(larguraPx)} × ${px(alturaPx)}`,
    cm: `${cm(larguraPx)} × ${cm(alturaPx)}`,
    dpi,
  });
}

export { tamanhoImpresso };
