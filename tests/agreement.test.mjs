// Second client and second document type: the confidentiality agreement of Atelier Exemple (docs/2026-10-01-agreement.md).
// Whole Worker, in-memory SQLite database with the real schema (node:sqlite), simulated Documenso. Exemple's quotes must not change.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession, returnFor } from '../src/sign-in.js';
import { OFFERS, isExpired } from '../src/content.js';
import { ISSUER } from './identity.mjs';
import { emails } from '../src/texts.js';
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
db.prepare(`INSERT INTO destinataire (jeton, nom, offre, lien_securite, pdf_securite, cree_le, email)
  VALUES ('jetonexemple00000001', 'Hugo — sécurité', 'securite', 'https://parapheur.example/sign/exempletoken1', '/f/x/Devis-209901-11.pdf', ?, 'hugo@example.com')`).run(CREATED);
db.prepare(`INSERT INTO destinataire (jeton, nom, offre, lien, pdf, enveloppe, cree_le, dernier_contact, email, fonction, acces_verifie)
  VALUES ('jetonaccordpaul0001', 'Paul Exemple — confidentialité', 'confidentialite', 'https://parapheur.example/sign/paultoken01',
          '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', 'envelope_accordpaul', ?, ?, 'paul@example.com', 'porteur de projet', 1)`).run(CREATED, CREATED);
db.prepare(`INSERT INTO destinataire (jeton, nom, offre, lien, pdf, enveloppe, cree_le, dernier_contact, email, fonction, acces_verifie)
  VALUES ('jetonaccordessai0001', 'Porteur (essai) — confidentialité', 'confidentialite', 'https://parapheur.example/sign/essaitoken01',
          '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', 'envelope_accordessai', ?, ?, 'essai@example.com', 'porteur de projet', 1)`).run(CREATED, CREATED);
db.prepare(`INSERT INTO destinataire (jeton, nom, offre, pdf, cree_le, email, page_signataire, acces_verifie)
  VALUES ('jetonaccordlecteur01', 'Associé — confidentialité', 'confidentialite', '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', ?, 'associe@example.com', 'jetonaccordpaul0001', 1)`).run(CREATED);

const calls = [];
// Paul's envelope as Documenso sees it: the issuer at order 1, Paul at order 2. Each step of the test sets its state.
const signers = (issuer, paul) => [
  { email: 'emetteur@example.com', role: 'SIGNER', signingOrder: 1, token: 'issuertoken01', ...issuer },
  { email: 'paul@example.com', role: 'SIGNER', signingOrder: 2, token: 'paultoken01', ...paul },
];
let paulEnvelope = { status: 'PENDING', recipients: signers({ signingStatus: 'NOT_SIGNED' }, { signingStatus: 'NOT_SIGNED' }) };
let documensoDown = false;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  calls.push(u);
  if (u === 'https://parapheur.example/api/v2/envelope/envelope_accordpaul') {
    if (init.headers?.authorization !== 'api_test') return new Response('{}', { status: 401 });
    if (documensoDown) return new Response('panne', { status: 502 });
    return new Response(JSON.stringify({ ...paulEnvelope, envelopeItems: [{ id: 'envelope_item_accord', order: 1 }] }));
  }
  if (u === 'https://parapheur.example/api/v2/envelope/envelope_accordessai') {
    return new Response(JSON.stringify({ status: 'PENDING', recipients: [
      { email: 'EMETTEUR@example.com', role: 'SIGNER', signingOrder: 1, signingStatus: 'NOT_SIGNED', token: 'issuertest001' },
      { email: 'essai@example.com', role: 'SIGNER', signingOrder: 2, signingStatus: 'NOT_SIGNED', token: 'essaitoken01' }] }));
  }
  const m = u.match(/\/envelope\/item\/(envelope_item_\w+)\/download\?version=signed$/);
  if (m) return new Response(`%PDF-1.7 ${m[1]}`, { status: 200, headers: { 'content-type': 'application/pdf' } });
  throw new Error(`appel inattendu : ${u}`);
};

DOCS.piece = (key) => (/\.(pdf|png)$/.test(key) ? `actif /${key}` : null);
const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async (req) => (/\.(css|js|pdf|png|svg|woff2)$/.test(new URL(req.url).pathname) ? new Response(`actif ${new URL(req.url).pathname}`) : new Response('', { status: 404 })) },
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com', DOCUMENSO_SECRET: 'secret-webhook',
  DOCUMENSO_URL: 'https://parapheur.example/api/v2', DOCUMENSO_API: 'api_test',
};
const E = emails(locale('fr', env), 'https://maroquin.example.org');
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';

