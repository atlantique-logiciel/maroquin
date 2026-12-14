// Maroquin notifications (docs/2026-10-01-notifications.md). Whole Worker, in-memory SQLite database with the real schema, simulated OCI and Documenso.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { OFFERS } from '../src/content.js';
import { template } from '../src/template.js';
import { approvedTemplate } from './approved-template.mjs';
import { openSession } from '../src/sign-in.js';
import { paris, active, schedule, task } from '../src/notifications.js';
import { ISSUER } from './identity.mjs';
import { emails as emailsIn } from '../src/texts.js';
import { locale } from '../src/i18n.js';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const query = (sql, args = []) => ({
  bind: (...a) => query(sql, a),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
});
const DB = { prepare: (sql) => query(sql), batch: async (l) => { for (const q of l) await q.run(); } };

const CREATED = '2026-10-01T09:00:00Z';
const page = (pageToken, name, offer, fields = {}) => {
  const c = { jeton: pageToken, nom: name, offre: offer, cree_le: CREATED, ...fields };
  const k = Object.keys(c);
  db.prepare(`INSERT INTO destinataire (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...Object.values(c));
};
page('jetonaccordpaul0001', 'Paul Exemple — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/paultoken01', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_accordpaul', email: 'paul@example.com' });
page('jetonaccordessai0001', 'Porteur (essai) — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/essaitoken01', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_accordessai', email: 'essai@example.com' });
page('jetonexemple00000001', 'Hugo Bernard — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/exempletoken1', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com' });
page('jetonexemplebi000001', 'Marc Dupont — BI', 'bi',
  { lien_bi: 'https://parapheur.example/sign/exemplebitok1', pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'bi@example.com' });
page('jetonexempleinvit001', 'Paul Martin — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/exempleinvit1', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'paul@example.com', peut_inviter: 1 });

// Simulated OCI: each email is kept, with a Message-ID like OCI's.
const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64');
const pem = `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
const emails = [];
let ociDown = false;
let issuerSignedInDocumenso = false;
// Documenso consistent with its webhooks: the envelope the Worker reads back carries the state announced by the last webhook.
const documenso = new Map();
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const readBack = u.match(/^https:\/\/parapheur\.example\/api\/v2\/envelope\/(envelope_\w+)$/);
  if (readBack && documenso.has(readBack[1])) return new Response(JSON.stringify(documenso.get(readBack[1])));
  if (u.endsWith('/actions/submitEmail')) {
    if (ociDown) return new Response('panne', { status: 503 });
    const e = JSON.parse(new TextDecoder().decode(init.body));
    e.messageId = `${emails.length + 1}.essai@example.org`;
    emails.push(e);
    return new Response(JSON.stringify({ messageId: e.messageId, envelopeId: 'E' }));
  }
  if (u === 'https://parapheur.example/api/v2/envelope/envelope_accordessai') {
    return new Response(JSON.stringify({ status: 'PENDING', recipients: [
      { email: 'emetteur@example.com', role: 'SIGNER', signingOrder: 1, token: 'issuertest001',
        ...(issuerSignedInDocumenso ? { signingStatus: 'SIGNED', signedAt: '2026-10-01T11:00:00Z' } : { signingStatus: 'NOT_SIGNED' }) },
      { email: 'essai@example.com', role: 'SIGNER', signingOrder: 2, signingStatus: 'NOT_SIGNED', token: 'essaitoken01' }] }));
  }
  throw new Error(`appel inattendu : ${u}`);
};

const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) },
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com', DOCUMENSO_SECRET: 'secret-webhook',
  DOCUMENSO_URL: 'https://parapheur.example/api/v2', DOCUMENSO_API: 'api_test',
  OCI_CLE: pem, OCI_REGION: 'eu-paris-1', OCI_TENANCY: 't', OCI_UTILISATEUR: 'u', OCI_EMPREINTE: 'e', OCI_COMPARTIMENT: 'c',
  EXPEDITEUR: 'maroquin@example.org', EXPEDITEUR_NOM: 'Camille Martin', REPONSE_A: 'issuer@example.org',
  URL_CONNEXION: 'https://maroquin.example.org/connexion',
  AVIS_A: 'issuer@example.org', AVIS_CLIENTS: 'oui',
};
const E = emailsIn(locale('fr', env), 'https://maroquin.example.org');
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';
async function call(path, { method = 'GET', content, cookie, requestHeaders = {}, withEnv = env } = {}) {
  const pending = [];
  const headers = new Headers(requestHeaders);
  if (cookie) headers.set('cookie', cookie);
  const r = await worker.fetch(new Request(ORIGIN + path, { method: method, headers, body: content, redirect: 'manual' }), withEnv, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r;
}
const webhook = (event, envelopeId, recipients) => {
  documenso.set(envelopeId, { id: envelopeId, status: { DOCUMENT_COMPLETED: 'COMPLETED', DOCUMENT_REJECTED: 'REJECTED' }[event] || 'PENDING',
    recipients: recipients.map((x) => ({ role: 'SIGNER', ...x })) });
  return call('/api/documenso', {
    method: 'POST', requestHeaders: { 'x-documenso-secret': 'secret-webhook' }, content: JSON.stringify({ event, payload: { envelopeId, recipients } }),
  });
};
const post = (path, content) => call(path, { method: 'POST', requestHeaders: { origin: ORIGIN }, content: JSON.stringify(content) });
const row = (key) => db.prepare('SELECT * FROM avis WHERE cle = ?').get(key);
const newSince = (before) => emails.slice(before);
const AGREEMENT_SUBJECT = E.documentSubject(OFFERS.confidentialite);
const F = '\u202f';
const ISSUER_FOOTER = '<a href="https://maroquin.example.org/suivi" style="color:#5a6272">Suivi des documents</a>';
const SIGN_SUBJECT = `Camille Martin vous invite à signer «${F}Accord de confidentialité${F}»`;

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };
let n;

