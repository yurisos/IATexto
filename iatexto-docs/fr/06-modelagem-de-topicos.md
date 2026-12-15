---
label: "06 · Modélisation thématique"
kicker: "Étape 06"
keywords: "hdbscan clustering regroupement min_cluster_size min_samples leaf_size eom leaf nombre de thèmes non classés outliers bruit supervisé bertopic top n mots par thème top_n_words pondérer par la rareté entre thèmes idf entre thèmes n-tf-idf n-simi top2vec χ² khi-deux mots caractéristiques centroïde proximité sémantique cosinus centré étiquettes par chd reinert classification hiérarchique descendante iramuteq classes mincl taille minimale de la classe hétérogénéité ratinaud numérotation des thèmes"
---

Regroupe les documents en catégories à partir des vecteurs de l'[Étape 05](05-representacao-semantica.md) et extrait le vocabulaire caractéristique de chaque thème. La méthode est définie dans **Méthode de regroupement** :

- **HDBSCAN** (*Hierarchical Density-Based Spatial Clustering of Applications with Noise*, par défaut ; Campello, Moulavi & Sander, 2013 ; McInnes, Healy & Astels, 2017) : identifie des régions denses de documents proches les uns des autres dans l'espace sémantique réduit par UMAP. L'algorithme construit une hiérarchie de regroupements, des plus denses aux moins denses, et y sélectionne les groupes qui forment les thèmes. Les documents hors de ces groupes restent non classés.
- **CHD** (Classification Hiérarchique Descendante) : reproduit l'algorithme de la méthode Reinert implémentée dans IRaMuTeQ.
- **Supervisé** : chaque valeur d'une variable de type thème ([Étape 01](01-banco-de-dados.md)) définit les documents regroupés dans le même thème.

Dans les trois méthodes, le vocabulaire caractéristique est extrait de la même façon. Les thèmes sont numérotés de 1 à K.

## HDBSCAN

Le nombre de thèmes n'est pas fixé et la granularité des résultats dépend surtout de la **taille minimale du thème**, dont la valeur initiale est 1 % des documents. Des valeurs plus petites tendent à produire plus de thèmes et moins de documents non classés, tandis que des valeurs plus grandes produisent moins de thèmes et plus de documents non classés.

| Paramètre | Ce qu'il fait |
| --- | --- |
| `min_samples` | Nombre de voisins proches qu'un document doit avoir pour entrer dans le noyau d'une région dense. Des valeurs plus grandes tendent à produire plus de documents non classés. Par défaut 3. |
| Critère de sélection | Définit comment les thèmes sont choisis dans la hiérarchie. EOM (*excess of mass*, par défaut) sélectionne les groupes les plus stables, ce qui favorise des thèmes plus grands. Leaf sélectionne les feuilles de la hiérarchie, c'est-à-dire les groupes les plus fins, et produit plus de thèmes, plus petits et de tailles plus proches. |
| `leaf_size` | Points par nœud de l'arbre de recherche des voisins. Par défaut 15. Peut modifier le thème de quelques documents. |

## Vocabulaire caractéristique

| Liste | Critère |
| --- | --- |
| **N-TF-IDF** | TF-IDF moyen du terme dans les documents du thème, divisé par la plus grande valeur du thème. |
| **N-Simi** | Similarité cosinus entre le vecteur du terme et le centroïde du thème (Angelov, 2020). Les termes présents dans plus de 10 % des documents du thème sont prioritaires, et la liste est complétée par ceux présents dans plus de 5 %, puis 1 %, et enfin dans au moins 2 documents. |
| **χ²** | Surreprésentation du terme dans le thème (Reinert, 1983) ; voir [Associations (χ²)](08-resultados/08-associacoes.md). |

Dans les trois listes, seuls sont inclus les termes présents dans au moins 2 documents du thème.

| Paramètre | Ce qu'il fait |
| --- | --- |
| Termes par thème (N-TF-IDF et N-Simi) | Nombre maximal de termes des listes N-TF-IDF et N-Simi. Par défaut 10. |
| Termes par thème (χ²) | Nombre maximal de termes de la liste χ² de chaque thème. Par défaut 100. |
| Pondérer par la rareté entre thèmes | Multiplie le N-TF-IDF par l'IDF entre thèmes du C-TF-IDF de BERTopic (Grootendorst, 2022), qui réduit le poids des termes les plus fréquents dans l'ensemble des thèmes. Désactivé par défaut. |

