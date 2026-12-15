---
label: "07 · Raffinement"
kicker: "Étape 07"
keywords: "fusion fusionner thèmes non classés outliers réduire classer réaffecter étiquettes renommer exclure exclusion dendrogramme avant la fusion coupure sélection masques masque de variables masque de vocabulaire historique annuler restaurer seuil cosinus chd arbre"
---
Ajuste la solution de thèmes dans quatre onglets : [Thèmes](07-refinamento/01-topicos.md), [Fusion](07-refinamento/02-fusao.md) et [Non classés](07-refinamento/03-nao-classificados.md), qui modifient le modèle, et [Masques](07-refinamento/04-mascaras.md), qui ne modifie que les étiquettes affichées.

| Opération | Ce qu'elle fait | Réversible ? |
| --- | --- | --- |
| Étiquettes | Renomme des thèmes dans toutes les visualisations et dans le rapport. | Oui |
| Exclusion | Retire des thèmes du modèle et leurs documents restent non classés. | Oui, tant qu'aucune fusion ou réduction des non classés ne vient après. |
| Fusion | Réunit des thèmes par le dendrogramme ou par sélection. | Oui. Annuler la fusion annule aussi les opérations ultérieures. |
| Réduction des non classés | Attribue chaque document non classé au thème dont le centroïde est le plus proche, si le cosinus satisfait le seuil défini. | Oui, tant qu'aucune fusion ou exclusion ne vient après. Ne s'applique pas à la CHD. |

> La fusion et la réduction des non classés s'appliquent une fois par modélisation.

## Historique des opérations

L'ordre des opérations modifie le résultat. Par exemple, les documents classés avant la fusion sont inclus dans les thèmes fusionnés. Le panneau de droite liste les opérations appliquées, dans l'ordre où elles ont eu lieu. Les modifications pas encore appliquées sont conservées en changeant d'onglet. Quand une opération renumérote les thèmes, les modifications faites sous l'ancienne numérotation sont écartées, avec un avertissement, parce qu'elles se rapporteraient à d'autres thèmes.
