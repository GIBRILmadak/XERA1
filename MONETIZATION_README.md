# Monétisation

Ce guide décrit le code actuel. Les montants font partie du contrat avec les membres : si vous en changez un, modifiez aussi les CGU (`client/src/lib/legal/cgu.js`) et la page Abonnements. Le test `tests/legal-documents.test.js` compare une partie de ces valeurs.

## Où se trouve le code

| Rôle | Fichier |
| --- | --- |
| Plans, prix et questions fréquentes | `client/src/pages/Plans.jsx` |
| Solde, compte de retrait et historique | `client/src/pages/CreatorSpace.jsx` |
| Fenêtre de paiement | `client/src/vendor/mobile-money-modal.js`, ouverte par `client/src/services/payments.js` |
| Droit de recevoir des soutiens | `canReceiveSupport` (`client/src/lib/planEntitlements.js`) et `canUserReceiveSupport` (serveur) |
| Multiplicateurs de visibilité | `client/src/services/feedAlgo.js` |
| Commission, abonnements et retraits | `server/monetization-server.js` |
| Encaissement MaishaPay | `server/payment/` |

## Règles en vigueur

| Plan | Par mois | Soutiens |
| --- | --- | --- |
| Standard | 2,99 $ | non |
| Medium | 7,99 $ | dès l’activation |
| Pro | 14,99 $ | dès l’activation |
| Elite | 40 $ | à partir de 1 000 abonnés, ou si `is_monetized` est vrai |
| Vérification d’une page pro | 25 $ | sans objet |

- Le paiement annuel donne 20 % de réduction. Un code partenaire aussi, sur Medium, Pro et Elite.
- XERA1 garde 25 % de chaque soutien (`SUPPORT_COMMISSION_RATE`).
- Un créateur qui a payé avec un code partenaire reçoit 70 % au lieu de 75 % : 5 % vont au partenaire.
- Un retrait est de 5 $ au minimum, et 5 $ restent sur le solde (`WITHDRAWAL_MIN_USD`).

## Routes principales

- `GET /api/monetization/overview` : solde, compte de retrait et historique.
- `POST /api/monetization/payout-settings` : enregistre le compte Mobile Money.
- `POST /api/monetization/withdrawals` : demande de retrait.
- `GET /api/admin/withdrawal-requests` et `POST /api/admin/withdrawal-requests/status` : suivi par l’équipe.
- `GET /api/admin/subscription-payments`, puis `/confirm` et `/fail` : paiements d’abonnement en attente.

## Configuration

- Encaissement : variables `MAISHAPAY_*`, décrites dans `.env.example`.
- Retraits à la main (par défaut) : chaque demande attend dans Administration > Retraits. L’équipe envoie l’argent par Mobile Money, puis note la référence de l’opérateur. Un refus demande un motif, que le créateur peut lire.
- Retraits automatiques : mettez `KPAY_PAYOUTS_ENABLED=1` et remplissez `KPAY_PUBLIC_KEY`, `KPAY_SECRET_KEY` et `KPAY_PAYOUT_CURRENCIES` (un objet JSON : code pays KPay → devise).
