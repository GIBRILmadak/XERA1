/**
 * Politique de confidentialité.
 *
 * Chaque ligne décrit un traitement réel du code. Si vous ajoutez un prestataire,
 * une donnée ou une durée de conservation, complétez les tableaux ci-dessous.
 * Même format de blocs que cgu.js. Traduction à tenir à jour : ./en/confidentialite.js.
 *
 * Bases légales (Code du numérique, RDC) : articles 192 et 196 (consentement),
 * 201 et 202 (transfert hors du pays), 209 à 216 (droits), 220 (information),
 * 239 (délais), 244 (violation de données), 247 (mineurs), 249 et 251 (recours).
 */
export default {
  slug: 'privacy',
  path: '/privacy',
  icon: 'shield_person',
  tab: 'Confidentialité',
  title: 'Politique de confidentialité',
  updated: '14 décembre 2026',
  intro: 'Cette politique explique quelles données XERA1 utilise, pourquoi, avec qui elles sont partagées, et comment vous gardez la main.',
  summary: [
    'Vos publications et vos projets sont publics. Vos messages ne le sont pas.',
    'Nous ne vendons pas vos données. Nous n’utilisons ni cookie publicitaire, ni outil de mesure d’audience.',
    'Votre numéro de carte bancaire ne passe jamais par nos serveurs.',
    'Nos prestataires stockent vos données hors de la République démocratique du Congo.',
    'Vous pouvez demander une copie de vos données, leur correction ou leur effacement. Nous répondons sous 30 jours.',
  ],
  sections: [
    {
      id: 'responsable',
      title: 'Qui est responsable de vos données',
      blocks: [
        'XERA1 décide comment vos données sont utilisées et en est responsable. Pour toute question ou demande, écrivez à [hello@xera1.xyz](mailto:hello@xera1.xyz).',
        { publisher: true },
      ],
    },
    {
      id: 'donnees',
      title: 'Les données que nous utilisons',
      blocks: [
        {
          table: {
            head: ['Catégorie', 'Ce que cela contient'],
            rows: [
              ['Compte', 'Adresse e-mail, nom, mode de connexion (mot de passe ou Google), dates d’acceptation des CGU et de cette politique. Votre mot de passe est stocké sous une forme que personne ne peut lire.'],
              ['Profil', 'Photo, bannière, titre, présentation, réseaux sociaux, réglages d’apparence et de confidentialité, domaine choisi à l’arrivée. Pays, province et ville si vous les ajoutez.'],
              ['Publications', 'Textes, réponses, images, vidéos, projets, étapes, hashtags et mentions. Informations C2PA lues dans vos fichiers, par exemple l’usage d’une intelligence artificielle.'],
              ['Activité', 'Membres et pages que vous suivez, encouragements, publications vues ou masquées, notifications, score d’élan.'],
              ['Invitations et défis', 'Personne qui vous a invité, projets dont vous êtes témoin, école et ville choisies pour les défis.'],
              ['Visites de profil', 'Profil visité, jour et écran d’origine, quand vous êtes connecté. Gardés 90 jours.'],
              ['Messages', 'Textes, pièces jointes, dates d’envoi et de lecture, blocages et signalements.'],
              ['Lives', 'Titre, réglages, présence dans un live et messages du chat. XERA1 n’enregistre pas la vidéo.'],
              ['Pages professionnelles', 'Informations de la page, besoins de recrutement, certifications, et demandes de contact (nom, entreprise, e-mail).'],
              ['Paiements', 'Plan, montant, devise, date, statut et références. Pour votre numéro Mobile Money, seulement une empreinte et les trois derniers chiffres.'],
              ['Retraits', 'Nom du titulaire, opérateur et numéro complet du compte Mobile Money qui reçoit l’argent.'],
              ['Outils reliés', 'Identifiant du compte relié, autorisations d’accès chiffrées et activité synchronisée, comme votre calendrier GitHub.'],
              ['Notifications push', 'Adresse technique fournie par votre navigateur ou votre téléphone, langue, fuseau horaire et choix de notification. Seulement si vous les activez.'],
              ['Données techniques', 'Adresse IP, type d’appareil et de navigateur, erreurs, dans les journaux de nos hébergeurs.'],
            ],
          },
        },
        'La plupart de ces données viennent de vous ou de votre utilisation de XERA1. D’autres viennent des services que vous reliez, comme Google ou GitHub.',
        'Une adresse e-mail et un nom sont obligatoires pour créer un compte. Le reste est facultatif, mais une fonction peut ne pas marcher sans les données dont elle a besoin. Par exemple, un paiement Mobile Money demande un numéro de téléphone.',
        'Nous ne vous demandons aucune donnée sur votre santé, votre religion, vos opinions politiques ou votre origine. Évitez de les publier si vous ne voulez pas les rendre publiques.',
      ],
    },
    {
      id: 'finalites',
      title: 'Pourquoi nous les utilisons',
      blocks: [
        {
          table: {
            head: ['Pour', 'Ce qui nous y autorise'],
            rows: [
              ['Créer votre compte, afficher votre profil et vos publications, transmettre vos messages et vos lives', 'Votre accord et les CGU'],
              ['Encaisser les paiements, activer les plans, partager les soutiens et envoyer les retraits', 'Les CGU'],
              ['Classer le fil et proposer des profils', 'Votre accord'],
              ['Relier un outil ou envoyer un projet à un partenaire', 'Votre accord, donné au moment de l’action'],
              ['Vous prévenir d’un soutien, d’une échéance ou d’un changement important', 'Les CGU'],
              ['Vous envoyer des notifications push', 'Votre accord, donné sur chaque appareil'],
              ['Vous envoyer des rappels par e-mail', 'Votre accord, que vous pouvez retirer dans les réglages'],
              ['Traiter les signalements, empêcher la fraude et protéger les comptes', 'La loi et les CGU'],
              ['Garder les preuves de paiement et répondre aux autorités', 'La loi'],
            ],
          },
        },
        'Vous donnez votre accord à l’inscription, en cochant la case de cette politique. **Vous pouvez le retirer à tout moment** : changez le réglage concerné, écrivez-nous ou supprimez votre compte. Ce retrait n’annule pas ce qui a été fait avant.',
      ],
    },
    {
      id: 'visible',
      title: 'Ce que les autres voient',
      blocks: [
        'Votre profil, vos publications, vos réponses, vos projets, vos badges et vos chiffres publics sont visibles par tout le monde, même sans compte. Les moteurs de recherche peuvent aussi les afficher.',
        'L’onglet Confidentialité de [Modifier mon profil](/reglages/profil) vous permet de choisir :',
        [
          'qui voit le contenu de votre page de profil ;',
          'qui peut vous écrire ;',
          'si vous apparaissez dans les recherches et les suggestions ;',
          'si vos statistiques, vos réseaux sociaux, votre activité et votre calendrier GitHub sont affichés.',
        ],
        '**Ces réglages ont une limite.** Même si votre page de profil est masquée, vos publications et vos projets peuvent rester visibles dans le fil, la recherche et les liens partagés. Pour retirer une publication de partout, supprimez-la.',
        'Un membre sait combien de personnes ont visité son profil et, selon son plan, d’où elles viennent. **Il ne sait jamais qui.** Les témoins d’un projet sont visibles par son propriétaire. Le classement des écoles et des villes montre des totaux, pas la liste des membres.',
        'Votre localisation est masquée tant que vous ne choisissez pas de l’afficher.',
      ],
    },
    {
      id: 'messages',
      title: 'Messages et lives',
      blocks: [
        'Vos messages sont visibles par les participants de la conversation. Ils sont stockés par notre hébergeur et **ne sont pas chiffrés de bout en bout**. L’équipe XERA1 les consulte seulement si un message est signalé ou si la loi l’exige.',
        'Supprimer un message efface son texte et sa pièce jointe pour tout le monde. Si ce message a été signalé avant, nous gardons une copie de son texte le temps de traiter le signalement.',
        'Pendant un live, la vidéo passe directement d’un appareil à l’autre. **Les autres participants peuvent donc, techniquement, voir votre adresse IP.**',
      ],
    },
    {
      id: 'classement',
      title: 'Classement et recherche de talents',
      blocks: [
        'Des calculs automatiques décident de l’ordre du fil. Ils utilisent ce que vous suivez, ouvrez, encouragez ou masquez, le temps que vous passez sur une publication, les réactions des autres membres, dont ceux qui aiment les mêmes contenus que vous, la qualité et la date des publications, la régularité de leur auteur, son arrivée récente sur XERA1 et les avantages décrits dans les [CGU](/cgu#visibilite). Une partie de ces préférences reste sur votre appareil.',
        'Les abonnés Elite peuvent chercher des profils avec Talent Explorer. Les résultats sont classés selon un « score d’élan », calculé à partir de votre régularité et de vos preuves. Une page professionnelle peut aussi comparer les profils publics avec ses besoins de recrutement.',
        'Aucun de ces calculs ne prend de décision à votre place ni à la place d’un recruteur. Pour ne plus apparaître dans ces recherches, désactivez « Apparaître dans les recherches et suggestions » dans [Modifier mon profil](/reglages/profil).',
      ],
    },
    {
      id: 'destinataires',
      title: 'Avec qui nous partageons vos données',
      blocks: [
        '**Nous ne vendons pas vos données.** Nous les partageons avec les prestataires qui font fonctionner XERA1. Chacun reçoit seulement ce dont il a besoin.',
        {
          table: {
            wide: true,
            head: ['Prestataire', 'Son rôle', 'Ce qu’il reçoit'],
            rows: [
              ['Supabase', 'Base de données, connexion et fichiers', 'Les données du service'],
              ['Vercel', 'Hébergement du site et de l’API', 'Adresse IP et requêtes'],
              ['MaishaPay', 'Paiements', 'Numéro et opérateur Mobile Money. Par carte : nom, e-mail, téléphone et type de carte'],
              ['Prestataire de versement', 'Envoi des retraits', 'Nom du titulaire, opérateur, numéro et montant'],
              ['Resend', 'Envoi des e-mails', 'Adresse e-mail et contenu du message'],
              ['Google, Apple, Mozilla ou Microsoft, selon votre appareil', 'Remise des notifications push', 'Adresse technique de l’appareil. Dans un navigateur, le contenu est chiffré. Dans l’application mobile, il passe par Google et Apple'],
              ['Google', 'Connexion Google, polices d’écriture, mise en relation des lives', 'Adresse IP, et votre compte Google si vous l’utilisez pour vous connecter'],
              ['GIPHY', 'Recherche de GIF', 'Mots recherchés et adresse IP'],
              ['OpenStreetMap et komoot', 'Recherche d’une ville', 'Texte recherché ou position arrondie, sans votre identité'],
              ['DiceBear et Broadside', 'Images d’avatars', 'Adresse IP'],
            ],
          },
        },
        'Nous pouvons aussi transmettre des données à la justice ou à une autorité qui en fait la demande dans les règles prévues par la loi.',
      ],
    },
    {
      id: 'partenaires',
      title: 'Ce que reçoivent les partenaires',
      blocks: [
        [
          '**Fata :** si vous reliez votre compte Fata, nous lui envoyons votre identifiant Fata, le challenge, l’étape validée, la date et l’heure. Rien d’autre.',
          '**Partenaires à qui vous envoyez un projet :** vous choisissez le projet et les informations à partager. Vous pouvez retirer cet envoi plus tard, mais le partenaire peut garder la copie déjà reçue. Demandez-lui directement de l’effacer.',
          '**Partenaire dont vous avez utilisé le code de réduction :** pour chaque soutien que vous recevez, il voit la date, le montant, sa part et votre identifiant XERA1.',
          '**Pages professionnelles :** quand vous remplissez leur formulaire de contact, elles reçoivent votre nom, votre entreprise et votre e-mail.',
        ],
        'Chaque partenaire est responsable de l’usage qu’il fait de ces données.',
      ],
    },
    {
      id: 'transfert',
      title: 'Données stockées hors du pays',
      blocks: [
        'La plupart de nos prestataires sont établis aux États-Unis ou en Europe. Vos données sont donc stockées et utilisées **hors de la République démocratique du Congo**. Les règles de protection de ces pays peuvent être différentes, et leurs autorités peuvent demander un accès aux données.',
        'XERA1 ne peut pas fonctionner sans ces prestataires. En acceptant cette politique, vous acceptez ce transfert (article 202 du Code du numérique).',
      ],
    },
    {
      id: 'localisation',
      title: 'Localisation',
      blocks: [
        'La localisation est facultative. Si vous demandez à être localisé automatiquement, votre position est arrondie à environ un kilomètre et sert seulement à trouver votre ville. Nous ne l’enregistrons pas. Nous gardons le pays, la province et la ville, que vous pouvez effacer à tout moment.',
      ],
    },
    {
      id: 'appareil',
      title: 'Ce qui est enregistré sur votre appareil',
      blocks: [
        'XERA1 ne dépose aucun cookie publicitaire. L’application garde dans votre navigateur ce dont elle a besoin :',
        [
          'votre connexion, pour ne pas vous demander votre mot de passe à chaque visite ;',
          'votre thème et votre langue ;',
          'les publications que vous avez enregistrées ou masquées, et les annonces déjà fermées ;',
          'vos préférences pour le fil ;',
          'le brouillon de votre prochaine publication, effacé après l’envoi ;',
          'les conseils et invitations déjà affichés ;',
          'le challenge en cours et les actions qui attendent d’être envoyées.',
        ],
        'Vous pouvez tout effacer en supprimant les données du site dans votre navigateur. Vous devrez alors vous reconnecter.',
        'Les notifications push demandent votre accord : XERA1 vous pose la question après la connexion. Elles peuvent afficher le nom d’un membre et le début de son message sur votre écran. Dans les [Réglages](/reglages), vous pouvez cacher cet aperçu ou tout désactiver.',
        'Les publicités du fil sont les mêmes pour tous. Nous comptons leurs vues et leurs clics sans les relier à votre compte.',
        'L’application Android demande l’accès à la caméra et au micro seulement pour les lives et les vidéos. Vous pouvez refuser.',
      ],
    },
    {
      id: 'durees',
      title: 'Combien de temps nous gardons vos données',
      blocks: [
        {
          table: {
            head: ['Données', 'Durée'],
            rows: [
              ['Compte et profil', 'Jusqu’à la suppression du compte'],
              ['Publications, projets et messages', 'Jusqu’à leur suppression, ou celle du compte'],
              ['Fichiers envoyés', '30 jours au plus après la suppression du compte'],
              ['Actions dans le fil (vues, durée, masquages)', '90 jours au plus'],
              ['Visites de profil', '90 jours'],
              ['Empreinte de l’adresse e-mail d’une personne invitée, pour ne donner la récompense qu’une fois', '1 an après la récompense, même si le compte est supprimé'],
              ['Ordre du fil calculé pour vous', '48 heures'],
              ['Autorisations des outils reliés', 'Jusqu’à ce que vous déconnectiez l’outil'],
              ['Appareils inscrits aux notifications push', 'Jusqu’à ce que vous les désactiviez, que vous vous déconnectiez ou que vous supprimiez le compte'],
              ['Signalements', 'Le temps de traiter l’affaire et de répondre à une contestation'],
              ['Paiements, soutiens et retraits', '10 ans, durée de conservation des pièces comptables'],
              ['Journaux techniques', 'La durée fixée par chaque hébergeur'],
            ],
          },
        },
      ],
    },
    {
      id: 'securite',
      title: 'Sécurité',
      blocks: [
        'Les échanges avec XERA1 sont chiffrés. Chaque membre accède seulement à ses propres données privées. Les autorisations des outils reliés sont chiffrées, et les pièces jointes des messages sont dans un espace privé.',
        'Aucun système n’est infaillible. Si une fuite touche vos données, nous vous prévenons sans délai, ainsi que l’autorité de protection des données.',
      ],
    },
    {
      id: 'droits',
      title: 'Vos droits',
      blocks: [
        'Vous pouvez demander, gratuitement :',
        [
          'si nous avons des données sur vous, et en recevoir une copie lisible et réutilisable ;',
          'de corriger une donnée fausse ou incomplète ;',
          'd’effacer vos données ;',
          'de ne plus les utiliser pour un usage précis, comme les annonces par e-mail ou la recherche de talents ;',
          'de retirer votre accord ;',
          'de suivre vos instructions sur vos données après votre décès.',
        ],
        'Vous pouvez faire beaucoup de choses sans nous écrire : modifier votre profil, supprimer une publication ou un message, couper les rappels, déconnecter un outil ou [supprimer votre compte](/reglages).',
        'Pour le reste, écrivez à [hello@xera1.xyz](mailto:hello@xera1.xyz) depuis l’adresse e-mail de votre compte. **Nous répondons sous 30 jours.** Si la demande est complexe, ce délai peut être prolongé de 60 jours : nous vous disons alors pourquoi.',
        'Si notre réponse ne vous convient pas, vous pouvez adresser une plainte à l’autorité de protection des données, dont l’ARPTC exerce aujourd’hui les missions à titre provisoire, ou saisir le tribunal de paix.',
        'Si vous vivez dans un pays qui vous donne d’autres droits, par exemple dans l’Union européenne, ces droits s’appliquent aussi.',
      ],
    },
    {
      id: 'suppression',
      title: 'Supprimer votre compte',
      blocks: [
        'Ouvrez les [Réglages](/reglages), puis « Supprimer mon compte ». Votre profil et votre accès sont effacés tout de suite, et vous ne pouvez pas revenir en arrière.',
        'Les fichiers que vous avez envoyés et les autres données qui permettent de vous identifier sont effacés sous 30 jours. Nous gardons seulement ce que la loi nous oblige à conserver, comme les preuves de paiement.',
      ],
    },
    {
      id: 'mineurs',
      title: 'Mineurs',
      blocks: [
        'XERA1 est ouverte à partir de 13 ans. Avant 18 ans, un parent ou un tuteur doit donner son accord pour l’utilisation des données (article 247 du Code du numérique).',
        'Si vous êtes parent ou tuteur et que votre enfant utilise XERA1 sans votre accord, écrivez à [hello@xera1.xyz](mailto:hello@xera1.xyz). Nous supprimerons son compte et ses données.',
      ],
    },
    {
      id: 'changements',
      title: 'Changements de cette politique',
      blocks: [
        'Nous vous prévenons par e-mail ou dans l’application avant tout changement important, dans les délais prévus par les [CGU](/cgu#modification). Si un nouvel usage de vos données demande votre accord, nous vous le demandons avant de commencer.',
      ],
    },
  ],
};
