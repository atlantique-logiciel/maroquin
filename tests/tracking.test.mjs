// Issuer's tracking page, 2026-11-30:
// a logo for each client, the filter keys on each row, the filter bar and its script, the bands per document.
// Direct rendering of renderTracking, date passed as an argument: nothing depends on the clock. Then the route, whole Worker.
import { DOCS, documentFile } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { OFFERS } from '../src/content.js';
import { clientKey, logoOf } from '../src/clients.js';
import { views } from '../src/views.js';
import { locale } from '../src/i18n.js';
import { openSession } from '../src/sign-in.js';
import { ISSUER } from './identity.mjs';

const V = views(locale('fr', { ISSUER }));

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };
const N = '\u00a0';

// 1. Logos: each client of each document has its own, and its file exists.
const file = documentFile;
const noLogo = Object.entries(OFFERS).filter(([k]) => k !== 'tout').map(([, o]) => o.client)
  .filter((c) => !c || !logoOf(c) || !existsSync(file(logoOf(c)))).map((c) => `${c?.nom} (${logoOf(c)})`);
check('chaque client a son logo, fichier présent dans public/logos', noLogo.length === 0,
  noLogo.length ? `${[...new Set(noLogo)].join(', ')} : le tirer de son site, carré blanc de 96 px, sous /logos/<clé>.png` : '');
check('clé du client : sans accents, en minuscules, mots liés par des tirets',
  clientKey('Travaux Exemple') === 'travaux-exemple' && clientKey('Menuiserie Exemple') === 'menuiserie-exemple' && clientKey('  SARL Été & Cie ') === 'sarl-ete-cie');
check('logo : celui du client d’abord, sinon le fichier de sa clé', logoOf({ nom: 'Groupe Exemple', logo: '/logos/exemple.png' }) === '/logos/exemple.png'
  && logoOf({ nom: 'Travaux Exemple' }) === '/logos/travaux-exemple.png' && logoOf(null) === null);
const tool = readFileSync(new URL('../scripts/maroquin', import.meta.url), 'utf8');
check('outil : même clé, logo vérifié avant toute pièce, catalogue sous le verrou', /def client_key/.test(tool) && /logo du client introuvable/.test(tool)
  && /def put_online/.test(tool) && /lock\.acquire\(/.test(tool) && !/'git', '-C'/.test(tool));

// 2. Rendering: a quote for Exemple, its reader and a withdrawn reader; a signed quote for Travaux; a pending quote for Menuiserie
// Exemple; the agreement of Atelier Exemple, to be signed by the issuer; quote 209901-11, expired on 2026-10-29.
const base = { service: null, invite_par: null, retire_le: null, acces_verifie: 1, cosigne: 0, refuse_le: null, refus_motif: null, invite_par_nom: null,
  signature_statut: null, signature_a: null, signature_motif: null, enveloppe: null, emetteur_signe_le: null, accord: null, ouvertures: 0, derniere: null, ms: 0,
  signature_ouverte: 0, page_signataire: null };
const rows = [
  { ...base, jeton: 'jetonexemple00000001', nom: 'Hugo Bernard — Lien agenda', offre: 'lienagenda', service: 'Direction générale', cree_le: '2026-11-27T10:00:00Z', email: 'hugo@exemple.example' },
  { ...base, jeton: 'jetonexemple00000002', nom: 'Marc Moreau — Lien agenda', offre: 'lienagenda', cree_le: '2026-11-27T10:00:00Z', email: 'marc@exemple.example', page_signataire: 'jetonexemple00000001' },
  { ...base, jeton: 'jetonexemple00000003', nom: 'Claire Durand — Lien agenda', offre: 'lienagenda', cree_le: '2026-11-27T10:00:00Z', email: 'claire@exemple.example', page_signataire: 'jetonexemple00000001', retire_le: '2026-11-28T10:00:00Z' },
  { ...base, jeton: 'jetontrv000000000001', nom: 'Rémi Martin — registre', offre: 'registre', cree_le: '2026-11-14T10:00:00Z', email: 'remi@travaux.example', signature_statut: 'signe', signature_a: '2026-11-20T10:00:00Z' },
  { ...base, jeton: 'jetonmenui0000000001', nom: 'Damien Lambert — paie', offre: 'paie', cree_le: '2026-11-13T10:00:00Z', email: 'damien@menuiserie-exemple.example' },
  { ...base, jeton: 'jetonatelier00000001', nom: 'Paul Exemple — confidentialité', offre: 'confidentialite', cree_le: '2026-10-01T10:00:00Z', email: 'paul@atelier.example', enveloppe: 'envelope_atelier' },
  { ...base, jeton: 'jetonsecurite0000001', nom: 'Hugo Bernard — sécurité', offre: 'securite', cree_le: '2026-09-28T10:00:00Z', email: 'hugo@exemple.example' },
];
const h = V.renderTracking(rows, { identity: { nom: 'Camille Martin', email: 'issuer@example.org' }, now: new Date('2026-11-30T12:00:00Z') });
const table = h.slice(h.indexOf('<table class="suivi">'), h.indexOf('</table>'));
const row = (pageToken) => table.split('<tr').find((x) => x.includes(`href="/suivi/${pageToken}"`)) || '';
const attr = (x, name) => (x.match(new RegExp(`${name}="([^"]*)"`)) || [])[1];

check('logo : Travaux et Menuiserie Exemple ont le leur, au même format que Exemple', row('jetontrv000000000001').includes('<img class="logo-client" src="/logos/travaux-exemple.png"')
  && row('jetonmenui0000000001').includes('<img class="logo-client" src="/logos/menuiserie-exemple.png"') && row('jetonexemple00000001').includes('<img class="logo-client" src="/logos/exemple.png"'));
check('filtres : client, état, rôle et document sur chaque ligne', rows.every(({ jeton: pageToken }) => ['data-client', 'data-etat', 'data-role', 'data-doc', 'data-groupe', 'data-q'].every((a) => attr(row(pageToken), a))));
check('filtres : le client par sa clé', attr(row('jetontrv000000000001'), 'data-client') === 'travaux-exemple' && attr(row('jetonexemple00000002'), 'data-client') === 'groupe-exemple');
const states = Object.fromEntries(rows.map(({ jeton: pageToken }) => [pageToken, attr(row(pageToken), 'data-etat')]));
check('filtres : l’état de la signature tel que la ligne le montre', states.jetontrv000000000001 === 'signe' && states.jetonmenui0000000001 === 'attente'
  && states.jetonatelier00000001 === 'a-signer' && states.jetonsecurite0000001 === 'echu' && states.jetonexemple00000002 === 'attente', JSON.stringify(states));
check('filtres : signataire et lecteurs', attr(row('jetonexemple00000001'), 'data-role') === 'signataire' && attr(row('jetonexemple00000002'), 'data-role') === 'lecteur');
check('filtres : le lecteur retiré garde son gris', /class="[^"]*\blecteur retire\b/.test(row('jetonexemple00000003')));
const q = attr(row('jetonexemple00000002'), 'data-q');
check('recherche : titre, numéro, client, personne, adresse, rôle', ['Lien avec l’agenda partagé', 'Devis 209903-33', 'Groupe Exemple', 'Marc Moreau', 'marc@exemple.example', 'lecteur'].every((m) => q.includes(m)), q);
check('bandes : un document sur deux, ses pages ensemble', !/class="[^"]*\bbande\b/.test(row('jetonexemple00000001')) && !/class="[^"]*\bbande\b/.test(row('jetonexemple00000002'))
  && /class="[^"]*\bbande\b/.test(row('jetontrv000000000001')) && !/class="[^"]*\bbande\b/.test(row('jetonmenui0000000001')));

