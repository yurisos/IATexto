---
label: "Non classés"
kicker: "Étape 07 · Raffinement"
keywords: "non classés"
---

L'onglet **Non classés** permet de classer dans les thèmes du modèle en vigueur les documents que la modélisation a laissés sans thème. Le lien **restaurer** annule cette réduction tant qu'il n'y a pas de fusion ou d'exclusion ultérieure. La réduction des non classés ne s'applique pas à la CHD.

## Réduire les non classés

Chaque document non classé est attribué au thème dont le centroïde est le plus proche, si le cosinus entre eux est supérieur ou égal au **seuil**. Le seuil va de 0 à 1 et est le même pour tous les thèmes. Le cosinus va de −1 à 1, et 0 indique une proximité neutre (voir [Similarité sémantique](../06-modelagem-de-topicos.md)).

L'histogramme montre le cosinus entre chaque document et le thème le plus proche et peut être ajusté : cliquer ou glisser sur le graphique déplace le seuil. Les barres à droite de la ligne correspondent aux documents qui seront classés ; les cosinus négatifs restent dans la première barre et ne peuvent pas être classés. L'étiquette de la ligne indique le seuil (`cos ≥ 0,30`) et le pourcentage des documents classés qui sont moins proches de leur propre thème que cette valeur. Le seuil commence au 20e percentile de ces cosinus. L'icône de téléchargement, à côté du titre, exporte l'image et la similarité de chaque document (voir [Exportation](../08-resultados/12-exportacao.md)).

Le document classé entre dans le centroïde et le vocabulaire du thème qui le reçoit. Sur la carte sémantique, qui résulte d'une autre projection, il peut apparaître éloigné des autres documents du thème.

Tant que la réduction peut être annulée, l'onglet montre le seuil appliqué, le total de documents classés et combien chaque thème en a reçu. Après une fusion ou une exclusion, les thèmes sont renumérotés et seul le compte des non classés demeure.
