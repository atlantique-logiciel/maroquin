// Read measurement in 2027 (2026-10-20): version 2 consent, as a banner, measurements deleted one year after
// the last visit; those taken under version 1 deleted at the end of 2026, as announced. Forced clock, in-memory SQLite database.
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { eraseMeasurements } from '../src/worker.js';
import { ISSUER } from './identity.mjs';
import { locale } from '../src/i18n.js';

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
page('jetonmesuredevis0001', 'Hugo Bernard — sécurité', 'securite', { lien_securite: 'https://parapheur.example/sign/mesuretoken01', pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'h@example.com' });
page('jetonmesureaccord001', 'Paul Exemple — confidentialité', 'confidentialite', { lien: 'https://parapheur.example/sign/mesuretoken02', pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', email: 'o@example.com' });
page('jetonmesureancien001', 'Ancien — BI', 'bi', { pdf_bi: '/f/x/Devis-209901-12.pdf', email: 'a@example.com' });
page('jetonmesuresixmois01', 'Six mois — planning v1.2', 'planning', { pdf: '/f/x/Devis-209902-21.pdf', email: 's@example.com' });
// Version 1: consent and visit on 2026-10-01, under the text that announced deletion at the end of 2026.
db.prepare("INSERT INTO choix (jeton, choix, a) VALUES ('jetonmesuredevis0001', 'accord', '2026-10-01T08:00:00Z'), ('jetonmesureancien001', 'accord', '2026-10-01T08:00:00Z')").run();
db.prepare("INSERT INTO visite (id, jeton, debut, fin) VALUES ('visitev1devis01', 'jetonmesuredevis0001', '2026-10-01T08:00:00Z', '2026-10-01T08:10:00Z'), ('visitev1ancien1', 'jetonmesureancien001', '2026-10-01T08:00:00Z', '2026-10-01T08:10:00Z')").run();
db.prepare("INSERT INTO temps (visite, section, ms) VALUES ('visitev1devis01', 'sec-resume', 5000)").run();
db.prepare("INSERT INTO clic (visite, cible, a) VALUES ('visitev1devis01', 'pdf:securite', '2026-10-01T08:05:00Z')").run();

globalThis.fetch = async (url) => { throw new Error(`appel inattendu : ${url}`); };
const env = { ISSUER, DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) }, SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com' };
const T = locale('fr', env);
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';
async function call(path, { method = 'GET', content } = {}) {
  const pending = [];
  const r = await worker.fetch(new Request(ORIGIN + path, { method: method, headers: { origin: ORIGIN }, body: content, redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r;
}
const post = (route, content) => call(`/api/${route}`, { method: 'POST', content: JSON.stringify(content) });
const count = (sql) => db.prepare(sql).get().n;
const F = ' ';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Version 2 text: every fact of version 1, the one-year deletion, no end date anymore
const text = T.texts.consent.body.join(' ');
check('texte : ce qui est mesuré, la date de l’accord, rien d’autre', text.includes('chaque ouverture, le temps passé sur chaque section, onglet visible seulement, et les liens ouverts')
  && text.includes('La date de votre accord est conservée.') && text.includes(`ni adresse IP, ni navigateur, ni suivi de l’e-mail`));
check('texte : qui voit, combien de temps, sans accord', text.includes('voit ces mesures, et vous aussi') && text.includes('effacées un an après votre dernière visite, ou dès que vous retirez votre accord')
  && text.includes('Sans accord, la page se lit et les devis se signent de la même façon.') && T.texts.consent.bodyAgreement.at(-1) === 'Sans votre accord, la page se lit et se signe de la même façon.');
check('pied : conservation d’un an', T.texts.footer.controller.includes('Mesures conservées dans l’Union européenne un an après la dernière visite.'));
a('2026-10-21T09:00:00Z');
let h = await (await call('/o/jetonmesuredevis0001')).text();
check('page : bandeau non modal, sans focus volé, aucune date de fin', h.includes('<dialog id="consentement" class="bandeau-mesure" aria-labelledby="c-titre">') && !h.includes('autofocus') && !h.includes('31/12/2026'));
const js = readFileSync(new URL('../public/ecrin.js', import.meta.url), 'utf8');
check('script : bandeau ouvert par show(), nouvelle clé, jamais de fenêtre modale', js.includes('dialog.show()') && !js.includes('dialog.showModal()') && js.includes('`ecrin-mesure-${pageToken}`'));
check('script : choix gardé six mois, accord comme refus, puis redemandé', js.includes('const SIX_MONTHS = 183 * 86400_000;') && js.includes('Date.now() - c.a < SIX_MONTHS')
  && !/localStorage\.(get|set)Item\(KEY, '?(accord|refus)/.test(js));

// 2. A version 1 consent no longer counts for a new measurement; a version 2 one does
let r = await post('visite', { t: 'jetonmesuredevis0001', v: 'visitev1refus1' });
check('version 1 : visite nouvelle refusée, le lecteur revoit le bandeau', r.status === 403 && (await r.json()).raison === 'sans accord');
r = await post('choix', { t: 'jetonmesuredevis0001', choix: 'accord' });
check('version 2 : accord rangé avec sa version', r.status === 200 && db.prepare("SELECT version FROM choix WHERE jeton = 'jetonmesuredevis0001' ORDER BY a DESC LIMIT 1").get().version === 2);
r = await post('visite', { t: 'jetonmesuredevis0001', v: 'visitev2devis01' });
check('version 2 : visite mesurée', r.status === 200);
await post('choix', { t: 'jetonmesureaccord001', choix: 'accord' });
await post('visite', { t: 'jetonmesureaccord001', v: 'visitev2accord1' });

// 2b. Consent valid for six months, then asked again (CNIL, recommendation of 2020-09-17)
await post('choix', { t: 'jetonmesuresixmois01', choix: 'accord' });
a('2027-04-21T09:00:00Z');
r = await post('visite', { t: 'jetonmesuresixmois01', v: 'visitesixmois01' });
check('six mois moins un jour : la mesure continue', r.status === 200);
a('2027-04-22T10:00:00Z');
r = await post('visite', { t: 'jetonmesuresixmois01', v: 'visitesixmois02' });
check('six mois passés : accord à redonner', r.status === 403 && (await r.json()).raison === 'sans accord');
a('2026-10-21T09:00:00Z');

// 3. End of 2026: version 1 measurements deleted, version 2 ones kept
await eraseMeasurements(env, new RealDate('2026-12-31T22:59:00Z'));
check('31/12/2026 à 23 h 59 : rien n’est encore effacé', count("SELECT COUNT(*) AS n FROM visite WHERE id = 'visitev1devis01'") === 1);
await eraseMeasurements(env, new RealDate('2026-12-31T23:00:00Z'));
check('01/01/2027 : visites de la version 1 effacées, avec leurs temps et leurs clics', count("SELECT COUNT(*) AS n FROM visite WHERE id IN ('visitev1devis01', 'visitev1ancien1')") === 0
  && count("SELECT COUNT(*) AS n FROM temps WHERE visite = 'visitev1devis01'") === 0 && count("SELECT COUNT(*) AS n FROM clic WHERE visite = 'visitev1devis01'") === 0);
check('01/01/2027 : accords de la version 1 effacés, ceux de la version 2 gardés', count('SELECT COUNT(*) AS n FROM choix WHERE version IS NULL') === 0
  && count("SELECT COUNT(*) AS n FROM choix WHERE version = 2 AND choix = 'accord'") === 3);
check('01/01/2027 : visites de la version 2 gardées', count("SELECT COUNT(*) AS n FROM visite WHERE id IN ('visitev2devis01', 'visitev2accord1')") === 2);
a('2027-01-02T09:00:00Z');
r = await post('visite', { t: 'jetonmesuredevis0001', v: 'visite2027devis' });
check('2027 : la mesure continue, plus de 410', r.status === 200);

// 4. One year after the last visit: deleted, page by page
await eraseMeasurements(env, new RealDate('2027-10-22T09:00:00Z'));
check('366 jours sans visite : mesures de la page effacées', count("SELECT COUNT(*) AS n FROM visite WHERE jeton = 'jetonmesureaccord001'") === 0);
check('une visite le 02/01/2027 : toute la page gardée, sa visite de 2026 comprise', count("SELECT COUNT(*) AS n FROM visite WHERE jeton = 'jetonmesuredevis0001'") === 2);
await eraseMeasurements(env, new RealDate('2028-01-03T09:00:00Z'));
check('un an après la dernière visite : la page perd tout', count("SELECT COUNT(*) AS n FROM visite WHERE jeton = 'jetonmesuredevis0001'") === 0);
check('l’accord reste, preuve du consentement, avec la fiche', count("SELECT COUNT(*) AS n FROM choix WHERE jeton = 'jetonmesuredevis0001' AND choix = 'accord'") === 1);

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
