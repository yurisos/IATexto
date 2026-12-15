---
label: "Réseau de thèmes"
kicker: "Étape 08 · Résultats"
keywords: "réseau de thèmes enrichi graphe thèmes termes catégories variables χ² similarité entre thèmes liens brut échelonné nuage dans le nœud contraste du nuage communautés cartes physique filtres couleur du terme"
---

Le réseau de thèmes réunit, dans un seul graphe, les thèmes, leurs termes caractéristiques et les variables associées à chacun. Les liens entre thèmes indiquent la similarité entre les centroïdes (le cosinus centré décrit à l'[Étape 06](../06-modelagem-de-topicos.md)), les liens entre thème et terme indiquent le N-TF-IDF, le N-Simi et le χ², et les liens entre thème et variable indiquent le χ² de l'association.

## Créer et configurer

Les réseaux de thèmes sont créés par le **+** à côté du titre et suivent les règles des boutons numérotés décrites dans [Réseaux : interaction et filtres](07-redes-interacao-e-filtros.md). Le bouton de chaque réseau ne montre que le numéro, et son infobulle résume la configuration. Chaque réseau a sa propre physique et ses propres filtres et n'est pas enregistré sur le disque ; à sa réouverture, il est donc recalculé avec les positions, le gel et le zoom en vigueur.

| Paramètre | Par défaut | Ce qu'il fait |
| --- | --- | --- |
| Termes par thème | 10 (0 à 50) | Nombre de termes de chaque thème inclus comme nœuds, choisis par la somme du N-TF-IDF, du N-Simi et du χ². |
| Variables par thème | 5 (0 à 50) | Nombre de variables associées incluses comme nœuds, avec « Variables » activé. Le choix des variables et des valeurs est le même que dans l'[Analyse des Correspondances](04-correspondencias.md). |
| Compte minimal | thèmes 5, termes 3, variables 3 | Nombre minimal de documents pour que le nœud soit inclus. |
| Percentiles | coupure de base 0, complémentaires 80 | Voir [Réseaux : interaction et filtres](07-redes-interacao-e-filtros.md). |
| Arbre maximal | activé | Réduit les liens entre thèmes à l'arbre couvrant maximal. |
| Liens complémentaires | désactivés | Réintroduisent, après l'arbre, les paires au-dessus du percentile. |
| Détection de communautés | désactivée | Regroupe les nœuds par les mêmes méthodes que les réseaux de mots. |
| Forme du nœud du thème | · | Sous forme de nuage, le nœud affiche de 5 à 30 termes (par défaut 10). |
| Contraste du nuage | 0,4 (0 à 1) | Poids du N-TF-IDF dans la taille des termes du nuage du nœud. À 0, la taille ne dépend pas du score, et le terme ne rapetisse que lorsque la place manque. À 1, la taille est proportionnelle au score. |

L'infobulle du nœud de thème présente le vocabulaire caractéristique et les **variables associées**, en blocs séparés. Cette liste inclut toutes les variables significatives au χ², pas seulement celles dessinées, puisque la limite de variables par thème ne restreint que les nœuds.

## Couleur du terme relié à plusieurs thèmes

Le terme relié à plus d'un thème reçoit la couleur du thème où il a le plus grand **N-TF-IDF brut**, c'est-à-dire le TF-IDF moyen dans les documents du thème, multiplié par l'IDF entre thèmes quand le modèle utilise cette pondération.

## Valeur des liens

| Lien | Valeur dans l'infobulle et dans la carte | Épaisseur |
| --- | --- | --- |
| Entre thèmes | Similarité entre les centroïdes (cosinus de −1 à 1, dont seules les valeurs positives forment des liens). | Similarité divisée par la plus grande de la coupure par percentile du réseau. Change avec le percentile, tandis que la similarité reste la même. |
| Thème et terme | Score, la moyenne des trois critères, chacun divisé par la plus grande valeur du thème. La carte liste les critères, et le N-Simi et le χ² apparaissent comme **brut \| échelonné**. | Score. |
| Thème et variable | χ² de l'association. La carte montre **brut \| échelonné**, où l'échelonné est le χ² divisé par le plus grand χ² de variable du thème. | χ² échelonné. |

Avec l'option **Étiquettes sur les liens**, la valeur apparaît aussi sur le dessin, sur les liens entre thèmes et entre thème et terme. Les liens entre thème et variable, en pointillés, ne reçoivent pas cette étiquette, et l'épaisseur indique la force relative.

Les centralités et les communautés utilisent la valeur brute, et l'arbre maximal est le même avec les deux. Les ponts de « Garder le réseau connexe » ne montrent que la valeur brute.

Dans les exportations, `poids` est le poids du dessin, et `poids_brut` et `poids_echelonne` sont la valeur originale et celle divisée par la plus grande, qui restent vides sur les liens entre thème et terme, dont le poids additionne les critères.

## Exportation

Le paquet de résultats inclut chaque réseau de thèmes dans un fichier et, pour les réseaux qui dessinent le thème sous forme de nuage, les nuages des nœuds (voir [Exportation](12-exportacao.md)).
