// Quotes generated from Indy by scripts/maroquin (batch 4 of the 2026-10-19 review): the module joins the hand-written
// quotes, its page renders, its fixed address responds, a key, prefix or number already taken stops it.
// Frozen clock: the test quote is valid until 2026-11-14, the suite had been failing the day after.
import './clock.mjs';
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { OFFERS, SECTIONS, TITLES, offerOf, refOf, registerQuotes } from '../src/content.js';
import test from './fixtures/test-quote.mjs';
import { ISSUER } from './identity.mjs';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const query = (sql, args = []) => ({
  bind: (...x) => query(sql, x),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
});
const DB = { prepare: (sql) => query(sql), batch: async (l) => { for (const q of l) await q.run(); } };
globalThis.fetch = async (url) => { throw new Error(`appel inattendu : ${url}`); };
const env = { ISSUER, DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) }, SESSION_SECRET: 'secret-de-test', ACCES_AUTORISES: 'emetteur@example.com' };
const F = ' ', N = ' ';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Registration: the entry, the prefix, the sections and their titles
const before = SECTIONS.length;
registerQuotes([test]);
check('module : l’entrée rejoint les devis écrits à la main', OFFERS.essai?.numero === '209999-1' && refOf(OFFERS.essai) === 'D-209999-1');
// A quote's group spelled out in full (2026-10-23).
const acronyms = Object.values(OFFERS).filter((o) => o.type === 'devis' && /\b[A-Z]{2,}\b/.test(o.chapeau || '')).map((o) => `${o.numero} « ${o.chapeau} »`);
check('groupes en toutes lettres, sans sigle', acronyms.length === 0, acronyms.join(', '));
check('module : ses sections, leur devis et leurs titres', SECTIONS.length === before + 3 && offerOf('es-lignes') === 'essai' && TITLES['es-lignes'] === 'Inventaire des postes de travail · Prestation');
let error = null;
try { registerQuotes([test]); } catch (e) { error = e.message; }
check('module : la même clé deux fois arrête tout', /déjà pris/.test(error || ''), error);
error = null;
try { registerQuotes([{ ...test, cle: 'autre', prefixe: 'au', offre: { ...test.offre, numero: '209901-11' } }]); } catch (e) { error = e.message; }
check('module : un numéro déjà publié à la main arrête tout', /déjà pris/.test(error || ''), error);

// 2. The page renders like that of a hand-written quote, and its fixed address responds
db.prepare(`INSERT INTO destinataire (jeton, nom, offre, pdf, lien, cree_le, email) VALUES ('jetondevisgenere0001', 'Claire Durand — essai', 'essai',
  '/f/x/Devis-209999-1.pdf', 'https://parapheur.example/sign/genere000001', '2026-10-20T10:00:00Z', 'claire@example.com')`).run();
