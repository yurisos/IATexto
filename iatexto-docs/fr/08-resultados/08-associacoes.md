---
label: "Associations (χ²)"
kicker: "Étape 08 · Résultats"
keywords: "associations khi-deux chi2 χ² significativité p-valeur surreprésentation sous-représentation contingence tableau 2×2 corpus classé non classés seuils documents spécificité représentativité termes catégories variables"
---

L'onglet **Associations (χ²)** présente, dans un tableau paginé et avec recherche, toutes les associations testées entre thèmes et termes ou variables. Le même test définit le vocabulaire χ² de chaque thème, les variables associées, le marquage en gras dans les textes et les liens entre thème et terme et entre thème et variable dans le réseau de thèmes.

## Le test

Pour chaque paire thème × terme ou thème × variable, le χ² compare la fréquence **observée** dans un tableau de contingence 2×2 (documents du thème et des autres thèmes, avec et sans le terme) à la fréquence **attendue** si le terme se distribuait au hasard. Le signe indique le sens, avec des valeurs **positives** pour la surreprésentation dans le thème et **négatives** pour la sous-représentation. La significativité est marquée *** p < 0,001 · ** p < 0,01 · * p < 0,05.

Le χ² mesure la **spécificité**, c'est-à-dire à quel point la distribution du terme dans le thème s'écarte de celle attendue au hasard, et non le nombre de documents du thème où le terme apparaît.

**Base.** Le thème est comparé aux autres documents **classés**, et non au corpus entier. De même, dans IRaMuTeQ, la classe est comparée aux autres segments de texte retenus dans la classification. Les non classés restent hors du tableau de contingence et n'ont ni vocabulaire χ² ni variables associées. C'est pourquoi exclure un thème ou réduire les non classés à l'[Étape 07](../07-refinamento.md) modifie la base et les scores des thèmes restants.

**Seuils.**

- **Test.** Tout terme ou variable présent dans au moins **3 documents classés** est testé, et les autres n'apparaissent pas dans le tableau.
- **Vocabulaire χ² du thème.** Réunit les termes **surreprésentés**, significatifs et présents dans au moins **2 documents du thème lui-même**, du plus grand χ² au plus petit, jusqu'à la limite de **Termes par thème (χ²)** de l'[Étape 06](../06-modelagem-de-topicos.md).
- **Variables associées.** Suivent les mêmes règles, et la sous-représentation n'a pas de seuil dans le thème.

Les termes qui n'intègrent pas le vocabulaire χ² continuent d'être évalués par les deux autres critères et, s'ils sont pertinents selon le N-TF-IDF ou le N-Simi, apparaissent dans le Profil du thème sans valeur dans la colonne χ².

## Le tableau

Le tableau présente toutes les associations testées, positives et négatives, significatives ou non, sans la limite de termes par thème. Les valeurs significatives apparaissent en gras, en bleu foncé pour la surreprésentation et en rouge pour la sous-représentation, aussi bien dans les scores que dans la contingence, et les autres valeurs restent en noir. Les variables apparaissent en gras, pour qu'on les distingue des termes.

Cliquer sur une cellule ouvre les textes de ce thème contenant le terme ou la variable, avec le sens et la significativité du χ² en haut, et le panneau ne montre que ce thème et le Corpus entier. Cliquer sur le terme ouvre le Corpus entier.

Le tableau est exporté en tableur et en CSV dans le paquet de résultats (`chi2` et `contingence`, voir [Exportation](12-exportacao.md)).
