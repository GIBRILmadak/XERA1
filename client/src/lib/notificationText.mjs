/**
 * Textes des notifications, partagés par l'application React et par le serveur
 * (server/push-service.js). Ce fichier ne doit rien importer : il est aussi lu
 * par Node.
 *
 * La base enregistre les messages en français. Pour un appareil réglé en
 * anglais, on les traduit ici d'après leur forme ; un message inconnu garde son
 * texte d'origine plutôt que de disparaître.
 */

export const normalizeLang = (value) => (/^en\b/i.test(String(value || '').trim()) ? 'en' : 'fr');

const TITLES = {
  follow: ['Nouvel abonné', 'New follower'],
  encouragement: ['Nouvel encouragement', 'New encouragement'],
  like: ['Nouvel encouragement', 'New encouragement'],
  comment: ['Nouvelle réponse', 'New reply'],
  announcement_reply: ['Nouvelle réponse', 'New reply'],
  mention: ['Nouvelle mention', 'New mention'],
  message: ['Nouveau message', 'New message'],
  stream: ['En direct', 'Live now'],
  live: ['En direct', 'Live now'],
  live_start: ['En direct', 'Live now'],
  live_chat: ['Message du live', 'Live chat'],
  collaboration: ['Collaboration', 'Collaboration'],
  arc_follow: ['Projet suivi', 'Project followed'],
  post_result: ['Votre preuve a été vue', 'Your proof was seen'],
  artisan_reward: ['Médaille Artisan', 'Artisan medal'],
  gift_received: ['Un cadeau pour vous', 'A gift for you'],
  gift_sent: ['Cadeau envoyé', 'Gift sent'],
  boost_started: ['Preuve mise en avant', 'Proof promoted'],
  monthly_recap: ['Votre bilan du mois', 'Your monthly recap'],
  witness_update: ['Un projet que vous suivez avance', 'A project you witness is moving'],
  witness_joined: ['Nouveau témoin', 'New witness'],
  team_joined: ['Votre équipe s’agrandit', 'Your team is growing'],
  referral_joined: ['Votre ami est arrivé', 'Your friend has joined'],
  referral_welcome: ['Un cadeau vous attend', 'A gift is waiting for you'],
  referral_reward: ['Invitation réussie', 'Successful invitation'],
  plan_bonus_ending: ['Vos jours offerts', 'Your free days'],
  plan_bonus_ended: ['Vos jours offerts', 'Your free days'],
  new_arc: ['Nouveau projet', 'New project'],
  new_update: ['Nouvelle preuve', 'New proof'],
  milestone: ['Jalon validé', 'Milestone confirmed'],
  achievement: ['Nouveau badge', 'New badge'],
  badge: ['Nouveau badge', 'New badge'],
  fata: ['Fata', 'Fata'],
  support: ['Nouveau soutien', 'New support'],
  payment: ['Paiement', 'Payment'],
  subscription_activated: ['Abonnement confirmé', 'Subscription confirmed'],
  subscription_expiry_7d: ['Abonnement bientôt terminé', 'Subscription ending soon'],
  subscription_expiry_3d: ['Abonnement bientôt terminé', 'Subscription ending soon'],
  subscription_expiry_1d: ['Abonnement bientôt terminé', 'Subscription ending soon'],
  subscription_expiry_0d: ['Abonnement terminé', 'Subscription ended'],
  withdrawal_requested: ['Demande de retrait', 'Withdrawal request'],
  withdrawal_processing: ['Retrait en cours', 'Withdrawal in progress'],
  withdrawal_paid: ['Retrait payé', 'Withdrawal paid'],
  withdrawal_rejected: ['Retrait refusé', 'Withdrawal refused'],
  moderation: ['Modération', 'Moderation'],
};

export function notificationTitle(type, lang = 'fr') {
  const pair = TITLES[String(type || '')] || ['XERA1', 'XERA1'];
  return normalizeLang(lang) === 'en' ? pair[1] : pair[0];
}

// ---------------------------------------------------------------- Traduction

const ANONYMOUS = {
  "quelqu'un": 'Someone',
  'un membre': 'A member',
  'un utilisateur': 'A member',
  utilisateur: 'A member',
  'un créateur': 'A creator',
};
const person = (name) => ANONYMOUS[String(name).trim().toLowerCase().replace('’', "'")] || name;

const plural = (count, one, many = `${one}s`) => `${count} ${Number(count) === 1 ? one : many}`;