const worker = (await import('../src/worker.js')).default;
const read = async (path) => {
  const pending = [];
  const r = await worker.fetch(new Request(`https://maroquin.example.org${path}`, { redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r;
};
let r = await read('/o/jetondevisgenere0001');
const h = await r.text();
check('page : titre, montant et validité', r.status === 200 && h.includes('<h1>Inventaire des postes de travail</h1>')
  && h.includes(`<strong>1${F}230,00${F}€${N}HT</strong>, soit 1${F}476,00${F}€${N}TTC.`) && h.includes('Devis valable jusqu’au 14/11/2026.'), String(r.status));
check('page : le tableau d’Indy, la signature ouverte', h.includes(`<td class="num">1${F}230,00${F}€</td>`) && h.includes(`<tr class="ttc"><td>Total TTC</td><td class="num">1${F}476,00${F}€</td></tr>`)
  && h.includes('>Signer ici</a>'));
check('page : le rail nomme ses trois sections', h.includes('data-cible="es-resume"') && h.includes('data-cible="es-lignes"') && h.includes('data-cible="es-conditions"'));
// Bank details: the Worker's MENTIONS_BANQUE secret, never in the code (public repo since December 2026).
check('page : sans le secret, les mentions s’arrêtent au numéro de TVA', h.includes(`TVA FR00${F}000${F}000${F}000</p>`) && !h.includes('IBAN'));
check('page : sans le secret, l’en-tête s’arrête à l’adresse e-mail', h.includes('issuer@example.org</div>'));
{
  const pending = [];
  const rb = await worker.fetch(new Request('https://maroquin.example.org/o/jetondevisgenere0001', { redirect: 'manual' }),
    { ...env, MENTIONS_BANQUE: 'IBAN FR00 0000 0000 · BIC ESSAFRPP', TELEPHONE_EMETTEUR: `01${N}23${N}45${N}67${N}89` }, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  const hb = await rb.text();
  check('page : les coordonnées bancaires viennent du secret', hb.includes(`TVA FR00${F}000${F}000${F}000 · IBAN FR00 0000 0000 · BIC ESSAFRPP</p>`));
  check('page : le téléphone de l’en-tête vient du secret', hb.includes(`issuer@example.org · 01${N}23${N}45${N}67${N}89</div>`));
}
r = await read('/document/D-209999-1');
check('adresse fixe : vers la connexion', r.status === 302 && r.headers.get('location') === '/connexion?retour=%2Fdocument%2FD-209999-1');

// 2b. Versions of a reissued quote (2026-10-30): the notice, the replaced version as a PDF, the signature
// on the latest one only
Object.assign(OFFERS.essai, { emis: '30/10/2026', version: 2, versions: [{ version: 1, emis: '15/10/2026' }] });
const served = [];
DOCS.piece = (key) => { served.push(`/${key}`); return '%PDF'; };
r = await read('/o/jetondevisgenere0001');
const hv = await r.text();
const mention = 'Version 2 du 30/10/2026, qui remplace celle du 15/10/2026';
check('version : en tête et au résumé', hv.includes(`<br>${mention}</p>`) && hv.includes(`<p class="version">${mention}.</p>`) && !hv.includes('émis le 30/10/2026'));
check('version : la remplacée en PDF, la signature sur la dernière', hv.includes('href="/o/jetondevisgenere0001/version-1.pdf"') && hv.includes('Version 1 du 15/10/2026</a>, remplacée')
  && (hv.match(/>Signer ici</g) || []).length === 1);
r = await read('/o/jetondevisgenere0001/version-1.pdf');
check('version : son PDF, derrière la garde de la page', r.status === 200 && served.at(-1) === '/f/x/Devis-209999-1-v1.pdf'
  && /Devis-209999-1-v1\.pdf/.test(r.headers.get('content-disposition') || ''), `${r.status} ${served.at(-1)}`);
r = await read('/o/jetondevisgenere0001/version-2.pdf');
check('version : une version non déclarée répond 404', r.status === 404);
Object.assign(OFFERS.essai, { version_du: '05/11/2026', version: 3, versions: [{ version: 1, emis: '15/10/2026' }, { version: 2, emis: '30/10/2026' }] });
r = await read('/o/jetondevisgenere0001');
const h3 = await r.text();
const mention3 = 'Version 3 du 05/11/2026, qui remplace celle du 30/10/2026';
check('version : datée à part quand Indy garde la date d’émission', h3.includes(`<br>${mention3}</p>`) && h3.includes(`<p class="version">${mention3}.</p>`)
  && h3.includes('Camille Martin, le 30/10/2026') && h3.includes('Version 2 du 30/10/2026</a>, remplacée'));
delete OFFERS.essai.version; delete OFFERS.essai.versions; delete OFFERS.essai.version_du; OFFERS.essai.emis = '15/10/2026';
r = await read('/o/jetondevisgenere0001');
const h1 = await r.text();
check('version : un devis à sa première ne dit rien', h1.includes('émis le 15/10/2026') && !h1.includes('class="versions') && !h1.includes('class="version"'));

// 3. The tool: options in English, gates never crossed
const tool = readFileSync(new URL('../scripts/maroquin', import.meta.url), 'utf8');
check('outil : show et publish, options en anglais', /add_parser\('show'/.test(tool) && /add_parser\('publish'/.test(tool) && /'--stop-before'/.test(tool));
check('outil : ni émission dans Indy, ni e-mail au client', !/emettre_devis|submitEmail|send_message|reemettre/.test(tool.replace(/^""".*?"""/s, '')));

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
