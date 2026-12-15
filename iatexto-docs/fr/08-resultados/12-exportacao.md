---
label: "Exportation"
kicker: "Étape 08 · Résultats"
keywords: "exporter paquet de résultats zip complet visualisations seulement tableaux seulement avancé viewer visualiseur interactif standalone rapport méthodologique rapport.html config.json base classée vocabulaire chi2 contingence xlsx csv corpus iramuteq alceste brut traité graphml gephi cytoscape nœuds liens poids_brut poids_echelonne image png svg plotly icône de téléchargement 4x 8x dpi 600 dpi taille imprimée revue données sur la carte dans la figure dans le nuage top-n à propos json zip contribution cos² coordonnées dessinées visualisations omises exécution reproductible graine version nom du fichier enregistrer sous dossier téléchargements tableaux de l'écran vocabulaire retiré voisins profil liste des thèmes avant la fusion exclus vocabulaire associé sous-représentés attendu nuage de mots écran"
---

Le bouton **Exporter le paquet de résultats**, dans l'en-tête, ouvre la fenêtre **Paquet de résultats**, qui produit un fichier `.zip`. Le paquet suit le masque d'étiquettes affiché au moment de l'exportation.

## Contenu du paquet

Le paquet inclut toujours le rapport méthodologique (`rapport.html`) et la configuration de l'analyse (`config.json`). Les autres éléments sont au choix.