### Similarité sémantique

Le N-Simi et les autres calculs fondés sur la similarité des vecteurs de documents, de termes et de thèmes utilisent le cosinus entre les vecteurs originaux centrés, et non ceux réduits par UMAP. Les vecteurs des documents et les centroïdes sont centrés par la moyenne des documents, et les vecteurs des termes, par la moyenne des termes. Le cosinus va de −1 à 1 et 0 est neutre. Le centroïde du thème est la moyenne des vecteurs de ses documents.

### Étiquettes automatiques

L'étiquette automatique de chaque thème réunit les sept premiers termes d'une des trois listes (par défaut : N-TF-IDF). Le sélecteur **Étiquettes par** change de liste sans refaire la modélisation ; les étiquettes modifiées à l'Étape 07 et les masques s'y superposent.

## CHD (méthode Reinert)

La Classification Hiérarchique Descendante (Reinert, 1983, 1990) suit l'algorithme d'IRaMuTeQ 0.8 alpha 7 (Ratinaud, 2014). La matrice document × terme enregistre la présence et l'absence des termes de l'[Étape 03](03-pre-processamento.md) ayant au moins 3 occurrences dans le corpus. Chaque partition divise une classe en deux, en trois pas :

1. les documents de la classe sont ordonnés selon leur coordonnée sur le premier facteur d'une Analyse des Correspondances de la matrice de la classe et la coupure choisie est celle qui produit le plus grand χ² du tableau croisant les deux groupes avec les termes ;
2. les documents changent de groupe, un à un, tant que l'échange augmente la valeur du χ² ;
3. les termes significativement sous-représentés dans chaque groupe ne sont plus pris en compte dans les divisions suivantes de ce groupe.

Dans la division d'une classe, seuls sont pris en compte les termes présents dans plus de trois de ses documents. À la fin, une classe terminale sous la taille minimale est réunie à sa classe d'origine si celle-ci atteint le minimum et qu'aucune autre de ses descendantes n'a été conservée. Sinon, ses documents restent non classés.

| Paramètre | Ce qu'il fait |
| --- | --- |
| Nombre de classes terminales | Par défaut 10. Le nombre final de thèmes est souvent plus petit. |
| Taille minimale de la classe | Automatique : total des documents de l'[Étape 02](02-unidade-de-analise.md) divisé par le nombre de classes terminales, comme dans IRaMuTeQ. |
| Division suivante | Taille (par défaut) : divise toujours la plus grande classe. Hétérogénéité : divise celle au vocabulaire le plus hétérogène (Ratinaud, 2018). |

Avec la CHD, le dendrogramme peut montrer l'arbre des divisions, et la réduction des non classés ([Étape 07](07-refinamento.md)) ne s'applique pas.

## Références

Angelov, D. (2020). *Top2Vec: Distributed representations of topics*
(arXiv:2008.09470). arXiv. https://doi.org/10.48550/arXiv.2008.09470

Campello, R. J. G. B., Moulavi, D., & Sander, J. (2013). Density-based
clustering based on hierarchical density estimates. In J. Pei, V. S. Tseng,
L. Cao, H. Motoda, & G. Xu (Éds.), *Advances in knowledge discovery and data
mining* (pp. 160-172). Springer. https://doi.org/10.1007/978-3-642-37456-2_14

Grootendorst, M. (2022). *BERTopic: Neural topic modeling with a class-based
TF-IDF procedure* (arXiv:2203.05794). arXiv.
https://doi.org/10.48550/arXiv.2203.05794

McInnes, L., Healy, J., & Astels, S. (2017). HDBSCAN: Hierarchical density
based clustering. *Journal of Open Source Software*, 2(11), 205.
https://doi.org/10.21105/joss.00205

Ratinaud, P. (2014). *IRAMUTEQ: Interface de R pour les Analyses
Multidimensionnelles de Textes et de Questionnaires* [Logiciel].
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
