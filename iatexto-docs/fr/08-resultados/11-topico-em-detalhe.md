---
label: "Thème en détail"
kicker: "Étape 08 · Résultats"
keywords: "profil du thème vocabulaire variables associées f/F n/N n% n-tf-idf n-simi χ² significativité union des trois listes double-clic documents caractéristiques textes représentatifs marquage en ligne marquer mettre en évidence convergence gras italique souligné score de représentativité normalisation pivotée tri vocabulaire associé pastilles panneau de terme catégorie spécificités ligne des variables réseau de mots du thème npmi local jaccard cooccurrence sémantique documents du thème top-n configuration partagée nuage de mots wordcloud taille n-tf-idf couleur convergence svg vectoriel télécharger graine fixe"
---

Dans le rail des thèmes, cliquer sur un thème ouvre ses onglets. **Profil** et **Documents** (titre Documents caractéristiques) sont ouverts au départ, et Réseau de mots et Nuage de mots s'ouvrent par le **+**, comme les onglets de la vue d'ensemble (voir [Onglets](../08-resultados.md#onglets)). Documents reste toujours en dernier. Les onglets ouverts sont les mêmes pour tous les thèmes, de sorte que changer de thème garde l'onglet.

## Profil

L'onglet **Profil** montre ce qui caractérise le thème, en trois boutons à côté du titre, **Vocabulaire**, **Variables associées** et **Sous-représentés**. Le deuxième bouton n'apparaît que lorsque le thème a une variable associée, et le troisième, lorsqu'il a un terme ou une variable sous-représenté. Le nom suit IRaMuTeQ, qui appelle profil d'une classe les deux premières listes.

### Vocabulaire

Les termes caractéristiques du thème, avec f/F, n/N, N-TF-IDF, N-Simi, χ² et significativité, initialement triés selon le N-TF-IDF. Le tableau est l'**union** des trois listes de l'[Étape 06](../06-modelagem-de-topicos.md), et le terme inclus par un critère apparaît même sans valeur dans les autres. C'est pourquoi le nombre de lignes peut différer de « Termes par thème » de l'Étape 06. Cliquer sur un terme ouvre les textes du thème qui le contiennent.

### Variables associées

Les variables que le χ² indique comme surreprésentées dans le thème, avec n, N, n%, χ² et significativité. La variable apparaît comme dans l'onglet Associations, au format `*variable: valeur` ou seulement `*variable` pour la variable booléenne. Cliquer sur une ligne ouvre les textes du thème ayant cette variable. Les variables n'ont ni fréquence (f/F), ni N-TF-IDF, ni N-Simi, car ce sont des attributs du document et elles apparaissent une fois par document.

### Sous-représentés

Les termes et les variables de χ² **négatif et significatif** dans le thème, dans un seul tableau avec terme ou variable, n, N, n%, **attendu**, χ² et significativité. La variable apparaît en gras et avec le `*` de l'onglet Associations, et trier selon la première colonne sépare les variables des termes. Quand il y a les deux types, les boutons **Tous · Termes · Variables**, à côté de la recherche, ne montrent qu'un groupe, et le tri et la recherche s'appliquent à l'intérieur de celui-ci. Le téléchargement inclut le tableau entier, dans l'ordre de l'écran. En changeant de thème, chaque tableau garde son tri, et celui-ci garde aussi le groupe.

L'attendu est le n qu'aurait le thème sans association, calculé comme le N de l'élément multiplié par la proportion du thème parmi les documents classés. Il n'y a pas de seuil de n, de sorte qu'un terme fréquent qui n'apparaît jamais dans le thème (n = 0) est la sous-représentation la plus forte. Le tableau commence par le χ² le plus négatif. Cliquer sur une ligne ouvre le même panneau que la cellule du thème dans l'onglet Associations et, avec n = 0, l'onglet du thème est vide et l'onglet Corpus entier montre où l'élément apparaît.

### Règles communes

Les trois tableaux ont une recherche, un tri par n'importe quelle colonne, un en-tête fixe et une icône de téléchargement. Vocabulaire et Variables associées suivent la même règle, avec **association positive, significative et présente dans au moins 2 documents du thème** (voir [Associations (χ²)](08-associacoes.md)). Les associations non significatives n'apparaissent que dans l'onglet Associations (χ²). F et N comptent les documents classés, aussi bien pour les termes que pour les variables.

## Documents caractéristiques

L'onglet liste les documents du thème, du plus au moins représentatif, avec le vocabulaire caractéristique marqué dans le texte. L'onglet et les panneaux de textes ouverts par les réseaux, les graphiques et les tableaux utilisent le même écran, avec la même recherche, la même pagination et le même marquage. Le ⚙ de l'onglet définit le nombre de documents affichés, qui est le même que celui du paquet de résultats (voir [Exportation](12-exportacao.md)). L'icône de téléchargement, à côté du ⚙ et en haut du panneau du thème, exporte les documents de l'écran, avec la recherche, en HTML, Alceste/IRaMuTeQ, CSV ou JSON (voir [Ensembles de documents](12-exportacao.md#ensembles-de-documents)).

### Marquage

Deux contrôles restent fixes en haut de la liste :

| Contrôle | Ce qu'il fait |
| --- | --- |
| **Marquer** | Active et désactive chaque critère, avec sa marque typographique : **χ² en gras**, *similarité (N-Simi) en italique* et N-TF-IDF souligné. |
| **Mettre en évidence** | Colore le fond selon la **convergence**, avec un ton léger pour une marque et un ton fort pour trois. |

Un critère désactivé dans **Marquer** cesse aussi de compter pour la couleur de **Mettre en évidence**.

Dans les panneaux ouverts à partir d'un **terme** (textes contenant le terme ou textes d'un lien), le terme recherché reçoit un contour dans la couleur du thème quand Mettre en évidence est activé, en pointillé dans les liens où l'autre terme n'est pas proche. Avec Mettre en évidence désactivé, le terme recherché reçoit un fond.

Le choix est unique par projet, s'applique à l'onglet et aux panneaux et est conservé d'une session à l'autre.

**Ligne des variables.** Chaque texte montre les valeurs de variable du document, et celles que le χ² a associées au thème apparaissent en gras. Seule la surreprésentation est marquée.

### Vocabulaire associé dans les panneaux

Les panneaux de terme et de variable montrent dans chaque onglet le **Vocabulaire associé**, avec le bouton, la bande de termes et le filtre décrits dans [Série temporelle](05-serie-temporal.md). La liste réunit les termes surreprésentés dans les documents contenant le terme ou la variable consultés, par comparaison avec les autres documents de l'onglet. Dans un onglet de thème, la comparaison se fait avec les autres documents du thème et, dans l'onglet Corpus entier, avec le reste du corpus, y compris les non classés. Pour une variable, ce dernier cas correspond à l'analyse des spécificités de la variable, indépendante du modèle. Le document sans valeur dans la variable est considéré comme n'ayant pas la valeur. Le test est le χ² 2×2, le terme devant être présent dans au moins 3 documents de la référence et 2 de l'ensemble. Dans le panneau de terme, le terme lui-même n'apparaît pas dans la liste. Cliquer sur un terme de la bande filtre les documents selon celui-ci, seulement dans l'onglet où il a été choisi. L'icône de téléchargement au bout de la bande exporte la liste entière, avec les sous-représentés (voir [Exportation](12-exportacao.md)). La bande n'existe pas dans le paquet de résultats.

### Ordre des documents

Tout document retenu reçoit un **score de représentativité** dans son thème, entre 0 et 1. C'est le même score dans toutes les consultations de textes (textes du thème, textes contenant un terme, textes d'un lien et textes d'une variable), de sorte que le terme consulté filtre les documents, mais ne modifie pas l'ordre.

Chaque critère (N-TF-IDF, N-Simi et χ²) produit son score en trois pas :

1. **Poids des termes.** Les termes caractéristiques reçoivent le poids attribué par le critère, c'est-à-dire le N-TF-IDF (déjà divisé par le plus grand du thème), le N-Simi (le cosinus avec le centroïde) ou le χ² divisé par le plus grand χ² du thème.
2. **Affinité du document.** Produit entre le vecteur TF-IDF du document et le vecteur des poids.
3. **Longueur.** La division utilise la **normalisation pivotée** (Singhal, Buckley & Mitra, 1996), avec une pente de 0,3, intermédiaire entre le cosinus, qui favorise le document court, et la somme brute, qui favorise le long.

Le résultat de chaque critère est divisé par la plus grande valeur du thème, et le score final est la **moyenne des trois**. Le score 1,000 n'est atteint que par le document le plus représentatif selon les trois critères à la fois. Les scores ne sont pas comparables entre thèmes, car la division par la plus grande valeur se fait à l'intérieur de chaque thème. Les trois colonnes par critère apparaissent à côté du score.

Le document non classé ne reçoit pas de score, et les onglets des non classés et du Corpus entier suivent l'ordre du corpus.

## Réseau de mots

Le réseau de mots du thème relie les termes des documents du thème, avec les mêmes métriques et le même formulaire que le [réseau de mots du corpus](06-rede-de-palavras.md), avec les différences suivantes.

- **Les unités de compte ne sont que les documents du thème.** Le NPMI et le Jaccard sont locaux, de sorte qu'un terme présent dans presque tout le thème reste proche de 0 avec tous les autres. Dans un lien entre termes rares, le N du lien montre sur combien de documents il s'appuie, et le compte minimal exclut ces termes.
- **Maximum de termes.** Par défaut 50, jusqu'à 500.
- **Le même réseau s'applique à tous les thèmes.** Changer de thème garde le réseau à l'écran, appliqué au nouveau thème.
- **Tous les nœuds ont la couleur du thème.**
- **Configuration partagée.** Les filtres du réseau peuvent être appliqués à tous les thèmes (voir [Réseaux : interaction et filtres](07-redes-interacao-e-filtros.md)).

Le paquet de résultats inclut les réseaux du thème pour chaque thème exporté.

## Nuage de mots

Le nuage réunit les termes des trois listes du thème. La taille de chaque terme est proportionnelle au **N-TF-IDF** dans le thème, pondéré par la rareté entre thèmes quand l'option est activée à l'[Étape 06](../06-modelagem-de-topicos.md), et non à la fréquence. Un terme de la liste χ² apparaît dans le nuage et n'est grand que s'il a aussi un N-TF-IDF élevé. La couleur indique la convergence entre les trois critères (N-TF-IDF, N-Simi et χ²). Le même critère s'applique au nuage du nœud du réseau de thèmes.

### Image et données

L'icône de téléchargement de l'en-tête, à côté du ⚙, exporte le nuage en PNG, tel qu'il est à l'écran, ou en SVG, avec chaque terme comme texte et la police intégrée, modifiable dans Inkscape ou Illustrator. La disposition des mots utilise une graine fixe, de sorte que le fichier reproduit le nuage de l'écran. Les données incluent tous les termes du thème, avec le N-TF-IDF, le nombre de critères qui concordent et l'indication que le terme a tenu ou non dans le nuage (voir [Exportation](12-exportacao.md)).

## Références

Singhal, A., Buckley, C., & Mitra, M. (1996). Pivoted document length
normalization. *Proceedings of the 19th Annual International ACM SIGIR
Conference on Research and Development in Information Retrieval* (pp. 21-29).
https://doi.org/10.1145/243199.243206