| Ligne | Formats | Contenu |
| --- | --- | --- |
| Visualiseur interactif | `.html` | Le visualiseur, avec une partie des documents caractéristiques de chaque thème intégrés. Le fichier s'appelle `Visualiseur - <Projet> - <date et heure>.html`, et son en-tête montre la même date. |
| Vues | · | Seulement avec le visualiseur. Liste les vues qui peuvent être incluses, les onglets ouverts dans l'application étant déjà cochés. Les autres apparaissent décochées et peuvent être incluses, et la vue dont le résultat est conservé, mais sans onglet, reçoit la marque **masquée**. Profil et Documents sont toujours inclus. |
| Données des graphiques | `.csv` · `.json` | Seulement avec le visualiseur, dans les dossiers `donnees/json` et `donnees/csv`. Inclut les données de chaque graphique du visualiseur (dendrogrammes, cartes sémantiques, analyses des correspondances et série temporelle), avec l'« À propos », selon les mêmes règles que le téléchargement de chaque graphique et avec la configuration dans laquelle il a été produit. Les réseaux ne sont pas inclus, et leur GraphML et leurs tableurs sont exportés par l'icône de téléchargement de chaque réseau. |
| Tableaux | `.xlsx` · `.csv` | Voir [Tableaux](#tableaux). |
| Corpus Alceste/IRaMuTeQ | brut · traité | Voir [Tableaux](#tableaux). Avec les deux cochés, deux fichiers sont produits. |
| Documents caractéristiques, tous | `.html` · `.txt` brut · `.txt` traité | Dans le dossier `documents`, un fichier par thème et par format (`t01.html`, `t01.txt`, `t01-processado.txt`), comme dans le téléchargement de l'onglet (voir [Ensembles de documents](#ensembles-de-documents)). |

Les raccourcis du haut (**Complet**, **Visualisations seulement** et **Tableaux seulement**) remplissent le visualiseur, les tableaux et le corpus, et le raccourci reste coché tant que les options lui correspondent.

| Raccourci | Visualiseur | Tableaux | Corpus |
| --- | --- | --- | --- |
| **Complet** | oui | `.xlsx` et `.csv` | brut |
| **Visualisations seulement** | oui | · | · |
| **Tableaux seulement** | · | `.xlsx` et `.csv` | brut |

| Champ | Par défaut | Ce qu'il fait |
| --- | --- | --- |
| Documents par thème dans le rapport | 20 | Nombre de documents caractéristiques présentés dans la section des résultats du rapport. La valeur `0` omet le bloc. |
| Documents par thème (visualiseur) | 100 | Nombre de documents intégrés au visualiseur. C'est la même valeur que celle du ⚙ de l'onglet Documents caractéristiques et la modifier ici n'affecte que ce téléchargement. |

## Rapport méthodologique

Le `rapport.html` décrit la base de données, la préparation du texte, le prétraitement, les statistiques lexicales, la représentation sémantique, la modélisation (modèle initial, non classés et cohérence) et le raffinement. La section des résultats décrit le **modèle final**, avec une synthèse par thème qui réunit le vocabulaire caractéristique selon les trois critères, les variables surreprésentées et sous-représentées et les documents caractéristiques, marqués comme dans l'onglet Documents caractéristiques. Suivent une annexe avec l'Analyse des Correspondances (inertie et termes extrêmes de chaque axe), si elle a été calculée, l'environnement d'exécution et la façon de citer IATexto. Le rapport n'inclut pas de figures.

L'en-tête identifie l'exécution, avec la **version d'IATexto**, le **nom du modèle** de langue, la **graine aléatoire** et le champ *Exécution reproductible (sans parallélisme)*, qui indique **non** quand une étape a été exécutée en parallèle (UMAP avec `n_jobs` différent de 1, Doc2Vec avec plusieurs *workers* ou SVD randomisée) et **oui** dans les autres cas (voir [Étape 05](../05-representacao-semantica.md)).

## Visualiseur interactif

Le visualiseur est un fichier HTML unique et autonome, qui s'ouvre par un double-clic, sans IATexto installé et sans serveur. Il reproduit les réseaux (de thèmes, de mots du corpus et de mots du thème, tous ceux créés par le +), le dendrogramme, les cartes sémantiques et les analyses des correspondances, aussi en boutons numérotés, les nuages de mots et le profil de chaque thème, avec les données vues dans l'application. L'aperçu de l'Étape 05, exploratoire, n'est pas inclus.

Les visualisations sont exportées avec la **dernière configuration appliquée** dans l'application (filtres de compte, arbre maximal, communautés, étiquette dans le nœud du thème, présence minimale de l'AC et 2D ou 3D). Les cartes sémantiques et les analyses des correspondances ne sont incluses que si elles ont déjà été calculées dans le projet, et le réseau de thèmes, le réseau de mots du corpus et la cohérence sont aussi facultatifs. Le paquet inclut ce qui a été coché dans **Vues**, et le visualiseur n'a pas de **+**, de sorte que ses onglets ne sont que ceux que le paquet a inclus.

À l'intérieur d'un thème, le clic sur un nœud de terme ou sur une ligne du tableau de vocabulaire ouvre le panneau des textes, avec les documents caractéristiques intégrés de ce thème qui contiennent le terme. Par rapport à l'application, le visualiseur a les limites suivantes.

- Les menus de configuration ne recalculent que des paramètres d'apparence (taille de l'étiquette et de la police, forme du nœud, largeur et hauteur de la figure).
- La recherche par terme filtre selon le texte du document, et non selon le lemme.
- Il n'y a pas de panneau des textes dans le Corpus entier, dans les liens entre deux termes ni dans les variables, car le paquet n'inclut pas le corpus entier.

### Téléchargements dans le visualiseur

L'icône de téléchargement fonctionne dans le visualiseur et produit les fichiers dans le navigateur lui-même, à partir du contenu du paquet.

- **Graphiques et réseaux.** Seulement l'image (`.png` et, pour les graphiques qui l'ont dans l'application, `.svg`). Les données se trouvent dans le dossier `donnees` du paquet, s'il a été exporté avec « Données des graphiques ».
- **Tableaux** (χ² et Profil du thème). `.csv` et `.json`, au même format que dans l'application, sans le `.xlsx`.
- **Documents caractéristiques.** `.html`, `.csv` et `.json`, avec les documents intégrés du thème, jusqu'au nombre choisi dans « Documents par thème (visualiseur) ». Le `.txt` Alceste/IRaMuTeQ n'est pas disponible, car il dépend de la base classée, et dans le CSV et le JSON les variables sont dans une seule colonne, comme les étiquettes de l'écran.

