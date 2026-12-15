# `embed` · Etapa 05 (Representação semântica)

## O que esta etapa significa

As matrizes da Etapa 04 são **esparsas** e **lexicais**: cada palavra é uma
dimensão independente, e "presidente" e "mandatário" são tão distantes quanto
"presidente" e "banana". Esta etapa transforma essas representações em **vetores
densos** num espaço onde *a proximidade significa proximidade de sentido* —
palavras e documentos com significados parecidos ficam perto uns dos outros.

Esse é o salto conceitual que torna a modelagem de tópicos possível: em vez de
agrupar documentos por palavras em comum, podemos agrupá-los por **vizinhança
semântica**.

Há um detalhe que amarra tudo: documentos **e** palavras vivem no **mesmo
espaço latente**. Isso é o que permite, lá na Etapa 06, perguntar "quais
palavras estão mais próximas do centro deste tópico?" — a similaridade
palavra↔tópico só faz sentido se ambos vivem na mesma geometria.

Os vetores saem desta etapa em **L2** (cada um com comprimento 1). As medidas
semânticas da Etapa 06 (N-Simi, similaridade texto × tópico, tópico × tópico,
vizinhos de um termo, rede semântica) usam esses vetores **originais**, pelo
cosseno no espaço centralizado ("geometria V3", ver o README do pacote `model`).

Por fim, o **UMAP** reduz a dimensionalidade dos **documentos**. Embeddings
nascem com centenas de dimensões; o UMAP comprime para algumas dezenas
preservando a topologia local (vizinhos continuam vizinhos). A redução serve
só ao agrupamento (HDBSCAN) e aos mapas 2D/3D: ela é ajustada para separar
grupos de documentos, e medir afinidade nela saturava tudo perto de 1. Essa é
a etapa **mais cara** do pipeline — e por isso foi separada da modelagem de
tópicos (Etapa 06), para que o pesquisador possa iterar parâmetros de
clusterização sem reembedar tudo.

## As três abordagens

O backend é escolhido pela string `nome_modelo`. Cada abordagem encara o
problema "como dar sentido geométrico ao texto" de um ângulo diferente:

| Abordagem | Como funciona | Quando faz sentido |
|---|---|---|
| **SBERT** (Sentence-BERT) | Modelo transformer **pré-treinado** e multilíngue codifica cada texto bruto. Captura semântica aprendida de bilhões de frases. | Default recomendado. Melhor qualidade semântica, especialmente multilíngue. |
| **Doc2Vec** | Rede neural **treinada do zero** sobre o próprio corpus (gensim PV-DM/PV-DBOW). Aprende a semântica específica daquele material. | Corpora grandes e muito domain-specific, onde o vocabulário próprio carrega o sinal. |
| **LSA / SVD** | Decomposição algébrica (TruncatedSVD) de uma das matrizes BoW. Os "tópicos latentes" são os componentes do SVD. | Leve, determinístico, interpretável. Bom para corpora menores. |

### Como o backend é selecionado

A função `encode_corpus` inspeciona `nome_modelo`:

- igual a `"Doc2Vec"` → **Doc2Vec**.
- começa com `LSA_` → **LSA**. O sufixo escolhe a matriz: `LSA_COUNT`,
  `LSA_BIN`, `LSA_TFIDF`.
- qualquer outra coisa → **SentenceTransformer** (nome de modelo HuggingFace).

### LSA: peso dos valores singulares

O SVD truncado decompõe a matriz BoW `A ≈ U·Σ·Vᵀ`. O `fit_transform` do
`TruncatedSVD` devolve `U·Σ` (cada componente multiplicado pelo seu valor
singular) e `components_.T` é `V`. O campo `SVDConfig.peso_valores_singulares`
(expoente `p`, em `[0, 1]`; state: `svdSingularWeight`) generaliza isso:

| `p` | Documentos | Termos | Leitura |
|---|---|---|---|
| `1` (default) | `U·Σ` | `V` | LSA clássico; saída crua do sklearn. |
| `0.5` | `U·Σ^0.5` | `V·Σ^-0.5` | Ponderação atenuada. |
| `0` | `U` | `V·Σ^-1` | Todos os componentes com o mesmo peso. |

