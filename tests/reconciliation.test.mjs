// Reconciliation with Documenso (2026-10-19 review, batch 1): the webhook reads the envelope back instead of trusting its
// payload, the 15-minute task catches up a lost webhook, a signed token without a page notifies the issuer, /sante says whether
// the task runs. Whole Worker, in-memory SQLite database with the real schema (node:sqlite), D1 cap of 100 bound values per query.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { passage, reconcile } from '../src/worker.js';
import { ISSUER } from './identity.mjs';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const D1_CAP = 100;
const query = (sql, args = []) => ({
  bind: (...a) => {
    if (a.length > D1_CAP) throw new Error(`D1 : ${a.length} valeurs liées, ${D1_CAP} au plus`);
    return query(sql, a);
  },
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
});
const DB = { prepare: (sql) => query(sql), batch: async (l) => { for (const q of l) await q.run(); } };

const CREATED = '2026-10-12T09:00:00Z';
const page = (pageToken, name, offer, fields = {}) => {
  const c = { jeton: pageToken, nom: name, offre: offer, cree_le: CREATED, ...fields };
  const k = Object.keys(c);
  db.prepare(`INSERT INTO destinataire (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...Object.values(c));
};
const SIGN_URL = 'https://parapheur.example/sign/';
page('jetondevisperdu00001', 'Hugo Bernard — sécurité', 'securite',
  { lien_securite: `${SIGN_URL}perdutoken0001`, pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com', enveloppe: 'envelope_devisperdu01' });
page('jetondevislecteur001', 'Claire Durand — sécurité', 'securite',
  { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com', page_signataire: 'jetondevisperdu00001', enveloppe: 'envelope_devisperdu01' });
page('jetondevisrefuse0001', 'Marc Dupont — BI', 'bi',
  { lien_bi: `${SIGN_URL}refusperdu001`, pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'marc@example.com', enveloppe: 'envelope_refusperdu1' });
page('jetonaccordperdu0001', 'Anne Morel — confidentialité', 'confidentialite',
  { lien: `${SIGN_URL}accordperdu01`, pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', email: 'anne@example.com', enveloppe: 'envelope_accordperdu1' });
page('jetonancienne000001', 'Ancien Client — planning v1.2', 'planning',
  { lien: `${SIGN_URL}ancientoken01`, pdf: '/f/x/Devis-209902-21.pdf', email: 'ancien@example.com', enveloppe: 'envelope_ancienne0001', cree_le: '2026-04-01T09:00:00Z' });

// ─── Simulated OCI and Documenso ─────────────────────────────────────────────
const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const emails = [];
const reads = [];
const documenso = new Map();
let documensoDown = false;
const recipientList = (...r) => r.map((x) => ({ role: 'SIGNER', ...x }));
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.endsWith('/actions/submitEmail')) {
    emails.push(JSON.parse(new TextDecoder().decode(init.body)));
    return new Response(JSON.stringify({ messageId: `${emails.length}.essai@example.org`, envelopeId: 'E' }));
  }
  const m = u.match(/^https:\/\/parapheur\.example\/api\/v2\/envelope\/(envelope_\w+)$/);
  if (m) {
    reads.push(m[1]);
    if (init.headers?.authorization !== 'api_test') return new Response('{}', { status: 401 });
    if (documensoDown) return new Response('panne', { status: 502 });
    return documenso.has(m[1]) ? new Response(JSON.stringify(documenso.get(m[1]))) : new Response('{"message":"Envelope not found"}', { status: 404 });
  }
  throw new Error(`appel inattendu : ${u}`);
};
const pendingEnvelope = { status: 'PENDING', title: 'Devis 209901-11 — Sauvegardes et reprise d’activité', recipients: recipientList({ email: 'hugo@example.com', token: 'perdutoken0001', signingStatus: 'NOT_SIGNED' }) };
documenso.set('envelope_devisperdu01', pendingEnvelope);
documenso.set('envelope_refusperdu1', { status: 'PENDING', recipients: recipientList({ email: 'marc@example.com', token: 'refusperdu001', signingStatus: 'NOT_SIGNED' }) });
documenso.set('envelope_accordperdu1', { status: 'PENDING', recipients: recipientList(
  { email: 'emetteur@example.com', token: 'issuerlost001', signingOrder: 1, signingStatus: 'NOT_SIGNED' },
  { email: 'anne@example.com', token: 'accordperdu01', signingOrder: 2, signingStatus: 'NOT_SIGNED' }) });

const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) }, VERSION: 'abc1234',
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com', DOCUMENSO_SECRET: 'secret-webhook',
  DOCUMENSO_URL: 'https://parapheur.example/api/v2', DOCUMENSO_API: 'api_test',
  OCI_CLE: pem, OCI_REGION: 'eu-paris-1', OCI_TENANCY: 't', OCI_UTILISATEUR: 'u', OCI_EMPREINTE: 'e', OCI_COMPARTIMENT: 'c',
  EXPEDITEUR: 'maroquin@example.org', EXPEDITEUR_NOM: 'Camille Martin', REPONSE_A: 'issuer@example.org',
  URL_CONNEXION: 'https://maroquin.example.org/connexion',
  AVIS_A: 'issuer@example.org', AVIS_CLIENTS: 'oui',
};
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';
async function call(path, { method = 'GET', content, requestHeaders = {}, withEnv = env } = {}) {
  const pending = [];
  const r = await worker.fetch(new Request(ORIGIN + path, { method: method, headers: new Headers(requestHeaders), body: content, redirect: 'manual' }), withEnv, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r;
}
// A webhook's payload, no longer authoritative: Documenso keeps its own state, set by each step.
const webhook = (event, envelopeId, recipients) => call('/api/documenso', {
  method: 'POST', requestHeaders: { 'x-documenso-secret': 'secret-webhook' }, content: JSON.stringify({ event, payload: { envelopeId, recipients } }),
});
const signature = (pageToken) => db.prepare('SELECT statut, a, enveloppe, motif FROM signature WHERE jeton = ?').get(pageToken);
const newSince = (before) => emails.slice(before);
const forAddress = (list, address) => list.filter((x) => x.recipients.to[0].email === address);
const NOW = new Date('2026-10-20T10:00:00Z');
const F = ' ';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. The webhook reads the envelope back: its payload is not authoritative
let n = emails.length;
let r = await webhook('DOCUMENT_COMPLETED', 'envelope_devisperdu01', [{ email: 'hugo@example.com', token: 'perdutoken0001', signingStatus: 'SIGNED', signedAt: '2026-10-20T08:00:00Z' }]);
check('charge utile démentie par Documenso : rien de rangé, aucun avis', r.status === 200 && !signature('jetondevisperdu00001') && emails.length === n
  && reads.at(-1) === 'envelope_devisperdu01', `${r.status}`);
r = await webhook('DOCUMENT_COMPLETED', 'envelope_inventee01', [{ email: 'x@example.com', token: 'perdutoken0001', signingStatus: 'SIGNED' }]);
check('enveloppe inventée, inconnue de Documenso : rien de rangé', r.status === 200 && (await r.json()).maj === 0 && !signature('jetondevisperdu00001') && emails.length === n);
r = await webhook('DOCUMENT_COMPLETED', 'pas-une-enveloppe', []);
check('identifiant d’enveloppe illisible : 400', r.status === 400);
r = await call('/api/documenso', { method: 'POST', requestHeaders: { 'x-documenso-secret': 'faux' }, content: '{}' });
check('secret faux : 401, Documenso pas relu', r.status === 401);
documensoDown = true;
documenso.set('envelope_devisperdu01', { ...pendingEnvelope, status: 'COMPLETED', recipients: recipientList({ email: 'hugo@example.com', token: 'perdutoken0001', signingStatus: 'SIGNED', signedAt: '2026-10-20T08:00:00Z' }) });
r = await webhook('DOCUMENT_COMPLETED', 'envelope_devisperdu01', []);
check('Documenso injoignable : 502, rien de rangé, il reprendra', r.status === 502 && !signature('jetondevisperdu00001'));

// 2. Lost webhook: the 15-minute task catches up the signature, as the webhook would have stored it
const beforeFailure = reads.length;
let ok = await passage(env, NOW);
check('Documenso en panne pendant la tâche : rien de rangé, la tâche passe', ok && !signature('jetondevisperdu00001') && reads.length > beforeFailure);
documensoDown = false;
reads.length = 0;
n = emails.length;
ok = await passage(env, NOW);
let m = newSince(n);
const s1 = signature('jetondevisperdu00001');
check('rattrapage : signature rangée, date de Documenso', ok && s1?.statut === 'signe' && s1.a === '2026-10-20T08:00:00.000Z' && s1.enveloppe === 'envelope_devisperdu01', JSON.stringify(s1));
check('rattrapage : émetteur prévenu, Hugo remercié', forAddress(m, 'issuer@example.org').some((x) => x.bodyText.startsWith('Signé par Hugo Bernard le 20/10/2026 à 10 h 00.'))
  && forAddress(m, 'hugo@example.com').length === 1 && forAddress(m, 'hugo@example.com')[0].subject === 'Devis 209901-11 signé', `${m.length}`);
check('rattrapage : la page de lecture n’est pas relue pour elle-même', reads.filter((x) => x === 'envelope_devisperdu01').length === 1, reads.join(','));
check('rattrapage : page de plus de 120 jours laissée', !reads.includes('envelope_ancienne0001'));
let h = await (await call('/o/jetondevisperdu00001')).text();
check('page : devis signé, plus de « Signer ici »', h.includes('Devis signé le 20/10/2026.') && !h.includes('>Signer ici</a>'));
reads.length = 0;
n = emails.length;
await passage(env, NOW);
check('tâche suivante : enveloppe signée plus relue, aucun avis de plus', !reads.includes('envelope_devisperdu01') && forAddress(newSince(n), 'hugo@example.com').length === 0
  && !newSince(n).some((x) => x.bodyText.startsWith('Signé par')));
n = emails.length;
r = await webhook('DOCUMENT_COMPLETED', 'envelope_devisperdu01', []);
check('webhook en retard, après le rattrapage : rien de plus', r.status === 200 && emails.length === n);

// 3. Lost refusal: caught up, reason included
documenso.set('envelope_refusperdu1', { status: 'REJECTED', recipients: recipientList(
  { email: 'marc@example.com', token: 'refusperdu001', signingStatus: 'REJECTED', signedAt: '2026-10-20T07:30:00Z', rejectionReason: 'Budget reporté' }) });
n = emails.length;
await passage(env, NOW);
const s2 = signature('jetondevisrefuse0001');
check('rattrapage : refus rangé avec son motif', s2?.statut === 'refuse' && s2.motif === 'Budget reporté' && s2.a === '2026-10-20T07:30:00.000Z', JSON.stringify(s2));
m = newSince(n);
check('rattrapage : un avis de refus à l’émetteur, rien au client', m.length === 1 && m[0].recipients.to[0].email === 'issuer@example.org'
  && m[0].bodyText.includes(`Motif${F}: Budget reporté`), `${m.length}`);

// 4. Agreement: the issuer's signature caught up, the client invited to sign
documenso.set('envelope_accordperdu1', { status: 'PENDING', recipients: recipientList(
  { email: 'Emetteur@example.com', token: 'issuerlost001', signingOrder: 1, signingStatus: 'SIGNED', signedAt: '2026-10-20T07:00:00Z' },
  { email: 'anne@example.com', token: 'accordperdu01', signingOrder: 2, signingStatus: 'NOT_SIGNED' }) });
n = emails.length;
await passage(env, NOW);
m = newSince(n);
check('rattrapage : signature de la SFL rangée par enveloppe', db.prepare("SELECT a FROM signature_emetteur WHERE enveloppe = 'envelope_accordperdu1'").get()?.a === '2026-10-20T07:00:00.000Z');
check('rattrapage : Anne invitée à signer, une fois', forAddress(m, 'anne@example.com').length === 1, `${m.length}`);
n = emails.length;
await passage(env, NOW);
check('tâche suivante : pas de seconde invitation', forAddress(newSince(n), 'anne@example.com').length === 0);

// 5. Signature without a page: the issuer notified, once per envelope
documenso.set('envelope_orpheline01', { status: 'COMPLETED', title: 'Devis 202699-1 — Essai orphelin', recipients: recipientList(
  { email: 'x@example.com', token: 'sanspage00001', signingStatus: 'SIGNED', signedAt: '2026-10-20T09:15:00Z' }) });
n = emails.length;
r = await webhook('DOCUMENT_COMPLETED', 'envelope_orpheline01', []);
m = newSince(n);
check('sans page : un avis à l’émetteur, au titre de l’enveloppe', r.status === 200 && m.length === 1 && m[0].recipients.to[0].email === 'issuer@example.org'
  && m[0].subject === 'Devis 202699-1 — Essai orphelin', `${m.length}`);
check('sans page : texte et enveloppe', m[0]?.bodyText === `Signé dans le parapheur le 20/10/2026 à 11 h 15, mais aucune page du maroquin ne porte ce lien.\nEnveloppe${F}: envelope_orpheline01\nSuivi${F}: https://maroquin.example.org/suivi`
  && m[0].bodyHtml.includes('>Signature sans page<') && m[0].bodyHtml.includes('Devis 202699-1 — Essai orphelin.'), m[0]?.bodyText);
n = emails.length;
await webhook('DOCUMENT_SIGNED', 'envelope_orpheline01', []);
check('sans page, webhook rejoué : rien de plus', emails.length === n);

// 6. Health: the task ran less than 40 minutes ago
await passage(env, new Date());
r = await call('/sante');
let j = await r.json();
check('santé : 200, version et battement', r.status === 200 && j.ok === true && j.version === 'abc1234' && Boolean(j.battement), JSON.stringify(j));
check('santé : rien de personnel, ni cache', Object.keys(j).sort().join() === 'banque,battement,documents,identite,ok,telephone,version' && j.documents === true && r.headers.get('cache-control') === 'no-store');
check('santé : les secrets des coordonnées, sans leur valeur', j.banque === false && j.telephone === false
  && (await (await call('/sante', { withEnv: { ...env, MENTIONS_BANQUE: 'IBAN FR00 0000 0000', TELEPHONE_EMETTEUR: '01 23 45 67 89' } })).json()).telephone === true);
check('santé : l’identité de l’émetteur dite, sans ses valeurs', j.identite === true && !JSON.stringify(j).includes(ISSUER.name)
  && (await (await call('/sante', { withEnv: { ...env, ISSUER: undefined } })).json()).identite === false);
// The acceptation table (2026-12-15) comes before the code that reads it: without it, /sante is 503, and a deployment made
// before the migration fails its probe. A database of its own, with a fresh heartbeat: the table alone decides.
const alone = new DatabaseSync(':memory:');
alone.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
alone.prepare("INSERT INTO battement (nom, a) VALUES ('tache', ?)").run(new Date().toISOString());
const aloneEnv = { ...env, DB: { prepare: (sql) => ({ first: async () => alone.prepare(sql).get() ?? null }) } };
r = await call('/sante', { withEnv: aloneEnv });
check('santé : table acceptation présente, même vide, 200', r.status === 200 && (await r.json()).ok === true, `${r.status}`);
alone.exec('DROP TABLE acceptation');
const healthLog = [];
const consoleError = console.error;
console.error = (...a) => { healthLog.push(a.join(' ')); };
r = await call('/sante', { withEnv: aloneEnv });
console.error = consoleError;
const missing = await r.json();
check('santé : table acceptation absente, 503, la cause au log', r.status === 503 && missing.ok === false && Boolean(missing.battement)
  && missing.documents === true && healthLog.some((l) => l.startsWith('santé, table acceptation :')), `${r.status} ${healthLog.join(' | ')}`);
db.prepare("UPDATE battement SET a = ? WHERE nom = 'tache'").run(new Date(Date.now() - 41 * 60_000).toISOString());
r = await call('/sante');
check('santé : tâche muette depuis 41 minutes, 503', r.status === 503 && (await r.json()).ok === false);
r = await call('/sante', { withEnv: { ...env, DB: { prepare: () => { throw new Error('D1 en panne'); } } } });
check('santé : base injoignable, 503', r.status === 503);
r = await call('/o/jetondevisperdu00001', { withEnv: { ...env, DB: { prepare: () => { throw new Error('D1 en panne'); } } } });
h = await r.text();
check('panne : la page « Indisponible » de la SFL, pas l’erreur de Cloudflare', r.status === 500 && h.includes('Indisponible') && h.includes('momentanément indisponible'));
const down = { ...env, DB: { prepare: (sql) => (/^DELETE FROM envoi_code/.test(sql) ? { bind: () => { throw new Error('D1 en panne'); } } : DB.prepare(sql)), batch: DB.batch } };
const beforeHeartbeat = db.prepare("SELECT a FROM battement WHERE nom = 'tache'").get().a;
ok = await passage(down, new Date());
check('étape en échec : pas de battement, la tâche le dit', !ok && db.prepare("SELECT a FROM battement WHERE nom = 'tache'").get().a === beforeHeartbeat);

// 7. Task purges: code requests older than 24 hours, expired records in batches of 100 at most, whole groups
const s = Math.floor(NOW.getTime() / 1000);
db.prepare('INSERT INTO envoi_code (email, a, envoye) VALUES (?, ?, 1), (?, ?, 1)').run('vieux@example.com', s - 90_000, 'recent@example.com', s - 600);
for (let i = 0; i < 99; i++) page(`jetonechu${String(i).padStart(11, '0')}`, `Échu ${i} — BI`, 'bi', { cree_le: '2020-01-01T00:00:00Z' });
page('jetonechugroupe00001', 'Groupe — BI', 'bi', { cree_le: '2020-01-01T00:00:00Z' });
page('jetonechugroupe00002', 'Lecteur 1 — BI', 'bi', { cree_le: '2020-01-01T00:00:00Z', page_signataire: 'jetonechugroupe00001' });
page('jetonechugroupe00003', 'Lecteur 2 — BI', 'bi', { cree_le: '2020-01-01T00:00:00Z', page_signataire: 'jetonechugroupe00001' });
ok = await passage(env, NOW);
const remaining = db.prepare("SELECT COUNT(*) AS n FROM destinataire WHERE jeton LIKE 'jetonechu%'").get().n;
check('purge : 102 fiches échues effacées malgré le plafond de D1', ok && remaining === 0, `${remaining} restantes`);
check('purge : les autres fiches restent', db.prepare("SELECT COUNT(*) AS n FROM destinataire WHERE jeton NOT LIKE 'jetonechu%'").get().n === 5);
check('purge : demandes de code de plus de 24 heures effacées par la tâche', !db.prepare("SELECT 1 FROM envoi_code WHERE email = 'vieux@example.com'").get()
  && db.prepare("SELECT 1 FROM envoi_code WHERE email = 'recent@example.com'").get());
check('rapprocher : sans Documenso configuré, rien', (await reconcile({ ...env, DOCUMENSO_API: '' }, { waitUntil() {} }, NOW)) === 0);

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