L'« À propos » de ces fichiers indique la date du paquet.

## Tableaux

Les tableaux (base classée, liste des thèmes, vocabulaire, χ², contingence et extraits exclus) sont exportés sous une forme ou sous les deux, toutes deux dans le dossier `tableaux`.

- **Dossier `tableaux/xlsx`**, pour Excel, où les nombres restent des nombres dans toute configuration régionale et où des textes comme `=somme` ou `1-2` ne sont convertis ni en formule ni en date.
- **Dossier `tableaux/csv`**, avec la virgule comme séparateur, le point décimal et UTF-8, comme copie intégrale. Comme la cellule d'Excel contient jusqu'à 32 767 caractères et la feuille, environ 1 million de lignes, le tableau qui dépasse cette limite est exporté en CSV même quand seul le `.xlsx` a été coché.

La base classée contient les deux numérotations de thème, `Thème`, avec le numéro interne (0 à K-1), et `Thème (nº)`, avec le numéro de l'interface (1 à K). Les autres fichiers, y compris la marque `*T_` du corpus Alceste/IRaMuTeQ et les colonnes de thème des exportations de réseau, n'utilisent que la numérotation de l'interface. Les documents exclus faute de vocabulaire apparaissent dans la base avec le statut « Exclu (sans vocabulaire valide) ».

La base contient aussi les scores de chaque document dans son thème (N-TF-IDF, N-Simi, χ² et Score) et le **Rang** au sein du thème, de sorte que trier le thème selon le rang reproduit l'ordre de l'onglet Documents caractéristiques. Le document non classé reste sans score et sans rang.

La **liste des thèmes** n'est exportée que dans le paquet. Le tableur a les onglets ci-dessous, et le dossier `csv` a un fichier par onglet (`liste-des-themes-actuels.csv`, `liste-des-themes-vocabulaire.csv` etc.).

| Onglet | Contenu |
| --- | --- |
| Actuels | N°, étiquette, documents, %, les termes de chaque critère (N-TF-IDF, N-Simi et χ², du plus grand score au plus petit) et les variables associées |
| Similarité entre thèmes | La matrice complète de la similarité utilisée dans le réseau de thèmes (cosinus entre les centroïdes, de −1 à 1), sans la coupe du réseau |
| Vocabulaire | Le vocabulaire de tous les thèmes avec les colonnes du Profil, sur une ligne par terme et par thème |
| Avant la fusion | Quand il y a eu une fusion, chaque thème initial avec le thème actuel qui a reçu la plus grande partie de ses documents et la distribution complète |
| Exclus | Quand il y a eu une exclusion à l'Étape 07, chaque thème exclu avec le numéro, l'étiquette, les documents et les termes qu'il avait au moment de l'exclusion, et si elle a eu lieu avant ou après la fusion |

Le **corpus Alceste/IRaMuTeQ** (`.txt`) se trouve à la racine du `.zip`. L'option **brut** enregistre le texte de chaque document tel qu'il a été segmenté, et **traité** enregistre, dans un fichier séparé (`corpus-iramuteq-traite.txt`), le texte en minuscules, sans mots vides, lemmatisé et sans les n-grammes. Dans la marque `*T_`, le thème apparaît avec le numéro et les trois premiers mots de l'étiquette, réunis par `_` et avec au plus 30 caractères (`*T_12_santé_famille_soin`), car l'étiquette entière ne tient pas dans les tableaux d'IRaMuTeQ.

Le **`config.json`** contient l'état de l'assistant et les paramètres effectifs de chaque étape.

## Exportation des réseaux

