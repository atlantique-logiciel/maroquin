// Acceptance of a quote noted by the issuer (2026-12-15, lot A): the acceptation table, the accepted state on the client's
// pages, reminders and retention; then the issuer's form on the tracking detail page, its withdrawal and the tracking
// state. Whole Worker, in-memory SQLite database with the real schema (node:sqlite), simulated OCI and Documenso. Sections 1
// to 7 write the acceptance straight into its table: one row on the signer's page, for the whole document. Section 8 goes
// through the issuer's routes. Section 9: Documenso after the acceptance, through the webhook and the 15-minute catch-up.
import './clock.mjs';
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession } from '../src/sign-in.js';
import { views } from '../src/views.js';
import { locale } from '../src/i18n.js';
import { remind, send } from '../src/notifications.js';
import { todayParis, firstIssue, canNote, parseNote } from '../src/acceptance.js';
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
// Documenso (§ 9): the envelope the Worker reads back, as the last webhook left it; every read noted, for the catch-up.
const documenso = new Map();
const reads = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.endsWith('/actions/submitEmail')) {
    emails.push(JSON.parse(new TextDecoder().decode(init.body)));
    return new Response(JSON.stringify({ messageId: `${emails.length}.essai@example.org`, envelopeId: 'E' }));
  }
  const envelope = u.match(/^https:\/\/parapheur\.example\/api\/v2\/envelope\/(envelope_\w+)$/);
  if (envelope) {
    reads.push(envelope[1]);
    return documenso.has(envelope[1]) ? new Response(JSON.stringify(documenso.get(envelope[1])))
      : new Response('{"message":"Envelope not found"}', { status: 404 });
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
const V = views(locale('fr', env));
const { default: worker, eraseExpiredRecords, reconcile } = await import('../src/worker.js');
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

// 8. Noted by the issuer from the tracking detail page: the form, its refusals, the record, then its withdrawal. Quote
// 209902-23 ("marge"), version 2, first issued on 2026-10-20: a signer, a reader and a co-signer. Around it: an
// agreement, a quote signed in Documenso, one declined in Documenso, and two for the length of the note.
const F = ' ', N = ' ';
const MARGE = 'jetonmargesignat0001', CRM = 'jetoncrmrefuse000001';
page(MARGE, 'Léa Martin — marge', 'marge', { lien: 'https://parapheur.example/sign/margetoken01', pdf: '/f/x/Devis-209902-23.pdf', email: 'lea@example.com',
  fonction: 'Directrice financière' });
page('jetonmargelecteur001', 'Yann Gris — marge', 'marge', { pdf: '/f/x/Devis-209902-23.pdf', email: 'yann@example.com', page_signataire: MARGE });
page('jetonmargecosign0001', 'Olivier Petit — marge', 'marge',
  { lien: 'https://parapheur.example/sign/margetoken02', pdf: '/f/x/Devis-209902-23.pdf', email: 'olivier@example.com', page_signataire: MARGE, cosigne: 1,
    fonction: 'Responsable des achats' });
page('jetonaccordnda000001', 'Paul Exemple — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/ndatoken0001', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', email: 'paul@example.com' });
page('jetoncloturesigne001', 'Marc Dupont — clôture', 'cloture', { pdf: '/f/x/Devis-209902-24.pdf', email: 'marc@example.com' });
page(CRM, 'Anne Morel — CRM', 'crm', { lien: 'https://parapheur.example/sign/crmtoken0001', pdf: '/f/x/Devis-209902-22.pdf', email: 'anne@example.com' });
page('jetonplanningnote001', 'Paul Martin — planning', 'planning', { pdf: '/f/x/Devis-209902-21.pdf', email: 'paul.martin@example.com' });
page('jetonbinote000000001', 'Lou Fabre — BI', 'bi', { pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'lou@example.com' });
const signature = db.prepare('INSERT INTO signature (jeton, statut, a, enveloppe, motif) VALUES (?, ?, ?, ?, ?)');
signature.run('jetoncloturesigne001', 'signe', '2026-10-21T08:00:00.000Z', 'envelope_cloture01', null);
signature.run(CRM, 'refuse', '2026-10-22T08:15:00.000Z', 'envelope_crm000001', 'Budget reporté');

const rowOf = (pageToken) => db.prepare('SELECT * FROM acceptation WHERE jeton = ?').get(pageToken) ?? null;
const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const where = (r) => String(r.headers.get('location'));
const issuerPost = (path, fields, { cookie = ckIssuer, origin = ORIGIN } = {}) =>
  call(path, { method: 'POST', cookie, requestHeaders: origin ? { origin } : {}, content: new URLSearchParams(fields) });
const noteOn = (pageToken, fields, options) => issuerPost(`/suivi/${pageToken}/acceptation`, fields, options);
const withdrawOn = (pageToken, fields, options) => issuerPost(`/suivi/${pageToken}/acceptation/retirer`, fields, options);
const YES = { a: '2026-10-24', origine: 'reunion' };
// The client's box of a quote: the last signature box of its page.
const clientBox = (h) => h.split('<div class="cadre-sig">').pop().split('</div>')[0];

// 8a. The form, on the signer's detail page only: the current version without a choice, the date between the first issue
// and today, today by default
const form = await read(`/suivi/${MARGE}`, { cookie: ckIssuer });
check('fiche : formulaire « Noter l’accord », version en cours, dates bornées', form.includes(`action="/suivi/${MARGE}/acceptation"`)
  && form.includes('version 2 du') && !form.includes('name="version"') && form.includes('max="2026-10-25"') && form.includes('min="2026-10-20"'));
check('fiche : l’origine à choisir, sans valeur par défaut', form.includes('<select id="a-origine" name="origine" required><option value="">Choisir l’origine</option><option value="reunion">'),
  form.match(/<select id="a-origine"[^>]*>(<option[^>]*>[^<]*<\/option>){2}/)?.[0]);
check('fiche : aujourd’hui par défaut, quatre origines, note facultative, effet annoncé', form.includes('value="2026-10-25"')
  && ['reunion', 'email', 'bon_de_commande', 'autre'].every((k) => form.includes(`<option value="${k}"`)) && form.includes('name="note"')
  && form.includes('>Noter l’accord</button>') && form.includes(`La page du client affichera «${F}Devis accepté${F}», sans e-mail à personne. Les relances s’arrêtent.`));
const cosignerBefore = await read('/o/jetonmargecosign0001');
check('second signataire, avant l’accord : son nom dans le cadre, « Une seule signature suffit. », témoin',
  clientBox(cosignerBefore).includes('<p>Olivier Petit, Responsable des achats</p>') && cosignerBefore.includes('Une seule signature suffit.'),
  clientBox(cosignerBefore));
const readerDetail = await read('/suivi/jetonmargelecteur001', { cookie: ckIssuer });
const cosignerDetail = await read('/suivi/jetonmargecosign0001', { cookie: ckIssuer });
check('fiche : ni le lecteur ni le second signataire n’ont le formulaire', !readerDetail.includes('/acceptation"') && !cosignerDetail.includes('/acceptation"')
  && readerDetail.includes('<h2>Signature</h2>') && cosignerDetail.includes('<h2>Signature</h2>'));

// 8b. Pages that cannot take an acceptance: refused with the cause "etat", nothing written for the page or its group
const n0 = count('acceptation');
const refusedWithState = async (pageToken) => where(await noteOn(pageToken, YES)) === `/suivi/${pageToken}?erreur=acceptation-etat`;
const states = [await refusedWithState('jetonaccordnda000001'), await refusedWithState('jetonmargelecteur001'), await refusedWithState('jetonmargecosign0001')];
const [nda, reader, cosigner] = ['jetonaccordnda000001', 'jetonmargelecteur001', 'jetonmargecosign0001'].map(rowOf);
check('noter : accord, page de lecteur, page de co-signataire refusés', [nda, reader, cosigner].every((x) => x === null) && states.every(Boolean)
  && !rowOf(MARGE) && count('acceptation') === n0, states.join(' '));
const signedForm = await read('/suivi/jetoncloturesigne001', { cookie: ckIssuer });
const signedState = await refusedWithState('jetoncloturesigne001');
const signedRow = rowOf('jetoncloturesigne001');
check('noter : devis signé dans Documenso, ni formulaire ni ligne', !signedForm.includes('/acceptation"') && !signedRow && signedState);

// 8c. Wrong input, on the signer's page: back to the detail page with the cause, nothing written
const tryNote = async (fields) => where(await noteOn(MARGE, fields));
const redirectFuture = await tryNote({ ...YES, a: '2026-10-26' });
const redirectBad = await tryNote({ ...YES, a: '2026-02-30' });
const unreadable = [];
for (const a of ['24/10/2026', '2026-10-24T09:00', '2026-13-01', '']) unreadable.push(await tryNote({ ...YES, a }));
unreadable.push(await tryNote({ origine: 'reunion' }));
const redirectOrigin = await tryNote({ ...YES, origine: 'salon' });
const noOrigin = await tryNote({ a: '2026-10-24' });
const emptyOrigin = await tryNote({ ...YES, origine: '' }); // the first option, "Choisir l’origine", has no value
const redirectOld = await tryNote({ ...YES, a: '2021-10-24' });
const eve = await tryNote({ ...YES, a: '2026-10-19' });
check('noter : date future refusée', redirectFuture.endsWith('erreur=acceptation-date'), redirectFuture);
check('noter : date illisible refusée', redirectBad.endsWith('erreur=acceptation-date') && unreadable.every((x) => x.endsWith('erreur=acceptation-date')),
  [redirectBad, ...unreadable].join(' '));
check('noter : origine inconnue, absente ou vide refusée', redirectOrigin.endsWith('erreur=acceptation-origine') && noOrigin.endsWith('erreur=acceptation-origine')
  && emptyOrigin.endsWith('erreur=acceptation-origine'), `${redirectOrigin} ${noOrigin} ${emptyOrigin}`);
check('noter : date avant la première émission refusée', redirectOld.endsWith('erreur=acceptation-date') && eve.endsWith('erreur=acceptation-date'), redirectOld);
check('noter : rien d’écrit après une saisie fausse', !rowOf(MARGE) && count('acceptation') === n0);
const datePage = await read(`/suivi/${MARGE}?erreur=acceptation-date`, { cookie: ckIssuer });
const dateEnglish = await read(`/suivi/${MARGE}?erreur=acceptation-date`, { cookie: ckIssuer, requestHeaders: { 'accept-language': 'en' } });
const statePage = await read(`/suivi/${MARGE}?erreur=acceptation-etat`, { cookie: ckIssuer });
check('fiche : la cause du refus en tête', datePage.includes('<p class="refus" role="alert">Date du oui illisible, dans le futur, ou avant la première émission du devis.</p>')
  && dateEnglish.includes('<p class="refus" role="alert">Date of acceptance unreadable, in the future, or before the quote was first issued.</p>')
  && dateEnglish.includes('<option value="">Choose the origin</option><option value="reunion">')
  && statePage.includes(`<p class="refus" role="alert">Accord impossible sur cette page${F}: déjà signé ou accepté, ou ce n’est pas la page du signataire d’un devis.</p>`));
// Only the texts' own keys name a cause (Object.hasOwn): an inherited name, such as constructor, shows no error.
const inherited = [];
for (const cause of ['constructor', 'acceptation-constructor', '__proto__', 'acceptation-toString']) {
  const r = await call(`/suivi/${MARGE}?erreur=${cause}`, { cookie: ckIssuer });
  inherited.push(`${r.status}${(await text(r)).includes('<p class="refus"') ? ' avec erreur' : ''}`);
}
check('fiche : ?erreur=constructor et autres noms hérités, aucun texte d’erreur', inherited.every((x) => x === '200'), inherited.join(' '));

// 8d. The issuer's session through Google, from the site: anything else is refused
const crossSite = await noteOn(MARGE, YES, { origin: 'https://autre.example' });
const crossRow = rowOf(MARGE);
check('noter : autre origine refusée', crossSite.status === 403 && !crossRow, `${crossSite.status}`);
const clientPost = await noteOn(MARGE, YES, { cookie: ckH });
const anonymous = await noteOn(MARGE, YES, { cookie: null });
const clientRow = rowOf(MARGE);
check('noter : session de client refusée', clientPost.status === 403 && anonymous.status === 403 && !clientRow, `${clientPost.status} ${anonymous.status}`);

// 8e. The record: the current version, no email, the client's pages and the co-signer's accepted; one per document
const before = emails.length, notices = count('avis');
const recorded = await noteOn(MARGE, { ...YES, note: '' });
const noted = rowOf(MARGE);
const clientPage = await read(`/o/${MARGE}`);
check('noter : accord enregistré, page acceptée, aucun e-mail', recorded.status === 302 && where(recorded) === `/suivi/${MARGE}`
  && noted?.a === '2026-10-24' && noted.origine === 'reunion' && noted.version === 2 && noted.moyen === 'note' && noted.note === null
  && clientPage.includes('Accord du 24/10/2026.') && emails.length === before && count('avis') === notices, JSON.stringify(noted));
const cosignerPage = await read('/o/jetonmargecosign0001');
check('second signataire : l’accord noté sur la page du signataire, plus rien à signer', cosignerPage.includes('Accord du 24/10/2026.')
  && !cosignerPage.includes('Signer ici') && status(cosignerPage) === 'Accepté', status(cosignerPage));
const readerPage = await read('/o/jetonmargelecteur001');
check('cadre du client, devis accepté : la signataire et sa fonction sur chaque page, jamais le second signataire',
  [clientPage, cosignerPage, readerPage].every((h) => clientBox(h).includes('<p>Léa Martin, Directrice financière</p>')
    && clientBox(h).includes('Accord du 24/10/2026.') && !clientBox(h).includes('Olivier')), clientBox(cosignerPage));
check('devis accepté : plus de « Une seule signature suffit »', [clientPage, cosignerPage].every((h) => !h.includes('Une seule signature suffit'))
  && cosignerPage.includes('Olivier Petit, Responsable des achats (vous)'), cosignerPage.match(/Signataires[^<]*/)?.[0]);
const again = await tryNote({ a: '2026-10-25', origine: 'email' });
check('noter : un seul accord par document, le premier gardé', again.endsWith('erreur=acceptation-etat') && rowOf(MARGE)?.a === '2026-10-24'
  && rowOf(MARGE)?.origine === 'reunion', again);
const detail = await read(`/suivi/${MARGE}`, { cookie: ckIssuer });
check('fiche : accord noté, origine, version, bouton de retrait, plus de formulaire', detail.includes('<h2>Accord</h2>')
  && detail.includes(`Accord du 24/10/2026, noté par vous${F}: réunion.`) && detail.includes('version 2 du 24/11/2026')
  && detail.includes(`action="/suivi/${MARGE}/acceptation/retirer"`) && !detail.includes(`action="/suivi/${MARGE}/acceptation"`));
const readerAfter = await read('/suivi/jetonmargelecteur001', { cookie: ckIssuer });
check('fiche du lecteur : l’accord en lecture, sans retrait', readerAfter.includes(`Accord du 24/10/2026, noté par vous${F}: réunion.`)
  && !readerAfter.includes('/acceptation/retirer"'));
const english = await read(`/suivi/${MARGE}`, { cookie: ckIssuer, requestHeaders: { 'accept-language': 'en' } });
check('fiche en anglais : l’accord noté', english.includes('<h2>Acceptance</h2>') && english.includes('Accepted on 24/10/2026, recorded by you: meeting.'));

// 8f. The note: control characters and doubled spaces out, 200 characters at most, cut by character. Both bounds of the
// date are included: 209902-21 noted on its first issue day, 209901-12 today.
const long = `Bon de commande <b>4521</b>,\n\tsigné   le 21/10. ${'x'.repeat(250)}`;
await noteOn('jetonplanningnote001', { a: '2026-10-05', origine: 'bon_de_commande', note: long });
const longRow = rowOf('jetonplanningnote001');
check('noter : note coupée à 200 caractères', longRow?.note?.length === 200 && longRow.note.startsWith('Bon de commande <b>4521</b>, signé le 21/10. xx'),
  longRow?.note?.slice(0, 60));
const planningDetail = await read('/suivi/jetonplanningnote001', { cookie: ckIssuer });
check('fiche : la note échappée, l’origine en clair', planningDetail.includes('Bon de commande &lt;b&gt;4521&lt;/b&gt;, signé le 21/10.')
  && !planningDetail.includes('<b>4521') && planningDetail.includes(`noté par vous${F}: bon de commande.`));
await noteOn('jetonbinote000000001', { a: '2026-10-25', origine: 'autre', note: '😀'.repeat(250) });
const emoji = rowOf('jetonbinote000000001')?.note || '';
check('noter : note coupée par caractère, jamais au milieu d’un emoji', emoji === '😀'.repeat(200), `${Array.from(emoji).length}`);
check('noter : bornes comprises, le jour de la première émission et aujourd’hui', longRow?.a === '2026-10-05'
  && rowOf('jetonbinote000000001')?.a === '2026-10-25', `${longRow?.a} ${rowOf('jetonbinote000000001')?.a}`);
// The rules themselves: today in Paris, not in UTC, and the first issue of a reissued quote, not its later issue date.
check('aujourd’hui : heure de Paris, pas UTC', todayParis(new Date('2026-10-25T23:30:00Z')) === '2026-10-26'
  && todayParis(new Date('2026-12-31T23:30:00Z')) === '2027-01-01' && todayParis(new Date('2026-10-25T21:30:00Z')) === '2026-10-25');
check('première émission : la première version avant la date d’émission', firstIssue({ emis: '24/11/2026', versions: [{ version: 1, emis: '20/10/2026' }] }) === '2026-10-20'
  && firstIssue({ emis: '20/10/2026' }) === '2026-10-20' && firstIssue({}) === null);
// Without its today, parseNote takes today in Paris: the date of the yes keeps its upper bound (2026-10-25 here).
const issued = { numero: '209999-1', emis: '20/10/2026' };
check('date du oui sans « today » : aujourd’hui à Paris, demain refusé', parseNote({ a: '2026-10-26', origine: 'reunion' }, issued).erreur === 'date'
  && parseNote({ a: '2026-10-25', origine: 'reunion' }, issued).a === '2026-10-25', JSON.stringify(parseNote({ a: '2026-10-26', origine: 'reunion' }, issued)));
// No form on a quote whose first issue is unreadable in the catalog: no date of the yes could pass.
check('page qui prend un accord : première émission lisible exigée', canNote({ jeton: MARGE }, issued)
  && !canNote({ jeton: MARGE }, { ...issued, emis: '2026-10-20' }) && !canNote({ jeton: MARGE }, { ...issued, emis: '' })
  && !canNote({ jeton: MARGE }, { ...issued, versions: [{ version: 1, emis: 'octobre 2026' }] }));

// 8g. A quote declined in Documenso: the acceptance is noted over the refusal, then withdrawn, after a confirmation page,
// and the refusal comes back
const refusedForm = await read(`/suivi/${CRM}`, { cookie: ckIssuer });
await noteOn(CRM, { a: '2026-10-23', origine: 'email' });
const refusedRow = rowOf(CRM);
const refusedPage = await read(`/o/${CRM}`);
check('noter : devis refusé, accord enregistré par la route', refusedForm.includes(`action="/suivi/${CRM}/acceptation"`) && refusedRow?.moyen === 'note'
  && refusedPage.includes('Accord du 23/10/2026.') && !refusedPage.includes('Devis refusé le 22/10/2026.'));
let tracking = await read('/suivi', { cookie: ckIssuer });
const trackingRow = (pageToken) => tracking.split('<tr').find((x) => x.includes(`href="/suivi/${pageToken}"`)) || '';
check('suivi : l’accord passe avant le refus', trackingRow(CRM).includes('data-etat="accepte"') && trackingRow(CRM).includes('<span class="sous motif">e-mail</span>')
  && !trackingRow(CRM).includes('>refusé<'));
const confirm = await withdrawOn(CRM, {});
const confirmBody = await text(confirm);
check('retirer : confirmation d’abord', confirm.status === 200 && confirmBody.includes('Retirer l’accord noté') && confirmBody.includes('name="etape" value="retirer"')
  && confirmBody.includes(`href="/suivi/${CRM}">Annuler</a>`) && confirmBody.includes('Accord du 23/10/2026.') && Boolean(rowOf(CRM)), `${confirm.status}`);
const readerWithdraw = await issuerPost('/suivi/jetonmargelecteur001/retirer', {});
check('retirer : même en-tête CSP que le retrait d’un lecteur', readerWithdraw.status === 200
  && confirm.headers.get('content-security-policy') === readerWithdraw.headers.get('content-security-policy')
  && /form-action 'self'/.test(confirm.headers.get('content-security-policy') || ''));
const wCross = await withdrawOn(MARGE, { etape: 'retirer' }, { origin: 'https://autre.example' });
const wClient = await withdrawOn(MARGE, { etape: 'retirer' }, { cookie: ckH });
const wReader = await withdrawOn('jetonmargelecteur001', { etape: 'retirer' });
check('retirer : autre origine, session de client, page de lecteur refusées', wCross.status === 403 && wClient.status === 403 && wReader.status === 404
  && Boolean(rowOf(MARGE)), `${wCross.status} ${wClient.status} ${wReader.status}`);
const wCosigner = await withdrawOn('jetonmargecosign0001', { etape: 'retirer' });
check('retirer : page du second signataire, 404, l’accord gardé', wCosigner.status === 404 && Boolean(rowOf(MARGE)), `${wCosigner.status}`);
const done = await withdrawOn(CRM, { etape: 'retirer' });
const afterRow = rowOf(CRM);
const pageAfter = await read(`/o/${CRM}`);
check('retirer : état d’avant, refus compris', done.status === 302 && where(done) === `/suivi/${CRM}` && !afterRow
  && pageAfter.includes('Devis refusé le 22/10/2026.') && pageAfter.includes(`Refusé en ligne le 22/10/2026 à 10${N}h${N}15.`));
const n1 = count('acceptation');
const twice = await withdrawOn(CRM, { etape: 'retirer' });
const crmDetail = await read(`/suivi/${CRM}`, { cookie: ckIssuer });
check('retirer : sans accord noté, retour à la fiche, le formulaire de nouveau', twice.status === 302 && where(twice) === `/suivi/${CRM}`
  && count('acceptation') === n1 && crmDetail.includes(`action="/suivi/${CRM}/acceptation"`));

// 8h. Tracking page: the accepted row, its origin below the check mark, the filter chip; the whole group accepted
tracking = await read('/suivi', { cookie: ckIssuer });
check('suivi : ligne acceptée, origine, puce', trackingRow(MARGE).includes('data-etat="accepte"') && trackingRow(MARGE).includes('aria-label="Accepté le 24/10"')
  && trackingRow(MARGE).includes('<span class="sous motif">réunion</span>') && tracking.includes('data-etat="accepte" aria-pressed="false">Acceptés'));
check('suivi : lecteur et second signataire, même état', trackingRow('jetonmargelecteur001').includes('data-etat="accepte"')
  && trackingRow('jetonmargecosign0001').includes('data-etat="accepte"'));
check('suivi : fiche de mesure, accepté le …', trackingRow('jetondevisaccord0001').includes('<dt>Signature</dt><dd>accepté le 20/10</dd>'));
check('suivi : accord retiré, le refus revient', trackingRow(CRM).includes('data-etat="refuse"') && trackingRow(CRM).includes('Budget reporté'));
const late = new Date('2026-12-20T12:00:00Z'); // after 08/12/2026, the end of validity of 209902-23
const lateRow = { jeton: MARGE, nom: 'Léa Martin — marge', offre: 'marge', email: 'lea@example.com', cree_le: CREATED, ouvertures: 0 };
check('suivi : échu sans accord, témoin', V.renderTracking([lateRow], { now: late }).includes('data-etat="echu"'));
check('suivi : échu puis accepté, accepté', V.renderTracking([{ ...lateRow, acceptation_a: '2026-10-24', acceptation_origine: 'reunion' }], { now: late })
  .includes('data-etat="accepte"'));

// 8i. Detail page after the end of validity: with an acceptance, the Signature block no longer says "échu" (expired)
const measured = { visites: [], sections: [], clics: [], accord: null, offre: 'marge', signature: null, lectureSeule: false, signataire: true,
  acceptation: { a: '2026-10-24', moyen: 'note', origine: 'reunion', note: null, version: 2, enregistre_le: '2026-10-25T08:00:00.000Z' } };
const lateDetail = (m) => V.renderMeasurements(m, { reader: false, pageToken: MARGE, name: 'Léa Martin — marge', now: late });
check('fiche échue sans accord : « Échu le … », témoin', lateDetail({ ...measured, acceptation: null }).includes('Échu le 08/12/2026, sans signature.'));
check('fiche échue puis acceptée : le bloc « Signature » ne dit plus « échu »', !lateDetail(measured).includes('Échu le')
  && lateDetail(measured).includes(`Accord du 24/10/2026, noté par vous${F}: réunion.`));

// 8j. Stylesheet: the origin's select drawn like the inputs of a form, the fields of the acceptance form spaced like those
// of the addition of a reader
const css = readFileSync(new URL('../public/ecrin.css', import.meta.url), 'utf8');
check('feuille de style : le choix de l’origine comme les champs, les champs de l’accord espacés', css.includes('.formulaire input, .formulaire select {')
  && css.includes('.formulaire input:focus, .formulaire select:focus {') && css.includes('.formulaire.noter-accord label { margin-top: .7rem; }'));

// 9. An acceptance freezes the state: a signature or a refusal that Documenso reports after it is ignored, logged, without
// a notification, and the 15-minute catch-up no longer rereads the envelopes of an accepted quote. 209901-11, accepted on
// 2026-10-20 (§ 2), signs in Documenso; on 209902-23, accepted on 2026-10-24 (§ 8e), the co-signer then the signer
// decline; 209903-32, accepted with a single signer, declines. Documenso consistent with its webhooks, as in
// tests/refusal.test.mjs: the Worker reads the envelope back.
const webhook = async (event, envelopeId, recipients) => {
  documenso.set(envelopeId, { id: envelopeId, status: { DOCUMENT_COMPLETED: 'COMPLETED', DOCUMENT_REJECTED: 'REJECTED' }[event] || 'PENDING',
    recipients: recipients.map((x) => ({ role: 'SIGNER', ...x })) });
  const r = await call('/api/documenso', { method: 'POST', requestHeaders: { 'x-documenso-secret': 'secret-webhook' },
    content: JSON.stringify({ event, payload: { envelopeId } }) });
  return { status: r.status, ...(await r.json()) };
};
const SINGLE = 'jetonregistreseul001';
page(SINGLE, 'Nina Roux — registre', 'registre', { lien: 'https://parapheur.example/sign/registreseul1', pdf: '/f/x/Devis-209903-32.pdf', email: 'nina@example.com' });
accept(SINGLE, '2026-10-21');
const logged = [];
const consoleError = console.error;
console.error = (...a) => { logged.push(a.join(' ')); };
const avisBefore = count('avis'), emailsBefore = emails.length;

// 9a. A signature after the acceptance: nothing stored, nothing sent, the page still accepted
const hook = await webhook('DOCUMENT_COMPLETED', 'envelope_accordoui0001',
  [{ email: 'hugo@example.com', token: 'accordtok0001', signingStatus: 'SIGNED', signedAt: '2026-10-25T07:30:00Z' }]);
const sigRow = db.prepare('SELECT * FROM signature WHERE jeton = ?').get('jetondevisaccord0001');
const avisSigne = db.prepare("SELECT cle FROM avis WHERE fil = ? AND type IN ('signe', 'confirme')").get('jetondevisaccord0001');
const acceptedPage = await read('/o/jetondevisaccord0001', { cookie: ckH });
check('Documenso après l’accord : signature ignorée', hook.maj === 0 && !sigRow && !avisSigne && acceptedPage.includes('Accord du'), JSON.stringify(hook));

// 9b. Refusals after the acceptance: the co-signer's, then the signer's, which would close the document; a single signer's
const hookRefus = await webhook('DOCUMENT_REJECTED', 'envelope_margenon0002',
  [{ email: 'olivier@example.com', token: 'margetoken02', signingStatus: 'REJECTED', signedAt: '2026-10-25T07:40:00Z', rejectionReason: 'Budget reporté' }]);
const refusRow = db.prepare('SELECT * FROM signature WHERE jeton = ?').get(MARGE);
const refuseLe = db.prepare('SELECT refuse_le FROM destinataire WHERE jeton = ?').get('jetonmargecosign0001').refuse_le;
check('Documenso après l’accord : refus ignoré', hookRefus.maj === 0 && !refusRow && !refuseLe, JSON.stringify(hookRefus));
const hookSigner = await webhook('DOCUMENT_REJECTED', 'envelope_margenon0001',
  [{ email: 'lea@example.com', token: 'margetoken01', signingStatus: 'REJECTED', signedAt: '2026-10-25T07:45:00Z' }]);
const hookAlone = await webhook('DOCUMENT_REJECTED', 'envelope_registrenon01',
  [{ email: 'nina@example.com', token: 'registreseul1', signingStatus: 'REJECTED', signedAt: '2026-10-25T07:50:00Z' }]);
const refusals = db.prepare('SELECT COUNT(*) AS n FROM destinataire WHERE COALESCE(page_signataire, jeton) IN (?, ?) AND refuse_le IS NOT NULL').get(MARGE, SINGLE).n;
const rows = db.prepare('SELECT COUNT(*) AS n FROM signature WHERE jeton IN (?, ?)').get(MARGE, SINGLE).n;
const frozenPages = [await read(`/o/${MARGE}`), await read('/o/jetonmargecosign0001'), await read(`/o/${SINGLE}`)];
check('Documenso après l’accord : refus du signataire et d’un signataire seul, ignorés aussi', hookSigner.maj === 0 && hookAlone.maj === 0
  && refusals === 0 && rows === 0 && frozenPages.every((h) => h.includes('Accord du') && status(h) === 'Accepté'),
  `${JSON.stringify(hookSigner)} ${JSON.stringify(hookAlone)} ${refusals} ${rows}`);
check('Documenso après l’accord : aucun avis, aucun e-mail', count('avis') === avisBefore && emails.length === emailsBefore,
  `${count('avis') - avisBefore} ${emails.length - emailsBefore}`);
console.error = consoleError;
check('Documenso après l’accord : une ligne de log par événement, statut, enveloppe, date de l’accord', JSON.stringify(logged) === JSON.stringify([
  'signe sur envelope_accordoui0001 ignoré : devis accepté le 2026-10-20',
  'refuse sur envelope_margenon0002 ignoré : devis accepté le 2026-10-24',
  'refuse sur envelope_margenon0001 ignoré : devis accepté le 2026-10-24',
  'refuse sur envelope_registrenon01 ignoré : devis accepté le 2026-10-21']), logged.join(' | '));

// 9c. The catch-up: never the envelopes of an accepted quote, the signer's or the co-signer's, even signed in Documenso
// after the acceptance; a pending quote's, as before. The acceptance withdrawn, Documenso's signature comes in.
const RATTRAP = 'jetondevisrattrap001';
page(RATTRAP, 'Rémi Blanc — devis', 'devis', { lien: 'https://parapheur.example/sign/rattrapsig01', pdf: '/f/x/Devis-209902-26.pdf',
  email: 'remi@example.com', enveloppe: 'envelope_rattrapsig01' });
page('jetondevisrattrap002', 'Sara Lefèvre — devis', 'devis', { lien: 'https://parapheur.example/sign/rattrapcos01', pdf: '/f/x/Devis-209902-26.pdf',
  email: 'sara@example.com', enveloppe: 'envelope_rattrapcos01', page_signataire: RATTRAP, cosigne: 1 });
page('jetonagendaattente01', 'Marc Dupont — agenda', 'lienagenda', { lien: 'https://parapheur.example/sign/agendatente1', pdf: '/f/x/Devis-209903-33.pdf',
  email: 'marc.dupont@example.com', enveloppe: 'envelope_agendatente01' });
accept(RATTRAP, '2026-10-22', { version: 2 });
const signerOf = (email, token, signingStatus, x = {}) => ({ role: 'SIGNER', email, token, signingStatus, ...x });
documenso.set('envelope_rattrapsig01', { id: 'envelope_rattrapsig01', status: 'COMPLETED',
  recipients: [signerOf('remi@example.com', 'rattrapsig01', 'SIGNED', { signedAt: '2026-10-25T07:00:00Z' })] });
documenso.set('envelope_rattrapcos01', { id: 'envelope_rattrapcos01', status: 'PENDING', recipients: [signerOf('sara@example.com', 'rattrapcos01', 'NOT_SIGNED')] });
documenso.set('envelope_agendatente01', { id: 'envelope_agendatente01', status: 'PENDING',
  recipients: [signerOf('marc.dupont@example.com', 'agendatente1', 'NOT_SIGNED')] });
const catchUp = async () => {
  reads.length = 0;
  const pending = [];
  await reconcile(env, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
};
await catchUp();
const envelopeReads = reads.filter((x) => x === 'envelope_rattrapsig01' || x === 'envelope_rattrapcos01').length;
check('rattrapage : enveloppe d’un devis accepté jamais relue', envelopeReads === 0, reads.join(', '));
check('rattrapage : enveloppe d’un devis en attente relue, témoin', reads.filter((x) => x === 'envelope_agendatente01').length === 1, reads.join(', '));
await withdrawOn(RATTRAP, { etape: 'retirer' });
await catchUp();
const caught = db.prepare('SELECT statut, enveloppe FROM signature WHERE jeton = ?').get(RATTRAP);
check('rattrapage : accord retiré, la signature de Documenso rangée', !rowOf(RATTRAP) && caught?.statut === 'signe' && caught.enveloppe === 'envelope_rattrapsig01',
  JSON.stringify(caught));

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
