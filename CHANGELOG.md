# Histórico de versões

O que muda em cada versão do IATexto, para quem usa o aplicativo. A mais nova
vem primeiro. O formato segue o
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

## Como ler

Cada versão informa apenas as seções que se aplicam:

| Seção | Conteúdo |
| --- | --- |
| **Mudanças nos resultados** | Cálculos que mudaram e em que etapa. Executar a etapa de novo pode dar um resultado diferente; um resultado já calculado não muda sozinho. |
| **Projetos** | O que esperar ao abrir projetos de versões anteriores. |
| **Novo** | Recursos acrescentados. |
| **Alterado** | Recursos que funcionam de outro modo, sem efeito nos resultados. |
| **Corrigido** | Erros corrigidos. Os que afetavam resultados vão em "Mudanças nos resultados". |
| **Removido** | Recursos que saíram. |
| **Segurança** | Correções de segurança e de privacidade. |

O número segue o [versionamento semântico](https://semver.org/lang/pt-BR/),
lido a partir dos projetos salvos. Em `1.2.3`:

- o **terceiro** número muda quando há só correções;
- o **segundo**, quando há recursos novos, e os projetos anteriores continuam
  abrindo;
- o **primeiro**, quando um projeto anterior não puder ser aberto como está.

Os projetos criados a partir da primeira versão pública, inclusive nas
versões `beta` que antecedem a 1.0.0, abrem em todas as versões seguintes até
a 2.0.0.

Ao citar o IATexto, informe a versão usada na análise: ela aparece em
**Configurações › Como citar** e no relatório metodológico.

## [1.0.0-beta.1] - 2026-12-15

Primeira versão pública do IATexto.

### Projetos

- Projetos criados nesta versão abrem na 1.0.0 e nas versões seguintes até a
  2.0.0.

### Novo

- **Banco de dados.** Importação de planilhas (`.xlsx`), CSV, JSON, Word
  (`.docx`) e textos no formato Alceste/IRaMuTeQ. Uma ou mais colunas de texto
  e variáveis com papéis próprios (categórica, descritiva, temporal,
  linguística, tópico).
- **Preparação e pré-processamento.** Limpeza do texto, segmentação por
  parágrafos ou por janela de sentenças, lematização, radicalização, listas de
  palavras vazias por idioma e corpus multilíngue.
- **Estatísticas lexicais.** Vocabulário retido e removido, com frequências e
  matrizes documento × termo.
- **Representação semântica.** SBERT, Qwen3-Embedding, Doc2Vec e LSA,
  executados no próprio computador, com prévia do mapa semântico.
- **Modelagem de tópicos.** Agrupamento por HDBSCAN, pela Classificação
  Hierárquica Descendente (método Reinert) ou por uma variável do banco de
  dados. Avaliação de coerência e diversidade.
- **Refinamento.** Fusão, exclusão e renomeação de tópicos, redução dos não
  classificados e máscaras de rótulos. As operações podem ser desfeitas, com as
  ressalvas descritas na documentação.
- **Resultados.** Rede de tópicos, dendrograma, mapa semântico, Análise de
  Correspondência, série temporal, redes e nuvens de palavras, associações
  por χ² e leitura detalhada do corpus.
- **Exportação.** Relatório metodológico, visualizador interativo que abre sem
  o aplicativo, tabelas em `.xlsx` e `.csv`, redes em `.graphml`, imagens e
  corpus no formato Alceste/IRaMuTeQ.
- **Aplicativo.** Interface, relatório metodológico e documentação em português,
  inglês, espanhol e francês, exportação e importação de projetos, uso opcional
  de placa de vídeo e atualização pelo próprio aplicativo.

### Limitações conhecidas

- O aplicativo não tem assinatura digital: na primeira abertura, o sistema pode
  pedir confirmação.
- As traduções para inglês, espanhol e francês foram feitas com IA e não
  passaram por revisão.

[1.0.0-beta.1]: https://github.com/yurisos/IATexto/releases/tag/v1.0.0-beta.1
