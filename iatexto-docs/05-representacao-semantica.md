---
label: "05 · Representação semântica"
kicker: "Etapa 05"
keywords: "embeddings sbert doc2vec lsa svd umap normalização vetores densos semântica representação mapa semântico word map min_dist n_neighbors n_components n_jobs minilm mpnet modelos dimensões 128 tokens comprimento máximo de sequência determinismo reprodutível qwen qwen3 instrução matryoshka vetores de palavra contextuais isolados valor singular peso das dimensões dimensões latentes execução interromper progresso fases tempo gpu cuda cpu termos mais próximos rótulos sem sobreposição"
---

Projeta documentos e termos em um espaço vetorial multidimensional, em que a proximidade entre vetores é indicativa de proximidade semântica. A [Etapa 06](06-modelagem-de-topicos.md) agrupa os documentos com base nesse espaço.

## As três abordagens

| Abordagem | Como funciona |
| --- | --- |
| SBERT (padrão) | Um modelo de linguagem pré-treinado codifica cada documento (Reimers & Gurevych, 2019). Inclui o Qwen3-Embedding (Zhang et al., 2025). |
| Doc2Vec | Uma rede neural treinada sobre o próprio corpus aprende os vetores dos documentos e dos termos (Le & Mikolov, 2014). |
| LSA | Decomposição em valores singulares (SVD) de uma matriz termo-documento da [Etapa 04](04-estatisticas-lexicais.md) (Deerwester et al., 1990). |

Em corpus multilíngue, só a abordagem SBERT está disponível.

### Modelos SBERT

| Modelo | Dimensões | Comprimento máximo |
| --- | --- | --- |
| `paraphrase-multilingual-MiniLM-L12-v2` (padrão) | 384 | 128 tokens |
| `paraphrase-multilingual-mpnet-base-v2` | 768 | 128 tokens |
| `Qwen/Qwen3-Embedding-0.6B` | 1024 | 8192 tokens |

O campo *custom* aceita outro modelo do Hugging Face. MiniLM e mpnet dividem documentos longos em trechos sobrepostos de cerca de 80 palavras e calculam a média ponderada dos vetores; o Qwen3-Embedding lê até 8.192 tokens de uma vez. O modelo infere representações semânticas a partir do texto limpo pela [Etapa 02](02-unidade-de-analise.md). Emojis não reconhecidos pelo modelo são lidos como um mesmo símbolo desconhecido e a tela informa a proporção.

Com o Qwen3-Embedding:

- **Instrução** (opcional): descreve a tarefa, e os vetores dos documentos se orientam pelo critério descrito (tema, posição, emoção) em vez da similaridade geral de conteúdo.
- **Dimensão**: número de dimensões mantidas, por corte Matryoshka (Kusupati et al., 2022).

### Vetores dos termos

- **Contextuais** (padrão): média dos vetores dos documentos em que o termo ocorre, ponderada pelo TF-IDF do termo no documento.
- **Isolados**: o modelo codifica, sem o contexto dos documentos, as formas originais mais frequentes do termo (até cinco) e calcula a média dos vetores, ponderada pela frequência de cada forma no corpus. Padrão em corpus multilíngue.

A escolha não altera o agrupamento; altera o mapa semântico, o N-Simi e as redes.

### LSA

| Parâmetro | O que faz |
| --- | --- |
| Matriz | TF-IDF (padrão), contagens ou binária. |
| Dimensões latentes | De 10 a 500 (padrão 100). |
| Algoritmo | *randomized* (padrão) ou *arpack*. |
| Peso das dimensões | Integral (padrão): cada dimensão pesa pelo seu valor singular, como no LSA clássico. Atenuada: pesa pela raiz do valor singular. Nenhuma: todas pesam igualmente. |

### Doc2Vec

Padrão: PV-DBOW com vetores de palavra treinados em conjunto, 100 dimensões, janela 3, frequência mínima 5, 40 épocas e amostragem negativa. Termos abaixo da frequência mínima ficam sem vetor e fora do N-Simi, do mapa semântico e da rede semântica, mas permanecem no N-TF-IDF e no χ². Em todas as abordagens, os vetores de documentos e termos são normalizados (L2).

## UMAP

O UMAP (*Uniform Manifold Approximation and Projection*; McInnes, Healy & Melville, 2020) reduz os vetores dos documentos a um espaço semântico de dimensionalidade reduzida, preservando tanto a vizinhança local quanto global. A redução serve ao agrupamento com HDBSCAN e aos mapas 2D e 3D, enquanto as medidas de similaridade usam os vetores originais, normalizados (L2) e centralizados pela média dos documentos ou pela média dos termos.

