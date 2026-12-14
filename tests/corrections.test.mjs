// Fixes of batch 2 (2026-10-19 review): measurement under Firefox, false "Signé" (Signed) check mark, notifications never
// duplicated after a failure, reminders stopped on an envelope that no longer waits, page typography. Whole Worker, in-memory
// SQLite database.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession } from '../src/sign-in.js';
import { task } from '../src/notifications.js';
import { OFFERS, isExpired } from '../src/content.js';
import { ISSUER } from './identity.mjs';
import { views } from '../src/views.js';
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
const page = (pageToken, name, offer, fields = {}) => {
  const c = { jeton: pageToken, nom: name, offre: offer, cree_le: '2026-10-12T09:00:00Z', ...fields };
  const k = Object.keys(c);
  db.prepare(`INSERT INTO destinataire (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...Object.values(c));
};
page('jetondevislot2000001', 'Hugo Bernard — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/lot2token0001', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com', enveloppe: 'envelope_lot2devis001' });
page('jetondevislot2lect01', 'Claire Durand — sécurité', 'securite',
  { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com', page_signataire: 'jetondevislot2000001' });
for (const [pageToken, env_] of [['jetonaccordrejete001', 'envelope_rejetee0001'], ['jetonaccordexpire001', 'envelope_expiree0001'],
  ['jetonaccordsupprime1', 'envelope_supprimee01'], ['jetonaccordattente01', 'envelope_attente0001']]) {
  page(pageToken, `${pageToken} — confidentialité`, 'confidentialite', { lien: `https://parapheur.example/sign/${pageToken.slice(5, 18)}`, enveloppe: env_, email: `${pageToken}@example.com` });
}

const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const emails = [];
const issuer = (state) => ({ email: 'emetteur@example.com', role: 'SIGNER', signingOrder: 1, token: 'issuertoken01', ...state });
const client = (token) => ({ email: 'client@example.com', role: 'SIGNER', signingOrder: 2, token, signingStatus: 'NOT_SIGNED' });
const documenso = new Map([
  ['envelope_rejetee0001', { status: 'REJECTED', recipients: [issuer({ signingStatus: 'NOT_SIGNED' }), client('accordrejete0')] }],
  ['envelope_expiree0001', { status: 'PENDING', recipients: [issuer({ signingStatus: 'NOT_SIGNED', expiresAt: '2026-10-15T00:00:00.000Z' }), client('accordexpire0')] }],
  ['envelope_attente0001', { status: 'PENDING', recipients: [issuer({ signingStatus: 'NOT_SIGNED', expiresAt: '2027-01-10T00:00:00.000Z' }), client('accordattente')] }],
  ['envelope_lot2devis001', { status: 'COMPLETED', title: 'Devis 209901-11 — Sauvegardes et reprise d’activité',
    recipients: [{ email: 'hugo@example.com', role: 'SIGNER', token: 'lot2token0001', signingStatus: 'SIGNED', signedAt: '2026-10-20T08:00:00Z' }] }],
]);
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.endsWith('/actions/submitEmail')) {
    emails.push(JSON.parse(new TextDecoder().decode(init.body)));
    return new Response(JSON.stringify({ messageId: `${emails.length}.essai@example.org`, envelopeId: 'E' }));
  }
  const m = u.match(/^https:\/\/parapheur\.example\/api\/v2\/envelope\/(envelope_\w+)$/);
  if (m) return documenso.has(m[1]) ? new Response(JSON.stringify(documenso.get(m[1]))) : new Response('{}', { status: 404 });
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
const V = views(locale('fr', env));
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
const ckIssuer = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
const post = (route, content, origin = ORIGIN) => call(`/api/${route}`, { method: 'POST', requestHeaders: { origin: origin }, content: JSON.stringify(content) });
// Text of a page, tags stripped: typography is checked on what the reader sees.
const textOf = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;|&#\d+;/g, ' ');

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Measurement under Firefox: pages send same-origin, the null origin stays refused
let r = await call('/o/jetondevislot2000001');
check('Firefox : page en Referrer-Policy same-origin, l’origine part avec sendBeacon', r.headers.get('referrer-policy') === 'same-origin');
check('Firefox : connexion aussi', (await call('/connexion')).headers.get('referrer-policy') === 'same-origin');
check('Firefox : mesures du lecteur aussi', (await call('/o/jetondevislot2000001/lecture')).headers.get('referrer-policy') === 'same-origin');
r = await post('choix', { t: 'jetondevislot2lect01', choix: 'accord' }, 'null');
check('origine nulle : toujours refusée', r.status === 403);

