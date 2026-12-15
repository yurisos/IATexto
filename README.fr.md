# IATexto : Analyse de Données Textuelles par Lexicométrie et Apprentissage Automatique

[Português](README.md) · [English](README.en.md) · [Español](README.es.md) · Français

**IATexto** est un système intégré d’analyse de données textuelles qui associe
la lexicométrie et l’apprentissage automatique. L’outil facilite
l’identification de thèmes et de schémas de relation entre les contenus et le
vocabulaire d’un ensemble de textes. Sans utiliser d’IA générative à aucune
étape de l’analyse, les résultats offrent des indicateurs et des visualisations
qui appuient des décisions contextualisées et des interprétations fondées sur
les données.

Tout le traitement a lieu sur l’ordinateur où l’application est installée, sans
envoi de données à des serveurs externes.

[Télécharger](https://github.com/yurisos/IATexto/releases) ·
[Documentation](iatexto-docs/fr/00-visao-geral.md) ·
[Historique des versions](CHANGELOG.fr.md) · [Site](https://iatexto.com.br)

## Étapes

La structure d’analyse d’IATexto suit 8 étapes intégrées :

| Étape | Ce qu’elle fait |
| --- | --- |
| [01 · Base de données](iatexto-docs/fr/01-banco-de-dados.md) | Charge le fichier et définit le type de chaque variable : texte, catégorielle, descriptive, temporelle, linguistique ou thème. |
| [02 · Préparation du texte](iatexto-docs/fr/02-unidade-de-analise.md) | Nettoie le texte, définit la langue et segmente le corpus en documents. |
| [03 · Prétraitement lexical](iatexto-docs/fr/03-pre-processamento.md) | Définit les termes du vocabulaire, les mots vides (stopwords) et la normalisation lexicale. |
| [04 · Statistiques lexicales](iatexto-docs/fr/04-estatisticas-lexicais.md) | Présente des indicateurs quantitatifs sur le vocabulaire issu du prétraitement et permet d’ajuster les listes de mots vides. |
| [05 · Représentation sémantique](iatexto-docs/fr/05-representacao-semantica.md) | Calcule des représentations numériques en vecteurs denses qui encodent des propriétés sémantiques des documents et des termes du vocabulaire. |
| [06 · Modélisation thématique](iatexto-docs/fr/06-modelagem-de-topicos.md) | Regroupe les documents en thèmes et extrait le vocabulaire caractéristique de chaque thème. |
| [07 · Raffinement](iatexto-docs/fr/07-refinamento.md) | Fusionne, exclut ou renomme des thèmes et classe les documents non classés par similarité sémantique. |
| [08 · Résultats et exportation](iatexto-docs/fr/08-resultados.md) | Réunit des résultats détaillés et des visualisations du modèle final et exporte des rapports et des fichiers complémentaires. |

L’interface, la documentation et le rapport méthodologique sont disponibles en
portugais, anglais, espagnol et français.

## Installation

| Élément | Minimum | Recommandé |
| --- | --- | --- |
| Système | Windows 10 ou 11, 64 bits | Windows 11 |
| Système (Mac) | macOS 12 ou ultérieur, avec puce Apple (M1 ou ultérieure) | · |
| Mémoire (RAM) | 8 Go | 16 Go |
| Espace libre sur le disque | 4 Go | 6 Go ou plus |
| Carte graphique | Pas nécessaire | · |

### Windows

IATexto est une application portable : elle n’a pas de programme d’installation
et n’écrit rien en dehors de son propre dossier.

1. Téléchargez `IATexto-<version>-win-x64.7z` depuis les
   [Releases](https://github.com/yurisos/IATexto/releases) ou depuis
   [iatexto.com.br](https://iatexto.com.br).
2. Extrayez le fichier dans un dossier où vous avez le droit d’écriture, comme
   *Documents*.
3. Ouvrez **IATexto.exe** dans le dossier extrait.
4. Si Windows affiche « Windows a protégé votre ordinateur », utilisez
   *Informations complémentaires* › *Exécuter quand même*, car l’application n’a
   pas encore de signature numérique.

### macOS

1. Téléchargez `IATexto-<version>-mac-arm64.zip` depuis les
   [Releases](https://github.com/yurisos/IATexto/releases) ou depuis
   [iatexto.com.br](https://iatexto.com.br).
2. Ouvrez le `.zip` et faites glisser **IATexto** dans le dossier
   *Applications*.
3. À la première ouverture, macOS bloque l’application, car elle n’a pas
   encore de signature Apple. Allez dans *Réglages Système* ›
   *Confidentialité et sécurité* › *Ouvrir quand même*.
4. Si macOS indique que l’application est endommagée, exécutez
   `xattr -dr com.apple.quarantine /Applications/IATexto.app` dans le
   Terminal et ouvrez-la de nouveau.

Sous macOS, les projets, les modèles et les préférences sont conservés dans
`~/Library/Application Support/IATexto`, en dehors de l’application.

Les modèles de langue de l’Étape 05 sont téléchargés une seule fois, lors de la
première exécution avec chacun d’eux. Détails dans
[Installation et données](iatexto-docs/fr/00-visao-geral/01-instalacao-e-dados.md).

## Documentation

La [documentation](iatexto-docs/fr/00-visao-geral.md) est la même que celle
affichée dans l’application, en français, et aussi en
[portugais](iatexto-docs/), [anglais](iatexto-docs/en/) et
[espagnol](iatexto-docs/es/). Elle décrit chaque étape, chaque paramètre et
leurs effets sur les résultats.

## Confidentialité

Le corpus, les variables, les projets et les résultats ne sont jamais envoyés à
un serveur. Il n’y a ni compte, ni inscription, ni télémétrie, ni collecte de
données d’utilisation. Internet ne sert qu’à télécharger les modèles de langue,
la prise en charge du GPU et les nouvelles versions. Détails dans
[Confidentialité](iatexto-docs/fr/13-privacidade.md).

## Comment citer

Lorsque vous rendez compte d’une analyse, citez le logiciel avec la version
utilisée : les paramètres et les procédures changent d’une version à l’autre.

> Sousa, Y. S. O. (année). *IATexto : Analyse de Données Textuelles par
> Lexicométrie et Apprentissage Automatique* (Version X.Y.Z) [Logiciel].
> https://iatexto.com.br

La référence avec l’année et la version utilisée déjà renseignées se trouve dans
l’application, sous **Paramètres › Comment citer**, et à la fin du rapport
méthodologique. Les données pour les gestionnaires de références se trouvent
dans [`CITATION.cff`](CITATION.cff).

## Assistance

Les questions et les signalements de problèmes sont à envoyer à
<contato@iatexto.com.br> ou dans les
[Issues](https://github.com/yurisos/IATexto/issues), qui sont publiques.
**N’y joignez jamais le corpus ni des données de recherche.**

Ce dépôt publie le code source de chaque version pour la lecture. Ce n’est pas
un environnement de développement et il n’accepte pas de contributions de code.

## Code source

| Dossier | Contenu |
| --- | --- |
| [`iatexto/`](iatexto/) | Moteur d’analyse en Python (API FastAPI et pipeline), avec un README par étape dans `src/iatexto/steps/` |
| [`iatexto-frontend/`](iatexto-frontend/) | Interface (React et Electron) et visualiseur du paquet de résultats |
| [`iatexto-docs/`](iatexto-docs/) | Documentation de l’application |

L’organisation du code est décrite dans [`ARQUITETURA.md`](ARQUITETURA.md) (en
portugais).

### Générer l’exécutable du moteur d’analyse

Le moteur d’analyse est un logiciel libre (GPL-3.0-or-later). Pour générer
l’exécutable `iatexto-api` à partir de ce code, sous Windows avec PowerShell et
Python 3.11+ :

```powershell
cd iatexto
python -m venv .venv
.\.venv\Scripts\pip install torch==<version> --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\pip install -e ".[api]" pyinstaller
cd ..
.\iatexto\packaging\build_backend.ps1
```

La version de torch est celle fixée dans
[`iatexto/pyproject.toml`](iatexto/pyproject.toml) ; le script en refuse toute
autre. La sortie se trouve dans `iatexto/packaging/dist/iatexto-api/`, avec
`versoes-python.txt`, la liste exacte des paquets utilisés pour la compilation,
et `licencas-python/`, leurs licences. L’exécutable distribué avec chaque
version contient les deux.

Pour lancer l’API directement depuis le code, sans générer l’exécutable :

```powershell
cd iatexto
.\.venv\Scripts\iatexto-api            # démarre sur http://127.0.0.1:8000
```

Variables d’environnement : `IATEXTO_API_HOST` (par défaut `127.0.0.1`),
`IATEXTO_API_PORT` (`8000`) et `IATEXTO_WORKSPACE` (dossier des projets ; par
défaut `~/.iatexto/projects`).

## Usage de l’IA dans le développement

Le code et la documentation technique sont écrits avec l’assistance d’une IA
générative, selon les spécifications de l’auteur, et peuvent contenir des
erreurs. Les décisions méthodologiques sont celles de l’auteur. Ce qui est fait
avec l’IA et comment c’est vérifié est décrit dans
[`USO-DE-IA.md`](USO-DE-IA.md) (en portugais).

## Licence

IATexto a des licences différentes pour chaque partie (résumé dans
[`LICENSE.md`](LICENSE.md)) :

| Partie | Licence | Ce qu’elle permet |
|---|---|---|
| `iatexto/` (moteur d’analyse, y compris la compilation dans `packaging/`) | [GPL-3.0-or-later](iatexto/LICENSE.md), logiciel libre | Utiliser à toute fin, étudier, modifier et redistribuer ; les dérivés distribués restent sous GPL, avec le code source |
| `iatexto-frontend/` (interface, application de bureau, visualiseur du paquet de résultats) et ce fichier README | [PolyForm Strict 1.0.0](iatexto-frontend/LICENSE.md), code disponible, **pas** open source | Usage non commercial uniquement (personnel, recherche, enseignement, institutions à but non lucratif et publiques) ; sans modification ni redistribution |
| `iatexto-docs/` (documentation) | [CC BY-NC 4.0](iatexto-docs/LICENSE.md) | Copier, redistribuer, traduire et adapter, avec attribution et sans fins commerciales |

Les bibliothèques et les données de tiers (y compris les dictionnaires
d’IRaMuTeQ, sous GNU GPL) conservent leurs propres licences : voir
[`THIRD-PARTY.md`](THIRD-PARTY.md). L’explication destinée aux utilisateurs de
l’application se trouve dans [Licence](iatexto-docs/fr/12-licenca.md).

## Auteur

Titulaire des droits : Yuri Sá Oliveira Sousa ([`AUTHORS.md`](AUTHORS.md)).
Financement et collaborations :
[`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md).
