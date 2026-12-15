// docs.jsx — Renderer da documentação in-app (wiki).
//
// FONTE ÚNICA: os arquivos markdown em ``iatexto-docs/`` (raiz do
// monorepo; pt-BR canônico) e as traduções em ``iatexto-docs/{en,es}/``
// com os MESMOS caminhos. Uma página com subpáginas tem uma pasta com o
// mesmo nome do arquivo (``08-resultados.md`` e ``08-resultados/``); as
// filhas ficam dentro dela, com prefixo numérico próprio. Este módulo NÃO
// contém o conteúdo: carrega os .md via ``import.meta.glob`` (o Vite
// inlina o conteúdo no build, então funcionam sob ``file://`` no
// Electron), parseia o frontmatter e renderiza com react-markdown. O
// idioma ativo do i18n escolhe a pasta; arquivo sem tradução cai no pt
// correspondente. Editar a documentação = editar os .md.

import React, { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useLayer } from "./layers.js";
import GPL_RAW from "../../iatexto/LICENSE.md?raw";
import POLYFORM_RAW from "../LICENSE.md?raw";
import { limparComEsc } from "./shortcuts.js";
import { DocsFind } from "./docs_find.jsx";

// Conteúdo cru de cada .md por idioma (chave = caminho do arquivo). Os
// globs precisam ser literais — o Vite os resolve estaticamente. O
// segundo padrão de cada idioma pega as subpáginas (pastas ``NN-*``).
const RAW_PT = import.meta.glob(["../../iatexto-docs/*.md", "../../iatexto-docs/[0-9]*/*.md"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const RAW_EN = import.meta.glob(["../../iatexto-docs/en/*.md", "../../iatexto-docs/en/[0-9]*/*.md"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const RAW_ES = import.meta.glob(["../../iatexto-docs/es/*.md", "../../iatexto-docs/es/[0-9]*/*.md"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const RAW_FR = import.meta.glob(["../../iatexto-docs/fr/*.md", "../../iatexto-docs/fr/[0-9]*/*.md"], {
  query: "?raw",
  import: "default",
  eager: true,
});

// Textos integrais das licenças, lidos dos próprios arquivos LICENSE.md (a
// cópia oficial em Markdown é a fonte única). São inglês em todo idioma:
// a licença só vale no texto oficial, sem tradução. Entram como filhas do
// tópico "Licença", antes das subpáginas em arquivo.
const LICENCAS_INTEGRAIS = [
  { id: "licenca/gpl", chave: "gpl", body: GPL_RAW },
  { id: "licenca/polyform", chave: "polyform", body: POLYFORM_RAW },
];

// Reindexa um resultado de glob pelo caminho relativo à pasta do idioma
// (``08-resultados.md``, ``08-resultados/03-mapa-semantico.md``), para casar a
// tradução com o original pt.
function porCaminhoRelativo(glob, raiz) {
  const mapa = {};
  for (const [path, raw] of Object.entries(glob)) mapa[path.slice(path.indexOf(raiz) + raiz.length)] = raw;
  return mapa;
}
const POR_IDIOMA = {
  pt: porCaminhoRelativo(RAW_PT, "iatexto-docs/"),
  en: porCaminhoRelativo(RAW_EN, "iatexto-docs/en/"),
  es: porCaminhoRelativo(RAW_ES, "iatexto-docs/es/"),
  fr: porCaminhoRelativo(RAW_FR, "iatexto-docs/fr/"),
};

// Parser de frontmatter mínimo: YAML simples (``chave: "valor"``) entre
// fences ``---``. Evita uma dependência extra só para isso.
function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
    meta[key] = val;
  }
  return { meta, body: m[2] };
}

// Slug de um nome de arquivo ou pasta: sem prefixo numérico nem extensão.
function slug(nome) {
  return nome.replace(/\.md$/, "").replace(/^\d+-/, "");
}

// Id estável de um caminho relativo: ``resultados`` para a página-mãe,
// ``resultados/mapa-semantico`` para a filha. É o slug pt, igual em toda pasta, então
// a seleção ativa sobrevive à troca de idioma.
function idDoArquivo(arquivo) {
  return arquivo.split("/").map(slug).join("/");
}

// Lista de tópicos do idioma ativo, em ordem de leitura: cada mãe seguida
// das filhas (a ordem dos caminhos já garante isso, porque ``.md`` vem antes
// de ``/``). Só caminhos prefixados por número entram (o ``README.md`` e o
// ``LICENSE.md`` da pasta são meta-documentação do repositório). As
// licenças integrais entram como as primeiras filhas de "Licença".
function topicosDoIdioma(lang, t) {
  const traduzidos = POR_IDIOMA[lang] || {};
  const arquivoDaLicenca = Object.keys(POR_IDIOMA.pt).find((f) => idDoArquivo(f) === "licenca");
  const integrais = LICENCAS_INTEGRAIS.map(({ id, chave, body }, i) => ({
    id,
    ordem: `${arquivoDaLicenca?.replace(/\.md$/, "")}/00-${i}`,
    arquivo: null,
    parent: "licenca",
    label: t(`docs.fullLicense.${chave}.label`),
    kicker: t("docs.fullLicense.kicker"),
    keywords: t(`docs.fullLicense.${chave}.keywords`),
    body,
    integral: true,
  }));
  const topicos = Object.entries(POR_IDIOMA.pt)
    .filter(([file]) => /^\d+-[^/]*(\/\d+-[^/]*)?\.md$/.test(file))
    .map(([file, rawPt]) => {
      const { meta, body } = parseFrontmatter(traduzidos[file] ?? rawPt);
      const partes = file.split("/");
      return {
        id: idDoArquivo(file),
        ordem: file,
        arquivo: file,
        parent: partes.length > 1 ? slug(partes[0]) : null,
        label: meta.label || slug(partes[partes.length - 1]),
        kicker: meta.kicker || "",
        keywords: meta.keywords || "",
        body,
      };
    });
  return [...topicos, ...(arquivoDaLicenca ? integrais : [])].sort((a, b) => (a.ordem < b.ordem ? -1 : 1));
}

// Itens da barra lateral. Sem busca: as páginas de primeiro nível e as
// filhas da família ativa. Com busca: os tópicos que casam, cada filha
// acompanhada da mãe, para a pessoa saber onde a página mora.
function itensDaBarra(topics, query, active) {
  const q = query.trim().toLowerCase();
  if (!q) {
    const familia = active ? active.parent || active.id : null;
    return topics.filter((tp) => !tp.parent || tp.parent === familia);
  }
  const casam = new Set(
    topics
      .filter((tp) => tp.label.toLowerCase().includes(q) || tp.keywords.toLowerCase().includes(q))
      .map((tp) => tp.id),
  );
  for (const tp of topics) if (casam.has(tp.id) && tp.parent) casam.add(tp.parent);
  return topics.filter((tp) => casam.has(tp.id));
}

// Resolve um link relativo do markdown (``../06-modelagem-de-topicos.md#x``)
// para o id do tópico, a partir do arquivo da página aberta. ``null`` para
// link externo ou que não aponta para outra página da wiki.
function topicoDoLink(href, origem, topics) {
  if (!href || /^[a-z]+:/i.test(href) || href.startsWith("#")) return null;
  const caminho = href.split("#")[0];
  if (!caminho.endsWith(".md")) return null;
  const partes = (origem ? origem.split("/").slice(0, -1) : []).concat(caminho.split("/"));
  const pilha = [];
  for (const p of partes) {
    if (p === "..") pilha.pop();
    else if (p !== "." && p !== "") pilha.push(p);
  }
  const alvo = pilha.join("/");
  return topics.find((tp) => tp.arquivo === alvo)?.id ?? null;
}

// Elementos markdown mapeados para as classes ``.docs-*`` do styles.css
// (blockquote vira o callout "Nota"). h1/h3/ol/pre só aparecem nos textos
// integrais das licenças, que trazem o próprio título. O link é montado
// por página, porque um link entre páginas da wiki troca o tópico aberto.
const MD_COMPONENTS = {
  p: (props) => <p className="docs-p" {...props} />,
  h1: (props) => <h1 className="docs-title" {...props} />,
  h2: (props) => <h2 className="docs-h2" {...props} />,
  h3: (props) => <h3 className="docs-h3" {...props} />,
  ul: (props) => <ul className="docs-ul" {...props} />,
  ol: (props) => <ol className="docs-ul" {...props} />,
  pre: (props) => <pre className="docs-pre" {...props} />,
  table: (props) => <table className="docs-table" {...props} />,
  blockquote: (props) => <blockquote className="docs-note" {...props} />,
};

// Componente de link de uma página: link da wiki abre o tópico; âncora
// solta não navega; link externo abre fora do app.
function linkDaPagina(active, topics, abrir) {
  return function DocsLink({ href, children, node: _node, ...rest }) {
    const destino = topicoDoLink(href, active?.arquivo, topics);
    if (destino) {
      return (
        <a {...rest} href={href} onClick={(e) => { e.preventDefault(); abrir(destino); }}>
          {children}
        </a>
      );
    }
    if (href?.startsWith("#") || (href && !/^[a-z]+:/i.test(href))) {
      return <a {...rest} href={href} onClick={(e) => e.preventDefault()}>{children}</a>;
    }
    return <a {...rest} href={href} target="_blank" rel="noreferrer">{children}</a>;
  };
}

// Tópico da wiki de uma etapa do wizard (índice 0 = Etapa 01): o arquivo
// pt de primeiro nível com prefixo ``i + 1``. ``undefined`` se não houver,
// e a wiki abre no primeiro tópico.
function docIdForStep(i) {
  const prefix = `${String(i + 1).padStart(2, "0")}-`;
  const file = Object.keys(POR_IDIOMA.pt).find((f) => f.startsWith(prefix) && !f.includes("/"));
  return file ? idDoArquivo(file) : undefined;
}

// Tópico contextual do F1, por etapa: a tela pode apontar uma subpágina
// mais específica que a da etapa (a Etapa 08 aponta a da aba ativa). A
// etapa guarda o seu; só vale quando o F1 é apertado nela.
const topicosContextuais = {};

// Define (ou limpa, com ``null``) o tópico que o F1 abre na etapa ``i``
// (índice 0 = Etapa 01) no lugar da página da etapa.
function definirTopicoContextual(i, id) {
  topicosContextuais[i] = id;
}

// Tópico que o F1 abre para a etapa ``i``: o contextual dela, se houver,
// ou a página da etapa.
function docIdForHelp(i) {
  return topicosContextuais[i] ?? docIdForStep(i);
}

// A wiki é uma camada: Esc volta para a tela de onde se veio (no campo
// de busca com texto, o primeiro Esc só limpa o texto). ``initialTopic``
// é o tópico de entrada (o F1 passa o da etapa ou da aba).
function DocsView({ initialTopic = null, onClose }) {
  const { t, i18n: i18nInst } = useTranslation("app");
  const lang = i18nInst.resolvedLanguage || i18nInst.language;
  const topics = useMemo(() => topicosDoIdioma(lang, t), [lang, t]);
  const [activeId, setActiveId] = useState(() => (topics.some((tp) => tp.id === initialTopic) ? initialTopic : topics[0]?.id));
  const [query, setQuery] = useState("");
  const corpoRef = useRef(null);
  useLayer(onClose);

  const active = topics.find((tp) => tp.id === activeId) || topics[0] || null;
  const itens = useMemo(() => itensDaBarra(topics, query, active), [topics, query, active]);
  const componentes = useMemo(
    () => ({ ...MD_COMPONENTS, a: linkDaPagina(active, topics, setActiveId) }),
    [active, topics],
  );

  return (
    <div className="docs-view">
      <div className="docs-breadcrumb">
        <a onClick={onClose}>← {t("common:actions.back")}</a>
        <span className="sep">/</span>
        <span className="current">{t("common:terms.documentation")}</span>
      </div>

      <div className="docs-layout">
        <aside className="docs-sidebar">
          <input
            className="docs-search"
            type="search"
            data-find
            placeholder={t("docs.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={limparComEsc(query, () => setQuery(""))}
          />
          <nav className="docs-nav">
          {itens.length === 0 && (
            <div className="docs-empty">{t("docs.empty")}</div>
          )}
          {itens.map((tp) => (
            <div
              key={tp.id}
              className={
                "docs-nav-item"
                + (tp.parent ? " child" : "")
                + (tp.id === "visao-geral" ? " home" : "")
                + (active && tp.id === active.id ? " active" : "")
              }
              onClick={() => setActiveId(tp.id)}
            >
              {tp.label}
            </div>
          ))}
          </nav>
        </aside>

        <section className="docs-content">
          {active && (
            <>
              <header className="docs-content-head">
                <div className="docs-content-top">
                  <div className="docs-kicker">{active.kicker}</div>
                  <DocsFind corpoRef={corpoRef} pagina={`${active.id}|${lang}`} />
                </div>
                {!active.integral && (
                  <h1 className="docs-title">{active.label.replace(/^\d+ · /, "")}</h1>
                )}
              </header>
              <div className="docs-content-body" key={active.id} ref={corpoRef}>
                {active.integral && (
                  <blockquote className="docs-note">
                    <p className="docs-p">{t("docs.fullLicense.note")}</p>
                  </blockquote>
                )}
                <Markdown remarkPlugins={[remarkGfm]} components={componentes}>
                  {active.body}
                </Markdown>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export { DocsView, definirTopicoContextual, docIdForHelp, docIdForStep };