`_carregar_lsa` retira o campo antes de chamar o `TruncatedSVD` (que não o
aceita) e multiplica as duas saídas pelo mesmo fator `Σ^(p-1)`
(`_fator_valores_singulares`). Os termos recebem o mesmo fator porque `V` é a
projeção de um pseudodocumento de um termo só no espaço `U·Σ` (*folding-in*);
no espaço `U·Σ^p` essa projeção é `V·Σ^(p-1)`. Assim documentos e termos
continuam comparáveis no N-Simi, no mapa de palavras e nas redes. Valor
singular nulo (posto deficiente) recebe fator 1.

**Por que existe.** `p = 1` é o que preserva os produtos internos da matriz
original (Eckart–Young; Manning e Schütze, 1999, §15.4). Mas os primeiros
componentes de uma BoW não centralizada captam sobretudo frequência geral e
extensão do documento, e com `p = 1` dominam a distância usada pelo UMAP.
Caron (2001) propôs o expoente; Bullinaria e Levy (2012) e Turney (2012)
mostraram que ele muda bastante o desempenho; Levy, Goldberg e Dagan (2015,
§3.3 e §6.1) recomendam `p = 0.5` ou `0` em vez de `1`. Esses resultados vêm
de semelhança entre palavras. Em busca de documentos, Caron viu `p > 1`
ajudar em parte das coleções, e Qi, Hessen e van der Heijden (2023) mostram
que os primeiros componentes do LSA carregam as margens da matriz e que o `p`
ótimo depende dos dados. Para agrupamento de documentos não há estudo direto:
por isso o default continua `1` e o intervalo fica em `[0, 1]`, os três
níveis da tela. Abrir para `p > 1` é só relaxar o `le` do campo.

**Compatibilidade.** State sem `svdSingularWeight` e o retrato em `meta.json`
passam pelo default `1`, então nenhum projeto fica defasado. O nível entra no
relatório (`report:semantic.lsaWeight`).

Não confundir com ponderação por variância explicada: ela é proporcional a
`σ²`, ou seja, `p = 2`, fora do intervalo aceito.

### Os modelos expostos na interface

| Modelo | Dim. | Janela | Custo relativo (CPU) |
|---|---|---|---|
| `paraphrase-multilingual-MiniLM-L12-v2` (default) | 384 | 128 tokens | 1× |
| `paraphrase-multilingual-mpnet-base-v2` | 768 | 128 tokens | ~3× |
| `Qwen/Qwen3-Embedding-0.6B` | 1024 | 32k tokens (usamos até 8192) | muito maior |

O campo aceita ainda um nome arbitrário de modelo HuggingFace (`sbert_custom`).

### Dois perfis: SBERT clássico e Qwen3

`perfil_do_modelo` decide pelo nome: qualquer modelo com `Qwen3-Embedding` no
nome (0.6B, 4B, 8B ou custom) tem o perfil **`qwen3`**; o resto é **`sbert`**.
O perfil muda três coisas:

| | `sbert` | `qwen3` |
|---|---|---|
| Documentos longos | pedaços de 500 caracteres, sobreposição 200 | inteiro até 8192 tokens; acima, pedaços de 8192 tokens, sobreposição 512 |
| Instrução | ignorada | opcional (`sbertInstruction`) |
| Dimensão | a do modelo | Matryoshka: completa, 1024, 512, 256 ou 128 (`sbertTruncateDim`) |

**Instrução.** O Qwen3-Embedding foi treinado com o prefixo
`Instruct: <tarefa>\nQuery:`. A tarefa direciona o espaço vetorial para o
critério descrito (tema, posição, emoção...). Campo vazio = **nenhum**
prefixo, nem o invólucro. O prefixo vai só nos documentos,
nunca nos termos do vocabulário. Uma observação prática: com instrução, as
similaridades sobem todas juntas (o prefixo comum aproxima os vetores), mas a
ordem relativa é o que importa para o UMAP e o HDBSCAN.

**Dimensão.** `truncate_dim` do sentence-transformers. O UMAP reduz para a
dimensão da Etapa 05 de qualquer forma; o corte alivia memória e tempo do UMAP.
Na recarga do encoder (projeto reaberto) a mesma dimensão é aplicada, para que
um texto novo saia no espaço dos documentos.

