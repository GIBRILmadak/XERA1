# Configuration Android : Google et notifications

L'application Android garde ses formulaires XERA1 dans l'app. Le bouton Google utilise le sélecteur de compte natif Android, puis échange le jeton avec Supabase. La première configuration Google Cloud et Firebase reste à faire une fois.

## Connexion Google native

1. Ouvrir le projet Google Cloud qui contient déjà le client OAuth Web utilisé par le fournisseur Google de Supabase.
2. Dans **Google Auth Platform / Clients** (ou **API et services / Identifiants**), créer un client OAuth de type **Android**.
3. Renseigner le nom du paquet `com.xera.app` et l'empreinte SHA-1 de signature de l'APK debug GitHub :

   ```text
   8B:CF:DA:A7:71:10:F7:8A:BC:50:54:EC:97:A6:42:43:7D:80:C2:70
   ```

   La clé privée de test est conservée dans les secrets GitHub Actions et le workflow signe chaque APK debug avec cette même clé. Ne pas publier cette clé de test sur le Play Store.
4. Garder le client **Web** déjà associé au fournisseur Google Supabase. L'application l'utilise pour obtenir un jeton accepté par Supabase; l'identifiant est public et intégré au client mobile.
5. Pour une future version Play Store, ajouter également l'empreinte SHA-1 du certificat **Play App Signing** au client Android de Google.

Après création du client Android, le sélecteur système peut prendre quelques minutes avant d'accepter l'application. Aucun identifiant Android supplémentaire n'est requis dans le code.

## Notifications push FCM

La permission Android seule affiche les notifications locales autorisées. Pour recevoir des messages quand l'app est fermée, Firebase Cloud Messaging doit aussi être configuré côté application et côté serveur.

1. Dans le projet Firebase/Google Cloud associé, ajouter une application Android avec le paquet `com.xera.app`, puis télécharger `google-services.json`.
2. Depuis le dépôt `GIBRILmadak/XERA1`, créer le secret GitHub `ANDROID_GOOGLE_SERVICES_JSON_BASE64` sans ajouter le fichier JSON au dépôt :

   ```bash
   base64 < google-services.json | tr -d '\n' | gh secret set ANDROID_GOOGLE_SERVICES_JSON_BASE64 -R GIBRILmadak/XERA1
   ```

3. Dans les variables d'environnement du projet Vercel, configurer le compte de service Firebase utilisé par l'API serveur : `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` et `FIREBASE_PRIVATE_KEY`. Redéployer les fonctions serveur après leur ajout.
4. Une fois le secret GitHub présent, chaque build Android embarque la configuration Firebase. Réinstaller l'APK, autoriser les notifications dans Android et activer l'option dans **Réglages → Expérience mobile**.

Les secrets de signature de test `ANDROID_DEBUG_KEYSTORE_BASE64`, `ANDROID_DEBUG_KEYSTORE_PASSWORD` et `ANDROID_DEBUG_KEY_PASSWORD` sont déjà configurés dans GitHub Actions. Le workflow n'affiche ni la clé ni son mot de passe.

## Limite de la validation locale

Le dépôt contient les changements et le build web a été compilé. Un appareil Android n'était pas connecté pour valider la fenêtre native, le retour OAuth et les notifications sur un téléphone réel. Le build Android de CI doit aussi être récupéré pour vérifier la compilation native; le diagnostic d'un éventuel arrêt Android demande le journal Logcat du téléphone si le problème persiste.
