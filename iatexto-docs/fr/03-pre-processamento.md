---
label: "03 · Prétraitement lexical"
kicker: "Étape 03"
keywords: "mots vides mots ignorés stopwords lemmatisation racinisation termes terme avec symbole pol#tique tod@s nombres isolés covid19 emoji mot d'une lettre mots à conserver aperçu diacritiques accents n-grammes min_df max_df max_features vocabulaire tfidf sublinear_tf texte nettoyé sbert doc2vec lsa svd vecteurs de mots n-simi stopwords-iso spacy universal dependencies simplemma iramuteq corrections dictionnaire de l'utilisateur ne pas réduire écarter multilingue"
---

Définit quels mots du texte sont traités comme termes du vocabulaire et comment : ce qui est considéré comme un terme, la normalisation de la graphie, la normalisation lexicale (lemmatisation ou racinisation) et les mots vides. Elle s'applique au texte nettoyé par l'[Étape 02](02-unidade-de-analise.md) et affecte la représentation lexicale de l'analyse.

## Portée des décisions

| Résultat | Avec SBERT ou Qwen3 | Avec Doc2Vec ou LSA |
| --- | --- | --- |
| Quels thèmes se forment | Non affecté | Affecté |
| Comment les thèmes sont décrits (vocabulaire caractéristique, χ², étiquettes) | Affecté | Affecté |
| Statistiques lexicales de l'Étape 04 | Affecté | Affecté |
| Réseaux de cooccurrence et NPMI | Affecté | Affecté |
| Carte sémantique et N-Simi (vecteurs des termes) | Affecté | Affecté |

Avec SBERT ou Qwen3-Embedding, le regroupement part du texte du document après le nettoyage de l'Étape 02, sans le prétraitement de cette étape. Avec Doc2Vec ou LSA, la représentation sémantique est apprise sur le texte traité et utilise la représentation lexicale des documents, ce qui intervient dans la formation des thèmes par le regroupement de l'Étape 06.

## Contrôles

Les contrôles s'organisent en quatre sections : **Normalisation de la graphie** (casse et diacritiques), **Normalisation lexicale** (lemmatisation, racinisation et dictionnaire personnalisé), **Filtres du vocabulaire** (mots vides et nombres) et **Taille du vocabulaire**. Les n-grammes, les documents valides et les paramètres du TF-IDF se trouvent dans les paramètres avancés.

| Opération | Ce qu'elle fait |
| --- | --- |
| Nombres | Retire les nombres isolés (`2024`, `1er`). Les chiffres accolés à des lettres restent dans le terme (`covid19`). Activée par défaut. |
| Retrait des diacritiques | 'café' → 'cafe'. Désactivé par défaut. |
| Lemmatisation | Ramène à la forme canonique du dictionnaire : 'courant' → 'courir'. Activée par défaut. |
| Racinisation | Coupe les suffixes selon des règles fixes : 'courant' → 'cour'. |
| Mots vides | Retire les mots des listes de la langue et de la liste personnalisée à filtrer, sauf les mots à conserver. |

L'aperçu montre un extrait du corpus avant et après le traitement, sans exécuter l'étape : les mots écartés apparaissent barrés et les mots normalisés, soulignés, avec le motif dans l'infobulle.

Dans un corpus multilingue, mots vides, lemmatiseur et segmenteur suivent la langue de chaque texte.

## Ordre des opérations

| # | Opération |
| --- | --- |
| 1 | Nettoyage et segmentation ([Étape 02](02-unidade-de-analise.md)) |
| 2 | Remplacement de la ponctuation par une espace et retrait des nombres isolés |
| 3 | Mise en minuscules |
| 4 | Normalisation lexicale |
| 5 | Retrait des mots vides |
| 6 | Racinisation |
| 7 | Retrait des diacritiques |

Conséquences de l'ordre :

- Le retrait des mots vides agit sur le terme normalisé : un mot de la liste retire tout le groupe de formes ayant le même lemme ('venir' retire 'vient', 'venu', 'venant').
- Dans la liste personnalisée à filtrer, un lemme retire le groupe entier ('école' retire 'écoles') ; une forme originale ne retire qu'elle-même.
- Les mots à conserver sont littéraux : conserver 'être' ne ramène ni 'est' ni 'fut'.
- Les corrections du dictionnaire personnalisé définissent le terme final et ne sont pas racinisées.

Les listes personnalisées peuvent être importées et téléchargées en `.txt` (un mot par ligne) ou `.csv` (première colonne).

Dans un corpus multilingue, la séquence est appliquée par langue, et les résultats forment un vocabulaire unique. Quand une même forme reçoit des termes différents dans des langues différentes, l'étape montre le conflit ; par défaut, le terme final est la forme originale trouvée dans le texte.

