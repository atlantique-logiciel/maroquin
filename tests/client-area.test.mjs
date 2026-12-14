// Client area flow, whole Worker: in-memory SQLite database with the real schema (node:sqlite), simulated OCI and
// Documenso. The code is read from the body of the intercepted email, as the client would.
import './clock.mjs';
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { requestCode, SENDS_PER_HOUR } from '../src/code.js';
import { roleOf, openSession } from '../src/sign-in.js';
import { ISSUER } from './identity.mjs';

// ─── Simulated D1 database ───────────────────────────────────────────────────
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const query = (sql, args = []) => ({
  bind: (...a) => query(sql, a),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
});
const DB = { prepare: (sql) => query(sql), batch: async (l) => { for (const q of l) await q.run(); } };

const insert = db.prepare('INSERT INTO destinataire (jeton, nom, offre, lien_securite, lien_bi, pdf_securite, pdf_bi, cree_le, email) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
insert.run('jetonclient000000001', 'Client — sécurité', 'securite', 'https://parapheur.example/sign/aaa', null, '/f/x/Devis-209901-11.pdf', null, '2026-09-28T10:00:00Z', 'client@example.com');
insert.run('jetonclient000000002', 'Client — BI', 'bi', null, 'https://parapheur.example/sign/bbb', null, '/f/x/Devis-209901-12.pdf', '2026-09-28T10:00:00Z', 'client@example.com');
insert.run('jetonclienttout00001', 'Client — les deux', null, null, null, null, null, '2026-09-28T09:00:00Z', 'client@example.com');
insert.run('jetonautre0000000001', 'Autre — sécurité', 'securite', 'https://parapheur.example/sign/ccc', null, '/f/x/Devis-209901-11.pdf', null, '2026-09-28T10:00:00Z', 'autre@example.com');
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe) VALUES ('jetonclient000000001', 'signe', '2026-09-29T04:40:39Z', 'envelope_abcdefghij')").run();
db.prepare("UPDATE destinataire SET peut_inviter = 1 WHERE jeton = 'jetonclient000000001'").run();
// Readers: read-only pages attached to the client's (signer's) pages
db.prepare("UPDATE destinataire SET fonction = 'directeur général adjoint' WHERE jeton = 'jetonclient000000001'").run();
const reader = db.prepare('INSERT INTO destinataire (jeton, nom, offre, pdf_securite, pdf_bi, cree_le, email, page_signataire) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
reader.run('jetonlecteur00000001', 'Lecteur — sécurité', 'securite', '/f/x/Devis-209901-11.pdf', null, '2026-09-30T10:00:00Z', 'lecteur@example.com', 'jetonclient000000001');
reader.run('jetonlecteur00000002', 'Lecteur — BI', 'bi', null, '/f/x/Devis-209901-12.pdf', '2026-09-30T10:00:00Z', 'lecteur@example.com', 'jetonclient000000002');
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe) VALUES ('jetonautre0000000001', 'signe', '2026-09-29T04:40:39Z', 'envelope_autreautre')").run();

// ─── Simulated OCI and Documenso ─────────────────────────────────────────────
const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const keyPair = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const emails = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('.submit.email.')) {
    const sent = JSON.parse(new TextDecoder().decode(init.body));
    if (sent.recipients.to[0].email === 'echec@example.com') return new Response('panne', { status: 500 });
    emails.push(sent);
    return new Response(JSON.stringify({ messageId: 'm', envelopeId: 'e', suppressedRecipients: [] }), { status: 200 });
  }
  if (u === 'https://parapheur.example/api/v2/envelope/envelope_abcdefghij' || u === 'https://parapheur.example/api/v2/envelope/envelope_autreautre') {
    if (init.headers?.authorization !== 'api_test') return new Response('{}', { status: 401 });
    return new Response(JSON.stringify({ status: 'COMPLETED', envelopeItems: [{ id: 'envelope_item_annexe', order: 2 }, { id: 'envelope_item_devis', order: 1 }] }));
  }
  const m = u.match(/\/envelope\/item\/(envelope_item_\w+)\/download\?version=signed$/);
  if (m) return new Response(`%PDF-1.7 ${m[1]}`, { status: 200, headers: { 'content-type': 'application/pdf' } });
  throw new Error(`appel inattendu : ${u}`);
};

DOCS.piece = (key) => (/\.(pdf|png)$/.test(key) ? 'actif' : null);
const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async (req) => (/\.(css|js|pdf|png|svg|woff2)$/.test(new URL(req.url).pathname) ? new Response('actif') : new Response('', { status: 404 })) },
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com',
  GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's',
  OCI_CLE: pem, OCI_REGION: 'eu-paris-1', OCI_TENANCY: 't', OCI_UTILISATEUR: 'u', OCI_EMPREINTE: 'e', OCI_COMPARTIMENT: 'c',
  EXPEDITEUR: 'maroquin@example.org', REPONSE_A: 'issuer@example.org',
  URL_CONNEXION: 'https://maroquin.example.org/connexion',
  DOCUMENSO_URL: 'https://parapheur.example/api/v2', DOCUMENSO_API: 'api_test',
};
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';

