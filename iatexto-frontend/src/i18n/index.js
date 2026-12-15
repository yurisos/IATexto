// i18n — internacionalização do app.
//
// Os idiomas da interface vêm de ``locales/idiomas.json``: código, nome no
// próprio idioma (o que o seletor mostra), sigla, tag BCP-47 e separadores
// numéricos. A ordem do arquivo é a ordem do menu. O mesmo registro é lido
// pelo Electron e pelo backend; incluir um idioma é uma entrada ali e uma
// pasta ``locales/<codigo>/`` com todos os namespaces (o teste de paridade
// confere as duas coisas).
//
// FONTE ÚNICA de todo texto que o usuário vê: os JSONs em ``locales/<lang>/
// <namespace>.json``. O pt é o canônico; en e es espelham as mesmas chaves.
// Três leitores usam os mesmos arquivos:
//
// - esta UI (e o viewer do pacote exportado), via ``import.meta.glob``
//   eager: o Vite inlina tudo no bundle, a troca de idioma é instantânea e
//   funciona sob ``file://``;
// - o backend Python (``iatexto/src/iatexto/i18n.py``), para o que ele
//   escreve em arquivo: ``report`` (relatório metodológico) e ``exports``
//   (tabelas, nomes de arquivo). Erros do backend chegam com código e são
//   traduzidos aqui, por ``errors`` (ver ``errors.js``);
// - o processo principal do Electron (``electron/main.cjs``), para o
//   splash e os diálogos nativos: ``electron``.
//
// Resolução do idioma inicial: escolha persistida do usuário
// (localStorage) > idioma do navegador, pela parte antes do hífen > en.
// Fora dos idiomas do registro o padrão é inglês, não português: quem não
// lê nenhum deles tem mais chance de ler inglês. O viewer
// exportado abre no idioma em que o pacote foi gerado.

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import IDIOMAS from "./locales/idiomas.json";

export const UI_LANG_LS_KEY = "iatexto_ui_lang";
export const IDIOMAS_UI = IDIOMAS;
export const UI_LANGS = IDIOMAS.map((idioma) => idioma.codigo);

const modules = import.meta.glob("./locales/*/*.json", {
  eager: true,
  import: "default",
});

const resources = {};
for (const [path, data] of Object.entries(modules)) {
  const m = path.match(/\.\/locales\/([^/]+)\/([^/]+)\.json$/);
  if (!m) continue;
  const [, lang, ns] = m;
  (resources[lang] ??= {})[ns] = data;
}

function initialLanguage() {
  try {
    const saved = localStorage.getItem(UI_LANG_LS_KEY);
    if (UI_LANGS.includes(saved)) return saved;
  } catch {
    /* localStorage indisponível — segue para a detecção */
  }
  const nav = (navigator.language || "").toLowerCase().split(/[-_]/)[0];
  return UI_LANGS.includes(nav) ? nav : "en";
}

// Entrada do registro de um código de idioma (``undefined`` fora dele).
export function idiomaUi(codigo) {
  return IDIOMAS.find((idioma) => idioma.codigo === codigo);
}

// Se o usuário já escolheu o idioma (persistido por ``setUiLanguage``). Sem
// escolha, a tela inicial oferece o seletor na primeira abertura.
export function idiomaEscolhido() {
  try {
    return UI_LANGS.includes(localStorage.getItem(UI_LANG_LS_KEY));
  } catch {
    return true;
  }
}

i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage(),
  fallbackLng: "pt",
  defaultNS: "common",
  interpolation: { escapeValue: false }, // React já escapa
  returnEmptyString: false,
});

// Locale BCP-47 do idioma atual da UI, para ``Intl``/``toLocaleString``
// (nomes e números). Vem do registro: ``pt`` vira ``pt-BR`` porque alguns
// runtimes resolvem ``pt`` como pt-PT.
export function localeUi() {
  const lang = i18n.language || "pt";
  return idiomaUi(lang)?.bcp47 ?? lang;
}

// Percentual de ``parte`` sobre ``total`` com uma casa, no separador do
// idioma e sem o "%": é o padrão ``n/N · %`` do app. Abaixo de 0,1 vira
// "<0,1", para um tópico pequeno não aparecer como 0,0.
export function percentual(parte, total) {
  if (!total) return "·";
  const valor = (parte / total) * 100;
  const fmt = (v) => v.toLocaleString(localeUi(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return valor > 0 && valor < 0.05 ? `<${fmt(0.1)}` : fmt(valor);
}

// Número com ``casas`` decimais fixas no separador do idioma (0,52 em
// pt-BR, 0.52 em inglês): coerência, similaridade, limiares, médias.
// ``null``/não numérico vira "·".
export function decimal(valor, casas = 2) {
  const v = Number(valor);
  if (valor == null || valor === "" || !Number.isFinite(v)) return "·";
  return v.toLocaleString(localeUi(), { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

// ``<html lang>`` acompanha o idioma (leitores de tela, hifenização), e no
// Electron o processo principal é avisado: splash, diálogos nativos e
// mensagens dele usam o mesmo idioma.
function aplicarIdioma(lang) {
  if (typeof document !== "undefined") document.documentElement.lang = idiomaUi(lang)?.bcp47 ?? lang;
  if (typeof window !== "undefined") window.iatexto?.setUiLanguage?.(lang);
}
i18n.on("languageChanged", aplicarIdioma);
aplicarIdioma(i18n.language);

// Troca o idioma e persiste a escolha.
export function setUiLanguage(lang) {
  if (!UI_LANGS.includes(lang)) return;
  i18n.changeLanguage(lang);
  try {
    localStorage.setItem(UI_LANG_LS_KEY, lang);
  } catch {
    /* persistência é conveniência, não requisito */
  }
}

export default i18n;
