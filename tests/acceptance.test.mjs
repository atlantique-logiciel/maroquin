// Acceptance of a quote noted by the issuer (2026-12-15, lot A): the acceptation table, the accepted state on the client's
// pages, reminders and retention. Whole Worker, in-memory SQLite database with the real schema (node:sqlite), simulated
// OCI. The acceptance is written here straight into its table: one row on the signer's page, for the whole document.
import './clock.mjs';
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession } from '../src/sign-in.js';
import { views } from '../src/views.js';
import { locale } from '../src/i18n.js';
import { remind, send } from '../src/notifications.js';
import { ISSUER } from './identity.mjs';

// In-memory SQLite database with the real schema, and its D1-like adapter. Retention gets one of its own (§ 7): it
// sweeps every document of its database.
const SCHEMA = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
function database() {
  const base = new DatabaseSync(':memory:');
  base.exec(SCHEMA);
  const query = (sql, args = []) => ({
    bind: (...a) => query(sql, a),
    first: async () => base.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: base.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(base.prepare(sql).run(...args).changes) } }),
  });
  return [base, { prepare: (sql) => query(sql), batch: async (l) => { for (const q of l) await q.run(); } }];
}
const [db, DB] = database();

const CREATED = '2026-10-12T09:00:00Z';
const page = (pageToken, name, offer, fields = {}, into = db) => {
  const c = { jeton: pageToken, nom: name, offre: offer, cree_le: CREATED, ...fields };
  const k = Object.keys(c);
  into.prepare(`INSERT INTO destinataire (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...Object.values(c));
};
// 209901-11, valid until 29/10/2026, with a reader. 209903-31, version 2: never accepted here, it stays pending.
page('jetondevisaccord0001', 'Hugo Bernard — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/accordtok0001', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com', acces_verifie: 1 });
page('jetondevislecteur001', 'Claire Durand — sécurité', 'securite',
  { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com', page_signataire: 'jetondevisaccord0001' });
page('jetonpaiedamien00001', 'Damien Lambert — paie', 'paie',
  { lien: 'https://parapheur.example/sign/paietoken0001', pdf: '/f/x/Devis-209903-31.pdf', email: 'damien@example.com' });
// Acceptance noted by the issuer, as its form will record it.
const accept = (pageToken, a = '2026-10-20', fields = {}, into = db) => into.prepare(
  'INSERT INTO acceptation (jeton, a, moyen, origine, note, version, enregistre_le) VALUES (?, ?, ?, ?, ?, ?, ?)')
  .run(pageToken, a, 'note', 'reunion', fields.note ?? null, fields.version ?? 1, '2026-10-25T08:00:00Z');

const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const emails = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.endsWith('/actions/submitEmail')) {
    emails.push(JSON.parse(new TextDecoder().decode(init.body)));
    return new Response(JSON.stringify({ messageId: `${emails.length}.essai@example.org`, envelopeId: 'E' }));
  }
  throw new Error(`appel inattendu : ${u}`);
};

const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) },
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com',
  DOCUMENSO_URL: 'https://parapheur.example/api/v2', DOCUMENSO_API: 'api_test',
  OCI_CLE: pem, OCI_REGION: 'eu-paris-1', OCI_TENANCY: 't', OCI_UTILISATEUR: 'u', OCI_EMPREINTE: 'e', OCI_COMPARTIMENT: 'c',
  EXPEDITEUR: 'maroquin@example.org', EXPEDITEUR_NOM: 'Camille Martin', REPONSE_A: 'issuer@example.org',
  URL_CONNEXION: 'https://maroquin.example.org/connexion',
  AVIS_A: 'issuer@example.org', AVIS_CLIENTS: 'oui',
};
const V = views(locale('fr', env));
const { default: worker, eraseExpiredRecords } = await import('../src/worker.js');
const ORIGIN = 'https://maroquin.example.org';
async function call(path, { method = 'GET', content, cookie, requestHeaders = {} } = {}) {
  const pending = [];
  const headers = new Headers(requestHeaders);
  if (cookie) headers.set('cookie', cookie);
  const r = await worker.fetch(new Request(ORIGIN + path, { method: method, headers, body: content, redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r;
}
const text = async (r) => (r.body ? await r.text() : '');
const read = async (path, options) => text(await call(path, options));
const post = (route, content) => call(`/api/${route}`, { method: 'POST', requestHeaders: { origin: ORIGIN }, content: JSON.stringify(content), cookie: ckH });
const relaunch = (pageToken, step) => call(`/suivi/${pageToken}/relancer`, { method: 'POST', cookie: ckIssuer, requestHeaders: { origin: ORIGIN },
  content: new URLSearchParams({ etape: step }) });
const ckIssuer = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
const ckH = (await openSession('hugo@example.com', 'code', env)).split(';')[0];
const status = (h) => (h.match(/<span class="etat">(.*?)<\/span>/) || [])[1] || '';
// The signer's page as the Worker reads it, for the renders at another date or in another state.
const pageRow = (pageToken) => db.prepare(
  `SELECT d.*, g.nom AS signataire_nom, g.fonction AS signataire_fonction, x.a AS acceptation_a
     FROM destinataire d LEFT JOIN destinataire g ON g.jeton = COALESCE(d.page_signataire, d.jeton)
     LEFT JOIN acceptation x ON x.jeton = COALESCE(d.page_signataire, d.jeton) WHERE d.jeton = ?`).get(pageToken);

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Before the acceptance: signing and refusal offered, a reminder possible, one requested at night and scheduled
let h = await read('/o/jetondevisaccord0001', { cookie: ckH });
check('avant l’accord : « Signer ici », refus et lien de signature', h.includes('Signer ici') && h.includes('Refuser la signature')
  && h.includes('parapheur.example/sign/') && h.includes('Devis valable jusqu’au 29/10/2026.'));
check('avant l’accord : relance possible', (await relaunch('jetondevisaccord0001', 'apercu')).status === 200);
const scheduled = await remind(env, 'jetondevisaccord0001', '', new Date('2026-10-24T20:30:00Z')); // 22:30 in Paris: for 08:30
const key = db.prepare("SELECT cle FROM avis WHERE jeton = 'jetondevisaccord0001' AND type = 'relance'").get()?.cle;
check('avant l’accord : relance de nuit programmée pour 8 h 30, témoin', scheduled === 'programmee' && Boolean(key), scheduled);

// 2. Acceptance noted on 2026-10-20: the signer's page and the reader's page say so, nothing left to sign or decline
accept('jetondevisaccord0001');
const body = await read('/o/jetondevisaccord0001', { cookie: ckH });
check('page : accord noté, en tête et dans le cadre', body.includes('Devis accepté le 20/10/2026.') && body.includes('Accord du 20/10/2026.')
  && !body.includes('Signer ici') && !body.includes('Refuser la signature') && !body.includes('parapheur.example/sign/'));
check('page : « Accepté » dans la barre, ni note sur la signature ni aide d’Acrobat', status(body) === 'Accepté'
  && !body.includes('La signature se fait en ligne') && !body.includes('/aide/signature'), status(body));
const readerBody = await read('/o/jetondevislecteur001');
check('page du lecteur : même état', readerBody.includes('Accord du 20/10/2026.'));
check('page du lecteur : « Accepté », sans la note de lecture sur la signature', status(readerBody) === 'Accepté'
  && !readerBody.includes('Cette page vous est adressée pour lecture') && !readerBody.includes('/aide/signature'), status(readerBody));

// 3. Precedence: the acceptance wins over expiry and over a refusal
const d = pageRow('jetondevisaccord0001');
const echu = V.renderOffer(d, { now: new Date('2026-11-30T12:00:00Z') });
check('échu sans accord : « Devis échu », témoin', V.renderOffer({ ...d, acceptation_a: null }, { now: new Date('2026-11-30T12:00:00Z') }).includes('Devis échu'));
check('échu puis accepté : accepté, jamais échu', echu.includes('Devis accepté le') && !echu.includes('Devis échu'));
const refuse = V.renderOffer({ ...d, signature_statut: 'refuse', signature_a: '2026-10-19T07:12:00.000Z' });
check('refusé puis accepté : le oui l’emporte', refuse.includes('Accord du') && !refuse.includes('Devis refusé le'));

// 4. Client area: the state, no more "Signer" (Sign) link; another quote keeps its own state
const area = await read('/espace', { cookie: ckH });
check('espace client : accepté le …, plus « signer »', area.includes('accepté le 20/10/2026') && !area.includes('#signer'));
const other = await read('/o/jetonpaiedamien00001');
check('autre devis : sans accord, toujours à signer', other.includes('Signer ici') && !other.includes('Accord du') && status(other) !== 'Accepté');

// 5. Measurements as seen by the reader: the Signature line of the summary, after a measured visit
await post('choix', { t: 'jetondevisaccord0001', choix: 'accord' });
await post('visite', { t: 'jetondevisaccord0001', v: 'visiteaccord01' });
const reading = await read('/o/jetondevisaccord0001/lecture', { cookie: ckH });
check('mesures du lecteur : ligne « Signature », accepté le …', reading.includes('<dt>Signature</dt><dd>accepté le 20/10/2026</dd>'));

// 6. Reminders: none after the acceptance, "Rien à relancer" (Nothing to remind) and not the weekly limit of the one
// scheduled at night; that one is dropped without an email
const n = emails.length;
const refused = await relaunch('jetondevisaccord0001', 'envoyer');
const refusedBody = await text(refused);
check('relance : refusée après l’accord', refused.status === 409 && refusedBody.includes('Rien à relancer') && emails.length === n, `${refused.status}`);
const sent = await send(env, key);
const row = db.prepare('SELECT abandonne_le FROM avis WHERE cle = ?').get(key);
check('relance déjà programmée : abandonnée', sent === false && row.abandonne_le !== null && emails.length === n);

// 7. Retention, on a database of its own: one document accepted on 2026-10-20, last contact on 2026-10-25. Kept five
// years after the acceptance, like a signature, then erased whole, acceptance included.
const [db2, DB2] = database();
page('jetonconservation001', 'Hugo Bernard — sécurité', 'securite',
  { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com', dernier_contact: '2026-10-25T08:00:00Z' }, db2);
page('jetonconservation002', 'Claire Durand — sécurité', 'securite',
  { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com', page_signataire: 'jetonconservation001' }, db2);
accept('jetonconservation001', '2026-10-20', {}, db2);
const env2 = { ...env, DB: DB2 };
const kept = await eraseExpiredRecords(env2, new Date('2029-11-01')).catch((e) => e.message);
check('conservation : gardé trois ans après le dernier contact', kept === 0, `${kept}`);
const erased = await eraseExpiredRecords(env2, new Date('2031-10-21')).catch((e) => e.message);
const noAcceptation = !db2.prepare("SELECT 1 AS x FROM acceptation WHERE jeton = 'jetonconservation001'").get();
check('conservation : effacé cinq ans après l’accord, ligne d’accord comprise', erased > 0 && noAcceptation, `${erased}`);

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
