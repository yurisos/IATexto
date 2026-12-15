---
label: "Réseau de mots"
kicker: "Étape 08 · Résultats"
keywords: "réseau de mots corpus npmi jaccard cooccurrence sémantique fenêtre de contexte document fenêtre glissante top-n compte minimal maximal hub n-grammes thème d'appartenance couleur non classés onglet graphite corpus entier bouma"
---

Le réseau de mots du corpus relie les termes du vocabulaire selon l'une de quatre métriques. Chaque réseau est créé par le **+** à côté du titre, avec la **métrique** choisie en haut du formulaire, et devient un bouton numéroté, à côté du titre, avec le numéro et le sigle de la métrique (« 1 · NPMI », « 2 · Cooc », « 3 · Sém », « 4 · Jacc »). L'infobulle de ce bouton indique la métrique, la fenêtre et le nombre de termes. Le formulaire d'un nouveau réseau part de la configuration du réseau à l'écran. Les règles des boutons numérotés, les gestes, les filtres et les centralités sont communs aux trois réseaux et se trouvent dans [Réseaux : interaction et filtres](07-redes-interacao-e-filtros.md).

## Formulaire

| Paramètre | Par défaut | Ce qu'il fait |
| --- | --- | --- |
| Métrique | choisie à la création | NPMI, Jaccard, cooccurrence ou sémantique. Ne peut pas être modifiée une fois le réseau créé. |
| Fenêtre de contexte | 5 (0 à 20) | L'unité de compte. À 0, c'est le document entier, et à partir de 1 (k), c'est une fenêtre glissante de k + 1 termes. |
| Maximum de termes | 200 (jusqu'à 1000) | Nombre de termes inclus dans le réseau. |
| Compte minimal | 3 | Nombre minimal de documents pour que le terme soit inclus. |
| Compte maximal | 0 (sans limite) | Nombre maximal de documents, qui exclut les termes présents dans presque tous les documents. |
| Arbre maximal, liens complémentaires, percentiles, communautés | · | Voir [Réseaux : interaction et filtres](07-redes-interacao-e-filtros.md). |
| Échelle des nœuds, largeur et contraste des liens, forme des nœuds | · | Ne modifient que le dessin. |

L'algorithme de la physique est choisi dans le panneau **Paramètres** du réseau lui-même.

## Métriques

### Cooccurrence

Le poids est défini par le nombre de **documents** où les deux termes apparaissent à au plus k termes l'un de l'autre ou, avec la fenêtre à 0, dans le même document. Chaque document est compté une fois, même si la paire s'y répète.

### NPMI

Le NPMI (Bouma, 2009) compare le nombre de fois où deux termes apparaissent ensemble au nombre de fois où ils apparaîtraient s'ils étaient indépendants. La **fenêtre de contexte** définit l'unité de compte, qui est la même dans le compte de chaque terme et dans celui de la paire.

- **Fenêtre 0.** Chaque document est une unité.
- **Fenêtre k ≥ 1.** Une fenêtre de k + 1 termes parcourt chaque document, un terme à la fois et sans passer d'un document à un autre, et chaque position est une unité. Un document d'au plus k + 1 termes compte comme une seule fenêtre. Deux termes sont dans la même fenêtre lorsqu'ils apparaissent à au plus k termes l'un de l'autre, de sorte qu'une paire proche apparaît dans plus de fenêtres qu'une paire éloignée.

Le NPMI va de −1 à 1. La valeur 1 indique des termes qui n'apparaissent qu'ensemble, 0 indique une cooccurrence égale à celle attendue par hasard, et les valeurs négatives indiquent des termes qui tendent à ne pas apparaître ensemble. Une paire qui ne cooccurre jamais reçoit 0 et ne forme pas de lien. Par exemple, sur 82 923 documents, un terme présent dans 2 000 et un autre dans 1 500 coïncideraient dans environ 36 documents par hasard. S'ils apparaissent ensemble dans 40, le NPMI est 0,01, et s'ils apparaissent ensemble dans 20, il est −0,07.

### Jaccard

L'indice de Jaccard (Jaccard, 1901) est la proportion des unités contenant l'un des deux termes où les deux apparaissent ensemble.

L'indice utilise les mêmes unités et les mêmes comptes que le NPMI et va de 0 à 1. Contrairement au NPMI, il ne retranche pas le hasard, de sorte que toute paire qui cooccurre a un J supérieur à 0, et il pénalise les fréquences inégales. Par exemple, un terme rare qui apparaît toujours avec un terme fréquent a un J bas et un NPMI élevé. Avec la fenêtre à 0 et le document comme segment de texte, le résultat est l'indice de Jaccard de l'analyse de similitudes d'IRaMuTeQ.

### Sémantique

La force du lien est le cosinus centré entre les vecteurs des termes (voir [Similarité sémantique](../06-modelagem-de-topicos.md)), et la fenêtre n'est pas utilisée. Avec Doc2Vec, un terme sans vecteur n'a pas de lien sémantique.

### Règles communes du compte

- Le compte est fait sur le **texte traité**, après le retrait des mots vides, la lemmatisation et les autres procédures, de sorte que la distance est mesurée sur les termes restants et qu'un n-gramme occupe la position de son premier mot.
- Un terme répété dans la fenêtre est compté une fois, car la mesure considère la présence et non la fréquence.
- La valeur d'une paire ne dépend pas du nombre maximal de termes.
- Tout lien montre dans la carte et dans l'exportation les trois valeurs comptées dans le texte, c'est-à-dire la cooccurrence (N), le NPMI et le Jaccard de la paire, avec la fenêtre du réseau.
- **N-grammes et mots qui les composent.** Dans les quatre métriques, la paire formée par un terme et un autre contenu en lui (« banque » et « banque centrale ») ne forme ni lien ni pont et n'est pas prise en compte dans les mesures, car ces termes cooccurrent par construction. Avec Doc2Vec, en outre, le vecteur du n-gramme est la moyenne des vecteurs de ses mots. Les autres liens du n-gramme sont conservés, et le chevauchement partiel (« banque centrale » et « centrale européenne ») continue d'être compté.

## Couleur du terme

Avec la couleur par **thème d'appartenance**, un terme du vocabulaire de plus d'un thème reçoit la couleur du thème où il a le plus grand **N-TF-IDF brut**, c'est-à-dire le TF-IDF moyen dans les documents du thème, multiplié par l'IDF entre thèmes quand le modèle utilise cette pondération.

## Panneau des textes et non classés

Le clic sur un terme ou un lien ouvre le panneau des textes, avec un onglet par thème d'appartenance. Quand le modèle a des non classés, le dernier onglet, en graphite, est **Non classés** et réunit les documents contenant le terme que le modèle a laissés sans thème. Dans cet onglet, la liste suit l'ordre du corpus, sans score, vocabulaire caractéristique ni marques d'italique (N-Simi), de soulignement (N-TF-IDF) et de gras (χ²). La ligne des variables est conservée entière, sans marque d'association.

Le terme qui n'appartient à aucun thème garde l'onglet **Corpus entier**, avec tous les textes qui le contiennent. Le paquet de résultats inclut tous les réseaux du corpus.

## Références

Bouma, G. (2009). Normalized (pointwise) mutual information in collocation
extraction. *Proceedings of the Biennial GSCL Conference 2009* (pp. 31-40).
Gunter Narr.

Jaccard, P. (1901). Étude comparative de la distribution florale dans une
portion des Alpes et du Jura. *Bulletin de la Société Vaudoise des Sciences
Naturelles*, 37, 547-579.
