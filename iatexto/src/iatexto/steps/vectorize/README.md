# `vectorize` · Etapa 04 (Estatísticas lexicais)

## O que esta etapa significa

Modelos não leem texto — leem números. Esta etapa converte o corpus de tokens
limpos em **matrizes documento × termo**, onde cada linha é um documento e cada
coluna é uma palavra do vocabulário. É a ponte entre "texto processado" e
"álgebra linear".

A ideia conceitual central é que **a mesma informação pode ser pesada de
maneiras diferentes**, e cada ponderação revela um aspecto distinto do corpus.
Por isso o IATexto produz **três matrizes complementares** a partir do mesmo
vocabulário:

- **Contagem (count)** — frequência bruta de cada termo em cada documento.
  "Quantas vezes esta palavra aparece aqui." A representação mais literal.
- **Binária / one-hot (ohe)** — presença ou ausência (0/1), ignorando frequência.
  "Esta palavra aparece neste documento?" Útil quando *aparecer* importa mais
  do que *aparecer muito*.
- **TF-IDF** — frequência ponderada pela raridade no corpus. Amplifica palavras
  distintivas e penaliza palavras onipresentes. "Quão característica desta
  documento é esta palavra?"

Além de vetorizar, a etapa **mede o vocabulário**: tamanho total, quantas
palavras aparecem uma única vez (hápax legomena), distribuição de frequências.
Esses números são o que o pesquisador inspeciona na Etapa 04 para decidir se os
filtros do pré-processamento ficaram adequados — vocabulário grande demais
(ruído) ou pequeno demais (perdeu sinal).

## Retenção: segmento sem vocabulário não vira documento

Depois dos filtros do vocabulário, um segmento pode ficar **sem nenhum
token**: só tinha stopwords, ou todas as palavras dele foram cortadas por
`min_df`, `max_df` ou `max_features`. A linha dele na matriz de contagem soma
zero. Um segmento assim não diz nada ao c-TF-IDF nem à seleção de vocabulário
dos tópicos, e no Doc2Vec o vetor dele nunca é treinado (fica aleatório).

Por isso a etapa **exclui** esses segmentos. O que sobra são os
**documentos**, a unidade de análise de tudo que vem depois: embeddings,
modelo, resultados e exportações só enxergam os documentos. Os segmentos
continuam existindo nas Etapas 02 e 03 (`df_segmentado`, `bruto`,
`processado`), e a tabela de stopwords reconhecidas conta as stopwords dos
segmentos excluídos também.

O resumo lexical mostra quantos segmentos saíram. Para readmiti-los, o
caminho é voltar ao pré-processamento: tirar stopwords da lista, ou afrouxar
os limites de frequência e tamanho do vocabulário. O critério é fixo
(linha vazia).

O corte pode ser desligado (`preproc.onlyValidDocuments` no state →
`cfg.preprocess.apenas_documentos_com_vocabulario`), mas **só na abordagem
SBERT**, a única que representa o documento pelo texto original. No LSA o
documento sem vocabulário vira o vetor zero, e no Doc2Vec fica com a
inicialização aleatória. Quem decide o valor efetivo é
`api.mapping.filtro_de_vocabulario_ativo`, não o front. A invalidação compara
esse valor efetivo e ancora no `vectorize`: trocar de abordagem com o filtro
desligado muda o conjunto de documentos, mas não a tokenização. Desligado, todo
segmento vira documento e as linhas vazias seguem na matriz.

Detalhes que importam:

- O vetorizador é ajustado **uma vez**, sobre todos os segmentos, e só depois
  as linhas vazias saem. Refazer o ajuste sem elas não mudaria o vocabulário,
  porque linha vazia não conta na frequência de palavra nenhuma. A exceção é o
  `max_df` proporcional, que fica medido sobre os segmentos iniciais. É isso
  que impede o corte de alimentar a si mesmo.
- O TF-IDF e as estatísticas lexicais são calculados **depois** do corte, sobre
  os documentos. A contingência (N) não muda; o TF-IDF médio muda, porque
  divide pelo número de linhas.
