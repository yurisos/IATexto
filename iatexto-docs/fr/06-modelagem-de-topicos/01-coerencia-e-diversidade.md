---
label: "Cohérence et diversité"
kicker: "Étape 06"
keywords: "cohérence des thèmes c_v c_npmi c_uci u_mass gensim top n termes fenêtre de contexte vocabulaire évalué tous toutes matrice courbe par n diversité td irbo rbo octis thèmes externes importer iramuteq chisqtable lda couverture taux de classement exporter vocabulaires c-tf-idf fiche de l'évaluation"
---

La **cohérence** mesure à quel point les termes de chaque thème apparaissent ensemble dans le corpus. 
La **diversité** mesure à quel point les listes de termes des thèmes diffèrent entre elles. L'évaluation se fait dans l'onglet **Évaluation**, en deux sous-onglets : **Matrice** et **Courbe par N**. Le même onglet existe à l'Étape 08, pour le modèle final.

## Formulaire

| Sélecteur | Ce qu'il définit |
| --- | --- |
| Vocabulaire évalué | N-TF-IDF, N-Simi, χ², vocabulaires externes ou tous. |
| Métrique de cohérence | C_V (par défaut), C_NPMI, C_UCI, U_MASS ou toutes. |
| Termes par thème | Nombre de termes de chaque thème évalués. Par défaut 5. |
| Fenêtre de contexte | Taille du voisinage de termes utilisé pour évaluer les cooccurrences. Par défaut, celle de la métrique. |

Chaque passage évalue une combinaison de vocabulaire et de métrique ; avec « Tous » ou « Toutes », il parcourt plusieurs combinaisons.

## Métriques

Les métriques suivent la formulation de Röder, Both et Hinneburg (2015), implémentée dans gensim (Řehůřek & Sojka, 2010) :

- **C_V** : fenêtre glissante de 110 termes, information mutuelle normalisée et similarité cosinus.
- **C_NPMI** et **C_UCI** : cooccurrence dans une fenêtre de 10 termes ; peuvent présenter des valeurs négatives.
- **U_MASS** : cooccurrence dans le document entier.

Les valeurs de métriques différentes ne sont pas comparables. Le corpus de référence est le corpus prétraité lui-même.

## Matrice

Chaque passage remplit une cellule de la matrice vocabulaire × métrique. Le score est la moyenne des évaluations de tous les thèmes. Dans chaque colonne, le meilleur résultat apparaît en gras et l'intensité du fond indique la fraction du score par rapport à la plus grande valeur. Un astérisque indique que l'évaluation a utilisé moins de termes que demandé parce qu'au moins un thème n'avait pas assez de termes.

La diversité a deux mesures :

- **TD** (Dieng, Ruiz & Blei, 2020) : proportion de termes distincts parmi les N premiers de tous les thèmes, de 0 à 1, avec N égal à **Termes par thème**.
- **IRBO** (Bianchi, Terragni & Hovy, 2021) : 1 moins le chevauchement moyen entre les listes de chaque paire de thèmes, avec plus de poids pour les premiers termes, de 0 à 1.

## Courbe par N

Évalue les vocabulaires pour plusieurs valeurs de N (termes par thème) : de 3 à 10 (par défaut), la série 5 · 10 · 15 · 20, utilisée par Lau et Baldwin (2016), qui recommandent de calculer la cohérence pour plusieurs valeurs de N et d'en prendre la moyenne, et qui exige 20 termes par thème dans la modélisation, ou des valeurs isolées. Le graphique montre la cohérence ou la diversité et le tableau inclut la moyenne sur les N communs à toutes les lignes. Chaque fenêtre de contexte conserve les données de ses propres points.

## Thèmes externes

Des thèmes produits hors de l'application sur la même base (les classes d'IRaMuTeQ, par exemple) peuvent être importés par le menu **⋯** comme un vocabulaire évalué de plus.

| Format | Fichier |
| --- | --- |
| IRaMuTeQ | `chisqtable.csv` de la CHD, avec les formes de χ² supérieur à 3,84. |
| CSV en colonnes | Une colonne par thème, avec le nom dans l'en-tête. |
| CSV en lignes | Thème, terme et, facultativement, poids. |
| TXT | Un thème par ligne, termes séparés par une virgule, un point-virgule ou une espace. |

Les termes importés passent par le prétraitement du projet. Ceux qui deviennent des mots vides, n'apparaissent pas dans le corpus ou comptent plus d'un mot ne sont pas pris en compte dans le calcul. La **couverture** indique la fraction des termes utilisée. Le champ facultatif **Taux de classement (%)** enregistre le pourcentage de documents classés par l'autre logiciel et accompagne le rapport.

## Exporter

L'icône de téléchargement télécharge la matrice ou la courbe, avec une fiche de l'évaluation (modèle, métriques, N, fenêtre, corpus de référence et version), également enregistrée dans le rapport méthodologique. Les vocabulaires des thèmes peuvent être téléchargés en CSV, au format accepté par l'importation de thèmes externes.

## Quand l'évaluation recommence

- Modifier le nombre de termes ou la fenêtre réinitialise la matrice.
- Réexécuter la modélisation efface la matrice et la courbe, mais les vocabulaires externes demeurent.
- Après le raffinement (Étape 07), l'évaluation du modèle initial devient obsolète et l'évaluation du modèle final peut être faite à l'Étape 08.

## Références

Bianchi, F., Terragni, S., & Hovy, D. (2021). Pre-training is a hot topic: Contextualized document embeddings improve topic coherence. *Proceedings of the 59th Annual Meeting of the Association for Computational Linguistics and the 11th International Joint Conference on Natural Language Processing (Volume 2: Short Papers)* (pp. 759-766). Association for Computational Linguistics.

Dieng, A. B., Ruiz, F. J. R., & Blei, D. M. (2020). Topic modeling in embedding spaces. *Transactions of the Association for Computational Linguistics*, 8, 439-453. https://doi.org/10.1162/tacl_a_00325

Lau, J. H., & Baldwin, T. (2016). The sensitivity of topic coherence evaluation to topic cardinality. *Proceedings of the 2016 Conference of the North American Chapter of the Association for Computational Linguistics: Human Language Technologies* (pp. 483-487). Association for Computational Linguistics.

Řehůřek, R., & Sojka, P. (2010). Software framework for topic modelling with large corpora. *Proceedings of the LREC 2010 Workshop on New Challenges for NLP Frameworks* (pp. 45-50). ELRA.

Röder, M., Both, A., & Hinneburg, A. (2015). Exploring the space of topic coherence measures. *Proceedings of the Eighth ACM International Conference on Web Search and Data Mining* (pp. 399-408). https://doi.org/10.1145/2684822.2685324
