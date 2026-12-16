/** Traduction anglaise de ../cgu.js, qui fait foi. Mêmes sections, mêmes liens, mêmes montants. */
const UPDATED = '14 December 2026';

export default {
  slug: 'cgu',
  path: '/cgu',
  icon: 'gavel',
  tab: 'Terms',
  title: 'Terms of Use',
  updated: UPDATED,
  intro: 'These terms are the contract between you and XERA1. They apply to the xera1.xyz website and to the mobile app.',
  summary: [
    'XERA1 exists to show real work: your projects, your steps and your proofs.',
    'What you post remains yours. XERA1 only has the right to store it and display it within the service.',
    'No subscription renews by itself. After a payment, you have 72 hours to change your mind.',
    'XERA1 keeps 25% of each support payment made to a creator.',
    'You can delete your account at any time in Settings.',
  ],
  sections: [
    {
      id: 'editeur',
      title: 'Who publishes XERA1',
      blocks: ['In this text, “XERA1” means the service and its publisher. “We” means the publisher.', { publisher: true }],
    },
    {
      id: 'documents',
      title: 'The texts you accept',
      blocks: [
        'Your agreement with XERA1 is made of three texts:',
        [
          'these Terms of Use;',
          'the [Usage Policy](/politique-utilisation), which sets the rules for posting and behaviour;',
          'the [Privacy Policy](/privacy), which explains what happens to your data.',
        ],
        'These texts are written in French and translated into English. If the two versions contradict each other, the French version prevails.',
        'You accept them when you sign up, by ticking the boxes provided. We record the date of this agreement. If you browse XERA1 without an account, the rules that concern visitors also apply to you.',
      ],
    },
    {
      id: 'compte',
      title: 'Your account',
      blocks: [
        { sub: 'Minimum age' },
        'You must be **at least 13 years old**. If you are under 18, a parent or your guardian must authorise you to use XERA1. Payments and withdrawals are reserved for adults: before 18, a parent or your guardian makes them for you.',
        { sub: 'Your commitments' },
        'By creating an account, you agree to:',
        [
          'give a valid e-mail address and accurate information;',
          'not impersonate anyone. A pseudonym is allowed if it deceives no one;',
          'keep your password secret;',
          'write to us without delay if someone uses your account in your place.',
        ],
        'You are responsible for what is done with your account, unless you had no part in the fraudulent access.',
      ],
    },
    {
      id: 'service',
      title: 'What XERA1 offers',
      blocks: [
        'XERA1 is a Proof of Building platform: you document what you build, step by step. You can:',
        [
          'create projects, called ARCs, and post proofs in them as text, images or videos;',
          'follow other members, encourage them, reply to their posts and write to them;',
          'remove replies received under your posts;',
          'stream live;',
          'create a Pro Page for an organisation;',
          'connect tools such as GitHub or Notion;',
          'take part in challenges.',
        ],
        'Some features require a subscription. The service evolves: we may add, change or remove a feature. If the change affects a benefit you have paid for, the [Changes](#modification) section applies.',
        { sub: 'What a proof is worth' },
        'A proof shows work. **It guarantees neither the skills, nor the identity, nor the reliability of its author.** We do not check posts before they go online. Make your own checks before you hire, pay or support someone.',
      ],
    },
    {
      id: 'contenus',
      title: 'Your content',
      blocks: [
        'You remain the owner of what you post.',
        'So that the service can work, you give XERA1 the free and non-exclusive right to store your content, copy it, adapt its format (for example, compress a video) and display it, worldwide. This right is only used to run XERA1: profiles, feed, search, Pro Pages and link previews.',
        'It ends when you delete the content or your account. A partner to whom you have sent a project may however keep a copy of it.',
        'By posting, you confirm that you have the right to do so: the content is yours, or its author has given you permission.',
        'Your posts and projects are **public**: anyone can see them, even without an account. You can edit or delete them at any time.',
      ],
    },
    {
      id: 'pages',
      title: 'Pro Pages',
      blocks: [
        'Only create a page for an organisation that you have the right to represent. We may ask you to prove it.',
        'The person who manages the page is responsible for what is posted on it, for the certifications they grant and for the contact requests they receive. They use these contacts only to answer the request, and they comply with personal data law.',
      ],
    },
    {
      id: 'badges',
      title: 'Badges',
      blocks: [
        'A blue or Gold badge comes from an active subscription or is granted by the XERA1 team. A Pro Page can also pay for its verification. **A badge is neither an identity check nor a guarantee of skills.**',
        'We withdraw a badge when the subscription ends, or when it is used to deceive.',
      ],
    },
    {
      id: 'abonnements',
      title: 'Subscriptions',
      blocks: [
        { sub: 'Plans and prices' },
        'The plans, their benefits and their prices in US dollars are shown on the [Plans](/abonnements) page. You pay for one month or one year. Annual payment gives a 20% discount.',
        { sub: 'No automatic renewal' },
        '**We never take money without your approval.** If you do not pay for a new period, your benefits stop on the date shown in the app. If you renew before that date, the new period is added to the days you have left.',
        'If you start a renewal within the 48 hours before the end date and the payment is still pending, your benefits are kept for up to 48 hours after the end date.',
        { sub: 'Changing plan' },
        [
          '**To a higher plan:** you pay the price difference for the time you have left. The new plan starts as soon as the payment is confirmed. If 48 hours or less remain, you pay for a full new period.',
          '**To a lower plan:** the change takes place at the end of the current period. You pay nothing when you request it. On the end date, you approve a payment to continue with the new plan.',
        ],
        { sub: 'Free days' },
        'XERA1 may give you free subscription days. They cost nothing, do not renew and cannot be exchanged for money. When they end, your account becomes free again. If you already have another plan, these days wait until it ends. They do not give the verified badge.',
        [
          '**Invitation:** 7 days of Medium for you and for your guest, when they post their first proof with a confirmed e-mail address. Each guest counts only once, even if they create a new account. You receive these days for your first 3 guests, in total. Each guest also gives you 10 ambassador points, with no limit: they have no cash value and cannot be exchanged.',
          '**Artisan medal:** 7 days of Medium at your tenth proof, once only.',
        ],
        'We may remove days obtained with fake accounts.',
        { sub: 'Gifting a subscription' },
        'You can pay for 30 days of Standard, Medium or Pro for another member, as a single payment. They are told your name. The verified badge is not included. If this member already has the same plan, the days are added after it.',
        { sub: 'Partner codes' },
        'A partner’s code gives a 20% discount on the Medium, Pro and Elite plans. **A payment made with this code links you to that partner**, who then receives a share of the support you get. This share is described in the [Supporting creators](#soutiens) section.',
      ],
    },
    {
      id: 'paiements',
      title: 'Payments',
      blocks: [
        'Payments go through **MaishaPay**. You can pay by Mobile Money (Airtel Money, Orange Money, M-Pesa, MTN MoMo) or by Visa or Mastercard.',
        [
          'With Mobile Money, the amount may be converted into Congolese francs. By card, it is rounded up to the next dollar.',
          'The exact amount appears when you approve the payment, on the screen of your operator or of MaishaPay. Check it before you confirm.',
          'Your operator or your bank may add its own fees.',
          'A plan or a support payment is activated when the provider confirms the payment.',
        ],
        'If your money has left but nothing has been activated, write to us with the payment reference. We activate what you paid for, or we refund you.',
        'You can ask for an invoice at [hello@xera1.xyz](mailto:hello@xera1.xyz).',
      ],
    },
    {
      id: 'retractation',
      title: 'Changing your mind and refunds',
      blocks: [
        { sub: 'Within 72 hours' },
        'If you pay for a subscription for your personal use, the law allows you to change your mind without giving a reason. You have **72 hours from the activation of the plan**. This rule does not cover purchases made by a business.',
        'Write to [hello@xera1.xyz](mailto:hello@xera1.xyz) from the e-mail address of your account, with the payment reference. We refund you within 72 hours of your message. If you have started using the plan, we keep the share that matches the days used.',
        'The same rule applies to a gifted subscription and to a promoted proof: the 72 hours start when they are activated.',
        { sub: 'After 72 hours' },
        'A period that has started is no longer refunded, except in these cases:',
        [
          'you paid twice, or paid a wrong amount;',
          'we did not provide what you paid for;',
          'we close your account although you followed the rules;',
          'the law provides for a refund.',
        ],
        'Your request must reach us within 365 days of the payment.',
      ],
    },
    {
      id: 'soutiens',
      title: 'Supporting creators',
      blocks: [
        'A support payment is a sum that you freely give to a creator, from $1 to $1,000. It gives no right to a service, a product or a share of the project. **A confirmed support payment is final**, except in case of technical error, fraud or payment made without your consent.',
        { sub: 'Who can receive support' },
        'An active Medium or Pro subscription is required. With an Elite subscription, you also need 1,000 followers or an authorisation from the XERA1 team. Nobody can support themselves.',
        { sub: 'How support is shared' },
        {
          table: {
            head: ['Who receives', 'General case', 'With a partner'],
            rows: [
              ['Creator', '75%', '70%'],
              ['XERA1', '25%', '25%'],
              ['Partner', '0%', '5%'],
              ['The creator, for a support payment of $10', '$7.50', '$7'],
            ],
          },
        },
        'The “With a partner” column concerns creators who paid for a subscription with a partner’s code. It applies as long as this partnership is active. The payment provider may also deduct its own fees.',
      ],
    },
    {
      id: 'retraits',
      title: 'Withdrawals',
      blocks: [
        'You withdraw your balance to a Mobile Money account in your name. Each withdrawal is at least $5, and $5 must remain in your balance. You therefore need at least $10 to make a withdrawal.',
        'We check each request. We may refuse it if the information is false or if we suspect fraud. If a withdrawal fails or is refused, the sum stays in your balance and we tell you why.',
        'Withdraw your balance before you delete your account: deletion also erases your creator space.',
        'You declare the sums you receive to the tax authorities yourself.',
      ],
    },
    {
      id: 'visibilite',
      title: 'Visibility and advertising',
      blocks: [
        'The feed is not chronological. The order mostly depends on what you follow and like, on the reactions of other members, and on the quality of the proof, its date and how regularly its author posts. A new member’s first three proofs are pushed up for 14 days, to help them find their audience.',
        'Some plans and programmes also multiply the visibility score of a post:',
        {
          table: {
            head: ['Author of the post', 'Score multiplied by'],
            rows: [
              ['Standard plan', '1.125'],
              ['Medium plan', '1.5'],
              ['Pro plan', '3'],
              ['Verified Pro Page', '5'],
              ['Member with the Fata Challenge badge', '5'],
            ],
          },
        },
        'To keep the feed varied, posts whose score is multiplied by 3 or more take at most 5 places out of 10 in “For you”. This limit no longer applies when there are not enough other posts to show you.',
        'A higher score does not guarantee any number of views.',
        'A member can also pay $2 to promote one of their proofs for 3 days. It is then suggested to other members in “For you”. The payment changes neither medals nor rankings.',
        'Ads and promoted proofs are marked “Sponsored”. You can hide them.',
      ],
    },
    {
      id: 'comptes-automatises',
      title: 'XERA1 automated accounts',
      blocks: [
        'XERA1 may use its own automated accounts to liven up the platform. They do not correspond to real people: their names are generated. They can post, encourage and view content. **Their actions may therefore count in the views and encouragements shown.**',
      ],
    },
    {
      id: 'tiers',
      title: 'Partners and external services',
      blocks: [
        'You can connect XERA1 to other services, such as GitHub, Google or Fata, or send a project to a partner. These services have their own terms. We are not responsible for how they work.',
        'A challenge depends on its organiser, named on the challenge page. The organiser sets the conditions for taking part and awards the rewards.',
        'A partnership does not mean that XERA1 vouches for a profile, a project or an offer.',
      ],
    },
    {
      id: 'propriete',
      title: 'What belongs to XERA1',
      blocks: [
        'The XERA1 name, logo, interface and code are protected. You can share links and screenshots, and use the [partner API](/docs/api/partenaires) in line with its documentation. For any other use, ask for our written consent.',
      ],
    },
    {
      id: 'disponibilite',
      title: 'Availability',
      blocks: [
        'We do what is necessary to keep XERA1 accessible, but a failure or maintenance may interrupt it. We announce planned interruptions in advance.',
        'Keep a copy of your important files: XERA1 is not a backup service.',
      ],
    },
    {
      id: 'fermeture',
      title: 'Suspension and closure of the account',
      blocks: [
        { sub: 'At your request' },
        'You can delete your account at any time in [Settings](/reglages). Deletion is permanent and ends your subscription. The remaining days are refunded only in the cases listed in the [Changing your mind and refunds](#retractation) section.',
        { sub: 'By XERA1' },
        'We may hide content, withdraw a badge, or suspend or close an account that does not comply with these terms or with the [Usage Policy](/politique-utilisation). We notify you and give you our reasons, except in an emergency or if the law forbids it. You can [contest the decision](/politique-utilisation#contester).',
        'If we close your account, we pay you the balance of your support payments, except for sums linked to fraud.',
      ],
    },
    {
      id: 'responsabilite',
      title: 'Liability',
      blocks: [
        'We are responsible for the services we owe you and for damage caused by our faults.',
        'We are not responsible for:',
        [
          'content posted by members. We act when prohibited content is reported to us;',
          'agreements made between members, such as a hire or a sale;',
          'the operation of external services;',
          'the effects of force majeure, meaning an event that cannot be foreseen or prevented.',
        ],
        'Nothing in these terms reduces the rights the law gives you.',
      ],
    },
    {
      id: 'modification',
      title: 'Changes to these terms',
      blocks: [
        'We may change these terms when the service evolves, for security reasons or when the law changes.',
        'We notify you by e-mail or in the app **at least 30 working days before** the planned date. If you refuse, you can delete your account without penalty, up to 60 working days after that date. Until that period ends, the new version applies to you only if you expressly accept it.',
        `This version applies from sign-up to accounts created from ${UPDATED} onwards. Older accounts follow the period described above.`,
      ],
    },
    {
      id: 'litiges',
      title: 'Complaints and applicable law',
      blocks: [
        'First write to [hello@xera1.xyz](mailto:hello@xera1.xyz). We reply **within 72 hours**.',
        'If our reply does not suit you, you can ask the digital regulatory authority for an amicable settlement, or go to court. The ARPTC currently carries out this role on a provisional basis.',
        'These terms are governed by the law of the Democratic Republic of the Congo, in particular Ordinance-Law No. 23/010 of 13 March 2023 on the Digital Code. The Congolese courts have jurisdiction. If you live in another country, you keep the protections that its law makes mandatory.',
      ],
    },
  ],
};
