---
label: "Confidentialité"
kicker: "À propos"
keywords: "confidentialité protection des données rgpd données personnelles secret confidentialité local hors ligne sans internet réseau corpus entretiens comité d'éthique télémétrie collecte suivi mise à jour téléchargement modèle serveur"
---

IATexto traite tout **sur votre ordinateur**. Le corpus, les variables, les
projets et les résultats ne sont jamais envoyés à aucun serveur, ni à l'auteur
de l'application ni à des tiers. Il n'y a ni compte, ni inscription, ni télémétrie, ni collecte
de données d'usage.

## Résumé

| Quoi | Quitte votre ordinateur ? |
|---|---|
| Corpus, textes et variables | Jamais |
| Projets, modèles, tableaux, graphiques et réseaux | Jamais, sauf si vous exportez les résultats et les partagez avec d'autres personnes |
| Usage de l'application (clics, étapes, temps d'utilisation, erreurs) | Jamais : l'application n'a pas de télémétrie |
| Journal des événements et logs | Jamais : ils restent dans le dossier de l'application |
| Demande de téléchargement d'un modèle de langue | Seulement la première fois que vous utilisez le modèle |
| Demande de téléchargement de la prise en charge du GPU | Seulement si vous activez le GPU |
| Recherche d'une nouvelle version | Seulement si la vérification est activée ou quand vous cliquez sur vérifier |

## Traitement local

Toutes les étapes s'exécutent sur votre machine : la lecture du corpus, le
prétraitement, les représentations sémantiques, la modélisation thématique, les
statistiques et les réseaux. Le moteur d'analyse est un programme portable local
qui ne communique qu'avec l'interface, par une adresse interne de l'ordinateur
lui-même (`127.0.0.1`). Il n'est pas accessible par le réseau, pas même pour d'autres
ordinateurs du même réseau.

Les projets se trouvent dans le dossier que vous choisissez, ou dans le dossier `userdata` de
l'application. Aucune copie n'est faite ailleurs.

## Quand l'application utilise internet

Il n'y a que trois situations et aucune n'envoie de donnée ou d'information de votre
ordinateur ou du corpus :

- **Modèle de langue** (Étape 05, SBERT ou Qwen3-Embedding) : la première
  fois qu'un modèle est utilisé, l'application le télécharge depuis Hugging Face
  (`huggingface.co`). Ensuite, il reste conservé dans le dossier de
  l'application.
- **Prise en charge du GPU** : si vous activez le GPU dans les Paramètres, l'application
  télécharge PyTorch depuis le serveur officiel (`download.pytorch.org`).
- **Mises à jour** : l'application consulte le site d'IATexto
  (`iatexto.com.br`) ou GitHub, à l'ouverture, si cette option est activée, et
  quand vous cliquez sur vérifier. La nouvelle version est téléchargée depuis GitHub
  (`github.com`) seulement après votre confirmation.

Comme pour tout téléchargement sur internet, le site qui fournit le fichier
(Hugging Face, PyTorch, GitHub ou le site d'IATexto) enregistre l'adresse IP de la connexion.
GitHub compte aussi combien de fois chaque fichier a été téléchargé, sans identifier
qui l'a téléchargé.

Les liens vers le site et vers des pages externes s'ouvrent dans votre navigateur et suivent la
politique de confidentialité de chaque site.

## Utiliser sans internet

Avec les modèles déjà téléchargés, IATexto fonctionne entièrement sans connexion. Les
représentations LSA et Doc2Vec ne téléchargent rien et l'application fonctionne hors ligne
dès la première utilisation. La vérification des mises à jour peut être désactivée dans
Paramètres › Mises à jour.

## Données sensibles

- **Le paquet de résultats et les rapports** exportés contiennent des extraits des textes
  (les documents caractéristiques de chaque thème).
- **Le Journal du projet**, copié par le bouton **Copier**, peut contenir des
  extraits du corpus cités dans des avertissements.
- **La protection des fichiers** (mot de passe, chiffrement du disque, copies de
  sauvegarde) est celle du système : IATexto n'ajoute ni ne retire de protection.
