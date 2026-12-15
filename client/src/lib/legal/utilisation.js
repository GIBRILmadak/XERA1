/**
 * Politique d'utilisation : règles de publication et de comportement.
 * Elle fait partie des CGU (section « Les textes que vous acceptez »).
 * Même format de blocs que cgu.js. Traduction à tenir à jour : ./en/utilisation.js.
 *
 * Les infractions citées renvoient au Code du numérique (RDC) : articles 356 à 363
 * (contenus abusifs), 365 (signalement mensonger), 369 (droit de réponse) et
 * 375 à 380 (propriété intellectuelle).
 */
export default {
  slug: 'utilisation',
  path: '/politique-utilisation',
  icon: 'policy',
  tab: 'Utilisation',
  title: 'Politique d’utilisation',
  updated: '14 décembre 2026',
  intro: 'XERA1 sert à montrer un travail réel. Ces règles s’appliquent à tout ce que vous faites sur XERA1 : profil, publications, messages, lives, pages professionnelles et API.',
  summary: [
    'Publiez ce que vous avez vraiment fait, et dites qui y a participé.',
    'Respectez les personnes, y compris dans les messages privés.',
    'Ne trichez pas avec les vues, les encouragements ou les badges.',
    'Signalez ce qui pose problème. Un signalement doit être sincère.',
    'Vous pouvez contester chacune de nos décisions.',
  ],
  sections: [
    {
      id: 'preuves',
      title: 'Publier des preuves honnêtes',
      blocks: [
        'Une preuve a de la valeur parce qu’elle est vraie. Quand vous publiez :',
        [
          'montrez votre propre travail. Pour un travail d’équipe, dites qui a fait quoi ;',
          'décrivez l’avancement réel. Un échec ou une pause est aussi une preuve : ne les présentez pas comme une réussite ;',
          'citez vos sources et respectez les licences de ce que vous réutilisez ;',
          'dites-le quand une intelligence artificielle a créé ou fortement modifié une image, une vidéo ou un texte. XERA1 lit les informations C2PA des fichiers et peut afficher une étiquette.',
        ],
        'Il est interdit de :',
        [
          'présenter le travail d’une autre personne comme le vôtre ;',
          'inventer un client, un diplôme, un chiffre ou un résultat ;',
          'truquer une capture d’écran, une date ou une activité reliée, comme un compte GitHub ;',
          'acheter, vendre ou prêter un compte, un badge ou une certification.',
        ],
        'Avant de publier, retirez de vos images les mots de passe, les clés d’accès, les données de clients et les documents confidentiels.',
      ],
    },
    {
      id: 'interdits',
      title: 'Contenus interdits',
      blocks: [
        'Vous ne pouvez pas publier, envoyer ou diffuser en direct :',
        [
          'un contenu sexuel qui met en scène un mineur, ou tout ce qui met un mineur en danger ;',
          'un contenu raciste, tribaliste ou xénophobe, ou qui appelle à la haine ou à la violence ;',
          'un contenu qui encourage le terrorisme, ou qui nie ou justifie un génocide, des crimes de guerre, des crimes contre l’humanité ou des violences sexuelles ;',
          'des menaces, du harcèlement, du chantage ou des insultes ;',
          'une fausse information sur une personne ;',
          'un contenu pornographique, ou une image intime partagée sans l’accord de la personne ;',
          'des images violentes destinées à choquer, ou un encouragement à se faire du mal ;',
          'une offre de produits ou de services illégaux : armes, drogues, faux documents ;',
          'une arnaque : fausse offre d’emploi, faux investissement, page qui vole des mots de passe ;',
          'un virus ou un lien trompeur ;',
          'un contenu qui viole un droit d’auteur, une marque, un brevet ou un secret professionnel.',
        ],
        'Beaucoup de ces actes sont des infractions punies par le Code du numérique congolais (articles 356 à 363 et 375 à 380).',
      ],
    },
    {
      id: 'personnes',
      title: 'Respecter les personnes',
      blocks: [
        'Vous pouvez critiquer un projet. Vous ne pouvez pas vous en prendre à son auteur.',
        [
          'Ne publiez pas les données personnelles de quelqu’un sans son accord : adresse, numéro de téléphone, pièce d’identité, conversation privée.',
          'Demandez l’accord des personnes que l’on reconnaît sur vos photos et vos vidéos. Pour un mineur, demandez l’accord d’un parent.',
          'N’insistez pas auprès d’une personne qui ne veut plus échanger avec vous.',
        ],
      ],
    },
    {
      id: 'messages',
      title: 'Messages privés',
      blocks: [
        'Les mêmes règles s’appliquent en privé. Il est aussi interdit d’envoyer des publicités ou des messages en masse à des personnes qui ne les ont pas demandés.',
        'Vous choisissez qui peut vous écrire dans l’onglet Confidentialité de [Modifier mon profil](/reglages/profil). Vous pouvez aussi couper une conversation ou bloquer un membre.',
        'Quand vous signalez un message, une copie de son texte est gardée pour notre équipe, même si son auteur l’efface ensuite.',
      ],
    },
    {
      id: 'lives',
      title: 'Lives',
      blocks: [
        'Vous répondez de ce que vous montrez et de ce que vous dites en direct. Avant de commencer :',
        [
          'prévenez les personnes que l’on peut voir ou entendre, et obtenez leur accord ;',
          'ne diffusez pas un film, une musique, un match ou un cours sans en avoir le droit ;',
          'cachez les informations confidentielles si vous partagez votre écran.',
        ],
        'N’enregistrez pas un live privé et ne le republiez pas sans l’accord de la personne qui l’anime.',
      ],
    },
    {
      id: 'franc-jeu',
      title: 'Jouer franc jeu',
      blocks: [
        'Les vues, les encouragements, les abonnés et les badges doivent refléter de vraies personnes. Il est interdit de :',
        [
          'créer de faux comptes, ou plusieurs comptes pour gonfler vos chiffres ;',
          'acheter, vendre ou échanger des abonnés, des vues ou des encouragements ;',
          'automatiser des actions avec un robot ou un script sans notre accord écrit ;',
          'copier en masse les profils ou les publications de XERA1 ;',
          'ouvrir un nouveau compte pour contourner une suspension ;',
          'tricher pour obtenir une récompense dans un challenge.',
        ],
        'XERA1 utilise elle-même des comptes automatisés. Leur rôle est expliqué dans les [CGU](/cgu#comptes-automatises).',
      ],
    },
    {
      id: 'argent',
      title: 'Argent et soutiens',
      blocks: [
        'Il est interdit de :',
        [
          'promettre un gain, un remboursement ou une part de votre projet en échange d’un soutien ;',
          'vous soutenir vous-même, directement ou avec l’aide d’un autre compte ;',
          'faire passer par XERA1 de l’argent d’origine illégale ;',
          'utiliser une carte ou un compte Mobile Money sans l’accord de son titulaire ;',
          'demander de l’argent sous un faux prétexte.',
        ],
      ],
    },
    {
      id: 'recrutement',
      title: 'Pages professionnelles et recrutement',
      blocks: [
        'Si vous gérez une page professionnelle ou si vous recrutez sur XERA1 :',
        [
          'publiez de vraies offres, avec des conditions claires ;',
          'ne demandez jamais d’argent à un candidat ;',
          'n’écartez personne à cause de son origine, de son sexe, de sa religion, de ses opinions, de son handicap ou de sa situation familiale ;',
          'certifiez uniquement des personnes dont vous avez vérifié la formation ou l’appartenance ;',
          'utilisez les profils et les coordonnées seulement pour le recrutement ou la demande en question.',
        ],
      ],
    },
    {
      id: 'securite',
      title: 'Sécurité et API',
      blocks: [
        'Il est interdit d’entrer dans un compte ou un système sans autorisation, de perturber le service ou de contourner ses limites.',
        'Vous avez trouvé une faille ? Écrivez à [hello@xera1.xyz](mailto:hello@xera1.xyz) avant d’en parler publiquement, et n’utilisez pas les données des autres.',
        'Si vous utilisez l’API partenaire, gardez vos clés secrètes, respectez les limites de la [documentation](/docs/api/partenaires) et utilisez les données seulement pour l’usage annoncé au membre qui les envoie.',
      ],
    },
    {
      id: 'signaler',
      title: 'Signaler un problème',
      blocks: [
        [
          '**Une publication :** ouvrez son menu, puis choisissez « Signaler la publication ».',
          '**Un message :** dans la conversation, choisissez « Signaler ce message » ou « Signaler la conversation ».',
          '**Un profil, une page, un live ou une copie de votre travail :** écrivez à [hello@xera1.xyz](mailto:hello@xera1.xyz) avec le lien et une courte explication.',
        ],
        'Si quelqu’un est en danger immédiat, appelez d’abord la police ou les secours.',
        'Si une publication parle de vous, vous pouvez demander sa correction, sa suppression ou l’ajout de votre réponse. Faites-le dans les trois mois qui suivent la publication.',
        'Un signalement doit être sincère. Signaler un contenu en sachant que l’accusation est fausse est puni par la loi (article 365 du Code du numérique).',
      ],
    },
    {
      id: 'mesures',
      title: 'Ce que nous pouvons faire',
      blocks: [
        'Notre réponse dépend de la gravité, du contexte et de la répétition des faits. Nous pouvons :',
        [
          'demander une correction ;',
          'masquer ou supprimer un contenu ;',
          'retirer un badge ou bloquer une clé d’API ;',
          'retenir un retrait le temps de vérifier une fraude ;',
          'suspendre ou fermer un compte ;',
          'prévenir les autorités quand la loi le demande ou quand une personne est en danger.',
        ],
        'Nous vous disons quelle règle est en cause, sauf si la loi ou une enquête nous l’interdit. Une mise en danger d’un mineur, une menace grave ou une fraude peut entraîner une fermeture immédiate.',
      ],
    },
    {
      id: 'contester',
      title: 'Contester une décision',
      blocks: [
        'Écrivez à [hello@xera1.xyz](mailto:hello@xera1.xyz) depuis l’adresse e-mail de votre compte. Dites quelle décision vous contestez et pourquoi. Nous relisons votre dossier et nous vous répondons sous 72 heures.',
        'Si vous n’êtes pas d’accord avec notre réponse, les recours sont décrits dans les [CGU](/cgu#litiges).',
        'Cette politique change selon les mêmes règles que les [CGU](/cgu#modification).',
      ],
    },
  ],
};
