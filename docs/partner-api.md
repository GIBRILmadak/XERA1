# API partenaires XERA1 — v1

L’API partenaires XERA1 est une interface serveur-à-serveur. Sa première intégration permet à un créateur de transmettre un projet à FindInRDC, puis à FindInRDC de l’examiner et d’enregistrer sa décision éditoriale.

Un projet n’est visible par une intégration qu’après l’accord explicite de son propriétaire. La progression du projet dans XERA1 reste indépendante de son état éditorial chez FindInRDC.

La page intégrée à XERA1 est disponible à `/docs/api/partenaires`. Le contrat machine-readable est accessible à `GET /api/v1/openapi.json`.

## Environnements et base URL

Base URL de production : `https://xera1.xyz/api/v1`.

La v1 n’a pas de bac à sable distinct. Les clés de test ne sont pas acceptées par le plan de données de production. Pour un environnement de test, XERA1 doit provisionner un projet Supabase, un endpoint et des données isolés.

Toutes les requêtes partenaires protégées doivent utiliser HTTPS et porter l’en-tête `Authorization: Bearer <clé>`.

## Démarrage rapide

1. Dans **Administration → API partenaires**, créez une fiche partenaire avec un nom, un identifiant permanent, un contact facultatif, les permissions maximales et les limites.
2. Gardez la fiche **En attente** pendant la revue. Activez-la après avoir validé l’identité et le besoin du partenaire. Une fiche suspendue coupe immédiatement toutes ses clés.
3. Créez une clé liée à la fiche, avec uniquement les permissions requises. Copiez le secret lorsqu’il est affiché une fois et rangez-le dans le gestionnaire de secrets du serveur partenaire.
4. Envoyez une première requête :

```sh
curl 'https://xera1.xyz/api/v1/projects?limit=25' \
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY" \
  -H 'Accept: application/json'
```

Exemple Node.js :

```js
const response = await fetch(
  'https://xera1.xyz/api/v1/submissions?limit=25&status=submitted',
  { headers: { Authorization: `Bearer ${process.env.XERA_PARTNER_API_KEY}` } }
);

if (!response.ok) {
  const problem = await response.json();
  throw new Error(`XERA1 API ${problem.error.code}: ${problem.error.message}`);
}

const page = await response.json();
```

## Authentification et clés

Les fiches partenaires et leurs clés sont gérées dans l’administration XERA1, onglet **API partenaires**. L’identifiant permanent (`integration_slug`) est unique et ne peut pas être changé ou réattribué après création. Chaque fiche définit les permissions maximales, une limite par défaut et un plafond ; une clé ne peut pas dépasser ces règles. Les clés disposent aussi d’une date d’expiration facultative.

Les administrateurs peuvent créer, modifier, activer, suspendre et clôturer une fiche sans modifier le code. La clôture est définitive. Les actions sur les partenaires et les clés apparaissent dans le journal d’administration. La suspension prend effet dès la prochaine requête de la clé.

XERA1 génère un secret aléatoire de haute entropie, n’en conserve que l’empreinte SHA-256 et n’affiche le secret brut qu’à sa création ou à sa rotation. Il ne peut pas être récupéré ensuite.

Le partenaire doit :

- conserver la clé dans un gestionnaire de secrets côté serveur ;
- utiliser une clé différente par service ;
- ne jamais placer une clé dans le navigateur, une application mobile, un dépôt source ou des logs ;
- révoquer immédiatement toute clé exposée et mettre à jour son secret après rotation.

Une clé révoquée ou expirée ne peut plus appeler les endpoints protégés. Les secrets nouvellement créés ou renouvelés reçoivent `Cache-Control: no-store`.

## Permissions

| Permission | Accès |
| --- | --- |
| `projects:read` | Lire les informations de projets transmis à cette intégration. Le champ de soumission ne contient que son identifiant. |
| `submissions:read` | Lire les états éditoriaux, les notes, les références et l’historique des décisions. |
| `submissions:review` | Faire avancer une soumission dans les transitions éditoriales permises. |

