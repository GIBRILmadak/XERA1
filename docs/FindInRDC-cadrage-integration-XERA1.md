# XERA1 × FindInRDC
## Cadrage de l’intégration API partenaire — v1

**Version de travail :** 1.0<br>
**Date :** 13 décembre 2026<br>
**Statut :** proposition technique à valider conjointement avant déploiement.

## 1. Objectif du partenariat

XERA1 accompagne les créateurs pendant la construction de leurs projets grâce à un parcours de progression, des jalons et des preuves. FindInRDC met en avant des projets sélectionnés et peut leur donner de la visibilité, qu’ils soient encore en développement ou déjà terminés.

L’intégration envisagée permettrait au créateur de transmettre volontairement son projet depuis XERA1. FindInRDC examinerait ensuite la proposition et déciderait de la présenter sur sa plateforme. Si le projet peut recevoir des dons, le parcours de collecte et le rattachement des fonds au projet restent à définir avec les deux équipes.

Les décisions éditoriales de FindInRDC ne changent pas la progression du projet dans XERA1.

## 2. Parcours envisagé

1. Le propriétaire choisit **Transmettre à FindInRDC** dans XERA1 et autorise le partage des informations affichées.
2. FindInRDC consulte la soumission par l’API et l’examine.
3. FindInRDC indique l’état de la revue : examen, modifications demandées, approbation, refus ou publication.
4. Le créateur suit l’état depuis son projet XERA1. Il peut retirer la soumission avant publication et la transmettre de nouveau si elle est refusée, retirée ou si des changements sont demandés.
5. Si le projet est publié, FindInRDC peut renvoyer une référence externe ou l’URL de publication.

## 3. Ce que XERA1 a déjà préparé

Le socle API, le dashboard partenaires et l’interface de documentation sont préparés sur la branche de livraison. Les trois migrations Supabase sont appliquées au projet XERA de production. **Le nouveau serveur et l’interface ne sont pas encore déployés ; la fiche FindInRDC est en attente de validation et aucune clé n’a été remise à FindInRDC.**

### Fonctionnalités préparées

- Transmission explicite par le propriétaire d’un projet personnel actif, avec consentement sur les données partagées.
- Consultation de l’état de transmission par le créateur et retrait avant publication.
- API serveur-à-serveur à clés dédiées, permissions séparées, secrets affichés une seule fois, rotation, révocation, expiration facultative, limite par clé et journal d’audit.
- Isolement des données par intégration : une clé ne lit que les projets transmis à son identifiant d’intégration.
- Transitions éditoriales enregistrées avec un événement d’audit dans la même transaction.
- Documentation web XERA1 et spécification OpenAPI 3.1 préparées.

### Endpoints partenaires préparés

Base URL prévue : `https://xera1.xyz/api/v1`.

| Méthode | Route | Permission | Usage |
| --- | --- | --- | --- |
| `GET` | `/health` | Aucune | Vérifier que le processus API répond. |
| `GET` | `/openapi.json` | Aucune | Lire la spécification technique OpenAPI. |
| `GET` | `/projects` | `projects:read` | Lire les projets transmis, sans détails éditoriaux. |
| `GET` | `/submissions` | `submissions:read` | Lister les soumissions et leur état éditorial. |
| `GET` | `/submissions/{id}` | `submissions:read` | Lire une soumission et les informations publiques du projet. |
| `GET` | `/submissions/{id}/events` | `submissions:read` | Lire l’historique des décisions. |
| `PATCH` | `/submissions/{id}` | `submissions:review` | Enregistrer une décision FindInRDC. |

### Informations projet disponibles dans la v1 préparée

Le contrat actuel prévoit le titre, l’objectif, la description, l’état d’avancement XERA1, l’étape, les jalons, l’image de couverture et le nom/avatar publics du créateur. Le créateur peut ajouter un message facultatif à FindInRDC.

L’API ne prévoit pas de partager l’adresse e-mail, les messages privés, les identifiants de paiement ou l’identité des donateurs.

### États éditoriaux proposés

| État | Signification proposée |
| --- | --- |
| `submitted` | Le créateur a transmis le projet. |
| `under_review` | FindInRDC examine le projet. |
| `changes_requested` | FindInRDC demande des modifications. |
| `approved` | FindInRDC accepte le projet pour publication. |
| `rejected` | FindInRDC ne retient pas cette soumission. |
| `published` | FindInRDC a publié le projet. |
| `withdrawn` | Le créateur a retiré la soumission avant publication. |

Ces états et leurs transitions sont une proposition à confirmer par FindInRDC.

## 4. Réponses attendues de FindInRDC

Merci de préciser les éléments ci-dessous afin de finaliser le contrat d’intégration.

### A. Données et critères de sélection