async function call(path, { method = 'GET', fields, cookie, origin = ORIGIN } = {}) {
  const pending = [];
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  let body;
  if (fields) {
    body = new URLSearchParams(fields);
    headers.set('content-type', 'application/x-www-form-urlencoded');
    if (origin) headers.set('origin', origin);
  }
  const r = await worker.fetch(new Request(ORIGIN + path, { method: method, headers, body, redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  return r;
}
const text = async (r) => (r.body ? await r.text() : '');
const lastCode = () => (emails.at(-1)?.bodyText.match(/\b(\d{6})\b/) || [])[1] || '';
const sessionOf = (r) => (r.headers.get('set-cookie') || '').match(/suivi_session=([^;]+)/)?.[1];

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Sign-in page
let r = await call('/connexion');
let h = await text(r);
check('connexion : page servie', r.status === 200 && h.includes('action="/connexion/code"') && h.includes('Se connecter avec Google'));
check('connexion : sans application Microsoft, ni bouton ni route', !h.includes('Se connecter avec Microsoft') && (await call('/suivi/microsoft')).status === 404);
env.MICROSOFT_CLIENT_ID = 'app-ms';
env.MICROSOFT_CLIENT_SECRET = 'secret-ms';
r = await call('/connexion?retour=%2Fdocument%2FD-209903-32');
h = await text(r);
check('connexion : bouton Microsoft, retour gardé', h.includes('href="/suivi/microsoft?retour=%2Fdocument%2FD-209903-32"'), h.match(/href="\/suivi\/microsoft[^"]*"/)?.[0]);
r = await call('/suivi/microsoft?retour=%2Fespace');
check('connexion : départ vers Microsoft', r.status === 302 && r.headers.get('location').startsWith('https://login.microsoftonline.com/common/oauth2/v2.0/authorize?'), r.headers.get('location'));
env.MICROSOFT_BOUTON = 'non';
h = await text(await call('/connexion'));
check('connexion : bouton Microsoft masqué par MICROSOFT_BOUTON, route gardée', !h.includes('Se connecter avec Microsoft') && h.includes('Se connecter avec Google') && (await call('/suivi/microsoft')).status === 302);
delete env.MICROSOFT_BOUTON;
r = await call('/suivi/microsoft/retour?state=x&code=y');
check('connexion : retour de Microsoft sans passage refusé, page de connexion', r.status === 403 && (await text(r)).includes('compte Microsoft'), String(r.status));
delete env.MICROSOFT_CLIENT_ID;
delete env.MICROSOFT_CLIENT_SECRET;
r = await call('/connexion');
h = await text(r);
check('connexion : formulaires permis par la CSP', /form-action 'self'/.test(r.headers.get('content-security-policy')));
// With no-referrer, a real browser sends "Origin: null" on the form POST: a guaranteed refusal.
check('connexion : Referrer-Policy same-origin, pour que le navigateur envoie Origin', r.headers.get('referrer-policy') === 'same-origin');
r = await call('/connexion/code', { method: 'POST', fields: { email: 'inconnu@example.com' }, origin: 'null' });
check('Origin « null » : refusé', r.status === 403);
db.exec("DELETE FROM envoi_code");
r = await call('/o/jetonclient000000001');
check('page d’offre : formulaires toujours interdits', /form-action 'none'/.test(r.headers.get('content-security-policy')));
const quotePage = await text(r);
check('page d’offre : le groupe devant le titre, sur une ligne', quotePage.includes('<h1>Cybersécurité\u00a0– Sauvegardes et reprise d’activité</h1>')
  && !quotePage.includes('<p class="chapeau">'));

// 2. Code request: same page, whether the address is known or not
r = await call('/connexion/code', { method: 'POST', fields: { email: 'Client@Example.com ' } });
const knownPage = (await text(r)).replaceAll('client@example.com', 'X');
check('demande (client) : page du code', r.status === 200 && knownPage.includes('action="/connexion/verifier"'));
check('demande (client) : un e-mail, au bon destinataire', emails.length === 1 && emails[0].recipients.to[0].email === 'client@example.com');
check('e-mail : code d’un bloc dans le texte et le HTML', /^\d{6}$/.test(lastCode()) && emails[0].bodyHtml.includes(`>${lastCode()}<`) && !/style=/.test(emails[0].bodyHtml));
check('e-mail : lien « Espace client », adresse invisible', emails[0].bodyHtml.includes('>Espace client</a>') && (emails[0].bodyHtml.match(/maroquin/g) || []).length === 1);
check('e-mail : objet, expéditeur, réponse', emails[0].subject === `${lastCode()} est votre code de connexion` && emails[0].sender.senderAddress.email === env.EXPEDITEUR && emails[0].replyTo[0].email === env.REPONSE_A);
check('e-mail : désabonnement vers notre adresse, en un clic', emails[0].headerFields?.['List-Unsubscribe'] === '<https://maroquin.example.org/desabonnement>' && emails[0].headerFields?.['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
check('base : empreinte seulement, jamais le code', !JSON.stringify(db.prepare('SELECT * FROM code_connexion').all()).includes(lastCode()));
r = await call('/connexion/code', { method: 'POST', fields: { email: 'inconnu@example.com' } });
const unknownPage = (await text(r)).replaceAll('inconnu@example.com', 'X');
check('demande (inconnue) : page identique', r.status === 200 && unknownPage === knownPage);
check('demande (inconnue) : aucun e-mail', emails.length === 1);
check('demande (inconnue) : comptée quand même', db.prepare("SELECT COUNT(*) AS n FROM envoi_code WHERE email = 'inconnu@example.com'").get().n === 1);

// 3. Code entry
const code = lastCode();
const wrong = code === '000000' ? '111111' : '000000';
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'client@example.com', code: wrong } });
const MSG = 'Code incorrect, expiré ou déjà utilisé';
const wrongPage = (await text(r)).replaceAll('client@example.com', 'X');
check('code faux : refusé', r.status === 400 && wrongPage.includes(MSG));
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'personne@example.com', code: wrong } });
check('code pour une adresse inconnue : même page et même statut qu’un code faux', r.status === 400 && (await text(r)).replaceAll('personne@example.com', 'X') === wrongPage);
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'client@example.com', code: `${code.slice(0, 3)} ${code.slice(3)}` } });
const clientSession = sessionOf(r);
check('bon code : session, renvoi vers /espace', r.status === 302 && r.headers.get('location') === '/espace' && Boolean(clientSession), `${r.status} ${r.headers.get('location')}`);
check('cookie : HttpOnly, Secure, SameSite=Lax', /HttpOnly/.test(r.headers.get('set-cookie')) && /Secure/.test(r.headers.get('set-cookie')) && /SameSite=Lax/.test(r.headers.get('set-cookie')));
check('journal : connexion par code notée', db.prepare("SELECT COUNT(*) AS n FROM journal_connexion WHERE email = 'client@example.com' AND moyen = 'code'").get().n === 1);
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'client@example.com', code } });
check('code déjà utilisé : refusé', r.status === 400 && !sessionOf(r));

// 4. Client area
const ck = `suivi_session=${clientSession}`;
r = await call('/espace', { cookie: ck });
h = await text(r);
check('espace : ses deux offres', r.status === 200 && h.includes('209901-11') && h.includes('209901-12'));
check('espace : état et pièces signées', h.includes('signé le 29/09/2026') && h.includes('/espace/pdf/jetonclient000000001/1') && h.includes('à signer'));
check('espace : devis d’origine seulement pour l’offre à signer, « Signer » vers son cadre', (h.match(/Devis PDF/g) || []).length === 1 && h.includes('href="/o/jetonclient000000002#signer">Signer</a>'));
check('espace : le titre ouvre le document, numéro et date dessous', h.includes('<td><a href="/o/jetonclient000000002">Business intelligence\u00a0– Tableau de bord des ventes</a><br><span class="sous">Devis 209901-12 · émis le 21/09/2026</span>'));
check('espace : « Se déconnecter » au pied, pour le téléphone', h.includes('<p class="petit deconnexion"><a href="/deconnexion">Se déconnecter</a></p>'));
check('espace : page sans devis exclue', !h.includes('jetonclienttout00001'));
check('espace : rien d’un autre client', !h.includes('jetonautre'));
r = await call('/espace/pdf/jetonclient000000001/1', { cookie: ck });
check('PDF scellé du devis : servi, en pièce jointe', r.status === 200 && r.headers.get('content-type') === 'application/pdf' && (await text(r)).includes('envelope_item_devis') && /attachment; filename="Devis-209901-11-signe.pdf"/.test(r.headers.get('content-disposition')));
r = await call('/espace/pdf/jetonclient000000001/2', { cookie: ck });
check('PDF scellé de l’annexe', r.status === 200 && (await text(r)).includes('envelope_item_annexe'));
r = await call('/espace/pdf/jetonautre0000000001/1', { cookie: ck });
check('PDF d’un autre client : refusé', r.status === 403);
r = await call('/espace/pdf/jetonclient000000002/1', { cookie: ck });
check('PDF d’une offre non signée : introuvable', r.status === 404);
// Link to a sealed PDF without a session: sign-in by code, then back to the requested PDF
const PDF = '/espace/pdf/jetonclient000000001/1';
r = await call(PDF);
check('PDF sans session : renvoi vers la connexion, retour sur le PDF', r.status === 302 && r.headers.get('location') === `/connexion?retour=${encodeURIComponent(PDF)}`, r.headers.get('location'));
r = await call(r.headers.get('location'));
check('connexion : retour sur le PDF gardé dans le formulaire', (await text(r)).includes(`name="retour" value="${PDF}"`));
r = await call('/connexion/code', { method: 'POST', fields: { email: 'client@example.com', retour: PDF } });
check('page du code : retour sur le PDF gardé', (await text(r)).includes(`name="retour" value="${PDF}"`));
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'client@example.com', code: lastCode(), retour: PDF } });
check('bon code : renvoi vers le PDF demandé', r.status === 302 && r.headers.get('location') === PDF, r.headers.get('location'));

