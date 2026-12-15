---
label: "02 · Préparation du texte"
kicker: "Étape 02"
keywords: "nettoyage liens urls hashtags citations mentions e-mail tiret bas emojis emoji comme contenu teinte de peau segmentation paragraphe fenêtre glissante phrases documents segments langue multilingue unité d'analyse chevauchement pas stride saut de ligne ajustement de taille minimum maximum cible fusionner couper exclure extraits exclus nombres symboles alceste iramuteq occurrences UCE segment de texte corpus présegmenté"
---

Définit la langue du corpus, ce qui est retiré au nettoyage et l'unité d'analyse (**document**), qui peut être le texte entier, chaque paragraphe ou des fenêtres de N phrases, selon la configuration. Chaque document garde le lien avec le texte d'origine et hérite de ses variables. Les décisions de cette étape affectent le vocabulaire et la représentation sémantique de l'[Étape 05](05-representacao-semantica.md).

## Nettoyage

| Contrôle | Ce qui est retiré |
| --- | --- |
| liens | adresses `http(s)://` et `www.` |
| #hashtags | le hashtag entier (`#` en début de mot, suivi de lettres) |
| @citations | profils (`@nom`) et adresses e-mail |
| tirets bas | `_` est remplacé par une espace |
| Emojis | retirés (par défaut) ou considérés comme contenu |

Le texte affiché reste l'original. Un texte ou une phrase qui reste vide après le nettoyage ne produit pas de document et entre dans la liste des extraits exclus.

Considérés comme contenu, les emojis sont traités comme des termes du vocabulaire. Les variations de teinte de peau d'un même emoji sont des occurrences du même terme, et les corrections de mots vides et de normalisation lexicale s'appliquent aussi à eux. Les modèles SBERT ne reconnaissent pas tous les emojis, et l'Étape 05 indique la proportion non reconnue.

## Document

| Saut de ligne | Fenêtre glissante | Document |
| --- | --- | --- |
| ignorer ou fin de phrase | désactivée | le texte entier |
| fin de paragraphe | désactivée | chaque paragraphe (ligne) |
| ignorer ou fin de phrase | activée | N phrases consécutives |
| fin de paragraphe | activée | N phrases consécutives, à l'intérieur de chaque paragraphe |

La fenêtre glissante est définie par la taille (phrases par document) et par le pas (phrases avancées à chaque document), et un pas inférieur à la taille produit un chevauchement. La phrase est reconnue par les règles de ponctuation de la langue, et chaque document hérite des variables du texte d'origine.

## Saut de ligne

Dans les paramètres avancés :

- **Ignorer** : le saut est traité comme une espace.
- **Fin de phrase** (par défaut) : chaque ligne termine une phrase et la fenêtre peut réunir des lignes voisines.
- **Fin de paragraphe** : aucune fenêtre ni fusion ne franchit la limite entre lignes.

## Ajustement de taille des phrases

Avec la fenêtre activée, chaque phrase est mesurée en occurrences de mots du texte nettoyé, sans compter les nombres et la ponctuation. Les valeurs par défaut sont minimum 3, cible 30 et maximum 60.

- **En dessous du minimum** : fusionner avec la phrase précédente (par défaut), exclure ou conserver.
- **Au-dessus du maximum** : couper près de la cible (par défaut), de préférence au point-virgule ou aux deux-points, puis à la virgule, exclure ou conserver.

La phrase longue exclue sert de frontière, de sorte que la fenêtre ne réunit pas ce qui vient avant et ce qui vient après elle. La phrase courte exclue est simplement retirée, sans interrompre la fenêtre. Les extraits sans lettres ni chiffres après le nettoyage sont toujours exclus et n'interrompent pas non plus la fenêtre.

## Extraits exclus

Les extraits exclus apparaissent barrés dans l'aperçu, avec le motif dans l'infobulle d'aide. Après l'exécution, le nombre d'exclus, dans l'onglet **Distribution**, ouvre la liste avec texte, extrait, motif et occurrences, qui peut être téléchargée en `.xlsx` ou CSV. Après l'Étape 03, le tableau inclut aussi les documents exclus faute de vocabulaire. Le rapport méthodologique décrit chaque règle d'exclusion et son poids.

## Langue du corpus

La langue définit la reconnaissance des phrases, les listes de mots vides, les lemmatiseurs et le modèle de racinisation de l'[Étape 03](03-pre-processamento.md). Il y a 82 langues, à l'exception de celles qui ne séparent pas les mots par des espaces, comme le chinois, le japonais, le thaï et le tibétain. Dans un corpus multilingue, la langue de chaque texte est indiquée par la variable linguistique de l'[Étape 01](01-banco-de-dados.md).

> Modifier le nettoyage ou la segmentation invalide les étapes suivantes.
