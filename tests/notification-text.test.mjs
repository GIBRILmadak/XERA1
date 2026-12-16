import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildMessagePush,
  buildNotificationPush,
  buildReminderPush,
  messagePreview,
  normalizeLang,
  notificationMessage,
  notificationTarget,
  notificationTitle,
} from '../client/src/lib/notificationText.mjs';

const ID = '11111111-1111-4111-8111-111111111111';
const en = (type, message, actorName) => notificationMessage({ type, message, actorName }, 'en');

test('seuls le français et l’anglais sont proposés, le français par défaut', () => {
  assert.equal(normalizeLang('en-GB'), 'en');
  assert.equal(normalizeLang('fr-CD'), 'fr');
  assert.equal(normalizeLang('sw'), 'fr');
  assert.equal(normalizeLang(undefined), 'fr');
});

test('en français, le message de la base est gardé tel quel', () => {
  const message = 'Amani a commencé à vous suivre';
  assert.equal(notificationMessage({ type: 'follow', message }, 'fr'), message);
});

test('chaque message connu est traduit en anglais', () => {
  const cases = [
    ['follow', 'Amani a commencé à vous suivre', 'Amani started following you'],
    ['follow', 'Grace Neema vous suit maintenant', 'Grace Neema started following you'],
    ['follow', 'Quelqu’un a commencé à vous suivre', 'Someone started following you'],
    ['encouragement', 'Jonas a encouragé votre preuve « Synchro »', 'Jonas encouraged your proof “Synchro”'],
    ['encouragement', 'Jonas a encouragé votre preuve «  »', 'Jonas encouraged your proof'],
    ['comment', 'Jonas a répondu à votre preuve « Synchro »', 'Jonas replied to your proof “Synchro”'],
    ['comment', 'Jonas vous a répondu sous « Synchro »', 'Jonas replied to you under “Synchro”'],
    ['post_result', 'Votre preuve « Four » : 34 vues, 1 encouragement, 0 réponse.', 'Your proof “Four”: 34 views, 1 encouragement, 0 replies.'],
    ['mention', 'Jonas vous a mentionné dans une publication : « Le « grand » jour ».', 'Jonas mentioned you in a post: “Le « grand » jour”'],
    ['mention', 'Jonas vous a mentionné dans une publication.', 'Jonas mentioned you in a post'],
    ['mention', 'Jonas a mentionné votre Page Pro « Lumbi » dans une publication : « X ».', 'Jonas mentioned your Pro Page “Lumbi” in a post: “X”'],
    ['support', 'Grace vous a envoyé $5.00 de soutien.', 'Grace sent you $5.00 of support.'],
    ['support', 'Grace vous a envoyé $5.00 de soutien. Message: "Bravo !"', 'Grace sent you $5.00 of support. Message: “Bravo !”'],
    ['milestone', 'Studio Lumbi a validé le jalon « Maquettes »', 'Studio Lumbi confirmed the milestone “Maquettes”'],
    ['stream', 'Amani est en direct : « Démo »', 'Amani is live now: “Démo”'],
    ['stream', 'Amani a lancé un live', 'Amani is live now'],
    ['subscription_activated', "Paiement confirmé : votre plan PRO mensuel et votre badge sont actifs jusqu'au 14/01/2027.", 'Payment confirmed: your monthly PRO plan and your badge are active until Jan 14, 2027.'],
    ['subscription_expiry_3d', 'Votre abonnement PRO et votre badge expirent dans 3 jours (17/12/2026). Renouvelez votre abonnement pour conserver vos avantages.', 'Your PRO subscription and your badge end in 3 days (Dec 17, 2026). Renew it to keep your benefits.'],
    ['subscription_expiry_0d', "Votre abonnement PRO et votre badge expirent aujourd'hui (14/12/2026). Renouvelez votre abonnement pour conserver vos avantages.", 'Your PRO subscription and your badge end today (Dec 14, 2026). Renew it to keep your benefits.'],
    ['subscription_expiry_0d', 'Votre abonnement PRO a expiré le 13/12/2026. Renouvelez votre abonnement pour réactiver vos avantages.', 'Your PRO subscription ended on Dec 13, 2026. Renew it to get your benefits back.'],
    ['withdrawal_processing', 'Votre retrait de $12.00 est en cours de traitement.', 'Your withdrawal of $12.00 is being processed.'],
    ['withdrawal_paid', 'Votre retrait de $12.00 est payé. Référence de l’opérateur : MP26.A93.', 'Your withdrawal of $12.00 is paid. Operator reference: MP26.A93.'],
    ['withdrawal_rejected', 'Votre retrait de $12.00 est refusé. Motif : numéro erroné. Le montant reste dans votre portefeuille.', 'Your withdrawal of $12.00 is refused. Reason: numéro erroné. The amount stays in your wallet.'],
    ['withdrawal_requested', 'Béa demande un retrait de $12.00.', 'Béa requests a withdrawal of $12.00.'],
    ['moderation', "Votre compte est suspendu jusqu'au 15/12/2026. Motif : spam", 'Your account is suspended until Dec 15, 2026. Reason: spam'],
  ];
  for (const [type, french, english] of cases) assert.equal(en(type, french), english, french);
});

