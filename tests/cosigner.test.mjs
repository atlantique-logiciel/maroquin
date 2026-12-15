// Several possible signers (2026-11-27): each with their page and envelope, the first signature counts for the document, a refusal
// closes only its own page while another signer can still sign, the reminder also goes to the co-signer. Whole Worker, in-memory database.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession } from '../src/sign-in.js';
import { reconcile } from '../src/worker.js';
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
  const c = { jeton: pageToken, nom: name, offre: offer, cree_le: '2026-10-12T09:00:00Z', ...fields };
  const k = Object.keys(c);
  db.prepare(`INSERT INTO destinataire (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...Object.values(c));
};
const SIGN_URL = 'https://parapheur.example/sign/';
// Document A: Hugo signer, Olivier co-signer, Claire reader.
page('jetoncosigneprinc001', 'Hugo Bernard — sécurité', 'securite', { lien_securite: `${SIGN_URL}principal0001`, pdf_securite: '/f/x/Devis-209901-11.pdf',
  email: 'hugo@example.com', enveloppe: 'envelope_principal001', fonction: 'Directeur administratif', acces_verifie: 1 });
page('jetoncosignesecond01', 'Olivier Petit — sécurité', 'securite', { lien: `${SIGN_URL}second000001`, pdf_securite: '/f/x/Devis-209901-11.pdf',
  email: 'olivier@example.com', enveloppe: 'envelope_second00001', fonction: 'Responsable des achats', page_signataire: 'jetoncosigneprinc001', cosigne: 1, acces_verifie: 1 });
page('jetoncosignelectri01', 'Claire Durand — sécurité', 'securite', { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com',
  page_signataire: 'jetoncosigneprinc001', enveloppe: 'envelope_principal001', acces_verifie: 1 });
// Document B: two signers, both decline.
page('jetonrefusprinc00001', 'Marc Dupont — BI', 'bi', { lien_bi: `${SIGN_URL}refusprinc001`, pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'marc@example.com', enveloppe: 'envelope_refusprinc1' });
page('jetonrefussecond0001', 'Paul Martin — BI', 'bi', { lien: `${SIGN_URL}refussecond01`, pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'paul@example.com',
  enveloppe: 'envelope_refussecond', page_signataire: 'jetonrefusprinc00001', cosigne: 1 });

const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const emails = [];
const documenso = new Map();
const signer = (email, token, signingStatus = 'NOT_SIGNED', x = {}) => ({ role: 'SIGNER', email, token, signingStatus, ...x });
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
documenso.set('envelope_principal001', { status: 'PENDING', recipients: [signer('hugo@example.com', 'principal0001')] });
documenso.set('envelope_second00001', { status: 'PENDING', recipients: [signer('olivier@example.com', 'second000001')] });
documenso.set('envelope_refusprinc1', { status: 'PENDING', recipients: [signer('marc@example.com', 'refusprinc001')] });
documenso.set('envelope_refussecond', { status: 'PENDING', recipients: [signer('paul@example.com', 'refussecond01')] });

const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) }, VERSION: 'abc1234',
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com', DOCUMENSO_SECRET: 'secret-webhook',
  DOCUMENSO_URL: 'https://parapheur.example/api/v2', DOCUMENSO_API: 'api_test',
  OCI_CLE: pem, OCI_REGION: 'eu-paris-1', OCI_TENANCY: 't', OCI_UTILISATEUR: 'u', OCI_EMPREINTE: 'e', OCI_COMPARTIMENT: 'c',
  EXPEDITEUR: 'maroquin@example.org', EXPEDITEUR_NOM: 'Camille Martin', REPONSE_A: 'issuer@example.org',
  URL_CONNEXION: 'https://maroquin.example.org/connexion', AVIS_A: 'issuer@example.org', AVIS_CLIENTS: 'oui',
};
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';
async function call(path, { method = 'GET', fields, content, requestHeaders = {}, cookie } = {}) {
  const pending = [];
  const headers = new Headers({ origin: ORIGIN, ...requestHeaders });
  if (cookie) headers.set('cookie', cookie);
  let body = content;
  if (fields) { body = new URLSearchParams(fields); headers.set('content-type', 'application/x-www-form-urlencoded'); }
  const r = await worker.fetch(new Request(ORIGIN + path, { method: method, headers, body, redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r;
}
const text = async (r) => (r.body ? await r.text() : '');
const webhook = (envelopeId) => call('/api/documenso', { method: 'POST', requestHeaders: { 'x-documenso-secret': 'secret-webhook' },
  content: JSON.stringify({ event: 'DOCUMENT_COMPLETED', payload: { envelopeId } }) });
const ckIssuer = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
const ckO = (await openSession('olivier@example.com', 'code', env)).split(';')[0];
const ckS = (await openSession('claire@example.com', 'code', env)).split(';')[0];
const F = ' ';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Pages: two signers, each with their link; the reader follows
a('2026-10-20T10:00:00Z');
let h = await text(await call('/o/jetoncosignesecond01', { cookie: ckO }));
check('second signataire : son lien, son nom dans le cadre', h.includes(`href="${SIGN_URL}second000001"`) && h.includes('Olivier Petit, Responsable des achats') && !h.includes(`${SIGN_URL}principal0001`));
check('second signataire : les deux noms, « une seule signature suffit »', h.includes(`Signataires${F}: Hugo Bernard`) && h.includes('Olivier Petit') && h.includes('Une seule signature suffit'), h.match(/Signataires[^<]*/)?.[0]);
check('second signataire : pas parmi les lecteurs', !/Lecteurs[^<]*<span class="lecteurs-noms">[^<]*Olivier/.test(h));
h = await text(await call('/o/jetoncosignelectri01', { cookie: ckS }));
check('lectrice : lecture seule, la signature revient à l’un ou l’autre', !h.includes('data-signer>') && h.includes('La signature revient à Hugo Bernard ou Olivier Petit.'));
h = await text(await call('/suivi', { cookie: ckIssuer }));
check('suivi : « second signataire », pas « lecteur »', h.includes('second signataire'));

// 2. Co-signer reminder: to their address, with their link
let r = await call('/suivi/jetoncosignesecond01/relancer', { method: 'POST', fields: { etape: 'envoyer' }, cookie: ckIssuer });
const reminder = emails.filter((x) => x.subject.startsWith('Rappel'));
check('relance : partie, à Olivier', r.status === 302 && reminder.length === 1 && reminder[0].recipients.to[0].email === 'olivier@example.com', `${r.status} ${reminder.length}`);
h = await text(await call('/suivi/jetoncosignesecond01', { cookie: ckIssuer }));
check('détail : « Second signataire », la trace de la relance', h.includes('<h2>Second signataire</h2>') && h.includes('Relancé le 20/10/2026'));

// 3. Olivier signs: the document is signed for everyone, by him
documenso.set('envelope_second00001', { status: 'COMPLETED', recipients: [signer('olivier@example.com', 'second000001', 'SIGNED', { signedAt: '2026-10-21T09:00:00Z' })] });
a('2026-10-21T09:05:00Z');
const before = emails.length;
r = await webhook('envelope_second00001');
const s = db.prepare('SELECT * FROM signature WHERE jeton = ?').get('jetoncosigneprinc001');
check('signature rangée sur le document, par Olivier', s?.statut === 'signe' && s.par === 'jetoncosignesecond01' && s.enveloppe === 'envelope_second00001', JSON.stringify(s));
const newOnes = emails.slice(before);
check('avis à l’émetteur : signé par Olivier', newOnes.some((x) => x.recipients.to[0].email === 'issuer@example.org' && x.bodyText.includes('Olivier Petit')), newOnes.map((x) => x.bodyText.slice(0, 80)).join(' | '));
check('remerciement : à Olivier', newOnes.some((x) => x.recipients.to[0].email === 'olivier@example.com'));
h = await text(await call('/o/jetoncosigneprinc001', { cookie: (await openSession('hugo@example.com', 'code', env)).split(';')[0] }));
check('page de Hugo : signé par Olivier, plus de lien', h.includes('par Olivier Petit') && !h.includes(`href="${SIGN_URL}principal0001"`));
check('page de Hugo, document signé : les deux noms, plus « une seule signature suffit »', h.includes(`Signataires${F}: Hugo Bernard`)
  && !h.includes('Une seule signature suffit'), h.match(/Signataires[^<]*(<br><span class="petit">[^<]*)?/)?.[0]);
// One signature too many, on the other envelope: ignored
documenso.set('envelope_principal001', { status: 'COMPLETED', recipients: [signer('hugo@example.com', 'principal0001', 'SIGNED')] });
await webhook('envelope_principal001');
check('seconde signature : le document reste signé par Olivier', db.prepare('SELECT par FROM signature WHERE jeton = ?').get('jetoncosigneprinc001').par === 'jetoncosignesecond01');

// 4. Document B: one refusal leaves it open, two refusals close it
documenso.set('envelope_refusprinc1', { status: 'REJECTED', recipients: [signer('marc@example.com', 'refusprinc001', 'REJECTED', { rejectionReason: 'Trop cher' })] });
await webhook('envelope_refusprinc1');
check('premier refus : document ouvert, refus sur la page', !db.prepare('SELECT 1 FROM signature WHERE jeton = ?').get('jetonrefusprinc00001')
  && Boolean(db.prepare('SELECT refuse_le FROM destinataire WHERE jeton = ?').get('jetonrefusprinc00001').refuse_le));
check('premier refus : avis à l’émetteur', emails.some((x) => x.recipients.to[0].email === 'issuer@example.org' && x.bodyText.includes('Marc Dupont') && x.bodyText.includes('Trop cher')));
h = await text(await call('/o/jetonrefussecond0001'));
check('premier refus : Paul peut encore signer', h.includes(`href="${SIGN_URL}refussecond01"`));
const rec = await reconcile(env, {}, new RealDate('2026-10-21T10:00:00Z'));
check('rapprochement : le refus déjà rangé ne se compte pas deux fois', rec === 0, String(rec));
documenso.set('envelope_refussecond', { status: 'REJECTED', recipients: [signer('paul@example.com', 'refussecond01', 'REJECTED')] });
await webhook('envelope_refussecond');
check('second refus : document refusé', db.prepare('SELECT statut FROM signature WHERE jeton = ?').get('jetonrefusprinc00001')?.statut === 'refuse');

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
