---
label: "01 · Base de données"
kicker: "Étape 01"
keywords: "corpus import tableur csv xlsx json txt iramuteq docx texte métadonnées variables temporelle linguistique thème rôle colonne de texte IATexto plusieurs colonnes questionnaire questions ouvertes code sans code binaire renommer supprimer recharger descriptive catégorielle exclue booléenne"
---

Charge le fichier contenant la base de données du projet (tableur, CSV, JSON, Word, TXT ou corpus au format Alceste/IRaMuTeQ). Le fichier est converti en un tableau où chaque ligne est un texte d'entrée et chaque colonne stocke des textes, des variables de contexte, une information temporelle, la langue ou des thèmes prédéfinis.

## Colonne de texte

La colonne de texte est identifiée automatiquement par le nom `IATexto` (sans distinction de casse, d'accents, d'espaces et de tirets bas). Sans elle, c'est la colonne comptant le plus de mots qui est choisie. Pour la changer ou en ajouter une autre, il suffit de marquer comme **texte** le type des variables qui stockent un contenu textuel pertinent pour l'analyse.

Les lignes dont la colonne de texte est vide sont écartées.

## Plusieurs colonnes de texte

Avec plus d'une colonne marquée comme **texte**, chaque cellule remplie devient un texte, avec les variables de sa ligne, dans l'ordre d'entrée. Chaque colonne de texte produit une variable binaire portant le nom de la colonne, ce qui permet d'indiquer le contexte d'origine des documents dans l'analyse.

## Types de variable

| Type | Usage |
| --- | --- |
| catégorielle | χ², Analyse des Correspondances et profil du thème. Type par défaut. |
| descriptive | Accompagne le document à la lecture, dans le filtre et à l'exportation, mais n'est pas incluse dans l'analyse. |
| temporelle | Série temporelle ([Étape 08](08-resultados/05-serie-temporal.md)). Les valeurs sont lues comme des dates ou, au format ordinal de la série, comme des nombres. |
| linguistique | Langue de chaque texte (codes ISO 639-1), pour un corpus multilingue. |
| thème | Ses valeurs définissent les thèmes en mode supervisé ([Étape 06](06-modelagem-de-topicos.md)). |
| texte | Colonne textuelle incluse dans le corpus. |

Une valeur de variable catégorielle n'est évaluée par le test du khi-deux (χ²) que si elle apparaît dans au moins trois documents classés. Dans l'Analyse des Correspondances, la valeur doit être présente dans au moins cinq documents classés et absente d'au moins cinq autres. Les variables aux valeurs `1`/`0` ou `True`/`False` sont lues comme booléennes, et dans le χ² et l'Analyse des Correspondances n'apparaît que la valeur vraie, sous le nom de la variable.

## Renommer une variable

Le nom dans la liste est une étiquette utilisée dans toutes les étapes, dans le rapport et dans les exportations, tandis que le calcul utilise la colonne originale. Renommer ne refait pas d'étapes, contrairement au changement de type ou à la suppression d'une variable.

## Supprimer et recharger le fichier

**×** supprime le corpus, les variables et les étapes exécutées, mais les paramètres sont conservés. **↻** relit le fichier depuis le disque et écarte les étapes déjà exécutées.

## Formats acceptés

- `.csv`, `.xlsx`, `.json` : chaque ligne est un texte d'entrée.
- `.txt` au format Alceste/IRaMuTeQ : des lignes `**** *Var_valeur` séparent les textes et définissent les variables.
- `.txt` ou `.docx` sans lignes `****` : le fichier entier est un texte, qui peut être divisé lors de la segmentation de l'[Étape 02](02-unidade-de-analise.md).

Dans les fichiers texte au format Alceste/IRaMuTeQ, une ligne `-*nom` ouvre un bloc marqué par le code `nom`, qui va jusqu'au prochain `-*` ou `****`. Chaque code apparaît dans la liste des variables comme source de texte, avec le type **texte** ou **exclue**, et fonctionne comme une colonne de texte d'un tableur. L'extrait sans code va dans **Sans code**.
