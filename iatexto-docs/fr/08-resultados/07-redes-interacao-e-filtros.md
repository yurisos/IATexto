---
label: "Réseaux : interaction et filtres"
kicker: "Étape 08 · Résultats"
keywords: "réseaux cartes corbeille percentiles coupe de base complémentaires arbre maximal kruskal ponts garder le réseau connexe composantes taille épaisseur communautés louvain leiden greedy modularity modularité résolution contraste des liens menus filtres paramètres exporter ajuster à l'écran figer les positions sélectionner ctrl maj ellipse carte infobulle rechercher nœud opacité proportionnelle coupe par score masquer les nœuds isolés poids minimal réorganiser configuration partagée nom des communautés positions mémorisées centralité degré force degré-force proximité intermédiarité vecteur propre brut échelonné"
---

Cette page décrit les règles communes aux trois réseaux, le [réseau de thèmes](01-rede-de-topicos.md), le [réseau de mots du corpus](06-rede-de-palavras.md) et le [réseau de mots du thème](11-topico-em-detalhe.md). Le visualiseur du paquet de résultats suit les mêmes règles d'interaction.

## Réseaux en boutons numérotés

Chaque réseau créé par le **+** devient un bouton numéroté à côté du titre.

- **Le numéro identifie le réseau** ; il ne change pas quand un autre réseau est supprimé et n'est pas réutilisé. Quand tous les réseaux de l'écran sont supprimés, la numérotation recommence à 1.
- **Le ⚙ configure le réseau à l'écran.**
- **La corbeille, après le +, supprime le réseau à l'écran**, après confirmation, avec la configuration, les positions, les noms de communauté, les filtres et le résultat enregistré. Le réseau à gauche devient le réseau à l'écran.
- **Jusqu'à 8 réseaux** par écran. À la limite, le + est désactivé.
- **Les trois derniers réseaux visualisés restent ouverts** et le passage de l'un à l'autre est immédiat. Les autres reviennent avec les positions, le gel et le zoom où ils étaient restés.
- **Les réseaux sont conservés après un nouveau modèle.** La liste demeure et chaque réseau est recalculé la première fois qu'il est ouvert.

## Construction du graphe

**Percentiles.** Seules les paires de poids **positif** (similarité, cooccurrence, NPMI ou Jaccard supérieur à 0) peuvent former des liens. Parmi elles, la **coupe de base** (par défaut 0) définit les paires incluses dans le graphe, et les **complémentaires** (par défaut 80) réintroduisent, après l'arbre maximal, les 20 % de paires les plus fortes. Avec l'arbre maximal activé, l'arbre dessiné est le même avec toute coupe de base qui garde le graphe connexe, mais la coupe modifie les centralités mesurées sur le graphe de la coupe. Avec l'arbre désactivé, la coupe de base contrôle la densité du réseau.

**Arbre maximal.** L'arbre couvrant de poids maximal est calculé par l'algorithme de Kruskal (1956). Avec des poids distincts, il est unique et, en cas d'égalité, l'algorithme tranche selon l'ordre des liens dans le graphe, de façon déterministe.

**Garder le réseau connexe.** Comme seules les paires positives forment des liens, le réseau peut rester divisé en composantes même avec le percentile à 0. L'option est décochée par défaut, et l'en-tête indique « N composantes ». Une fois cochée, elle relie chaque paire de composantes par le lien le plus fort entre elles, cherché hors de la coupe (les **ponts**), et l'en-tête indique alors « N ponts ». Exactement autant de ponts que le nombre de composantes moins un sont inclus, avec ou sans arbre maximal. Avec la coupe à 0, tout pont est négatif. Le pont a la couleur et l'épaisseur des autres liens du même type, et seul le pont négatif se distingue, en long pointillé. Les ponts ne modifient ni la coupe, ni l'arbre, ni les complémentaires. Dans les mesures sur le réseau dessiné, qui sont la valeur par défaut, le pont positif est pris en compte comme tout lien dessiné, et le négatif ne l'est jamais. Dans la cooccurrence, le NPMI et le Jaccard, seule une paire qui cooccurre au moins une fois peut former un pont, de sorte qu'un groupe sans cooccurrence avec les autres reste séparé et l'en-tête montre les deux nombres (« 1 pont · 2 composantes »). Dans le réseau sémantique, un terme sans vecteur ne reçoit pas de pont.

