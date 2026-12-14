# Messagerie XERA1 : fonctions mobiles

## Ce qui est implémenté

- Émojis dans le texte, GIF tendance/recherche et stickers GIPHY avec attribution.
- Réactions aux messages, partagées en temps réel.
- Partage volontaire d’une position ponctuelle, stockée dans le message et ouverte dans OpenStreetMap.
- Enregistrement, aperçu et envoi de notes vocales privées, limitées à 3 minutes et 15 Mo.
- Appels audio et vidéo WebRTC entre les deux membres d’une conversation, avec micro, caméra, raccrochage et retour haptique à l’appel entrant lorsque l’app est ouverte.
- Signaux d’appel transmis sur un canal Supabase privé réservé aux membres non bloqués de la conversation.

Les appels entrants ne réveillent pas encore l’application fermée ou en arrière-plan. Les notifications d’appel système (FCM/APNs), les conversations de groupe et le chiffrement de bout en bout restent à développer. Les messages et fichiers actuels restent protégés par les règles d’accès privées Supabase, mais cela ne constitue pas du chiffrement de bout en bout.

## Mise en service

1. Appliquer `supabase/migrations/20261214110000_dm_rich_messages.sql` sur le projet Supabase avant de déployer le client. La migration étend le modèle de message, le bucket audio et les réactions, puis autorise le topic privé `dm-call:<conversation_id>`.
2. Déployer le code serveur et le client sur Vercel.
3. Pour des appels fiables derrière les routeurs et réseaux mobiles, configurer un service TURN compatible avec le secret partagé TURN REST de coturn, puis ajouter dans Vercel :
   - `DM_TURN_URLS` : liste séparée par des virgules, par exemple `turn:turn.example.net:3478?transport=udp,turns:turn.example.net:5349`.
   - `DM_TURN_SHARED_SECRET` : le même `static-auth-secret` configuré sur le serveur TURN.

L’API `/api/dm-calls/ice-servers` vérifie la session Supabase et renvoie un identifiant TURN temporaire d’une heure signé côté serveur. La valeur partagée ne quitte jamais le serveur. Sans ces deux variables, le client essaie STUN seulement ; l’établissement d’appel dépend alors du réseau des deux personnes.

## Permissions mobiles

Android demande l’accès à la localisation uniquement au partage d’une position, et au micro ou à la caméra au démarrage d’un enregistrement/appel. Le workflow iOS ajoute les libellés système correspondants dans l’Info.plist généré. Les notes vocales ne sont pas téléversées tant que la personne ne les envoie pas.

GIPHY utilise `VITE_GIPHY_API_KEY` au build si cette variable est configurée ; le dépôt conserve aussi la clé publique déjà utilisée par les GIF de profil. Une clé GIPHY côté client est publique par nature et ne doit jamais servir de secret serveur.
