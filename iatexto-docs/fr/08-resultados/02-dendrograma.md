---
label: "Dendrogramme"
kicker: "Étape 08 · Résultats"
keywords: "dendrogramme arbre hiérarchique lien moyen upgma cosinus distance final avant la fusion chd similarité divisions χ²/T jonction termes de la jonction n-tf-idf"
---

Le dendrogramme montre la proximité hiérarchique entre les thèmes par le **lien moyen** (UPGMA) sur la distance 1 − cosinus entre les centroïdes (le cosinus centré décrit à l'[Étape 06](../06-modelagem-de-topicos.md)). Chaque jonction se situe à la hauteur de 1 − la similarité moyenne entre les thèmes des deux côtés, et l'infobulle du point de la jonction montre les deux valeurs.

## Final et avant la fusion

Deux boutons, au-dessus de l'arbre, choisissent l'arbre affiché : **Final** montre les thèmes du modèle actuel et **Avant la fusion**, activé seulement après une fusion à l'[Étape 07](../07-refinamento.md), montre la figure avec les données et les étiquettes du modèle initial. Dans la vue avant la fusion, les lignes sont grises et la barre de chaque thème reçoit la couleur du thème final qui a réuni ses documents.

Les mots de chaque jonction sont ceux de plus fort TF-IDF moyen dans les documents des thèmes regroupés, le même critère que le N-TF-IDF.

## Clic

Cliquer sur l'étiquette, la barre ou le point d'un thème ouvre ses documents. Dans la vue avant la fusion, le clic ouvre les documents du thème initial, marqués et ordonnés selon les mots de ce thème (le N-TF-IDF recalculé sur ses documents), chacun avec l'étiquette du thème où il se trouve actuellement. Le sous-titre indique les thèmes vers lesquels les documents sont allés. « Non classé » compte ceux qu'une exclusion postérieure à la fusion a retirés des thèmes.

## Arbre de la CHD

Quand les thèmes proviennent de la CHD, les boutons **CHD · Similarité** alternent l'arbre. Dans l'arbre de la CHD, chaque palier est une division, la première en haut, et le point de chacune montre le χ²/T entre les classes résultantes. Chaque χ²/T est calculé sur la sous-matrice de sa division, de sorte que les valeurs ne sont pas comparables comme des distances. Seules les divisions entre classes retenues apparaissent et, après une fusion qui ne réunit pas une branche entière, seul l'arbre de similarité reste disponible.