| Parâmetro | O que faz |
| --- | --- |
| `n_components` | Dimensões do espaço reduzido. Padrão 20. |
| `n_neighbors` | Tamanho da vizinhança: valores maiores privilegiam a estrutura global. Padrão 15. |
| `min_dist` | Distância mínima entre pontos: valores menores produzem grupos mais compactos. Padrão 0. |
| `n_jobs` | Núcleos de processamento da CPU. Padrão 1. |

Com `n_jobs` igual a 1, a projeção é reprodutível, mas com mais núcleos execuções podem gerar tópicos diferentes.

## Acompanhar e interromper a execução

Durante a execução, a coluna à direita mostra as fases da abordagem escolhida (preparação, documentos, vocabulário e redução), com o tempo decorrido e, quando possível, a estimativa do tempo restante. A primeira execução com um modelo novo inclui o download.

Ao passar o mouse, o botão de executar passa a ■ e interrompe no próximo ponto seguro.

> Executar a etapa descarta, desde o início, a representação, o modelo de tópicos e o refinamento. Interromper não restaura o resultado anterior.

## CPU ou GPU

Com placa NVIDIA (geração Turing ou posterior, se compatível), o SBERT e o Qwen3-Embedding podem ser executados na GPU. O suporte é instalado em **Configurações › Armazenamento e processamento** (cerca de 2,8 GB em disco). Doc2Vec, LSA, UMAP e o agrupamento continuam na CPU. O dispositivo usado é registrado no resumo da etapa, no Registro e no relatório.

CPU e GPU não produzem vetores idênticos e diferenças sutis podem alterar a solução de tópicos encontrada. Cada dispositivo é reprodutível consigo mesmo.

## Prévia do mapa semântico

Após a execução, a coluna à direita mostra a prévia do mapa semântico, uma projeção UMAP 2D ou 3D dos termos do vocabulário em que termos próximos indicam proximidade de contextos de uso. A prévia tem caráter exploratório. O [mapa semântico](08-resultados/03-mapa-semantico.md) com os tópicos, os documentos e as variáveis é gerado na [Etapa 08](08-resultados.md).

O ⚙ define filtros por N (documentos com o termo), número máximo de termos, tamanho da fonte e rótulos. Os rótulos são distribuídos sem sobreposição, com prioridade para os termos de maior N.

O balão de cada termo mostra N, F, TF-IDF médio e as formas no corpus. O clique abre os termos mais próximos, pelo cosseno entre os vetores originais centralizados (o mesmo critério do N-Simi). Como o mapa é uma projeção, um vizinho da lista pode aparecer distante no mapa.

## Referências

Deerwester, S., Dumais, S. T., Furnas, G. W., Landauer, T. K., & Harshman, R.
(1990). Indexing by latent semantic analysis. *Journal of the American
Society for Information Science*, 41(6), 391-407.

Kusupati, A., Bhatt, G., Rege, A., Wallingford, M., Sinha, A., Ramanujan, V.,
Howard-Snyder, W., Chen, K., Kakade, S., Jain, P., & Farhadi, A. (2022).
Matryoshka representation learning. *Advances in Neural Information
Processing Systems*, 35.

Le, Q., & Mikolov, T. (2014). Distributed representations of sentences and
documents. *Proceedings of the 31st International Conference on Machine
Learning*, 32, 1188-1196.

McInnes, L., Healy, J., & Melville, J. (2020). *UMAP: Uniform manifold
approximation and projection for dimension reduction* (arXiv:1802.03426).
arXiv. https://doi.org/10.48550/arXiv.1802.03426

Reimers, N., & Gurevych, I. (2019). Sentence-BERT: Sentence embeddings using
siamese BERT-networks. *Proceedings of the 2019 Conference on Empirical
Methods in Natural Language Processing (EMNLP-IJCNLP)*, 3982-3992.
https://doi.org/10.18653/v1/D19-1410

Zhang, Y., Li, M., Long, D., Zhang, X., Lin, H., Yang, B., Xie, P., Yang, A.,
Liu, D., Lin, J., Huang, F., & Zhou, J. (2025). *Qwen3 Embedding: Advancing
text embedding and reranking through foundation models* (arXiv:2506.05176).
arXiv. https://doi.org/10.48550/arXiv.2506.05176
