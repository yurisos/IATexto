# IATexto · interface

Interface do IATexto: um assistente de oito etapas em React, distribuído como
aplicativo de desktop (Electron). Conversa por HTTP com o backend
([`iatexto/`](../iatexto/)), que roda na mesma máquina.

## Estrutura

| Caminho | Conteúdo |
| --- | --- |
| `src/orchestration/` | Aplicação, lista de projetos, moldura do assistente e estado de cada projeto |
| `src/steps/` | As telas das etapas; a Etapa 07 (Refinamento) tem as abas em `refine/` |
| `src/charts/` | Construção das figuras (Plotly) |
| `src/network/` | Redes de palavras e de tópicos (vis-network) |
| `src/exports/` | Exportação de imagens, tabelas e documentos |
| `src/standalone/` | Visualizador do pacote de resultados, um HTML que abre sem o app |
| `src/i18n/` | Textos da interface em pt, en, es e fr, usados também pelo backend |
| `src/docs.jsx` | Wiki dentro do app, a partir de [`iatexto-docs/`](../iatexto-docs/) |
| `src/api.js` | Cliente HTTP do backend; as rotas estão em `iatexto/src/iatexto/api/routers/` |
| `electron/` | Processo principal: janela, ciclo de vida do backend, GPU e atualizador |

A interface usa módulos ES, sem TypeScript. O estilo fica em
`src/styles.css`, com as cores e medidas em variáveis CSS.

## Licença

A interface (esta pasta: telas, app desktop e visualizador do pacote de
resultados) é licenciada sob a [PolyForm Strict License 1.0.0](LICENSE.md):
código disponível para leitura, **não** open source. Só uso não comercial, sem
modificação e sem redistribuição, salvo as
[permissões adicionais](PERMISSOES-ADICIONAIS.md). O backend é
GPL-3.0-or-later; o resumo das licenças está no [`LICENSE.md`](../LICENSE.md)
da raiz.
