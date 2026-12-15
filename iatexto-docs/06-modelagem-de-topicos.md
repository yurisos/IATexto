---
label: "06 · Modelagem de tópicos"
kicker: "Etapa 06"
keywords: "hdbscan clusterização min_cluster_size min_samples leaf_size eom leaf número de tópicos não classificados outliers ruído supervisionado bertopic top n palavras por tópico top_n_words ponderar pela raridade entre tópicos idf entre tópicos n-tf-idf n-simi top2vec χ² qui-quadrado palavras características centroide proximidade semântica cosseno centralizado rótulos por chd reinert classificação hierárquica descendente iramuteq classes mincl tamanho mínimo da classe heterogeneidade ratinaud numeração dos tópicos"
---

Agrupa os documentos em categorias a partir dos vetores da [Etapa 05](05-representacao-semantica.md) e extrai o vocabulário característico de cada tópico. O método é definido em **Método de agrupamento**:

- **HDBSCAN** (*Hierarchical Density-Based Spatial Clustering of Applications with Noise*, padrão; Campello, Moulavi & Sander, 2013; McInnes, Healy & Astels, 2017): identifica regiões densas de documentos próximos entre si no espaço semântico reduzido pelo UMAP. O algoritmo constrói uma hierarquia de agrupamentos, dos mais densos aos menos densos, e seleciona nela os grupos que formam os tópicos. Os documentos fora desses grupos ficam não classificados.
- **CHD** (Classificação Hierárquica Descendente): reproduz o algoritmo do método Reinert implementado no IRaMuTeQ.
- **Supervisionado**: cada valor de uma variável do tipo tópico ([Etapa 01](01-banco-de-dados.md)) define os documentos agrupados no mesmo tópico.

Nos três métodos, o vocabulário característico é extraído da mesma forma. Os tópicos são numerados de 1 a K.

## HDBSCAN

O número de tópicos não é fixado e a granularidade dos resultados depende, principalmente, do **tamanho mínimo do tópico**, cujo valor inicial é 1% dos documentos. Valores menores tendem a gerar mais tópicos e menos documentos não classificados, enquanto valores maiores geram menos tópicos e mais documentos não classificados.

| Parâmetro | O que faz |
| --- | --- |
| `min_samples` | Quantos vizinhos próximos um documento precisa ter para entrar no núcleo de uma região densa. Valores maiores tendem a produzir mais documentos não classificados. Padrão 3. |
| Critério de seleção | Define como os tópicos são escolhidos na hierarquia. EOM (*excess of mass*, padrão) seleciona os grupos mais estáveis, o que favorece tópicos maiores. Leaf seleciona as folhas da hierarquia, isto é, os grupos mais finos, e produz mais tópicos, menores e de tamanhos mais próximos. |
| `leaf_size` | Pontos por nó da árvore de busca de vizinhos. Padrão 15. Pode alterar o tópico de alguns documentos. |

## Vocabulário característico

| Lista | Critério |
| --- | --- |
| **N-TF-IDF** | TF-IDF médio do termo nos documentos do tópico, dividido pelo maior valor no tópico. |
| **N-Simi** | Similaridade de cosseno entre o vetor do termo e o centroide do tópico (Angelov, 2020). Têm prioridade os termos presentes em mais de 10% dos documentos do tópico, e a lista é completada pelos presentes em mais de 5%, depois 1%, e por fim em ao menos 2 documentos. |
| **χ²** | Sobrerrepresentação do termo no tópico (Reinert, 1983); ver [Associações (χ²)](08-resultados/08-associacoes.md). |

Nas três listas, só são incluídos os termos presentes em ao menos 2 documentos do tópico.

| Parâmetro | O que faz |
| --- | --- |
| Termos por tópico (N-TF-IDF e N-Simi) | Número máximo de termos das listas N-TF-IDF e N-Simi. Padrão 10. |
| Termos por tópico (χ²) | Número máximo de termos da lista χ² de cada tópico. Padrão 100. |
| Ponderar pela raridade entre tópicos | Multiplica o N-TF-IDF pelo IDF entre tópicos do C-TF-IDF do BERTopic (Grootendorst, 2022), que reduz o peso dos termos mais frequentes no conjunto dos tópicos. Desligada por padrão. |

### Similaridade semântica

