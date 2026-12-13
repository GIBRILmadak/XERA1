# API partenaires XERA1 — guide complet

Version du contrat : 2.0

Date de rédaction : 13 décembre 2026

Public : équipe XERA1 et intégrateurs partenaires

## 1. Résumé du service

L’API partenaires permet à plusieurs services externes d’intégrer XERA1 sans ajouter une branche de code spécifique à chaque entreprise. Un administrateur crée une fiche dans Administration → API partenaires, définit ses permissions, ses données demandées, son identité visuelle et ses limites, puis génère ses clés.

Le service couvre deux usages séparés :

- un partenaire consulte les projets que leur propriétaire a choisi de lui transmettre, puis suit ou traite leur soumission ;
- un site partenaire identifie XERA1 comme provenance du projet et affiche notre logo et un lien d’attribution.

Chaque partenaire a un identifiant immuable, une fiche de configuration et une ou plusieurs clés dédiées. Les permissions de la fiche posent le plafond du partenaire ; les permissions de chaque clé peuvent seulement réduire ce plafond.

## 2. État de livraison

Les migrations de base 20261213180000_general_partner_api.sql, 20261213190000_partner_api_sandbox.sql et 20261213200000_partner_review_lint_cleanup.sql ont été appliquées au projet Supabase XERA1 de production le 13 décembre 2026. Le lint SQL distant ne signale aucune erreur.

Le code du serveur, le client web et les pages de documentation sont fusionnés dans main par la PR #43 (commit 90752d71). Ils ne sont toutefois pas encore déployés sur xera1.xyz : le contrôle public de GET /api/v1/brand renvoie toujours 404, et cet environnement de travail n’a pas de session ni de jeton Vercel.

Le schéma de production est prêt, mais les nouvelles routes et interfaces ne sont pas encore actives pour les utilisateurs. Il faut publier la version de main dans le projet Vercel XERA1 puis vérifier GET /api/v1/brand avant d’annoncer la mise en service.

La fiche historique FindInRDC était déjà clôturée dans la base. La migration respecte ce statut définitif et ne la réactive pas. Il n’est pas possible de réutiliser son identifiant findinrdc ; une reprise du partenariat demanderait une nouvelle fiche avec un identifiant différent, après validation de l’accord. Les transmissions créateur restent désactivées et aucune clé FindInRDC de production n’a été remise.

## 3. Architecture et circulation d’une transmission

### 3.1 Enregistrement du partenaire

Dans le dashboard admin, une fiche décrit :

- le nom affiché, l’identifiant technique stable, l’adresse de contact et la description ;
- le site officiel, le logo et l’URL de confidentialité, tous en HTTPS ;
- la finalité précise du partage ;
- les catégories de données que le partenaire peut demander ;
- les portées API maximales ;
- la version du texte de consentement ;
- les limites de requêtes et l’état de la fiche.

La fiche a un état : en attente, actif, suspendu ou clôturé. Une fiche en attente ne peut pas recevoir de clé utilisable. La suspension bloque toutes ses clés à la prochaine requête. La clôture est définitive.

### 3.2 Transmission par le créateur

Sur un projet personnel actif, le créateur ouvre la liste des partenaires actifs, voit leur logo, leur site, la finalité et leur politique de confidentialité, puis choisit un partenaire.

L’écran affiche les catégories proposées par ce partenaire. Les informations principales du projet sont requises pour transmettre. Les autres catégories sont sélectionnées explicitement par le créateur :

- informations principales : titre, objectif et description ;
- progression : statut, étape, jalons et dernière mise à jour ;
- couverture : image publique du projet ;
- profil : nom public, avatar et lien de profil XERA1 ;
- message : texte facultatif écrit pour ce partenaire.

L’accord est envoyé au serveur avec le projet, le partenaire, les catégories choisies et la version affichée. Le serveur vérifie une deuxième fois que le partenaire accepte les transmissions, que la version est encore la bonne, que les catégories sont autorisées et couvertes par les permissions. Si la configuration a changé pendant l’écran, la demande est refusée et le créateur doit relire le consentement.

La base conserve une photographie du choix : champs partagés, version du consentement, compte ayant consenti, date et historique de transmission. Une nouvelle transmission après un refus, un retrait ou une demande de changements demande un nouvel accord.

### 3.3 Lecture côté partenaire

