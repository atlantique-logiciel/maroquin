// "Relancer" (Remind) button on the tracking page (2026-10-19). Preview before sending, one reminder per week, nothing
// on a signed, declined, expired or withdrawn quote, reserved for the issuer, at night scheduled for 08:30, trace in the detail.
// Forced clock.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession } from '../src/sign-in.js';
import { task, departure } from '../src/notifications.js';
import { ISSUER } from './identity.mjs';

const RealDate = Date;
let clock = null;
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [clock ?? RealDate.now()])); }
  static now() { return clock ?? RealDate.now(); }
};
const a = (iso) => { clock = RealDate.parse(iso); };

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const query = (sql, args = []) => ({
  bind: (...x) => query(sql, x),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
});
const DB = { prepare: (sql) => query(sql), batch: async (l) => { for (const q of l) await q.run(); } };
const page = (pageToken, name, offer, fields = {}) => {
  const c = { jeton: pageToken, nom: name, offre: offer, cree_le: '2026-09-28T10:00:00Z', ...fields };
  const k = Object.keys(c);
  db.prepare(`INSERT INTO destinataire (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...Object.values(c));
};
page('jetonrelancedevis001', 'Hugo Bernard — sécurité', 'securite', { lien_securite: 'https://parapheur.example/sign/relancetok001',
  pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com', acces_verifie: 1 });
page('jetonrelancelecteur1', 'Claire Durand — sécurité', 'securite', { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com', page_signataire: 'jetonrelancedevis001' });
page('jetonrelancesigne001', 'Hugo Bernard — BI', 'bi', { lien_bi: 'https://parapheur.example/sign/relancetok002', pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'hugo@example.com' });
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe) VALUES ('jetonrelancesigne001', 'signe', '2026-10-15T09:00:00Z', 'envelope_relance00001')").run();
page('jetonrelanceaccord01', 'Paul Exemple — confidentialité', 'confidentialite', { lien: 'https://parapheur.example/sign/relancetok003', email: 'paul@example.com', enveloppe: 'envelope_relance00002' });
page('jetonrelancenuit0001', 'Marc Dupont — planning v1.2', 'planning', { lien: 'https://parapheur.example/sign/relancetok004', pdf: '/f/x/Devis-209902-21.pdf', email: 'marc@example.com' });

const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const all = [];
// Reminders only: the task also sends its own notifications to the issuer (agreement waiting for the issuer).
const emails = { push: (x) => all.push(x), get length() { return all.filter((y) => y.subject.startsWith('Rappel')).length; },
  at: (i) => all.filter((y) => y.subject.startsWith('Rappel')).at(i) };
Object.defineProperty(emails, 0, { get: () => emails.at(0) });
Object.defineProperty(emails, 1, { get: () => emails.at(1) });
Object.defineProperty(emails, 2, { get: () => emails.at(2) });
let ociDown = false;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.endsWith('/actions/submitEmail')) {
    if (ociDown) return new Response('panne', { status: 503 });
    emails.push(JSON.parse(new TextDecoder().decode(init.body)));
    return new Response(JSON.stringify({ messageId: `${emails.length}.essai@example.org`, envelopeId: 'E' }));
  }
  throw new Error(`appel inattendu : ${u}`);
};
const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) },
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com',
  OCI_CLE: pem, OCI_REGION: 'eu-paris-1', OCI_TENANCY: 't', OCI_UTILISATEUR: 'u', OCI_EMPREINTE: 'e', OCI_COMPARTIMENT: 'c',
  EXPEDITEUR: 'maroquin@example.org', EXPEDITEUR_NOM: 'Camille Martin', REPONSE_A: 'issuer@example.org',
  URL_CONNEXION: 'https://maroquin.example.org/connexion', AVIS_A: 'issuer@example.org', AVIS_CLIENTS: 'oui',
};
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';
async function call(path, { method = 'GET', fields, cookie, origin = ORIGIN } = {}) {
  const pending = [];
  const headers = new Headers({ origin: origin });
  if (cookie) headers.set('cookie', cookie);
  let body;
  if (fields) { body = new URLSearchParams(fields); headers.set('content-type', 'application/x-www-form-urlencoded'); }
  const r = await worker.fetch(new Request(ORIGIN + path, { method: method, headers, body, redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r;
}
const text = async (r) => (r.body ? await r.text() : '');
const ckIssuer = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
const reminder = (pageToken, fields = {}, options = {}) => call(`/suivi/${pageToken}/relancer`, { method: 'POST', fields: fields, cookie: ckIssuer, ...options });
const rows = (pageToken) => db.prepare("SELECT * FROM avis WHERE jeton = ? AND type = 'relance' ORDER BY prevu_le").all(pageToken);
const F = ' ';
const SUBJECT = `Rappel${F}: devis 209901-11 en attente de signature — Sauvegardes et reprise d’activité`;

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. The button, where a quote awaits its signature, and nowhere else
a('2026-10-20T12:00:00Z');
let h = await text(await call('/suivi/jetonrelancedevis001', { cookie: ckIssuer }));
check('détail : « Relancer Hugo », son mot, l’aperçu', h.includes('<h2>Relancer Hugo</h2>') && h.includes('action="/suivi/jetonrelancedevis001/relancer"')
  && h.includes('Une relance par semaine au plus, à 8 h 30 si elle part la nuit.'));
for (const [pageToken, what] of [['jetonrelancelecteur1', 'lecteur'], ['jetonrelancesigne001', 'devis signé'], ['jetonrelanceaccord01', 'accord']]) {
  h = await text(await call(`/suivi/${pageToken}`, { cookie: ckIssuer }));
  check(`détail : pas de relance pour un ${what}`, !h.includes('/relancer"'));
}
check('route : refusée sans session', (await call('/suivi/jetonrelancedevis001/relancer', { method: 'POST', fields: {} })).status === 403);
check('route : refusée d’une autre origine', (await reminder('jetonrelancedevis001', {}, { origin: 'https://evil.example' })).status === 403);
check('route : rien sur un devis signé, un lecteur, un accord', [await reminder('jetonrelancesigne001'), await reminder('jetonrelancelecteur1'), await reminder('jetonrelanceaccord01')].every((r) => r.status === 409));

// 2. Preview: the text approved on 2026-10-19, his note as a quotation; nothing is sent
let r = await reminder('jetonrelancedevis001', { etape: 'apercu', message: 'Une question sur le calendrier ?' });
h = await text(r);
check('aperçu : objet et destinataire, rien d’envoyé', r.status === 200 && h.includes(`<dd>${SUBJECT}</dd>`) && h.includes('<dd>hugo@example.com</dd>') && emails.length === 0);
check('aperçu : « Envoyer » vers la relance, le mot gardé', h.includes('action="/suivi/jetonrelancedevis001/relancer"') && h.includes('>Envoyer</button>') && h.includes('value="Une question sur le calendrier ?"'));

// 3. Sending: the 2026-10-19 text, the trace, then nothing more for a week
r = await reminder('jetonrelancedevis001', { etape: 'envoyer', message: '' });
check('envoi : retour au détail, un e-mail au signataire', r.status === 302 && emails.length === 1 && emails[0].recipients.to[0].email === 'hugo@example.com');
check('envoi : le texte accordé le 19/10, mot pour mot', emails[0].subject === SUBJECT
  && emails[0].bodyText === `Ce document est valable jusqu’au 29 octobre.\n\nLire le document${F}: https://maroquin.example.org/document/D-209901-11\nLa page vous demandera un code, envoyé à cette adresse.`
  && emails[0].sender.senderAddress.name === 'Camille Martin' && emails[0].replyTo[0].email === 'issuer@example.org', emails[0]?.bodyText);
h = await text(await call('/suivi/jetonrelancedevis001', { cookie: ckIssuer }));
check('trace : « Relancé le 20/10/2026 à 14 h 00. », prochaine relance dite', h.includes(`<li>Relancé le 20/10/2026 à 14 h 00.</li>`) && h.includes('Prochaine relance possible le 27/10/2026.') && !h.includes('action="/suivi/jetonrelancedevis001/relancer"'));
a('2026-10-26T12:00:00Z');
r = await reminder('jetonrelancedevis001', { etape: 'envoyer' });
check('une semaine au plus : refusée six jours après, rien d’envoyé', r.status === 409 && (await text(r)).includes('prochaine relance possible le 27/10/2026') && emails.length === 1);
a('2026-10-27T12:00:01Z');
r = await reminder('jetonrelancedevis001', { etape: 'envoyer', message: 'Je reste disponible pour en parler.' });
check('une semaine après : permise, le mot en citation', r.status === 302 && emails.length === 2 && emails[1].bodyText.includes(`«${F}Je reste disponible pour en parler.${F}»`));

// 4. At night: scheduled for 08:30, sent by the 15-minute task
a('2026-10-20T20:30:00Z'); // 22:30 in Paris
r = await reminder('jetonrelancenuit0001', { etape: 'apercu' });
h = await text(r);
check('nuit : l’aperçu dit l’heure de départ, « Programmer »', h.includes(`Envoi programmé le 21/10/2026 à 8 h 30${F}: rien ne part chez un client entre 21 h et 8 h.`) && h.includes('>Programmer</button>'));
r = await reminder('jetonrelancenuit0001', { etape: 'envoyer' });
const scheduled = rows('jetonrelancenuit0001')[0];
check('nuit : rien ne part, relance programmée à 8 h 30', r.status === 302 && emails.length === 2 && scheduled?.prevu_le === '2026-10-21T06:30:00.000Z' && !scheduled.envoye_le);
h = await text(await call('/suivi/jetonrelancenuit0001', { cookie: ckIssuer }));
check('nuit : trace « Relance programmée »', h.includes('<li>Relance programmée le 21/10/2026 à 8 h 30.</li>'));
await task(env, new RealDate('2026-10-21T06:15:00Z'));
check('8 h 15 : toujours rien', emails.length === 2);
await task(env, new RealDate('2026-10-21T06:30:00Z'));
check('8 h 30 : partie avec la tâche', emails.length === 3 && emails[2].recipients.to[0].email === 'marc@example.com' && Boolean(rows('jetonrelancenuit0001')[0].envoye_le));

// 5. Signed between scheduling and 08:30: abandoned, nothing is sent
a('2026-10-28T20:30:00Z');
await reminder('jetonrelancenuit0001', { etape: 'envoyer' });
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe) VALUES ('jetonrelancenuit0001', 'signe', '2026-10-29T05:00:00Z', 'envelope_relance00003')").run();
await task(env, new RealDate('2026-10-29T07:30:00Z'));
const abandoned = rows('jetonrelancenuit0001').at(-1);
check('signé dans la nuit : relance abandonnée, rien d’envoyé', emails.length === 3 && Boolean(abandoned.abandonne_le) && !abandoned.envoye_le);