O N-Simi e outros cálculos baseados na similaridade de vetores de documentos, termos e tópicos usam o cosseno entre os vetores originais centralizados, e não aqueles reduzidos pelo UMAP. Os vetores dos documentos e os centroides são centralizados pela média dos documentos, e os vetores dos termos, pela média dos termos. O cosseno vai de −1 a 1 e 0 é neutro. O centroide do tópico é a média dos vetores dos seus documentos.

### Rótulos automáticos

O rótulo automático de cada tópico reúne os sete primeiros termos de uma das três listas (padrão: N-TF-IDF). O seletor **Rótulos por** troca a lista sem refazer a modelagem; rótulos editados na Etapa 07 e máscaras se sobrepõem a ele.

## CHD (método Reinert)

A Classificação Hierárquica Descendente (Reinert, 1983, 1990) segue o algoritmo do IRaMuTeQ 0.8 alpha 7 (Ratinaud, 2014). A matriz documento × termo registra presença e ausência dos termos da [Etapa 03](03-pre-processamento.md) com ao menos 3 ocorrências no corpus. Cada partição divide uma classe em duas, seguindo três passos:

1. os documentos da classe são ordenados pela coordenada no primeiro fator de uma Análise de Correspondência da matriz da classe e o corte escolhido é aquele que produz o maior χ² da tabela que cruza os dois grupos com os termos;
2. os documentos trocam de grupo, um a um, enquanto a troca aumentar o valor de χ²;
3. os termos significativamente sub-representados em cada grupo deixam de ser considerados nas divisões seguintes desse grupo.

Na divisão de uma classe, só são considerados os termos presentes em mais de três dos seus documentos. Ao final, uma classe terminal abaixo do tamanho mínimo é reunida à classe de origem quando esta atinge o mínimo e nenhuma outra de suas descendentes foi mantida. Senão, seus documentos ficam não classificados.

| Parâmetro | O que faz |
| --- | --- |
| Número de classes terminais | Padrão 10. O número final de tópicos costuma ser menor. |
| Tamanho mínimo da classe | Automático: total de documentos da [Etapa 02](02-unidade-de-analise.md) dividido pelo número de classes terminais, como no IRaMuTeQ. |
| Próxima divisão | Tamanho (padrão): divide sempre a maior classe. Heterogeneidade: divide a de vocabulário mais heterogêneo (Ratinaud, 2018). |

Com a CHD, o dendrograma pode mostrar a árvore das divisões, e a redução dos não classificados ([Etapa 07](07-refinamento.md)) não se aplica.

## Referências

Angelov, D. (2020). *Top2Vec: Distributed representations of topics*
(arXiv:2008.09470). arXiv. https://doi.org/10.48550/arXiv.2008.09470

Campello, R. J. G. B., Moulavi, D., & Sander, J. (2013). Density-based
clustering based on hierarchical density estimates. In J. Pei, V. S. Tseng,
L. Cao, H. Motoda, & G. Xu (Orgs.), *Advances in knowledge discovery and data
mining* (pp. 160-172). Springer. https://doi.org/10.1007/978-3-642-37456-2_14

Grootendorst, M. (2022). *BERTopic: Neural topic modeling with a class-based
TF-IDF procedure* (arXiv:2203.05794). arXiv.
https://doi.org/10.48550/arXiv.2203.05794

McInnes, L., Healy, J., & Astels, S. (2017). HDBSCAN: Hierarchical density
based clustering. *Journal of Open Source Software*, 2(11), 205.
https://doi.org/10.21105/joss.00205

Ratinaud, P. (2014). *IRAMUTEQ: Interface de R pour les Analyses
Multidimensionnelles de Textes et de Questionnaires* [Software].
http://www.iramuteq.org

Ratinaud, P. (2018). Amélioration de la précision et de la vitesse de
l'algorithme de classification de la méthode Reinert dans IRaMuTeQ. In D. F.
Iezzi, L. Celardo, & M. Misuraca (Eds.), *JADT' 18: Proceedings of the 14th
International Conference on Statistical Analysis of Textual Data* (Vol. 1,
pp. 616-625). UniversItalia.

Reinert, M. (1983). Une méthode de classification descendante hiérarchique:
Application à l'analyse lexicale par contexte. *Cahiers de l'Analyse des
Données*, 8(2), 187-198.

Reinert, M. (1990). Alceste, une méthodologie d'analyse des données
textuelles et une application: Aurelia de Gérard de Nerval. *Bulletin de
Méthodologie Sociologique*, 26(1), 24-54.
https://doi.org/10.1177/075910639002600103