La clé est liée à un seul partenaire. Toutes les requêtes lisent l’identifiant d’intégration enregistré dans cette clé. La clé ne peut pas choisir un autre partenaire ou lire les projets d’une autre intégration.

Les réponses de l’API retirent tout champ que le propriétaire n’a pas partagé ou que la clé n’a pas reçu comme permission. Un changement de version du consentement rend les anciennes transmissions invisibles à l’API jusqu’à une nouvelle transmission consentie.

### 3.4 Décision éditoriale et progression XERA1

La décision du partenaire suit un état séparé de l’avancement du projet dans XERA1. L’API ne peut modifier ni le projet original, ni ses preuves, ni ses jalons, ni son statut de progression.

Chaque changement éditorial valide est enregistré avec son événement dans une transaction de base de données.

### 3.5 Retrait

Le créateur peut demander le retrait depuis XERA1. Dès cette demande, les routes API cessent de renvoyer le projet et le message du créateur ; seule l’information de retrait nécessaire au traitement reste visible. Le partenaire doit ensuite supprimer ses copies selon l’accord conclu.

XERA1 ne peut pas effacer une copie déjà téléchargée chez un partenaire. Le contrat de partenariat doit donc définir le délai d’effacement, les sauvegardes, le contact responsable et la confirmation de suppression.

## 4. Logo XERA1 et provenance

L’API offre une identité publique avec GET /api/v1/brand :

~~~json
{
  "brand": {
    "id": "xera1",
    "name": "XERA1",
    "attribution_label": "Projet partagé depuis XERA1",
    "home_url": "https://xera1.xyz",
    "logo_url": "https://xera1.xyz/icons/logo.png",
    "attribution_required": true
  }
}
~~~

Lorsqu’un projet est transmis, son objet contient aussi provenance avec le lien propre à sa page XERA1 :

~~~json
{
  "provenance": {
    "id": "xera1",
    "name": "XERA1",
    "attribution_label": "Projet partagé depuis XERA1",
    "home_url": "https://xera1.xyz",
    "logo_url": "https://xera1.xyz/icons/logo.png",
    "attribution_required": true,
    "project_url": "https://xera1.xyz/arc/PROJECT_UUID"
  }
}
~~~

Exemple d’affichage recommandé sur un site partenaire :

~~~html
<a href="https://xera1.xyz/arc/PROJECT_UUID" rel="noopener">
  <img src="https://xera1.xyz/icons/logo.png" alt="XERA1" width="24" height="24">
  Projet partagé depuis XERA1
</a>
~~~

Le site partenaire peut conserver son propre logo et son identité. La provenance indique simplement d’où vient le projet ; le partenaire décide de sa publication et XERA1 reste la source de son suivi. L’accord commercial final doit confirmer l’emplacement et la présentation de cette attribution.

## 5. Portées API

Les portées sont des droits serveur. Une réponse n’inclut pas de donnée simplement parce qu’une case a été cochée dans l’interface : le serveur contrôle la portée sur chaque route et à chaque champ.

| Portée | Effet |
| --- | --- |
| projects:read | Accéder aux transmissions et lire les champs principaux acceptés. |
| progress:read | Lire l’état de progression, l’étape, les jalons et leur date de mise à jour, si consentis. |
| media:read | Lire l’URL de couverture publique, si consentie. |
| profiles:read | Lire le nom public, l’avatar et le lien de profil, si consentis. |
| submissions:read | Lire l’état éditorial, la note de revue et le message créateur si ce champ a été accepté. |
| submissions:events:read | Lire séparément l’historique chronologique. |
| submissions:review | Faire avancer une soumission selon les transitions autorisées. |

Les portées sont combinées de manière restrictive : la fiche partenaire, la clé et le consentement du créateur doivent tous permettre le champ demandé.

## 6. Clés, stockage et cycle de vie

Une clé a le format reconnaissable xera_live_… ou xera_test_…. Elle contient un secret aléatoire de haute entropie. XERA1 stocke uniquement son empreinte SHA-256 ; le secret brut est montré une seule fois dans le dashboard au moment de la création ou de la rotation.

Le serveur recherche la clé par son préfixe public, compare son empreinte en temps constant, puis vérifie :

- son environnement, son expiration et sa révocation ;
- l’état actif de sa fiche partenaire ;
- la correspondance entre la fiche et l’identifiant d’intégration ;
- le sous-ensemble des portées et la limite de requêtes.

