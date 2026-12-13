# Activité PreMiD XERA1

Cette activité utilise l’**identifiant d’application Discord** de la capture comme `clientId`. La clé publique affichée à côté sert à vérifier les signatures de requêtes Discord et PreMiD ne l’utilise pas : elle n’est donc pas recopiée ici.

L’activité affiche seulement des états généraux de navigation publique. Elle s’efface sur les pages de connexion, messagerie, réglages, créateur, administration et autres pages de compte. Elle ne lit ni ne publie les noms de profil, titres de publications, noms de projets, recherches ou identifiants présents dans les URL. Aucun bouton de présence n’est ajouté.

## Identifiant Discord du propriétaire requis

Le fichier `metadata.json` de PreMiD exige l’**identifiant utilisateur Discord** de l’auteur. Il est différent de l’identifiant d’application de la capture. Remplace `DISCORD_USER_ID_REQUIRED` dans `metadata.json` par l’identifiant Discord du responsable XERA1 avant de lancer la validation PreMiD ou de proposer publiquement l’activité. Le code de présence utilise déjà l’identifiant d’application de la capture.

## Essai local

1. Installe l’application PreMiD et son extension navigateur, puis laisse Discord Desktop ouvert.
2. Place ce dossier `XERA1` dans le dépôt PreMiD Activities sous `websites/X/XERA1`.
3. Active le mode développeur d’activités dans l’extension PreMiD.
4. Depuis le dépôt Activities, lance `npx pmd dev "XERA1"`, puis visite une page publique prise en charge de XERA1.

Le format et la configuration sont décrits dans la documentation PreMiD : [première activité](https://docs.premid.app/v1/guide/first-activity.html), [métadonnées](https://docs.premid.app/v1/guide/metadata.html) et [classe Presence](https://docs.premid.app/v1/guide/presence-class.html).
