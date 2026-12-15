---
label: "Licence"
kicker: "À propos"
keywords: "licence gpl polyform strict creative commons cc by-nc documentation usage commercial droits d'auteur copyright redistribution code source tiers iramuteq auteurs permissions supplémentaires paquet de résultats services"
---

IATexto a trois parties, chacune avec sa propre licence. Le **moteur d'analyse (backend)** est un logiciel libre, l'**interface graphique (frontend)** est *source-available*, avec un code public en lecture et un usage restreint, et la **documentation** (ce wiki) est sous licence Creative Commons. Les textes intégraux se trouvent dans les sous-pages de cette section.

## Résumé

| Partie | Ce que c'est | Licence |
|---|---|---|
| Moteur d'analyse (backend) | Lecture du corpus, prétraitement, modèles, statistiques et l'API consultée par l'interface graphique | GNU GPL, version 3 ou ultérieure (logiciel libre) |
| Interface graphique (frontend) | Les écrans de l'application (web et bureau) et le visualiseur des paquets de résultats exportés | PolyForm Strict 1.0.0 (*source-available*, pas *open source*) |
| Documentation | Ce wiki | Creative Commons Attribution - Pas d'Utilisation Commerciale 4.0 (CC BY-NC 4.0) |

Le moteur d'analyse et l'interface graphique sont des programmes distincts, qui communiquent par HTTP. Ils sont distribués ensemble, mais la licence de l'un ne s'étend pas à l'autre.

## Ce qui est permis

| Situation | Permis ? |
|---|---|
| Utiliser l'application pour la recherche, l'étude, l'enseignement ou un usage personnel | Oui |
| Utiliser l'application dans une université, un organisme public de recherche, une organisation à but non lucratif ou une administration | Oui, quelle que soit la source de financement |
| Publier les figures, tableaux et textes produits avec l'application | Oui, car la licence porte sur le logiciel, et non sur les résultats produits avec lui |
| Partager le paquet de résultats exporté (`.zip`) | Oui, entier et sans modification |
| Fournir des services en utilisant l'application (conseil, accompagnement méthodologique, analyses sous contrat) | Oui, car ce qui est facturé est le travail réalisé, et non le logiciel |
| Vendre, louer ou proposer l'application comme produit ou service (y compris hébergé), ou l'intégrer à un produit commercial | Seulement avec une licence spécifique accordée par l'auteur |
| Modifier ou redistribuer l'interface graphique, y compris le paquet d'installation | Non |
| Utiliser, étudier, modifier et redistribuer le moteur d'analyse | Oui, selon les termes de la GPL, et les dérivés distribués restent sous GPL avec le code source disponible |
| Copier, traduire ou adapter des extraits de ce wiki en cours, tutoriel ou support d'étude | Oui, avec mention de la source et sans but commercial |
| Utiliser des extraits de ce wiki dans du matériel vendu (cours payant, livre) | Seulement avec l'autorisation de l'auteur |

## Permissions supplémentaires de l'interface

En plus de la PolyForm Strict, l'auteur accorde deux permissions (texte dans le fichier
`iatexto-frontend/PERMISSOES-ADICIONAIS.md` du dépôt) :

- **Partager le paquet de résultats** (`.zip`), entier et sans
  modification, avec les mentions de licence.
- **Fournir des services en utilisant IATexto**, y compris de façon rémunérée,
  à condition que ce qui est facturé soit le travail réalisé, et non le logiciel. Il reste
  interdit de vendre, louer, héberger comme service ou intégrer IATexto à
  un produit commercial.

## Composants tiers

IATexto utilise des bibliothèques, des données, des polices de caractères et des modèles de tiers,
chacun avec sa propre licence, listés dans le fichier `THIRD-PARTY.md` à la racine du
dépôt. Parmi eux figurent les dictionnaires de lemmatisation et les listes de
mots vides d'**IRaMuTeQ** (© Pierre Ratinaud), distribués avec
l'application, et la CHD, réimplémentée à partir du code d'IRaMuTeQ, tous deux sous
GNU GPL version 2 ou ultérieure.

## Usage commercial

Les usages que ces licences et les permissions supplémentaires ne couvrent pas, en particulier
vendre ou intégrer l'interface à un produit commercial, dépendent d'une
autorisation de l'auteur, par le site [iatexto.com.br](https://iatexto.com.br).

## Textes intégraux

- **Backend · GPL-3.0** et **Interface · PolyForm Strict** : sous-pages de cette
  section, avec le même texte que les fichiers `iatexto/LICENSE.md` et
  `iatexto-frontend/LICENSE.md` du dépôt.
- **Documentation · CC BY-NC 4.0** : sous-page de cette section et
  [texte juridique](https://creativecommons.org/licenses/by-nc/4.0/legalcode).
- Vue d'ensemble des trois : fichier `LICENSE.md` à la racine du dépôt. Le
  titulaire du copyright figure dans `AUTHORS.md`, et le financement et les
  collaborations, dans `ACKNOWLEDGEMENTS.md`.
