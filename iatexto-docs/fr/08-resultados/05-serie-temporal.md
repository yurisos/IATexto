---
label: "Série temporelle"
kicker: "Étape 08 · Résultats"
keywords: "série temporelle dates mode catégoriel étiquettes regroupement automatique unité de calendrier intervalles de même durée intervalles avec le même nombre de documents format de date automatique jour d'abord mois d'abord JJ/MM MM/JJ documents sans date infobulle par point infobulle par période vocabulaire associé pastilles χ² période"
---

Montre la fréquence de chaque thème au fil du temps. L'axe utilise la variable marquée comme **temporelle** à l'[Étape 01](../01-banco-de-dados.md).

## Dates ou nombres

La série utilise la variable marquée comme **temporelle** à l'[Étape 01](../01-banco-de-dados.md). Avec le format **Ordinal (nombres en ordre croissant)**, les valeurs sont lues comme des nombres, comme des années ou des vagues de collecte, et la série suit l'ordre numérique. Dans les autres formats, les valeurs sont lues comme des dates.

Le format **Automatique** distingue `JJ/MM/AAAA` de `MM/JJ/AAAA`, en lisant la colonne dans les deux ordres et en adoptant celui qui reconnaît le plus de valeurs. En cas d'égalité, comme pour des dates ISO ou une colonne où chaque jour est inférieur ou égal à 12, l'ordre avec le mois d'abord l'emporte. Le sélecteur de format, dans la configuration de la série, définit un format explicite.

## Regroupement

- **Automatique** (par défaut) : regroupe par unité de calendrier, choisie selon l'intervalle couvert par les dates. Jusqu'à 2 mois, le regroupement est par jour, jusqu'à 1 an, par semaine, jusqu'à 5 ans, par mois, jusqu'à 20 ans, par trimestre et, au-delà, par année. Chaque période commence et finit à une frontière du calendrier, comme le mois entier ou la semaine du lundi au dimanche.
- **Intervalles de même durée** : divise la période couverte en *n* intervalles de même durée (de 1 à 200), avec des frontières qui ne coïncident pas avec le calendrier. La valeur 0 crée un point par date distincte. Les intervalles sans documents n'apparaissent pas.
- **Intervalles avec le même nombre de documents** : divise les documents en *n* intervalles aux nombres de documents proches (de 1 à 200). Là où les dates sont rares, l'intervalle couvre une longue période, et là où elles sont fréquentes, une période courte. Les points sont également espacés sur l'axe, et chacun porte l'étiquette de la première et de la dernière date qu'il contient. Les documents de même date restent toujours dans le même intervalle, et la série peut donc avoir moins d'intervalles que demandé, ce qui est indiqué au-dessus du graphique.

Le document sans date reconnaissable n'est exclu que de la série et reste dans son thème et dans les autres onglets. Quand des documents sont exclus de la série, le Journal du projet reçoit un avertissement avec leur nombre. La proportion à côté de chaque thème dans la légende se rapporte au corpus entier et peut donc être supérieure à la somme de la courbe, tandis que les fréquences relatives utilisent le total de chaque période.

## Infobulle

L'infobulle d'un point montre la période (l'intervalle de dates ou l'étiquette), le thème, le nombre de documents du thème dans la période, la proportion qu'ils représentent dans la période et dans le thème au long de la série, la variation par rapport à la période précédente et les termes **surreprésentés** et **sous-représentés** dans la période au sein du thème, avec la marque de significativité.

Le test est le χ² 2×2 du vocabulaire du thème, qui compare les documents du thème dans la période aux documents du thème hors de celle-ci. Les documents du thème sans date ou sans valeur sont comptés comme hors de la période. Tout le vocabulaire du thème est testé, avec les seuils du χ² de l'application. Le terme doit être dans au moins 3 documents du thème et, pour être considéré comme surreprésenté, dans au moins 2 documents de la période, tandis que le sous-représenté n'a pas de seuil dans la période. Seuls les résultats significatifs (p < 0,05) sont affichés. Un thème entièrement concentré dans une période n'a pas de base de comparaison, et l'infobulle ne présente donc pas de termes.

Les boutons **Infobulle par point** et **Infobulle par période**, à droite du titre, basculent vers une infobulle qui réunit tous les thèmes de la période sous le curseur, du plus grand au plus petit. Dans l'infobulle par période, chaque thème montre aussi la variation de la proportion par rapport à la période précédente, en points de pourcentage (`20,1 % (+2,2)`).

## Clic

Cliquer sur un point ouvre les documents du thème dans cette période dans le panneau des documents du thème, avec le même ordre par score, les mêmes marques et la même couleur par convergence des critères. Dans l'infobulle par période, le clic ouvre les documents de la ligne la plus proche du curseur.

À gauche de **Mettre en évidence**, le bouton **Vocabulaire associé · N** indique combien de termes ressortent dans la période et montre ou masque, en dessous, une bande avec ces termes, du plus grand au plus petit χ², dans la couleur du thème. Plus la couleur est forte, plus la significativité est grande (p < 0,05, 0,01 et 0,001). La bande occupe une ligne, et le `+N` à la fin indique combien de termes n'ont pas tenu et déploie la bande sur trois lignes avec défilement interne, tandis que « moins » revient à une ligne.

L'infobulle de chaque terme montre les astérisques et le rapport n/N, c'est-à-dire combien des documents du thème contenant le terme sont dans la période, à côté de la valeur attendue sans association. Cliquer sur un terme filtre les documents selon celui-ci, qui apparaît dans le texte avec la mise en évidence de terme recherché. Dans le paquet de résultats, il n'y a que l'infobulle.
