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
supabase/migrations/    Migrations de la base de données (source de vérité)
sql/                    Anciens scripts SQL, gardés pour mémoire
tests/                  Tests automatisés
client/public/          Icônes, manifeste et service worker (sw.js)
docs/screenshots/       Captures d’écran utilisées dans ce README
```

Toute l’interface se trouve dans `client/`. L’ancienne interface (pages `.html`, `js/`, `css/`) a été supprimée. Ses adresses `.html` redirigent toujours vers les routes React (`vercel.json`) : des e-mails déjà envoyés, des notifications et le retour de paiement s’en servent. Gardez ces redirections.

Les textes légaux se modifient dans `client/src/lib/legal/`, et leur traduction dans `client/src/lib/legal/en/` : le test `tests/legal-documents.test.js` vérifie que les deux versions ont les mêmes sections, liens et montants. L’identité de l’éditeur se complète dans `publisher.js`.

## Langue : français ou anglais

L’application suit la langue du navigateur ou du téléphone. Une autre langue que le français ou l’anglais donne l’anglais. Chaque personne peut choisir dans Réglages > Langue.

Écrivez les textes en français dans le code, comme d’habitude. Leur traduction va dans `client/src/locales/en.json` : `client/i18n-plugin.mjs` fait le lien pendant la construction. La page d’administration reste en français.

```bash
cd client
npm run i18n:check   # liste les textes sans traduction
```

- Une valeur qui change s’écrit `{0}`, `{1}`… dans le dictionnaire.
- Une valeur enregistrée en base reste en français : entourez-la de `untranslated()` et affichez-la avec `translateMessage()` (voir `client/src/lib/i18n.js`).

## Notifications push

Le navigateur utilise Web Push (`client/public/sw.js`, `client/src/services/webPush.js`) et l’application mobile utilise Firebase (`client/src/services/nativePush.js`). `server/push-service.js` envoie les deux. Les textes sont dans `client/src/lib/notificationText.mjs`. Configuration : voir `server/README.md`.

## Aperçu des liens partagés

Un lien de profil, de publication, de projet, de page pro ou de live collé dans WhatsApp ou LinkedIn montre son image. `api/page.js` ajoute les balises au HTML de l’application, `server/link-preview.js` choisit le titre, le texte et l’image. Les images sont converties en JPEG par Vercel (`images` dans `vercel.json`), car ces réseaux lisent mal le WebP. Si l’adresse du stockage change, modifiez aussi `remotePatterns`.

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

Les utilisateurs Medium, Pro ou Elite actifs peuvent choisir un GIF tendance ou rechercher sur GIPHY pour leur avatar et leur bannière. L’application utilise une clé GIPHY publique côté navigateur ; elle est intégrée au bundle client et n’est pas un secret serveur. Une clé de développement peut la remplacer via `VITE_GIPHY_API_KEY` dans `client/.env.local`. Les GIF importés sont limités à 8 Mo.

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
npm run api     # API seule
npm start       # API et application construite (client/dist), sur le même port
```

Les intégrations disponibles sont GitHub, Notion, Google Cloud, Discord, GitLab et Linear. Configurez les variables `*_CLIENT_ID` et `*_CLIENT_SECRET` du fournisseur dans `.env`; enregistrez son callback `{OAUTH_CALLBACK_BASE_URL}/api/auth/<outil>/callback`. Discord ne lit que l’identité, GitLab ne synchronise que des dépôts publics et les mises à jour Linear restent privées par défaut. La synchronisation Figma est désactivée.

Appliquez les migrations de `supabase/migrations/` avec la CLI Supabase : `supabase db push --dry-run` pour les voir, puis `supabase db push`. Un GIF d’avatar ou de bannière demande un abonnement Medium, Pro ou Elite actif (ou en période de grâce).

Certains écrans ou intégrations peuvent également nécessiter les migrations SQL correspondantes et la configuration de leurs fournisseurs externes.

## Données et sécurité

XERA s’appuie sur Supabase pour l’authentification et les données de l’application. Les secrets serveur doivent rester côté serveur ; les valeurs d’environnement locales ne doivent pas être commitées. Le mode démo utilise des données de démonstration et est désactivé hors développement.

## Liens

- Application : [xera1.xyz](https://xera1.xyz)
- Explorer : [xera1.xyz/explorer](https://xera1.xyz/explorer)
- Documentation : [docs.xera1.xyz](https://docs.xera1.xyz/)
- Dépôt : [GIBRILmadak/XERA1](https://github.com/GIBRILmadak/XERA1)