**Taille et épaisseur.** Les nœuds et les liens sont mis à l'échelle **par type** (thème, terme et variable, et thème↔thème, thème↔terme et thème↔variable) selon la fraction de la plus grande valeur du type, avec taille = minimum + fraction × (maximum − minimum). Avec un minimum égal au maximum, tous sont égaux. Pour le point et le cercle, le rayon est linéaire dans la fraction, et le nuage du thème suit la racine carrée. Le pont négatif utilise la même échelle selon la valeur absolue, avec un plancher pour le pointillé.

**Contraste des liens** (0 à 1) ne modifie que le dessin. Les liens dans la couleur d'un thème ou d'une communauté sont éclaircis vers le blanc dans la proportion 1 − contraste, et à 1 le lien a la couleur pure. Par défaut, le contraste est automatique et suit la densité du réseau dessiné. Il est de 0,85 pour un réseau de degré moyen jusqu'à 2, comme l'arbre maximal, et diminue de 0,12 chaque fois que le degré moyen double, jusqu'au minimum de 0,45. La largeur des liens est aussi automatique, proportionnelle à la taille typique des nœuds et plus fine dans les réseaux plus denses. Une valeur saisie remplace l'automatique, et **réinitialiser** le rétablit. Les gris fixes (thème–thème, thème–variable et les liens du réseau du corpus sans communautés) s'éclaircissent sous la valeur par défaut et s'assombrissent au-dessus, jusqu'à la moitié de la luminosité à 1.

## Communautés

Les trois réseaux utilisent les mêmes méthodes sur le graphe pondéré (dans le réseau de thèmes, selon la similarité brute), avec la même graine aléatoire (42) :

| Méthode | Comment elle regroupe |
| --- | --- |
| Louvain (par défaut) | Maximise la modularité en deux phases répétées, qui déplacent chaque nœud vers la communauté voisine qui l'augmente le plus et agrègent chaque communauté en un seul nœud (Blondel et al., 2008). |
| Leiden | Ajoute à Louvain une phase de raffinement qui garantit des communautés connexes (Traag, Waltman & van Eck, 2019). |
| Greedy Modularity | Fusion agglomérative qui part d'un nœud par communauté et réunit, à chaque pas, la paire qui augmente le plus la modularité (Clauset, Newman & Moore, 2004). Elle est déterministe. |

La modularité compare le poids des liens internes de chaque communauté à celui attendu dans un graphe aléatoire ayant la même distribution de forces. La **résolution** γ (de 0,1 à 5, par défaut 1) pondère cette valeur attendue. Au-dessus de 1, la partition favorise des communautés plus petites et plus nombreuses et, en dessous de 1, des communautés plus grandes et moins nombreuses (Reichardt & Bornholdt, 2006).

L'en-tête du réseau montre la **modularité** Q de la partition (Newman & Girvan, 2004 ; Newman, 2006), toujours mesurée avec γ = 1, qui est la fraction du poids des liens à l'intérieur des communautés moins la fraction attendue dans un graphe aléatoire ayant les mêmes forces. Q est mesurée sur le graphe où les communautés ont été cherchées, qui réunit tous les liens positifs ou seulement le réseau dessiné, selon l'option.

## Menus

| Où | Menu | Ce qu'il contient |
| --- | --- | --- |
| Côté gauche | **Filtres** | Recherche et sélection de nœuds et restriction de ce qui est affiché, sans refaire le calcul. La corbeille à côté du titre rétablit les valeurs par défaut. |
| Côté droit | **Paramètres** | **Vue**, avec figer les positions et étiquettes sur les liens, et **Physique**, avec le mode de visualisation (ForceAtlas2, BarnesHut, Repulsion) et ses paramètres. |
| Coin ↙ | **Ajuster à l'écran** | Cadre le réseau entier. |

