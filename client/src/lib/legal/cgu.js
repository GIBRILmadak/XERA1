/**
 * Conditions générales d'utilisation.
 *
 * Chaque règle décrit un comportement réel du code ou une obligation du Code du
 * numérique (RDC, ordonnance-loi n° 23/010 du 13 mars 2023). Si vous changez un
 * prix, une commission ou un délai dans le code, mettez ce texte à jour et prévenez
 * les membres comme le prévoit la section « Modification ».
 *
 * Format des blocs : texte = paragraphe, tableau = liste, { sub } = sous-titre,
 * { table } = tableau (`wide` : en fiches sur petit écran), { publisher } = identité de l'éditeur.
 * Dans un texte : **gras** et [libellé](lien).
 *
 * Toute modification se reporte dans la traduction anglaise : ./en/cgu.js.
 */
const UPDATED = '14 décembre 2026'; // date de mise en ligne, reprise dans la section « Modification »

export default {
  slug: 'cgu',
  path: '/cgu',
  icon: 'gavel',
  tab: 'CGU',
  title: 'Conditions générales d’utilisation',
  updated: UPDATED,
  intro: 'Ces conditions sont le contrat entre vous et XERA1. Elles s’appliquent au site xera1.xyz et à l’application mobile.',
  summary: [
    'XERA1 sert à montrer un travail réel : vos projets, vos étapes et vos preuves.',
    'Ce que vous publiez reste à vous. XERA1 a seulement le droit de le stocker et de l’afficher dans le service.',
    'Aucun abonnement ne se renouvelle tout seul. Après un paiement, vous avez 72 heures pour changer d’avis.',
    'XERA1 garde 25 % de chaque soutien versé à un créateur.',
    'Vous pouvez supprimer votre compte à tout moment depuis les Réglages.',
  ],
  sections: [
    {
      id: 'editeur',
      title: 'Qui édite XERA1',
      blocks: ['Dans ce texte, « XERA1 » désigne le service et son éditeur. « Nous » désigne l’éditeur.', { publisher: true }],
    },
    {
      id: 'documents',
      title: 'Les textes que vous acceptez',
      blocks: [
        'Votre accord avec XERA1 comprend trois textes :',
        [
          'ces conditions générales ;',
          'la [Politique d’utilisation](/politique-utilisation), qui fixe les règles de publication et de comportement ;',
          'la [Politique de confidentialité](/privacy), qui explique ce que deviennent vos données.',
        ],
        'Ces textes sont écrits en français et traduits en anglais. Si les deux versions se contredisent, la version française fait foi.',
        'Vous les acceptez à l’inscription, en cochant les cases prévues. Nous enregistrons la date de cet accord. Si vous consultez XERA1 sans compte, les règles qui concernent les visiteurs s’appliquent aussi à vous.',
      ],
    },
    {
      id: 'compte',
      title: 'Votre compte',
      blocks: [
        { sub: 'Âge minimum' },
        'Vous devez avoir **au moins 13 ans**. Si vous avez moins de 18 ans, un parent ou votre tuteur doit vous autoriser à utiliser XERA1. Les paiements et les retraits sont réservés aux adultes : avant 18 ans, un parent ou votre tuteur les fait à votre place.',
        { sub: 'Vos engagements' },
        'En créant un compte, vous vous engagez à :',
        [
          'donner une adresse e-mail valide et des informations exactes ;',
          'ne pas vous faire passer pour quelqu’un d’autre. Un pseudonyme est permis s’il ne trompe personne ;',
          'garder votre mot de passe secret ;',
          'nous écrire sans attendre si quelqu’un utilise votre compte à votre place.',
        ],
        'Vous répondez de ce qui est fait avec votre compte, sauf si vous n’êtes pour rien dans l’accès frauduleux.',
      ],
    },
    {
      id: 'service',
      title: 'Ce que XERA1 propose',
      blocks: [
        'XERA1 est une plateforme de Proof of Building : vous y documentez ce que vous construisez, étape par étape. Vous pouvez :',
        [
          'créer des projets, appelés ARC, et y publier des preuves en texte, en image ou en vidéo ;',
          'suivre d’autres membres, les encourager, répondre à leurs publications et leur écrire ;',
          'retirer les réponses reçues sous vos publications ;',
          'diffuser des lives ;',
          'créer une page professionnelle pour une organisation ;',
          'relier des outils comme GitHub ou Notion ;',
          'participer à des challenges.',
        ],
        'Certaines fonctions demandent un abonnement. Le service évolue : nous pouvons ajouter, modifier ou retirer une fonction. Si ce changement touche un avantage que vous avez payé, la section [Modification](#modification) s’applique.',
        { sub: 'Ce que vaut une preuve' },
        'Une preuve montre un travail. **Elle ne garantit ni les compétences, ni l’identité, ni le sérieux de son auteur.** Nous ne vérifions pas les publications avant leur mise en ligne. Faites vos propres vérifications avant de recruter, de payer ou de soutenir quelqu’un.',
      ],
    },
    {
      id: 'contenus',
      title: 'Vos contenus',
      blocks: [
        'Vous restez propriétaire de ce que vous publiez.',
        'Pour que le service fonctionne, vous donnez à XERA1 le droit gratuit et non exclusif de stocker vos contenus, de les copier, d’en adapter le format (par exemple, compresser une vidéo) et de les afficher, dans le monde entier. Ce droit sert uniquement à faire fonctionner XERA1 : profils, fil, recherche, pages professionnelles et aperçus de liens.',
        'Il prend fin quand vous supprimez le contenu ou votre compte. Un partenaire à qui vous avez envoyé un projet peut toutefois en garder une copie.',
        'En publiant, vous confirmez que vous avez le droit de le faire : le contenu est le vôtre, ou son auteur vous a donné son accord.',
        'Vos publications et vos projets sont **publics** : toute personne peut les voir, même sans compte. Vous pouvez les modifier ou les supprimer à tout moment.',
      ],
    },
    {
      id: 'pages',
      title: 'Pages professionnelles',
      blocks: [
        'Créez une page uniquement pour une organisation que vous avez le droit de représenter. Nous pouvons vous demander de le prouver.',
        'La personne qui gère la page répond de ce qui y est publié, des certifications qu’elle accorde et des demandes de contact qu’elle reçoit. Elle utilise ces contacts seulement pour répondre à la demande, et elle respecte la loi sur les données personnelles.',
      ],
    },
    {
      id: 'badges',
      title: 'Badges',
      blocks: [
        'Un badge bleu ou Gold vient d’un abonnement actif ou d’une attribution par l’équipe XERA1. Une page professionnelle peut aussi payer sa vérification. **Un badge n’est ni un contrôle d’identité, ni une garantie de compétences.**',
        'Nous retirons un badge quand l’abonnement prend fin, ou quand il sert à tromper.',
      ],
    },
    {
      id: 'abonnements',
      title: 'Abonnements',
      blocks: [
        { sub: 'Plans et prix' },
        'Les plans, leurs avantages et leurs prix en dollars américains sont affichés sur la page [Abonnements](/abonnements). Vous payez pour un mois ou pour un an. Le paiement annuel donne 20 % de réduction.',
        { sub: 'Pas de renouvellement automatique' },
        '**Nous ne prélevons jamais d’argent sans votre validation.** Si vous ne payez pas une nouvelle période, vos avantages s’arrêtent à la date affichée dans l’application. Si vous renouvelez avant cette date, la nouvelle période s’ajoute aux jours qui restent.',
        'Si vous lancez un renouvellement dans les 48 heures avant l’échéance et que le paiement est encore en attente, vos avantages sont maintenus jusqu’à 48 heures après l’échéance.',
        { sub: 'Changer de plan' },
        [
          '**Vers un plan supérieur :** vous payez la différence de prix pour le temps qui reste. Le nouveau plan commence dès que le paiement est confirmé. S’il reste 48 heures ou moins, vous payez une nouvelle période complète.',
          '**Vers un plan inférieur :** le changement se fait à la fin de la période en cours. Vous ne payez rien au moment de le demander. À l’échéance, vous validez un paiement pour continuer avec le nouveau plan.',
        ],
        { sub: 'Jours offerts' },
        'XERA1 peut vous offrir des jours d’abonnement. Ils ne coûtent rien, ne se renouvellent pas et ne s’échangent pas contre de l’argent. À la fin, votre compte redevient gratuit. Si vous avez déjà un autre plan, ces jours attendent sa fin. Ils ne donnent pas le badge vérifié.',
        [
          '**Invitation :** 7 jours de Medium pour vous et pour votre invité, quand il publie sa première preuve avec une adresse e-mail confirmée. Chaque personne invitée compte une seule fois, même si elle recrée un compte. Vous recevez ces jours pour vos 3 premiers invités, en tout. Chaque invité vous donne aussi 10 points d’ambassadeur, sans limite : ils n’ont aucune valeur en argent et ne s’échangent pas.',
          '**Médaille Artisan :** 7 jours de Medium à votre dixième preuve, une seule fois.',
        ],
        'Nous pouvons retirer des jours obtenus avec de faux comptes.',
        { sub: 'Offrir un abonnement' },
        'Vous pouvez payer 30 jours de Standard, Medium ou Pro à un autre membre, en une seule fois. Votre nom lui est indiqué. Le badge vérifié n’est pas inclus. Si ce membre a déjà le même plan, les jours s’ajoutent à la suite.',
        { sub: 'Codes partenaires' },
        'Le code d’un partenaire donne 20 % de réduction sur les plans Medium, Pro et Elite. **Un paiement avec ce code vous rattache à ce partenaire**, qui reçoit ensuite une part de vos soutiens. Cette part est décrite dans la section [Soutiens aux créateurs](#soutiens).',
      ],
    },
    {
      id: 'paiements',
      title: 'Paiements',
      blocks: [
        'Les paiements passent par **MaishaPay**. Vous pouvez payer par Mobile Money (Airtel Money, Orange Money, M-Pesa, MTN MoMo) ou par carte Visa ou Mastercard.',
        [
          'Par Mobile Money, le montant peut être converti en francs congolais. Par carte, il est arrondi au dollar supérieur.',
          'Le montant exact s’affiche au moment de valider, sur l’écran de votre opérateur ou de MaishaPay. Vérifiez-le avant de confirmer.',
          'Votre opérateur ou votre banque peut ajouter ses propres frais.',
          'Un plan ou un soutien est activé quand le prestataire confirme le paiement.',
        ],
        'Si votre argent est parti sans que rien ne soit activé, écrivez-nous avec la référence du paiement. Nous activons ce que vous avez payé, ou nous vous remboursons.',
        'Vous pouvez demander une facture à [hello@xera1.xyz](mailto:hello@xera1.xyz).',
      ],
    },
    {
      id: 'retractation',
      title: 'Changement d’avis et remboursement',
      blocks: [
        { sub: 'Dans les 72 heures' },
        'Si vous payez un abonnement pour votre usage personnel, la loi vous permet de changer d’avis sans donner de raison. Vous avez **72 heures à partir de l’activation du plan**. Cette règle ne concerne pas les achats faits par une entreprise.',
        'Écrivez à [hello@xera1.xyz](mailto:hello@xera1.xyz) depuis l’adresse e-mail de votre compte, avec la référence du paiement. Nous vous remboursons dans les 72 heures qui suivent votre message. Si vous avez commencé à utiliser le plan, nous gardons la part qui correspond aux jours utilisés.',
        'La même règle vaut pour un abonnement offert et pour une preuve mise en avant : les 72 heures partent de leur activation.',
        { sub: 'Après 72 heures' },
        'Une période commencée n’est plus remboursée, sauf dans ces cas :',
        [
          'vous avez payé deux fois, ou un montant erroné ;',
          'nous n’avons pas fourni ce que vous avez payé ;',
          'nous fermons votre compte alors que vous avez respecté les règles ;',
          'la loi prévoit un remboursement.',
        ],
        'Votre demande doit arriver dans les 365 jours qui suivent le paiement.',
      ],
    },
    {
      id: 'soutiens',
      title: 'Soutiens aux créateurs',
      blocks: [
        'Un soutien est une somme que vous donnez librement à un créateur, de 1 $ à 1 000 $. Il ne donne droit ni à un service, ni à un produit, ni à une part du projet. **Un soutien confirmé est définitif**, sauf erreur technique, fraude ou paiement fait sans votre accord.',
        { sub: 'Qui peut en recevoir' },
        'Il faut un abonnement Medium ou Pro actif. Avec un abonnement Elite, il faut aussi avoir 1 000 abonnés, ou une autorisation de l’équipe XERA1. Personne ne peut se soutenir soi-même.',
        { sub: 'Comment un soutien est partagé' },
        {
          table: {
            head: ['Qui reçoit', 'Cas général', 'Avec un partenaire'],
            rows: [
              ['Créateur', '75 %', '70 %'],
              ['XERA1', '25 %', '25 %'],
              ['Partenaire', '0 %', '5 %'],
              ['Le créateur, pour un soutien de 10 $', '7,50 $', '7 $'],
            ],
          },
        },
        'La colonne « Avec un partenaire » concerne les créateurs qui ont payé un abonnement avec le code d’un partenaire. Elle s’applique tant que ce partenariat est actif. Le prestataire de paiement peut aussi retenir ses propres frais.',
      ],
    },
    {
      id: 'retraits',
      title: 'Retraits',
      blocks: [
        'Vous retirez votre solde vers un compte Mobile Money à votre nom. Chaque retrait est de 5 $ au minimum, et 5 $ doivent rester sur votre solde. Il faut donc au moins 10 $ pour faire un retrait.',
        'Nous vérifions chaque demande. Nous pouvons la refuser si les informations sont fausses ou si nous soupçonnons une fraude. Si un retrait échoue ou s’il est refusé, la somme reste sur votre solde et nous vous disons pourquoi.',
        'Retirez votre solde avant de supprimer votre compte : la suppression efface aussi votre espace créateur.',
        'Vous déclarez vous-même les sommes reçues aux services des impôts.',
      ],
    },
    {
      id: 'visibilite',
      title: 'Visibilité et publicité',
      blocks: [
        'Le fil n’est pas chronologique. L’ordre dépend surtout de ce que vous suivez et aimez, des réactions des autres membres, de la qualité de la preuve, de sa date et de la régularité de l’auteur. Les trois premières preuves d’un nouveau membre sont remontées pendant 14 jours, pour qu’il trouve son public.',
        'Certains plans et programmes multiplient aussi le score de visibilité d’une publication :',
        {
          table: {
            head: ['Auteur de la publication', 'Score multiplié par'],
            rows: [
              ['Plan Standard', '1,125'],
              ['Plan Medium', '1,5'],
              ['Plan Pro', '3'],
              ['Page professionnelle vérifiée', '5'],
              ['Membre avec le badge du Challenge Fata', '5'],
            ],
          },
        },
        'Pour garder un fil varié, les publications dont le score est multiplié par 3 ou plus occupent au plus 5 places sur 10 dans « Pour vous ». Cette limite ne s’applique plus quand il ne reste pas assez d’autres publications à vous montrer.',
        'Un score plus élevé ne garantit aucun nombre de vues.',
        'Un membre peut aussi payer 2 $ pour mettre une de ses preuves en avant pendant 3 jours. Elle est alors proposée dans « Pour vous » à d’autres membres. Le paiement ne change ni les médailles ni les classements.',
        'Les publicités et les preuves mises en avant portent la mention « Sponsorisé ». Vous pouvez les masquer.',
      ],
    },
    {
      id: 'comptes-automatises',
      title: 'Comptes automatisés de XERA1',
      blocks: [
        'XERA1 peut utiliser ses propres comptes automatisés pour animer la plateforme. Ils ne correspondent pas à de vraies personnes : leur nom est généré. Ils peuvent publier, encourager et consulter des contenus. **Leurs actions peuvent donc compter dans les vues et les encouragements affichés.**',
      ],
    },
    {
      id: 'tiers',
      title: 'Partenaires et services extérieurs',
      blocks: [
        'Vous pouvez relier XERA1 à d’autres services, comme GitHub, Google ou Fata, ou envoyer un projet à un partenaire. Ces services ont leurs propres conditions. Nous ne sommes pas responsables de leur fonctionnement.',
        'Un challenge dépend de son organisateur, nommé sur la page du challenge. Il fixe les conditions de participation et attribue ses récompenses.',
        'Un partenariat ne veut pas dire que XERA1 garantit un profil, un projet ou une offre.',
      ],
    },
    {
      id: 'propriete',
      title: 'Ce qui appartient à XERA1',
      blocks: [
        'Le nom XERA1, le logo, l’interface et le code sont protégés. Vous pouvez partager des liens et des captures d’écran, et utiliser l’[API partenaire](/docs/api/partenaires) en respectant sa documentation. Pour tout autre usage, demandez notre accord écrit.',
      ],
    },
    {
      id: 'disponibilite',
      title: 'Disponibilité',
      blocks: [
        'Nous faisons le nécessaire pour que XERA1 reste accessible, mais une panne ou une maintenance peut l’interrompre. Nous annonçons à l’avance les interruptions prévues.',
        'Gardez une copie de vos fichiers importants : XERA1 n’est pas un service de sauvegarde.',
      ],
    },
    {
      id: 'fermeture',
      title: 'Suspension et fermeture du compte',
      blocks: [
        { sub: 'À votre demande' },
        'Vous pouvez supprimer votre compte à tout moment dans les [Réglages](/reglages). La suppression est définitive et met fin à votre abonnement. Les jours restants sont remboursés seulement dans les cas prévus par la section [Changement d’avis et remboursement](#retractation).',
        { sub: 'Par XERA1' },
        'Nous pouvons masquer un contenu, retirer un badge, suspendre ou fermer un compte qui ne respecte pas ces conditions ou la [Politique d’utilisation](/politique-utilisation). Nous vous prévenons et nous vous donnons nos raisons, sauf en cas d’urgence ou si la loi l’interdit. Vous pouvez [contester la décision](/politique-utilisation#contester).',
        'Si nous fermons votre compte, nous vous versons le solde de vos soutiens, sauf les sommes liées à une fraude.',
      ],
    },
    {
      id: 'responsabilite',
      title: 'Responsabilité',
      blocks: [
        'Nous sommes responsables des services que nous vous devons et des dommages causés par nos fautes.',
        'Nous ne sommes pas responsables :',
        [
          'des contenus publiés par les membres. Nous agissons quand un contenu interdit nous est signalé ;',
          'des accords passés entre membres, comme une embauche ou une vente ;',
          'du fonctionnement des services extérieurs ;',
          'des effets d’un cas de force majeure, c’est-à-dire d’un événement impossible à prévoir et à empêcher.',
        ],
        'Rien dans ces conditions ne réduit les droits que la loi vous donne.',
      ],
    },
    {
      id: 'modification',
      title: 'Modification de ces conditions',
      blocks: [
        'Nous pouvons modifier ces conditions quand le service évolue, pour des raisons de sécurité ou quand la loi change.',
        'Nous vous prévenons par e-mail ou dans l’application **au moins 30 jours ouvrables avant** la date prévue. Si vous refusez, vous pouvez supprimer votre compte sans pénalité, jusqu’à 60 jours ouvrables après cette date. Avant la fin de ce délai, la nouvelle version ne s’applique à vous que si vous l’acceptez expressément.',
        `Cette version s’applique dès l’inscription aux comptes créés à partir du ${UPDATED}. Les comptes plus anciens suivent le délai ci-dessus.`,
      ],
    },
    {
      id: 'litiges',
      title: 'Réclamations et droit applicable',
      blocks: [
        'Écrivez d’abord à [hello@xera1.xyz](mailto:hello@xera1.xyz). Nous répondons **sous 72 heures**.',
        'Si notre réponse ne vous convient pas, vous pouvez demander un règlement amiable à l’autorité de régulation du numérique, ou saisir la justice. L’ARPTC exerce aujourd’hui cette mission à titre provisoire.',
        'Ces conditions suivent le droit de la République démocratique du Congo, en particulier l’ordonnance-loi n° 23/010 du 13 mars 2023 portant Code du numérique. Les tribunaux congolais sont compétents. Si vous vivez dans un autre pays, vous gardez les protections que sa loi vous donne obligatoirement.',
      ],
    },
  ],
};