// 5. Roles and redirects, without loops
r = await call('/suivi', { cookie: ck });
check('client sur /suivi : 403, sans renvoi', r.status === 403 && !r.headers.get('location'));
r = await call('/connexion', { cookie: ck });
check('client sur /connexion : renvoi vers son espace', r.status === 302 && r.headers.get('location') === '/espace');
r = await call('/connexion?retour=/suivi', { cookie: ck });
check('client, retour /suivi : ramené à /espace', r.headers.get('location') === '/espace');
r = await call('/o/jetonclient000000001', { cookie: ck });
check('client sur sa page : lecture normale, pas l’aperçu de l’émetteur', r.status === 200 && !(await text(r)).includes('Aperçu de l’émetteur'));
const trail = (h) => (h.match(/<nav class="fil"[^]*?<\/nav>/) || [''])[0];
r = await call('/o/jetonclient000000001', { cookie: ck });
h = trail(await text(r));
check('fil d’Ariane, client : « Vos documents » puis le devis', h.includes('<a href="/espace">Vos documents</a>') && /aria-current="page">Devis 209901-11/.test(h));
r = await call('/o/jetonclient000000001');
check('fil d’Ariane, lecteur non connecté : « Vos documents »', trail(await text(r)).includes('<a href="/espace">Vos documents</a>'));
r = await call('/o/jetonclient000000001/lecture', { cookie: ck });
h = trail(await text(r));
check('fil d’Ariane, mesures : trois maillons', h.includes('<a href="/espace">Vos documents</a>') && h.includes('<a href="/o/jetonclient000000001">Devis 209901-11</a>') && h.includes('aria-current="page">Mesures de lecture'));
r = await call('/espace');
check('espace sans session : renvoi vers la connexion', r.status === 302 && r.headers.get('location') === '/connexion?retour=/espace');
r = await call('/suivi');
check('suivi sans session : renvoi vers la connexion', r.status === 302 && r.headers.get('location') === '/connexion?retour=%2Fsuivi');
r = await call('/deconnexion', { cookie: ck });
check('déconnexion : cookie effacé', r.status === 302 && /suivi_session=;/.test(r.headers.get('set-cookie')) && /Max-Age=0/.test(r.headers.get('set-cookie')));
r = await call('/espace', { cookie: ck });
check('déconnexion : le même cookie ne rouvre plus l’espace', r.status === 302 && r.headers.get('location') === '/connexion?retour=/espace');
r = await call('/deconnexion');
check('déconnexion sans session : renvoi, rien d’autre', r.status === 302 && r.headers.get('location') === '/connexion');
// Back to the previous state: the rest keeps the same session.
db.exec("DELETE FROM revocation WHERE email = 'client@example.com'");

// 6. Issuer: never a code, Google only; session opened as the return from Google would
const beforeIssuer = emails.length;
await call('/connexion/code', { method: 'POST', fields: { email: 'emetteur@example.com', retour: '/suivi' } });
check('émetteur : aucun code envoyé', emails.length === beforeIssuer);
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'emetteur@example.com', code: '000000', retour: '/suivi' } });
check('émetteur : saisie d’un code refusée', r.status === 400);
const ckIssuer = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
r = await call('/suivi', { cookie: ckIssuer });
h = await text(r);
check('émetteur : suivi servi, nommé comme un back-office', r.status === 200 && h.includes('<h1>Suivi des documents</h1>') && h.includes('Back-office de l’émetteur'));
check('suivi : lien vers l’aperçu de l’espace d’un destinataire', h.includes('/espace?apercu=client%40example.com'));
r = await call('/espace', { cookie: ckIssuer });
check('émetteur sur /espace : renvoi vers /suivi', r.status === 302 && r.headers.get('location') === '/suivi');
r = await call('/espace?apercu=client%40example.com', { cookie: ckIssuer });
h = await text(r);
check('émetteur : aperçu de l’espace d’un client', r.status === 200 && h.includes('Aperçu de l’émetteur') && h.includes('209901-12') && !h.includes('jetonautre'));
r = await call('/espace?apercu=autre%40example.com', { cookie: ck });
check('client : le paramètre d’aperçu est ignoré', (await text(r)).includes('client@example.com') && !(await call('/espace?apercu=autre%40example.com', { cookie: ck }).then(text)).includes('jetonautre'));
r = await call('/', { cookie: ckIssuer });
check('racine, émetteur : vers /suivi', r.status === 302 && r.headers.get('location') === '/suivi');
r = await call('/', { cookie: ck });
check('racine, client : vers /espace', r.status === 302 && r.headers.get('location') === '/espace');
r = await call('/');
check('racine, sans session : vers /connexion', r.status === 302 && r.headers.get('location') === '/connexion');
r = await call('/o/jetonclient000000001', { cookie: ckIssuer });
h = await text(r);
check('émetteur sur une page : aperçu, sans mesure', h.includes('Aperçu de l’émetteur'));
check('fil d’Ariane, émetteur : « Suivi des documents » puis le devis', (h.match(/<nav class="fil"[^]*?<\/nav>/) || [''])[0].includes('<a href="/suivi">Suivi des documents</a>'));
r = await call('/espace/pdf/jetonautre0000000001/1', { cookie: ckIssuer });
check('émetteur : tout PDF scellé', r.status === 200);

// 6b. Reader: read-only page, which follows the signature of the signer's page
r = await call('/o/jetonlecteur00000001');
h = await text(r);
check('lecteur, devis signé : état signé, sans « Signer », PDF scellé par sa page', h.includes('Devis signé le 29/09/2026.') && !h.includes('data-signer') && h.includes('href="/espace/pdf/jetonlecteur00000001/1"'));
r = await call('/o/jetonlecteur00000002');
h = await text(r);
check('lecteur, devis à signer : en attente, sans lien de signature', h.includes('En attente de sa signature.') && !h.includes('data-signer') && !h.includes('parapheur.example') && h.includes('pour lecture'));
await call('/connexion/code', { method: 'POST', fields: { email: 'lecteur@example.com' } });
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'lecteur@example.com', code: lastCode() } });
const ckReader = `suivi_session=${sessionOf(r)}`;
check('lecteur : connexion par code, vers son espace', r.status === 302 && r.headers.get('location') === '/espace');
r = await call('/espace', { cookie: ckReader });
h = await text(r);
check('lecteur : espace avec l’état du signataire, sans « Signer »', h.includes('signé le 29/09/2026') && h.includes('en attente de signature') && !h.includes('>Signer</a>'));
r = await call('/espace/pdf/jetonlecteur00000001/1', { cookie: ckReader });
check('lecteur : devis scellé servi par sa propre page', r.status === 200 && (await text(r)).includes('envelope_item_devis'));
r = await call('/espace/pdf/jetonlecteur00000002/1', { cookie: ckReader });
check('lecteur : devis pas encore signé, pas de PDF scellé', r.status === 404);
r = await call('/espace/pdf/jetonclient000000001/1', { cookie: ckReader });
check('lecteur : PDF demandé par la page du signataire, renvoi vers la sienne', r.status === 302 && r.headers.get('location') === '/espace/pdf/jetonlecteur00000001/1');
r = await call('/espace/pdf/jetonautre0000000001/1', { cookie: ckReader });
check('lecteur : PDF d’un autre devis refusé', r.status === 403);
r = await call('/suivi', { cookie: ckIssuer });
h = (await text(r)).split('<tr').find((x) => x.includes('href="/suivi/jetonlecteur00000001"')) || '';
check('suivi : lecteur signalé, signature du signataire reprise', h.includes(' · lecteur</span>') && h.includes('aria-label="Signé le 29/09'));

