---
label: "Masques"
kicker: "Étape 07 · Raffinement"
keywords: "masques"
---

## Masques d'étiquettes

Un **masque** est un ensemble nommé d'étiquettes alternatives pour la même analyse, par exemple dans une autre langue ou avec un autre système de catégories. Chaque masque est un bouton dans la barre de l'onglet Masques, et le bouton **+** en crée un nouveau, vide ou rempli avec les étiquettes de l'Original.

Cliquer sur le bouton ouvre le masque pour modification sans changer les résultats. L'interrupteur **afficher dans les résultats** applique le masque ouvert sur les étiquettes de l'Original dans toute l'application et dans les exportations. Le bouton du masque affiché porte une icône d'œil et, sans masque affiché, les résultats utilisent l'**Original**, qui réunit les étiquettes modifiées dans les onglets Thèmes et Fusion et les étiquettes automatiques.

- **Portées.** Thèmes, Thèmes avant la fusion (après une fusion), Vocabulaire et Variables sont des sous-onglets, chacun avec sa couverture (« 12/40 »). La recherche et le filtre **tous · en attente · avec étiquette** agissent sur le sous-onglet ouvert, et **Enregistrer** les enregistre tous.
- **Champ vide** : hérite de l'étiquette de l'Original. Rien n'est enregistré avant d'enregistrer.
- **Tableur.** Les icônes d'envoi et de téléchargement importent et exportent les étiquettes, avec une ligne par thème, par terme du noyau du vocabulaire et par valeur de variable, à côté de l'étiquette automatique. L'importation accepte aussi des termes hors du noyau.
- **Menu ☰.** Réunit renommer, dupliquer, remplir les thèmes vides avec l'Original, **effacer** le sous-onglet ouvert et **tout effacer**, avec confirmation. La corbeille supprime le masque, également avec confirmation.
- **Nouvelle exécution de l'[Étape 06](../06-modelagem-de-topicos.md).** Les masques de thème reçoivent la marque `⚠`, parce que la modélisation renumérote les thèmes. Les étiquettes sont conservées, mais ne sont de nouveau appliquées qu'après avoir été vérifiées et enregistrées.

À l'[Étape 08](../08-resultados.md), une pastille à côté du menu d'exportation montre le masque affiché et permet d'en changer.

### Masque de variables

La portée **Variables** sépare les variables **catégorielles**, qui peuvent être associées aux thèmes, des **descriptives**, qui apparaissent dans l'onglet Corpus, dans la ligne des variables et dans l'infobulle de la carte sémantique, mais ne caractérisent pas les thèmes.

Chaque variable a un champ pour le **nom**, dans l'en-tête, et un champ par **valeur**. Le nom s'applique à toutes les valeurs sans étiquette propre. Par exemple, remplacer « Genre » par « Gender » produit « Gender: fem » et « Gender: masc ». La variable booléenne a un seul champ, celui de la valeur vraie, qui est celle testée par le χ². Le pied de page liste les variables qui n'apparaissent dans aucun résultat, avec le motif (valeur unique ou toutes les valeurs sous le seuil d'occurrences).

Le masque est indexé par la valeur originale, et non par le texte abrégé à l'écran, de sorte que changer la limite de caractères des étiquettes de variable à l'[Étape 01](../01-banco-de-dados.md) ne le modifie pas. Le filtre de l'onglet Corpus, la recherche de textes par variable et les données exportées utilisent l'étiquette d'origine, qui apparaît aussi dans l'infobulle. Le rapport méthodologique et le paquet de résultats suivent le masque affiché au moment de l'exportation.

### Masque de vocabulaire

La portée **Vocabulaire** commence par le **noyau**, qui réunit les termes caractéristiques d'un thème. Le sélecteur à côté de la recherche ordonne la liste **par thème** (par défaut, avec un bloc par thème), par ordre **alphabétique** ou **par N**, le nombre de documents classés où le terme apparaît. Les termes hors du noyau sont inclus par la recherche, qui les montre comme `+ terme`.

Deux termes peuvent recevoir la même étiquette (l'écran signale la coïncidence), mais ils restent séparés dans les données et dans les comptes. L'étiquette d'un terme qui quitte le vocabulaire (par changement de `min_df`, des mots vides ou de la lemmatisation) reste enregistrée et est de nouveau appliquée quand le terme revient. Un avertissement en haut de la portée indique combien d'étiquettes sont dans cette situation et propose de les effacer. Le panneau des textes du terme, la recherche et les données exportées utilisent le terme d'origine.

Le nuage, les réseaux de mots et le plan de l'Analyse des Correspondances indiquent dans le pied de page combien des termes dessinés ont une traduction dans le masque affiché.