const bar = h.slice(h.indexOf('<div class="filtres"'), h.indexOf('<div class="defile">'));
check('barre : rendue cachée, le script la montre', bar.startsWith('<div class="filtres" data-filtres hidden>') && h.includes('<script src="/filtre.js" defer></script>')
  && !/<script>/.test(h));
check('barre : le champ et le compte des documents', bar.includes('id="filtre-texte"') && bar.includes(`data-documents="5">5${N}documents</span>`));
const chips = [...bar.matchAll(/<button type="button" class="puce" data-client="([^"]+)"[^>]*>(?:<img src="([^"]+)")?[^]*?<span class="n"> (\d+)<\/span>/g)].map((m) => [m[1], m[2], Number(m[3])]);
check('puces : un client par puce, son logo, ses documents, le plus fourni d’abord', JSON.stringify(chips) === JSON.stringify([
  ['groupe-exemple', '/logos/exemple.png', 2], ['atelier-exemple', '/logos/atelier-exemple.png', 1], ['menuiserie-exemple', '/logos/menuiserie-exemple.png', 1], ['travaux-exemple', '/logos/travaux-exemple.png', 1]]), JSON.stringify(chips));
const stateChips = [...bar.matchAll(/data-etat="([^"]+)"[^>]*>([^<]+)<span class="n"> (\d+)/g)].map((m) => `${m[1]}:${m[2]}:${m[3]}`);
check('puces : les états présents seuls, dans l’ordre, comptés en documents', JSON.stringify(stateChips) === JSON.stringify(['a-signer:À signer par vous:1', 'attente:En attente:2', 'signe:Signés:1', 'echu:Échus:1']), JSON.stringify(stateChips));
check('barre : la case des lecteurs, cochée', bar.includes('<input type="checkbox" id="filtre-lecteurs" checked> Lecteurs'));
check('aucun document : la ligne et son bouton, cachés', h.includes('<p class="petit vide-filtre" data-vide-filtre hidden>Aucun document ne correspond. <button type="button" class="lien" data-tout>Tout afficher</button></p>'));
const singleClient = V.renderTracking(rows.slice(0, 2), { now: new Date('2026-11-30T12:00:00Z') });
check('un seul client : pas de puces de clients, ni de case sans lecteur', !singleClient.includes('data-client="groupe-exemple" aria-pressed') && singleClient.includes('id="filtre-lecteurs"')
  && !V.renderTracking(rows.slice(3, 4)).includes('id="filtre-lecteurs"'));