- Na base classificada exportada, os segmentos excluídos continuam presentes,
  na posição original, com o status "Excluído (sem vocabulário válido)", que
  é diferente de "Não classificado".

## Por que três matrizes?

Porque a Etapa 05 (Representação semântica) oferece backends que consomem matrizes
diferentes. O LSA tem três variantes — `LSA_COUNT`, `LSA_BIN`, `LSA_TFIDF` —
e cada uma decompõe uma dessas matrizes. Produzir as três aqui mantém o embed
livre para escolher sem reprocessar nada.

| Matriz | Valores | Captura | Consumida por |
|---|---|---|---|
| `count_vectors` | inteiros ≥ 0 | frequência absoluta | LSA_COUNT, base das outras |
| `ohe_vectors` | 0 / 1 | presença/ausência | LSA_BIN, contingência (N) |
| `tfidf_vectors` | float 0–1 | distintividade | LSA_TFIDF, estatísticas lexicais |

## Contrato

**`VectorizeInput`**: `config`, `output_folder`, `processado` (o corpus
tokenizado), `foi_segmentado`, `textos_df_original_processado`,
`dict_formas_associadas`, `kwargs_processar_texto`, `n_textos`, `n_segmentos`,
`df_segmentado`, `lingua_por_segmento`.

**`VectorizeOutput`** (principais):
- `df_documentos` — uma linha por documento retido: `Índice` (texto de
  origem), `Texto`, `Texto Processado` e `Segmento` (posição em
  `df_segmentado`). É dele que embed e modelo leem os textos.
- `lingua_por_documento`, `n_segmentos_excluidos`.
- `count_vectors`, `ohe_vectors`, `tfidf_vectors` — as três matrizes esparsas,
  uma linha por documento.
- `vocabulary` — o vocabulário final (após filtros).
- `stats_vocabulario_df` — estatísticas por palavra (frequência, contingência,
  TF-IDF médio, e ocorrências/formas associadas quando lemma/stem ativos).
- `count_vectorizer`, `tfidf_vectorizer` — os objetos sklearn já fitados.
- `tamanho_vocabulario_original` — vocabulário antes do filtro do usuário.
- `bow_relatorio` — relatório legível.

## Substeps

| Substep | Papel |
|---|---|
| `count` | Vetoriza em dois passes: pass 1 sem filtro (mede o vocabulário original e os hápax); pass 2 com os filtros do usuário (`min_df`, `max_features`, `ngram_range`, `max_df`). Remove da matriz do pass 2 as linhas vazias (retenção). |
| `ohe` | Binariza a matriz de contagem: 1 onde o termo aparece, 0 caso contrário. |
| `tfidf` | Aplica `TfidfTransformer`. Auto-cura: se `smooth_idf=False` causaria divisão por zero, reexecuta com `smooth_idf=True`. |
| `stats` | Monta o `stats_vocabulario_df` e escreve o XLSX de vocabulário. |
| `report` | Constrói a string de relatório com as estatísticas léxicas. |

## Notas técnicas

- **Dois passes em 3a**: necessário porque o `tamanho_vocabulario_original` (pré-
  filtro) e os hápax precisam ser medidos antes de o `min_df`/`max_features`
  cortarem o vocabulário.
- **Vocabulário compartilhado**: as três matrizes usam exatamente o mesmo
  vocabulário e shape `(n_documentos, |vocab|)` — drift entre elas quebraria
  silenciosamente o modelo. As colunas estão sempre alinhadas.
- **Alinhamento verificado**: `iatexto.documentos.verificar_alinhamento`
  confere que toda estrutura por documento tem o mesmo número de linhas, na
  saída do vectorize, do embed e do modelo, e ao reabrir um projeto. Um
  desalinhamento levanta `DocumentAlignmentError` em vez de mostrar o texto de
  um documento sob o índice de outro.
- **Coluna "Ocorrências"**: quando lematização ou stemização estão ativas, o
  `dict_formas_associadas` permite reportar quantas formas originais distintas
  colapsaram em cada token processado.