// 1. Module
check('paris : jour, date et heure de Paris', JSON.stringify(paris('2026-10-01T12:05:00Z')) === JSON.stringify({ jour: '2026-10-01', date: '01/10/2026', heure: '14 h 05', h: 14, minute: '05' }));
check('paris : passage du jour à minuit de Paris', paris('2026-10-01T22:30:00Z').jour === '2026-10-02');
check('actif : émetteur seulement avec AVIS_A', active(env, 'signe') && !active({ ...env, AVIS_A: '' }, 'signe'));
check('actif : client seulement avec AVIS_CLIENTS = oui', active(env, 'ouvert') && !active({ ...env, AVIS_CLIENTS: undefined }, 'ouvert'));
check('actif : rien sans OCI', !active({ ...env, OCI_CLE: '' }, 'signe'));
check('prevoir : coupé, aucune ligne', !(await schedule({ ...env, AVIS_A: '' }, { waitUntil() {} }, { type: 'visite', key: 'visite:x', pageToken: 'x', trail: 'x' })) && !row('visite:x'));

// 2. The issuer signs Paul's agreement: Paul is notified, once
n = emails.length;
let r = await webhook('DOCUMENT_SIGNED', 'envelope_accordpaul', [
  { email: 'emetteur@example.com', token: 'issuertoken01', signingStatus: 'SIGNED', signedAt: '2026-10-01T10:30:00Z' },
  { email: 'paul@example.com', token: 'paultoken01', signingStatus: 'NOT_SIGNED' }]);
let m = newSince(n);
check('SFL signée : un e-mail, à Paul', r.status === 200 && m.length === 1 && m[0].recipients.to[0].email === 'paul@example.com', `${m.length}`);
check('SFL signée : objet de l’accord, expéditeur maroquin à mon nom, réponse à moi',
  m[0]?.subject === SIGN_SUBJECT && m[0].sender.senderAddress.email === 'maroquin@example.org'
  && m[0].sender.senderAddress.name === 'Camille Martin' && m[0].replyTo[0].email === 'issuer@example.org');
check('SFL signée : texte validé, lien de sa page', m[0]?.bodyText === `Camille Martin vous invite à signer l’accord de confidentialité entre Atelier\u00a0Exemple et la SFL.\n\nSigner le document${F}: https://maroquin.example.org/o/jetonaccordpaul0001`);
check('SFL signée : bouton du gabarit en HTML, désabonnement propre', m[0]?.bodyHtml.includes('>Signer le document</a>') && m[0].bodyHtml.includes('border-top:4px solid #1b3a8f')
  && m[0].headerFields['List-Unsubscribe'] === '<https://maroquin.example.org/desabonnement>' && !m[0].headerFields['In-Reply-To']);
check('SFL signée : Message-ID d’OCI gardé', row('ouvert:jetonaccordpaul0001')?.message_id === m[0]?.messageId);
n = emails.length;
await webhook('DOCUMENT_SIGNED', 'envelope_accordpaul', [
  { email: 'emetteur@example.com', token: 'issuertoken01', signingStatus: 'SIGNED', signedAt: '2026-10-01T10:30:00Z' }]);
check('webhook rejoué : rien de plus', emails.length === n);
check('webhook rejoué : la date de la SFL reste à jour', db.prepare("SELECT a FROM signature_emetteur WHERE enveloppe = 'envelope_accordpaul'").get()?.a === '2026-10-01T10:30:00.000Z');

// 3. The issuer signs the test agreement, seen on page display before the webhook: a single email, "(essai)" (test)
issuerSignedInDocumenso = true;
const ckIssuer = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
n = emails.length;
await call('/o/jetonaccordessai0001', { cookie: ckIssuer });
m = newSince(n);
check('affichage : signature de la SFL vue, essai prévenu', m.length === 1 && m[0].recipients.to[0].email === 'essai@example.com' && m[0].subject === `${SIGN_SUBJECT} (essai)`, `${m.length}`);
n = emails.length;
await call('/o/jetonaccordessai0001', { cookie: ckIssuer });
await webhook('DOCUMENT_SIGNED', 'envelope_accordessai', [
  { email: 'emetteur@example.com', token: 'issuertest001', signingStatus: 'SIGNED', signedAt: '2026-10-01T11:00:00Z' }]);
check('affichage puis webhook : rien de plus', emails.length === n);

// 4. Paul signs: the issuer notified, link to the sealed PDF; no confirmation for an agreement
n = emails.length;
r = await webhook('DOCUMENT_COMPLETED', 'envelope_accordpaul', [
  { email: 'emetteur@example.com', token: 'issuertoken01', signingStatus: 'SIGNED', signedAt: '2026-10-01T10:30:00Z' },
  { email: 'paul@example.com', token: 'paultoken01', signingStatus: 'SIGNED', signedAt: '2026-10-01T12:00:00Z' }]);
m = newSince(n);
check('Paul signe : un e-mail, à l’émetteur seul', m.length === 1 && m[0].recipients.to[0].email === 'issuer@example.org', `${m.length}`);
check('Paul signe : texte et lien du suivi', m[0]?.bodyText === `Signé par Paul Exemple le 01/10/2026 à 14 h 00.\nPDF scellé : https://maroquin.example.org/suivi/jetonaccordpaul0001`);
check('Paul signe : HTML de l’exemple validé', m[0]?.bodyHtml === approvedTemplate({ title: 'Signé par Paul Exemple', intro: 'Accord de confidentialité, Atelier Exemple.<br>Signé le 01/10/2026 à 14 h 00. Le document est complet.',
  button: 'Voir le suivi', link: 'https://maroquin.example.org/suivi/jetonaccordpaul0001', footer: ISSUER_FOOTER }));
n = emails.length;
await webhook('DOCUMENT_SIGNED', 'envelope_accordpaul', [
  { email: 'paul@example.com', token: 'paultoken01', signingStatus: 'SIGNED', signedAt: '2026-10-01T12:00:00Z' }]);
check('DOCUMENT_SIGNED après DOCUMENT_COMPLETED : rien de plus', emails.length === n);

// 5. Quote signed: the issuer notified, and the signer thanked
n = emails.length;
await webhook('DOCUMENT_COMPLETED', 'envelope_devis0001', [
  { email: 'hugo@example.com', token: 'exempletoken1', signingStatus: 'SIGNED', signedAt: '2026-10-01T13:00:00Z' }]);
