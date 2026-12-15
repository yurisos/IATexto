---
label: "IATexto"
kicker: "Commencer"
keywords: "vue d'ensemble iatexto flux étapes assistant rail exécuter avancer revenir obsolète exécution interrompre bloqué en cours traitement local version"
---

**IATexto** est un système intégré d'analyse de données textuelles qui combine lexicométrie et apprentissage automatique. L'outil facilite l'identification de thèmes et de motifs de relation entre les contenus et le vocabulaire d'un ensemble de textes. Sans recours à l'IA générative à aucune étape de l'analyse, les résultats offrent des indicateurs et des visualisations qui appuient des décisions contextualisées et des interprétations fondées sur les données.

Tout le traitement a lieu sur l'ordinateur où l'application est installée, sans envoi de données à des serveurs externes ([Confidentialité](13-privacidade.md)).

## Comment fonctionne le flux

La structure d'analyse d'IATexto suit 8 étapes intégrées. Les boutons des étapes, en haut, mènent à toute étape disponible. À droite se trouvent le bouton d'exécution (▸ à la première exécution, ↻ pour refaire) et la flèche pour avancer, et à gauche, la flèche pour revenir. Tant que l'étape n'a pas été exécutée, la flèche pour avancer est double (≫) et exécute l'étape avant d'avancer.

Modifier la configuration d'une étape marque d'un ⚠ les étapes obsolètes, sans effacer de résultats. L'exécution ne refait que ce qui dépend de la modification.

Pendant l'exécution, le bouton d'exécution devient ■ au survol de la souris et permet d'interrompre le traitement à un point sûr. La modélisation de l'Étape 06 ne peut pas toujours être interrompue.

| Étape | Ce qu'elle fait |
| --- | --- |
| [01 · Base de données](01-banco-de-dados.md) | Charge le fichier et définit le type de chaque variable : texte, catégorielle, descriptive, temporelle, linguistique ou thème. |
| [02 · Préparation du texte](02-unidade-de-analise.md) | Nettoie le texte, définit la langue et segmente le corpus en documents. |
| [03 · Prétraitement](03-pre-processamento.md) | Définit les termes du vocabulaire, les mots vides (stopwords) et la normalisation lexicale. |
| [04 · Statistiques lexicales](04-estatisticas-lexicais.md) | Présente des indicateurs quantitatifs sur le vocabulaire issu du prétraitement et permet d'ajuster les listes de mots vides. |
| [05 · Représentation sémantique](05-representacao-semantica.md) | Calcule des représentations numériques en vecteurs denses qui encodent des propriétés sémantiques des documents et des termes du vocabulaire. |
| [06 · Modélisation thématique](06-modelagem-de-topicos.md) | Regroupe les documents en thèmes et extrait le vocabulaire caractéristique de chaque thème. |
| [07 · Raffinement](07-refinamento.md) | Fusionne, exclut ou renomme des thèmes et classe les non classés par similarité sémantique. |
| [08 · Résultats](08-resultados.md) | Réunit des résultats détaillés et des visualisations du modèle final et exporte des rapports et des fichiers complémentaires. |

Cette documentation correspond à IATexto **1.0.0-beta.1**.
