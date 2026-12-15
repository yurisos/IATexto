# Uso de inteligência artificial no desenvolvimento

O IATexto **não usa IA generativa para analisar dados**. Os modelos de
linguagem disponíveis no aplicativo (SBERT e Qwen3-Embedding) apenas
representam os textos como vetores semânticos, mas nenhum deles gera texto, resume ou
interpreta o corpus ou os resultados.

No **desenvolvimento**, a IA generativa é usada desde maio de 2026, por meio do
Claude Code (Anthropic), com os seguintes modelos: Opus (4.7, 4.8, 5 e 5.5),
Fable (5 e 5.2), Sonnet (5 e 5.5) e Haiku (4.5 e 5.5). Este documento descreve
em que partes, com que finalidade e com que verificação.

## Decisões e autoria

A concepção do IATexto, as decisões metodológicas e a especificação de todas
as etapas de análise são do autor, orientadas por objetivos e necessidades da
pesquisa qualitativa. O autor prototipou a estrutura do mecanismo de análise e
suas funções principais. A arquitetura inicial do aplicativo foi definida e
implementada com prestadores de serviço, creditados em
[`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md). Desde então, o autor planeja e
dirige o desenvolvimento, inclusive as decisões de tecnologia, recursos,
interface e testes de maneira assistida com o Claude Code.

## O que é feito com IA e como é verificado

| Parte | Uso de IA | Verificação |
| --- | --- | --- |
| Planejamento | Levantamento de alternativas, diagnóstico de problemas e sugestões técnicas e metodológicas | Avaliadas pelo autor, que toma as decisões |
| Código e testes automáticos | Boa parte do código atual é escrita pela ferramenta, a partir das especificações do autor | Uso do aplicativo, conferência e comparação dos resultados de testes automáticos. A leitura direta do código pelo autor é pontual |
| Comentários e documentação técnica (READMEs, lista de componentes de terceiros, resumos das licenças) | Gerados pela ferramenta | Trechos avaliados e adaptados pelo autor, sem revisão integral |
| Textos em português para quem usa o aplicativo (interface, wiki, relatório) | Podem partir de uma versão gerada com base no código | Avaliados, validados e reelaborados pelo autor |
| Traduções para inglês, espanhol e francês | Feitas pela ferramenta, a partir do texto em português | Sem revisão própria |
| Fontes e referências citadas | Algumas delas foram sugeridas pela ferramenta | Consultadas e validadas pelo autor |

Os textos integrais das licenças são os oficiais, sem alteração.

## Limites

O material gerado com IA pode conter erros, inclusive em comentários, na
documentação técnica e nas traduções. Se a documentação divergir do
comportamento do aplicativo, ou se algo parecer incorreto, escreva para
<contato@iatexto.com.br>. O autor é integralmente responsável pelo conteúdo,
inclusive o produzido com auxílio de IA. O aplicativo é distribuído sem garantias, nos termos das licenças.

Esta declaração informa a ferramenta, as versões, as fases e as finalidades de
uso, como pedem as Portarias CNPq nº 2.664, de 6 de março de 2026, e nº 3.004,
de 16 de novembro de 2026.
