# XERA1 — application mobile

L’application mobile partage l’interface React du site et l’emballe avec Capacitor. Android est la plateforme prioritaire ; le même socle est préparé pour iOS.

## Construire l’application sur GitHub

- **Android** : le workflow `APK Android (Capacitor)` démarre après un push sur `main` ou `refonte-react` qui touche `client/**`. Dans **Actions**, télécharge l’artefact `XERA1-1.0.<numéro>-debug.apk`. GitHub le conserve sept jours. L’APK de production peut être signé quand les secrets de signature Android sont configurés.
- Pour les notifications Android en arrière-plan, ajoute `ANDROID_GOOGLE_SERVICES_JSON_BASE64` aux secrets GitHub (JSON Firebase encodé en base64) et configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` et `FIREBASE_PRIVATE_KEY` côté serveur. Sans ces deux configurations, l’APK se construit, mais FCM ne peut pas inscrire l’appareil ni envoyer de push.
- **iOS** : lance manuellement `Build XERA1 iOS (simulateur)` dans **Actions → Run workflow**. Le résultat est `XERA1-iOS-Simulator.zip`, conservé sept jours. Il contient une app de simulateur non signée, pas un IPA installable sur iPhone.

Pour distribuer l’app sur un iPhone ou l’App Store, il faudra ensuite configurer la signature Apple (certificat, profil et compte développeur) dans GitHub Actions.

## Interface et préférences

- Les illustrations sont des fichiers `.lottie` locaux, chargés à la demande avec `@lottiefiles/dotlottie-react`. Les posters fixes s’affichent si l’appareil demande une réduction des animations ou si le lecteur n’est pas encore chargé.
- Les auteurs, les fiches d’origine et les licences sont listés dans [`public/animations/CREDITS.md`](public/animations/CREDITS.md).
- Les thèmes sombre, clair et automatique sont enregistrés sur l’appareil.
- Sur Android et iOS, le retour haptique est activé au départ ; les sons de commande et d’alerte restent désactivés jusqu’à ce que la personne les active dans **Réglages → Expérience mobile**. Les sons d’alerte concernent les nouveaux messages et notifications détectés lorsque l’app est ouverte.
- Les notifications push Android demandent une autorisation depuis **Réglages → Expérience mobile**. Les jetons FCM sont enregistrés par une route serveur authentifiée et supprimés lors de la désactivation ou de la déconnexion.
- La zone de saisie des messages suit le clavier natif ; la barre de navigation conserve les zones sûres de l’écran.

## Développement local

```sh
npm ci
npm run dev
```

La compilation Web utilisée par les builds natifs se fait avec `npm run build`. Les workflows synchronisent ensuite le bundle React avec Capacitor avant de compiler la plateforme.
