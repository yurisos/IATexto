# Historique des versions

Ce qui change à chaque version d’IATexto, pour les personnes qui utilisent
l’application. La plus récente vient en premier. Le format suit
[Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

## Comment lire

Chaque version n’indique que les sections qui s’appliquent :

| Section | Contenu |
| --- | --- |
| **Changements dans les résultats** | Calculs qui ont changé et à quelle étape. Exécuter de nouveau l’étape peut donner un résultat différent ; un résultat déjà calculé ne change pas de lui-même. |
| **Projets** | À quoi s’attendre à l’ouverture de projets de versions précédentes. |
| **Nouveautés** | Fonctionnalités ajoutées. |
| **Modifié** | Fonctionnalités qui agissent autrement, sans effet sur les résultats. |
| **Corrigé** | Erreurs corrigées. Celles qui touchaient les résultats figurent dans « Changements dans les résultats ». |
| **Supprimé** | Fonctionnalités retirées. |
| **Sécurité** | Corrections de sécurité et de confidentialité. |

Le numéro suit la [gestion sémantique de version](https://semver.org/lang/fr/),
lue du point de vue des projets enregistrés. Dans `1.2.3` :

- le **troisième** numéro change lorsqu’il n’y a que des corrections ;
- le **deuxième**, lorsqu’il y a de nouvelles fonctionnalités, et les projets
  précédents continuent de s’ouvrir ;
- le **premier**, lorsqu’un projet précédent ne peut pas être ouvert tel quel.

Les projets créés à partir de la première version publique, y compris dans les
versions `beta` qui précèdent la 1.0.0, s’ouvrent dans toutes les versions
suivantes jusqu’à la 2.0.0.

Lorsque vous citez IATexto, indiquez la version utilisée pour l’analyse : elle
figure sous **Paramètres › Comment citer** et dans le rapport méthodologique.

## [1.0.0-beta.1] - 2026-12-15

Première version publique d’IATexto.

### Projets

- Les projets créés dans cette version s’ouvrent dans la 1.0.0 et dans les
  versions suivantes jusqu’à la 2.0.0.

### Nouveautés

- **Base de données.** Importation de feuilles de calcul (`.xlsx`), CSV, JSON,
  Word (`.docx`) et de textes au format Alceste/IRaMuTeQ. Une ou plusieurs
  colonnes de texte et des variables avec des rôles propres (catégorielle,
  descriptive, temporelle, linguistique, thème).
- **Préparation et prétraitement.** Nettoyage du texte, segmentation par
  paragraphes ou par fenêtre de phrases, lemmatisation, racinisation, listes de
  mots vides par langue et corpus multilingue.
- **Statistiques lexicales.** Vocabulaire conservé et retiré, avec les
  fréquences et les matrices document × terme.
- **Représentation sémantique.** SBERT, Qwen3-Embedding, Doc2Vec et LSA,
  exécutés sur votre propre ordinateur, avec un aperçu de la carte sémantique.
- **Modélisation thématique.** Regroupement par HDBSCAN, par la Classification
  Hiérarchique Descendante (méthode Reinert) ou par une variable de la base de
  données. Évaluation de la cohérence et de la diversité.
- **Raffinement.** Fusion, exclusion et renommage de thèmes, réduction des
  documents non classés et masques d’étiquettes. Les opérations peuvent être
  annulées, avec les réserves décrites dans la documentation.
- **Résultats.** Réseau de thèmes, dendrogramme, carte sémantique, Analyse des
  Correspondances, série temporelle, réseaux et nuages de mots, associations par
  χ² et lecture détaillée du corpus.
- **Exportation.** Rapport méthodologique, visualiseur interactif qui s’ouvre
  sans l’application, tableaux en `.xlsx` et `.csv`, réseaux en `.graphml`,
  images et corpus au format Alceste/IRaMuTeQ.
- **Application.** Interface, rapport méthodologique et documentation en
  portugais, anglais, espagnol et français, exportation et importation de
  projets, utilisation facultative d’une carte graphique et mise à jour depuis
  l’application elle-même.

### Limites connues

- L’application n’a pas de signature numérique : à la première ouverture, le
  système peut demander une confirmation.
- Les traductions en anglais, espagnol et français ont été réalisées avec l’IA
  et n’ont pas été relues.

[1.0.0-beta.1]: https://github.com/yurisos/IATexto/releases/tag/v1.0.0-beta.1
