---
label: "Corpus"
kicker: "Étape 08 · Résultats"
keywords: "onglet corpus corpus en couleurs lecture texte par texte ordre original bande colorée numéro du thème barre de composition sans vocabulaire extraits en gris aller au texte textes par page recherche filtre thèmes présents diversité variables de contexte"
---

L'onglet **Corpus** montre les textes dans l'ordre original, du premier au dernier. L'unité de la page est le **texte**, la ligne originale de la base, et chaque texte présente le numéro, les variables de contexte et, en dessous, ses documents à la suite, chacun dans la couleur du thème où il a été classé.

Trois signes indiquent le thème de chaque extrait :

| Signe | Ce qu'il montre |
| --- | --- |
| **Bande colorée** dans la marge droite | La couleur du thème, y compris pour les extraits sans aucun terme marqué. |
| **Numéro du thème** à côté de l'extrait | Cliquer dessus ouvre le thème dans le rail à gauche. L'extrait non classé apparaît comme `-1`, sans lien. |
| **Termes marqués** dans la couleur du thème | Le [marquage](11-topico-em-detalhe.md) des documents caractéristiques, chaque extrait étant marqué par le vocabulaire de son thème. |

**La barre dans l'en-tête** de chaque texte montre sa composition, avec une part par thème proportionnelle au nombre d'extraits. Avec la souris sur une part, le pourcentage apparaît au-dessus et le nom du thème, à côté de la barre.

**Les extraits en gris** sont les [documents exclus faute de vocabulaire](../04-estatisticas-lexicais.md), qui n'ont pas été inclus dans la modélisation. Ils apparaissent sans couleur et sans numéro, avec l'étiquette *sans vocabulaire*. Un texte dont tous les extraits sont exclus n'apparaît qu'avec son numéro, car les variables de l'en-tête sont obtenues à partir du premier document du texte.

**Textes par page.** L'application suggère la quantité selon la taille moyenne des textes, avec dix par page jusqu'à mille occurrences, cinq jusqu'à cinq mille et un au-delà. Le sélecteur en pied de page remplace la suggestion, et le champ **aller à**, près de la pagination, mène à un texte par son numéro.

**Recherche.** Un texte apparaît dans le résultat si l'un de ses extraits contient le terme, y compris un extrait gris, et la page montre le texte entier.

**Filtre.** L'icône à côté de la recherche ouvre un filtre à quatre critères, combinés entre eux et avec la recherche.

- **Thèmes présents.** Avec plus d'un thème coché, le texte doit avoir au moins un document de chacun. Les non classés figurent aussi dans la liste.
- **Documents du texte.** Une plage de nombre de documents.
- **Diversité.** Seulement les textes d'un seul thème ou seulement les textes de plus d'un thème.
- **Variables de contexte.** Au sein d'une variable, une seule des valeurs cochées suffit et, entre variables, toutes doivent être satisfaites.

Avec le filtre activé, l'icône montre un point, et la ligne du haut indique le nombre de textes de la sélection. La sélection est conservée par projet.

**Téléchargement.** L'icône de téléchargement, en haut, exporte les textes de la sélection (recherche et filtre), dans l'ordre du corpus, en HTML, Alceste/IRaMuTeQ, CSV ou JSON. Sans recherche ni filtre, le fichier contient le corpus entier (voir [Ensembles de documents](12-exportacao.md#ensembles-de-documents)).

L'onglet n'existe que dans l'application, car le paquet de résultats n'inclut pas le corpus.
