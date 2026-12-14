// Flows of batch 3 (2026-10-19 review): sign-in with a way out, tracking detail with the document first, withdrawal of a
// reader confirmed and reversible, adding a reader from the tracking page, refusal reason in plain text, brand once. Whole
// Worker, in-memory SQLite database with the real schema.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession } from '../src/sign-in.js';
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
page('jetonparcoursdevis01', 'Hugo Bernard — sécurité', 'securite', { lien_securite: 'https://parapheur.example/sign/parcourstok01',
  pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com', acces_verifie: 1, enveloppe: 'envelope_parcours0001' });
page('jetonparcourslect001', 'Claire Durand — sécurité', 'securite', { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com',
  page_signataire: 'jetonparcoursdevis01', acces_verifie: 1 });
page('jetonparcoursrefus01', 'Marc Dupont — BI', 'bi', { lien_bi: 'https://parapheur.example/sign/parcourstok02', pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'marc@example.com' });
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe, motif) VALUES ('jetonparcoursrefus01', 'refuse', '2026-10-19T07:12:00Z', 'envelope_parcours0002', 'Budget reporté à 2027, faute de crédits votés en conseil cette année-là, voir le compte rendu')").run();
page('jetonparcoursaccord1', 'Paul Exemple — confidentialité', 'confidentialite', { lien: 'https://parapheur.example/sign/parcourstok03',
  pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', email: 'paul@example.com', enveloppe: 'envelope_parcours0003' });

const emails = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.endsWith('/actions/submitEmail')) { emails.push(u); return new Response(JSON.stringify({ messageId: 'm' })); }
  if (/\/api\/v2\/envelope\//.test(u)) return new Response(JSON.stringify({ status: 'PENDING', recipients: [] }));
  throw new Error(`appel inattendu : ${u}`);
};
const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) },
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com',
  DOCUMENSO_URL: 'https://parapheur.example/api/v2', DOCUMENSO_API: 'api_test',
};
const V = views(locale('fr', env));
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
const ckH = (await openSession('hugo@example.com', 'code', env)).split(';')[0];
const F = ' ';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Sign-in: a way out when the code does not arrive, Google with the same address
let h = V.renderSignIn({ step: 'code', email: 'x@example.com' });
check('code : « Rien reçu ? », les indésirables, l’adresse exacte, puis une adresse où écrire', h.includes(`Rien reçu${F}? Vérifiez vos indésirables, et l’adresse exacte à laquelle le document vous a été envoyé.`)
  && h.includes('écrivez à <a href="mailto:issuer@example.org">'));
h = V.renderSignIn({ google: true });
check('adresse : Google avec le compte de la même adresse', h.includes('Avec le compte Google de cette même adresse.'));
check('adresse : sans application Microsoft, pas de bouton Microsoft', !h.includes('Microsoft'));
h = V.renderSignIn({ microsoft: true, returnTo: '/espace' });
check('adresse : Microsoft seul, avec le compte de la même adresse', h.includes('>Se connecter avec Microsoft<') && h.includes('href="/suivi/microsoft?retour=%2Fespace"')
  && h.includes('Avec le compte Microsoft de cette même adresse.') && !h.includes('Google'));
h = V.renderSignIn({ google: true, microsoft: true });
check('adresse : Google et Microsoft, une seule ligne d’aide', h.includes('>Se connecter avec Google<') && h.includes('>Se connecter avec Microsoft<')
  && h.includes('Avec le compte Google ou Microsoft de cette même adresse.') && h.split('class="ou"').length === 2);