m = newSince(n);
const forAddress = (address) => m.find((x) => x.recipients.to[0].email === address);
check('devis signé : l’émetteur et Hugo', m.length === 2 && forAddress('issuer@example.org') && forAddress('hugo@example.com'), `${m.length}`);
m[1] = forAddress('hugo@example.com');
check('devis signé : remerciement validé', m[1]?.bodyText === `Le devis 209901-11, «${F}Sauvegardes et reprise d’activité${F}», est signé. Merci.\n\nTélécharger le devis signé${F}: https://maroquin.example.org/o/jetonexemple00000001`
  && m[1].subject === 'Devis 209901-11 signé' && m[1].bodyHtml.includes('>Télécharger le devis signé</a>'));

// 6. Refusal, reason included
n = emails.length;
await webhook('DOCUMENT_REJECTED', 'envelope_bi000001', [
  { email: 'bi@example.com', token: 'exemplebitok1', signingStatus: 'REJECTED', rejectionReason: 'Budget reporté' }]);
m = newSince(n);
check('refus : un e-mail à l’émetteur, motif compris', m.length === 1 && m[0].recipients.to[0].email === 'issuer@example.org' && m[0].bodyText.includes('Motif : Budget reporté'), `${m.length}`);
check('refus : HTML, motif en citation', m[0]?.bodyHtml.includes('>Refusé par Marc Dupont<') && m[0].bodyHtml.includes(`Devis 209901-12, «${F}Business intelligence`)
  && /border-left[^>]*>Budget reporté</.test(m[0].bodyHtml) && m[0].bodyHtml.includes('>Voir le suivi</a>') && m[0].bodyHtml.includes(ISSUER_FOOTER));

// 7. Invitation: the invitee gets their email, then the issuer is notified
n = emails.length;
r = await post('/api/inviter', { t: 'jetonexempleinvit001', nom: 'Marc Lecteur', email: 'marc@example.com' });
m = newSince(n);
check('invitation : deux e-mails, l’invité puis l’émetteur', r.status === 200 && m.length === 2 && m[0].recipients.to[0].email === 'marc@example.com' && m[1].recipients.to[0].email === 'issuer@example.org', `${m.length}`);
check('invitation : qui, par qui, adresse comprise', m[1]?.bodyText.startsWith('Paul Martin a invité Marc Lecteur (marc@example.com) à lire le document.'));
check('invitation : avis HTML « Lecteur invité »', m[1]?.bodyHtml.includes('>Lecteur invité<') && m[1].bodyHtml.includes('Paul Martin a invité Marc Lecteur (marc@example.com) à lire le document.'));

// 8. First measured visit: one notification, not two; nothing before measurement consent
n = emails.length;
await post('/api/visite', { t: 'jetonaccordpaul0001', v: 'visitesansaccord1' });
check('visite sans accord de mesure : rien', emails.length === n);
await post('/api/choix', { t: 'jetonaccordpaul0001', choix: 'accord' });
await post('/api/visite', { t: 'jetonaccordpaul0001', v: 'visitepaul00001' });
m = newSince(n);
check('première visite : un e-mail à l’émetteur', m.length === 1 && m[0].recipients.to[0].email === 'issuer@example.org' && m[0].bodyText.startsWith('Première visite de Paul Exemple le '), `${m.length}`);
check('première visite : même objet que les autres avis du document', m[0]?.subject === AGREEMENT_SUBJECT);
check('première visite : avis HTML', m[0]?.bodyHtml.includes('>Première visite de Paul Exemple<') && m[0].bodyHtml.includes('/suivi/jetonaccordpaul0001"'));
n = emails.length;
await post('/api/visite', { t: 'jetonaccordpaul0001', v: 'visitepaul00002' });
check('seconde visite : rien', emails.length === n);
const jean = db.prepare("SELECT jeton FROM destinataire WHERE email = 'marc@example.com'").get().jeton;
db.prepare('UPDATE destinataire SET retire_le = ? WHERE jeton = ?').run('2026-10-01T15:00:00Z', jean);
db.prepare("INSERT INTO avis (cle, type, jeton, fil, a, prevu_le) VALUES (?, 'visite', ?, 'jetonexempleinvit001', ?, ?)").run(`visite:${jean}`, jean, CREATED, CREATED);
const { send } = await import('../src/notifications.js');
n = emails.length;
await send(env, `visite:${jean}`);
check('lecteur retiré : rien, ligne close', emails.length === n && row(`visite:${jean}`).essais === 5);
n = emails.length;
await post('/api/choix', { t: 'jetonexemple00000001', choix: 'accord' });
await call('/api/visite', { method: 'POST', cookie: ckIssuer, requestHeaders: { origin: ORIGIN }, content: JSON.stringify({ t: 'jetonexemple00000001', v: 'visiteemetteur01' }) });
check('émetteur sur la page d’un client : rien', emails.length === n);

