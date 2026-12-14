// Expired quote (2026-10-20, approved at closing): past "valable jusqu'au" (valid until), neither signature nor
// refusal on the page, and the state shown everywhere: page, tracking page, client area. Forced clock: the Worker reads the
// time as in production, through Date.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { openSession } from '../src/sign-in.js';
import { OFFERS, validUntil, isExpired } from '../src/content.js';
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
  const c = { jeton: pageToken, nom: name, offre: offer, cree_le: '2026-09-28T10:00:00Z', ...fields };
  const k = Object.keys(c);
  db.prepare(`INSERT INTO destinataire (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...Object.values(c));
};
page('jetondevisechu000001', 'Hugo Bernard — sécurité', 'securite',
  { lien_securite: 'https://parapheur.example/sign/echutoken0001', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com', acces_verifie: 1 });
page('jetondevisechulect01', 'Claire Durand — sécurité', 'securite',
  { pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'claire@example.com', page_signataire: 'jetondevisechu000001' });
page('jetondevissigne00001', 'Hugo Bernard — BI', 'bi',
  { lien_bi: 'https://parapheur.example/sign/signetoken001', pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'hugo@example.com' });
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe) VALUES ('jetondevissigne00001', 'signe', '2026-10-27T09:00:00Z', 'envelope_signe0000001')").run();
page('jetondevisrefuse0001', 'Hugo Bernard — planning v1.2', 'planning',
  { lien: 'https://parapheur.example/sign/refusetoken01', pdf: '/f/x/Devis-209902-21.pdf', email: 'hugo@example.com' });
db.prepare("INSERT INTO signature (jeton, statut, a, enveloppe, motif) VALUES ('jetondevisrefuse0001', 'refuse', '2026-10-15T09:00:00Z', 'envelope_refuse000001', 'Budget')").run();
page('jetonaccordechu00001', 'Paul Exemple — confidentialité', 'confidentialite',
  { lien: 'https://parapheur.example/sign/accordtoken01', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', enveloppe: 'envelope_accord000001', email: 'paul@example.com' });
db.prepare("INSERT INTO signature_emetteur (enveloppe, a) VALUES ('envelope_accord000001', '2026-10-01T10:00:00Z')").run();

globalThis.fetch = async (url) => { throw new Error(`appel inattendu : ${url}`); };
const env = {
  ISSUER,
  DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) },
  SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com',
};
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';
async function read(path, cookie) {
  const pending = [];
  const headers = new Headers(cookie ? { cookie } : {});
  const r = await worker.fetch(new Request(ORIGIN + path, { headers, redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r.text();
}
const ckIssuer = (await openSession('emetteur@example.com', 'google', env)).split(';')[0];
const ckH = (await openSession('hugo@example.com', 'code', env)).split(';')[0];
const status = (h) => (h.match(/<span class="etat">(.*?)<\/span>/) || [])[1] || '';
const F = ' ';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Expiry: end of the validity day, Paris time, summer and winter alike
check('échéance : 29/10/2026, fin du jour à Paris, en heure d’hiver', validUntil(OFFERS.securite).toISOString() === '2026-10-29T23:00:00.000Z');
check('échéance : en heure d’été, une heure plus tôt en UTC', validUntil({ valide: '15/07/2026' }).toISOString() === '2026-07-15T22:00:00.000Z');
check('échéance : un accord n’en a pas', validUntil(OFFERS.confidentialite) === null && !isExpired(OFFERS.confidentialite, new RealDate('2030-01-01')));
check('échéance : la dernière seconde du 29/10 compte encore', !isExpired(OFFERS.securite, new RealDate('2026-10-29T22:59:59Z')) && isExpired(OFFERS.securite, new RealDate('2026-10-29T23:00:00Z')));

// 2. Before expiry: nothing changes
a('2026-10-29T22:59:59Z');
let h = await read('/o/jetondevisechu000001', ckH);
check('veille : « Signer ici », refus, valable jusqu’au 29/10', h.includes('>Signer ici</a>') && h.includes('data-refuser') && h.includes('Devis valable jusqu’au 29/10/2026.')
  && h.includes('<span class="ct">À signer</span>'));

// 3. After expiry: signing closed, the state shown everywhere
a('2026-10-29T23:00:00Z');
h = await read('/o/jetondevisechu000001', ckH);
check('échu : ni « Signer ici », ni refus, ni panneau, ni bouton de la barre', !h.includes('>Signer ici</a>') && !h.includes('data-refuser') && !h.includes('<dialog id="signature"')
  && !h.includes('class="btn signer"') && !h.includes('echutoken0001'));
check('échu : bandeau, cadre, barre', h.includes('Devis échu le 29/10/2026.') && h.includes(`<p class="attente">Devis échu le 29/10/2026${F}: signature close.</p>`) && status(h) === 'Échu', status(h));
check('échu : une adresse pour un nouveau devis, plus de notes ni d’aide sur la signature', h.includes('Pour un nouveau devis, écrivez à <a href="mailto:issuer@example.org">')
  && !h.includes('La signature se fait en ligne') && !h.includes('/aide/signature'));
check('échu : le PDF d’origine reste lisible', h.includes('href="/o/jetondevisechu000001/devis.pdf"'));
h = await read('/o/jetondevisechulect01');
check('lecteur : échu aussi', status(h) === 'Échu' && h.includes(`Devis échu le 29/10/2026${F}: signature close.`) && !h.includes('En attente de sa signature.'));
h = await read('/o/jetondevisechu000001', ckIssuer);
check('aperçu de l’émetteur : « Échu »', status(h) === 'Échu' && h.includes('Devis échu le 29/10/2026.'));
h = await read('/o/jetondevissigne00001');
check('devis signé avant l’échéance : reste signé', h.includes('Devis signé le 27/10/2026.') && status(h) === 'Signé');
h = await read('/o/jetondevisrefuse0001');
check('devis refusé : reste refusé, adresse pour reprendre', status(h) === 'Refusé' && h.includes('Pour reprendre la discussion, écrivez à <a href="mailto:issuer@example.org">'));
a('2027-03-01T10:00:00Z');
h = await read('/o/jetonaccordechu00001');
check('accord : jamais échu', !h.includes('échu') && h.includes('>Signer ici</a>'));
a('2026-10-30T08:00:00Z');

// 4. Tracking page and client area
h = await read('/suivi', ckIssuer);
const row = (pageToken) => h.split('<tr').find((x) => x.includes(`href="/suivi/${pageToken}"`)) || '';
check('suivi : « échu », date au survol', row('jetondevisechu000001').includes('<span title="Échu le 29/10/2026">échu</span>'));
check('suivi : le signé et le refusé gardent leur état', row('jetondevissigne00001').includes('class="coche"') && row('jetondevisrefuse0001').includes('>refusé</span>'));
db.prepare("INSERT INTO visite (id, jeton, debut, fin) VALUES ('visiteechu01', 'jetondevisechu000001', '2026-10-20T09:00:00Z', '2026-10-20T09:05:00Z')").run();
h = await read('/suivi/jetondevisechu000001', ckIssuer);
check('détail du suivi : la signature dit « échu »', h.includes('<h2>Signature</h2>\n<p>Échu le 29/10/2026, sans signature.</p>'));
h = await read('/espace', ckH);
const clientAreaRow = h.split('<tr').find((x) => x.includes('Sauvegardes et reprise')) || '';
check('espace : « échu le 29/10/2026 », plus de « Signer »', clientAreaRow.includes('échu le 29/10/2026') && clientAreaRow.includes('href="/o/jetondevisechu000001">Cybersécurité\u00a0– Sauvegardes et reprise d’activité</a>') && !clientAreaRow.includes('>Signer</a>'));

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