// 2. False "Signé" check mark: a reader's click does not count as a signature
await post('choix', { t: 'jetondevislot2lect01', choix: 'accord' });
await post('visite', { t: 'jetondevislot2lect01', v: 'visitelot201' });
r = await post('clic', { t: 'jetondevislot2lect01', v: 'visitelot201', c: 'signe:securite' });
check('fausse coche : le clic est reçu', r.status === 200);
let h = await (await call('/suivi', { cookie: ckIssuer })).text();
const row = (pageToken) => h.split('<tr').find((x) => x.includes(`href="/suivi/${pageToken}"`)) || '';
check('fausse coche : le suivi ne coche rien sans Documenso', !/aria-label="Signé le/.test(row('jetondevislot2lect01')) && !/aria-label="Signé le/.test(row('jetondevislot2000001')));
h = await (await call('/suivi/jetondevislot2lect01', { cookie: ckIssuer })).text();
// The test quote, 209901-11, has been expired since 2026-10-29: its detail says so instead of the signer's pending status.
const expectedState = isExpired(Object.values(OFFERS).find((o) => o.numero === '209901-11')) ? 'Échu le 29/10/2026, sans signature.' : 'En attente du signataire.';
check('fausse coche : le détail dit ce que le navigateur a dit, à part', h.includes('Signature terminée dans le panneau') && h.includes(`<h2>Signature</h2>\n<p>${expectedState}</p>`));

// 3. Notifications never duplicated: the email is sent, the database fails afterwards, the resume does not send it again
const failAfter = { ...env, DB: { ...DB, prepare: (sql) => (/UPDATE avis SET message_id/.test(sql) ? { bind: () => ({ run: async () => { throw new Error('D1 en panne'); } }) } : DB.prepare(sql)) } };
let n = emails.length;
r = await call('/api/documenso', { method: 'POST', withEnv: failAfter, requestHeaders: { 'x-documenso-secret': 'secret-webhook' },
  content: JSON.stringify({ event: 'DOCUMENT_COMPLETED', payload: { envelopeId: 'envelope_lot2devis001' } }) });
const sent = emails.length - n;
check('panne après l’envoi : avis à l’émetteur et remerciement partis une fois', r.status === 200 && sent === 2, `${sent}`);
n = emails.length;
await task(env, new Date(Date.now() + 10 * 60_000));
const retried = emails.slice(n).filter((x) => x.bodyText.startsWith('Signé par') || x.subject === 'Devis 209901-11 signé');
check('panne après l’envoi : la reprise ne renvoie ni l’avis ni le remerciement', !retried.length, `${retried.length}`);

// 4. Reminders: nothing on an envelope that is declined, expired for the issuer or deleted; the "attente" notification stays on the one still waiting
await task(env, new Date('2026-10-20T10:00:00Z'));
const isScheduled = (pageToken) => Boolean(db.prepare('SELECT 1 FROM avis WHERE cle = ?').get(`attente:${pageToken}`));
check('rappels : enveloppe refusée, rien', !isScheduled('jetonaccordrejete001'));
check('rappels : la SFL a passé son échéance, rien', !isScheduled('jetonaccordexpire001'));
check('rappels : enveloppe supprimée, rien', !isScheduled('jetonaccordsupprime1'));
check('rappels : l’enveloppe qui attend garde son avis', isScheduled('jetonaccordattente01'));

// 5. Typography: narrow space before colons and inside guillemets, on the pages flagged by the review
const pages = [
  V.renderSignIn({ error: 'code', step: 'code', email: 'x@example.com' }), V.renderSignIn({ error: 'google' }), V.renderSignIn({ error: 'origine' }),
  await (await call('/suivi', { cookie: ckIssuer })).text(), await (await call('/suivi/jetondevislot2000001', { cookie: ckIssuer })).text(),
  await (await call('/espace?apercu=hugo%40example.com', { cookie: ckIssuer })).text(),
];
const mistakes = pages.flatMap((x) => textOf(x).match(/[^\s  ]{1,20} [:;!?»]|« /g) || []);
check('typographie : ni espace ordinaire avant « : », ni dans les guillemets', !mistakes.length, mistakes.slice(0, 5).join(' | '));
h = await (await call('/suivi/jetondevislot2000001', { cookie: ckIssuer })).text();
check('style : boutons nommés par leur action', h.includes('Fermer les invitations') || h.includes('Permettre les invitations'));
check('style : « e-mail », jamais « mail »', !/\bpar mail\b/.test(textOf(await (await call('/o/jetondevislot2000001')).text())));

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