Les permissions sont vérifiées endpoint par endpoint. Les champs éditoriaux sont disponibles sur `/submissions` et ses routes de détail, pas sur `/projects`.

## Format général des réponses

Les endpoints partenaires protégés renvoient du JSON. Les réponses comportent un identifiant `request_id`; le même identifiant est transmis dans l’en-tête `X-Request-ID`. Il peut être communiqué au support XERA1.

Les réponses protégées portent également `Cache-Control: no-store`. Les erreurs utilisent la forme suivante :

```json
{
  "error": {
    "code": "INSUFFICIENT_SCOPE",
    "message": "Cette clé ne possède pas le droit submissions:read.",
    "request_id": "REQUEST_UUID",
    "documentation_url": "https://xera1.xyz/docs/api/partenaires#erreurs"
  }
}
```

Les dates sont au format ISO 8601. Les identifiants des projets et soumissions sont des UUID.

## Référence des endpoints

Les chemins ci-dessous sont relatifs à `https://xera1.xyz/api/v1`.

| Méthode | Chemin | Permission | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Aucune | Vérifie que le processus API répond ; ne teste pas Supabase. |
| `GET` | `/openapi.json` | Aucune | Renvoie le contrat OpenAPI 3.1. |
| `GET` | `/projects` | `projects:read` | Liste les projets transmis à l’intégration. |
| `GET` | `/submissions` | `submissions:read` | Liste les soumissions et leurs états éditoriaux. |
| `GET` | `/submissions/{id}` | `submissions:read` | Lit une soumission et son projet. |
| `GET` | `/submissions/{id}/events` | `submissions:read` | Lit le journal paginé des décisions. |
| `PATCH` | `/submissions/{id}` | `submissions:review` | Enregistre une décision éditoriale. |

### `GET /health`

Endpoint public de contrôle de vie. Réponse :

```json
{ "ok": true, "api": "XERA1 Partner API", "version": "v1" }
```

Une réponse positive signifie que le processus API répond ; elle ne garantit pas l’accès à la base de données.

### `GET /openapi.json`

Endpoint public qui renvoie la spécification OpenAPI 3.1 de la v1.

### `GET /projects`

Renvoie les projets explicitement transmis à l’intégration identifiée par la clé. La soumission associée ne contient que son identifiant ; les informations éditoriales nécessitent `submissions:read` sur les routes `/submissions`.

Paramètres de requête :

| Paramètre | Type | Défaut | Description |
| --- | --- | --- | --- |
| `limit` | Entier, 1 à 100 | `25` | Nombre maximum d’éléments. |
| `cursor` | Chaîne opaque | Aucun | Curseur renvoyé par la page précédente. |

Chaque objet contient `submission` et `project`. Le projet comprend son titre, son objectif, sa description, l’état d’avancement XERA1, l’étape, les jalons, la couverture, la date de mise à jour et le nom/avatar public du créateur. Il ne contient pas l’e-mail ni les messages privés.

Exemple de réponse (champs raccourcis) :

```json
{
  "data": [{
    "submission": { "id": "SUBMISSION_UUID" },
    "project": {
      "id": "PROJECT_UUID",
      "title": "Exemple de projet",
      "goal": "Objectif du projet",
      "description": "Description publique…",
      "progress_status": "in_progress",
      "stage": "prototype",
      "milestones": [],
      "cover_url": null,
      "updated_at": "2026-12-12T10:30:00+00:00",
      "creator": { "id": "USER_UUID", "name": "Nom public", "avatar": null }
    }
  }],
  "pagination": { "limit": 25, "has_more": false, "next_cursor": null },
  "request_id": "REQUEST_UUID"
}
```

### `GET /submissions`

Renvoie les projets transmis avec leurs informations éditoriales. Paramètres : `limit` (1 à 100, défaut `25`), `cursor` et `status`.

Le filtre `status` accepte `submitted`, `under_review`, `approved`, `changes_requested`, `rejected` ou `published`. Les soumissions retirées ne sont pas incluses dans la liste.