### Documentos longos: pedaços com média ponderada

Documento maior que a janela é recortado em pedaços sobrepostos; cada pedaço é
codificado e o vetor do documento é a **média ponderada pelo tamanho** de cada
pedaço (caracteres no `sbert`, tokens no `qwen3`). Sem a ponderação, o resto
curto do fim de um documento valia tanto quanto um pedaço cheio. O recorte
para no primeiro pedaço que alcança o fim: um pedaço a mais só repetiria o
final e daria peso dobrado a ele. O `dtype` do encoder é preservado na média.

**Por que 500 caracteres no `sbert`.** A janela é contada em tokens, o corte em
caracteres. Medido num livro em português, o tokenizador dos SBERT
multilíngues dá **4,2 caracteres por token**: 500 caracteres ≈ 120 tokens,
dentro dos 128. Um corte de 800 daria ~190 tokens, e o encoder
descartaria o fim de todo pedaço sem aviso: um documento entre ~530 e 800
caracteres, que não seria cortado, perderia o final.

**No `qwen3`** o corte é feito em tokens, pelos offsets do tokenizer, no texto
original. O teto de 8192 existe porque a atenção cresce com o quadrado do
tamanho e em CPU 32k tokens estouram tempo e memória; o teto desconta os tokens
da instrução, que dividem a mesma janela.

A média continua não sendo uma codificação contextual única: relações entre
partes distantes do mesmo segmento não são capturadas. No `sbert` é o
argumento para Janelas de Contexto curtas (3–4 sentenças); no `qwen3` isso só
vale acima de 8192 tokens.

### Vetores de palavra: contextuais ou isolados

Escolha de `sbertWordVectors`, para SBERT e Qwen:

- **Contextuais** (default de projetos novos) — cada termo recebe a média dos
  vetores de documento ponderada pelo seu TF-IDF em cada documento:
  `v_w = Σ_d tfidf(w,d)·v_d / Σ_d tfidf(w,d)`, com os documentos já em L2 e
  o resultado em L2 de novo (no 4b). Com os vetores crus, um documento de
  norma maior puxava a média sem ser mais relevante para o termo (MiniLM e
  distiluse não normalizam a saída; o Qwen3 já normaliza). O termo herda o
  espaço dos documentos (inclusive a instrução do Qwen), e bigramas e lemas
  não precisam de tratamento à parte: todo termo tem coluna na matriz TF-IDF
  da Etapa 04. Termo sem peso em documento nenhum fica com o vetor zero.
  Como o vetor do termo é feito dos próprios documentos, os cossenos do modo
  contextual ficam num patamar mais alto que os do isolado (o primeiro termo
  do N-Simi chega a ~0,9): os dois modos não são comparáveis entre si, só
  dentro do projeto.
- **Isolados** (projetos salvos sem o campo seguem
  nele) — o modelo codifica cada termo sozinho, sem instrução. Com lematização
  ou stemização ligadas, `_encode_vocabulary_weighted` codifica cada termo
  como média ponderada por contagem das suas formas de superfície (até cinco
  formas com `count > 2`; caindo para as duas mais frequentes quando nenhuma
  passa desse piso). Bigramas são codificados diretamente como expressão.

Nos dois modos, as medidas semânticas da Etapa 06 usam os vetores originais
(em L2); os termos não passam pelo UMAP principal. Os mapas 2D/3D refazem um
UMAP próprio a partir dos vetores originais, que projeta documentos e termos.

Os doc vectors saem do texto **bruto** (`embeddings.bruto`), então o
pré-processamento não altera a clusterização. Mas o vocabulário vem da Etapa 04:
as decisões de lá mudam a prévia do mapa semântico, o N-Simi e a rede
semântica.

### Doc2Vec: termos sem vetor

O Doc2Vec só dá vetor aos termos acima do seu `min_count` (padrão 5), e um
n-grama só tem vetor se todas as partes tiverem. Num teste com 4.147 termos no
vocabulário da Etapa 04, 606 (15%) ficaram sem vetor. Isso afeta só o que lê
vetor de palavra: N-Simi, mapa semântico, vizinhos e rede semântica. As lentes
lexicais (χ², N-TF-IDF, c-TF-IDF) usam o vocabulário inteiro. O resumo da
Etapa 05 mostra quantos termos ficaram sem vetor (`termos_sem_vetor`).
Treinar com todo o vocabulário ou derivar o `min_count` da Etapa 04 foi
considerado e recusado.

