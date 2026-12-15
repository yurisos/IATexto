---
label: "Installation et données"
kicker: "IATexto"
keywords: "configuration requise installation windows portable 7z mémoire ram disque téléchargement modèle de langue userdata dossier de l'application projets exporter importer nouvelle version hf_cache torch libérer de l'espace rouvrir projet dossier du projet"
---

## Configuration requise

| Élément | Minimum | Recommandé |
| --- | --- | --- |
| Système | Windows 10 ou 11, 64 bits | Windows 11 |
| Mémoire (RAM) | 8 Go | 16 Go |
| Espace libre sur le disque | 4 Go | 6 Go ou plus |
| Carte graphique | Pas nécessaire | · |
| Internet | Pour télécharger l'application et les modèles de langue et, si l'option est activée, pour rechercher de nouvelles versions | · |

L'application occupe environ 1,6 Go après l'extraction. Les modèles SBERT (0,5 à 1,4 Go) et Qwen3-Embedding (environ 1,2 Go) sont téléchargés une seule fois, à la première exécution de l'Étape 05 avec chacun d'eux. LSA et Doc2Vec ne demandent pas de téléchargement.

## Installation (Windows)

IATexto est une application portable : elle n'a pas d'installateur et n'écrit rien hors de son propre dossier.

1. Téléchargez `IATexto-<version>-win-x64.7z` sur www.iatexto.com.br.
2. Extrayez le fichier dans un dossier avec permission d'écriture, comme *Documents*. Dans des dossiers protégés, comme *Program Files*, les projets ne peuvent pas être enregistrés.
3. Ouvrez **IATexto.exe** dans le dossier extrait.
4. Si Windows affiche « Windows a protégé votre ordinateur », utilisez *Informations complémentaires* › *Exécuter quand même*, car l'application n'a pas encore de signature numérique.

## Où se trouvent les données

Les projets, les modèles téléchargés et les préférences se trouvent dans le dossier `userdata`, à l'intérieur du dossier de l'application, de sorte que déplacer ou supprimer le dossier de l'application déplace ou supprime les projets. La mise à jour par l'application elle-même (**Paramètres › Mises à jour**) transfère les projets, les modèles téléchargés, la prise en charge du GPU et les préférences vers la nouvelle version. **Exporter le projet** et **Importer**, dans l'écran des projets, transfèrent un projet vers un autre dossier ou un autre ordinateur. Le dossier des projets peut être modifié dans **Paramètres**.

**Libérer de l'espace**, dans l'écran des projets, supprime les résultats traités d'un projet et conserve le corpus et la configuration.

## Rouvrir un projet

À la réouverture d'un projet, les étapes terminées sont restaurées depuis le disque, sans nouveau traitement. Le bouton 📁 à côté du nom du projet ouvre son dossier.