Chaque réseau a une icône de téléchargement dans l'en-tête, à côté du ⚙, qui exporte le réseau à l'écran, avec les paramètres du formulaire. Les filtres de visualisation ne sont pas appliqués, et le fichier inclut le réseau entier.

| Format | Contenu |
| --- | --- |
| Image `.png` | Le réseau tel qu'il est à l'écran, en haute résolution. Le menu définit le cadrage (vue actuelle ou réseau entier) et l'agrandissement. |
| `.graphml` | Pour Gephi, Cytoscape, igraph, yEd ou NetworkX, avec l'étiquette, le type, les occurrences, la communauté (numéro et nom) et les six centralités de chaque nœud, en valeur brute et échelonnée, et le poids de chaque lien. |
| `.xlsx` | Onglets des nœuds, des liens et « À propos », avec les paramètres, la modularité et le nombre de communautés. |
| `.csv` | Un `.zip` avec le CSV des nœuds, celui des liens et le `sobre.csv`. |
| `.json` | Format node-link (NetworkX, D3), avec `nodes`, `links` et `sobre`. |

Le tableau des nœuds contient l'étiquette, le type, les occurrences, `communaute`, `communaute_etiquette` et les centralités. La colonne `communaute` contient le numéro, tandis que `communaute_etiquette` montre le nom à l'écran au moment de l'exportation, automatique ou saisi.

L'option **Écran** inclut les nœuds et les liens du dessin, dans tous les formats. L'option **Complet** inclut tous les nœuds de la portée du réseau, y compris ceux restés sans lien dans le dessin, et toutes les paires de poids positif entre eux, avec les mesures déjà calculées. Trois colonnes identifient les couches. `dans_dessin` indique si le lien est dans le dessin, `au_dessus_percentile` indique s'il dépasse le percentile minimal des liens (le pont de « Garder le réseau connexe » peut ne pas le dépasser) et `dans_arbre` indique si le lien appartient à l'arbre maximal ou aux complémentaires. Dans le réseau de thèmes, `au_dessus_percentile` et `dans_arbre` restent vides pour les liens entre thème et terme et entre thème et variable, qui ne passent ni par le percentile ni par l'arbre. Chaque lien contient encore `poids`, `poids_brut` et `poids_echelonne`. Avec « Centralités et communautés sur le réseau dessiné » activé, les centralités sont celles du dessin, et l'« À propos » indique cette condition.

La portée du réseau de mots du corpus est constituée des termes du vocabulaire du modèle ayant le plus de documents (N), jusqu'au **Maximum de termes** du formulaire (0 = tous, jusqu'à 1000).

## Image et données des graphiques

Les graphiques qui ne sont pas des réseaux (aperçu de la carte sémantique, carte sémantique, Analyse des Correspondances, dendrogramme et série temporelle) ont une icône de téléchargement dans l'en-tête, à côté du ⚙, avec deux groupes de formats :