1. Les informations projet listées dans ce document sont-elles suffisantes pour examiner et présenter un projet ?
2. Quelles informations supplémentaires sont nécessaires : catégorie, localisation, secteur, équipe, budget, calendrier, liens publics ou autres ?
3. Certaines informations proposées ne doivent-elles pas être transmises ou affichées ?
4. Quels projets peuvent être soumis : projets en développement, projets terminés, ou les deux ? Avez-vous des critères particuliers d’éligibilité ou des pièces justificatives nécessaires ?

### B. Revue et publication

1. Les états éditoriaux proposés correspondent-ils à votre processus réel ? Quels états ou transitions faut-il ajouter, retirer ou renommer ?
2. Qui, chez FindInRDC, peut faire avancer une soumission et publier la décision ?
3. Souhaitez-vous joindre une note au créateur lors d’une demande de modifications ou d’un refus ?
4. Après publication, pouvez-vous fournir une URL publique ou un identifiant FindInRDC stable ? Quel format préférez-vous ?
5. Une soumission refusée ou retirée peut-elle être présentée de nouveau, et sous quelles conditions ?

### C. Fonctionnement technique

1. FindInRDC peut-il appeler les endpoints XERA1 pour récupérer les nouvelles soumissions et leurs mises à jour (mode de lecture périodique) ? Quelle fréquence serait adaptée ?
2. La mise à jour du statut par `PATCH` répond-elle à vos besoins ? Avez-vous besoin de notifications automatiques de XERA1 (webhooks) ? Les webhooks ne sont pas inclus dans la v1 préparée.
3. Qui sera le contact technique FindInRDC pour la revue du contrat et les essais ?
4. Avez-vous un environnement de préproduction pour effectuer les essais ? XERA1 ne dispose pas encore d’un bac à sable partenaire isolé.
5. Quel processus sécurisé souhaitez-vous utiliser pour remettre et faire tourner la clé API de production ? La clé ne sera transmise qu’après validation du contrat et via un canal sécurisé convenu.

### D. Dons et financement des projets

La v1 préparée ne collecte pas les dons et ne fournit pas de solde ou de transaction de don par projet. Les soutiens actuellement gérés par XERA1 sont rattachés à un créateur, pas à une cagnotte dédiée à un projet.

Pour définir le futur parcours, merci d’indiquer :

1. Quelle plateforme encaisserait les dons : FindInRDC, XERA1 ou un prestataire tiers ?
2. Comment le don serait-il affecté sans ambiguïté à un projet XERA1 ?
3. Qui serait responsable du versement au porteur du projet et du suivi des remboursements ou annulations ?
4. Quelles informations de suivi sont nécessaires dans chaque plateforme : identifiant de transaction, montant, devise, statut ou date ?
5. Le même parcours doit-il fonctionner pour un projet en développement et un projet terminé ?

Le code de réduction partenaire déjà présent dans le parcours d’abonnement XERA1 est distinct de cette collecte et ne règle pas le financement d’un projet.

## 5. Décisions à valider ensemble

| Sujet | Proposition XERA1 | Réponse FindInRDC |
| --- | --- | --- |
| Champs transmis | Informations publiques du projet et message facultatif du créateur | À compléter |
| Projets éligibles | Projets personnels actifs, en développement ou terminés | À confirmer |
| États éditoriaux | `submitted`, `under_review`, `changes_requested`, `approved`, `rejected`, `published` | À confirmer |
| Mode de consultation | FindInRDC lit l’API XERA1 avec une clé dédiée | À confirmer |
| Notifications | Aucun webhook dans la v1 préparée | À confirmer si nécessaire |
| Référence de publication | URL ou identifiant externe FindInRDC | À préciser |
| Collecte de dons | Hors périmètre de la v1 préparée | Modèle à définir |
| Environnement d’essai | Aucun bac à sable XERA1 disponible actuellement | À convenir |

## 6. Étapes suivantes proposées

1. FindInRDC répond aux questions des sections 4 et 5.
2. Les deux équipes valident les champs, les états éditoriaux et les règles de publication.
3. Les équipes choisissent séparément le modèle de collecte et de versement des dons.
4. XERA1 finalise le contrat, la migration et les contrôles de mise en production.
5. Les équipes réalisent un essai convenu, puis échangent une clé de production par un canal sécurisé.

## 7. Documentation technique

- Documentation intégrée à XERA1 : `/docs/api/partenaires`.
- Contrat OpenAPI 3.1 prévu : `GET /api/v1/openapi.json`.
- Guide détaillé : `docs/partner-api.md` dans le dépôt XERA1.

Ce document est une base de discussion. Les endpoints et clés mentionnés sont préparés localement ; ils ne doivent pas être utilisés en production avant le déploiement et la remise officielle d’une clé.