async function call(path, { method = 'GET', content, cookie, requestHeaders = {} } = {}) {
  const pending = [];
  const headers = new Headers(requestHeaders);
  if (cookie) headers.set('cookie', cookie);
  const r = await worker.fetch(new Request(ORIGIN + path, { method: method, headers, body: content, redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  return r;
}
const text = async (r) => (r.body ? await r.text() : '');
const session = async (email, signInMethod = 'code') => (await openSession(email, signInMethod, env)).split(';')[0];
// Documenso consistent with its webhooks: the envelope the Worker reads back carries the announced state.
const webhook = (event, recipients) => {
  paulEnvelope = { status: event === 'DOCUMENT_COMPLETED' ? 'COMPLETED' : 'PENDING', recipients: recipients.map((x, i) => ({ role: 'SIGNER', signingOrder: i + 1, ...x })) };
  return call('/api/documenso', {
    method: 'POST', requestHeaders: { 'x-documenso-secret': 'secret-webhook' },
    content: JSON.stringify({ event, payload: { envelopeId: 'envelope_accordpaul', recipients } }),
  });
};

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };
const ckPaul = await session('paul@example.com');
const ckHugo = await session('hugo@example.com');
const ckIssuer = await session('emetteur@example.com', 'google');

// 1. Model
const A = OFFERS.confidentialite;
check('modèle : l’accord est une offre de type accord, avec son client', A?.type === 'accord' && A.client?.nom === 'Atelier Exemple' && A.ref === 'NDA-ATELIER-EXEMPLE');
check('modèle : les devis de Exemple restent des devis, chez le Groupe Exemple', OFFERS.securite.client?.nom === 'Groupe Exemple' && (OFFERS.securite.type || 'devis') === 'devis');
check('retour après connexion : la page de l’accord et ses pièces', returnFor('client', '/o/jetonaccordpaul0001/accord.pdf') === '/o/jetonaccordpaul0001/accord.pdf'
  && returnFor('client', '/document/NDA-ATELIER-EXEMPLE') === '/document/NDA-ATELIER-EXEMPLE' && returnFor('client', '/document/D-209901-11') === '/document/D-209901-11');
check('invitation : objet et texte de l’accord, sans « devis »', E.documentSubject(A) === 'Accord de confidentialité — Atelier Exemple'
  && !/devis/i.test(E.invitation.text('Paul Exemple', A, 'https://x/', true)) && !/devis/i.test(E.invitation.html('Paul Exemple', A, 'https://x/', true)));

// 2. Sign-in required
let r = await call('/o/jetonaccordpaul0001');
check('accord : connexion exigée', r.status === 302 && r.headers.get('location') === '/connexion?retour=%2Fo%2Fjetonaccordpaul0001', `${r.status} ${r.headers.get('location')}`);
r = await call('/document/NDA-ATELIER-EXEMPLE');
check('adresse fixe : vers la connexion', r.status === 302 && r.headers.get('location') === '/connexion?retour=%2Fdocument%2FNDA-ATELIER-EXEMPLE', r.headers.get('location'));
r = await call('/document/NDA-ATELIER-EXEMPLE', { cookie: ckPaul });
check('adresse fixe : Paul va vers sa page', r.status === 302 && r.headers.get('location') === '/o/jetonaccordpaul0001', r.headers.get('location'));
r = await call('/document/NDA-ATELIER-EXEMPLE', { cookie: ckHugo });
check('adresse fixe : refusée à une adresse qui ne l’a pas reçu', r.status === 403);
r = await call('/document/D-209901-11', { cookie: ckHugo });
check('adresse fixe d’un devis : inchangée', r.status === 302 && r.headers.get('location') === '/o/jetonexemple00000001', r.headers.get('location'));
r = await call('/document/NDA-INCONNU', { cookie: ckPaul });
check('adresse fixe inconnue : introuvable', r.status === 404);

// 3. Agreement page, before any signature
r = await call('/o/jetonaccordpaul0001', { cookie: ckPaul });
let h = await text(r);
check('page : servie', r.status === 200);
check('page : titre de l’accord, ni devis ni montant', h.includes('<h1>Accord de confidentialité</h1>') && !/Devis/.test(h) && !/HT</.test(h) && !h.includes('TTC'));
check('page : le chapeau de l’accord reste un sous-titre, sous son titre', /<h1>Accord de confidentialité<\/h1>\s*<p class="chapeau">Non-Disclosure Agreement — NDA<\/p>/.test(h));
check('page : client Atelier Exemple, jamais le Groupe Exemple', h.includes('Pour Atelier Exemple') && !h.includes('Groupe Exemple'));
check('page : sections de l’accord, mesurables', h.includes('data-section="nda-parties"') && h.includes('data-section="nda-acceptation"') && !h.includes('data-section="sec-resume"'));
check('page : article et libellé court du sommaire', h.includes('Article 1 — Objet de l’accord') && h.includes('>1. Objet</a>'));
check('page : identité de l’Expert, texte de Paul', h.includes('Société fictive des logiciels</strong>, société par actions simplifiée') && h.includes('ci-après dénommé <strong>« le Porteur de Projet »</strong>'));
check('page : pièce de l’accord par sa page, sans annexe ni signature dessinée', h.includes('href="/o/jetonaccordpaul0001/accord.pdf"') && h.includes('src="/o/jetonaccordpaul0001/accord.png"')
  && !h.includes('annexe.pdf') && !h.includes('signature.png') && !h.includes('devis.pdf'));
check('page : les deux parties, libellés de l’accord', h.includes('Pour l’Expert') && h.includes('Pour le Porteur de Projet') && h.includes('<h2>Signatures</h2>') && !h.includes('Bon pour accord'));
check('page : signataire lu en base, avec sa fonction', h.includes('Signataire : Paul Exemple, porteur de projet (vous)'));
check('page : signature de Paul fermée tant que la SFL n’a pas signé', !h.includes('id="zone-signature"') && h.includes('Signature ouverte après celle de la SFL.') && !h.includes('id="signature"'));
check('page : état, à signer par les deux parties', h.includes('À signer en ligne par les deux parties.'));

// 4. Files
r = await call('/o/jetonaccordpaul0001/accord.pdf', { cookie: ckPaul });
check('pièce : PDF de l’accord', r.status === 200 && r.headers.get('content-type') === 'application/pdf' && (await text(r)).includes('/f/x/Accord-confidentialite-Atelier-Exemple.pdf'));
r = await call('/o/jetonaccordpaul0001/accord.png', { cookie: ckPaul });
check('pièce : vignette de l’accord', r.status === 200 && (await text(r)).includes('/f/x/Accord-confidentialite-Atelier-Exemple-p1.png'));
r = await call('/o/jetonaccordpaul0001/accord.pdf');
check('pièce : connexion exigée', r.status === 302);
r = await call('/o/jetonaccordpaul0001/devis.pdf', { cookie: ckPaul });
check('pièce : pas de devis sur un accord', r.status === 404);
r = await call('/o/jetonexemple00000001/accord.pdf');
check('pièce : pas d’accord sur un devis', r.status === 404);
r = await call('/o/jetonexemple00000001/devis.pdf');
check('pièce : le devis de Exemple, inchangé', r.status === 200 && (await text(r)).includes('/f/x/Devis-209901-11.pdf'));

// 4b. The issuer's signature from Maroquin (2026-10-01)
const reads = () => calls.filter((u) => u.endsWith('/envelope/envelope_accordpaul')).length;
let before = reads();
r = await call('/o/jetonaccordpaul0001', { cookie: ckPaul });
h = await text(r);
check('SFL : Paul ne voit jamais son lien, Documenso n’est pas appelé', !h.includes('issuertoken01') && reads() === before && h.includes('Signature ouverte après celle de la SFL.'));
r = await call('/o/jetonaccordlecteur01', { cookie: await session('associe@example.com') });
h = await text(r);
check('SFL : le lecteur non plus', !h.includes('issuertoken01') && reads() === before);
r = await call('/o/jetonaccordpaul0001', { cookie: ckIssuer });
h = await text(r);
const expertFrame = h.slice(h.indexOf('<strong>Pour l’Expert</strong>'), h.indexOf('<strong>Pour le Porteur de Projet</strong>'));
check('SFL : « Signer ici » dans le cadre de l’Expert, en aperçu', r.status === 200 && h.includes('Aperçu de l’émetteur') && reads() === before + 1
  && expertFrame.includes('<a class="zone" id="zone-signature" href="https://parapheur.example/sign/issuertoken01"') && expertFrame.includes('>Signer ici</a>'));
check('aperçu : fil au nom de la personne, jamais au nom interne de la page', h.includes('<li><a href="/suivi/jetonaccordpaul0001">Paul Exemple</a></li>')
  && !h.includes('Paul Exemple — confidentialité'));
check('SFL : panneau intégré, marqué pour la SFL', h.includes('data-src="https://parapheur.example/embed/sign/issuertoken01"') && /<dialog id="signature"[^>]*data-emetteur>/.test(h));
check('SFL : le bandeau dira « Signé par la SFL le »', h.includes('data-signe="Signé par la SFL le"') && h.includes('À signer en ligne par les deux parties.'));
check('SFL : ni le lien de Paul, ni mesure, un seul cadre ouvert', !h.includes('paultoken01') && h.includes('Signature réservée au destinataire.')
  && !expertFrame.includes('data-mesure') && (h.match(/id="zone-signature"/g) || []).length === 1 && !h.includes('id="consentement"'));
r = await call('/suivi', { cookie: ckIssuer });
h = await text(r);
const row = (pageToken) => h.split('<tr').find((x) => x.includes(`href="/suivi/${pageToken}"`)) || '';
check('suivi : « à signer par vous » sur l’accord de Paul, vers son cadre', row('jetonaccordpaul0001').includes('<a href="/o/jetonaccordpaul0001#signer">à signer par vous</a>'));
check('suivi : rien de tel sur un devis ni sur un lecteur', [row('jetonexemple00000001'), row('jetonaccordlecteur01')].every((x) => x && !x.includes('à signer par vous')));
documensoDown = true;
r = await call('/o/jetonaccordpaul0001', { cookie: ckIssuer });
h = await text(r);
check('SFL : Documenso en panne, la page s’affiche et le dit', r.status === 200 && h.includes('Signature indisponible pour le moment.') && !h.includes('id="zone-signature"') && !h.includes('id="signature"'));
documensoDown = false;
r = await call('/o/jetonaccordessai0001', { cookie: ckIssuer });
h = await text(r);
check('essai : page du client, l’émetteur y signe pour la SFL', r.status === 200 && !h.includes('Aperçu de l’émetteur') && h.includes('href="https://parapheur.example/sign/issuertest001"')
  && h.includes('Signature ouverte après celle de la SFL.') && !h.includes('essaitoken01') && (h.match(/id="zone-signature"/g) || []).length === 1);
paulEnvelope = { status: 'PENDING', recipients: signers({ signingStatus: 'SIGNED', signedAt: '2026-10-01T10:00:00Z' }, { signingStatus: 'NOT_SIGNED' }) };
r = await call('/o/jetonaccordpaul0001', { cookie: ckIssuer });
h = await text(r);
check('SFL : signée chez Documenso avant le webhook, la page le montre', h.includes('Signé en ligne le 01/10/2026 à 12 h 00.') && h.includes('Signé par la SFL le 01/10/2026.') && !h.includes('issuertoken01'));
check('SFL : rangée en base sans attendre le webhook', db.prepare("SELECT a FROM signature_emetteur WHERE enveloppe = 'envelope_accordpaul'").get()?.a === '2026-10-01T10:00:00.000Z');
r = await call('/suivi', { cookie: ckIssuer });
check('suivi : plus rien à signer pour Paul', !(await text(r)).includes('<a href="/o/jetonaccordpaul0001#signer">'));
// Back to the previous state: the rest tests the webhook alone.
db.prepare("DELETE FROM signature_emetteur WHERE enveloppe = 'envelope_accordpaul'").run();

// 5. The issuer's signature, received from the webhook
r = await webhook('DOCUMENT_SIGNED', [
  { email: 'Emetteur@example.com', token: 'issuertoken01', signingStatus: 'SIGNED', signedAt: '2026-10-01T10:00:00Z' },
  { email: 'paul@example.com', token: 'paultoken01', signingStatus: 'NOT_SIGNED' },
]);
check('webhook : signature de la SFL reçue', r.status === 200);
const issuerSig = db.prepare("SELECT a FROM signature_emetteur WHERE enveloppe = 'envelope_accordpaul'").get();
check('base : signature de la SFL rangée par enveloppe', issuerSig?.a === '2026-10-01T10:00:00.000Z', JSON.stringify(issuerSig));
check('base : aucune signature pour la page de Paul', !db.prepare("SELECT 1 FROM signature WHERE jeton = 'jetonaccordpaul0001'").get());
r = await call('/o/jetonaccordpaul0001', { cookie: ckPaul });
h = await text(r);
check('page : la SFL a signé, avec la date', h.includes('Signé en ligne le 01/10/2026 à 12 h 00.') && h.includes('Signé par la SFL le 01/10/2026.'));
check('page : la signature de Paul s’ouvre', h.includes('id="zone-signature" href="https://parapheur.example/sign/paultoken01"') && h.includes('data-offre="confidentialite"') && h.includes('Signature de l’accord de confidentialité'));
r = await call('/o/jetonaccordlecteur01', { cookie: await session('associe@example.com') });
h = await text(r);
check('lecteur : voit la signature de la SFL, ne signe pas', h.includes('Signé par la SFL le 01/10/2026.') && !h.includes('id="zone-signature"') && h.includes('En attente de sa signature.'));

// 6. Measurement and clicks
r = await call('/api/choix', { method: 'POST', cookie: ckPaul, content: JSON.stringify({ t: 'jetonaccordpaul0001', choix: 'accord' }), requestHeaders: { origin: ORIGIN } });
check('mesure : accord enregistré', r.status === 200);
await call('/api/visite', { method: 'POST', cookie: ckPaul, content: JSON.stringify({ t: 'jetonaccordpaul0001', v: 'visite00001' }), requestHeaders: { origin: ORIGIN } });
r = await call('/api/temps', { method: 'POST', cookie: ckPaul, content: JSON.stringify({ t: 'jetonaccordpaul0001', v: 'visite00001', d: { 'nda-objet': 4000 } }), requestHeaders: { origin: ORIGIN } });
check('mesure : temps d’une section de l’accord', r.status === 200 && db.prepare("SELECT ms FROM temps WHERE section = 'nda-objet'").get()?.ms === 4000);
r = await call('/api/clic', { method: 'POST', cookie: ckPaul, content: JSON.stringify({ t: 'jetonaccordpaul0001', v: 'visite00001', c: 'signer:confidentialite' }), requestHeaders: { origin: ORIGIN } });
check('mesure : ouverture de la signature de l’accord', r.status === 200);
r = await call('/api/clic', { method: 'POST', cookie: ckPaul, content: JSON.stringify({ t: 'jetonaccordpaul0001', v: 'visite00001', c: 'signer:autre' }), requestHeaders: { origin: ORIGIN } });
check('mesure : cible inconnue refusée', r.status === 400);
r = await call('/o/jetonaccordpaul0001/lecture', { cookie: ckPaul });
h = await text(r);
check('mesures : en-tête de l’accord, sections de l’accord', h.includes('Accord de confidentialité') && !h.includes('Devis n°') && h.includes('1. Objet') && h.includes('Ouverture de la signature'));

// 7. Paul's signature
r = await webhook('DOCUMENT_COMPLETED', [
  { email: 'emetteur@example.com', token: 'issuertoken01', signingStatus: 'SIGNED', signedAt: '2026-10-01T10:00:00Z' },
  { email: 'paul@example.com', token: 'paultoken01', signingStatus: 'SIGNED', signedAt: '2026-10-02T12:30:00Z' },
]);
paulEnvelope = { status: 'COMPLETED', recipients: signers({ signingStatus: 'SIGNED', signedAt: '2026-10-01T10:00:00Z' }, { signingStatus: 'SIGNED', signedAt: '2026-10-02T12:30:00Z' }) };
check('webhook : signature de Paul rattachée à sa page', r.status === 200 && db.prepare("SELECT statut FROM signature WHERE jeton = 'jetonaccordpaul0001'").get()?.statut === 'signe');
r = await call('/o/jetonaccordpaul0001', { cookie: ckPaul });
h = await text(r);
check('page : accord signé', h.includes('Accord signé le 02/10/2026.') && h.includes('Signé en ligne le 02/10/2026 à 14 h 30.') && !h.includes('id="zone-signature"'));
check('page : PDF scellé par l’espace client', h.includes('href="/espace/pdf/jetonaccordpaul0001/1"') && h.includes('Accord signé'));

// 8. Client area, sealed PDF
r = await call('/espace', { cookie: ckPaul });
h = await text(r);
check('espace : l’accord, signé, sans montant ni annexe', h.includes('Document du 02/10/2026') && h.includes('Accord de confidentialité') && h.includes('signé le 02/10/2026')
  && h.includes('href="/espace/pdf/jetonaccordpaul0001/1"') && !h.includes('/espace/pdf/jetonaccordpaul0001/2') && !h.includes('Annexe') && !/Devis/.test(h));
r = await call('/espace/pdf/jetonaccordpaul0001/1', { cookie: ckPaul });
check('PDF scellé : servi, nommé d’après l’accord', r.status === 200 && (await text(r)).includes('envelope_item_accord')
  && /filename="Accord-confidentialite-Atelier-Exemple-signe.pdf"/.test(r.headers.get('content-disposition') || ''), r.headers.get('content-disposition'));

// 9. Issuer's tracking page
r = await call('/suivi', { cookie: ckIssuer });
h = await text(r);
check('suivi : l’accord à côté des devis, nommés, le nom ouvre le document', r.status === 200 && h.includes('<a href="/o/jetonaccordpaul0001">Accord de confidentialité</a>')
  && h.includes('>Cybersécurité\u00a0– Sauvegardes et reprise d’activité</a><br><span class="sous">Devis 209901-11</span>'));
check('suivi : la date de création dans sa colonne', h.includes('<td data-l="Créée le">01/10/2026</td>') && h.includes('<th>Créée le</th>'));
check('suivi : la société, puis la personne', h.includes('<span>Atelier Exemple<br><span class="sous"><a href="mailto:paul@example.com" title="paul@example.com">Paul Exemple</a> · signataire'));
const table = h.slice(h.indexOf('<table class="suivi">'), h.indexOf('</table>'));
check('suivi : l’adresse des destinataires en lien seulement, jamais affichée', table.includes('mailto:') && !/>[^<]*@example\.com/.test(table));
check('suivi : le logo du client sur chaque ligne', h.includes('<img class="logo-client" src="/logos/atelier-exemple.png"') && h.includes('<img class="logo-client" src="/logos/exemple.png"')
  && table.split('<tr').slice(2).every((x) => x.includes('class="logo-client"')));
const paul = row('jetonaccordpaul0001');
check('suivi : signature et mesure en coches', paul.includes('aria-label="Signé le 02/10 à 14\u00a0h\u00a030"') && paul.includes('popovertarget="mesure-jetonaccordpaul0001"'));
check('suivi : les chiffres de la mesure dans sa fenêtre, puis le détail', /<div popover id="mesure-jetonaccordpaul0001"[^]*Ouvertures<\/dt><dd>1<[^]*signé le 02\/10 à 14\u00a0h\u00a030[^]*href="\/suivi\/jetonaccordpaul0001">Voir le détail</.test(paul)
  && paul.includes('popovertargetaction="hide"'));
check('suivi : sans accord du lecteur, ni coche ni fenêtre', row('jetonexemple00000001') && !row('jetonexemple00000001').includes('popover'));
before = reads();
r = await call('/o/jetonaccordpaul0001', { cookie: ckIssuer });
h = await text(r);
check('aperçu de l’émetteur : sans signature ni consentement', r.status === 200 && h.includes('Aperçu de l’émetteur') && !h.includes('id="consentement"'));
check('aperçu de l’émetteur : la SFL a signé, Documenso n’est pas relu', reads() === before && !h.includes('id="zone-signature"') && !h.includes('issuertoken01'));

// 10. Exemple's quote, unchanged. Past its validity, on 2026-10-29, its signature area gives way to the expiry notice.
r = await call('/o/jetonexemple00000001');
h = await text(r);
const security = Object.values(OFFERS).find((o) => o.numero === '209901-11');
const signatureZone = isExpired(security) ? h.includes('Devis échu le 29/10/2026') && !h.includes('id="zone-signature"')
  : h.includes('id="zone-signature" href="https://parapheur.example/sign/exempletoken1"');
check('devis : page inchangée', r.status === 200 && h.includes('Devis n° 209901-11') && h.includes('Pour le Groupe Exemple') && h.includes('Bon pour accord')
  && h.includes('href="/o/jetonexemple00000001/devis.pdf"') && h.includes('/o/jetonexemple00000001/signature.png') && signatureZone);

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