// 2. Tracking detail: the document as the title, the person below, then "Signature", "Mesures", "Lecteurs", "Réglages"
// (Signature, Measurements, Readers, Settings)
h = await text(await call('/suivi/jetonparcoursdevis01', { cookie: ckIssuer }));
check('détail : le document en titre, la personne et son rôle dessous', h.includes('<h1>Devis 209901-11 — Cybersécurité\u00a0– Sauvegardes et reprise d’activité</h1>') && h.includes('<p class="chapeau">Hugo Bernard, signataire</p>'));
const order = ['<h2>Signature</h2>', '<h2>Mesures de lecture</h2>', '<h2>Lecteurs</h2>', '<h2>Réglages</h2>'].map((x) => h.indexOf(x));
check('détail : Signature, Mesures de lecture, Lecteurs, Réglages, dans cet ordre', order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), order.join(','));
check('détail : fil au nom du document, jamais au nom interne de la page', h.includes('aria-current="page">Cybersécurité\u00a0– Sauvegardes et reprise d’activité · Hugo Bernard</li>') && !h.includes('Hugo Bernard — sécurité'));
check('détail : le lecteur en lien sur son nom, son détail à part', h.includes('<a href="mailto:claire@example.com" title="claire@example.com">Claire Durand</a>') && h.includes('<a href="/suivi/jetonparcourslect001">détail</a>'));
check('détail : « Ajouter un lecteur », aucun e-mail annoncé', h.includes('action="/suivi/jetonparcoursdevis01/lecteur"') && h.includes('>Ajouter un lecteur</button>') && h.includes('Aucun e-mail ne part'));

// 3. Adding a reader: the read-only page, the link to give them, no email
let r = await call('/suivi/jetonparcoursdevis01/lecteur', { method: 'POST', fields: { nom: 'Paul Martin', email: 'Paul.Martin@example.com' } });
check('ajout : refusé sans session', r.status === 403);
r = await call('/suivi/jetonparcoursdevis01/lecteur', { method: 'POST', fields: { nom: 'Paul Martin', email: 'paul@example.com' }, cookie: ckIssuer, origin: 'https://evil.example' });
check('ajout : origine étrangère refusée', r.status === 403);
r = await call('/suivi/jetonparcourslect001/lecteur', { method: 'POST', fields: { nom: 'Paul Martin', email: 'paul@example.com' }, cookie: ckIssuer });
check('ajout : jamais sur la page d’un lecteur', r.status === 404);
r = await call('/suivi/jetonparcoursdevis01/lecteur', { method: 'POST', fields: { nom: 'P', email: 'paul@example.com' }, cookie: ckIssuer });
check('ajout : nom trop court, retour au détail avec le motif', r.status === 302 && r.headers.get('location') === '/suivi/jetonparcoursdevis01?erreur=nom');
h = await text(await call('/suivi/jetonparcoursdevis01?erreur=nom', { cookie: ckIssuer }));
check('ajout : le motif dit dans le détail', h.includes('<p class="refus" role="alert">Indiquez son nom.</p>'));
r = await call('/suivi/jetonparcoursdevis01/lecteur', { method: 'POST', fields: { nom: 'Claire B', email: 'claire@example.com' }, cookie: ckIssuer });
check('ajout : déjà lecteur, refusé', r.headers.get('location') === '/suivi/jetonparcoursdevis01?erreur=deja');
r = await call('/suivi/jetonparcoursdevis01/lecteur', { method: 'POST', fields: { nom: 'Camille', email: 'emetteur@example.com' }, cookie: ckIssuer });
check('ajout : jamais l’adresse de l’émetteur', r.headers.get('location') === '/suivi/jetonparcoursdevis01?erreur=adresse');
r = await call('/suivi/jetonparcoursdevis01/lecteur', { method: 'POST', fields: { nom: '  Paul <b>Martin</b>  ', email: 'Paul.Martin@Example.com' }, cookie: ckIssuer });
const newRow = db.prepare("SELECT * FROM destinataire WHERE email = 'paul.martin@example.com'").get();
check('ajout : page de lecture posée, nom nettoyé, accès hérité, sans invitation', r.status === 302 && newRow?.page_signataire === 'jetonparcoursdevis01'
  && newRow.nom === 'Paul bMartin/b — sécurité' && newRow.acces_verifie === 1 && newRow.invite_par === null && newRow.pdf_securite === '/f/x/Devis-209901-11.pdf', newRow?.nom);