check('suivi vide : ni barre ni script inutile à l’écran', !V.renderTracking([]).includes('data-filtres'));
const script = readFileSync(new URL('../public/filtre.js', import.meta.url), 'utf8');
check('script : aucun HTML injecté, rien d’envoyé', !/innerHTML|insertAdjacentHTML|fetch\(|sendBeacon|XMLHttpRequest/.test(script));

// 3. The route: the Worker serves the tracking page with its script, under the content policy that only allows our files.
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const query = (sql, args = []) => ({
  bind: (...x) => query(sql, x),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
});
const env = { ISSUER, DB: { prepare: (sql) => query(sql), batch: async (l) => { for (const x of l) await x.run(); } },
  DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) }, SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com' };
globalThis.fetch = async (url) => { throw new Error(`appel inattendu : ${url}`); };
db.prepare('INSERT INTO destinataire (jeton, nom, offre, cree_le, email) VALUES (?, ?, ?, ?, ?)').run('jetontrv000000000001', 'Rémi Martin — registre', 'registre', '2026-11-14T10:00:00Z', 'remi@travaux.example');
const worker = (await import('../src/worker.js')).default;
const cookie = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
const r = await worker.fetch(new Request('https://maroquin.example.org/suivi', { headers: { cookie } }), env, { waitUntil: () => {} });
const page = await r.text();
check('route : le suivi, son script et le logo de Travaux', r.status === 200 && page.includes('<script src="/filtre.js" defer></script>') && page.includes('src="/logos/travaux-exemple.png"'));
// Logos: issuer session only, since they are used only on the tracking page. Open to all, their key would tell who is a client.
const viaCode = (await openSession('emetteur@example.com', 'code', env)).split(';')[0];
const status = async (path, c) => (await worker.fetch(new Request(`https://maroquin.example.org${path}`,
  { headers: c ? { cookie: c } : {}, redirect: 'manual' }), env, { waitUntil: () => {} })).status;
check('logos : 200 pour l’émetteur, 404 sans session ou par code', (await status('/logos/travaux-exemple.png', cookie)) === 200
  && (await status('/logos/travaux-exemple.png')) === 404 && (await status('/logos/travaux-exemple.png', viaCode)) === 404);
check('rôle : une session par code à l’adresse de l’émetteur ne vaut pas émetteur', (await status('/espace?apercu=remi%40travaux.example', viaCode)) !== 200
  && (await status('/espace?apercu=remi%40travaux.example', cookie)) === 200);
check('route : la politique de contenu admet le script, pas de script en ligne', /script-src 'self'/.test(r.headers.get('content-security-policy') || ''));

// 4. Order: two quotes created in the same second for the same signer, like four quotes created on the same day, no longer
// get mixed up. In each group: the signer, the co-signer, created before them, then the reader.
const put = db.prepare('INSERT INTO destinataire (jeton, nom, offre, cree_le, email, page_signataire, cosigne) VALUES (?, ?, ?, ?, ?, ?, ?)');
for (const [offer, x] of [['marge', 'a'], ['cloture', 'b']]) {
  put.run(`jetonsigne${x}0000000001`, 'Hugo Bernard — planning des équipes', offer, '2026-11-02T10:00:00Z', 'h@exemple.example', null, 0);
  put.run(`jetonsecond${x}000000001`, 'Olivier Petit — planning des équipes', offer, '2026-10-23T10:00:00Z', 'o@exemple.example', `jetonsigne${x}0000000001`, 1);
  put.run(`jetonlecteur${x}00000001`, 'Marc Moreau — planning des équipes', offer, '2026-11-02T10:00:00Z', 'm@exemple.example', `jetonsigne${x}0000000001`, 0);
}
const order = [...(await (await worker.fetch(new Request('https://maroquin.example.org/suivi', { headers: { cookie } }), env, { waitUntil: () => {} })).text())
  .matchAll(/href="\/suivi\/(jeton(?:signe|second|lecteur)[ab])/g)].map((m) => m[1]);
const expected = (x) => [`jetonsigne${x}`, `jetonsecond${x}`, `jetonlecteur${x}`];
check('ordre : un groupe d’un seul tenant, signataire, second signataire, lecteur',
  [expected('a').concat(expected('b')), expected('b').concat(expected('a'))].some((o) => JSON.stringify(o) === JSON.stringify(order)), order.join(' '));

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