Les deux menus latéraux peuvent être ouverts en même temps et réduisent la zone du réseau. La largeur de chacun change en glissant sa bordure, et glisser au-delà du minimum ou double-cliquer sur la bordure ferme le menu. La largeur choisie vaut pour les trois réseaux. L'image et les données sont exportées par l'icône de téléchargement de l'en-tête, à côté du ⚙ (voir [Exportation](12-exportacao.md)).

Le **formulaire de configuration** (⚙ dans l'en-tête) définit le réseau et le recalcule, **Paramètres** définit comment il est dessiné et **Filtres** définit ce qui en est affiché.

**Figer les positions** arrête la simulation, et modifier n'importe quel paramètre de physique la relance. Le gel est enregistré avec le dessin du réseau.

## Sélection et clic

**Le clic simple sur un nœud ouvre le panneau des textes, et le double-clic ouvre la carte.** Aucun des deux ne modifie la sélection ni ne déplace la caméra. Le clic simple attend le délai du double-clic avant d'être appliqué, et l'infobulle du nœud se replie quand le panneau s'ouvre.

**Sélectionner un nœud met le réseau en évidence sur trois niveaux.** Le voisinage direct reste tel quel, le second voisinage devient plus clair et les autres nœuds deviennent transparents. Les nœuds restent où ils étaient, et la physique ne réarrange rien.

**La sélection utilise le Ctrl** (Cmd sur Mac). **Ctrl + clic** sur un nœud ajoute le nœud à la sélection ou l'en retire, sans ouvrir le panneau, et **Ctrl + glisser**, à partir de n'importe quel point, dessine une ellipse qui, au relâchement, ajoute à la sélection les nœuds dont le centre est à l'intérieur et cadre l'ensemble. **Maj + glisser** dessine la même ellipse, et le clic avec Maj n'a pas d'effet. La recherche sélectionne aussi des nœuds, par les cases de la liste, et chaque nœud sélectionné inclut son voisinage direct dans la mise en évidence.

Le curseur indique l'effet du Ctrl, avec une croix sur le fond, une flèche avec **+** sur un nœud hors de la sélection et une flèche avec **−** sur un nœud sélectionné. Les nœuds sélectionnés ont l'étiquette en gras et, pour le cercle et le nuage, un contour fin. Avec le Ctrl enfoncé, le nœud sous le curseur montre un **halo** dans sa forme, dans la couleur de mise en évidence s'il va être inclus et en gris s'il va être retiré, et, pendant que l'ellipse est dessinée, les nœuds qui seront inclus apparaissent avec le halo.

**Cliquer sur le fond** ou appuyer sur **Échap** défait l'interaction en deux temps. Le premier ferme la carte ouverte et, avec **Échap**, aussi les menus latéraux, que le clic sur le fond garde ouverts. Le second défait la sélection et rétablit la vue précédente, à condition que la vue n'ait pas été modifiée entre-temps (molette, glissement ou ajuster à l'écran). Glisser ne compte pas comme un clic, même pour un glissement court.

**Infobulle et carte.** L'infobulle montre le type, l'étiquette, les comptes et la communauté du nœud (sous son nom actuel) et, pour le nœud de thème, le vocabulaire caractéristique et les variables associées. Les **centralités** n'apparaissent que dans la carte.

### Gestes de la souris

| Geste | Effet |
| --- | --- |
| Glisser avec le bouton gauche à partir du fond | Déplace la vue. |
| Glisser avec le bouton droit (ou celui du milieu), à n'importe quel endroit | Déplace la vue, aussi à partir d'un nœud, sans déplacer le nœud. |
| Glisser avec le bouton gauche sur un nœud | Déplace le nœud. |
| Clic sur un nœud | Ouvre le panneau des textes. |
| Double-clic sur un nœud | Ouvre la carte. |
| Ctrl + clic sur un nœud | Ajoute le nœud à la sélection ou l'en retire. |
| Ctrl (ou Maj) + glisser | **Sélection par zone**, avec une ellipse qui ajoute à la sélection les nœuds qu'elle contient. Une ellipse sans nœuds ne modifie rien, et **Échap** annule le geste. Les nœuds estompés par la mise en évidence ou par les filtres ne sont pas inclus. |
| Double-clic gauche sur le fond | Ajuste à l'écran ce qui est dessiné, comme l'icône ↙, ou cadre la mise en évidence quand il y a une sélection. |
| Double-clic droit sur le fond | Masque ou affiche tous les nœuds. |
| Molette | Zoom. |

L'ellipse est inscrite dans le rectangle du glissement, de sorte que le point de départ est un coin et qu'un nœud sur ce point reste en dehors. Elle suit le réseau si la zone change de taille ou si la molette applique un zoom pendant le geste.

## Filtres de visualisation

Le panneau de gauche restreint le réseau construit en deux sections, **Nœuds** et **Liens**. Aucun filtre ne modifie les données, et le désactiver rétablit le dessin entier. Tant qu'un filtre est activé, l'icône du panneau montre un point.

**Nœuds**

| Filtre | Ce qu'il fait |
| --- | --- |
| Rechercher | Trouve des nœuds par l'étiquette, sans distinguer accents ni majuscules. Chaque résultat a une case qui le met en évidence et, dans le réseau de thèmes, la ligne indique s'il s'agit d'un thème, d'un terme ou d'une variable. Les nœuds mis en évidence restent dans la liste, avec ou sans recherche. |
| Communautés | Active et désactive chaque communauté détectée et permet de la nommer. Les nœuds sans communauté ne sont pas masqués par ce filtre. |
| Opacité proportionnelle | L'opacité de chaque nœud et de ses liens suit alors la centralité. L'**intensité** définit le contraste. À 0, tous les nœuds sont opaques et, à 1, le moins central disparaît presque. |
| Coupe par score | Masque les nœuds sous la coupe dans la mesure choisie (0 à 1). |
| Masquer les nœuds isolés | Masque les nœuds qui restent isolés après les autres filtres. Activé par défaut. |

La mesure de centralité est choisie une fois et s'applique aux deux filtres qui l'utilisent. Le nœud sans cette mesure, comme les termes et les variables dans le réseau de thèmes, reçoit la moyenne des voisins qui l'ont.

**Nom des communautés.** Chaque communauté reçoit une étiquette automatique, formée par les numéros des thèmes qu'elle réunit, dans l'ordre (`1.2.6.8`), dans le réseau de thèmes, et par les trois premières lettres de chaque terme (`dro.fam.vio`) dans les réseaux de mots. Les termes sont ordonnés selon la **centralité** choisie dans le filtre, de la plus haute à la plus basse, et l'étiquette a au plus dix parties, avec des points de suspension quand il y en a plus. Cliquer sur le nom ouvre le champ de modification, et le nom saisi remplace l'automatique et est conservé par projet et par réseau. Le bouton à côté, ou effacer le champ, rétablit l'automatique. Le **numéro** reste à gauche et correspond à la colonne `communaute` des fichiers.

Le nom donné et l'état de communauté masquée s'appliquent à la communauté ayant **exactement les mêmes membres**, et non au numéro. Si le réseau est refait et que la communauté change seulement de numéro, le nom la suit, mais, si elle gagne ou perd un nœud, elle revient à l'étiquette automatique et est de nouveau affichée. Refaire la modélisation ou raffiner les thèmes (fusionner, exclure, réduire les non classés et annuler chaque opération) efface les noms et les communautés masquées de tous les réseaux, mais renommer des thèmes ne les efface pas.

**Liens**

| Filtre | Ce qu'il fait |
| --- | --- |
| Arbre · Complémentaires · Ponts | Une case par origine des liens entre nœuds du même type, c'est-à-dire l'arbre maximal, les complémentaires et les ponts (sans arbre, la case est « Liens »). Le lien masqué est considéré comme absent dans « Masquer les nœuds isolés ». |
| Poids minimal | Masque les liens les plus faibles, la coupe étant définie comme fraction du lien le plus fort du type (0,30 = 30 % de celui-ci). S'applique aussi aux ponts, selon le poids signé. |

Dans le réseau de thèmes, le poids minimal a **un contrôle par type de lien** (thème↔thème, thème↔terme et thème↔variable), car similarité et χ² ont des échelles différentes. Dans les réseaux de mots, il n'y a qu'un seul type.

Par défaut, le filtre **ne réorganise pas** le réseau, et les nœuds restants restent où ils étaient. L'option *Réorganiser le réseau* retire de la simulation les nœuds masqués, et la physique recompose le dessin avec les nœuds restants. Avec les positions figées, la réorganisation a lieu quand le réseau est dégelé.

**Configuration partagée.** Dans les réseaux de mots du thème, l'option en haut du panneau applique les filtres à l'écran à **tous les thèmes** du même réseau, c'est-à-dire mesure, opacité proportionnelle et intensité, coupe par score, poids minimal, origine des liens, nœuds isolés et réorganisation. Modifier l'un d'eux dans un thème les modifie tous. Les **communautés** restent en dehors, car la communauté 2 d'un thème n'a pas de rapport avec la communauté 2 d'un autre, de même que la **sélection** de nœuds. Le partage se fait par réseau, de sorte que le réseau « 2 · NPMI » ne partage ses filtres qu'avec lui-même dans les autres thèmes, et le poids minimal partagé est la même coupe relative, et non le même poids absolu. Décocher l'option rend à chaque réseau les filtres qu'il avait auparavant et garde sur le réseau à l'écran les filtres en usage.

## Positions mémorisées

En revenant à l'onglet ou en rouvrant le projet, le réseau réapparaît avec la disposition où il était resté. Avec la physique activée, les coordonnées servent de point de départ à la simulation et, avec les positions figées, le réseau revient exactement tel qu'il était. Chaque réseau conserve ses cinq derniers dessins, un par ensemble de nœuds, de sorte que modifier un paramètre du formulaire produit un autre réseau, avec un nouveau dessin, et revenir au paramètre précédent récupère le dessin de ce réseau.

La disposition est enregistrée dans le dossier du projet (dans `layouts/`), avec les noms des communautés et les réglages de physique de chaque réseau, et accompagne le projet quand il est dupliqué ou exporté comme paquet de projet.

## Centralité des nœuds

La carte d'un nœud présente six mesures, chacune en **brut | 0–1**. La valeur brute est comparable entre réseaux et entre configurations du même réseau, et l'échelonnée est la mesure divisée par la plus grande mesure du réseau. Une intermédiarité de 0 indique que le nœud n'est jamais sur un plus court chemin.

| Mesure | Définition | Interprétation |
| --- | --- | --- |
| Degré | fraction des autres nœuds auxquels le nœud est relié | à combien de nœuds le nœud est relié |
| Force | somme des poids des liens du nœud (Barrat et al., 2004) | avec quelle intensité le nœud est relié |
| Degré-force | combinaison du degré et de la force, avec le même poids pour les deux (Opsahl, Agneessens & Skvoretz, 2010) | les deux mesures combinées |
| Proximité | inverse de la distance moyenne aux autres nœuds | à quel point le nœud est proche du reste du réseau |
| Intermédiarité | fraction des plus courts chemins entre d'autres nœuds qui passent par le nœud, selon l'algorithme de Brandes (2001) | à quel point le nœud relie des parties du réseau |
| Vecteur propre | poids du nœud dans le vecteur propre principal de la matrice des poids | lien à des nœuds eux aussi centraux |

Le degré, la force et le degré-force utilisent le graphe des **similarités**, et la proximité et l'intermédiarité utilisent le graphe des **coûts**, avec coût = 1 / poids (Newman, 2001), de sorte qu'un lien fort correspond à un chemin court. Dans le réseau de thèmes, les mesures utilisent la similarité brute entre les thèmes. La proximité, l'intermédiarité et le vecteur propre sont calculés avec igraph (Csárdi & Nepusz, 2006), et le degré, la force et le degré-force, avec NetworkX (Hagberg, Schult & Swart, 2008).

**Graphe des mesures.** Par défaut, les mesures et les communautés décrivent le **réseau dessiné** (la coupe, l'arbre maximal, les complémentaires et les ponts positifs), avec l'option *Centralités et communautés sur le réseau dessiné*, dans le formulaire, activée. Avec l'option désactivée, elles décrivent **toutes les paires de similarité positive** (le graphe du percentile 0), et le percentile, l'arbre maximal, les complémentaires et les ponts modifient alors le dessin, mais pas les valeurs. Les similarités négatives ne sont jamais prises en compte, et la carte indique la base utilisée.

Dans un réseau divisé en composantes, la proximité est calculée à l'intérieur de la composante et multipliée par la fraction du réseau que le nœud atteint (Wasserman & Faust, 1994), l'intermédiarité ne considère que les chemins à l'intérieur de la composante et le vecteur propre se concentre sur la composante dominante. Le degré, la force et les communautés ne sont pas affectés.

## Références

Barrat, A., Barthélemy, M., Pastor-Satorras, R., & Vespignani, A. (2004). The
architecture of complex weighted networks. *Proceedings of the National
Academy of Sciences*, 101(11), 3747-3752.
https://doi.org/10.1073/pnas.0400087101

Blondel, V. D., Guillaume, J.-L., Lambiotte, R., & Lefebvre, E. (2008). Fast
unfolding of communities in large networks. *Journal of Statistical
Mechanics: Theory and Experiment*, 2008(10), P10008.
https://doi.org/10.1088/1742-5468/2008/10/P10008

Brandes, U. (2001). A faster algorithm for betweenness centrality. *Journal of
Mathematical Sociology*, 25(2), 163-177.
https://doi.org/10.1080/0022250X.2001.9990249

Clauset, A., Newman, M. E. J., & Moore, C. (2004). Finding community
structure in very large networks. *Physical Review E*, 70(6), 066111.
https://doi.org/10.1103/PhysRevE.70.066111

Csárdi, G., & Nepusz, T. (2006). The igraph software package for complex
network research. *InterJournal, Complex Systems*, 1695.

Hagberg, A. A., Schult, D. A., & Swart, P. J. (2008). Exploring network
structure, dynamics, and function using NetworkX. *Proceedings of the 7th
Python in Science Conference* (pp. 11-15).

Kruskal, J. B. (1956). On the shortest spanning subtree of a graph and the
traveling salesman problem. *Proceedings of the American Mathematical
Society*, 7(1), 48-50. https://doi.org/10.1090/S0002-9939-1956-0078686-7

Newman, M. E. J. (2001). Scientific collaboration networks. II. Shortest
paths, weighted networks, and centrality. *Physical Review E*, 64(1), 016132.
https://doi.org/10.1103/PhysRevE.64.016132

Newman, M. E. J. (2006). Modularity and community structure in networks.
*Proceedings of the National Academy of Sciences*, 103(23), 8577-8582.
https://doi.org/10.1073/pnas.0601602103

Newman, M. E. J., & Girvan, M. (2004). Finding and evaluating community
structure in networks. *Physical Review E*, 69(2), 026113.
https://doi.org/10.1103/PhysRevE.69.026113

Opsahl, T., Agneessens, F., & Skvoretz, J. (2010). Node centrality in weighted
networks: Generalizing degree and shortest paths. *Social Networks*, 32(3),
245-251. https://doi.org/10.1016/j.socnet.2010.03.006

Reichardt, J., & Bornholdt, S. (2006). Statistical mechanics of community
detection. *Physical Review E*, 74(1), 016110.
https://doi.org/10.1103/PhysRevE.74.016110

Traag, V. A., Waltman, L., & van Eck, N. J. (2019). From Louvain to Leiden:
Guaranteeing well-connected communities. *Scientific Reports*, 9, 5233.
https://doi.org/10.1038/s41598-019-41695-z

Wasserman, S., & Faust, K. (1994). *Social network analysis: Methods and
applications*. Cambridge University Press.