L’objet `submission` contient son identifiant, son état courant, le message facultatif du créateur, la référence externe et les dates de transmission, de revue et de publication. Le journal complet est disponible séparément avec `/submissions/{id}/events`.

### `GET /submissions/{id}`

Renvoie une soumission précise et son projet. La clé doit appartenir à la même intégration que la soumission. La réponse utilise `data.submission` et `data.project`; elle inclut la note de revue actuelle lorsqu’elle existe. Une soumission inconnue ou appartenant à une autre intégration renvoie `404 SUBMISSION_NOT_FOUND`.

### `GET /submissions/{id}/events`

Renvoie le journal chronologique d’une soumission. Paramètres : `limit` (1 à 100, défaut `50`) et `cursor` (identifiant numérique de l’événement précédent). Les événements exposent le type d’acteur, l’état précédent et suivant, la note éventuelle et la date.

Exemple :

```sh
curl 'https://xera1.xyz/api/v1/submissions/SUBMISSION_UUID/events?limit=50' \
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY" \
  -H 'Accept: application/json'
```

### `PATCH /submissions/{id}`

Enregistre une décision FindInRDC. Le corps JSON exige `status` et accepte `review_note` (2 000 caractères maximum) et `external_reference` (255 caractères maximum).

```sh
curl -X PATCH 'https://xera1.xyz/api/v1/submissions/SUBMISSION_UUID' \
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"status":"under_review","review_note":"Dossier en cours d’examen."}'
```

La réponse `200` contient la soumission mise à jour dans `data` et le `request_id`. La décision et son événement d’audit sont enregistrés dans la même transaction.

## Pagination

Les endpoints `/projects` et `/submissions` utilisent une pagination par curseur, ordonnée par date de transmission et identifiant. Cette combinaison évite de sauter des résultats ayant la même date.

1. Appelez la route avec `limit` (par exemple `25`).
2. Si `pagination.has_more` vaut `true`, récupérez `pagination.next_cursor`.
3. Renvoyez cette valeur dans `cursor` à l’appel suivant. Ne la décodez pas et ne la construisez pas vous-même.

```sh
curl 'https://xera1.xyz/api/v1/submissions?limit=25&cursor=CURSEUR_RENVOYE' \
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY"
```

La pagination des événements est chronologique et utilise un curseur numérique propre au journal.

## Workflow éditorial

Le statut éditorial FindInRDC et la progression XERA1 sont indépendants. L’API partenaire ne peut pas modifier les preuves, les jalons ni la progression du projet.

| État | Signification |
| --- | --- |
| `submitted` | Le créateur a transmis le projet. |
| `under_review` | FindInRDC examine la soumission. |
| `changes_requested` | FindInRDC demande des modifications. Le créateur peut transmettre de nouveau le projet. |
| `approved` | FindInRDC accepte le projet pour publication. |
| `published` | FindInRDC indique que le projet est publié. État terminal. |
| `rejected` | FindInRDC refuse la soumission. Le créateur peut la transmettre de nouveau. |
| `withdrawn` | Le créateur a retiré la soumission avant publication. |

Transitions appliquées par `PATCH` :

| État actuel | États suivants autorisés |
| --- | --- |
| `submitted` | `under_review`, `approved`, `changes_requested`, `rejected` |
| `under_review` | `approved`, `changes_requested`, `rejected` |
| `changes_requested` | `under_review`, `approved`, `rejected` |
| `approved` | `published` |
| `published` | Aucun ; état terminal. |
| `rejected`, `withdrawn` | Aucune transition partenaire ; le créateur peut transmettre le projet de nouveau. |

Une transition interdite renvoie `409 INVALID_STATUS_TRANSITION`.

## Routes de transmission utilisées par le client XERA1

Ces routes sont réservées à l’application XERA1. Elles utilisent la session Bearer du membre, et non une clé partenaire.

