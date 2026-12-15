# `model` · Etapa 06 (Modelagem de tópicos)

> O Refinamento (Etapa 07) e os Resultados (Etapa 08) trabalham sobre o
> modelo que este pacote produz.

## O que esta etapa significa

É o coração da análise: a partir dos embeddings, **descobrir os tópicos** que
estruturam o corpus e descrevê-los de forma legível. Conceitualmente, são quatro
movimentos encadeados:

### 1. Agrupar (clusterização)

Documentos próximos no espaço semântico (Etapa 05) provavelmente falam da mesma
coisa. O **HDBSCAN** identifica regiões densas desse espaço e as transforma em
clusters — cada cluster é um tópico candidato. Diferente do k-means, o HDBSCAN
**não exige dizer quantos tópicos existem**: o número emerge da densidade dos
dados. Ele também reconhece **outliers** (documentos que não pertencem a
nenhum grupo claro, rotulados `-1`), em vez de forçá-los para dentro de um
tópico.

O controle principal é o `min_cluster_size`: clusters menores que isso viram
ruído. Clusters menores → mais tópicos. É o knob que o pesquisador mais itera.

### 2. Descrever (representação dos tópicos)

Um cluster é só um conjunto de documentos — precisa virar algo interpretável.
O **BERTopic** calcula, para cada cluster, quais palavras o caracterizam (via
c-TF-IDF: termos frequentes *naquele* cluster e raros nos demais). É o que
transforma "cluster 3" em "tópico sobre saúde pública: sus, atendimento,
hospital, paciente…".

### 3. Relacionar (similaridades)

Computa três relações geométricas que alimentam as visualizações:
- **tópico ↔ tópico** → o dendrograma de hierarquia (quais tópicos são primos).
- **documento ↔ tópico** → o quão fortemente cada texto pertence a cada tópico.
- **palavra ↔ tópico** → quais palavras orbitam o centro de cada tópico.

Todas são medidas na **geometria V3**, descrita mais abaixo.

### 4. Distinguir (χ²)

Quando há variáveis de contexto, o teste **χ²** identifica o que é *estatisticamente
característico* de cada tópico — quais palavras e quais variáveis de contexto
(sexo, fonte, período…) aparecem mais do que o acaso explicaria. É o que conecta
os tópicos ao desenho do estudo: não só "do que fala este tópico", mas "quem
fala, quando, em que contexto".

A base do teste é o **corpus classificado**: o tópico é comparado aos demais
documentos retidos, não ao corpus inteiro — a mesma escolha do IRaMuTeQ, que
compara o cluster aos demais segmentos classificados. A faixa dos outliers não
é linha nem coluna da tabela, e por isso não tem vocabulário χ² próprio. É o
que faz o refino (exclusão de tópicos, realocação de outliers) mexer de fato
nos escores dos tópicos que sobram.

### 5. Avaliar (coerência) — sob demanda

Terminada a modelagem, resta a pergunta que nenhum dos passos acima responde:
**as palavras de cada tópico realmente andam juntas no corpus?** As métricas de
coerência do gensim (C_V, C_NPMI, C_UCI, U_MASS) medem isso a partir da
coocorrência das palavras nos textos processados. As quatro seguem a
formulação de Röder, Both e Hinneburg (2015); a ideia de confrontar
vocabulários e métricas numa matriz vem do OCTIS (Terragni et al., 2021).

O que o escore estabelece é **consistência interna da descrição** — o
vocabulário extraído acompanha a coocorrência observada. Não estabelece
pertinência teórica nem acerto do rótulo, e as escalas não são comparáveis
entre métricas nem entre corpora: o indicador serve para confrontar
configurações de modelagem sobre o mesmo material, e para localizar qual tópico
puxa a média para baixo. A validação semântica continua sendo a leitura dos
textos característicos.

Diferente dos quatro movimentos anteriores, este **não roda no pipeline**: é
disparado pela tela da Etapa 06, uma combinação por vez (um vocabulário —
N-TF-IDF, N-Simi, χ² ou um conjunto externo — sob uma métrica, com janela
de contexto opcional), porque o custo cresce com o número de tokens do corpus
e raramente se quer tudo.

