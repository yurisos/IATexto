// Seletor de idioma da interface: Configurações › Geral e a tela inicial
// na primeira abertura.
//
// Menu do site (iatexto.com.br): um gatilho com o globo abre a lista dos
// idiomas, cada um pelo próprio nome (quem abriu o app no idioma errado
// reconhece o seu sem ler os outros) e com a sigla ao lado. Cabe qualquer
// número de idiomas numa linha; a lista vem do registro
// ``locales/idiomas.json``, na ordem dele. ``compacto`` mostra só globo e
// sigla no gatilho (tela inicial); sem ele, globo e nome (Configurações).
// A partir de ``BUSCA_A_PARTIR_DE`` idiomas a lista ganha um campo de busca.
// A troca é instantânea (bundles inlinados) e persistida via setUiLanguage.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLayer } from "../layers.js";
import { IDIOMAS_UI, setUiLanguage } from "./index.js";

const BUSCA_A_PARTIR_DE = 10;

// Globo do gatilho, em traço como os demais ícones do app.
function Globo() {
  return (
    <svg className="lang-menu__globo" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z" />
    </svg>
  );
}

// Divisa do gatilho; gira com o menu aberto.
function Seta() {
  return (
    <svg className="lang-menu__seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m7 10 5 5 5-5" />
    </svg>
  );
}

// Marca do idioma em uso na lista.
function Check() {
  return (
    <svg className="lang-menu__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}

// Idiomas cujo nome, sigla ou código contém o termo buscado.
function filtrarIdiomas(termo) {
  const t = termo.trim().toLowerCase();
  if (!t) return IDIOMAS_UI;
  return IDIOMAS_UI.filter(
    (i) => i.nome.toLowerCase().includes(t) || i.codigo.startsWith(t) || i.sigla.toLowerCase().startsWith(t)
  );
}

// Índice do próximo idioma cujo nome começa por ``letra``, a partir do
// item em foco (digitar "e" alterna entre English e Español).
function proximoPorLetra(itens, foco, letra) {
  const comeca = (i) => itens[i]?.nome.toLowerCase().startsWith(letra);
  for (let passo = 1; passo <= itens.length; passo += 1) {
    const i = (foco + passo) % itens.length;
    if (comeca(i)) return i;
  }
  return foco;
}

// Fecha o menu num clique fora dele.
function useCliqueFora(ref, aberto, fechar) {
  useEffect(() => {
    if (!aberto) return undefined;
    const aoClicar = (e) => {
      if (!ref.current?.contains(e.target)) fechar(false);
    };
    document.addEventListener("mousedown", aoClicar);
    return () => document.removeEventListener("mousedown", aoClicar);
  }, [ref, aberto, fechar]);
}

// Estado do menu: aberto, item em foco, busca, e as ações de teclado.
function useMenuDeIdioma(ativo) {
  const [aberto, setAberto] = useState(false);
  const [foco, setFoco] = useState(0);
  const [busca, setBusca] = useState("");
  const gatilhoRef = useRef(null);
  const itens = useMemo(() => filtrarIdiomas(busca), [busca]);

  const fechar = useCallback((devolverFoco = true) => {
    setAberto(false);
    setBusca("");
    if (devolverFoco) gatilhoRef.current?.focus({ preventScroll: true });
  }, []);
  const abrir = () => {
    setFoco(Math.max(0, IDIOMAS_UI.findIndex((i) => i.codigo === ativo)));
    setAberto(true);
  };
  const escolher = (codigo) => {
    if (codigo) setUiLanguage(codigo);
    fechar();
  };
  const aoTeclar = (e) => {
    const n = itens.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!aberto) return abrir();
      if (n) setFoco((f) => (f + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (!aberto) {
      return undefined;
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setFoco(e.key === "Home" ? 0 : n - 1);
    } else if (e.key === "Enter" || (e.key === " " && e.target.tagName !== "INPUT")) {
      e.preventDefault();
      escolher(itens[foco]?.codigo);
    } else if (e.key === "Tab") {
      fechar(false);
    } else if (e.key.length === 1 && e.target.tagName !== "INPUT" && /\p{L}/u.test(e.key)) {
      setFoco((f) => proximoPorLetra(itens, f, e.key.toLowerCase()));
    }
    return undefined;
  };
  const buscar = (valor) => {
    setBusca(valor);
    setFoco(0);
  };

  useLayer(fechar, { open: aberto, restoreFocus: false });
  return { aberto, foco, busca, itens, gatilhoRef, abrir, fechar, escolher, aoTeclar, buscar, setFoco };
}

// Gatilho e lista do menu; a lista só existe enquanto aberta.
export function LanguageSelector({ compacto = false }) {
  const { t, i18n } = useTranslation("app");
  const ativo = (i18n.resolvedLanguage || i18n.language || "pt").slice(0, 2);
  const atual = IDIOMAS_UI.find((i) => i.codigo === ativo) ?? IDIOMAS_UI[0];
  const menu = useMenuDeIdioma(ativo);
  const raizRef = useRef(null);
  const listaRef = useRef(null);
  const comBusca = IDIOMAS_UI.length >= BUSCA_A_PARTIR_DE;
  useCliqueFora(raizRef, menu.aberto, menu.fechar);

  useEffect(() => {
    if (menu.aberto && !comBusca) listaRef.current?.focus({ preventScroll: true });
  }, [menu.aberto, comBusca]);
  useEffect(() => {
    listaRef.current?.children[menu.foco]?.scrollIntoView({ block: "nearest" });
  }, [menu.foco, menu.aberto]);

  const rotulo = `${t("settings.language")}: ${atual.nome}`;
  return (
    <div
      ref={raizRef}
      className={"lang-menu" + (compacto ? " lang-menu--compacto" : "") + (menu.aberto ? " is-open" : "")}
      onKeyDown={menu.aoTeclar}
    >
      <button
        ref={menu.gatilhoRef}
        type="button"
        className="lang-menu__gatilho"
        aria-haspopup="listbox"
        aria-expanded={menu.aberto}
        aria-label={rotulo}
        title={compacto ? rotulo : undefined}
        onClick={() => (menu.aberto ? menu.fechar() : menu.abrir())}
      >
        <Globo />
        {compacto ? <span lang={atual.codigo}>{atual.sigla}</span> : <span className="lang-menu__nome" lang={atual.codigo}>{atual.nome}</span>}
        <Seta />
      </button>
      {menu.aberto && (
        <div className="lang-menu__painel">
          {comBusca && (
            <input
              autoFocus
              type="search"
              className="lang-menu__busca"
              value={menu.busca}
              placeholder={t("settings.languageSearch")}
              aria-label={t("settings.languageSearch")}
              onChange={(e) => menu.buscar(e.target.value)}
            />
          )}
          <ul
            ref={listaRef}
            className="lang-menu__lista"
            role="listbox"
            tabIndex={-1}
            aria-label={t("settings.language")}
            aria-activedescendant={menu.itens[menu.foco] ? `lang-menu-${menu.itens[menu.foco].codigo}` : undefined}
          >
            {menu.itens.map((idioma, i) => (
              <li
                key={idioma.codigo}
                id={`lang-menu-${idioma.codigo}`}
                role="option"
                lang={idioma.codigo}
                aria-selected={idioma.codigo === ativo}
                className={"lang-menu__opcao" + (i === menu.foco ? " is-focus" : "")}
                onMouseEnter={() => menu.setFoco(i)}
                onClick={() => menu.escolher(idioma.codigo)}
              >
                <Check />
                <span>{idioma.nome}</span>
                <span className="lang-menu__sigla">{idioma.sigla}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