| Méthode | Chemin | Fonction |
| --- | --- | --- |
| `GET` | `/api/partner-submissions/{project_id}` | Lire l’état FindInRDC d’un projet personnel appartenant au membre. |
| `POST` | `/api/partner-submissions` | Transmettre un projet personnel actif avec une note facultative. |
| `POST` | `/api/partner-submissions/{project_id}/withdraw` | Retirer la soumission avant publication. |

Corps de `POST /api/partner-submissions` : `{ "project_id": "PROJECT_UUID", "note": "Message facultatif" }`. Le serveur vérifie l’identité du membre et la propriété du projet. Les soumissions sont écrites avec leur événement d’audit de façon atomique.

## Limites de requêtes

La limite est configurable par clé, entre 1 et 600 requêtes par minute. Le serveur utilise une fenêtre fixe d’une minute dans Supabase.

Les réponses protégées incluent :

| En-tête | Signification |
| --- | --- |
| `X-RateLimit-Limit` | Limite configurée par minute. |
| `X-RateLimit-Remaining` | Requêtes restantes dans la fenêtre courante. |
| `X-RateLimit-Reset` | Horodatage Unix (secondes) du prochain renouvellement. |
| `Retry-After` | Délai en secondes à respecter après un `429`. |

## Erreurs et reprise

| HTTP | Code courant | Action |
| --- | --- | --- |
| `400` | `INVALID_STATUS`, `INVALID_CURSOR`, `INVALID_REVIEW`, `STATUS_FILTER_UNSUPPORTED` | Corriger les paramètres ou le corps. |
| `401` | `API_KEY_INVALID`, `API_KEY_EXPIRED` | Vérifier la clé et son expiration. |
| `403` | `INSUFFICIENT_SCOPE`, `API_KEY_ENVIRONMENT`, `API_PARTNER_INACTIVE`, `API_KEY_POLICY` | Vérifier les permissions et le statut du partenaire. |
| `404` | `SUBMISSION_NOT_FOUND` | Vérifier l’identifiant et l’intégration. |
| `409` | `INVALID_STATUS_TRANSITION` | Relire l’état courant et appliquer une transition permise. |
| `429` | `RATE_LIMIT_EXCEEDED` | Attendre `Retry-After`. |
| `503` | `API_UNAVAILABLE`, `DATA_UNAVAILABLE`, `EVENTS_UNAVAILABLE` | Réessayer avec un délai progressif et conserver le `request_id`. |

Les endpoints partenaires ne définissent pas de clé d’idempotence. Si une requête `PATCH` expire côté réseau, consultez l’état et le journal avant de la renvoyer.

## Données, paiements et fonctionnalités hors périmètre

Les informations transmises sont les données publiques du projet prévues dans l’écran de consentement, ainsi que le message facultatif du créateur. L’API n’expose ni e-mail, ni messages privés, ni identifiants de paiement, ni identité des donateurs.

La v1 ne fournit pas de webhooks, de bac à sable, d’endpoint de don, de solde de collecte ou de paiement de donateur. Les transactions de soutien actuelles sont rattachées à un créateur et ne constituent pas une cagnotte affectée à un projet.

Les migrations Supabase CLI sont conservées dans `supabase/migrations/` et doivent être appliquées dans l’ordre des versions. Les trois migrations du service partenaire ont été appliquées sur le projet XERA de production le 13 décembre 2026. Les premières associent les clés existantes à leurs fiches sans perdre leur fonctionnement ; la troisième crée la fiche FindInRDC en attente et bloque les transmissions jusqu’à validation et activation.

La fiche FindInRDC est ajoutée en attente si elle n’existe pas. Les nouvelles transmissions de projets restent fermées jusqu’à ce que le contrat soit validé et qu’un administrateur active explicitement la fiche. Cette activation est également vérifiée dans la transaction SQL de création de soumission.

Les codes de réduction partenaires existants s’appliquent au parcours d’abonnement XERA1. Ils ne sont pas envoyés par cette API.

Avant de remettre une clé de production à FindInRDC, les deux équipes doivent valider les champs transmis, les transitions éditoriales, le format des références externes et le futur parcours des dons.
