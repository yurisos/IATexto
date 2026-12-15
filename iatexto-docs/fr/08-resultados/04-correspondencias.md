---
label: "Analyse des correspondances"
kicker: "Étape 08 · Résultats"
keywords: "analyse des correspondances ac afc plan factoriel thèmes termes catégories présence minimale du terme éléments supplémentaires illustratifs actifs inertie contribution top n contingence 2d 3d compresser les extrêmes étiquettes visibles écart benzécri"
---

L'**Analyse des Correspondances** (Benzécri, 1973) projette thèmes, termes et variables sur un plan de peu de dimensions à partir du tableau de contingence thème × terme, où chaque cellule est le nombre de documents du thème qui contiennent le terme. Des thèmes proches entre eux ont des profils de vocabulaire semblables et des termes proches entre eux se distribuent de façon semblable entre les thèmes. Entre un thème et un terme, la proximité n'indique une association que de façon approximative, car les deux ensembles sont superposés sur la même carte. Les pourcentages dans les titres des axes indiquent quelle part de l'inertie totale chaque dimension explique. L'ajustement utilise le paquet `prince`.

Le **+** crée une analyse, et chacune est un bouton numéroté, à côté du titre, avec le numéro et la dimension (« 1 · 2D »), jusqu'à 8 par projet. Le formulaire est le même que celui de la [carte sémantique](03-mapa-semantico.md). Seule la présence minimale du terme refait le calcul, et les autres champs restreignent ou modifient l'apparence de coordonnées déjà calculées.

## Présence minimale du terme

Nombre minimal de documents qui doivent contenir le terme pour qu'il soit inclus comme colonne active (par défaut 3, de 1 à 100). Les termes sous ce seuil ne participent pas au calcul des axes. L'AC positionne chaque terme selon son **profil** entre les thèmes. Le maximum de termes affichés masque des termes sans modifier les axes, déjà calculés au préalable.

## Variables supplémentaires

Les variables sont projetées comme **éléments supplémentaires**, qui reçoivent une position sur le plan, mais ne participent pas au calcul des axes (Lebart, Morineau & Piron, 1995). Activer ou désactiver « Variables » ne déplace aucun terme.

L'option « Variables » est désactivée par défaut, dans l'AC et dans le réseau de thèmes, et, une fois activée, coche toutes les variables. La case de chaque variable coche ou décoche toutes ses valeurs, et la flèche ▸ ouvre la liste des valeurs avec le nombre de documents de chacune, de la plus grande à la plus petite. Au-delà de dix valeurs, les autres sont réunies dans « + N valeurs » et une variable dont une partie des valeurs est cochée apparaît avec la case dans un état intermédiaire. Seules les valeurs qui atteignent le seuil d'occurrences du χ² sont listées, et une variable booléenne est un point unique, sans liste.

## 2D ou 3D

Le formulaire choisit entre le plan D1 × D2 et l'espace D1 × D2 × D3. L'ajustement conserve toujours trois composantes, de sorte qu'alterner entre 2D et 3D ne recalcule rien. La 3D exige au moins 4 thèmes.

## Affichage

- **Termes caractéristiques** : seuls les termes caractéristiques d'un thème sont affichés, comme dans les réseaux de mots, mais les autres participent au calcul.
- **Maximum (0 = tous)** : restriction de l'affichage selon la **contingence (N)**, le nombre de documents classés où le thème, le terme ou la variable est présent. Par défaut, 300 termes et tous les thèmes et variables. Le N définit aussi la taille et la priorité des étiquettes des termes.
- **Compresser les extrêmes (log)** : la même transformation que celle décrite dans [Carte sémantique](03-mapa-semantico.md). Dans l'AC, la médiane et l'écart sont calculés avec tous les thèmes et termes actifs de l'ajustement, et pas seulement avec ceux affichés.
- **Étiquettes** : termes et variables sont des points, et seule une partie d'entre eux reçoit un texte, selon la règle des *Étiquettes sans chevauchement* de l'aperçu de la carte sémantique, à l'[Étape 05](../05-representacao-semantica.md). Le choix suit le N, est fait sur la vue actuelle et refait à chaque zoom ou rotation. Dans le ⚙, **Visibles** (par défaut 200, 0 = pas d'autre limite que l'espace) définit le nombre maximal d'étiquettes par vue, séparément pour les termes et les variables, et **Écart** définit l'espace entre elles. La police va de 4 à 50 (par défaut 7 à 14), et l'étiquette du thème, de 6 à 50 (par défaut 12).
- Termes et variables ont la même priorité, de sorte que les étiquettes alternent entre les deux groupes et que l'espace non utilisé par l'un revient à l'autre. Les boîtes des thèmes restent toujours visibles. Masquer **Termes** ou **Variables** dans la légende masque aussi les étiquettes du groupe.

Les infobulles, le clic et les étiquettes de thème suivent la [carte sémantique](03-mapa-semantico.md). En 3D, le SVG contient la scène (points et grille) comme image en 4× et les étiquettes, les boîtes, la légende et les axes comme texte vectoriel.

## Références

Benzécri, J.-P. (1973). *L'analyse des données: Tome 2. L'analyse des
correspondances*. Dunod.

Lebart, L., Morineau, A., & Piron, M. (1995). *Statistique exploratoire
multidimensionnelle*. Dunod.
