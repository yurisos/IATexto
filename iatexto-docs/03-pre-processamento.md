---
label: "03 · Pré-processamento lexical"
kicker: "Etapa 03"
keywords: "palavras vazias palavras ignoradas stopwords lematização radicalização termos termo com símbolo pol#tica tod@s números soltos covid19 emoji palavra de uma letra palavras a preservar prévia diacríticos acentos n-gramas min_df max_df max_features vocabulário tfidf sublinear_tf texto limpo sbert doc2vec lsa svd vetores de palavra n-simi stopwords-iso spacy universal dependencies simplemma iramuteq correções dicionário do usuário não reduzir descartar multilíngue"
---

Define quais e como as palavras do texto são tratadas como termos do vocabulário: o que é considerado um termo, a normalização de grafia, a normalização lexical (lematização ou radicalização) e as palavras vazias. É aplicada sobre o texto limpo pela [Etapa 02](02-unidade-de-analise.md) e afeta a representação lexical da análise.

## Alcance das decisões

| Resultado | Com SBERT ou Qwen3 | Com Doc2Vec ou LSA |
| --- | --- | --- |
| Quais tópicos se formam | Não afetado | Afetado |
| Como os tópicos são descritos (vocabulário característico, χ², rótulos) | Afetado | Afetado |
| Estatísticas lexicais da Etapa 04 | Afetado | Afetado |
| Redes de coocorrência e NPMI | Afetado | Afetado |
| Mapa semântico e N-Simi (vetores dos termos) | Afetado | Afetado |

Com SBERT ou Qwen3-Embedding, o agrupamento parte do texto do documento após a limpeza da Etapa 02, sem o pré-processamento desta etapa. Com Doc2Vec ou LSA, a representação semântica é aprendida sobre o texto processado e utiliza a representação lexical dos documentos, o que interfere na formação dos tópicos pelo agrupamento da Etapa 06.

## Controles

Os controles se organizam em quatro seções: **Normalização de grafia** (capitalização e diacríticos), **Normalização lexical** (lematização, radicalização e dicionário personalizado), **Filtros do vocabulário** (palavras vazias e números) e **Tamanho do vocabulário**. N-gramas, documentos válidos e parâmetros do TF-IDF ficam nas configurações avançadas.

| Operação | O que faz |
| --- | --- |
| Números | Remove os números isolados (`2024`, `1º`). Algarismos junto a letras permanecem no termo (`covid19`). Ligada por padrão. |
| Remoção de diacríticos | 'café' → 'cafe'. Desligada por padrão. |
| Lematização | Reduz à forma canônica do dicionário: 'correndo' → 'correr'. Ligada por padrão. |
| Radicalização | Corta sufixos por regras fixas: 'correndo' → 'corr'. |
| Palavras vazias | Remove as palavras das listas do idioma e da lista personalizada a filtrar, exceto as palavras a preservar. |

A prévia mostra um trecho do corpus antes e depois do processamento, sem executar a etapa: palavras descartadas aparecem riscadas e palavras normalizadas, sublinhadas, com o motivo no balão.

Em corpus multilíngue, palavras vazias, lematizador e segmentador seguem o idioma de cada texto.

## Ordem das operações

| # | Operação |
| --- | --- |
| 1 | Limpeza e segmentação ([Etapa 02](02-unidade-de-analise.md)) |
| 2 | Substituição da pontuação por espaço e remoção de números isolados |
| 3 | Minusculização |
| 4 | Normalização lexical |
| 5 | Remoção de palavras vazias |
| 6 | Radicalização |
| 7 | Remoção de diacríticos |

Consequências da ordem:

- A remoção de palavras vazias atua sobre o termo normalizado: uma palavra da lista remove todo o grupo de formas com o mesmo lema ('vir' remove 'vem', 'veio', 'vindo').
- Na lista personalizada a filtrar, um lema remove o grupo inteiro ('escola' remove 'escolas'); uma forma original remove só ela.
- As palavras a preservar são literais: preservar 'ser' não traz 'é' nem 'foi'.
- As correções do dicionário personalizado definem o termo final e não são radicalizadas.

As listas personalizadas podem ser importadas e baixadas em `.txt` (uma palavra por linha) ou `.csv` (primeira coluna).

