# XERA1 × FindInRDC
## Proposition d’intégration partenaire — version de travail 2.0

Date de rédaction : 13 décembre 2026

Statut : document de discussion. Les deux équipes doivent valider les données, la finalité, les délais de conservation, la procédure de retrait et le flux éditorial avant toute activation de production.

## 1. But du partenariat

XERA1 aide les créateurs à construire et suivre leurs projets. FindInRDC peut examiner des projets proposés et choisir ceux qu’il veut mettre en avant sur son site.

Le créateur choisit volontairement s’il transmet un projet. Le suivi de progression reste dans XERA1 ; la décision éditoriale reste à FindInRDC. La transmission ne publie pas automatiquement un projet et ne déclenche pas de collecte de dons.

## 2. Parcours proposé au créateur

1. Le propriétaire d’un projet personnel actif choisit un partenaire dans l’écran de partage XERA1.
2. L’écran montre le logo, le site, la finalité du partage, la politique de confidentialité et la version du consentement.
3. Le créateur sélectionne les catégories facultatives de données à transmettre. Les informations principales du projet sont nécessaires à la transmission.
4. Le créateur confirme le partage. XERA1 enregistre les champs choisis, l’identifiant du créateur, la version du consentement et la date.
5. FindInRDC lit uniquement les transmissions destinées à son intégration et choisit un état éditorial conforme aux transitions convenues.
6. Le créateur peut suivre cet état dans XERA1. Il peut aussi demander un retrait.

## 3. Catégories proposées

| Catégorie | Champs | État |
| --- | --- | --- |
| Informations principales | Titre, objectif, description | Nécessaires pour transmettre |
| Progression XERA1 | Statut, étape, jalons, mise à jour | Le créateur choisit |
| Couverture | Image publique du projet | Le créateur choisit |
| Profil public | Nom public, avatar, lien du profil XERA1 | Le créateur choisit |
| Message pour FindInRDC | Message rédigé pour cette transmission | Facultatif et choisi par le créateur |

L’API n’expose pas l’adresse e-mail, les messages privés, les données de paiement, l’identité des donateurs ou les preuves privées. Les réponses retirent les champs qui n’ont pas été autorisés par le créateur ou par les permissions de la clé.

## 4. Présentation de la provenance XERA1

La réponse projet fournit un objet provenance contenant :

- le nom XERA1 ;
- l’image du logo XERA1 ;
- le texte « Projet partagé depuis XERA1 » ;
- le lien XERA1 de ce projet ;
- un indicateur précisant que l’attribution doit être conservée.

Présentation suggérée : afficher le logo avec un lien vers la page du projet XERA1 à côté de l’indication de provenance. FindInRDC conserve sa propre identité et son logo pour le contenu éditorial qu’il publie.

Les deux équipes doivent confirmer ensemble l’emplacement, la taille et le libellé visible sur FindInRDC. Le logo doit être chargé depuis l’URL canonique fournie par l’API plutôt que copié depuis une source inconnue.

## 5. Portées d’accès proposées

| Portée | Accès |
| --- | --- |
| projects:read | Projets transmis et informations principales consenties |
| progress:read | Progression, étape, jalons et date de mise à jour |
| media:read | Couverture publique consentie |
| profiles:read | Profil public consenti |
| submissions:read | État éditorial et message transmis pour FindInRDC |
| submissions:events:read | Historique des décisions |
| submissions:review | Enregistrer les décisions permises |

Une clé peut recevoir moins de droits que la fiche FindInRDC. La clé de lecture n’a pas besoin de porter submissions:review si les responsabilités sont réparties entre plusieurs services.

## 6. États éditoriaux à confirmer

| État | Signification proposée |
| --- | --- |
| submitted | Le créateur a transmis le projet |
| under_review | FindInRDC l’examine |
| changes_requested | FindInRDC demande des changements ou des précisions |
| approved | FindInRDC accepte la proposition de publication |
| rejected | FindInRDC ne retient pas la proposition |
| published | FindInRDC a publié le projet |
| withdrawal_requested | Le créateur demande le retrait des données |
| withdrawn | FindInRDC confirme le retrait de ses copies |

Transitions prévues : submitted vers under_review, approved, changes_requested ou rejected ; under_review vers approved, changes_requested ou rejected ; changes_requested vers under_review, approved ou rejected ; approved vers published ; withdrawal_requested vers withdrawn.

La progression XERA1 ne change pas avec un état éditorial FindInRDC.

## 7. Retrait et conservation

Lorsqu’un créateur demande le retrait, XERA1 cesse immédiatement de renvoyer le contenu du projet et le message à l’API. Le statut de demande reste visible au partenaire pour qu’il sache qu’il doit effacer sa copie.