Um tópico precisa de **ao menos duas palavras** para ser avaliado, e o `top n`
começa em 2 pela mesma razão: a coerência mede a coocorrência entre *pares* de
palavras, e com uma palavra só não há par. Tópicos mais curtos que isso saem da
avaliação com aviso (acontece em χ², onde um tópico pode ter uma única palavra
significativa — mais provável em corpus multilíngue, onde as significativas se
repartem entre os idiomas).

A avaliação da Etapa 06 descreve **o modelo que a modelagem produziu**, e o
primeiro refinamento da Etapa 07 a **congela**: a matriz continua na tela, com
os escores que valem para aquele modelo, mas não aceita rodada nova. O refino
muta o modelo in-place (o refit reconstrói os quatro vocabulários), então uma
rodada posterior mediria o modelo refinado e mostraria o número dele sob o
rótulo do inicial. Para testar outras combinações, re-execute a modelagem — o
modelo inicial volta e a matriz recomeça — e refine de novo. A Etapa 08 tem a
sua própria matriz, essa sim medindo o modelo definitivo e descartada a cada
refinamento.

## Geometria semântica (V3)

Código em `utils/geometria.py`.

**O cálculo.** Os vetores do encoder chegam da Etapa 05 em L2. Cada grupo é
**centralizado pela própria média**, dimensão por dimensão: os documentos pela
média dos documentos retidos, os termos pela média simples dos vetores do
vocabulário. A similaridade é o **cosseno** entre os vetores centralizados: vai
de −1 a 1, e **0 é o ponto neutro** ("nem mais perto nem mais longe do que o
típico do corpus"). O dendrograma usa a distância de cosseno 1 − cos, de 0
a 2.

**Por que centralizar.** Os vetores de um encoder dividem uma componente comum
(anisotropia; Ethayarajh, 2019; Li et al., 2020): no SBERT de teste, a média
dos documentos tinha comprimento 0,72, ou seja, todo documento apontava em boa
parte para a mesma direção. Sem retirá-la, todo cosseno fica alto e pouco
discriminante. Retirar a média (Mu e Viswanath, 2018) faz o cosseno medir o
que distingue um vetor do típico do corpus. O branqueamento (Su et al., 2021)
foi testado e rejeitado: piorou a coerência nos três modelos.

**Exemplo numérico.** Três documentos em L2: a = (0,96; 0,28),
b = (0,80; 0,60), c = (0,96; −0,28). Antes de centralizar, todos apontam para
a direita: cos(a, b) = 0,936, cos(a, c) = 0,843, cos(b, c) = 0,600. A média é
(0,9067; 0,2000). Subtraída, sobra o que distingue cada um:
a − μ = (0,053; 0,080), b − μ = (−0,107; 0,400), c − μ = (0,053; −0,480).
Agora cos(a, b) = 0,661 (os dois estão acima da média), cos(a, c) = −0,766 e
cos(b, c) = −0,989 (c está abaixo da média, em direção oposta). Esse exemplo é
verificado automaticamente.

**Sem cópia centralizada.** Com x em L2,
cos(x − μ, c) = (x·c − μ·c) / ‖x − μ‖, com ‖x − μ‖² = ‖x‖² − 2x·μ + ‖μ‖². Tudo
sai de produtos com os vetores originais, em blocos e em float32. Num projeto
reaberto, os vetores são lidos do `.npy` da Etapa 05 mapeado em memória
(`ModelagemTopicos.vetores_originais`) e não ficam na sessão; residentes ficam
só as médias, os centroides e as matrizes n × K e V × K.

**Centroide.** A média simples dos documentos do tópico, menos a média dos
documentos, em L2 (Top2Vec; `topic_embeddings_` do BERTopic). Vale igual para
HDBSCAN, CHD e supervisionado, e um documento realocado de outlier conta no
tópico que o recebeu. `att_bertopic_embeddings` grava esses centroides no
`topic_embeddings_` do BERTopic depois de todo ajuste (a linha dos outliers na
frente, quando houver), e `centroides_topicos` é a mesma matriz sem ela: uma
matriz só para dendrograma, fusão, redes, N-Simi, texto × tópico e outliers.
Nenhum vetor c-TF-IDF entra na geometria. A lista c-TF-IDF não é mais
fonte de rótulos nem vocabulário da coerência: sai só na exportação dos
vocabulários, que a importação de tópicos externos lê.

**Tópicos volumosos.** A média dos documentos inclui todos os retidos,
outliers também, e cada tópico pesa nela pelo seu número de documentos. Os
desvios ponderados somam zero (Σ nₖ vₖ ≈ 0), e daí Σⱼ nⱼ‖vⱼ‖ cos(k, j) =
−nₖ‖vₖ‖: tópicos volumosos definem o típico do corpus e tendem a parecer
menos próximos dos demais (Spearman entre tamanho e cosseno médio de −0,69 a
−0,85 em três projetos de 11 a 25 tópicos; +0,04 com 70 tópicos). É a lógica
de massa da análise de correspondências, e fica como limitação documentada:
a alternativa (média simples dos centroides) faz o centro depender da
partição e muda o dendrograma a cada edição da Etapa 07.
Com modelos contrastivos de sentenças, o pós-processamento rende menos
(Gao, Yao e Chen, 2021; Cai et al., 2021; Ding et al., 2022).

**O que fica no UMAP.** Só o agrupamento (HDBSCAN) e os mapas 2D/3D. O UMAP é
ajustado para separar grupos de documentos; medir afinidade nele, com L2 sobre
coordenadas que ficam longe da origem, punha quase todo cosseno perto de 1 (o
N-Simi dava ~1,00).

**Escalas que resultam.**

| Medida | Escala | Leitura |
|---|---|---|
| N-Simi (termo × centroide) | cosseno V3, absoluto | 0 = neutro; varia entre tópicos (tópico difuso tem afinidades menores) |
| N-TF-IDF | ÷ maior do tópico | 1 = termo mais característico do tópico; relativo |
| texto × tópico (`Simi_` no export) | cosseno V3, −1 a 1 | pode ser negativo para tópicos distantes |
| tópico × tópico | cosseno V3; distância 1 − cos no dendrograma | altura da junção = 1 − similaridade média entre os dois grupos, sempre de 0 a 2 |

No SBERT contextual, o vetor do termo é feito dos próprios documentos, e os
cossenos ficam num patamar mais alto (o primeiro termo do N-Simi chega a
~0,9): os modos contextual e isolado não são comparáveis entre si.

## Supervisionado vs. não-supervisionado

- **Não-supervisionado (default)**: o HDBSCAN descobre os tópicos sozinho.
- **Supervisionado**: o pesquisador escolhe uma variável marcada
  como "tópico" (na Etapa 01); os valores dessa variável *são* os tópicos.
  Útil quando já existe uma codificação manual e o objetivo é descrevê-la, não
  descobri-la. Nesse modo o HDBSCAN é ignorado.
- **CHD (método Reinert)**: a Classificação Hierárquica Descendente do
  IRaMuTeQ 0.8 alpha 7 (`utils/chd.py`), sobre a matriz binária da Etapa 04
  (`ohe_vectors`, termos com ≥ 3 ocorrências em `count_vectors`). As classes
  retidas viram uma lista de rótulos e seguem pelo caminho dos manuais (classe
  0 → `-1`). O resultado (`modelo.chd`: árvore, partições, classes por
  documento) fica no modelo; `utils/chd_arvore.py` monta a árvore depurada
  como linkage para o dendrograma. A redução dos não classificados não se
  aplica. As partições foram validadas contra o próprio R do IRaMuTeQ.

## Por que esta etapa repete tanto

Encontrar a solução de tópicos pertinente é um processo iterativo: ajusta-se
`min_cluster_size`, `min_samples`, `top_n_words` e roda de novo, muitas vezes.
Por isso ela foi desacoplada da Etapa 05 — os embeddings (caros) ficam em cache;
só a clusterização (barata) re-roda a cada iteração.

## Contrato

**`ModelInput`**: `config`, `df_segmentado`, três bundles de primitivos
(`corpus`, `bow`, `embeddings` — ver abaixo), `textos_df`, `metadados_df`,
`output_folder`, `nome_modelo`, `input_filename`, e as flags
`run_set_processamento_inicial`, `plot`.

**`ModelOutput`**: só `modelo_instance`, a facade `ModelagemTopicos` (ponte
para results/refine/report). O que o modelo produz são atributos dela:

- `topicos_lista` — a atribuição de tópico por segmento (uma por documento).
- `topicos_info` — DataFrame com Topic / Count / Label / Representation.
- `topicos_iatexto` — top-N palavras de cada tópico pelo N-TF-IDF (`topicos_similaridades`, no modelo, guarda as do N-Simi); `top_n` é teto, não garantia (ver notas sobre `topicos_iatexto`).
- `topicos_chi2` — palavras e metadados distintivos por tópico (ou `None` sem metadados).

Esses atributos não são gravados como chaves avulsas do contexto: o refino
muta o modelo, e uma cópia ao lado dele ficaria defasada depois de uma fusão.

### Os bundles primitivos

Em vez de receber instâncias de classes de outras etapas, o ModelStage recebe
três bundles de dados puros — o que mantém os stages desacoplados e serializáveis:

- **`CorpusPrims`** — produto das Etapas 02 e 03: `bruto`, `processado`, `foi_segmentado`,
  `dict_formas_associadas`, `tokens_mapper`, `kwargs_processar_texto`, relatório.
- **`BowPrims`** — produto da Etapa 04: vocabulário, vetorizadores fitados, as três
  matrizes, estatísticas de vocabulário e hápax.
- **`EmbeddingsPrims`** — produto da Etapa 05: os vetores originais de doc e
  palavra (em L2, base da geometria V3; nulos no pickle, relidos do disco), os
  documentos reduzidos pelo UMAP (só para o HDBSCAN), `vocabulario_modelo`, a
  abordagem e o encoder.

## Substeps

| Substep | Papel |
|---|---|
| `clusterize` | Roda o HDBSCAN sobre os doc_vectors reduzidos, a CHD sobre a matriz binária da Etapa 04, ou aplica os rótulos manuais (modo supervisionado). Preserva outliers (`-1`). |
| `bertopic` | Fita um BERTopic customizado que **reaproveita** embeddings/redução/clusters já computados (não recodifica nada) e calcula o c-TF-IDF; substitui os embeddings de tópico pelos centroides V3. |
| `topics_info` | Monta o `topicos_info`: rótulos textuais (top palavras), contagens por tópico, centroides, cores. |
| `similarities` | Calcula as matrizes tópico×tópico, texto×tópico e palavra×tópico (cosseno V3) e a distância condensada do dendrograma. |
| `topicos_iatexto` | Para cada tópico, extrai as top-N palavras pelo N-TF-IDF e pelo N-Simi (ver notas). |

## Notas técnicas

- **HDBSCAN** (`utils/cluster.py`): clustering por densidade; nº de tópicos
  emerge dos dados; `-1` = outlier.
- **N-TF-IDF em `topicos_iatexto`**: candidatas são os termos em **n ≥ 2** documentos
  do recorte (contados em `bow.ohe_vectors`), o mesmo piso local do
  `MIN_N_CHI2` (`utils/chi2.py`): palavra de um documento só caracteriza o
  documento, não o tópico. A média sobre os documentos já penaliza o termo
  raro, então não há degraus relativos (o top-10 sai idêntico com ou sem
  eles). O escore é o TF-IDF médio (× IDF entre tópicos, se ligado)
  **dividido pelo maior do recorte** (normalização pelo máximo; Salton e
  Buckley, 1988): 1 = termo mais característico, zero continua zero, e as
  proporções ficam. Relativo ao tópico.
- **N-Simi em `topicos_iatexto`**: o cosseno V3 entre o vetor do termo e o centroide,
  na escala absoluta, com piso de exibição 0,01. Só entram termos com cosseno
  maior que 0 e em n ≥ 2 documentos do tópico. A **escada** de recorrência,
  na leitura "completar": entram primeiro os termos em mais de 10% dos
  documentos do tópico, pelo cosseno; se faltam vagas para o `top_n`,
  completam-se com os de mais de 5%, depois 1%, depois n ≥ 2, sem tirar os
  já escolhidos. O cosseno não sabe a frequência: sem a escada, o SBERT punha
  em média 1,6 termo de um documento só no top-10. A lista sai ordenada pelo
  cosseno. Tópico sem candidato fica com lista vazia, sem erro (os rótulos
  recuam para o N-TF-IDF). No Doc2Vec, termo sem vetor (abaixo do
  `min_count` do encoder) não entra.
- **Recortes minúsculos**: se o piso n ≥ 2 não rende 5 termos (ou `top_n`, se
  menor), a lista é completada com os de ocorrência única e o teto baixa para
  esse número. Vale para o N-TF-IDF (inclusive série temporal e junções do
  dendrograma) e para o último degrau do N-Simi.
- **Ponderação pela raridade entre tópicos** (`ponderar_idf`, em `topicos_iatexto`):
  o TF-IDF médio do tópico é multiplicado pelo IDF do c-TF-IDF do BERTopic
  (Grootendorst, 2022), `log(1 + A/f)`, sobre o vocabulário inteiro, com A
  = média de ocorrências por tópico e f = ocorrências do termo em todos os
  tópicos (`bow.count_vectors`). A classe −1 (outliers e excluídos) fica de
  fora: não é um tópico. Não vira c-TF-IDF: a parte do termo continua sendo a
  média do TF-IDF de cada documento (cada documento pesa igual), enquanto o
  c-TF-IDF usa a frequência do tópico concatenado. O vetor fica em
  `_idf_entre_topicos_cache` e serve também aos recortes (dendrograma, série
  temporal).
- **Tamanho nas nuvens de palavras**: o N-TF-IDF bruto do termo no tópico
  (`escores_ntfidf`), ponderado quando a opção está ligada, e não a
  contingência. Vale para a nuvem dos resultados, a do nó da rede de
  tópicos e a do card, que saem de `_dados_nuvem_topico`.
- **CustomBERTopic** (`utils/bertopic_custom.py`): subclasse com os componentes
  pesados *neutralizados* (`BaseEmbedder`, `BaseDimensionalityReduction`,
  `BaseCluster`) — todo o trabalho real já foi feito upstream; o BERTopic aqui
  só calcula o c-TF-IDF e organiza a representação.
- **Facade `ModelagemTopicos`** (`utils/topic_model/core.py` + mixins): classe
  pós-fit dividida em mixins coesos (clustering, topics, similarities, examples, plots, panels, networks,
  report). É a `modelo_instance` que results/refine/report consomem.
- **Coerência** (`utils/coherence.py`): puro — recebe textos tokenizados e listas de palavras,
  devolve o escore global e o de cada tópico. Não passa
  `bow.count_vectors` como `corpus` ao gensim (os ids do `CountVectorizer` não
  são os do `Dictionary`), e rebaixa o `top_n` ao menor tópico do vocabulário em vez de
  descartar a fonte inteira. A orquestração (cache em disco, χ² sob demanda,
  matriz acumulada) fica em `api/internal/coherence.py`, com dois escopos:
  `initial` (Etapa 06, o modelo saído da modelagem) e `final` (Etapa 08, o
  modelo depois do refinamento), cada um no seu snapshot. Refinar descarta
  só o `final`; re-executar a modelagem descarta os dois. O mesmo módulo
  mede a diversidade das listas, TD e IRBO (este reimplementado do
  `InvertedRBO` do OCTIS, `p = 0,9`). A curva por N tem persistência própria
  (`api/internal/coherence_curve.py`), e a ficha de reprodutibilidade, o CSV e
  o relatório saem de `coherence_export.py` e `coherence_report.py`.
- **Tópicos externos** (`utils/external_topics.py`): lê conjuntos de tópicos
  feitos fora do app (`chisqtable.csv` do IRaMuTeQ, CSV de colunas ou de
  linhas, TXT) e projeta cada termo no espaço do token pelo pré-processador da
  última execução da Etapa 02, contra o vocabulário do corpus processado. Sem
  estado; o registro por projeto (`topicos_externos/<id>.json`, só termos
  originais) fica em `api/internal/external_sets.py`, e o conjunto entra na
  coerência como a fonte `ext:<id>`.
  **Para o relatório HTML**: `read_coherence(session, "final")` devolve a
  matriz definitiva pronta (rodadas + ranking normalizado), sem efeito
  colateral — é o ponto de entrada para incluir a avaliação no relatório
  quando isso for feito. Lembrar de chamar `discard_cached_report` a cada
  nova avaliação, senão o relatório cacheado sai com números velhos.
- **`run_set_processamento_inicial`**: quando `False`, para após a clusterização
  (só `topicos_lista`), pulando BERTopic/χ²/similaridades — usado por testes que
  só precisam dos clusters, para manter o runtime baixo.
- **χ²** (`utils/chi2.py`) e **AFC** (`utils/afc.py`): distintividade e análise de
  correspondência entre tópicos e metadados.
- **Refinamento** (`utils/topic_model/mixins/management.py`): as operações da
  Etapa 07 (fundir, rotular, reduzir outliers, excluir tópicos) mutam a
  `modelo_instance` em memória, depois do stage. Reduzir outliers, excluir e
  restaurar compartilham `_refit_com_topicos_manuais`: refitam o BERTopic a
  partir de uma atribuição de tópico por documento e reconstroem info,
  centroides, similaridades e χ². Como o BERTopic **renumera os tópicos por
  frequência a cada fit**, esse caminho passa por `_remapear_rotulos`, que
  pareia a atribuição antes/depois para manter os rótulos customizados
  colados ao tópico certo — sem isso eles migrariam de tópico a cada refit.
- **Fusão por corte** (`fundir_topicos`): UPGMA (`method="average"`) sobre a
  distância de cosseno 1 − cos V3 entre os centroides, a mesma matriz que o
  dendrograma desenha. Sem corte padrão: a chamada diz `distancia_corte` ou
  `n_topicos`. A altura de uma junção é a média de 1 − cos entre todos os
  pares de tópicos dos dois ramos, isto é, 1 − a similaridade média: fica
  sempre entre 0 e 2 (1 = neutro) e se compara entre projetos. O BERTopic
  usa Ward; aqui o UPGMA ficou por representar melhor as distâncias
  (cofenética) e por não forçar pares fracos só para equilibrar os ramos.
- **Realocação de outliers** (`reduzir_outliers_similaridade`): a regra do
  BERTopic (`reduce_outliers`, estratégia `embeddings`), no espaço original:
  cada outlier vai para o centroide de maior cosseno V3, aceito se o cosseno
  for ≥ τ. O τ é escolhido no histograma da Etapa 07, e começa no p20 do
  cosseno dos documentos classificados ao próprio tópico
  (`referencia_limiar_outliers`; convenção, não derivação).
- **Escores dos documentos** (`set_escores_topicos`): pesos das palavras por
  critério (N-TF-IDF ÷ máximo, N-Simi cosseno V3, χ² ÷ máximo), afinidade
  pivotada de cada documento e, por tópico, divisão pelo maior escore em cada
  critério (0 = sem palavra característica); o Escore é a média dos três.
  O MinMax ficou só no tamanho dos pontos da AFC e do mapa de palavras
  (log + MinMax); a coluna "média nᵒ" da coerência saiu, e a tabela pinta
  cada célula pela fração do melhor da coluna; espessura e tamanho
  nas redes e centralidades escaladas são ÷ maior.
- **Redes** (`utils/topic_model/networks/`): percentil sobre os pares com peso
  positivo, corte de base no p0 e complementares no p80 em todas as redes;
  custo das centralidades de caminho = 1/peso (Newman, 2001; Brandes, 2001;
  Opsahl et al., 2010); na rede de tópicos, centralidades e comunidades leem
  a similaridade bruta (`peso_bruto`); o peso escalado (espessura, balão) é a
  similaridade ÷ a maior da rede, e a centralidade escalada é a medida ÷ a
  maior. A rede semântica de palavras usa o cosseno V3 entre os termos.
  "Manter a rede conectada" (`manter_conectada`, `networks/pontes.py`)
  acrescenta ao desenho a ponte mais forte entre cada par de pedaços do
  grafo de base, procurada fora dele (Kruskal); na NPMI e na coocorrência só
  par que coocorre vira ponte. Por padrão, centralidades e comunidades leem
  todos os pares > 0 (o grafo do percentil 0): percentil, árvore e pontes
  mudam só o desenho. No modo "sobre a rede desenhada", leem o desenho sem
  as pontes ≤ 0. Proximidade e intermediação rodam no igraph.