// 6c. "Copie" (Cc) line and invitations
async function inviteCall(content, { cookie, origin = ORIGIN } = {}) {
  const headers = new Headers({ 'content-type': 'text/plain' });
  if (cookie) headers.set('cookie', cookie);
  if (origin) headers.set('origin', origin);
  const pending = [];
  const r = await worker.fetch(new Request(ORIGIN + '/api/inviter', { method: 'POST', headers, body: JSON.stringify(content) }), env, { waitUntil: (x) => pending.push(x) });
  await Promise.all(pending);
  return { statut: r.status, d: await r.json().catch(() => ({})) };
}
const copy = (h) => (h.match(/<span class="lecteurs-noms">([^<]*)<\/span>/) || [])[1];
h = await text(await call('/o/jetonclient000000001'));
check('signataire : « (vous) », ligne « Lecteurs », bouton d’invitation', copy(h) === 'Lecteur' && h.includes('Signataire\u202f: Client, DGA (vous)') && h.includes('Client, directeur général adjoint') && !h.includes('Hugo') && h.includes('inviter-ouvrir') && h.includes('id="inviter"'));
h = await text(await call('/o/jetonclient000000002'));
check('signataire sans option : « Copie », pas d’invitation', copy(h) === 'Lecteur' && !h.includes('inviter-ouvrir'));
h = await text(await call('/o/jetonlecteur00000001'));
check('lecteur : « Lecteurs » avec « (vous) », signataire nommé, pas d’invitation', copy(h) === 'Lecteur (vous)' && h.includes('Signataire') && !h.includes('Signataire\u202f: Client, DGA (vous)') && h.includes('Client, directeur général adjoint') && !h.includes('Hugo') && !h.includes('inviter-ouvrir'));
h = await text(await call('/o/jetonclient000000001', { cookie: ckIssuer }));
check('aperçu de l’émetteur : pas d’invitation, pas de « (vous) »', !h.includes('inviter-ouvrir') && !h.includes('(vous)'));

const beforeInv = emails.length;
let v = await inviteCall({ t: 'jetonclient000000001', nom: '  Marc\nTest<b> ', email: 'Marc@Example.com' });
const jeanRow = db.prepare("SELECT * FROM destinataire WHERE email = 'marc@example.com'").get();
check('invitation : acceptée, nom nettoyé', v.statut === 200 && v.d.ok && v.d.nom === 'Marc Testb', JSON.stringify(v));
check('invitation : page de lecture rattachée et tracée', jeanRow && jeanRow.page_signataire === 'jetonclient000000001' && jeanRow.invite_par === 'jetonclient000000001' && jeanRow.nom === 'Marc Testb — sécurité' && !jeanRow.lien_securite);
const mail = emails.at(-1);
check('invitation : un e-mail, au bon destinataire', emails.length === beforeInv + 1 && mail.recipients.to[0].email === 'marc@example.com');
check('invitation, devis ouvert par le lien seul : lien de sa page, hôte nommé, rien de tapé par le signataire', mail.bodyText.includes(`/o/${jeanRow.jeton}`) && !mail.bodyText.includes('/document/') && mail.bodyText.includes('Client a partagé avec vous') && !mail.bodyText.includes('Marc') && !mail.bodyHtml.includes('Marc'));
check('invitation : objet, désabonnement propre, gabarit', mail.subject === 'Client a partagé un document avec vous' && mail.headerFields?.['List-Unsubscribe'] === '<https://maroquin.example.org/desabonnement>' && mail.bodyHtml.includes('border-top:4px solid #1b3a8f') && !mail.bodyText.includes('un code'));
check('invitation : lien titré, adresse invisible, sans « lien personnel »', !mail.bodyText.includes('personnel') && mail.bodyHtml.includes('>Lire le document</a>') && (mail.bodyHtml.match(/maroquin/g) || []).length === 1);
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Marc Test', email: 'marc@example.com' });
check('invitation : doublon refusé', v.statut === 409 && v.d.raison === 'deja');
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Moi', email: 'client@example.com' });
check('invitation : le signataire lui-même refusé', v.d.raison === 'deja');
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Ailleurs', email: 'x@autre.test' });
check('invitation : toute adresse, quel que soit le domaine', v.statut === 200 && v.d.ok);
v = await inviteCall({ t: 'jetonclient000000001', nom: 'É', email: 'y@example.com' });
check('invitation : nom trop court refusé', v.d.raison === 'nom');
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Émetteur', email: 'emetteur@example.com' });
check('invitation : adresse d’émetteur refusée', v.d.raison === 'adresse');
v = await inviteCall({ t: 'jetonclient000000002', nom: 'Sans option', email: 'z@example.com' });
check('invitation : page sans option refusée', v.statut === 403 && v.d.raison === 'ferme');
db.prepare("UPDATE destinataire SET peut_inviter = 1 WHERE jeton = 'jetonlecteur00000002'").run();
v = await inviteCall({ t: 'jetonlecteur00000002', nom: 'Par un lecteur', email: 'z@example.com' });
check('invitation : un lecteur ne peut pas inviter', v.statut === 403 && v.d.raison === 'ferme');
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Par l’émetteur', email: 'z@example.com' }, { cookie: ckIssuer });
check('invitation : refusée à l’émetteur connecté', v.statut === 403);
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Ailleurs', email: 'z@example.com' }, { origin: 'https://evil.example' });
check('invitation : origine étrangère refusée', v.statut === 403);
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Panne', email: 'echec@example.com' });
check('invitation : envoi en échec, page effacée', v.statut === 502 && !db.prepare("SELECT 1 FROM destinataire WHERE email = 'echec@example.com'").get());
for (const x of ['a', 'b', 'c']) await inviteCall({ t: 'jetonclient000000001', nom: `Collègue ${x}`, email: `${x}@example.com` });
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Sixième', email: 'f@example.com' });
check('invitation : cinq au plus par page', v.statut === 429 && v.d.raison === 'limite');
h = await text(await call('/o/jetonclient000000001'));
check('« Lecteurs » : les invités à la suite', copy(h) === 'Lecteur, Marc Testb, Ailleurs, Collègue a, Collègue b, Collègue c');
h = await text(await call(`/o/${jeanRow.jeton}`));
check('page de l’invité : lecture seule, état signé', h.includes('Devis signé le 29/09/2026.') && !h.includes('data-signer') && copy(h).includes('Marc Testb'));