## Ce qu'est un terme

Un terme est une séquence d'un ou plusieurs caractères de mot (lettres et chiffres). Les mots avec les symboles `*`, `#`, `@` ou `&` entre des lettres (`pol#tique`, `tod@s`) forment un seul terme, tels qu'ils ont été écrits. Les autres signes, comme `$`, `%`, le trait d'union, l'apostrophe, la barre oblique et le point, séparent les mots. Les adresses e-mail ne forment pas de termes. Avec les emojis considérés comme contenu ([Étape 02](02-unidade-de-analise.md)), chaque emoji est un terme.

## Sources des mots vides

| Source | Langues | Ce que c'est |
| --- | --- | --- |
| IATexto | 28 | Classes grammaticales fermées (pronoms, déterminants, prépositions, conjonctions, auxiliaires et numéraux en toutes lettres), extraites des treebanks Universal Dependencies (de Marneffe et al., 2021). Par défaut. |
| IRaMuTeQ | 13 | Formes traitées comme supplémentaires par IRaMuTeQ. |
| stopwords-iso | 58 | Collection stopwords-iso, qui réunit des listes de diverses sources publiées, avec des mots fonctionnels et aussi des mots de contenu. |
| spaCy | 71 | Listes de la bibliothèque spaCy. |

Avec plus d'une source cochée, les listes sont réunies. Les sources sans liste pour la langue sont désactivées.

Une forme entre dans la liste IATexto lorsqu'elle est employée comme classe fermée dans au moins 90 % des occurrences dans les treebanks de la langue. Les adverbes ne sont pas inclus.

## Sources de la lemmatisation

| Source | Langues | Ce que c'est |
| --- | --- | --- |
| IRaMuTeQ | 11 | Dictionnaires d'IRaMuTeQ 0.8a7, sans modification. Par défaut. |
| simplemma | 50 | Paquet simplemma. |

On choisit une seule source, sans combinaison ni substitution automatique. Dans les langues sans lemmatiseur, la racinisation (Snowball) peut être disponible.

### Dictionnaire personnalisé

Le dictionnaire personnalisé se superpose à la source choisie, par langue : chaque paire fixe le terme final d'une forme, qui n'est pas modifié par la racinisation. Deux destinations ont leur propre bouton :

- **ne pas réduire** : garde la forme comme terme propre, hors du groupe où la source de la normalisation lexicale l'a placée ;
- **écarter** (`∅`) : retire la forme dans cette langue.

Les corrections peuvent être saisies ou importées en CSV/TSV (colonnes `forma` et `lema`) ou JSON (`{"forma": "lema"}`). La normalisation applique une seule étape du dictionnaire : une forme intermédiaire qui reste dans le vocabulaire a besoin de sa propre correction.

## Taille du vocabulaire

| Paramètre | Ce qu'il fait |
| --- | --- |
| Fréquence minimale (`min_df`) | Écarte les termes présents dans moins de documents que la valeur définie. Par défaut 3. |
| Fréquence maximale (`max_df`) | Écarte les termes présents dans plus que la proportion définie de documents. Par défaut 1,00 (sans coupure). |
| Taille maximale du vocabulaire (`max_features`) | Ne garde que les termes les plus fréquents jusqu'à la limite. Par défaut 10 000 ; zéro désactive la limite. |

## Paramètres avancés

| Paramètre | Ce qu'il fait |
| --- | --- |
| N-grammes | Plage de taille des termes, en mots voisins (1 à 5). Par défaut 1 à 1. |
| TF-IDF | Paramètres de scikit-learn. Par défaut : normalisation L2, `use_idf` et `smooth_idf` activés, `sublinear_tf` désactivé. |
| Seulement les documents avec un vocabulaire valide | Exclut les documents sans aucun terme ([Étape 04](04-estatisticas-lexicais.md)). Ne peut être désactivé qu'avec SBERT ou Qwen3-Embedding. |

Les n-grammes sont identifiés dans le texte traité, après le retrait des mots vides et la normalisation lexicale. Les métriques de cohérence ne considèrent que les unigrammes, de sorte que les n-grammes de la liste d'un thème restent hors de la mesure, et l'application avertit quand cela se produit. Dans les réseaux, les n-grammes ne se relient pas aux mots qui les composent.

## Références

de Marneffe, M.-C., Manning, C. D., Nivre, J., & Zeman, D. (2021). Universal
Dependencies. *Computational Linguistics*, 47(2), 255-308.
https://doi.org/10.1162/coli_a_00402
