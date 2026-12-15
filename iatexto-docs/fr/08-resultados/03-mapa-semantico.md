---
label: "Carte sémantique"
kicker: "Étape 08 · Résultats"
keywords: "carte sémantique umap 2d 3d documents thèmes termes variables points pastille x cercle projection cartes créer une carte infobulle clic étiquettes de thème masquer légende afficher double-clic compresser les extrêmes log médiane écart absolu médian"
---

La carte sémantique affiche documents, thèmes, termes et variables dans un espace réduit, bidimensionnel (2D) ou tridimensionnel (3D). La projection est faite par UMAP sur les vecteurs de l'[Étape 05](../05-representacao-semantica.md), documents et termes étant projetés ensemble.

| Forme | Élément | Position |
| --- | --- | --- |
| Cercle de la couleur du thème | Document | De la projection |
| Cercle gris clair, plus petit | Document non classé | De la projection |
| Cercle foncé, de taille selon le N | Terme | De la projection |
| Boîte numérotée | Thème | Moyenne des positions des documents du thème |
| « x » rouge | Variable | Moyenne des positions des documents classés ayant la variable |

Seuls les termes caractéristiques d'un thème sont affichés, comme dans l'[Analyse des Correspondances](04-correspondencias.md). N, F et les formes de chaque terme ne considèrent que les documents classés. Les positions moyennes ne dépendent ni de l'échantillon ni des filtres de la carte et les variables ayant moins de 5 documents classés ne sont pas affichées.

## Créer des cartes

Le **+** ouvre le formulaire d'une nouvelle carte. Chaque carte est un bouton numéroté, à côté du titre, avec le numéro et la dimension (« 1 · 2D »), jusqu'à 8 par projet. Le ⚙ modifie la carte à l'écran, et la corbeille la supprime. Le formulaire est le même que celui de l'Analyse des Correspondances :

- **Ajustement de la carte** : 2D ou 3D et la compression des extrêmes.
- **Afficher** : les éléments affichés. Une nouvelle carte commence avec les thèmes, les termes et les documents, et les documents non classés sont toujours affichés avec les autres.
- **Maximum (0 = tous)** : le nombre de thèmes, de termes et de variables affichés, choisis selon le plus grand nombre de documents classés. Par défaut, 300 termes et tous les thèmes et variables, et la limite de thèmes s'applique aussi à leurs documents. Chaque champ n'apparaît qu'avec l'élément coché dans **Afficher**.
- **% de documents par thème** : la proportion des documents de chaque thème dessinée sur la carte.
- **Variables** : avec l'option cochée, la sélection des variables et des valeurs affichées.
- **Marqueurs** : l'échelle et l'opacité, avec des valeurs propres pour les documents. Les non classés ont la moitié de l'opacité des autres.

Les étiquettes des termes et des variables suivent la règle des *Étiquettes sans chevauchement* de l'[Étape 05](../05-representacao-semantica.md), en alternant un terme et une variable, du plus grand N au plus petit.

## 2D ou 3D

Le formulaire choisit entre le plan (D1 × D2) et l'espace (D1 × D2 × D3). En 3D, glisser fait tourner la scène, et un double-clic dans un espace vide revient à la caméra initiale. Le plan et l'espace proviennent de deux projections UMAP distinctes sur les mêmes vecteurs, différentes aussi de la réduction utilisée pour le regroupement. Chacune est calculée une fois par projet et réutilisée par les autres cartes et par l'aperçu de l'[Étape 05](../05-representacao-semantica.md).

## Légende

La légende **Afficher**, sur la carte et dans l'Analyse des Correspondances, a un élément par type d'élément et, en retrait sous **Thèmes**, les thèmes. Un clic masque ou affiche l'élément. **Thèmes** masque les boîtes et replie la liste, mais les documents restent visibles. Un thème de la liste masque la boîte et les documents de ce thème.

Le double-clic ne laisse visible que l'élément, parmi ceux du même niveau, et un nouveau double-clic les affiche tous. Ce qui a été masqué n'est pas enregistré et le graphique revient complet à sa réouverture. Masquer ou afficher des éléments ne modifie pas le cadrage.

## Infobulles et clic

Un clic sur les points de la carte sémantique et de l'Analyse des Correspondances affiche des détails. 

| Point | Infobulle | Clic |
| --- | --- | --- |
| Document | thème, début du texte et variables, les variables associées au thème en gras | le document entier, marqué |
| Thème | la même que celle du nœud de thème du réseau de thèmes : N, termes caractéristiques avec la marque de chaque critère et variables associées | les documents caractéristiques du thème |
| Terme | N (documents), F (occurrences), les formes et, dans l'AC, la contribution à chaque axe affiché, toujours parmi les documents classés | les documents contenant le terme, à partir du Corpus entier |
| Variable | N | les documents ayant la variable, à partir du Corpus entier |

La proximité sur la carte est approximative. La liste des termes les plus proches, calculée avec la similarité entre les vecteurs originaux, se trouve dans l'aperçu de l'[Étape 05](../05-representacao-semantica.md).

Dans le paquet de résultats, termes et variables n'ont que l'infobulle, car le paquet n'inclut pas le corpus. Chaque carte est exportée telle qu'elle a été produite et le ⚙ ne modifie que l'apparence. L'aperçu de l'Étape 05 est exploratoire et n'est pas inclus dans le paquet (voir [Exportation](12-exportacao.md)).

## Étiquettes de thème

Sur la carte sémantique et dans l'Analyse des Correspondances, chaque thème est marqué par une boîte blanche portant son numéro. Quand deux boîtes se chevaucheraient, elles sont écartées, et celle qui a quitté sa place reçoit une ligne fine jusqu'au centre de son thème. L'écartement est refait à chaque zoom ou rotation et l'image exportée reproduit l'écran.

## Compresser les extrêmes (log)

L'option est désactivée par défaut et existe aussi dans l'Analyse des Correspondances et dans l'aperçu de l'Étape 05. Sur chaque axe, la coordonnée *x* est remplacée par signe(*x* − *m*) · log(1 + |*x* − *m*| / *d*), où *m* est la médiane et *d* l'écart absolu médian des coordonnées de cet axe. Sur la carte sémantique des résultats, *m* et *d* sont calculés avec tous les documents et appliqués à toutes les couches. La transformation est monotone, de sorte que l'ordre des points sur chaque axe se conserve et que seules les distances sont remises à l'échelle, rapprochant de la région la plus dense les points de la périphérie. Le calcul ne change pas, et les axes, l'inertie et les contributions restent les mêmes.