## Normalização e UMAP

**Normalização** (subetapa `normalize`) — L2 fixa, linha a linha, em documentos e
termos: cada vetor vira unitário, e o produto interno entre dois vetores é o
cosseno. A escolha L1/nenhuma saiu (era o controle `norma`): a geometria
semântica da Etapa 06 parte de vetores em L2. A conta é o `normalize` do
sklearn, porque o UMAP é sensível a diferenças
de arredondamento e a partição de projetos já calculados mudaria.

**UMAP** (subetapa `reduce`) — fita só nos documentos. Os termos não passam pelo
`transform`: nenhuma medida os usa no espaço reduzido, e ele custaria ~10 s em
4 mil termos (16 s com a compilação do numba).

### Aquecimento do UMAP ao abrir o app

UMAP e pynndescent são escritos em numba: cada função é compilada na primeira
vez que roda no processo, e o cache em disco quase não ajuda. Sem preparo, o
primeiro UMAP de cada abertura do app pagava cerca de 1 min só de compilação
(medido com 8 000 documentos: 61 s de fit e 30 s de transform, contra ~7 s e
1,4 s depois de compilado).

Por isso o backend, ao subir, roda um UMAP minúsculo numa thread em segundo
plano (`umap_warmup.py`): 4 200 pontos aleatórios, acima do limiar de 4 096
em que o UMAP passa a usar o pynndescent, com a métrica e a vizinhança do
`UMAPConfig` e só 5 épocas, seguido de um `transform`. Leva de 25 a 60 s de
CPU, sem travar o servidor, e deixa compilado o que a Etapa 05 e os mapas
2D/3D vão usar.

- **Reprodutibilidade intacta**: cada `UMAP` tem o próprio gerador; o
  resultado de uma redução é idêntico, bit a bit, com ou sem aquecimento.
- **Cobre também `n_jobs ≠ 1`**: só o layout tem variante paralela, e ela
  compila em menos de 1 s.
- **Quem chega antes espera só o que falta**: rodar a Etapa 05 durante o
  aquecimento não recompila nada do zero.
- **Desligável** em Configurações · Processamento ("Pré-carregar o UMAP"),
  valendo na próxima abertura. O Electron passa a escolha ao backend pela env
  `IATEXTO_AQUECER_UMAP` (`0` desliga); sem a env, fica ligado.
- **No Registro do projeto**: a primeira redução da Etapa 05 em cada abertura
  do app ganha uma linha com o estado do pré-carregamento (pronto, com o
  tempo; ainda em andamento; desligado; ou falhou), que explica o tempo dessa
  redução. As seguintes não repetem, porque o UMAP já está compilado. O
  console do backend mostra `[umap] aquecido em Xs` ao terminar.

### Mudar só o UMAP não refaz o encoder

A Etapa 05 é um passo só no pipeline (`embed`), mas junta duas operações de
custo muito diferente: codificar o corpus (SBERT, LSA ou Doc2Vec, minutos) e
reduzir com o UMAP (segundos). Qualquer mudança na seção da Etapa 05 defasa o
passo inteiro; o cache da representação (`representation_cache`) faz a
reexecução refazer só o que mudou.

- **Chave**: hash de tudo que o encoder lê. Entram o nome do modelo, os
  parâmetros do backend escolhido (SVD no LSA, Doc2Vec no Doc2Vec, instrução,
  dimensão e vetores de palavra no SBERT/Qwen) e os dados de entrada (textos,
  vocabulário, matrizes BoW, formas associadas). Os parâmetros do UMAP ficam de
  fora. Se a chave bate, os vetores em L2 voltam do cache e só o UMAP roda; se
  não bate, codifica de novo. Um vetor velho nunca é servido, porque qualquer
  mudança que o altere muda a chave.
- **Semente**: fixa em 42 e fora da interface, então nunca muda entre
  execuções. Se um dia for exposta, a chave já a trata certo: entra no LSA e
  no Doc2Vec, que a usam, e fica de fora no SBERT, que não a usa.
