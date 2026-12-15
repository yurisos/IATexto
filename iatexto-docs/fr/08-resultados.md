---
label: "08 · Résultats et exportation"
kicker: "Étape 08"
keywords: "résultats vue d'ensemble thème en détail onglets rail renommer étiquette gestes souris plotly zoom par zone glisser double-clic 3d tourner caméra nom du thème"
---

Réunit les visualisations du modèle final, après le raffinement de l'[Étape 07](07-refinamento.md), et l'exportation. Le rail des thèmes à gauche alterne entre la **vue d'ensemble**, avec les visualisations du corpus et du modèle, et le **thème en détail**, avec les onglets de chaque thème.

Pour renommer un thème, il suffit de double-cliquer sur son élément dans le rail ou de cliquer sur le crayon qui apparaît quand la souris survole l'élément. **Entrée** confirme et **Échap** annule. L'étiquette est enregistrée dans le masque affiché ou, sans masque, dans les étiquettes de l'Original. Effacer le texte et confirmer restaure l'étiquette de base, qui est l'automatique dans l'Original et celle de l'Original dans le masque. Un masque marqué d'un `⚠` n'accepte pas de renommage à cette étape.

## Onglets

La barre ne montre que les onglets ouverts. La vue d'ensemble commence avec **Réseau de thèmes** et **Corpus**, et le thème en détail, avec **Profil** et **Documents**. Le **+**, au bout de la barre, ouvre le catalogue des résultats, avec le nom complet et une description de chaque élément. Un œil carmin indique l'onglet ouvert, et un œil barré indique le résultat conservé dans le projet sans onglet. Corpus et Documents restent toujours en dernier.

Le **×** de l'onglet masque l'onglet après une confirmation, mais le résultat reste dans le projet et peut être rouvert par le **+**. L'option **Ne plus demander pendant cette session** dispense de la confirmation jusqu'à la fermeture de l'application.

Les onglets ouverts et l'onglet actif sont enregistrés dans le projet et sont les mêmes pour tous les thèmes. Avec un nouveau modèle, chaque onglet ouvert garde sa configuration et est recalculé quand on y accède, tandis qu'un onglet masqué revient sans résultat et demande une nouvelle configuration. Les réseaux, les cartes sémantiques et les analyses des correspondances font exception, car leurs configurations (les boutons numérotés à côté du titre) restent enregistrées et sont recalculées à l'ouverture.

Les éléments qui ne s'appliquent pas au corpus apparaissent désactivés dans le catalogue, avec le motif. Par exemple, la série temporelle exige une variable marquée comme temporelle à l'[Étape 01](01-banco-de-dados.md), et l'Analyse des Correspondances ne s'applique pas à un corpus multilingue.

| Onglet | Dans le catalogue | Ce qu'il montre |
| --- | --- | --- |
| Réseau de thèmes | [Réseau de thèmes](08-resultados/01-rede-de-topicos.md) | Thèmes, termes et variables associées dans un seul graphe. |
| Dendrogramme | [Dendrogramme](08-resultados/02-dendrograma.md) | Arbre de proximité entre les thèmes, final et avant la fusion. |
| Carte sémantique | [Carte sémantique](08-resultados/03-mapa-semantico.md) | Documents, thèmes, termes et variables dans le même espace sémantique, en 2D ou 3D. |
| AC | [Analyse des correspondances (AC)](08-resultados/04-correspondencias.md) | Thèmes, termes et variables projetés sur le même plan factoriel. |
| Série temporelle | [Série temporelle](08-resultados/05-serie-temporal.md) | Fréquence des thèmes au fil du temps ou d'étiquettes ordonnées. |
| Réseau de mots | [Réseau de mots du corpus](08-resultados/06-rede-de-palavras.md) | Termes du corpus reliés par NPMI, Jaccard, cooccurrence ou similarité sémantique. |
| χ² | [Associations statistiques (χ²)](08-resultados/08-associacoes.md) | Toutes les associations testées entre thèmes et termes ou variables. |
| Évaluation | [Cohérence et diversité](08-resultados/09-coerencia-e-diversidade.md) | Cohérence et diversité des thèmes du modèle final. |
| Corpus | [Corpus textuel](08-resultados/10-corpus.md) | Le corpus entier dans l'ordre original, chaque document dans la couleur de son thème. |

L'onglet montre le nom court. L'interaction commune aux trois réseaux se trouve dans [Réseaux : interaction et filtres](08-resultados/07-redes-interacao-e-filtros.md), les onglets du thème dans [Thème en détail](08-resultados/11-topico-em-detalhe.md) et le paquet de résultats dans [Exportation](08-resultados/12-exportacao.md).

Le dendrogramme, la carte sémantique et la série temporelle identifient le thème de la même façon, avec le numéro, l'étiquette et la proportion du thème parmi les documents classés (`3 · étiquette · 18,3 %`). Dans les légendes de la carte et de la série, l'étiquette est coupée à 40 caractères et l'étiquette entière apparaît dans le rail des thèmes.

## Gestes dans les graphiques

La souris fonctionne de la même façon dans tous les graphiques qui ne sont pas des réseaux (carte sémantique, Analyse des Correspondances, dendrogramme, série temporelle et courbe de cohérence) :

| Geste | 2D | 3D |
| --- | --- | --- |
| Molette | Zoom (sauf dans la courbe de cohérence) | Rapproche et éloigne |
| Glisser | Déplace le plan, même à partir d'un point | Fait tourner la scène |
| Glisser avec le bouton droit | Déplace le plan | Déplace la scène |
| Ctrl + glisser | **Zoom par zone**, le rectangle dessiné devenant la nouvelle vue | Déplace la scène |
| Maj + glisser | Zoom par zone, comme le Ctrl | Fait tourner la scène |
| Double-clic | Revient au cadrage initial | Revient à la caméra initiale |

Le curseur indique l'effet du geste : main ouverte sur le fond, main fermée pendant le glissement, main de clic sur ce qui ouvre un panneau et viseur avec le Ctrl enfoncé. Les graphiques n'ont pas de barre d'outils, et l'image et les données sont exportées par l'icône de téléchargement de l'en-tête (voir [Exportation](08-resultados/12-exportacao.md)). Les gestes des réseaux se trouvent dans [Réseaux : interaction et filtres](08-resultados/07-redes-interacao-e-filtros.md).
