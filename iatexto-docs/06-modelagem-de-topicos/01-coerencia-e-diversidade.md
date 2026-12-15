---
label: "Coerência e diversidade"
kicker: "Etapa 06"
keywords: "coerência dos tópicos c_v c_npmi c_uci u_mass gensim top n termos janela de contexto vocabulário avaliado todos todas matriz curva por n diversidade td irbo rbo octis tópicos externos importar iramuteq chisqtable lda cobertura aproveitamento exportar vocabulários c-tf-idf ficha da avaliação"
---

A **coerência** mede quanto os termos de cada tópico aparecem juntos no corpus. 
A **diversidade** mede quanto as listas de termos dos tópicos diferem entre si. A avaliação é feita na aba **Avaliação**, em duas subabas: **Matriz** e **Curva por N**. A mesma aba existe na Etapa 08, para o modelo final.

## Formulário

| Seletor | O que define |
| --- | --- |
| Vocabulário avaliado | N-TF-IDF, N-Simi, χ², vocabulários externos ou todos. |
| Métrica de coerência | C_V (padrão), C_NPMI, C_UCI, U_MASS ou todas. |
| Termos por tópico | Número de termos de cada tópico avaliados. Padrão 5. |
| Janela de contexto | Tamanho da vizinhança de termos usada para avaliar as coocorrências. Padrão da métrica. |

Cada rodada avalia uma combinação de vocabulário e métrica; com "Todos" ou "Todas", percorre várias combinações.

## Métricas

As métricas seguem a formulação de Röder, Both e Hinneburg (2015), implementada no gensim (Řehůřek & Sojka, 2010):

- **C_V**: janela deslizante de 110 termos, informação mútua normalizada e similaridade por cosseno.
- **C_NPMI** e **C_UCI**: coocorrência em janela de 10 termos; podem apresentar valores negativos.
- **U_MASS**: coocorrência no documento inteiro.

Valores de métricas diferentes não são comparáveis. O corpus de referência é o próprio corpus pré-processado.

## Matriz

Cada rodada preenche uma célula da matriz vocabulário × métrica. O escore é a média das avaliações de todos os tópicos. Em cada coluna, o melhor resultado aparece em negrito e a intensidade do fundo indica a fração do escore em relação ao maior valor. Um asterisco indica que a avaliação usou menos termos do que o pedido porque ao menos um tópico não tinha termos suficientes.

A diversidade tem duas medidas:

- **TD** (Dieng, Ruiz & Blei, 2020): proporção de termos distintos entre os N primeiros de todos os tópicos, de 0 a 1, com N igual a **Termos por tópico**.
- **IRBO** (Bianchi, Terragni & Hovy, 2021): 1 menos a sobreposição média entre as listas de cada par de tópicos, com mais peso para os primeiros termos, de 0 a 1.

## Curva por N

Avalia os vocabulários em vários valores de N (termos por tópico): de 3 a 10 (padrão), a série 5 · 10 · 15 · 20, usada por Lau e Baldwin (2016), que recomendam calcular a coerência em vários valores de N e tomar a média, e que exige 20 termos por tópico na modelagem, ou valores avulsos. O gráfico mostra coerência ou diversidade e a tabela inclui a média sobre os N comuns a todas as linhas. Cada janela de contexto armazena os dados sobre os seus pontos.

## Tópicos externos

Tópicos gerados fora do aplicativo sobre o mesmo banco (as classes do IRaMuTeQ, por exemplo) podem ser importados pelo menu **⋯** como mais um vocabulário avaliado.

| Formato | Arquivo |
| --- | --- |
| IRaMuTeQ | `chisqtable.csv` da CHD, com as formas com χ² acima de 3,84. |
| CSV de colunas | Uma coluna por tópico, com o nome no cabeçalho. |
| CSV de linhas | Tópico, termo e, opcionalmente, peso. |
| TXT | Um tópico por linha, termos separados por vírgula, ponto e vírgula ou espaço. |

Os termos importados passam pelo pré-processamento do projeto. Aqueles que se tornam palavras vazias, não ocorrem no corpus ou têm mais de uma palavra não são considerados no cálculo. A **cobertura** informa a fração dos termos aproveitada. O campo opcional **Aproveitamento (%)** registra a porcentagem de documentos classificados pelo outro programa e acompanha o relatório.

## Exportar

O ícone de download baixa a matriz ou a curva, com uma ficha da avaliação (modelo, métricas, N, janela, corpus de referência e versão), também registrada no relatório metodológico. Os vocabulários dos tópicos podem ser baixados em CSV, no formato aceito pela importação de tópicos externos.

## Quando a avaliação recomeça

- Alterar o número de termos ou a janela reinicia a matriz.
- Reexecutar a modelagem apaga a matriz e a curva, mas os vocabulários externos permanecem.
- Após o refinamento (Etapa 07), a avaliação do modelo inicial fica defasada e a avaliação do modelo final pode ser feita na Etapa 08.

## Referências

Bianchi, F., Terragni, S., & Hovy, D. (2021). Pre-training is a hot topic: Contextualized document embeddings improve topic coherence. *Proceedings of the 59th Annual Meeting of the Association for Computational Linguistics and the 11th International Joint Conference on Natural Language Processing (Volume 2: Short Papers)* (pp. 759-766). Association for Computational Linguistics.

Dieng, A. B., Ruiz, F. J. R., & Blei, D. M. (2020). Topic modeling in embedding spaces. *Transactions of the Association for Computational Linguistics*, 8, 439-453. https://doi.org/10.1162/tacl_a_00325

Lau, J. H., & Baldwin, T. (2016). The sensitivity of topic coherence evaluation to topic cardinality. *Proceedings of the 2016 Conference of the North American Chapter of the Association for Computational Linguistics: Human Language Technologies* (pp. 483-487). Association for Computational Linguistics.

Řehůřek, R., & Sojka, P. (2010). Software framework for topic modelling with large corpora. *Proceedings of the LREC 2010 Workshop on New Challenges for NLP Frameworks* (pp. 45-50). ELRA.

Röder, M., Both, A., & Hinneburg, A. (2015). Exploring the space of topic coherence measures. *Proceedings of the Eighth ACM International Conference on Web Search and Data Mining* (pp. 399-408). https://doi.org/10.1145/2684822.2685324
