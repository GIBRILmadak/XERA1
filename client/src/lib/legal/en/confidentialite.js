/** Traduction anglaise de ../confidentialite.js, qui fait foi. Mêmes sections, mêmes liens, mêmes lignes. */
export default {
  slug: 'privacy',
  path: '/privacy',
  icon: 'shield_person',
  tab: 'Privacy',
  title: 'Privacy Policy',
  updated: '14 December 2026',
  intro: 'This policy explains which data XERA1 uses, why, who it is shared with, and how you stay in control.',
  summary: [
    'Your posts and projects are public. Your messages are not.',
    'We do not sell your data. We use no advertising cookies and no audience measurement tools.',
    'Your bank card number never goes through our servers.',
    'Our providers store your data outside the Democratic Republic of the Congo.',
    'You can ask for a copy of your data, or have it corrected or erased. We reply within 30 days.',
  ],
  sections: [
    {
      id: 'responsable',
      title: 'Who is responsible for your data',
      blocks: [
        'XERA1 decides how your data is used and is responsible for it. For any question or request, write to [hello@xera1.xyz](mailto:hello@xera1.xyz).',
        { publisher: true },
      ],
    },
    {
      id: 'donnees',
      title: 'The data we use',
      blocks: [
        {
          table: {
            head: ['Category', 'What it contains'],
            rows: [
              ['Account', 'E-mail address, name, sign-in method (password or Google), dates on which you accepted the Terms and this policy. Your password is stored in a form that no one can read.'],
              ['Profile', 'Photo, banner, title, bio, social networks, appearance and privacy settings, field chosen when you joined. Country, province and city if you add them.'],
              ['Posts', 'Texts, replies, images, videos, projects, steps, hashtags and mentions. C2PA information read from your files, for example the use of artificial intelligence.'],
              ['Activity', 'Members and pages you follow, encouragements, posts viewed or hidden, notifications, momentum score.'],
              ['Invitations and challenges', 'Person who invited you, projects you witness, school and city chosen for the challenges.'],
              ['Profile visits', 'Profile visited, day and screen you came from, when you are signed in. Kept for 90 days.'],
              ['Messages', 'Texts, attachments, dates sent and read, blocks and reports.'],
              ['Live streams', 'Title, settings, presence in a live stream and chat messages. XERA1 does not record the video.'],
              ['Pro Pages', 'Page information, recruitment needs, certifications, and contact requests (name, company, e-mail).'],
              ['Payments', 'Plan, amount, currency, date, status and references. For your Mobile Money number, only a fingerprint and the last three digits.'],
              ['Withdrawals', 'Account holder’s name, operator and full number of the Mobile Money account that receives the money.'],
              ['Connected tools', 'Identifier of the connected account, encrypted access authorisations and synchronised activity, such as your GitHub calendar.'],
              ['Push notifications', 'Technical address supplied by your browser or phone, language, time zone and notification choices. Only if you turn them on.'],
              ['Technical data', 'IP address, type of device and browser, errors, in our hosting providers’ logs.'],
            ],
          },
        },
        'Most of this data comes from you or from your use of XERA1. Some comes from the services you connect, such as Google or GitHub.',
        'An e-mail address and a name are required to create an account. The rest is optional, but a feature may not work without the data it needs. For example, a Mobile Money payment requires a phone number.',
        'We do not ask you for any data about your health, religion, political opinions or origin. Avoid posting it if you do not want it to be public.',
      ],
    },
    {
      id: 'finalites',
      title: 'Why we use it',
      blocks: [
        {
          table: {
            head: ['To', 'What allows us to'],
            rows: [
              ['Create your account, display your profile and posts, deliver your messages and live streams', 'Your consent and the Terms'],
              ['Collect payments, activate plans, share support payments and send withdrawals', 'The Terms'],
              ['Rank the feed and suggest profiles', 'Your consent'],
              ['Connect a tool or send a project to a partner', 'Your consent, given at the time of the action'],
              ['Tell you about a support payment, an end date or an important change', 'The Terms'],
              ['Send you push notifications', 'Your consent, given on each device'],
              ['Send you reminders by e-mail', 'Your consent, which you can withdraw in settings'],
              ['Handle reports, prevent fraud and protect accounts', 'The law and the Terms'],
              ['Keep proof of payment and answer the authorities', 'The law'],
            ],
          },
        },
        'You give your consent when you sign up, by ticking the box for this policy. **You can withdraw it at any time**: change the setting concerned, write to us or delete your account. Withdrawing it does not cancel what was done before.',
      ],
    },
    {
      id: 'visible',
      title: 'What others see',
      blocks: [
        'Your profile, posts, replies, projects, badges and public numbers are visible to everyone, even without an account. Search engines may also display them.',
        'The Privacy tab of [Edit my profile](/reglages/profil) lets you choose:',
        [
          'who sees the content of your profile page;',
          'who can write to you;',
          'whether you appear in searches and suggestions;',
          'whether your statistics, social networks, activity and GitHub calendar are shown.',
        ],
        '**These settings have a limit.** Even if your profile page is hidden, your posts and projects may remain visible in the feed, in search and in shared links. To remove a post everywhere, delete it.',
        'Members know how many people visited their profile and, depending on their plan, where they came from. **They never know who.** The witnesses of a project are visible to its owner. The ranking of schools and cities shows totals, not the list of members.',
        'Your location is hidden until you choose to show it.',
      ],
    },
    {
      id: 'messages',
      title: 'Messages and live streams',
      blocks: [
        'Your messages are visible to the participants in the conversation. They are stored by our hosting provider and **are not end-to-end encrypted**. The XERA1 team reads them only if a message is reported or if the law requires it.',
        'Deleting a message erases its text and attachment for everyone. If the message was reported before that, we keep a copy of its text for as long as it takes to handle the report.',
        'During a live stream, the video goes directly from one device to another. **Other participants can therefore, technically, see your IP address.**',
      ],
    },
    {
      id: 'classement',
      title: 'Ranking and talent search',
      blocks: [
        'Automatic calculations decide the order of the feed. They use what you follow, open, encourage or hide, how long you spend on a post, the reactions of other members, including those who like the same content as you, the quality and date of posts, how regularly their author posts, whether the author joined XERA1 recently and the benefits described in the [Terms](/cgu#visibilite). Some of these preferences stay on your device.',
        'Elite subscribers can search for profiles with Talent Explorer. Results are ranked by a “momentum score”, calculated from your regularity and your proofs. A Pro Page can also compare public profiles with its recruitment needs.',
        'None of these calculations makes a decision for you or for a recruiter. To stop appearing in these searches, turn off “Appear in searches and suggestions” in [Edit my profile](/reglages/profil).',
      ],
    },
    {
      id: 'destinataires',
      title: 'Who we share your data with',
      blocks: [
        '**We do not sell your data.** We share it with the providers that keep XERA1 running. Each one receives only what it needs.',
        {
          table: {
            wide: true,
            head: ['Provider', 'Its role', 'What it receives'],
            rows: [
              ['Supabase', 'Database, sign-in and files', 'The data of the service'],
              ['Vercel', 'Hosting of the site and the API', 'IP address and requests'],
              ['MaishaPay', 'Payments', 'Mobile Money number and operator. By card: name, e-mail, phone and card type'],
              ['Payout provider', 'Sending withdrawals', 'Account holder’s name, operator, number and amount'],
              ['Resend', 'Sending e-mails', 'E-mail address and content of the message'],
              ['Google, Apple, Mozilla or Microsoft, depending on your device', 'Delivery of push notifications', 'Technical address of the device. In a browser, the content is encrypted. In the mobile app, it goes through Google and Apple'],
              ['Google', 'Google sign-in, fonts, connecting live streams', 'IP address, and your Google account if you use it to sign in'],
              ['GIPHY', 'GIF search', 'Words searched and IP address'],
              ['OpenStreetMap and komoot', 'City search', 'Text searched or rounded position, without your identity'],
              ['DiceBear and Broadside', 'Avatar images', 'IP address'],
            ],
          },
        },
        'We may also pass data to the courts or to an authority that asks for it under the rules set by law.',
      ],
    },
    {
      id: 'partenaires',
      title: 'What partners receive',
      blocks: [
        [
          '**Fata:** if you connect your Fata account, we send it your Fata identifier, the challenge, the step completed, the date and the time. Nothing else.',
          '**Partners to whom you send a project:** you choose the project and the information to share. You can withdraw it later, but the partner may keep the copy already received. Ask them directly to erase it.',
          '**Partner whose discount code you used:** for each support payment you receive, they see the date, the amount, their share and your XERA1 identifier.',
          '**Pro Pages:** when you fill in their contact form, they receive your name, your company and your e-mail.',
        ],
        'Each partner is responsible for how it uses this data.',
      ],
    },
    {
      id: 'transfert',
      title: 'Data stored outside the country',
      blocks: [
        'Most of our providers are based in the United States or in Europe. Your data is therefore stored and used **outside the Democratic Republic of the Congo**. The protection rules of these countries may differ, and their authorities may ask for access to the data.',
        'XERA1 cannot work without these providers. By accepting this policy, you accept this transfer (article 202 of the Digital Code).',
      ],
    },
    {
      id: 'localisation',
      title: 'Location',
      blocks: [
        'Location is optional. If you ask to be located automatically, your position is rounded to about one kilometre and is used only to find your city. We do not store it. We keep the country, province and city, which you can erase at any time.',
      ],
    },
    {
      id: 'appareil',
      title: 'What is stored on your device',
      blocks: [
        'XERA1 sets no advertising cookies. The app keeps what it needs in your browser:',
        [
          'your sign-in, so that you are not asked for your password at every visit;',
          'your theme and language;',
          'the posts you have saved or hidden, and the ads already closed;',
          'your feed preferences;',
          'the draft of your next post, deleted once it is sent;',
          'the tips and invitations already shown;',
          'the current challenge and the actions waiting to be sent.',
        ],
        'You can erase everything by deleting the site’s data in your browser. You will then have to sign in again.',
        'Push notifications need your consent: XERA1 asks you after you sign in. They may show a member’s name and the start of their message on your screen. In [Settings](/reglages), you can hide this preview or turn everything off.',
        'The ads in the feed are the same for everyone. We count their views and clicks without linking them to your account.',
        'The Android app asks for access to the camera and microphone only for live streams and videos. You can refuse.',
      ],
    },
    {
      id: 'durees',
      title: 'How long we keep your data',
      blocks: [
        {
          table: {
            head: ['Data', 'Duration'],
            rows: [
              ['Account and profile', 'Until the account is deleted'],
              ['Posts, projects and messages', 'Until they, or the account, are deleted'],
              ['Uploaded files', 'At most 30 days after the account is deleted'],
              ['Actions in the feed (views, duration, hiding)', 'At most 90 days'],
              ['Profile visits', '90 days'],
              ['Fingerprint of an invited person’s e-mail address, so that the reward is given only once', '1 year after the reward, even if the account is deleted'],
              ['Feed order calculated for you', '48 hours'],
              ['Authorisations of connected tools', 'Until you disconnect the tool'],
              ['Devices registered for push notifications', 'Until you turn them off, sign out or delete the account'],
              ['Reports', 'As long as it takes to handle the case and answer an appeal'],
              ['Payments, support payments and withdrawals', '10 years, the retention period for accounting records'],
              ['Technical logs', 'The period set by each hosting provider'],
            ],
          },
        },
      ],
    },
    {
      id: 'securite',
      title: 'Security',
      blocks: [
        'Exchanges with XERA1 are encrypted. Each member can access only their own private data. Authorisations of connected tools are encrypted, and message attachments are kept in a private space.',
        'No system is infallible. If a leak affects your data, we notify you without delay, as well as the data protection authority.',
      ],
    },
    {
      id: 'droits',
      title: 'Your rights',
      blocks: [
        'You can ask us, free of charge:',
        [
          'whether we hold data about you, and for a readable and reusable copy of it;',
          'to correct false or incomplete data;',
          'to erase your data;',
          'to stop using it for a specific purpose, such as e-mail announcements or talent search;',
          'to withdraw your consent;',
          'to follow your instructions about your data after your death.',
        ],
        'You can do many things without writing to us: edit your profile, delete a post or a message, turn off reminders, disconnect a tool or [delete your account](/reglages).',
        'For the rest, write to [hello@xera1.xyz](mailto:hello@xera1.xyz) from the e-mail address of your account. **We reply within 30 days.** If the request is complex, this period may be extended by 60 days: we then tell you why.',
        'If our reply does not suit you, you can file a complaint with the data protection authority, whose role is currently carried out by the ARPTC on a provisional basis, or go to the magistrates’ court (tribunal de paix).',
        'If you live in a country that gives you other rights, for example in the European Union, those rights also apply.',
      ],
    },
    {
      id: 'suppression',
      title: 'Deleting your account',
      blocks: [
        'Open [Settings](/reglages), then “Delete my account”. Your profile and access are erased immediately, and you cannot go back.',
        'The files you uploaded and the other data that identifies you are erased within 30 days. We keep only what the law requires us to keep, such as proof of payment.',
      ],
    },
    {
      id: 'mineurs',
      title: 'Minors',
      blocks: [
        'XERA1 is open from the age of 13. Before 18, a parent or guardian must consent to the use of the data (article 247 of the Digital Code).',
        'If you are a parent or guardian and your child uses XERA1 without your consent, write to [hello@xera1.xyz](mailto:hello@xera1.xyz). We will delete their account and data.',
      ],
    },
    {
      id: 'changements',
      title: 'Changes to this policy',
      blocks: [
        'We notify you by e-mail or in the app before any important change, within the periods set by the [Terms](/cgu#modification). If a new use of your data requires your consent, we ask you for it before we start.',
      ],
    },
  ],
};