check('ajout : aucun e-mail', emails.length === 0);
h = await text(await call(r.headers.get('location'), { cookie: ckIssuer }));
check('ajout : le détail donne le lien à lui donner, l’adresse fixe du document', h.includes(`Lecteur ajouté${F}: Paul bMartin/b. Aucun e-mail n’est parti.`)
  && h.includes('href="https://maroquin.example.org/document/D-209901-11"'));
h = await text(await call('/suivi/jetonparcoursdevis01?ajoute=jetonparcoursrefus01', { cookie: ckIssuer }));
check('ajout : un jeton étranger au document ne montre rien', !h.includes('Lecteur ajouté'));

// 4. Withdrawal confirmed, then restored
r = await call('/suivi/jetonparcourslect001/retirer', { method: 'POST', fields: {}, cookie: ckIssuer });
h = await text(r);
check('retrait : page de confirmation, l’effet dit avant d’agir', r.status === 200 && h.includes('<h1>Retirer Claire Durand</h1>') && h.includes('Son lien ne mènera plus nulle part')
  && !db.prepare("SELECT retire_le FROM destinataire WHERE jeton = 'jetonparcourslect001'").get().retire_le);
r = await call('/suivi/jetonparcourslect001/retirer', { method: 'POST', fields: { etape: 'retirer' }, cookie: ckIssuer });
check('retrait : fait au second bouton', r.status === 302 && Boolean(db.prepare("SELECT retire_le FROM destinataire WHERE jeton = 'jetonparcourslect001'").get().retire_le));
h = await text(await call('/suivi/jetonparcourslect001', { cookie: ckIssuer }));
check('retiré : « Rétablir ce lecteur »', h.includes('action="/suivi/jetonparcourslect001/retablir"') && h.includes('>Rétablir ce lecteur</button>'));
r = await call('/suivi/jetonparcourslect001/retablir', { method: 'POST', fields: {} });
check('rétablir : refusé sans session', r.status === 403);
r = await call('/suivi/jetonparcoursdevis01/retablir', { method: 'POST', fields: {}, cookie: ckIssuer });
check('rétablir : jamais la page d’un signataire', r.status === 404);
r = await call('/suivi/jetonparcourslect001/retablir', { method: 'POST', fields: {}, cookie: ckIssuer });
check('rétablir : le lecteur retrouve sa page', r.status === 302 && !db.prepare("SELECT retire_le FROM destinataire WHERE jeton = 'jetonparcourslect001'").get().retire_le);

// 5. Tracking page: refusal reason in plain text, truncated; creation date labeled
h = await text(await call('/suivi', { cookie: ckIssuer }));
const refusalRow = h.split('<tr').find((x) => x.includes('href="/suivi/jetonparcoursrefus01"')) || '';
check('suivi : motif en clair sous « refusé », coupé sur une fin de mot', refusalRow.includes('>refusé</span><span class="sous motif">Budget reporté à 2027, faute de crédits votés en conseil…</span>'));

// 6. Document: the brand once, the agreement without its title repeated
h = await text(await call('/o/jetonparcoursaccord1'));
check('accord : référence « Document du … », sans le titre répété', h.includes('<p class="ref"><strong>Document du 02/10/2026</strong></p>'));
check('document : la barre sait que le rail porte la marque', h.includes('<header class="outils avec-rail">'));
const css = readFileSync(new URL('../public/ecrin.css', import.meta.url), 'utf8');
check('feuille de style : glyphe seul dans la barre sur grand écran', css.includes('@media (min-width: 901px) { .outils.avec-rail .marque .mot { display: none; } }'));
check('feuille de style : totaux pleine largeur et cibles de 24 px sur téléphone', css.includes('.feuille table.lignes tfoot { display: block; }') && css.includes('min-height: 24px'));
check('feuille de style : pied au contraste de 4,5:1 au moins', css.includes('.bas { font-size: 12.5px; color: var(--soft);') && !css.includes('#636b7b'));

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
