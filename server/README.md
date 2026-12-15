# Serveur XERA1

L’API est un programme Express unique : `server/monetization-server.js`. En production, `api/router.js` la sert sur Vercel. En local, deux commandes depuis la racine :

```bash
npm install
npm run api     # API seule
npm start       # API et application construite (client/dist), port 5050
```

## Configuration

Copiez `.env.example` en `.env`. En production, ces variables se règlent dans Vercel. Ne publiez jamais une clé privée.

| Variables | Rôle | Sans elles |
| --- | --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Base de données | L’API ne fonctionne pas |
| `APP_BASE_URL` | Adresses autorisées à appeler l’API, séparées par des virgules | |
| `CRON_SECRET` | Protège les tâches planifiées | Elles répondent 503 |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_CONTACT_EMAIL` | Push dans les navigateurs | L’option n’est pas proposée |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Push Android et iOS | Pas de push dans l’application mobile |
| `OAUTH_TOKEN_ENCRYPTION_KEY` | Chiffre les accès GitHub, Notion, etc. | Clé dérivée de celle de Supabase : si Supabase change de clé, chacun doit relier ses outils à nouveau |
| `MAISHAPAY_*` | Encaissement | Pas de paiement |
| `KPAY_*` | Retraits automatiques | Retraits payés à la main (voir `MONETIZATION_README.md`) |
| `RETURN_REMINDER_EMAIL_*` | Envoi des e-mails (Resend ou webhook) | Pas d’e-mail |
| `BOT_VIDEO_API_KEY` | Images et vidéos Pexels des comptes automatisés | Images de remplacement |

## Base de données

Les migrations sont dans `supabase/migrations/`. Pour les appliquer :

```bash
supabase db push --dry-run   # montre ce qui va être fait
supabase db push
```

Appliquez-les avant de déployer un code qui en dépend.

## Notifications push

1. Générez les clés : `npx web-push generate-vapid-keys`. Gardez toujours la même paire : en changer oblige chaque personne à réactiver ses notifications.
2. Copiez-les dans Vercel, avec les variables Firebase pour l’application mobile.
3. Appliquez les migrations.

| Route | Rôle |
| --- | --- |
| `GET /api/push/config` | Clé publique |
| `POST` et `DELETE /api/push/subscribe` | Inscrit ou retire l’appareil de la personne connectée |
| `POST /api/push/test` | Envoie un essai sur ses propres appareils |
| `POST /api/push/dispatch` | Envoie les notifications en attente |

`server/push-service.js` choisit les destinataires, respecte les blocages et les conversations coupées, et garantit qu’une notification ne part qu’une fois (table `push_deliveries`). Sur Android, `google-services.json` vient du secret GitHub `ANDROID_GOOGLE_SERVICES_JSON_BASE64`.

## Tâches planifiées

Chaque appel doit porter l’en-tête `Authorization: Bearer <CRON_SECRET>`.

Vercel lance une fois par jour `/api/cron/daily` et `/api/cron/fata-worker`. L’offre Hobby n’accepte pas de fréquence plus élevée. Pour les traitements réguliers, utilisez un planificateur extérieur :

| Route | Fréquence conseillée |
| --- | --- |
| `GET /api/cron/send-reminders` (rappels push, aux heures `RETURN_REMINDER_HOURS`) | 10 minutes |
| `GET /api/cron/send-reminder-emails` | 10 minutes |
| `GET /api/cron/reconcile-payments` | 10 minutes |
| `GET /api/cron/sweep-subscriptions` | 1 heure |
| `GET /api/cron/sweep-kpay-payouts` (si KPay est activé) | 10 minutes |

Les comptes automatisés sont décrits dans `BOTS_SETUP.md`.