function englishDate(value) {
  const [day, month, year] = value.split('/').map(Number);
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

const MONTHS = { janvier: 'January', février: 'February', mars: 'March', avril: 'April', mai: 'May', juin: 'June', juillet: 'July', août: 'August', septembre: 'September', octobre: 'October', novembre: 'November', décembre: 'December' };

const NAME = '(?<who>.+?)';
const DATE = '(?<date>\\d{2}/\\d{2}/\\d{4})';
const rule = (pattern, build) => [new RegExp(`^${pattern}$`, 's'), build];

const RULES = [
  rule(`${NAME} (?:a commencé à vous suivre|vous suit(?: maintenant)?|s['’]est abonnée?(?:\\(e\\))? à vous)\\.?`, (g) => `${person(g.who)} started following you`),
  rule(`${NAME} a encouragé (?:votre (?:preuve|publication) )?« (?<title>.*) »\\.?`, (g) => (g.title.trim() ? `${person(g.who)} encouraged your proof “${g.title}”` : `${person(g.who)} encouraged your proof`)),
  rule(`${NAME} a encouragé votre (?:preuve|publication)\\.?`, (g) => `${person(g.who)} encouraged your proof`),
  rule(`${NAME} vous a mentionnée?(?:\\(e\\))? dans une publication(?: : « (?<title>.*) »)?\\.?`, (g) => `${person(g.who)} mentioned you in a post${g.title ? `: “${g.title}”` : ''}`),
  rule(`${NAME} a mentionné votre Page Pro « (?<page>.+?) » dans une publication(?: : « (?<title>.*) »)?\\.?`, (g) => `${person(g.who)} mentioned your Pro Page “${g.page}” in a post${g.title ? `: “${g.title}”` : ''}`),
  rule(`${NAME} vous a envoyée? (?<amount>\\S+(?: USD)?) de soutien\\.?(?: Message\\s?: "(?<text>.*)")?`, (g) => `${person(g.who)} sent you ${g.amount} of support.${g.text ? ` Message: “${g.text}”` : ''}`),
  rule(`${NAME} a validé le jalon « (?<title>.*) »\\.?`, (g) => `${person(g.who)} confirmed the milestone “${g.title}”`),
  rule(`${NAME} (?:est en (?:live|direct)|a (?:lancé|démarré|commencé) un (?:live|direct|stream))(?: maintenant)?(?:\\s*[:!.-]*\\s*(?:« (?<title>.*) »|"(?<title2>.*)"))?\\s*[!.]?`, (g) => `${person(g.who)} is live now${g.title || g.title2 ? `: “${g.title || g.title2}”` : ''}`),
  rule(`${NAME} a répondu à votre (?:preuve|publication) « (?<title>.*) »\\.?`, (g) => (g.title.trim() ? `${person(g.who)} replied to your proof “${g.title}”` : `${person(g.who)} replied to your proof`)),
  rule(`${NAME} vous a répondu sous « (?<title>.*) »\\.?`, (g) => (g.title.trim() ? `${person(g.who)} replied to you under “${g.title}”` : `${person(g.who)} replied to you`)),
  rule('Votre preuve « (?<title>.*) » : (?<views>\\d+) vues?, (?<fires>\\d+) encouragements?, (?<replies>\\d+) réponses?\\.?', (g) => `Your proof${g.title.trim() ? ` “${g.title}”` : ''}: ${plural(g.views, 'view')}, ${plural(g.fires, 'encouragement')}, ${plural(g.replies, 'reply', 'replies')}.`),
  rule(`${NAME} a avancé sur le projet « (?<title>.*) » dont vous êtes témoin\\.?`, (g) => `${person(g.who)} made progress on “${g.title}”, the project you witness`),
  rule(`${NAME} est maintenant témoin de votre projet « (?<title>.*) »\\.?`, (g) => `${person(g.who)} is now a witness of your project “${g.title}”`),
  rule(`${NAME} a rejoint l['’]équipe de votre projet « (?<title>.*) »\\.?`, (g) => `${person(g.who)} joined the team of your project “${g.title}”`),
  rule('Médaille Artisan : (?<days>\\d+) jours de Medium vous sont offerts\\. Rien ne vous sera facturé\\.?', (g) => `Artisan medal: you get ${g.days} free days of Medium. You will not be charged.`),
  rule(`${NAME} vous offre (?<days>\\d+) jours de (?<plan>\\w+)\\.?`, (g) => `${person(g.who)} is giving you ${g.days} days of ${g.plan}.`),
  rule(`Votre cadeau est arrivé : (?<days>\\d+) jours de (?<plan>\\w+) pour ${NAME}\\.?`, (g) => `Your gift has arrived: ${g.days} days of ${g.plan} for ${person(g.who)}.`),
  rule(`Votre preuve est mise en avant jusqu['’]au ${DATE}\\.?`, (g) => `Your proof is promoted until ${englishDate(g.date)}.`),
  rule(`Votre bilan d(?:e |['’])(?<month>\\S+) est prêt : (?<count>\\d+) preuves? publiées?\\.?`, (g) => `Your ${MONTHS[g.month] || 'monthly'} recap is ready: ${plural(g.count, 'proof')} posted.`),
  rule('Votre première preuve est en ligne : (?<days>\\d+) jours de Medium vous sont offerts\\.?', (g) => `Your first proof is online: enjoy ${g.days} free days of Medium.`),
  rule(`${NAME} a rejoint XERA1 grâce à vous\\.(?<reward> Sa première preuve vous donnera (?<days>\\d+) jours de Medium\\.| Sa première preuve vous donnera (?<points>\\d+) points d’ambassadeur\\.)?`, (g) => `${person(g.who)} joined XERA1 thanks to you.${g.days ? ` Their first proof will give you ${g.days} days of Medium.` : g.points ? ` Their first proof will give you ${g.points} ambassador points.` : ''}`),
  rule('Un cadeau vous attend : (?<days>\\d+) jours de Medium dès votre première preuve\\.?', (g) => `A gift is waiting for you: ${g.days} days of Medium with your first proof.`),
  rule(`${NAME} a publié sa première preuve grâce à vous : (?:(?<days>\\d+) jours de Medium et )?(?<points>\\d+) points d’ambassadeur pour vous\\.?`, (g) => `${person(g.who)} published a first proof thanks to you: ${g.days ? `${g.days} days of Medium and ` : ''}${g.points} ambassador points for you.`),
  rule(`${NAME} a publié sa première preuve grâce à vous(?: : (?<days>\\d+) jours de Medium vous sont offerts)?\\.?`, (g) => `${person(g.who)} published a first proof thanks to you${g.days ? `: enjoy ${g.days} free days of Medium` : ''}.`),
  rule(`Vos jours (?<plan>\\S+) offerts se terminent le ${DATE}\\..*`, (g) => `Your free ${g.plan} days end on ${englishDate(g.date)}. You will not be charged.`),
  rule(`Vos jours (?<plan>\\S+) offerts sont terminés\\..*`, (g) => `Your free ${g.plan} days are over. You are not charged. See what they changed.`),
  rule('Fata a enregistré votre ARC pour le challenge\\.?', () => 'Fata registered your ARC for the challenge'),
  rule(`Paiement confirmé : votre plan (?<plan>\\S+) (?<cycle>mensuel|annuel) et votre badge sont actifs jusqu['’]au ${DATE}\\.?`, (g) => `Payment confirmed: your ${g.cycle === 'annuel' ? 'yearly' : 'monthly'} ${g.plan} plan and your badge are active until ${englishDate(g.date)}.`),
  rule(`Votre abonnement (?<plan>\\S+) et votre badge expirent dans (?<days>\\d+) jours? \\(${DATE}\\)\\..*`, (g) => `Your ${g.plan} subscription and your badge end in ${g.days} day${Number(g.days) > 1 ? 's' : ''} (${englishDate(g.date)}). Renew it to keep your benefits.`),
  rule(`Votre abonnement (?<plan>\\S+) et votre badge expirent aujourd['’]hui \\(${DATE}\\)\\..*`, (g) => `Your ${g.plan} subscription and your badge end today (${englishDate(g.date)}). Renew it to keep your benefits.`),
  rule(`Votre abonnement (?<plan>\\S+) a expiré le ${DATE}\\..*`, (g) => `Your ${g.plan} subscription ended on ${englishDate(g.date)}. Renew it to get your benefits back.`),
  rule(`Votre retrait de (?<amount>\\S+) est en cours de traitement\\.`, (g) => `Your withdrawal of ${g.amount} is being processed.`),
  rule(`Votre retrait de (?<amount>\\S+) est payé\\. Référence de l['’]opérateur : (?<ref>.+)\\.`, (g) => `Your withdrawal of ${g.amount} is paid. Operator reference: ${g.ref}.`),
  rule(`Votre retrait de (?<amount>\\S+) est refusé\\. Motif : (?<reason>.+?)\\.? Le montant reste dans votre portefeuille\\.`, (g) => `Your withdrawal of ${g.amount} is refused. Reason: ${g.reason}. The amount stays in your wallet.`),
  rule(`${NAME} demande un retrait de (?<amount>\\S+)\\.`, (g) => `${person(g.who)} requests a withdrawal of ${g.amount}.`),
  rule(`Votre compte est suspendu jusqu['’]au ${DATE}\\. Motif : (?<reason>.*)`, (g) => `Your account is suspended until ${englishDate(g.date)}. Reason: ${g.reason}`),
];

/** Phrase de secours en anglais quand la forme exacte du message n'est pas connue. */
const GENERIC = {
  follow: (who) => `${who} started following you`,
  encouragement: (who) => `${who} encouraged one of your proofs`,
  like: (who) => `${who} encouraged one of your proofs`,
  mention: (who) => `${who} mentioned you in a post`,
  comment: (who) => `${who} replied to you`,
  announcement_reply: (who) => `${who} replied to you`,
  stream: (who) => `${who} is live now`,
  live: (who) => `${who} is live now`,
  live_start: (who) => `${who} is live now`,
  arc_follow: (who) => `${who} follows your project`,
  new_arc: (who) => `${who} started a new project`,
  new_update: (who) => `${who} published a new proof`,
  collaboration: (who) => `${who} has news about a collaboration`,
};

/** Texte d'une notification dans la langue voulue. */
export function notificationMessage({ type, message, title, actorName } = {}, lang = 'fr') {
  const text = String(message || title || '').trim();
  if (normalizeLang(lang) !== 'en') return text || 'Nouvelle activité';
  for (const [pattern, build] of RULES) {
    const match = text.match(pattern);
    if (match) return build(match.groups || {});
  }
  const name = String(actorName || '').trim();
  if (GENERIC[type]) return GENERIC[type](name || 'Someone');
  return text || 'New activity';
}

// ---------------------------------------------------------------- Liens

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Adresse React d'une notification. Les anciennes formes enregistrées par
 * l'interface précédente (profile.html, stream?id=…) sont converties. Un lien
 * vers un autre site n'est jamais suivi.
 */
export function notificationTarget(n) {
  let link = String(n?.link || '').trim();
  const absolute = link.match(/^https?:\/\/([^/?#]+)([^]*)$/i);
  if (absolute) link = /^(www\.)?xera1\.xyz$/i.test(absolute[1]) ? absolute[2] || '/' : '';
  if (/^\/[/\\]/.test(link) || /^[a-z][a-z0-9+.-]*:/i.test(link)) link = '';
  const id = link.match(UUID)?.[0];
  if (/^\/?(stream|live)\b|stream\.html/.test(link) && id) return `/live/${id}`;
  if (/^\/?profile\b|profile\.html/.test(link) && id) return `/u/${id}`;
  if (/content=|\/share\//.test(link) && id && !/\/share\/profile\//.test(link)) return `/share/${id}`;
  if (link.startsWith('/') && !/\.html\b/i.test(link)) return link;
  const legacyPage = link.match(/^\/?([a-z-]+)\.html(\?.*)?$/i);
  if (legacyPage) return `/${legacyPage[1] === 'index' ? '' : legacyPage[1]}${legacyPage[2] || ''}`;
  if (n?.type === 'fata') return '/fata';
  const actorId = n?.actor?.id || n?.actor_id;
  return actorId ? `/u/${actorId}` : null;
}

// ---------------------------------------------------------------- Push

const oneLine = (value, max) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** Ce qu'on peut montrer d'un message privé, selon sa nature. */
export function messagePreview(message, lang = 'fr') {
  const en = normalizeLang(lang) === 'en';
  const body = oneLine(message?.body, 140);
  const kind = message?.message_kind || (message?.media_type ? 'media' : 'text');
  if (kind === 'voice' || message?.media_type === 'audio') return en ? '🎤 Voice message' : '🎤 Message vocal';
  if (kind === 'gif') return 'GIF';
  if (kind === 'sticker') return en ? 'Sticker' : 'Sticker';
  if (kind === 'location') return en ? '📍 Shared location' : '📍 Position partagée';
  if (kind === 'media') {
    const label = message?.media_type === 'video' ? (en ? '🎬 Video' : '🎬 Vidéo') : '📷 Photo';
    return body ? `${label} · ${body}` : label;
  }
  return body || (en ? 'New message' : 'Nouveau message');
}

/** Contenu d'un push pour une ligne de la table « notifications ». */
export function buildNotificationPush(row, { lang = 'fr', actorName = '', showPreview = true } = {}) {
  let body = notificationMessage({ ...row, actorName }, lang);
  if (!showPreview) {
    // Le mot joint à un soutien et le motif d'une décision restent privés.
    body = body
      .replace(/\s*Message\s?: ?["“][^]*$/, '')
      .replace(/\s*(Motif|Reason)\s?: [^]*$/, '');
  }
  return {
    title: notificationTitle(row?.type, lang),
    body: oneLine(body, 220),
    url: notificationTarget(row) || '/notifications',
    tag: `n:${row?.id || ''}`,
    renotify: false,
  };
}

/** Contenu d'un push pour un message privé. */
export function buildMessagePush(message, { lang = 'fr', senderName = '', showPreview = true } = {}) {
  const en = normalizeLang(lang) === 'en';
  return {
    title: oneLine(senderName, 60) || (en ? 'New message' : 'Nouveau message'),
    body: showPreview ? messagePreview(message, lang) : en ? 'Sent you a message' : 'Vous a envoyé un message',
    url: `/messages/${message?.conversation_id || ''}`,
    tag: `dm:${message?.conversation_id || ''}`,
    renotify: true,
    conversationId: message?.conversation_id || null,
  };
}

const REMINDERS = {
  starter_1: {
    fr: () => ['Votre première preuve', 'Sur quoi travaillez-vous ? Une photo et une phrase suffisent.'],
    en: () => ['Your first proof', 'What are you working on? One photo and one sentence are enough.'],
  },
  starter_2: {
    fr: () => ['Deuxième preuve : 1 sur 3 déjà faite', 'Qu’est-ce qui a avancé ou bloqué depuis la dernière fois ?'],
    en: () => ['Second proof: 1 of 3 already done', 'What moved forward or got stuck since last time?'],
  },
  starter_3: {
    fr: () => ['Plus qu’une preuve', 'Montrez l’avant et l’après : c’est la dernière étape avant votre badge « Bâtisseur lancé ».'],
    en: () => ['Only one proof left', 'Show the before and after: it’s the last step before your “Builder launched” badge.'],
  },
  daily_post: {
    fr: ({ project }) => ['Un petit rappel', `« ${project} » est toujours en cours. Une photo et deux lignes suffisent pour garder le fil.`],
    en: ({ project }) => ['A quick reminder', `“${project}” is still in progress. One photo and two lines are enough to keep going.`],
  },
  friday: {
    fr: ({ project }) => ['Vendredi, je montre', `Qu’est-ce qui a avancé cette semaine sur « ${project} » ? Une photo suffit.`],
    en: ({ project }) => ['Show-it Friday', `What moved forward this week on “${project}”? One photo is enough.`],
  },
  inactive_week: {
    fr: ({ project }) => ['Une semaine sans nouvelles', `Votre projet « ${project} » vous attend là où vous l’avez laissé.`],
    en: ({ project }) => ['A week without news', `Your project “${project}” is waiting right where you left it.`],
  },
  no_project: {
    fr: () => ['Votre premier projet', 'Montrez ce que vous construisez : cinq minutes suffisent pour commencer.'],
    en: () => ['Your first project', 'Show what you are building: five minutes are enough to get started.'],
  },
  social_progress: {
    fr: ({ author, title }) => [`${author} avance`, title ? `Nouvelle preuve : « ${title} ». Et de votre côté ?` : 'Une nouvelle preuve est en ligne. Et de votre côté ?'],
    en: ({ author, title }) => [`${author} is moving forward`, title ? `New proof: “${title}”. How about you?` : 'A new proof is online. How about you?'],
  },
};

/** Contenu d'un rappel (« vous n'avez rien publié depuis… »). */
export function buildReminderPush(type, data = {}, lang = 'fr') {
  const texts = REMINDERS[type];
  if (!texts) return null;
  const en = normalizeLang(lang) === 'en';
  const [title, body] = texts[en ? 'en' : 'fr']({
    project: oneLine(data.project, 60) || (en ? 'Your project' : 'Votre projet'),
    author: oneLine(data.author, 40) || (en ? 'Someone you follow' : 'Une personne que vous suivez'),
    title: oneLine(data.title, 80),
  });
  return { title, body, url: data.url || '/', tag: `reminder:${type}`, renotify: false };
}

/** Essai envoyé depuis les Réglages. */
export function buildTestPush(lang = 'fr') {
  return normalizeLang(lang) === 'en'
    ? { title: 'Notifications are on', body: 'This is what a XERA1 notification looks like on this device.', url: '/notifications', tag: 'test', renotify: true }
    : { title: 'Les notifications sont actives', body: 'Voici à quoi ressemble une notification XERA1 sur cet appareil.', url: '/notifications', tag: 'test', renotify: true };
}