h = await text(await call('/suivi', { cookie: ckIssuer }));
const pos = (j) => h.indexOf(`href="/suivi/${j}"`);
check('suivi : chaque lecteur sous son signataire', pos('jetonclient000000002') < pos('jetonlecteur00000002') && pos('jetonlecteur00000002') < pos('jetonclient000000001') && pos('jetonclient000000001') < pos('jetonlecteur00000001') && pos('jetonlecteur00000001') < pos(jeanRow.jeton));
check('suivi : invité par le signataire', /mailto:marc@example\.com"[^>]*>Marc Testb<\/a> · lecteur · invité par Client<\/span>/.test(h));
h = await text(await call('/suivi/jetonclient000000001', { cookie: ckIssuer }));
check('détail du signataire : ses lecteurs et l’option', h.includes('<h2>Lecteurs</h2>') && h.includes(`href="/suivi/${jeanRow.jeton}"`) && h.includes('permises'));
r = await call(`/suivi/${jeanRow.jeton}`, { cookie: ckIssuer });
h = await text(r);
check('détail d’un lecteur : formulaire de retrait, qui peut partir', h.includes(`action="/suivi/${jeanRow.jeton}/retirer"`) && /form-action 'self'/.test(r.headers.get('content-security-policy')));
r = await call(`/suivi/${jeanRow.jeton}/retirer`, { method: 'POST', fields: {} });
check('retrait : refusé sans session', r.status === 403 && !db.prepare('SELECT retire_le FROM destinataire WHERE jeton = ?').get(jeanRow.jeton).retire_le);
r = await call(`/suivi/${jeanRow.jeton}/retirer`, { method: 'POST', fields: {}, cookie: ckIssuer, origin: 'https://evil.example' });
check('retrait : origine étrangère refusée', r.status === 403);
r = await call(`/suivi/jetonclient000000001/retirer`, { method: 'POST', fields: {}, cookie: ckIssuer });
check('retrait : jamais la page d’un signataire', r.status === 404);
r = await call(`/suivi/${jeanRow.jeton}/retirer`, { method: 'POST', fields: {}, cookie: ckIssuer });
h = await text(r);
check('retrait : d’abord une page qui dit l’effet, rien de fait', r.status === 200 && h.includes('Son lien ne mènera plus nulle part et ses sessions seront fermées.')
  && h.includes('name="etape" value="retirer"') && h.includes(`href="/suivi/${jeanRow.jeton}">Annuler</a>`) && !db.prepare('SELECT retire_le FROM destinataire WHERE jeton = ?').get(jeanRow.jeton).retire_le);
r = await call(`/suivi/${jeanRow.jeton}/retirer`, { method: 'POST', fields: { etape: 'retirer' }, cookie: ckIssuer });
check('retrait : fait, retour au détail', r.status === 302 && r.headers.get('location') === `/suivi/${jeanRow.jeton}` && Boolean(db.prepare('SELECT retire_le FROM destinataire WHERE jeton = ?').get(jeanRow.jeton).retire_le));
check('retiré : sa page n’existe plus', (await call(`/o/${jeanRow.jeton}`)).status === 404);
const time = await worker.fetch(new Request(ORIGIN + '/api/temps', { method: 'POST', body: JSON.stringify({ t: jeanRow.jeton, v: 'abcdefghijkl', d: { resume: 1000 } }) }), env, { waitUntil: () => {} });
check('retiré : plus aucune mesure', time.status === 404);
check('retiré : plus de PDF scellé, même pour l’émetteur', (await call(`/espace/pdf/${jeanRow.jeton}/1`, { cookie: ckIssuer })).status === 404);
check('retiré : absent de son espace', !(await text(await call('/espace?apercu=jean%40example.com', { cookie: ckIssuer }))).includes(jeanRow.jeton));
check('retiré : sorti de la ligne « Copie »', !copy(await text(await call('/o/jetonclient000000001'))).includes('Marc'));
h = await text(await call('/suivi', { cookie: ckIssuer }));
check('suivi : lecteur retiré signalé', /mailto:marc@example\.com"[^>]*>Marc Testb<\/a> · lecteur · invité par Client · retiré le/.test(h));
const jean = h.split('<tr').find((x) => x.includes(`href="/suivi/${jeanRow.jeton}"`)) || '';
check('suivi : lecteur retiré, ni document ni espace, le détail seul', jean.includes('>détail</a>') && !jean.includes('href="/o/') && !jean.includes('/espace?apercu='));

// 6d. Client area: identity and roles. Sign-in required and invitations, set by the issuer
h = await text(await call('/espace', { cookie: ck }));
check('espace : identité dans la barre, avec déconnexion', /<span class="identite"><strong>Client<\/strong><span class="adr"> · client@example\.com<\/span><\/span><a class="btn" href="\/deconnexion">Se déconnecter<\/a>/.test(h));
check('espace : signataire et lecteurs sous l’offre, « (vous) »', /Signataire : Client \(vous\)<br>Lecteurs : Lecteur, Ailleurs, Collègue a/.test(h) && !h.includes('Marc Testb'));
h = await text(await call('/espace', { cookie: ckReader }));
check('espace du lecteur : « (vous) » parmi les lecteurs', /Signataire : Client<br>Lecteurs : Lecteur \(vous\)/.test(h));
h = await text(await call('/espace?apercu=client%40example.com', { cookie: ckIssuer }));
check('aperçu de l’espace : pas d’identité du client dans la barre', !h.includes('class="identite"'));
h = await text(await call('/suivi', { cookie: ckIssuer }));
check('suivi : identité de l’émetteur dans la barre', h.includes('<strong>Camille Martin</strong>'));
h = await text(await call('/suivi/jetonclient000000001', { cookie: ckIssuer }));
check('détail : réglages du devis', h.includes('<h2>Réglages</h2>') && h.includes('Exiger la connexion') && h.includes('Fermer les invitations'));

const setting = (pageToken, fields, options = {}) => call(`/suivi/${pageToken}/reglage`, { method: 'POST', fields: fields, ...options });
check('réglage : refusé sans session', (await setting('jetonclient000000001', { reglage: 'acces', valeur: '1' })).status === 403);
check('réglage : origine étrangère refusée', (await setting('jetonclient000000001', { reglage: 'acces', valeur: '1' }, { cookie: ckIssuer, origin: 'https://evil.example' })).status === 403);
check('réglage : invitations refusées sur la page d’un lecteur', (await setting('jetonlecteur00000001', { reglage: 'invitations', valeur: '1' }, { cookie: ckIssuer })).status === 400);
r = await setting('jetonlecteur00000001', { reglage: 'acces', valeur: '1' }, { cookie: ckIssuer });
const group = (col) => db.prepare(`SELECT MIN(${col}) AS a, MAX(${col}) AS b FROM destinataire WHERE COALESCE(page_signataire, jeton) = 'jetonclient000000001'`).get();
check('réglage : connexion exigée pour tout le devis, même réglée depuis un lecteur', r.status === 302 && group('acces_verifie').a === 1);
r = await call('/o/jetonclient000000001');
check('connexion exigée : sans session, vers la connexion, retour sur la page', r.status === 302 && r.headers.get('location') === '/connexion?retour=%2Fo%2Fjetonclient000000001');
check('connexion exigée : la session du destinataire ouvre la page', (await call('/o/jetonclient000000001', { cookie: ck })).status === 200);
r = await call('/o/jetonclient000000001', { cookie: ckReader });
check('connexion exigée : un autre lecteur du devis va vers sa propre page', r.status === 302 && r.headers.get('location') === '/o/jetonlecteur00000001');
r = await call('/o/jetonclient000000001/lecture', { cookie: ckReader });
check('connexion exigée : ses mesures aussi', r.status === 302 && r.headers.get('location') === '/o/jetonlecteur00000001/lecture');
db.prepare("UPDATE destinataire SET acces_verifie = 1 WHERE jeton = 'jetonautre0000000001'").run();
check('connexion exigée : une adresse hors du devis est refusée', (await call('/o/jetonautre0000000001', { cookie: ck })).status === 403);
db.prepare("UPDATE destinataire SET acces_verifie = 0 WHERE jeton = 'jetonautre0000000001'").run();
check('connexion exigée : le lecteur ouvre sa propre page', (await call('/o/jetonlecteur00000001', { cookie: ckReader })).status === 200);
r = await call('/o/jetonclient000000001', { cookie: ckIssuer });
check('connexion exigée : l’émetteur, en aperçu', r.status === 200 && (await text(r)).includes('Aperçu de l’émetteur'));
check('connexion exigée : les mesures aussi', (await call('/o/jetonclient000000001/lecture')).status === 302);
const noSession = await worker.fetch(new Request(ORIGIN + '/api/choix', { method: 'POST', body: JSON.stringify({ t: 'jetonclient000000001', choix: 'accord' }) }), env, { waitUntil: () => {} });
check('connexion exigée : aucune mesure sans session', noSession.status === 401);
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Sans session', email: 'ss@example.com' });
check('connexion exigée : pas d’invitation sans session', v.statut === 401);
v = await inviteCall({ t: 'jetonclient000000001', nom: 'Hérité', email: 'h@example.com' }, { cookie: ck });
check('connexion exigée : l’invité en hérite, son e-mail le prévient', v.statut === 200 && db.prepare("SELECT acces_verifie AS a FROM destinataire WHERE email = 'h@example.com'").get().a === 1 && emails.at(-1).bodyText.includes('La page vous demandera un code, envoyé à cette adresse.') && emails.at(-1).bodyText.includes('/document/D-209901-11'));
check('connexion exigée : la page de connexion le dit', (await text(await call('/connexion?retour=%2Fo%2Fjetonclient000000001'))).includes('Ce document demande une connexion'));
await call('/connexion/code', { method: 'POST', fields: { email: 'lecteur@example.com', retour: '/o/jetonlecteur00000001' } });
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'lecteur@example.com', code: lastCode(), retour: '/o/jetonlecteur00000001' } });
check('connexion exigée : après le code, retour sur la page', r.status === 302 && r.headers.get('location') === '/o/jetonlecteur00000001');
h = await text(await call('/suivi', { cookie: ckIssuer }));
check('suivi : « connexion exigée » sur la ligne du signataire', /mailto:client@example\.com"[^>]*>Client<\/a> · signataire · connexion exigée/.test(h));
check('suivi : « connexion exigée » aussi sur la ligne du lecteur', /mailto:lecteur@example\.com"[^>]*>Lecteur<\/a> · lecteur · connexion exigée/.test(h));
r = await setting('jetonclient000000001', { reglage: 'acces', valeur: '0' }, { cookie: ckIssuer });
check('réglage : retour à l’ouverture par le lien seul', r.status === 302 && group('acces_verifie').b === 0 && (await call('/o/jetonclient000000001')).status === 200);
r = await setting('jetonclient000000001', { reglage: 'invitations', valeur: '0' }, { cookie: ckIssuer });
check('réglage : invitations fermées', r.status === 302 && !(await text(await call('/o/jetonclient000000001'))).includes('inviter-ouvrir'));

// 6e. Fixed address of a quote: /document/D-<n°>
r = await call('/document/D-209901-11');
check('document : sans session, vers la connexion et retour sur le document', r.status === 302 && r.headers.get('location') === '/connexion?retour=%2Fdocument%2FD-209901-11');
r = await call('/document/D-209901-11', { cookie: ck });
check('document : le signataire va vers sa page', r.status === 302 && r.headers.get('location') === '/o/jetonclient000000001');
r = await call('/document/D-209901-12', { cookie: ck });
check('document : l’autre devis, vers son autre page', r.status === 302 && r.headers.get('location') === '/o/jetonclient000000002');
r = await call('/document/D-209901-11', { cookie: ckReader });
check('document : un lecteur va vers sa propre page', r.status === 302 && r.headers.get('location') === '/o/jetonlecteur00000001');
r = await call('/document/D-209901-11', { cookie: ckIssuer });
check('document : l’émetteur, vers le suivi', r.status === 302 && r.headers.get('location') === '/suivi');
check('document : numéro inconnu', (await call('/document/D-209999-9', { cookie: ck })).status === 404);
db.prepare("INSERT INTO destinataire (jeton, nom, offre, pdf_securite, cree_le, email) VALUES ('jetondocument0000001', 'Doc — sécurité', 'securite', '/f/x/Devis-209901-11.pdf', '2026-09-30T11:00:00Z', 'doc@example.com')").run();
await call('/connexion/code', { method: 'POST', fields: { email: 'doc@example.com', retour: '/document/D-209901-12' } });
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'doc@example.com', code: lastCode(), retour: '/document/D-209901-12' } });
const ckD = `suivi_session=${sessionOf(r)}`;
check('document : après le code, retour sur le document', r.status === 302 && r.headers.get('location') === '/document/D-209901-12');
check('document : un devis qui ne lui est pas adressé est refusé', (await call('/document/D-209901-12', { cookie: ckD })).status === 403);
check('document : le sien l’ouvre', (await call('/document/D-209901-11', { cookie: ckD })).headers.get('location') === '/o/jetondocument0000001');