| Groupe | Formats |
| --- | --- |
| Image | PNG, tel qu'à l'écran, agrandi de 4× à 8× et enregistré à 600 dpi · SVG vectoriel, modifiable dans Inkscape ou Illustrator |
| Données | `.xlsx` (un onglet par tableau et l'onglet « À propos ») · `.csv` (un fichier, ou un `.zip` avec un CSV par tableau et le `sobre.csv`) · `.json` (une clé par tableau et la clé `sobre`) |

L'image reproduit la taille et le cadrage de l'écran, avec le zoom appliqué. Dans le SVG, les points dessinés en WebGL redeviennent vectoriels et les étiquettes à l'écran sont incluses. Dans les graphiques 3D, le SVG contient la scène comme image en 4× et le texte comme vecteur.

Le PNG est agrandi jusqu'à ce que le plus grand côté atteigne environ 6000 px, entre 4× et 8× la taille de l'écran. Par exemple, un graphique de 1280 px de large est exporté à 5120 px, et un de 700 px, à 5600 px. Dans les graphiques 3D, l'agrandissement est de 4×, la résolution à laquelle la scène est rendue. Le fichier enregistre la densité de **600 dpi**, le minimum exigé par les revues pour les figures avec du texte, de sorte qu'il s'ouvre dans Word et dans les systèmes de soumission à la bonne taille d'impression. Le menu montre les pixels et cette taille (par exemple, « 5 120 × 3 200 px · ≈ 21,7 × 13,5 cm à 600 dpi »). La largeur et la hauteur de la figure, dans le ⚙ de chaque graphique, modifient la mise en page avant l'exportation. Les réseaux, les nuages de mots et les autres graphiques dessinés par l'application sont aussi exportés à 600 dpi.

Les données incluent tout ce qui a été utilisé dans le calcul, sans les restrictions d'affichage. Quand la vue ne montre qu'une partie, une colonne identifie ce qui y figure, et la restriction de l'écran peut être retrouvée par un filtre dans le tableur. Le `.xlsx` est désactivé au-delà de la limite d'Excel (1 048 576 lignes). L'onglet « À propos » enregistre le projet, l'étape, la vue, le masque affiché, la date et les paramètres de la vue.

| Vue | Données | Ce qui est à l'écran |
| --- | --- | --- |
| Aperçu de la carte sémantique (Étape 05) | Tous les termes ayant un vecteur (terme, F, N, TF-IDF moyen et coordonnées) et, avec la compression des extrêmes, aussi les coordonnées dessinées | Colonne « Sur la carte », avec les termes qui satisfont les filtres de N |
| Dendrogramme | Feuilles (ordre, thème, documents) et fusions (branches, hauteur, thèmes, documents) de l'arbre de tous les thèmes et, dans l'arbre de la CHD, aussi les divisions | Avec le maximum de thèmes, l'arbre de ces thèmes est exporté dans des onglets propres, « Feuilles (top N) » et « Fusions (top N) », car il n'est calculé qu'avec eux |
| Carte sémantique | Un tableau par couche activée. Documents avec document, thème et coordonnées de tous, et Thèmes, Termes et Variables avec étiquette, comptes et coordonnées. Avec la compression des extrêmes, aussi les coordonnées dessinées | Colonne « Sur la carte », avec ce qui satisfait les filtres. L'échantillon n'est pas inclus, car il est tiré à chaque dessin |
| Analyse des Correspondances | Axes (valeur propre, % de l'inertie), Points (type, rôle, fréquence, masse, coordonnées de l'ajustement et dessinées, contribution et cos² par axe) et Tableau de contingence, de l'ajustement complet | Colonne « Dans la figure » dans les Points |
| Série temporelle | Documents du thème par période, total de la période et %, de tous les thèmes | La sélection de thèmes peut être retrouvée par la colonne du thème |

Dans l'Analyse des Correspondances, les coordonnées de l'ajustement sont celles de l'analyse, mais les coordonnées dessinées incluent la compression des extrêmes et l'écartement des points superposés. Les variables sont des points supplémentaires, sans masse ni contribution, et le cos² mesure la qualité de leur projection.

### Cohérence et diversité

L'onglet de cohérence (Étapes 06 et 08) a l'icône de téléchargement à côté du menu **⋯**. Les données sont celles du sous-onglet ouvert, en `.xlsx`, `.csv` ou `.json`, avec la **fiche de l'évaluation** dans l'« À propos » (modèle évalué, métriques, N demandé et effectif, fenêtre effective, corpus de référence, taux de classement, date et version) :

| Sous-onglet | Données |
| --- | --- |
| Matrice | Matrice (vocabulaire × métrique, TD, IRBO, taux de classement) et Par thème (le score de chaque thème à chaque passage) |
| Courbe par N | Un point par ligne, avec vocabulaire, métrique, fenêtre, N demandé et effectif, score, TD et IRBO, de toutes les fenêtres conservées. La fenêtre affichée peut être retrouvée par la colonne de la fenêtre |

Le menu propose encore deux fichiers `.zip`.

- **Tout**, dans la courbe, avec les deux graphiques (cohérence et diversité) en PNG et SVG, dessinés comme à l'écran, et le tableur de la courbe.
- **Vocabulaires**, avec les listes de termes des thèmes, un CSV par vocabulaire (N-TF-IDF, N-Simi, χ² et le C-TF-IDF de BERTopic), au format lu par l'importation de thèmes externes. L'option n'apparaît pas à l'Étape 06 après le raffinement, car le modèle en vigueur est déjà le modèle raffiné.

Chaque graphique de la courbe a aussi sa propre icône, seulement pour l'image. Le nuage de mots est décrit dans [Image et données](11-topico-em-detalhe.md).

### Histogrammes et dendrogramme de coupe

L'histogramme de taille de l'Étape 02, l'histogramme des non classés et le dendrogramme de la fusion de l'Étape 07 ont la même icône, dans l'en-tête de chacun. L'image reproduit l'écran, en PNG (de 4× à 8×, à 600 dpi) ou SVG, et le fichier indique la police de l'application, remplacée par la police suivante de la liste quand elle n'est pas installée. Les données sont celles du dessin :

| Graphique | Données | « À propos » |
| --- | --- | --- |
| Histogramme de taille (Étape 02) | La distribution de la vue ouverte, avec chaque taille, en occurrences, le nombre de phrases (avant et après l'ajustement) et la plage par rapport au minimum et au maximum, ou le nombre de documents | Vue, minimum, maximum et le traitement des phrases courtes et longues |
| Non classés (Étape 07) | La similarité de chaque document non classé au thème le plus proche, le thème et si le seuil actuel le classe | Seuil, référence (20e percentile des classés) et total |
| Dendrogramme de coupe (Étape 07) | Feuilles (ordre, thème, étiquette, documents, %), Fusions (branches, distance, thèmes en dessous) et Groupes de la coupe (le groupe de chaque thème après la fusion) | Arbre, coupe et thèmes après la fusion |

## Tableaux des vues

Les tableaux de l'écran ont la même icône de téléchargement dans l'en-tête, avec `.xlsx` et `.csv`, et, quand il y a plusieurs tableaux, le CSV est exporté dans un `.zip`. Le fichier inclut le tableau entier, avec toutes les pages et dans l'ordre de l'écran, et la recherche et le groupe peuvent être retrouvés par un filtre dans le tableur.

| Où | Tableau |
| --- | --- |
| Étape 02 · Extraits exclus | Texte, extrait, motif et occurrences et, après l'Étape 03, les documents sans vocabulaire |
| Étape 04 · Vocabulaire du corpus | Terme, formes originales (toutes, avec le compte), F, N et TF-IDF moyen |
| Étape 04 · Vocabulaire retiré | Forme et F |
| Étape 05 · voisins (panneau de l'aperçu) | Position, terme, cosinus, F et, dans la portée du vocabulaire, si le terme est sur la carte |
| Étape 06 · thèmes | N°, étiquette, documents, % des classés et termes et, dans la CHD, aussi les divisions, avec ses paramètres dans l'« À propos » |
| Étape 08 · Profil | Vocabulaire, variables ou sous-représentés du thème, avec toutes les colonnes de l'écran |
| Étape 08 · Associations (χ²) | Onglets « χ² » et « Contingence », avec les mêmes lignes |
| Panneaux · vocabulaire associé | Surreprésentés et sous-représentés, avec n dans l'ensemble, N dans la référence, attendu, χ² et significativité |

L'icône du vocabulaire associé se trouve juste après le bouton « Vocabulaire associé » du panneau. L'attendu est le N du terme multiplié par la proportion de l'ensemble dans la référence, c'est-à-dire la valeur qu'aurait l'ensemble sans association.

## Ensembles de documents

Les documents caractéristiques, les documents d'un thème initial (feuille du dendrogramme avant la fusion) et l'onglet Corpus ont une icône de téléchargement qui exporte les documents de l'écran, dans le même ordre et avec la même recherche. Pour les documents caractéristiques, l'icône se trouve à côté du ⚙ de l'onglet et en haut du panneau du thème. Dans l'onglet Corpus, l'icône est en haut, et le fichier tient compte aussi du filtre.

| Format | Usage | Contenu |
| --- | --- | --- |
| `.html` | Lecture, recherche avec Ctrl+F et impression (y compris en PDF, par l'impression du navigateur) | L'en-tête (projet, date, ordre, quantité et masque, s'il y en a un) et, pour chaque document, rang, scores, variables et le texte avec les marques de l'écran. Dans l'onglet Corpus, les textes à la suite, avec le thème de chaque extrait |
| `.txt (Alceste/IRaMuTeQ)` | Nouvelle analyse du sous-corpus dans IRaMuTeQ | Le format du corpus du paquet, avec la ligne `****` portant les variables étoilées et la marque `*T_`, et le texte tel qu'il a été segmenté |
| `.txt (Alceste/IRaMuTeQ, traité)` | Nouvelle analyse du sous-corpus traité | Le texte traité, comme dans le corpus traité du paquet |
| `.csv` | Tableurs et scripts | Une ligne par document, avec ID, texte d'origine, thème, rang, scores, variables et texte |
| `.json` | Code (pandas, `datasets`, spaCy) | `{sobre, documentos}`, chaque document avec `id`, `texto_n`, `tópico`, `posto`, `escores`, `variáveis` et `texto` |

Il n'y a pas de `.xlsx`, car la cellule d'Excel coupe les textes au-delà de 32 767 caractères.

Pour les documents caractéristiques, le menu demande la **quantité** (100 par défaut) ou **Tous**. Les documents d'un thème initial n'ont que le N-TF-IDF, et chacun indique le thème où il se trouve actuellement. Dans l'onglet Corpus, l'ordre est celui du corpus, sans scores, et l'extrait exclu faute de vocabulaire apparaît en gris dans le HTML et comme « Exclu » dans les autres formats. À partir de **2000 documents** (ou textes, dans l'onglet Corpus), le menu montre le total et la taille estimée selon la taille moyenne des textes.

## Nom et emplacement des fichiers

Tout fichier exporté suit le même modèle de nom :

```
<projet>_<vue>[_<sélection>]_<AAAAMMJJ-HHMM>.<extension>
ex. : entretiens-sante_carte-semantique-resultats-1-2d_20261115-1432.png
      entretiens-sante_reseau-mots_t03_npmi_20261115-1432.png
```

| Partie | Contenu |
| --- | --- |
| projet | Nom du projet sans accents, en minuscules, avec au plus 24 caractères. |
| vue | Ce qui a été exporté (`dendrogramme`, `base-classee`, `reseau-themes` etc.). |
| sélection | Seulement si nécessaire pour distinguer des fichiers, avec le thème par son numéro (`t03`), le réseau, le masque ou `complet` (réseaux). |
| date et heure | Moment du téléchargement, à la minute près. |

Dans l'application installée, chaque téléchargement ouvre la fenêtre **Enregistrer sous** dans le dernier dossier choisi dans le projet. Au premier téléchargement du projet, la fenêtre s'ouvre dans le dossier du fichier original du corpus ou, si ce dossier n'existe plus, dans le dernier dossier utilisé dans n'importe quel projet et, à défaut, dans Téléchargements. Après l'enregistrement, le pied de page montre **Enregistré** avec le nom du fichier et deux boutons, **Ouvrir**, qui ouvre le fichier dans le programme par défaut du système, et **Afficher dans le dossier**, qui ouvre l'Explorateur (ou le Finder) avec le fichier sélectionné. L'avis disparaît au bout de quelques secondes. Le visualiseur du paquet utilise le téléchargement par défaut du navigateur.
