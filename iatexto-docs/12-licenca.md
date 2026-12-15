---
label: "Licença"
kicker: "Sobre"
keywords: "licença gpl polyform strict creative commons cc by-nc documentação uso comercial direitos autorais copyright redistribuição código-fonte terceiros iramuteq autores permissões adicionais pacote de resultados serviços"
---

O IATexto tem três partes, com licenças específicas a cada uma. O **mecanismo de análise (backend)** é software livre, a **interface gráfica (frontend)** é *source-available*, com o código público para leitura e uso restrito, e a **documentação** (esta wiki) tem licença Creative Commons. Os textos integrais estão nas subpáginas desta seção.

## Resumo

| Parte | O que é | Licença |
|---|---|---|
| Mecanismo de análise (backend) | Leitura do corpus, pré-processamento, modelos, estatísticas e a API consultada pela interface gráfica | GNU GPL, versão 3 ou posterior (software livre) |
| Interface gráfica (frontend) | As telas do aplicativo (web e desktop) e o visualizador dos pacotes de resultados exportados | PolyForm Strict 1.0.0 (*source-available*, não é *open source*) |
| Documentação | Esta wiki | Creative Commons Atribuição-NãoComercial 4.0 (CC BY-NC 4.0) |

O mecanismo de análise e a interface gráfica são programas separados, que se comunicam por HTTP. São distribuídos juntos, mas a licença de um não se estende ao outro.

## O que é permitido

| Situação | Permitido? |
|---|---|
| Usar o aplicativo para pesquisa, estudo, ensino ou uso pessoal | Sim |
| Usar o aplicativo em uma universidade, instituição pública de pesquisa, organização sem fins lucrativos ou órgão de governo | Sim, qualquer que seja a fonte de financiamento |
| Publicar as figuras, tabelas e textos gerados com o aplicativo | Sim, porque a licença trata do software, e não dos resultados produzidos com ele |
| Compartilhar o pacote de resultados exportado (`.zip`) | Sim, inteiro e sem modificação |
| Prestar serviços usando o aplicativo (consultoria, assessoria metodológica, análises sob contrato) | Sim, porque o que se cobra é o trabalho desenvolvido, não o software |
| Vender, alugar ou oferecer o aplicativo como produto ou serviço (inclusive hospedado), ou incorporá-lo a um produto comercial | Apenas com licença específica concedida pelo autor |
| Modificar ou redistribuir a interface gráfica, inclusive o pacote de instalação | Não |
| Usar, estudar, modificar e redistribuir o mecanismo de análise | Sim, nos termos da GPL, e os derivados distribuídos continuam sob a GPL e com o código-fonte disponível |
| Copiar, traduzir ou adaptar trechos desta wiki em aula, tutorial ou material de estudo | Sim, com crédito e sem fins comerciais |
| Usar trechos desta wiki em material vendido (curso pago, livro) | Apenas com autorização do autor |

## Permissões adicionais da interface

Além da PolyForm Strict, o autor concede duas permissões (texto no arquivo
`iatexto-frontend/PERMISSOES-ADICIONAIS.md` do repositório):

- **Compartilhar o pacote de resultados** (`.zip`), inteiro e sem
  modificação, com os avisos de licença.
- **Prestar serviços usando o IATexto**, inclusive de forma remunerada,
  desde que o que se cobra seja o trabalho realizado, não o software. Continua não
  permitido vender, alugar, hospedar como serviço ou incorporar o IATexto a
  um produto comercial.

## Componentes de terceiros

O IATexto usa bibliotecas, dados, fontes tipográficas e modelos de terceiros,
cada um com a própria licença, listados no arquivo `THIRD-PARTY.md` da raiz do
repositório. Entre eles estão os dicionários de lematização e as listas de
palavras vazias do **IRaMuTeQ** (© Pierre Ratinaud), distribuídos com o
aplicativo, e a CHD, reimplementada a partir do código do IRaMuTeQ, ambos sob a
GNU GPL versão 2 ou posterior.

## Uso comercial

Usos que estas licenças e as permissões adicionais não cobrem, em especial
vender ou incorporar a interface a um produto comercial, dependem de
autorização do autor, pelo site [iatexto.com.br](https://iatexto.com.br).

## Textos integrais

- **Backend · GPL-3.0** e **Interface · PolyForm Strict**: subpáginas desta
  seção, com o mesmo texto dos arquivos `iatexto/LICENSE.md` e
  `iatexto-frontend/LICENSE.md` do repositório.
- **Documentação · CC BY-NC 4.0**: subpágina desta seção e
  [texto legal](https://creativecommons.org/licenses/by-nc/4.0/legalcode).
- Visão geral das três: arquivo `LICENSE.md` da raiz do repositório. O
  titular do copyright está em `AUTHORS.md`, e o financiamento e as
  colaborações, em `ACKNOWLEDGEMENTS.md`.