// 9. Agreement waiting for the issuer: one notification, then a reminder every morning at 08:00
page('jetonaccordattente01', 'Marc Durand — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/attentetok01', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_attente01', email: 'marc@example.com' });
n = emails.length;
await task(env, new Date('2026-10-02T07:00:00Z'));
m = newSince(n);
check('attente : un avis à l’émetteur, pas de rappel le même passage', m.length === 1 && m[0].bodyText === 'Ta signature manque sur l’accord. Marc Durand ne peut pas signer avant.\nSigner : https://maroquin.example.org/o/jetonaccordattente01#signer', `${m.length}`);
check('attente : avis HTML, bouton « Signer »', m[0]?.bodyHtml.includes('>Ta signature manque<') && m[0].bodyHtml.includes('Marc Durand ne peut pas signer avant.')
  && m[0].bodyHtml.includes('href="https://maroquin.example.org/o/jetonaccordattente01#signer"') && m[0].bodyHtml.includes('>Signer</a>'));
check('attente : accords déjà signés par la SFL ignorés', !row('attente:jetonaccordpaul0001') && !row('attente:jetonaccordessai0001'));
n = emails.length;
await task(env, new Date('2026-10-02T07:15:00Z'));
await task(env, new Date('2026-10-03T05:45:00Z'));
check('même jour, puis avant 8 h le lendemain : rien', emails.length === n);
await task(env, new Date('2026-10-03T06:15:00Z'));
m = newSince(n);
check('rappel de 8 h : même objet, date de création', m.length === 1 && m[0].bodyText.startsWith('Rappel\u202f: ta signature manque toujours sur l’accord, depuis le 01/10/2026.')
  && m[0].subject === AGREEMENT_SUBJECT, `${m.length}`);
check('rappel : avis HTML, date de création', m[0]?.bodyHtml.includes('>Ta signature manque toujours<') && m[0].bodyHtml.includes('Depuis le 01/10/2026.') && m[0].bodyHtml.includes('>Signer</a>'));
n = emails.length;
await task(env, new Date('2026-10-03T09:00:00Z'));
check('rappel : un par jour', emails.length === n);

// 10. Signed between queuing and sending: the notification is not sent
db.prepare("INSERT INTO avis (cle, type, jeton, fil, a, prevu_le) VALUES ('rappel:jetonaccordattente01:2026-10-04', 'rappel', 'jetonaccordattente01', 'jetonaccordattente01', ?, '2026-10-04T06:00:00.000Z')").run(CREATED);
db.prepare("INSERT INTO signature_emetteur (enveloppe, a) VALUES ('envelope_attente01', '2026-10-04T06:05:00Z')").run();
n = emails.length;
await task(env, new Date('2026-10-04T06:15:00Z'));
check('signée entre-temps : rien, ligne close', emails.length === n && row('rappel:jetonaccordattente01:2026-10-04').essais === 5);

// 11. OCI down: the row stays, the next task run picks it up
ociDown = true;
await post('/api/choix', { t: 'jetonexempleinvit001', choix: 'accord' });
await post('/api/visite', { t: 'jetonexempleinvit001', v: 'visitepaul000001' });
check('panne : un essai compté, rien d’envoyé', row('visite:jetonexempleinvit001')?.essais === 1 && !row('visite:jetonexempleinvit001').envoye_le);
ociDown = false;
n = emails.length;
await task(env, new Date(Date.now() + 60_000));
check('reprise : pas avant 5 minutes', emails.length === n);
await task(env, new Date(Date.now() + 10 * 60_000));
check('reprise : envoyé', emails.length === n + 1 && row('visite:jetonexempleinvit001').envoye_le);

// 12. Record deletion: the notifications go with them
const { eraseExpiredRecords } = await import('../src/worker.js');
await eraseExpiredRecords(env, new Date('2040-01-01T00:00:00Z'));
check('effacement : avis vidés', db.prepare('SELECT COUNT(*) AS n FROM avis').get().n === 0);

// 13. A notification never breaks the action: a D1 failure is logged, not rethrown
const down = { ...env, DB: { prepare() { throw new Error('D1 en panne'); } } };
let raised = false; let rendered;
try { rendered = await schedule(down, { waitUntil() {} }, { type: 'visite', key: 'visite:panne', pageToken: 'x', trail: 'x' }); } catch { raised = true; }
check('D1 en panne : prevoir rend false sans lever', !raised && rendered === false);

// 14. Reminder after an exhausted "attente" notification: the next day's reminder is sent anyway
page('jetonaccordrappel001', 'Luc Bernard — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/rappeltoken01', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_rappel01', email: 'luc@example.com' });
db.prepare("INSERT INTO avis (cle, type, jeton, fil, a, prevu_le, essais) VALUES ('attente:jetonaccordrappel001', 'attente', 'jetonaccordrappel001', 'jetonaccordrappel001', ?, '2026-10-05T06:00:00.000Z', 5)").run(CREATED);
n = emails.length;
await task(env, new Date('2026-10-06T06:30:00Z'));
m = newSince(n);
check('attente épuisée : rappel du lendemain envoyé', m.length === 1 && m[0].bodyText.startsWith('Rappel : ta signature manque toujours'), `${m.length}`);

// 15. Lost issuer signature: the client's webhook shows it first, the client is not invited to sign
page('jetonaccordperdu0001', 'Anne Morel — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/perdutoken001', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_accordperdu', email: 'anne@example.com' });
n = emails.length;
await webhook('DOCUMENT_COMPLETED', 'envelope_accordperdu', [
  { email: 'emetteur@example.com', token: 'issuerlost001', signingStatus: 'SIGNED', signedAt: '2026-10-06T08:00:00Z' },
  { email: 'anne@example.com', token: 'perdutoken001', signingStatus: 'SIGNED', signedAt: '2026-10-06T09:00:00Z' }]);
m = newSince(n);
check('SFL perdue puis client signé : aucun avis ouvert', !row('ouvert:jetonaccordperdu0001') && !m.some((x) => x.recipients.to[0].email === 'anne@example.com'));
check('SFL perdue puis client signé : émetteur prévenu', m.length === 1 && m[0].recipients.to[0].email === 'issuer@example.org' && m[0].bodyText.startsWith('Signé par Anne Morel'), `${m.length}`);

// 16. AVIS_CLIENTS = "essai": client notifications for test pages only
page('jetonessaiclient0001', 'Client (essai) — confidentialité', 'confidentialite', { lien: 'https://parapheur.example/sign/essaiclient01', email: 'essaiclient@example.com' });
page('jetonreelclient00001', 'Client Réel — confidentialité', 'confidentialite', { lien: 'https://parapheur.example/sign/reelclient001', email: 'reel@example.com' });
const testEnv = { ...env, AVIS_CLIENTS: 'essai' };
check('actif : client avec AVIS_CLIENTS = essai', active(testEnv, 'ouvert') && active(testEnv, 'confirme'));
const inProgress = [];
const testCtx = { waitUntil: (p) => inProgress.push(p) };
n = emails.length;
const testScheduled = await schedule(testEnv, testCtx, { type: 'ouvert', key: 'ouvert:jetonessaiclient0001', pageToken: 'jetonessaiclient0001', trail: 'jetonessaiclient0001' });
const realScheduled = await schedule(testEnv, testCtx, { type: 'ouvert', key: 'ouvert:jetonreelclient00001', pageToken: 'jetonreelclient00001', trail: 'jetonreelclient00001' });
await Promise.allSettled(inProgress);
m = newSince(n);
check('essai : l’accord d’essai reçoit son avis', testScheduled && m.length === 1 && m[0].recipients.to[0].email === 'essaiclient@example.com', `${m.length}`);
check('essai : un accord réel ne reçoit rien, aucune ligne', !realScheduled && !row('ouvert:jetonreelclient00001'));

// 17. Quote: the confirmation only when the signed link is its document's
page('jetonsecuritecroise1', 'Hugo Petit — sécurité', 'securite',
  { lien_bi: 'https://parapheur.example/sign/croisetoken01', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com' });
n = emails.length;
await webhook('DOCUMENT_COMPLETED', 'envelope_croise01', [
  { email: 'hugo@example.com', token: 'croisetoken01', signingStatus: 'SIGNED', signedAt: '2026-10-06T10:00:00Z' }]);
m = newSince(n);
check('lien d’un autre document : émetteur prévenu, pas de confirmation', m.length === 1 && m[0].recipients.to[0].email === 'issuer@example.org' && !row('confirme:jetonsecuritecroise1'), `${m.length}`);

// 18. Signature status changed before sending: the notification is not sent
db.prepare("INSERT INTO signature (jeton, statut, a) VALUES ('jetonreelclient00001', 'refuse', '2026-10-06T11:00:00Z')").run();
db.prepare("INSERT INTO avis (cle, type, jeton, fil, a, prevu_le) VALUES ('signe:jetonreelclient00001', 'signe', 'jetonreelclient00001', 'jetonreelclient00001', ?, ?)").run(CREATED, CREATED);
n = emails.length;
await send(env, 'signe:jetonreelclient00001');
check('statut refusé pour un avis de signature : rien, ligne close, abandonnée et non en échec', emails.length === n && row('signe:jetonreelclient00001').essais === 5
  && Boolean(row('signe:jetonreelclient00001').abandonne_le));

// 19. Confirmation of a protected quote: the sign-in code line
const url = 'https://maroquin.example.org/o/x';
check('confirmation protégée : ligne du code', E.signedQuote.text(OFFERS.securite, url, true).endsWith(`${url}\nLa page vous demandera un code, envoyé à cette adresse.`)
  && !E.signedQuote.text(OFFERS.securite, url, false).includes('code'));

// 21. "ouvert" notification picked up after the client's signature: it is not sent
db.prepare("INSERT INTO signature (jeton, statut, a) VALUES ('jetonessaiclient0001', 'signe', '2026-10-06T12:00:00Z')").run();
db.prepare("UPDATE avis SET envoye_le = NULL WHERE cle = 'ouvert:jetonessaiclient0001'").run();
n = emails.length;
await send(env, 'ouvert:jetonessaiclient0001');
check('avis ouvert, client déjà signé : rien, ligne close', emails.length === n && row('ouvert:jetonessaiclient0001').essais === 5);

// 20. Deletion: notifications by token only, one bound value per page (D1 caps at 100)
const linked = [];
const spy = { ...env, DB: { prepare: (sql) => { const q = DB.prepare(sql); return { ...q, bind: (...a) => { if (/DELETE FROM avis/.test(sql)) linked.push(a.length); return q.bind(...a); } }; }, batch: DB.batch } };
const erased = await eraseExpiredRecords(spy, new Date('2040-01-01T00:00:00Z'));
check('effacement : une valeur liée par page pour les avis', erased > 0 && linked.length === 1 && linked[0] === erased, `${linked} / ${erased}`);

// 22. Email template (2026-10-01): exact copy of the one from the approved examples
const fields = { title: 'Accord de confidentialité à signer', intro: 'Intro', citation: 'Citation', button: 'Signer le document', link: 'https://x/', note: 'Note', footer: 'Pied', lang: 'fr' };
check('gabarit : identique à celui des exemples, citation et note comprises', template(fields) === approvedTemplate(fields));
check('gabarit : sans citation ni note, identique aussi', template({ ...fields, citation: null, note: null }) === approvedTemplate({ ...fields, citation: null, note: null })
  && !template({ ...fields, citation: null }).includes('border-left'));
const styles = (h) => [...h.matchAll(/style="([^"]*)"(.)/g)];
check('gabarit : aucun guillemet double dans un style', styles(template(fields)).length === (template(fields).match(/style=/g) || []).length
  && styles(template(fields)).every((x) => /[ >]/.test(x[2])) && template(fields).includes("font-family:Georgia,'Times New Roman',serif"));

// 23. Client emails: approved texts, word for word
const NDA = 'https://maroquin.example.org/document/NDA-ATELIER-EXEMPLE';
const D3 = 'https://maroquin.example.org/document/D-209901-11';
const CLIENT_FOOTER = 'Envoyé par Camille Martin. Pour lui répondre, répondez à cet e-mail.';
const NOTE = 'La page vous demandera un code, envoyé à cette adresse.';
const A = OFFERS.confidentialite, D = OFFERS.securite;
const message = 'Bonjour Paul, c’est signé de mon côté.';
check('invitation à signer : objet', E.sign.subject(A) === SIGN_SUBJECT);
check('invitation à signer : texte, message et code', E.sign.text(A, NDA, true, message)
  === `Camille Martin vous invite à signer l’accord de confidentialité entre Atelier Exemple et la SFL.\n\n«${F}${message}${F}»\n\nSigner le document${F}: ${NDA}\n${NOTE}`);
check('invitation à signer : HTML du gabarit', E.sign.html(A, NDA, true, message) === approvedTemplate({ title: 'Accord de confidentialité à signer',
  intro: 'Camille Martin vous invite à signer l’accord de confidentialité entre Atelier Exemple et la SFL.', citation: message, button: 'Signer le document', link: NDA, note: NOTE, footer: CLIENT_FOOTER }));
check('invitation à signer : ni message ni code', E.sign.text(A, NDA, false, null) === `Camille Martin vous invite à signer l’accord de confidentialité entre Atelier Exemple et la SFL.\n\nSigner le document${F}: ${NDA}`
  && !E.sign.html(A, NDA, false, null).includes('border-left') && !E.sign.html(A, NDA, false, null).includes(NOTE));
check('lecteur invité : objet', E.invitation.subject('Hugo Bernard') === 'Hugo Bernard a partagé un document avec vous');
check('lecteur invité, devis : texte', E.invitation.text('Hugo Bernard', D, D3, true)
  === `Hugo Bernard a partagé avec vous le devis 209901-11, «${F}Sauvegardes et reprise d’activité${F}».\n\nLire le document${F}: ${D3}\n${NOTE}`);
check('lecteur invité, devis : HTML du gabarit', E.invitation.html('Hugo Bernard', D, D3, true) === approvedTemplate({ title: 'Document partagé avec vous',
  intro: `Hugo Bernard a partagé avec vous le devis 209901-11, «${F}Sauvegardes et reprise d’activité${F}».`, button: 'Lire le document', link: D3, note: NOTE, footer: CLIENT_FOOTER }));
check('lecteur invité, accord : texte sans code', E.invitation.text('Paul Exemple', A, NDA, false)
  === `Paul Exemple a partagé avec vous l’accord de confidentialité entre Atelier Exemple et la SFL.\n\nLire le document${F}: ${NDA}`);
check('devis signé : objet, texte et HTML', E.signedQuote.subject(D) === 'Devis 209901-11 signé'
  && E.signedQuote.text(D, D3, false) === `Le devis 209901-11, «${F}Sauvegardes et reprise d’activité${F}», est signé. Merci.\n\nTélécharger le devis signé${F}: ${D3}`
  && E.signedQuote.html(D, D3, false) === approvedTemplate({ title: 'Devis 209901-11 signé', intro: `Le devis 209901-11, «${F}Sauvegardes et reprise d’activité${F}», est signé. Merci.`,
    button: 'Télécharger le devis signé', link: D3, footer: CLIENT_FOOTER }));
const clients = [E.sign.text(A, NDA, true, message), E.sign.html(A, NDA, true, message), E.invitation.text('W', D, D3, true),
  E.invitation.html('W', D, D3, true), E.invitation.text('W', A, NDA, true), E.invitation.html('W', A, NDA, true),
  E.signedQuote.text(D, D3, true), E.signedQuote.html(D, D3, true), E.sign.subject(A), E.invitation.subject('W'), E.signedQuote.subject(D)];
const withoutLinks = (x) => x.replace(/href="[^"]*"/g, '').replace(/https:\/\/\S+/g, '');
check('e-mails aux clients : ni « maroquin », ni la Société fictive, ni lettre', clients.every((x) => !/maroquin|Société fictive|Madame|Cordialement/i.test(withoutLinks(x))));
check('e-mails aux clients : pied de l’émetteur en HTML', clients.filter((x) => x.startsWith('<!doctype')).every((x) => x.includes(CLIENT_FOOTER)));
check('e-mails aux clients : apostrophes courbes', clients.every((x) => !/[A-Za-zé]'[A-Za-zé]/.test(x.replace(/style="[^"]*"/g, ''))));

// 24. Notifications to the issuer: data from the database escaped, neither "maroquin" nor the company outside the links
page('jetonrefusechappe001', 'Zoé <b>Test</b> — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/echappetoken1', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'zoe@example.com' });
n = emails.length;
await webhook('DOCUMENT_REJECTED', 'envelope_echappe1', [
  { email: 'zoe@example.com', token: 'echappetoken1', signingStatus: 'REJECTED', rejectionReason: '<script>alert(1)</script>' }]);
m = newSince(n);
check('refus échappé : nom et motif', m.length === 1 && !m[0].bodyHtml.includes('<script>') && !m[0].bodyHtml.includes('<b>')
  && m[0].bodyHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && m[0].bodyHtml.includes('Zoé &lt;b&gt;Test&lt;/b&gt;'), `${m.length}`);
const issuerNotifications = emails.filter((x) => x.recipients.to[0].email === 'issuer@example.org');
check('avis à l’émetteur : tous au gabarit, pied « Suivi des documents »', issuerNotifications.length > 5 && issuerNotifications.every((x) => x.bodyHtml.includes(ISSUER_FOOTER)));
check('avis à l’émetteur : ni « maroquin » ni la société hors des liens', issuerNotifications.every((x) => !/maroquin|Société fictive/i.test(withoutLinks(x.bodyHtml))));

// 25. "Prévenir" (Notify) button on the tracking page: invitation to sign sent by the issuer, preview first, one send per day
page('jetonprevenir0000001', 'Léa Martin — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/prevenirtok01', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_prevenir01', email: 'lea@example.com' });
page('jetonprevenirpanne01', 'Noé Roux — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/prevenirtok02', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_prevenir02', email: 'noe@example.com' });
page('jetonprevenirsans001', 'Ana Blanc — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/prevenirtok03', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_prevenir03', email: 'ana@example.com' });
page('jetonprevenirsigne01', 'Eva Noir — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/prevenirtok04', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_prevenir04', email: 'eva@example.com' });
page('jetonprevenirdevis01', 'Yann Gris — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/prevenirtok05', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'yann@example.com' });
db.prepare(`INSERT INTO signature_emetteur (enveloppe, a) VALUES ('envelope_prevenir01', '2026-10-01T08:00:00Z'), ('envelope_prevenir02', '2026-10-01T08:00:00Z'),
  ('envelope_prevenir04', '2026-10-01T08:00:00Z')`).run();
db.prepare("INSERT INTO signature (jeton, statut, a) VALUES ('jetonprevenirsigne01', 'signe', '2026-10-01T09:00:00Z')").run();
const noClients = { ...env, AVIS_CLIENTS: undefined };
const notifyCall = (pageToken, fields, { cookie = ckIssuer, origin = ORIGIN, withEnv = noClients } = {}) => call(`/suivi/${pageToken}/prevenir`,
  { method: 'POST', cookie, withEnv: withEnv, requestHeaders: origin ? { origin: origin } : {}, content: new URLSearchParams(fields) });
const detail = async (pageToken) => (await call(`/suivi/${pageToken}`, { cookie: ckIssuer })).text();
const parisDay = paris(new Date()).jour;
const manualKey = (pageToken) => `ouvert:${pageToken}:manuel:${parisDay}`;

let h = await detail('jetonprevenir0000001');
check('prévenir : bloc sous « Lecteurs », champ de 300 caractères, aperçu', h.includes('<h2>Prévenir Léa</h2>') && h.indexOf('<h2>Lecteurs</h2>') < h.indexOf('<h2>Prévenir Léa</h2>')
  && h.includes('action="/suivi/jetonprevenir0000001/prevenir"') && h.includes('maxlength="300"') && h.includes('>Voir l’aperçu</button>') && !h.includes('Prévenu le'));
check('prévenir : absent quand la SFL n’a pas signé', !(await detail('jetonprevenirsans001')).includes('Prévenir'));
h = await detail('jetonprevenirsigne01');
check('prévenir : absent quand le client a signé', h.includes('<h2>Lecteurs</h2>') && !h.includes('Prévenir'));
h = await detail('jetonprevenirdevis01');
check('prévenir : absent sur un devis', h.includes('<h2>Lecteurs</h2>') && !h.includes('Prévenir'));
h = await detail('jetonprevenirsans001');
check('prévenir : absent quand la SFL n’a pas signé (page bien affichée)', h.includes('<h2>Lecteurs</h2>') && !h.includes('Prévenir'));

n = emails.length;
r = await notifyCall('jetonprevenir0000001', { etape: 'envoyer', message: 'x' }, { cookie: null });
check('prévenir : refusé sans session d’émetteur', r.status === 403 && emails.length === n && !row(manualKey('jetonprevenir0000001')), `${r.status}`);
r = await notifyCall('jetonprevenir0000001', { etape: 'envoyer', message: 'x' }, { origin: 'https://ailleurs.example' });
check('prévenir : origine étrangère refusée', r.status === 403 && emails.length === n && !row(manualKey('jetonprevenir0000001')), `${r.status}`);
r = await notifyCall('jetonprevenirsigne01', { etape: 'envoyer', message: 'x' });
check('prévenir : refusé quand le client a signé', r.status === 409 && emails.length === n && !row(manualKey('jetonprevenirsigne01')), `${r.status}`);
r = await notifyCall('jetonprevenirsans001', { etape: 'apercu', message: 'x' });
check('prévenir : refusé quand la SFL n’a pas signé', r.status === 409 && emails.length === n, `${r.status}`);
r = await notifyCall('jetonprevenir0000001', { etape: 'envoyer', message: 'x' }, { withEnv: { ...noClients, OCI_CLE: '' } });
check('prévenir : refusé sans OCI', r.status === 503 && emails.length === n, `${r.status}`);

const raw = '  <script>alert(1)</script>\n Bonjour   Léa ' + 'x'.repeat(400);
const clean = `<script>alert(1)</script> Bonjour Léa ${'x'.repeat(400)}`.slice(0, 300);
r = await notifyCall('jetonprevenir0000001', { etape: 'apercu', message: raw });
h = await r.text();
check('aperçu : destinataire, objet, e-mail en iframe isolée, rien d’envoyé', r.status === 200 && h.includes('lea@example.com') && h.includes(SIGN_SUBJECT)
  && /<iframe[^>]* sandbox[^>]* srcdoc="[^"]*Signer le document/.test(h) && emails.length === n && !row(manualKey('jetonprevenir0000001')));
check('aperçu : message échappé, deux boutons', !h.includes('<script>alert') && h.includes('&amp;lt;script&amp;gt;alert(1)') && h.includes('>Envoyer</button>') && h.includes('>Modifier</button>')
  && h.includes(`value="${clean.replace(/</g, '&lt;').replace(/>/g, '&gt;')}"`));

r = await notifyCall('jetonprevenir0000001', { etape: 'envoyer', message: raw });
m = newSince(n);
check('envoi : sans AVIS_CLIENTS, un e-mail à Léa, retour au suivi', r.status === 302 && r.headers.get('location') === '/suivi/jetonprevenir0000001'
  && m.length === 1 && m[0].recipients.to[0].email === 'lea@example.com' && m[0].subject === SIGN_SUBJECT, `${r.status} ${m.length}`);
check('envoi : message nettoyé, gardé avec l’avis', row(manualKey('jetonprevenir0000001'))?.message === clean && row(manualKey('jetonprevenir0000001')).envoye_le);
check('envoi : citation présente et échappée', m[0]?.bodyText.includes(`«${F}${clean}${F}»`) && !m[0].bodyHtml.includes('<script>')
  && /border-left[^>]*>&lt;script&gt;alert\(1\)&lt;\/script&gt; Bonjour Léa/.test(m[0].bodyHtml));
h = await detail('jetonprevenir0000001');
check('envoi : « Prévenu le … », le bloc reste', /Prévenu le \d{2}\/\d{2}\/\d{4} à \d{1,2} h \d{2}/.test(h) && h.includes('<h2>Prévenir Léa</h2>'));
n = emails.length;
r = await notifyCall('jetonprevenir0000001', { etape: 'envoyer', message: 'Encore' });
check('envoi : second le même jour refusé, rien ne part', r.status === 409 && emails.length === n && (await r.text()).includes('Déjà prévenu aujourd’hui'), `${r.status}`);

page('jetonprevenirsansad1', 'Ilan Vert — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/prevenirtok06', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_prevenir06' });
db.prepare("INSERT INTO signature_emetteur (enveloppe, a) VALUES ('envelope_prevenir06', '2026-10-01T08:00:00Z')").run();
h = await detail('jetonprevenirsansad1');
r = await notifyCall('jetonprevenirsansad1', { etape: 'apercu', message: '' });
check('prévenir : page sans adresse, ni bloc ni envoi', h.includes('<h2>Lecteurs</h2>') && !h.includes('Prévenir') && r.status === 409, `${r.status}`);

ociDown = true;
n = emails.length;
r = await notifyCall('jetonprevenirpanne01', { etape: 'envoyer', message: '' });
h = await r.text();
check('panne : erreur affichée, aucune ligne laissée à la reprise', r.status === 502 && h.includes('Envoi impossible') && !row(manualKey('jetonprevenirpanne01')), `${r.status}`);
ociDown = false;
r = await notifyCall('jetonprevenirpanne01', { etape: 'envoyer', message: '' });
m = newSince(n);
check('panne : nouvel essai le même jour, envoyé sans citation', r.status === 302 && m.length === 1 && m[0].recipients.to[0].email === 'noe@example.com'
  && !m[0].bodyHtml.includes('border-left') && !m[0].bodyText.includes('«'), `${r.status} ${m.length}`);

// 26. Review of 2026-10-01
// Sign-in required: the document's fixed address, as for an invited reader
page('jetonprotege00000001', 'Rémi Brun — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/protegetok01', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_protege01', email: 'remi@example.com', acces_verifie: 1 });
page('jetonprotegedevis001', 'Lou Fabre — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/protegetok02', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'lou@example.com', acces_verifie: 1 });
n = emails.length;
await webhook('DOCUMENT_SIGNED', 'envelope_protege01', [
  { email: 'emetteur@example.com', token: 'issuerprot001', signingStatus: 'SIGNED', signedAt: '2026-10-01T10:30:00Z' }]);
await webhook('DOCUMENT_COMPLETED', 'envelope_protege02', [
  { email: 'lou@example.com', token: 'protegetok02', signingStatus: 'SIGNED', signedAt: '2026-10-01T10:40:00Z' }]);
m = newSince(n);
const remi = m.find((x) => x.recipients.to[0].email === 'remi@example.com');
const lou = m.find((x) => x.recipients.to[0].email === 'lou@example.com');
check('connexion exigée : invitation à signer vers l’adresse fixe', remi?.bodyText.includes(`Signer le document${F}: https://maroquin.example.org/document/NDA-ATELIER-EXEMPLE\n${NOTE}`)
  && remi.bodyHtml.includes('href="https://maroquin.example.org/document/NDA-ATELIER-EXEMPLE"') && !remi.bodyText.includes('/o/'));
check('connexion exigée : devis signé vers l’adresse fixe', lou?.bodyText.includes(`Télécharger le devis signé${F}: https://maroquin.example.org/document/D-209901-11\n${NOTE}`) && !lou.bodyText.includes('/o/'));

// Send succeeded but row not updated: the row stays, no second send that day
const { notify: notifyDirect } = await import('../src/notifications.js');
page('jetonprevenirmaj0001', 'Max Lenoir — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/prevenirtok07', enveloppe: 'envelope_prevenir07', email: 'max@example.com' });
page('jetonprevenirtache01', 'Tom Leroy — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/prevenirtok08', enveloppe: 'envelope_prevenir08', email: 'tom@example.com' });
db.prepare("INSERT INTO signature_emetteur (enveloppe, a) VALUES ('envelope_prevenir07', '2026-10-01T08:00:00Z'), ('envelope_prevenir08', '2026-10-01T08:00:00Z')").run();
const updateDown = { ...env, DB: { ...DB, prepare: (sql) => (/UPDATE avis SET message_id/.test(sql)
  ? { bind: () => ({ run: async () => { throw new Error('D1 en panne'); } }) } : DB.prepare(sql)) } };
n = emails.length;
let outcome;
try { outcome = await notifyDirect(updateDown, 'jetonprevenirmaj0001', 'Bonjour'); } catch (e) { outcome = e.message; }
check('mise à jour en panne : e-mail parti, ligne gardée', emails.length === n + 1 && row(manualKey('jetonprevenirmaj0001')), String(outcome));
check('mise à jour en panne : pas de second envoi ce jour-là', (await notifyDirect(env, 'jetonprevenirmaj0001', 'Bonjour')) === 'deja' && emails.length === n + 1);

// Retry: never a manual send
db.prepare("INSERT INTO avis (cle, type, jeton, fil, a, prevu_le, essais, message) VALUES ('ouvert:jetonprevenirtache01:manuel:2026-09-30', 'ouvert', 'jetonprevenirtache01', 'jetonprevenirtache01', ?, ?, 1, 'x')").run(CREATED, CREATED);
n = emails.length;
await task(env, new Date(Date.now() + 10 * 60_000));
check('reprise : envoi manuel en attente laissé de côté', !newSince(n).some((x) => x.recipients.to[0].email === 'tom@example.com')
  && !row('ouvert:jetonprevenirtache01:manuel:2026-09-30').envoye_le);

// Message cut at 300 characters, never in the middle of an emoji
r = await notifyCall('jetonprevenirtache01', { etape: 'apercu', message: `${'x'.repeat(299)}😀y` });
check('message : emoji entier à la coupe', (await r.text()).includes(`value="${'x'.repeat(299)}😀"`));

// Block absent when emails cannot be sent
h = await (await call('/suivi/jetonprevenirtache01', { cookie: ckIssuer, withEnv: { ...env, OCI_CLE: '' } })).text();
check('prévenir : bloc absent sans OCI', h.includes('<h2>Lecteurs</h2>') && !h.includes('Prévenir'));

// Document title and client escaped in HTML, raw in text
const trap = { type: 'accord', titre: 'Accord <i>', client: { nom: 'A&B' } };
const trapQuote = { type: 'devis', numero: '1', titre: 'Devis <i>' };
check('textes : titre et client échappés en HTML', E.sign.html(trap, 'https://x/').includes('accord &lt;i&gt; entre A&amp;B')
  && E.sign.html(trap, 'https://x/').includes('Accord &lt;i&gt; à signer') && E.sign.text(trap, 'https://x/').includes('accord <i> entre A&B')
  && E.invitation.html('H', trapQuote, 'https://x/').includes('Devis &lt;i&gt;') && E.signedQuote.html(trapQuote, 'https://x/').includes('Devis &lt;i&gt;')
  && !E.invitation.html('H', trap, 'https://x/').includes('<i>') && !E.notification.html.signe(trap, 'Q', { date: 'd', heure: 'h' }, 'https://x/').includes('<i>')
  && E.notification.html.signe(trap, 'Q', { date: 'd', heure: 'h' }, 'https://x/').includes('Accord &lt;i&gt;, A&amp;B.'));

// ─── end
console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
