// Declining to sign (2026-10-19). Whole Worker, in-memory SQLite
// database with the real schema (node:sqlite), simulated OCI. The refusal happens in the Documenso panel; the webhook
// stores it, the page, the tracking page and the client area show it.
import './clock.mjs';
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession } from '../src/sign-in.js';
import { ISSUER } from './identity.mjs';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const query = (sql, args = []) => ({
  bind: (...a) => query(sql, a),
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
page('jetondevisrefus00001', 'Hugo Bernard — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/refustoken01', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com', acces_verifie: 1 });
page('jetondevislecteur001', 'Claire Durand — sécurité', 'securite',
  { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com', page_signataire: 'jetondevisrefus00001' });
page('jetondevissansmotif1', 'Marc Dupont — BI', 'bi',
  { lien_bi: 'https://parapheur.example/sign/sansmotif001', pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'marc@example.com' });
page('jetonaccordrefus0001', 'Paul Exemple — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/accordtoken1', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_accordrefus', email: 'paul@example.com', acces_verifie: 1 });

const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const emails = [];
let issuerSigned = false;
// Documenso consistent with its webhooks: the envelope the Worker reads back carries the state announced by the last webhook.
const documenso = new Map();
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const readBack = u.match(/^https:\/\/parapheur\.example\/api\/v2\/envelope\/(envelope_\w+)$/);
  if (readBack && documenso.has(readBack[1])) return new Response(JSON.stringify(documenso.get(readBack[1])));
  if (u.endsWith('/actions/submitEmail')) {
    emails.push(JSON.parse(new TextDecoder().decode(init.body)));
    return new Response(JSON.stringify({ messageId: `${emails.length}.essai@example.org`, envelopeId: 'E' }));
  }
  // Agreement: read on page display for the signed-in issuer, as long as the issuer has not signed.
  if (u === 'https://parapheur.example/api/v2/envelope/envelope_accordrefus') {
    return new Response(JSON.stringify({ status: 'PENDING', recipients: [
      { email: 'emetteur@example.com', role: 'SIGNER', signingOrder: 1, token: 'issuertoken01', signingStatus: issuerSigned ? 'SIGNED' : 'NOT_SIGNED' },
      { email: 'paul@example.com', role: 'SIGNER', signingOrder: 2, token: 'accordtoken1', signingStatus: 'NOT_SIGNED' }] }));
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
const worker = (await import('../src/worker.js')).default;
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
const webhook = (event, envelopeId, recipients) => {
  documenso.set(envelopeId, { id: envelopeId, status: { DOCUMENT_COMPLETED: 'COMPLETED', DOCUMENT_REJECTED: 'REJECTED' }[event] || 'PENDING',
    recipients: recipients.map((x) => ({ role: 'SIGNER', ...x })) });
  return call('/api/documenso', {
    method: 'POST', requestHeaders: { 'x-documenso-secret': 'secret-webhook' }, content: JSON.stringify({ event, payload: { envelopeId, recipients } }),
  });
};
const post = (route, content) => call(`/api/${route}`, { method: 'POST', requestHeaders: { origin: ORIGIN }, content: JSON.stringify(content), cookie: ckH });
const ckIssuer = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
const ckH = (await openSession('hugo@example.com', 'code', env)).split(';')[0];
const ckO = (await openSession('paul@example.com', 'code', env)).split(';')[0];
const N = ' ', F = ' ';
const status = (h) => (h.match(/<span class="etat">(.*?)<\/span>/) || [])[1] || '';
const clientFrame = (h) => h.slice(h.lastIndexOf('<div class="cadre-sig">'), h.indexOf('</div>', h.lastIndexOf('<div class="cadre-sig">')));

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Before the refusal: "Refuser la signature" (Decline to sign) under "Signer ici" (Sign here), for the signer only
let h = await read('/o/jetondevisrefus00001', { cookie: ckH });
check('signataire : « Signer ici » puis « Refuser la signature »', h.includes('>Signer ici</a>')
  && h.includes('<p class="refuser"><a href="https://parapheur.example/sign/refustoken01?reject=true" target="_blank" rel="noopener" data-mesure="refuser:securite" data-refuser>Refuser la signature</a></p>')
  && h.indexOf('>Signer ici</a>') < h.indexOf('data-refuser'));
check('signataire : état du refus prêt, caché', h.includes('<p class="refuse" id="etat-refus" hidden></p>'));
const hl = await read('/o/jetondevissansmotif1');
check('page par le lien seul : « Signer ici », mais pas de refus, que Documenso ferait sans son code', hl.includes('>Signer ici</a>') && !hl.includes('data-refuser'));
check('signataire : le panneau de signature est là', h.includes('<dialog id="signature"') && h.includes('data-src="https://parapheur.example/embed/sign/refustoken01"'));
check('signataire : « À signer », devis encore valable', h.includes('<span class="ct">À signer</span>') && h.includes('Devis valable jusqu’au'));
h = await read('/o/jetondevislecteur001');
check('lecteur : ni signature ni refus', !h.includes('data-refuser') && !h.includes('>Signer ici</a>') && h.includes('En attente de sa signature.'));
h = await read('/o/jetondevisrefus00001', { cookie: ckIssuer });
check('aperçu de l’émetteur : ni signature ni refus', h.includes('Aperçu de l’émetteur') && !h.includes('data-refuser') && !h.includes('<dialog id="signature"'));

// 2. Agreement: declining opens with the client's signature, after the issuer's; never for the issuer
h = await read('/o/jetonaccordrefus0001', { cookie: ckO });
check('accord avant la SFL : pas de refus pour le client', !h.includes('data-refuser') && h.includes('Signature ouverte après celle de la SFL.'));
h = await read('/o/jetonaccordrefus0001', { cookie: ckIssuer });
check('accord, émetteur : « Signer ici » pour la SFL, sans refus', h.includes('<dialog id="signature"') && h.includes('data-emetteur') && !h.includes('data-refuser'));
db.prepare("INSERT INTO signature_emetteur (enveloppe, a) VALUES ('envelope_accordrefus', '2026-10-13T08:00:00.000Z')").run();
issuerSigned = true;
h = await read('/o/jetonaccordrefus0001', { cookie: ckO });
check('accord après la SFL : « Refuser la signature »', h.includes('data-refuser>Refuser la signature</a>') && h.includes('data-refuse="Accord refusé le"'));

// 3. Measurements: opening the refusal and the refusal itself are measured like the signature, after consent
let r = await post('choix', { t: 'jetondevisrefus00001', choix: 'accord' });
r = await post('visite', { t: 'jetondevisrefus00001', v: 'visiterefus01' });
const click = async (c) => (await post('clic', { t: 'jetondevisrefus00001', v: 'visiterefus01', c })).status;
check('mesure : « refuser: » et « refuse: » admis', (await click('refuser:securite')) === 200 && (await click('refuse:securite')) === 200);
check('mesure : cible inconnue refusée', (await click('refusez:securite')) === 400 && (await click('refuser:inconnue')) === 400);

// 4. The refusal arrives from the Documenso webhook: stored, reason included, and the issuer notified once
let n = emails.length;
r = await webhook('DOCUMENT_REJECTED', 'envelope_refus001', [
  { email: 'hugo@example.com', token: 'refustoken01', signingStatus: 'REJECTED', signedAt: '2026-10-19T07:12:00Z', rejectionReason: 'Budget reporté' }]);
const row = db.prepare("SELECT statut, a, motif FROM signature WHERE jeton = 'jetondevisrefus00001'").get();
check('webhook : refus rangé avec son motif', r.status === 200 && row?.statut === 'refuse' && row.motif === 'Budget reporté' && row.a === '2026-10-19T07:12:00.000Z');
check('webhook : un avis à l’émetteur', emails.length === n + 1 && emails.at(-1).recipients.to[0].email === 'issuer@example.org'
  && emails.at(-1).bodyText.startsWith('Refusé par Hugo Bernard le 19/10/2026 à 9 h 12.'), `${emails.length - n}`);

// 5. After the refusal: nothing left to sign, the page says so
h = await read('/o/jetondevisrefus00001', { cookie: ckH });
check('signataire : ni « Signer ici », ni refus, ni panneau', !h.includes('>Signer ici</a>') && !h.includes('data-refuser') && !h.includes('<dialog id="signature"')
  && !h.includes('class="btn signer"'));
check('signataire : « Refusé » dans la barre', status(h) === 'Refusé', status(h));
check('signataire : bandeau et cadre', h.includes(`Devis refusé le 19/10/2026.`) && clientFrame(h).includes(`<p class="refuse">Refusé en ligne le 19/10/2026 à 9${N}h${N}12.</p>`));
check('signataire : notes et aide à la signature retirées', !h.includes('La signature se fait en ligne') && !h.includes('/aide/signature'));
check('signataire : PDF d’origine, jamais scellé', h.includes('href="/o/jetondevisrefus00001/devis.pdf"') && !h.includes('/espace/pdf/'));
h = await read('/o/jetondevislecteur001');
check('lecteur : le refus du signataire', status(h) === 'Refusé' && h.includes('Refusé en ligne le 19/10/2026') && !h.includes('Cette page vous est adressée pour lecture'));
h = await read('/o/jetondevisrefus00001', { cookie: ckIssuer });
check('aperçu de l’émetteur : le refus aussi', status(h) === 'Refusé' && h.includes('Refusé en ligne le 19/10/2026'));

// 6. Issuer's tracking page: the row, then the detail with the reason; never on the reader's measurements page
h = await read('/suivi', { cookie: ckIssuer });
check('suivi : « refusé », date et motif au survol', h.includes(`<span title="Refusé le 19/10 à 9${F}h${F}12 · Motif${F}: Budget reporté">refusé</span>`)
  || /title="Refusé le [^"]* · Motif : Budget reporté">refusé<\/span>/.test(h));
h = await read('/suivi/jetondevisrefus00001', { cookie: ckIssuer });
check('détail : bloc « Signature », refus et motif compris', h.includes('<h2>Signature</h2>') && h.includes(`<p>Refusé le 19/10/2026 à 9${N}h${N}12.</p>`) && h.includes(`<p>Motif${F}: Budget reporté</p>`));
check('détail : actions mesurées nommées, la fin vue par le navigateur à part', h.includes('Ouverture du refus') && h.includes('Refus terminé dans le panneau'));
h = await read('/suivi/jetondevislecteur001', { cookie: ckIssuer });
check('détail du lecteur : le refus du document', h.includes('<h2>Signature</h2>') && h.includes('Budget reporté'));
h = await read('/o/jetondevisrefus00001/lecture', { cookie: ckH });
check('mesures vues par le client : sans bloc « Signature » ni motif', !h.includes('<h2>Signature</h2>') && !h.includes('Budget reporté'));

// 7. Without a reason: Documenso sends an empty reason
await webhook('DOCUMENT_REJECTED', 'envelope_refus002', [
  { email: 'marc@example.com', token: 'sansmotif001', signingStatus: 'REJECTED', signedAt: '2026-10-19T08:00:00Z', rejectionReason: '' }]);
h = await read('/suivi/jetondevissansmotif1', { cookie: ckIssuer });
check('sans motif : rangé sans motif, dit tel quel', db.prepare("SELECT motif FROM signature WHERE jeton = 'jetondevissansmotif1'").get()?.motif === null
  && h.includes(`<p>Refusé le 19/10/2026 à 10${N}h${N}00, sans motif.</p>`) && !h.includes(`Motif${F}:`));

// 8. Agreement declined by the client, after the issuer's signature
await webhook('DOCUMENT_REJECTED', 'envelope_accordrefus', [
  { email: 'emetteur@example.com', token: 'issuertoken01', signingStatus: 'SIGNED', signedAt: '2026-10-13T08:00:00Z' },
  { email: 'paul@example.com', token: 'accordtoken1', signingStatus: 'REJECTED', signedAt: '2026-10-19T09:30:00Z', rejectionReason: 'Clause 4 à revoir' }]);
h = await read('/o/jetonaccordrefus0001', { cookie: ckO });
check('accord refusé : bandeau, SFL signée, client refusé', h.includes('Accord refusé le 19/10/2026.') && h.includes('Signé en ligne le 13/10/2026')
  && h.includes(`<p class="refuse">Refusé en ligne le 19/10/2026 à 11${N}h${N}30.</p>`) && status(h) === 'Refusé' && !h.includes('data-refuser'));

// 9. Client area: "refusé le" (declined on), link to the page, no more "Lire et signer" (Read and sign)
h = await read('/espace', { cookie: ckH });
check('espace : refusé le 19/10, le titre vers la page, plus de « Signer »', h.includes('refusé le') && h.includes('href="/o/jetondevisrefus00001">Cybersécurité\u00a0– Sauvegardes et reprise d’activité</a>') && !h.includes('>Signer</a>'));

// 10. Page script: declining offered in the panel, except for the issuer, and state stored while waiting for the webhook
const js = readFileSync(new URL('../public/ecrin.js', import.meta.url), 'utf8');
check('ecrin.js : refus offert au signataire, jamais à la SFL', js.includes('forIssuer ? THEME : { ...THEME, allowDocumentRejection: true }'));
check('ecrin.js : message « document-rejected » traité, sauf pour la SFL', js.includes("e.data.action === 'document-rejected' && !forIssuer"));
check('ecrin.js : fenêtre de refus ouverte par ?reject=true', js.includes('?reject=true&n=${Date.now()}#${fragment}'));

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