// 7. Limits and refusals
const before = emails.length;
for (let i = 0; i < 4; i++) await call('/connexion/code', { method: 'POST', fields: { email: 'autre@example.com' } });
check('limite par adresse : 3 envois sur 4 demandes', emails.length - before === 3, `${emails.length - before}`);
db.exec("DELETE FROM envoi_code WHERE email = 'autre@example.com'");
await call('/connexion/code', { method: 'POST', fields: { email: 'autre@example.com' } });
let n = 0;
let last;
for (let i = 0; i < 5; i++) {
  last = await call('/connexion/verifier', { method: 'POST', fields: { email: 'autre@example.com', code: '999999' === lastCode() ? '888888' : '999999' } });
  n++;
}
check('5 essais faux : code détruit, même message', (await text(last)).includes(MSG) && !db.prepare("SELECT 1 FROM code_connexion WHERE email = 'autre@example.com'").get());
db.exec("DELETE FROM envoi_code WHERE email = 'autre@example.com'");
await call('/connexion/code', { method: 'POST', fields: { email: 'autre@example.com' } });
db.exec("UPDATE code_connexion SET expire = 0 WHERE email = 'autre@example.com'");
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'autre@example.com', code: lastCode() } });
check('code expiré : refusé, même message', r.status === 400 && (await text(r)).includes(MSG));
r = await call('/connexion/code', { method: 'POST', fields: { email: 'client@example.com' }, origin: 'https://evil.example' });
check('origine étrangère : refusée', r.status === 403);
r = await call('/connexion/code', { method: 'POST', fields: { email: 'pas-une-adresse' } });
check('adresse invalide : refusée', r.status === 400);
const t = Math.floor(Date.now() / 1000);
for (let i = 0; i < SENDS_PER_HOUR; i++) db.prepare('INSERT INTO envoi_code (email, a, envoye) VALUES (?, ?, 1)').run(`x${i}@example.com`, t - 60);
const outcome = await requestCode(env, 'client@example.com', { roleOf: roleOf, send: async () => { throw new Error('ne doit pas partir'); } });
check('plafond global : plus d’envoi', outcome === 'limite-globale', outcome);
db.prepare("INSERT INTO destinataire (jeton, nom, cree_le, email) VALUES ('jetonpiege0000000001', 'Piège', '2026-09-29', 'emetteur@example.com')").run();
check('adresse d’émetteur dans une page : reste émetteur', (await roleOf(env, 'emetteur@example.com')) === 'emetteur');

