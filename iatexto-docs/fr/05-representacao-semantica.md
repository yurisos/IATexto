---
label: "05 · Représentation sémantique"
kicker: "Étape 05"
keywords: "embeddings sbert doc2vec lsa svd umap normalisation vecteurs denses sémantique représentation carte sémantique word map min_dist n_neighbors n_components n_jobs minilm mpnet modèles dimensions 128 tokens longueur maximale de séquence déterminisme reproductible qwen qwen3 instruction matryoshka vecteurs de mots contextuels isolés valeur singulière poids des dimensions dimensions latentes exécution interrompre progression phases temps gpu cuda cpu termes les plus proches étiquettes sans chevauchement"
---

Projette documents et termes dans un espace vectoriel multidimensionnel, où la proximité entre vecteurs indique une proximité sémantique. L'[Étape 06](06-modelagem-de-topicos.md) regroupe les documents à partir de cet espace.

## Les trois approches

| Approche | Fonctionnement |
| --- | --- |
| SBERT (par défaut) | Un modèle de langue pré-entraîné encode chaque document (Reimers & Gurevych, 2019). Inclut Qwen3-Embedding (Zhang et al., 2025). |
| Doc2Vec | Un réseau de neurones entraîné sur le corpus lui-même apprend les vecteurs des documents et des termes (Le & Mikolov, 2014). |
| LSA | Décomposition en valeurs singulières (SVD) d'une matrice terme-document de l'[Étape 04](04-estatisticas-lexicais.md) (Deerwester et al., 1990). |

Dans un corpus multilingue, seule l'approche SBERT est disponible.

### Modèles SBERT

| Modèle | Dimensions | Longueur maximale |
| --- | --- | --- |
| `paraphrase-multilingual-MiniLM-L12-v2` (par défaut) | 384 | 128 tokens |
| `paraphrase-multilingual-mpnet-base-v2` | 768 | 128 tokens |
| `Qwen/Qwen3-Embedding-0.6B` | 1024 | 8192 tokens |

Le champ *custom* accepte un autre modèle de Hugging Face. MiniLM et mpnet divisent les documents longs en extraits qui se chevauchent d'environ 80 mots et calculent la moyenne pondérée des vecteurs ; Qwen3-Embedding lit jusqu'à 8 192 tokens d'un coup. Le modèle infère des représentations sémantiques à partir du texte nettoyé par l'[Étape 02](02-unidade-de-analise.md). Les emojis non reconnus par le modèle sont lus comme un même symbole inconnu et l'écran indique la proportion.

Avec Qwen3-Embedding :

- **Instruction** (facultative) : décrit la tâche, et les vecteurs des documents s'orientent selon le critère décrit (thème, position, émotion) plutôt que selon la similarité générale de contenu.
- **Dimension** : nombre de dimensions conservées, par troncature Matryoshka (Kusupati et al., 2022).

### Vecteurs des termes

- **Contextuels** (par défaut) : moyenne des vecteurs des documents où le terme apparaît, pondérée par le TF-IDF du terme dans le document.
- **Isolés** : le modèle encode, sans le contexte des documents, les formes originales les plus fréquentes du terme (jusqu'à cinq) et calcule la moyenne des vecteurs, pondérée par la fréquence de chaque forme dans le corpus. Par défaut dans un corpus multilingue.

Le choix ne modifie pas le regroupement ; il modifie la carte sémantique, le N-Simi et les réseaux.

### LSA

| Paramètre | Ce qu'il fait |
| --- | --- |
| Matrice | TF-IDF (par défaut), comptes ou binaire. |
| Dimensions latentes | De 10 à 500 (par défaut 100). |
| Algorithme | *randomized* (par défaut) ou *arpack*. |
| Poids des dimensions | Intégral (par défaut) : chaque dimension pèse selon sa valeur singulière, comme dans le LSA classique. Atténué : pèse selon la racine de la valeur singulière. Aucun : toutes pèsent également. |

### Doc2Vec

Par défaut : PV-DBOW avec vecteurs de mots entraînés conjointement, 100 dimensions, fenêtre 3, fréquence minimale 5, 40 époques et échantillonnage négatif. Les termes sous la fréquence minimale restent sans vecteur et hors du N-Simi, de la carte sémantique et du réseau sémantique, mais demeurent dans le N-TF-IDF et le χ². Dans toutes les approches, les vecteurs des documents et des termes sont normalisés (L2).

## UMAP

UMAP (*Uniform Manifold Approximation and Projection* ; McInnes, Healy & Melville, 2020) réduit les vecteurs des documents à un espace sémantique de dimensionnalité réduite, en préservant le voisinage local comme global. La réduction sert au regroupement par HDBSCAN et aux cartes 2D et 3D, tandis que les mesures de similarité utilisent les vecteurs originaux, normalisés (L2) et centrés par la moyenne des documents ou par la moyenne des termes.

| Paramètre | Ce qu'il fait |
| --- | --- |
| `n_components` | Dimensions de l'espace réduit. Par défaut 20. |
| `n_neighbors` | Taille du voisinage : des valeurs plus grandes privilégient la structure globale. Par défaut 15. |
| `min_dist` | Distance minimale entre points : des valeurs plus petites produisent des groupes plus compacts. Par défaut 0. |
| `n_jobs` | Cœurs de traitement du CPU. Par défaut 1. |

Avec `n_jobs` égal à 1, la projection est reproductible, mais avec plus de cœurs, des exécutions peuvent produire des thèmes différents.

## Suivre et interrompre l'exécution

Pendant l'exécution, la colonne de droite montre les phases de l'approche choisie (préparation, documents, vocabulaire et réduction), avec le temps écoulé et, si possible, l'estimation du temps restant. La première exécution avec un nouveau modèle inclut le téléchargement.

Au survol de la souris, le bouton d'exécution devient ■ et interrompt au prochain point sûr.

> Exécuter l'étape écarte, dès le départ, la représentation, le modèle de thèmes et le raffinement. Interrompre ne restaure pas le résultat précédent.

## CPU ou GPU

Avec une carte NVIDIA (génération Turing ou ultérieure, si compatible), SBERT et Qwen3-Embedding peuvent être exécutés sur le GPU. La prise en charge s'installe dans **Paramètres › Stockage et traitement** (environ 2,8 Go sur le disque). Doc2Vec, LSA, UMAP et le regroupement restent sur le CPU. Le dispositif utilisé est enregistré dans le résumé de l'étape, dans le Journal et dans le rapport.

Le CPU et le GPU ne produisent pas des vecteurs identiques et de subtiles différences peuvent modifier la solution de thèmes trouvée. Chaque dispositif est reproductible avec lui-même.

## Aperçu de la carte sémantique

Après l'exécution, la colonne de droite montre l'aperçu de la carte sémantique, une projection UMAP 2D ou 3D des termes du vocabulaire où des termes proches indiquent une proximité des contextes d'usage. L'aperçu a un caractère exploratoire. La [carte sémantique](08-resultados/03-mapa-semantico.md) avec les thèmes, les documents et les variables est produite à l'[Étape 08](08-resultados.md).

Le ⚙ définit des filtres par N (documents contenant le terme), le nombre maximal de termes, la taille de la police et les étiquettes. Les étiquettes sont réparties sans chevauchement, en priorité pour les termes de plus grand N.

L'infobulle de chaque terme montre N, F, le TF-IDF moyen et les formes dans le corpus. Le clic ouvre les termes les plus proches, selon le cosinus entre les vecteurs originaux centrés (le même critère que le N-Simi). Comme la carte est une projection, un voisin de la liste peut apparaître éloigné sur la carte.

## Références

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