- **Sem cópia em disco**: os vetores vivem só nos artefatos do `embed`, que
  gravam a chave junto (`chave_representacao`). No `/run` de uma Etapa 05
  defasada, antes de apagar os artefatos, os `.npy` são **movidos** (rename,
  sem cópia) para `cache/representacao/`, com o encoder do LSA e os
  parâmetros do Doc2Vec (o relatório os lê; o encoder do SBERT/Qwen se recarrega pelo nome sob demanda). A
  etapa lê essa vaga e a apaga em seguida, acertando a chave ou não. Se o
  Windows recusar o rename (arquivo aberto por uma leitura em curso), copia;
  é a única situação com duas cópias, e dura só até a etapa rodar.
- **Execução interrompida**: a vaga fica, e a próxima execução a aproveita.
- **Quando não há preservação**: no "Re-executar" da Etapa 05 sem mudança
  (pedido explícito para codificar de novo), em mudanças a montante (Etapas
  01–04) e em "Liberar espaço". Artefatos gravados antes da chave existir
  também não preservam: a primeira execução codifica.
- **Dispositivo** (GPU/CPU) não entra na chave: trocá-lo não pede vetores
  novos. Quem quiser codificar no outro dispositivo usa o "Re-executar".
- **No Registro do projeto**: a reexecução que reaproveita a representação
  registra "Representação semântica reaproveitada" no lugar da linha com o
  tempo de codificação.

## Contrato

**`EmbedInput`**: `nome_modelo`, `config`, as três matrizes BoW (`vocabulary`,
`count_vectors`, `ohe_vectors`, `tfidf_vectors`), `processado` (para Doc2Vec),
`bruto` (para SBERT — preserva contexto original), `dict_formas_associadas`,
`kwargs_processar_texto` e, opcional, `pasta_cache` (a vaga do cache da
representação, que a etapa consome; `None` desliga o cache).

**`EmbedOutput`**:
- `doc_vectors`, `word_vectors` — vetores densos em L2, no mesmo espaço.
- `doc_vectors_reduzido` — documentos após o UMAP.
- `embeddings_abordagem` — tag do backend (`"LSA"`/`"Doc2Vec"`/`"SentenceTransformer"`).
- `embeddings_relatorio`, `embeddings_instance`.
- `chave_representacao` — hash do que o encoder leu; decide o reaproveitamento.

O UMAP fitado não sai da etapa: só o relatório de 4d o lê. Ele retém os
vetores de treino e o índice kNN (132 MB num corpus de 85 mil textos), e
nenhuma tela o consulta. Os mapas 2D/3D ajustam um UMAP próprio a partir
dos vetores originais.

## Substeps

| Substep | Papel |
|---|---|
| `encode` | Despacha por `nome_modelo` e roda o backend → `doc_vectors` + `word_vectors`. |
| `normalize` | L2 fixa em doc e word vectors. |
| `reduce` | UMAP sobre os documentos (agrupamento); os mapas 2D/3D têm UMAP próprio. |
| `report` | Relatório com parâmetros do backend e dimensionalidades. |
| `umap_warmup` | Aquece o UMAP numa thread ao subir o backend (fora do pipeline). |
| `representation_cache` | Chave do encoder e vaga para onde os vetores são movidos na reexecução; mudar só o UMAP os reaproveita. |

## Notas técnicas

- **Mesmo espaço doc/palavra**: invariante crítico. No SBERT ambos saem do
  mesmo modelo (palavras isoladas) ou as palavras são médias dos documentos
  (contextuais); no LSA as palavras são a transposta dos
  componentes; no Doc2Vec ambos vêm do mesmo modelo gensim.
- **SBERT lê o texto bruto**, não o processado — transformers usam ordem e
  contexto, então tirar stopwords degradaria a codificação.
- **Persistência especial**: o `EmbedStage` anula o modelo SentenceTransformer
  (refs CUDA + lambdas não-pickláveis) antes de salvar e o recarrega sob demanda.
- **Por que é a etapa cara**: o forward pass do transformer (SBERT) e a redução
  UMAP dominam o tempo do pipeline. A separação da Etapa 06 permite não repeti-la a
  cada iteração de tópicos.