Le serveur ne peut pas supprimer une copie déjà téléchargée, ni garantir à distance l’effacement des sauvegardes de FindInRDC. L’accord doit déterminer :

- le délai maximum de suppression après la demande ;
- le traitement des sauvegardes et archives ;
- la personne de contact en cas de retrait ;
- la manière dont FindInRDC confirme la suppression ;
- les exceptions de conservation à préciser au créateur.

La version du consentement et la date sont conservées dans XERA1 pour pouvoir retrouver le choix accepté.

## 8. Sandbox et clés API

La sandbox XERA1 utilise la même base URL que la production, mais une clé test séparée. Cette clé n’accède qu’à des fixtures synthétiques stockées dans des tables différentes. Elle permet de tester les soumissions, les états, la pagination, l’historique, les permissions et les décisions sans voir ou modifier un projet réel.

Une clé live ne devrait être créée et remise qu’après validation des points suivants :

- l’identité du partenaire et les responsables techniques ;
- la finalité, les catégories et la durée de conservation ;
- les libellés du consentement ;
- la présentation de la provenance ;
- les états éditoriaux et la politique de retrait ;
- le stockage serveur de la clé et son processus de rotation.

Le secret de la clé est affiché une fois seulement. La clé service_role Supabase n’est pas une clé partenaire et ne doit jamais être communiquée à FindInRDC.

## 9. Questions à trancher avec FindInRDC

### Sélection et publication

1. Les catégories proposées suffisent-elles pour évaluer et présenter les projets ?
2. Quelles catégories ou critères publics sont réellement nécessaires ?
3. Acceptez-vous les projets encore en construction, les projets terminés, ou les deux ?
4. Qui peut changer les états et quelle note doit être envoyée au créateur ?
5. Après publication, quelle URL ou référence stable pouvez-vous renvoyer ?

### Traitement des données

1. Quel délai de conservation est appliqué aux projets transmis et aux projets refusés ?
2. Sous quel délai une demande de retrait est-elle exécutée ?
3. Les sauvegardes et exports sont-ils supprimés selon le même délai ?
4. Quel contact répond au créateur en cas de question ou de demande ?
5. Quelle politique de confidentialité doit être liée depuis l’écran XERA1 ?

### Exploitation technique

1. Quel contact technique testera les routes et recevra la clé ?
2. Quelle fréquence de lecture des nouvelles soumissions convient à FindInRDC ?
3. Le mode de lecture périodique suffit-il ? Les webhooks ne font pas partie de la version actuelle.
4. Quelle adresse doit recevoir les alertes opérationnelles et de rotation de clé ?
5. Quel emplacement d’attribution XERA1 doit être utilisé sur une page de projet FindInRDC ?

### Dons et financement

Les dons sont hors périmètre de cette API. Aucun montant, paiement, bénéficiaire ou transaction n’est transmis. Avant une intégration de collecte, les équipes devront décider qui encaisse, comment les fonds sont affectés, quelles commissions existent, qui gère les remboursements et quel identifiant de projet relie les deux systèmes.

## 10. État technique de XERA1

Le socle généralisé, les permissions, les champs de consentement, la provenance et les tables de sandbox sont appliqués au projet Supabase XERA1 de production. Le lint SQL distant ne signale aucune erreur. L’interface créateur, le dashboard admin généralisé, les routes mises à jour et cette version de la documentation sont fusionnés dans main par la PR #43 (commit 90752d71), mais ne sont pas encore déployés sur xera1.xyz. Le contrôle public GET /api/v1/brand renvoie toujours 404 et l’environnement de travail n’a pas de session ni de jeton Vercel.

La fiche historique FindInRDC est en état « clôturé » dans la base, état définitif. La migration a conservé ce statut au lieu de rouvrir l’intégration. Aucun nouveau projet n’est accepté et aucune clé de production n’a été remise. Si les deux équipes confirment le partenariat, il faudra enregistrer une nouvelle fiche sous un identifiant technique différent après avoir validé l’accord, les champs et le processus de retrait.

## 11. Étapes convenues proposées

1. FindInRDC répond aux questions de la section 9.
2. Les équipes adaptent le texte de finalité, les champs et les règles à la réalité de l’intégration.
3. Les deux équipes valident la présentation XERA1 et l’accord sur le retrait.
4. XERA1 publie les routes, l’interface et la documentation ; les migrations de production sont déjà appliquées.
5. FindInRDC teste avec une clé sandbox.
6. Les équipes confirment le résultat, puis un administrateur crée la nouvelle fiche partenaire, active l’acceptation des projets et émet une clé live dédiée.
