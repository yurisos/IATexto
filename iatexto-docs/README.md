# iatexto-docs

Documentação de uso do IATexto, em Markdown. Esta pasta
é a **fonte única**: os mesmos arquivos `.md` aqui são exibidos na wiki
in-app do workbench — não há cópia.

## Como funciona

- Um arquivo `.md` por tópico, prefixado por número para ordenação
  (`00-…`, `01-…`). O nome sem o prefixo/extensão é o `id` do tópico.
- Cada arquivo começa com um frontmatter YAML simples:

  ```markdown
  ---
  label: "01 · Banco de dados"
  kicker: "Etapa 01"
  keywords: "corpus upload csv metadados …"
  ---

  Conteúdo em markdown…
  ```

  - `label` — título exibido na sidebar e no topo do conteúdo.
  - `kicker` — rótulo pequeno acima do título.
  - `keywords` — termos extras para o campo de busca da wiki.

- **Subpáginas.** Uma página com subpáginas tem uma pasta com o mesmo nome
  do arquivo (`08-resultados.md` e `08-resultados/`), e as filhas ficam
  dentro dela, com prefixo numérico próprio (`08-resultados/03-mapa-semantico.md`).
  O `id` da filha é `mãe/filha` (`resultados/mapa-semantico`). Na sidebar, as filhas
  aparecem quando a mãe ou uma filha está aberta. Os textos integrais das
  licenças do backend e da interface entram pelo código como as primeiras
  filhas de "Licença".
- **Links entre páginas** são caminhos relativos ao arquivo
  (`../06-modelagem-de-topicos.md`), que funcionam no GitHub e abrem o
  tópico na wiki do app. Âncoras (`#secao`) não rolam a página no app.
- **Critério das subpáginas.** Uma subpágina por aba da tela do app
  (Etapa 06: Coerência e diversidade; Etapa 07: uma por aba; Etapa 08:
  uma por aba da visão geral e uma para o tópico em detalhe). Só dois
  níveis.
- **F1.** Abre a página da etapa; nas Etapas 06, 07 e 08, a subpágina da
  aba ativa (via `definirTopicoContextual`, chamado em `step6_topics.jsx`,
  `step7_refine.jsx` e `step8_results.jsx`).
- **Conteúdo.** A wiki é a documentação do app: descreve o que está
  implementado, como usar e a base de cada procedimento, em texto formal.
  Não traz dicas de uso, conselhos metodológicos nem detalhes de
  desenvolvimento. Cita só referências canônicas (origem do método, da
  medida ou da biblioteca usada), em autor-data, com a lista no fim da
  página.

- O corpo é Markdown padrão + GFM (tabelas). Blockquotes (`> …`) viram o
  callout "Nota" na interface; ficam reservados aos avisos de efeito (o
  que uma ação apaga, invalida ou descarta).

## Onde aparece no app

`iatexto-frontend/src/docs.jsx` carrega estes arquivos via
`import.meta.glob` (raiz + `en/` + `es/`, `{ query: "?raw" }`), parseia o
frontmatter e renderiza com `react-markdown`. O Vite inlina o conteúdo no
build, então funciona inclusive sob `file://` no app Electron.

**Para editar a documentação, edite os `.md` daqui.** O app e o GitHub
mostram exatamente o mesmo texto.

## Idiomas

- A **raiz** desta pasta é o canônico, em **português do Brasil**.
- `en/` e `es/` trazem as traduções, com os **mesmos nomes de arquivo** —
  é assim que a wiki casa tradução e original. A wiki mostra a pasta do
  idioma ativo da UI; arquivo sem tradução cai no pt correspondente.
- Ao editar um `.md` da raiz, atualize os equivalentes em `en/` e `es/`
  (o frontmatter `label`/`kicker`/`keywords` também é traduzido).
