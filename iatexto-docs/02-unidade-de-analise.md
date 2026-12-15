---
label: "02 · Preparação do texto"
kicker: "Etapa 02"
keywords: "limpeza links urls hashtags citações menções e-mail underline emojis emoji como conteúdo tom de pele segmentação parágrafo janela deslizante sentenças documentos segmentos língua idioma multilíngue unidade de análise sobreposição passo stride quebra de linha ajuste de tamanho mínimo máximo alvo fundir partir excluir trechos excluídos números símbolos alceste iramuteq ocorrências UCE segmento de texto corpus pré-segmentado"
---

Define o idioma do corpus, o que é retirado na limpeza e a unidade de análise (**documento**), que pode ser o texto inteiro, cada parágrafo ou janelas de N sentenças, conforme as configurações. Cada documento mantém o vínculo com o texto de origem e herda as suas variáveis. As decisões desta etapa afetam o vocabulário e a representação semântica da [Etapa 05](05-representacao-semantica.md).

## Limpeza

| Controle | O que é retirado |
| --- | --- |
| links | endereços `http(s)://` e `www.` |
| #hashtags | a hashtag inteira (`#` no início da palavra, seguido de letras) |
| @citações | perfis (`@nome`) e endereços de e-mail |
| underlines | `_` é substituído por espaço |
| Emojis | removidos (padrão) ou considerados como conteúdo |

O texto exibido continua sendo o original. Texto ou sentença que fica vazio após a limpeza não gera documento e entra na lista de trechos excluídos.

Considerados como conteúdo, os emojis são tratados como termos do vocabulário. Variações de tom de pele de um mesmo emoji são ocorrências do mesmo termo, e as correções de palavras vazias e de normalização lexical também se aplicam a eles. Os modelos SBERT não reconhecem todos os emojis, e a Etapa 05 informa a proporção não reconhecida.

## Documento

| Quebra de linha | Janela deslizante | Documento |
| --- | --- | --- |
| ignorar ou fim de sentença | desligada | o texto inteiro |
| fim de parágrafo | desligada | cada parágrafo (linha) |
| ignorar ou fim de sentença | ligada | N sentenças consecutivas |
| fim de parágrafo | ligada | N sentenças consecutivas, dentro de cada parágrafo |

A janela deslizante é definida pelo tamanho (sentenças por documento) e pelo passo (sentenças avançadas a cada documento), e o passo menor que o tamanho produz sobreposição. A sentença é reconhecida pelas regras de pontuação do idioma, e cada documento herda as variáveis do texto de origem.

## Quebra de linha

Nas configurações avançadas:

- **Ignorar**: a quebra é tratada como espaço.
- **Fim de sentença** (padrão): cada linha encerra uma sentença e a janela pode reunir linhas vizinhas.
- **Fim de parágrafo**: nenhuma janela ou fusão atravessa o limite entre linhas.

## Ajuste de tamanho das sentenças

Com a janela ligada, cada sentença é medida em ocorrências de palavras do texto limpo, sem contar números e pontuação. Os padrões são mínimo 3, alvo 30 e máximo 60.

- **Abaixo do mínimo**: fundir na sentença anterior (padrão), excluir ou manter.
- **Acima do máximo**: partir perto do alvo (padrão), de preferência em ponto e vírgula ou dois-pontos e, em seguida, em vírgula, excluir ou manter.

A sentença longa excluída funciona como fronteira, de modo que a janela não junta o que vem antes e o que vem depois dela. A sentença curta excluída é apenas retirada, sem interromper a janela. Trechos sem letras nem algarismos após a limpeza são sempre excluídos e também não interrompem a janela.

## Trechos excluídos

Os trechos excluídos aparecem riscados na prévia, com o motivo no balão de ajuda. Após a execução, o número de excluídos, na aba **Distribuição**, abre a lista com texto, trecho, motivo e ocorrências, que pode ser baixada em `.xlsx` ou CSV. Depois da Etapa 03, a planilha inclui também os documentos excluídos por falta de vocabulário. O relatório metodológico descreve cada regra de exclusão e o seu peso.

## Idioma do corpus

O idioma define o reconhecimento das sentenças, as listas de palavras vazias, os lematizadores e o padrão de radicalização da [Etapa 03](03-pre-processamento.md). São 82 idiomas, mas não inclui aqueles que não separam palavras por espaços, como chinês, japonês, tailandês e tibetano. Em corpus multilíngue, o idioma de cada texto é informado pela variável linguística da [Etapa 01](01-banco-de-dados.md).

> Alterar a limpeza ou a segmentação invalida as etapas seguintes.