// Styled not-found page; button on the signed page
r = await call('/nimporte/quoi');
h = await text(r);
check('page inconnue : notre page introuvable, avec « Vos documents »', r.status === 404 && h.includes('Cette page n’existe pas') && h.includes('href="/espace"'));
r = await call('/ecrin.css');
check('fichier statique : servi', r.status === 200);
r = await call('/o/jetonclient000000001', { cookie: ck });
h = await text(r);
check('page signée : « Devis signé » vers le PDF scellé, dans l’espace', h.includes('href="/espace/pdf/jetonclient000000001/1"') && h.includes('Devis signé') && !h.includes('>Devis PDF<'));
check('page signée : montant et date de signature en une ligne, sans tuiles', h.includes('class="montant"') && h.includes('Devis signé le 29/09/2026.') && !h.includes('tuiles'));
r = await call('/o/jetonclient000000002', { cookie: ck });
check('page à signer : validité dans la ligne du montant', (await text(r)).includes('Devis valable jusqu’au 29/10/2026.'));

// Unsubscribe: nothing to disable, no write
const rows = () => db.prepare("SELECT (SELECT COUNT(*) FROM envoi_code) + (SELECT COUNT(*) FROM code_connexion) + (SELECT COUNT(*) FROM journal_connexion) AS n").get().n;
const before2 = rows();
r = await worker.fetch(new Request(ORIGIN + '/desabonnement', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' }), env, { waitUntil: () => {} });
check('désabonnement en un clic (POST) : 200, aucune écriture', r.status === 200 && rows() === before2);
r = await call('/desabonnement');
check('désabonnement (GET) : une ligne d’explication', r.status === 200 && (await text(r)).includes('Rien à désactiver'));

// Retention periods
db.prepare("INSERT INTO journal_connexion (email, moyen, a) VALUES ('ancien@example.com', 'code', '2020-01-01T00:00:00Z')").run();
db.prepare("INSERT INTO code_connexion (email, empreinte, expire, essais) VALUES ('oublie@example.com', 'x', 1, 0)").run();
db.exec('DELETE FROM envoi_code');
await call('/connexion/code', { method: 'POST', fields: { email: 'client@example.com' } });
r = await call('/connexion/verifier', { method: 'POST', fields: { email: 'client@example.com', code: lastCode() } });
check('journal : entrées de plus d’un an effacées', !db.prepare("SELECT 1 FROM journal_connexion WHERE email = 'ancien@example.com'").get());
check('codes expirés jamais saisis : effacés', !db.prepare("SELECT 1 FROM code_connexion WHERE email = 'oublie@example.com'").get());

// 8. Review of 2026-10-01
// Quote files: never through /f/, always through the page's access guard
r = await call('/f/x/Devis-209901-12.pdf');
check('pièces : /f/ fermé', r.status === 404);
db.exec("UPDATE destinataire SET acces_verifie = 0 WHERE jeton = 'jetonautre0000000001'");
r = await call('/o/jetonautre0000000001/devis.pdf');
check('pièces : devis ouvert par le lien seul, PDF servi sans session', r.status === 200 && r.headers.get('content-type') === 'application/pdf' && r.headers.get('cache-control') === 'private, no-store' && r.headers.get('x-robots-tag') === 'noindex, nofollow');
db.exec("UPDATE destinataire SET acces_verifie = 1 WHERE COALESCE(page_signataire, jeton) = 'jetonclient000000002'");
r = await call('/o/jetonclient000000002/annexe.png');
check('pièces : devis à connexion exigée, renvoi vers la connexion', r.status === 302 && r.headers.get('location') === '/connexion?retour=%2Fo%2Fjetonclient000000002%2Fannexe.png');
r = await call('/o/jetonclient000000002/signature.png', { cookie: ck });
check('pièces : servies au destinataire de la page', r.status === 200 && r.headers.get('content-type') === 'image/png');
r = await call('/o/jetonclient000000002/devis.pdf', { cookie: ckD });
check('pièces : refusées à une autre adresse', r.status === 403);
h = await text(await call('/o/jetonclient000000002', { cookie: ck }));
check('page : pièces par la page, jamais par /f/', h.includes('href="/o/jetonclient000000002/devis.pdf"') && h.includes('src="/o/jetonclient000000002/devis.png"') && !h.includes('/f/'));
h = await text(await call('/espace', { cookie: ck }));
check('espace : PDF par la page, jamais par /f/', !h.includes('/f/'));

// Measurements: foreign origin refused, even with the session
const measurement = (content, origin) => worker.fetch(new Request(ORIGIN + '/api/choix', { method: 'POST', headers: { cookie: ck, ...(origin ? { origin: origin } : {}) }, body: JSON.stringify(content) }), env, { waitUntil: () => {} });
r = await measurement({ t: 'jetonclient000000002', choix: 'accord' }, 'https://www.example.org');
check('mesure : origine du site vitrine refusée', r.status === 403);
r = await measurement({ t: 'jetonclient000000002', choix: 'accord' }, ORIGIN);
check('mesure : origine de la page admise', r.status === 200);

// Codes: cap over 24 hours, never for the issuer
const neverSend = async () => { throw new Error('ne doit pas partir'); };
db.exec('DELETE FROM envoi_code');
const t0 = Math.floor(Date.now() / 1000);
const outcomes = [];
for (let i = 0; i < 7; i++) outcomes.push(await requestCode(env, 'client@example.com', { roleOf: roleOf, now: t0 - 7 * 3600 + i * 1800, send: async () => {} }));
check('plafond par adresse sur 24 heures : la septième demande refusée', outcomes.slice(0, 6).every((x) => x === 'envoye' || x === 'limite-globale') && outcomes[6] === 'limite-jour', outcomes.join(','));
db.exec('DELETE FROM envoi_code');
// A third party chains requests for a client's address: three codes are sent, the following requests do not count, and the
// client gets one a quarter of an hour later (2026-10-19 review: seven requests locked the address for 24 hours).
const thirdParty = [];
for (let i = 0; i < 7; i++) thirdParty.push(await requestCode(env, 'client@example.com', { roleOf: roleOf, now: t0 + i, send: async () => {} }));
check('tiers : trois codes, puis refus sans compter', thirdParty.slice(0, 3).every((x) => x === 'envoye') && thirdParty.slice(3).every((x) => x === 'limite-adresse'), thirdParty.join(','));
check('tiers : le client obtient son code 15 minutes plus tard', (await requestCode(env, 'client@example.com', { roleOf: roleOf, now: t0 + 901, send: async () => {} })) === 'envoye');
db.exec('DELETE FROM envoi_code');
check('émetteur : jamais de code', (await requestCode(env, 'emetteur@example.com', { roleOf: roleOf, send: neverSend })) === 'emetteur');

// Per-IP-address limit: same page, nothing sent
const limitedEnv = { ...env, LIMITE_CONNEXION: { limit: async () => ({ success: false }) } };
const beforeIp = emails.length;
const rIp = await worker.fetch(new Request(ORIGIN + '/connexion/code', { method: 'POST', headers: { 'cf-connecting-ip': '192.0.2.1', origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' }, body: 'email=client%40example.com' }), limitedEnv, { waitUntil: (x) => x });
check('limite IP : même page, aucun envoi', rIp.status === 200 && (await rIp.text()).includes('vient d’y être envoyé') && emails.length === beforeIp);

// Withdrawn reader: no role left, sessions revoked
db.prepare("INSERT INTO destinataire (jeton, nom, offre, cree_le, email, page_signataire) VALUES ('jetonrevoque00000001', 'Révoqué — BI', 'bi', '2026-10-01T08:00:00Z', 'revoque@example.com', 'jetonclient000000002')").run();
const ckR = (await openSession('revoque@example.com', 'code', env)).split(';')[0];
check('révocation : session valide avant le retrait', (await call('/espace', { cookie: ckR })).status === 200);
await new Promise((ok) => setTimeout(ok, 1100));
r = await call('/suivi/jetonrevoque00000001/retirer', { method: 'POST', fields: { etape: 'retirer' }, cookie: ckIssuer });
check('révocation : retrait fait', r.status === 302);
r = await call('/espace', { cookie: ckR });
check('révocation : session refusée après le retrait', r.status === 302 && r.headers.get('location') === '/connexion?retour=/espace');
check('retiré : plus de rôle, donc plus de code', (await roleOf(env, 'revoque@example.com')) === null);

// Fixed address: the same quote received twice leads to the client area
db.prepare("INSERT INTO destinataire (jeton, nom, offre, cree_le, email, page_signataire) VALUES ('jetondouble000000001', 'Double — BI', 'bi', '2026-10-01T08:00:00Z', 'double@example.com', 'jetonclient000000002')").run();
db.prepare("INSERT INTO destinataire (jeton, nom, offre, cree_le, email) VALUES ('jetondouble000000002', 'Double (essai) — BI', 'bi', '2026-10-01T09:00:00Z', 'double@example.com')").run();
const ckX = (await openSession('double@example.com', 'code', env)).split(';')[0];
r = await call('/document/D-209901-12', { cookie: ckX });
check('document reçu deux fois : vers l’espace', r.status === 302 && r.headers.get('location') === '/espace');

// Sign-in from the fixed address: the explanation is shown
h = await text(await call('/connexion?retour=/document/D-209901-12'));
check('connexion depuis /document : « Ce document demande une connexion »', h.includes('Ce document demande une connexion'));

// Signer of a test page: their name, never Hugo's
h = await text(await call('/o/jetondouble000000002', { cookie: ckX }));
check('signataire lu en base : page d’essai', h.includes('Signataire : Double (vous)') && !h.includes('Hugo'));
h = await text(await call('/o/jetondouble000000001', { cookie: ckX }));
check('page de lecture : signataire de son devis, sans « (vous) »', /Signataire\u202f: Client<span class="lecteurs"/.test(h), h.match(/Signataire[^<]*<[^>]*>/)?.[0]);

// 9. Record retention: 3 years after the last contact, 5 years after the signature, a quote as a whole
const { eraseExpiredRecords } = await import('../src/worker.js');
const ins = db.prepare('INSERT INTO destinataire (jeton, nom, offre, cree_le, email, page_signataire, dernier_contact) VALUES (?, ?, ?, ?, ?, ?, ?)');
ins.run('jetonvieux0000000001', 'Vieux — BI', 'bi', '2022-01-01T00:00:00Z', 'vieux@example.com', null, '2023-01-01T00:00:00Z');
ins.run('jetonvieux0000000002', 'Vieux lecteur — BI', 'bi', '2022-01-01T00:00:00Z', 'vieuxl@example.com', 'jetonvieux0000000001', null);
db.prepare("INSERT INTO visite (id, jeton, debut, fin) VALUES ('visitevieille01', 'jetonvieux0000000002', '2022-02-01T00:00:00Z', '2022-02-01T00:00:00Z')").run();
db.prepare("INSERT INTO choix (jeton, choix, a) VALUES ('jetonvieux0000000002', 'accord', '2022-02-01T00:00:00Z')").run();
ins.run('jetonactif0000000001', 'Actif — BI', 'bi', '2022-01-01T00:00:00Z', 'actif@example.com', null, null);
ins.run('jetonactif0000000002', 'Actif lecteur — BI', 'bi', '2022-01-01T00:00:00Z', 'actifl@example.com', 'jetonactif0000000001', '2025-06-01T00:00:00Z');
ins.run('jetonsigne0000000001', 'Signé — BI', 'bi', '2020-01-01T00:00:00Z', 'signe@example.com', null, '2020-01-01T00:00:00Z');
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe) VALUES ('jetonsigne0000000001', 'signe', '2022-03-01T00:00:00Z', 'envelope_signesigne')").run();
ins.run('jetonsigneancien0001', 'Signé ancien — BI', 'bi', '2019-01-01T00:00:00Z', 'ancien2@example.com', null, null);
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe) VALUES ('jetonsigneancien0001', 'signe', '2020-03-01T00:00:00Z', 'envelope_ancienanc')").run();
db.prepare("INSERT INTO revocation (email, a) VALUES ('vieuxl@example.com', 1)").run();
db.prepare("INSERT INTO revocation (email, a) VALUES ('emetteur.revoque@example.com', ?)").run(Math.floor(new Date('2026-09-30T12:00:00Z').getTime() / 1000));
const exists = (j) => Boolean(db.prepare('SELECT 1 FROM destinataire WHERE jeton = ?').get(j));
const nErased = await eraseExpiredRecords(env, new Date('2026-10-01T12:00:00Z'));
check('conservation : devis non signé, dernier contact il y a plus de 3 ans, effacé en bloc', !exists('jetonvieux0000000001') && !exists('jetonvieux0000000002'));
check('conservation : mesures et accord du devis effacés', !db.prepare("SELECT 1 FROM visite WHERE id = 'visitevieille01'").get() && !db.prepare("SELECT 1 FROM choix WHERE jeton = 'jetonvieux0000000002'").get());
check('conservation : un lecteur récent garde tout le devis', exists('jetonactif0000000001') && exists('jetonactif0000000002'));
check('conservation : signé il y a moins de 5 ans, gardé malgré un vieux contact', exists('jetonsigne0000000001'));
check('conservation : signé il y a plus de 5 ans, effacé avec sa signature', !exists('jetonsigneancien0001') && !db.prepare("SELECT 1 FROM signature WHERE jeton = 'jetonsigneancien0001'").get());
check('conservation : révocation plus vieille que la plus longue session, effacée', !db.prepare("SELECT 1 FROM revocation WHERE email = 'vieuxl@example.com'").get());
check('conservation : révocation récente de l’émetteur, gardée malgré l’absence de fiche', Boolean(db.prepare("SELECT 1 FROM revocation WHERE email = 'emetteur.revoque@example.com'").get()));
check('conservation : pages récentes intactes', exists('jetonclient000000001') && nErased === 3, String(nErased));
db.exec("UPDATE destinataire SET dernier_contact = NULL WHERE email = 'client@example.com'");
await call('/connexion/code', { method: 'POST', fields: { email: 'client@example.com' } });
await call('/connexion/verifier', { method: 'POST', fields: { email: 'client@example.com', code: lastCode() } });
check('conservation : la connexion date le dernier contact', db.prepare("SELECT COUNT(*) AS n FROM destinataire WHERE email = 'client@example.com' AND dernier_contact IS NOT NULL").get().n >= 2);

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