test('une forme inconnue reste compréhensible, sans perdre d’information', () => {
  assert.equal(en('stream', 'Nouveau direct chez Amani !', 'Amani'), 'Amani is live now');
  assert.equal(en('follow', 'Un nouveau visage'), 'Someone started following you');
  assert.equal(en('type_inconnu', 'Texte libre de l’équipe'), 'Texte libre de l’équipe');
  assert.equal(en('type_inconnu', ''), 'New activity');
  assert.equal(notificationTitle('type_inconnu', 'en'), 'XERA1');
});

test('les liens mènent aux pages React, jamais vers un autre site', () => {
  const cases = [
    [{ link: `/profile?user=${ID}` }, `/u/${ID}`],
    [{ link: `profile.html?user=${ID}` }, `/u/${ID}`],
    [{ link: `https://xera1.xyz/stream?id=${ID}` }, `/live/${ID}`],
    [{ link: `/share/${ID}` }, `/share/${ID}`],
    [{ link: `/?content=${ID}` }, `/share/${ID}`],
    [{ link: 'subscription-plans.html' }, '/subscription-plans'],
    [{ link: '/espace-createur' }, '/espace-createur'],
    [{ link: '/admin?onglet=withdrawals' }, '/admin?onglet=withdrawals'],
    [{ link: 'https://piege.test/faux', actor_id: ID }, `/u/${ID}`],
    [{ link: '//piege.test/faux' }, null],
    [{ link: '/\\piege.test' }, null],
    [{ link: 'javascript:alert(1)' }, null],
    [{ link: null, type: 'fata' }, '/fata'],
  ];
  for (const [row, expected] of cases) assert.equal(notificationTarget(row), expected, String(row.link));
});

test('un message privé se résume selon sa nature', () => {
  assert.equal(messagePreview({ body: 'Salut\n\nça va ?' }), 'Salut ça va ?');
  assert.equal(messagePreview({ body: 'a'.repeat(300) }).length, 140);
  assert.equal(messagePreview({ message_kind: 'voice', media_type: 'audio' }, 'en'), '🎤 Voice message');
  assert.equal(messagePreview({ message_kind: 'media', media_type: 'image', body: 'le logo' }), '📷 Photo · le logo');
  assert.equal(messagePreview({ message_kind: 'location' }, 'en'), '📍 Shared location');
});

test('l’aperçu masqué ne laisse passer ni message, ni mot de soutien, ni motif', () => {
  const hidden = buildMessagePush({ conversation_id: ID, body: 'secret' }, { senderName: 'Amani', showPreview: false });
  assert.deepEqual([hidden.title, hidden.body, hidden.url], ['Amani', 'Vous a envoyé un message', `/messages/${ID}`]);
  for (const lang of ['fr', 'en']) {
    const support = buildNotificationPush({ id: ID, type: 'support', message: 'Grace vous a envoyé $5.00 de soutien. Message: "secret"' }, { lang, showPreview: false });
    const sanction = buildNotificationPush({ id: ID, type: 'moderation', message: "Votre compte est suspendu jusqu'au 15/12/2026. Motif : secret" }, { lang, showPreview: false });
    assert.doesNotMatch(support.body + sanction.body, /secret/);
    assert.match(support.body, /\$5\.00/);
  }
});

test('les rappels existent dans les deux langues', () => {
  for (const type of ['daily_post', 'friday', 'inactive_week', 'no_project', 'social_progress', 'starter_1', 'starter_2', 'starter_3']) {
    const data = { project: 'Four solaire', author: 'Amani', title: 'Soudure', url: '/creer/preuve' };
    const fr = buildReminderPush(type, data, 'fr');
    const english = buildReminderPush(type, data, 'en');
    assert.ok(fr.title && fr.body && english.title && english.body);
    assert.notEqual(fr.body, english.body);
    assert.equal(fr.url, '/creer/preuve');
  }
  assert.equal(buildReminderPush('inconnu'), null);
});
