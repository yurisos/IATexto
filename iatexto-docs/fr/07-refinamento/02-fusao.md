---
label: "Fusion"
kicker: "Étape 07 · Raffinement"
keywords: "fusion"
---

L'onglet **Fusion** réunit des thèmes initiaux en catégories, par le dendrogramme ou par sélection manuelle (boutons **Dendrogramme** et **Sélection**, en haut de l'onglet). La fusion s'applique une fois par modélisation et **annuler la fusion** restaure le modèle précédent.

## Fusion par le dendrogramme

La distance de coupure et le nombre de thèmes définissent la même coupure. Cliquer ou glisser le curseur sur l'arbre déplace la coupure.

L'arbre réunit les thèmes par lien moyen (UPGMA) sur la distance 1 − cosinus entre les centroïdes. La hauteur de chaque jonction est 1 − la similarité moyenne entre les thèmes des deux côtés, de 0 (identiques) à 2 (opposés), 1 étant neutre. Les jonctions sous la coupure reçoivent la couleur qu'aura le thème fusionné à l'Étape 08.

Avec la CHD, l'arbre représente l'ordre des divisions hiérarchiques et le point de coupure défait la division la plus récente.

Si un masque contient des étiquettes de thème, la fusion les transfère vers la portée avant la fusion, après confirmation.

## Fusion par sélection

La liste des thèmes montre numéro, étiquette, trois termes et taille. Cliquer sur un thème l'inclut dans le groupe actif ou l'en retire, tandis que **+** crée un autre groupe. Chaque ligne indique aussi le voisin le plus proche dans le dendrogramme, qui peut être inclus d'un clic. Chaque groupe doit compter au moins deux thèmes et le champ de chaque groupe définit l'étiquette du thème fusionné. **Appliquer** fusionne tous les groupes d'un coup.

## Étiquettes avant et après la fusion

Les thèmes fusionnés reçoivent une nouvelle numérotation et une nouvelle étiquette. Après la fusion, cet onglet modifie les étiquettes du modèle initial, affichées dans le dendrogramme avant la fusion de l'Étape 08, et indique dans quel thème chaque thème initial a été inclus (`→ 4`).
