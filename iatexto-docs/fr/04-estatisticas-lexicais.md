---
label: "04 · Statistiques lexicales"
kicker: "Étape 04"
keywords: "vocabulaire fréquence contingence tf-idf moyen hapax formes originales vocabulaire retiré matrice document terme creuse documents exclus sans vocabulaire valide marquer mot vide conserver appliquer abandonner"
---

Présente le vocabulaire issu de l'[Étape 03](03-pre-processamento.md) dans des tableaux descriptifs, avec des statistiques de la distribution de chaque terme dans le corpus, calculées sur la représentation lexicale des documents (sac de mots). Présente aussi le vocabulaire retiré.

## Colonnes du tableau

| Métrique | Ce qu'elle mesure |
| --- | --- |
| Fréquence (F) | Occurrences du terme dans le corpus. |
| Contingence (N) | Documents où le terme apparaît. |
| TF-IDF moyen | Moyenne du TF-IDF du terme dans tous les documents du corpus, divisée par la plus grande moyenne du vocabulaire, de sorte que le terme de plus forte moyenne vaut 1. |
| Formes originales | Formes du texte réduites au terme, avec le compte d'occurrences de chacune. |

Le tableau est exporté dans le paquet de résultats de l'Étape 08.

## Documents sans vocabulaire

Les documents qui restent sans aucun terme après le prétraitement sont exclus de l'analyse et le résumé latéral en montre le nombre. Dans la base classée exportée, ces documents apparaissent avec le statut « Exclu (sans vocabulaire valide) ».

Avec SBERT ou Qwen3-Embedding, l'exclusion peut être désactivée dans les paramètres avancés de l'Étape 03, puisque ces documents sont représentés par le texte original et peuvent former un thème sans vocabulaire caractéristique.

## Ajuster les listes par les tableaux

Les tableaux du vocabulaire retenu et retiré modifient les listes de l'Étape 03 :

- **⊘**, dans le vocabulaire retenu, marque le terme comme mot vide, avec toutes ses formes associées ;
- **✓**, dans le vocabulaire retiré, marque la forme comme mot à conserver.

**Appliquer** enregistre les marquages dans les listes de l'Étape 03, qui devient obsolète jusqu'à la prochaine exécution ; **abandonner** annule les marquages.