// 6. Expired quote: no button anymore, the trace stays
a('2026-10-30T08:00:00Z');
h = await text(await call('/suivi/jetonrelancedevis001', { cookie: ckIssuer }));
check('échu : plus de bouton, la trace sous « Relances »', h.includes('<h2>Relances</h2>') && h.includes('Relancé le 20/10/2026') && !h.includes('action="/suivi/jetonrelancedevis001/relancer"'));
check('échu : la route refuse', (await reminder('jetonrelancedevis001', { etape: 'envoyer' })).status === 409);

// 7. OCI down: nothing stored, the error reported, the issuer can try again
page('jetonrelancepanne001', 'Paul Martin — rapprochement CRM', 'crm', { lien: 'https://parapheur.example/sign/relancetok005', email: 'paul@example.com' });
a('2026-11-02T10:00:00Z');
ociDown = true;
r = await reminder('jetonrelancepanne001', { etape: 'envoyer' });
check('panne : 502, ligne effacée, rien ne bloque une nouvelle tentative', r.status === 502 && (await text(r)).includes('Envoi impossible pour le moment.') && rows('jetonrelancepanne001').length === 0);
ociDown = false;
r = await reminder('jetonrelancepanne001', { etape: 'envoyer' });
check('panne réparée : la relance part', r.status === 302 && emails.at(-1).recipients.to[0].email === 'paul@example.com');

// 8. Sending time: 08:30 in Paris, summer and winter alike
check('départ : 22 h 30 en heure d’été, le lendemain à 8 h 30', departure(new RealDate('2026-10-20T20:30:00Z')).toISOString() === '2026-10-21T06:30:00.000Z');
check('départ : 23 h la veille du passage à l’heure d’hiver', departure(new RealDate('2026-10-24T21:00:00Z')).toISOString() === '2026-10-25T07:30:00.000Z');
check('départ : le jour, tout de suite', departure(new RealDate('2026-10-20T12:00:00Z')).toISOString() === '2026-10-20T12:00:00.000Z');

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
