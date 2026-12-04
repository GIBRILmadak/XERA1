# XERA1

> **Proof of Building** — documentez ce que vous construisez et montrez votre progression, preuve après preuve.

XERA1 est une plateforme pour les développeurs, créateurs, étudiants et équipes qui veulent structurer leurs projets, partager leurs avancées et rendre leur travail visible.

**[Ouvrir XERA1](https://xera1.xyz)** · **[Explorer les projets](https://xera1.xyz/explorer)** · **[Documentation](https://docs.xera1.xyz/)**

<p align="center">
  <img src="image.png" alt="Logo fusée XERA1" width="160">
</p>

## Captures d’écran

Captures des pages publiques de XERA1 sur ordinateur.

<p align="center">
  <img src="docs/screenshots/accueil.png" alt="Page d’accueil de XERA1 avec sa présentation et un aperçu du fil" width="49%">
  <img src="docs/screenshots/explorer.png" alt="Explorateur XERA1 avec les bâtisseurs et projets en cours" width="49%">
</p>

## Ce que vous pouvez faire

- **Créer un ARC** pour définir un projet, son objectif et ses jalons.
- **Publier des preuves** de progression : avancées, obstacles ou pauses, avec texte et médias.
- **Suivre le parcours d’un projet** et consulter ses preuves, son état et ses jalons.
- **Découvrir des builders et des projets** grâce à l’explorateur et à la recherche.
- **Échanger et suivre l’activité** avec le fil, les abonnements, les messages et les notifications.
- **Utiliser les espaces complémentaires** de XERA : pages professionnelles, statistiques, lives, abonnements et Challenge Fata.
- **Relier GitHub** pour afficher sur son profil un calendrier annuel de contributions, personnalisé avec les couleurs et le style du profil.

## Technologies

| Partie | Technologies |
| --- | --- |
| Application web | React, Vite, React Router |
| Interface | CSS, Material Symbols Rounded |
| Authentification et données | Supabase (Auth, PostgreSQL, Realtime) |
| API et services | Node.js, Express |
| Application mobile | Capacitor pour Android |
| Déploiement | Vercel |

## Organisation du dépôt

```text
client/                 Application React principale
  src/pages/            Écrans et routes
  src/components/       Composants d’interface réutilisables
  src/services/         Accès aux données, API et intégrations
  src/styles/           Styles de l’application
server/                 API Express, paiements et services serveur
sql/                    Schémas et migrations de base de données
tests/                  Tests automatisés
icons/                  Ressources graphiques
docs/screenshots/       Captures d’écran utilisées dans ce README
```

Le dépôt contient encore les pages et scripts historiques à sa racine pour conserver les intégrations partagées. Les anciennes URL `.html` redirigent vers les routes React ; le client situé dans `client/` est l’application web actuelle.

## Lancer le client en local

Prérequis : Node.js 22 et npm.

```bash
cd client
npm install
npm run dev
```

Vite démarre le client en développement. Pour utiliser les données de démonstration locales, lancez-le avec :

```bash
VITE_DEMO=1 npm run dev
```

Le mode démo est réservé au développement et ne remplace pas une configuration Supabase de production.

### GIF de profil

Les utilisateurs Medium, Pro ou Elite actifs peuvent choisir un GIF tendance ou rechercher sur GIPHY pour leur avatar et leur bannière. Pour activer cette recherche en local, demandez une clé API publique sur [GIPHY Developers](https://developers.giphy.com/), copiez `client/.env.example` vers `client/.env.local`, puis renseignez `VITE_GIPHY_API_KEY`. Redémarrez Vite après configuration. Cette clé est envoyée au navigateur et n’est pas un secret serveur. Les GIF importés sont limités à 8 Mo.

### Construire et vérifier le client

Depuis `client/` :

```bash
npm run build
npm run lint
```

### Services serveur

Les services Express nécessitent leurs variables d’environnement et les secrets Supabase. Consultez `.env.example` pour les noms des variables, créez un fichier `.env` local et ne publiez jamais de clés privées ou de secrets.

Depuis la racine du dépôt, après installation des dépendances serveur :

```bash
npm install
npm run api
```

Les intégrations disponibles sont GitHub, Notion, Google Cloud, Discord, GitLab et Linear. Configurez les variables `*_CLIENT_ID` et `*_CLIENT_SECRET` du fournisseur dans `.env`; enregistrez son callback `{OAUTH_CALLBACK_BASE_URL}/api/auth/<outil>/callback`. Discord ne lit que l’identité, GitLab ne synchronise que des dépôts publics et les mises à jour Linear restent privées par défaut. La synchronisation Figma est désactivée.

Appliquez les migrations SQL dans l’ordre chronologique, notamment `sql/20261202220000_github_activity_visibility.sql`, `sql/20261203100000_external_oauth_account_metadata.sql`, `sql/20261203120000_arc_collaboration_rls.sql`, `sql/20261204120000_profile_gif_subscription_guard.sql` et `sql/20261204140000_profile_gif_active_subscription.sql`. Cette dernière exige un abonnement Medium, Pro ou Elite actif (ou en période de grâce) pour téléverser ou enregistrer un GIF d’avatar ou de bannière.

Certains écrans ou intégrations peuvent également nécessiter les migrations SQL correspondantes et la configuration de leurs fournisseurs externes.

## Données et sécurité

XERA s’appuie sur Supabase pour l’authentification et les données de l’application. Les secrets serveur doivent rester côté serveur ; les valeurs d’environnement locales ne doivent pas être commitées. Le mode démo utilise des données de démonstration et est désactivé hors développement.

## Liens

- Application : [xera1.xyz](https://xera1.xyz)
- Explorer : [xera1.xyz/explorer](https://xera1.xyz/explorer)
- Documentation : [docs.xera1.xyz](https://docs.xera1.xyz/)
- Dépôt : [GIBRILmadak/XERA1](https://github.com/GIBRILmadak/XERA1)