Em corpus multilíngue, a sequência é aplicada por idioma, e os resultados formam um vocabulário único. Quando a mesma forma recebe termos diferentes em idiomas diferentes, a etapa mostra o conflito; por padrão, o termo final é a forma original encontrada no texto.

## O que é um termo

Termo é a sequência de um ou mais caracteres de palavra (letras e algarismos). Palavras com os símbolos `*`, `#`, `@` ou `&` entre letras (`pol#tica`, `tod@s`) formam um único termo, como foram escritas. Os demais sinais, como `$`, `%`, hífen, apóstrofo, barra e ponto, separam palavras. Endereços de e-mail não formam termos. Com emojis considerados como conteúdo ([Etapa 02](02-unidade-de-analise.md)), cada emoji é um termo.

## Fontes das palavras vazias

| Fonte | Idiomas | O que é |
| --- | --- | --- |
| IATexto | 28 | Classes gramaticais fechadas (pronomes, determinantes, preposições, conjunções, auxiliares e numerais por extenso), extraídas das treebanks Universal Dependencies (de Marneffe et al., 2021). Padrão. |
| IRaMuTeQ | 13 | Formas tratadas como suplementares pelo IRaMuTeQ. |
| stopwords-iso | 58 | Coleção stopwords-iso, que reúne listas de várias fontes publicadas, com palavras funcionais e também palavras de conteúdo. |
| spaCy | 71 | Listas da biblioteca spaCy. |

Com mais de uma fonte marcada, as listas são unidas. Fontes sem lista para o idioma ficam desabilitadas.

Uma forma entra na lista IATexto quando é usada como classe fechada em ao menos 90% das ocorrências nas treebanks do idioma. Advérbios não são incluídos.

## Fontes da lematização

| Fonte | Idiomas | O que é |
| --- | --- | --- |
| IRaMuTeQ | 11 | Dicionários do IRaMuTeQ 0.8a7, sem alteração. Padrão. |
| simplemma | 50 | Pacote simplemma. |

Escolhe-se uma única fonte, sem combinação nem troca automática. Nos idiomas sem lematizador, a radicalização (Snowball) pode estar disponível.

### Dicionário personalizado

O dicionário personalizado se sobrepõe à fonte escolhida, por idioma: cada par fixa o termo final de uma forma, que não é alterado pela radicalização. Dois destinos têm botão próprio:

- **não reduzir**: mantém a forma como termo próprio, fora do grupo em que a fonte da normalização lexical a colocou;
- **descartar** (`∅`): remove a forma naquele idioma.

As correções podem ser digitadas ou importadas em CSV/TSV (colunas `forma` e `lema`) ou JSON (`{"forma": "lema"}`). A normalização aplica um único passo do dicionário: uma forma intermediária que permaneça no vocabulário precisa de correção própria.

## Tamanho do vocabulário

| Parâmetro | O que faz |
| --- | --- |
| Frequência mínima (`min_df`) | Descarta termos presentes em menos documentos que o valor definido. Padrão 3. |
| Frequência máxima (`max_df`) | Descarta termos presentes em mais que a proporção definida de documentos. Padrão 1,00 (sem corte). |
| Tamanho máximo do vocabulário (`max_features`) | Mantém apenas os termos mais frequentes até o limite. Padrão 10.000; zero desativa o limite. |

## Configurações avançadas

| Parâmetro | O que faz |
| --- | --- |
| N-gramas | Faixa de tamanho dos termos, em palavras vizinhas (1 a 5). Padrão 1 a 1. |
| TF-IDF | Parâmetros do scikit-learn. Padrão: normalização L2, `use_idf` e `smooth_idf` ligados, `sublinear_tf` desligado. |
| Apenas documentos com vocabulário válido | Exclui documentos sem nenhum termo ([Etapa 04](04-estatisticas-lexicais.md)). Só pode ser desligado com SBERT ou Qwen3-Embedding. |

Os n-gramas são identificados no texto processado, depois da remoção de palavras vazias e da normalização lexical. As métricas de coerência consideram apenas unigramas, de modo que os n-gramas da lista de um tópico ficam fora da medida, e o aplicativo avisa quando isso ocorre. Nas redes, os n-gramas não se ligam às palavras que os compõem.

## Referências

de Marneffe, M.-C., Manning, C. D., Nivre, J., & Zeman, D. (2021). Universal
Dependencies. *Computational Linguistics*, 47(2), 255-308.
https://doi.org/10.1162/coli_a_00402