Chaque clé doit être conservée côté serveur dans un gestionnaire de secrets. Elle ne doit jamais être placée dans une application web publique, un dépôt Git, un binaire client ou un journal. Une clé différente par service et par environnement simplifie la révocation et limite l’impact d’une fuite. Après exposition ou départ d’un prestataire, révoquer immédiatement la clé et en créer une nouvelle.

La clé Supabase service_role n’est pas une clé partenaire. Elle donne des privilèges élevés sur la base et ne doit jamais être remise à une entreprise externe. XERA1 l’utilise uniquement dans ses serveurs pour exécuter les opérations protégées.

## 7. Sandbox et production

La base URL reste https://xera1.xyz/api/v1. C’est l’environnement inscrit dans la clé qui choisit les données :

- une clé test utilise uniquement des soumissions synthétiques de sandbox ;
- une clé live utilise les transmissions réelles dont le consentement correspond à la version actuelle.

Les fixtures sandbox vivent dans des tables distinctes, protégées par RLS, et ne contiennent aucun projet ou compte réel. Quatre exemples synthétiques couvrent une soumission reçue, un examen, une approbation et un retrait demandé. Le partenaire peut y tester les listes, les détails, les événements, la pagination, les portées et les transitions de revue.

Les réponses sandbox contiennent sandbox: true et les en-têtes X-XERA1-Environment: test et X-XERA1-Sandbox: true. Les vraies transmissions ne sont jamais copiées vers ces fixtures.

Créer une clé test dans l’administration, essayer toutes les routes et transitions nécessaires, puis créer une clé live seulement après validation du contrat. Les deux environnements ont leurs propres secrets et peuvent être révoqués séparément.

## 8. Limites et audit

Chaque clé reçoit une limite entre 1 et 600 requêtes par minute, plafonnée par le maximum configuré sur la fiche partenaire. Le compteur et son incrément sont conservés dans Supabase. Les réponses API incluent :

| En-tête | Description |
| --- | --- |
| X-RateLimit-Limit | Limite active de la clé. |
| X-RateLimit-Remaining | Requêtes restantes dans la fenêtre courante. |
| X-RateLimit-Reset | Heure Unix du prochain renouvellement. |
| Retry-After | Délai à respecter après HTTP 429. |
| X-Request-ID | Identifiant à transmettre au support XERA1. |

Les créations et changements de partenaires et de clés sont inscrits au journal admin. Les décisions des partenaires et les demandes de retrait ont aussi leur propre journal de soumission.

La v2 fonctionne en lecture périodique côté partenaire. Les webhooks sortants ne sont pas inclus ; le partenaire peut interroger GET /submissions avec un curseur et le filtre d’état.

## 9. Endpoints disponibles

Tous les chemins sont relatifs à https://xera1.xyz/api/v1. Sauf /health, /openapi.json et /brand, ils exigent Authorization: Bearer <clé>.

| Méthode | Chemin | Portée | Description |
| --- | --- | --- | --- |
| GET | /health | aucune | Contrôle de vie du processus. |
| GET | /openapi.json | aucune | Contrat machine OpenAPI 3.1. |
| GET | /brand | aucune | Nom, logo et règles d’attribution XERA1. |
| GET | /projects | projects:read | Projets partagés, sans détails éditoriaux. |
| GET | /submissions | submissions:read | Soumissions, états, réponses et pagination. |
| GET | /submissions/{id} | submissions:read | Détail d’une transmission du partenaire authentifié. |
| GET | /submissions/{id}/events | submissions:events:read | Journal paginé de la transmission. |
| PATCH | /submissions/{id} | submissions:review | Enregistrer une décision ou une référence. |

Paramètres GET /projects et GET /submissions :

- limit : entier de 1 à 100, défaut 25 ;
- cursor : valeur opaque renvoyée par la page précédente ;
- status sur /submissions : submitted, under_review, approved, changes_requested, rejected, published ou withdrawal_requested.

Ne pas fabriquer ou décoder cursor. Quand has_more vaut true, envoyer next_cursor tel quel.

## 10. Workflow et transitions

| État actuel | États suivants autorisés |
| --- | --- |
| submitted | under_review, approved, changes_requested, rejected |
| under_review | approved, changes_requested, rejected |
| changes_requested | under_review, approved, rejected |
| approved | published |
| withdrawal_requested | withdrawn |
| published, rejected, withdrawn | aucun changement partenaire |

Un PATCH invalide renvoie HTTP 409 avec INVALID_STATUS_TRANSITION. Une décision de publication n’altère pas l’état de progression XERA1.

Exemple de PATCH pour signaler le début d’examen :

~~~sh
curl -X PATCH 'https://xera1.xyz/api/v1/submissions/SUBMISSION_UUID' \
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"status":"under_review","review_note":"Dossier en cours d’examen."}'
~~~

## 11. Pagination et exemple d’intégration

Exemple de lecture :

~~~sh
curl 'https://xera1.xyz/api/v1/submissions?limit=25&status=submitted' \
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY" \
  -H 'Accept: application/json'
~~~

Exemple Node :

~~~js
const response = await fetch(
  'https://xera1.xyz/api/v1/submissions?limit=25&status=submitted',
  { headers: { Authorization: `Bearer ${process.env.XERA_PARTNER_API_KEY}` } }
);

if (!response.ok) {
  const problem = await response.json();
  throw new Error(`XERA1 API ${problem.error.code}: ${problem.error.message}`);
}

const page = await response.json();
~~~

Les endpoints de projets et de soumissions sont paginés par date et identifiant. Le journal utilise un curseur numérique. Conserver la valeur de curseur telle que renvoyée par XERA1.

## 12. Erreurs

| HTTP | Code courant | Action |
| --- | --- | --- |
| 400 | INVALID_CURSOR, INVALID_REVIEW | Corriger la requête ou le corps JSON. |
| 401 | API_KEY_INVALID, API_KEY_EXPIRED | Vérifier le gestionnaire de secrets et l’expiration. |
| 403 | INSUFFICIENT_SCOPE, API_PARTNER_INACTIVE | Demander au contact XERA1 de vérifier la fiche et les portées. |
| 404 | SUBMISSION_NOT_FOUND | Vérifier l’identifiant et l’intégration de la clé. |
| 409 | INVALID_STATUS_TRANSITION | Recharger l’état avant de réessayer. |
| 429 | RATE_LIMIT_EXCEEDED | Respecter Retry-After. |
| 503 | DATA_UNAVAILABLE | Réessayer avec temporisation et journaliser request_id. |

Les erreurs protégées incluent un code stable, un message lisible, un identifiant de requête et un lien vers la documentation.

## 13. Onboarding recommandé

### Avant l’accès

1. Identifier le nom légal et technique de l’entreprise, un contact responsable et les domaines officiels.
2. Décrire précisément ce que le partenaire veut faire des projets reçus.
3. Publier sa politique de confidentialité et confirmer ses délais de conservation, sa sécurité et son contact de suppression.
4. Valider ensemble les champs, l’affichage du logo XERA1, les états éditoriaux, le processus d’effacement et la personne autorisée à utiliser chaque clé.
5. Créer la fiche en attente et activer uniquement les portées nécessaires.

### Pendant l’intégration

6. Créer une clé test limitée aux routes et portées requises.
7. Tester les erreurs, la pagination, les permissions, les changements d’état et le scénario de retrait.
8. Garder les journaux sans secret ni données personnelles inutiles.
9. Confirmer que l’application partenaire stocke la clé uniquement côté serveur.

### Passage en production

10. Faire valider l’accord de partage et le rendu de la provenance XERA1.
11. Activer la fiche et créer une clé live dédiée.
12. Remettre le secret via un gestionnaire ou un canal sécurisé convenu, jamais par dépôt Git ou messagerie non sécurisée.
13. Vérifier la première transmission volontaire avec son propriétaire et documenter le plan de rotation.

## 14. Points encore à décider avec chaque partenaire

- Accord de traitement et rôles de chaque équipe en matière de données ;
- durée de conservation, sauvegardes et délai après demande de retrait ;
- critères de sélection et champs supplémentaires réellement nécessaires ;
- emplacement et format de la provenance XERA1 sur le site partenaire ;
- URL externe ou identifiant stable après publication ;
- fréquence d’interrogation et besoin éventuel de webhooks ;
- collecte de dons, encaissement, remboursements et attribution des fonds.

La v2 ne fournit pas de collecte de dons, de traitement de paiement, ni de webhooks. Le code de réduction d’un abonnement XERA1 est indépendant de l’API partenaire et d’un éventuel financement de projet.
