// Languages (2026-12-15): the same keys in French and English, the page in the browser's language, the emails in the
// issuer's, the consent recorded with the language of its text, no French left on an English page. Whole Worker,
// in-memory SQLite database, fictitious issuer.
import './clock.mjs';
import { DOCS } from './documents.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { negotiate, issuerLanguage, locale, LANGUAGES } from '../src/i18n.js';
import { emails } from '../src/texts.js';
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
const page = (pageToken, name, offer, fields = {}) => {
  const c = { jeton: pageToken, nom: name, offre: offer, cree_le: '2026-10-12T09:00:00Z', ...fields };
  const k = Object.keys(c);
  db.prepare(`INSERT INTO destinataire (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).run(...Object.values(c));
};
page('jetonlanguedevis0001', 'Hugo Bernard — sécurité', 'securite', { lien_securite: 'https://parapheur.example/sign/languetok01',
  pdf_securite: '/f/x/Devis-209901-11.pdf', email: 'hugo@example.com' });
page('jetonlangueaccord001', 'Paul Exemple — confidentialité', 'confidentialite', { lien: 'https://parapheur.example/sign/languetok02',
  pdf: '/f/x/Accord-confidentialite-Atelier-Exemple.pdf', email: 'paul@example.com' });

globalThis.fetch = async (url) => {
  if (/\/api\/v2\/envelope\//.test(String(url))) return new Response(JSON.stringify({ status: 'PENDING', recipients: [] }));
  throw new Error(`appel inattendu : ${url}`);
};
const env = {
  ISSUER, DB, DOCS, ASSETS: { fetch: async () => new Response('', { status: 404 }) }, SESSION_SECRET: 'secret-de-test',
  ACCES_AUTORISES: 'emetteur@example.com', URL_CONNEXION: 'https://maroquin.example.org/connexion',
  DOCUMENSO_URL: 'https://parapheur.example/api/v2', DOCUMENSO_API: 'api_test',
};
const worker = (await import('../src/worker.js')).default;
const ORIGIN = 'https://maroquin.example.org';
async function call(path, { method = 'GET', content, language = null } = {}) {
  const headers = { origin: ORIGIN };
  if (language) headers['accept-language'] = language;
  const pending = [];
  const r = await worker.fetch(new Request(ORIGIN + path, { method, headers, body: content, redirect: 'manual' }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  return r;
}

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. The same keys, the same kinds and the same function arities in every language
const kind = (v) => (Array.isArray(v) ? `liste de ${v.length}` : typeof v === 'function' ? `fonction à ${v.length} paramètre(s)` : typeof v);
const gaps = [];
const walk = (a, b, path) => {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'lang') continue;
    if (!(k in a) || !(k in b)) { gaps.push(`${path}.${k} absent ${k in a ? 'en anglais' : 'en français'}`); continue; }
    if (kind(a[k]) !== kind(b[k])) gaps.push(`${path}.${k} : ${kind(a[k])} / ${kind(b[k])}`);
    else if (a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) walk(a[k], b[k], `${path}.${k}`);
  }
};
const FR = locale('fr', env), EN = locale('en', env);
walk(FR, EN, 'T');
check('traductions : mêmes clés, mêmes formes en français et en anglais', gaps.length === 0, gaps.slice(0, 5).join(' ; '));
check('langues : français et anglais', LANGUAGES.join(',') === 'fr,en');

// 2. Accept-Language: the supported language with the highest weight, otherwise the issuer's
check('navigateur : sans en-tête, la langue de l’émetteur', negotiate(null, 'fr') === 'fr' && negotiate('', 'en') === 'en');
check('navigateur : anglais', negotiate('en-US,en;q=0.9', 'fr') === 'en');
check('navigateur : français avant anglais', negotiate('fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7', 'en') === 'fr');
check('navigateur : le poids l’emporte sur l’ordre', negotiate('en;q=0.5,fr;q=0.6', 'en') === 'fr');
check('navigateur : une langue absente, la suivante', negotiate('de-DE,de;q=0.9,en;q=0.8', 'fr') === 'en');
check('navigateur : aucune langue connue, celle de l’émetteur', negotiate('de,it;q=0.5', 'fr') === 'fr' && negotiate('*', 'en') === 'en');
check('navigateur : q=0 refuse la langue', negotiate('en;q=0,fr', 'en') === 'fr');
check('émetteur : français par défaut, sa langue sinon', issuerLanguage({}) === 'fr' && issuerLanguage({ ISSUER: { language: 'en' } }) === 'en'
  && issuerLanguage({ ISSUER: { language: 'de' } }) === 'fr');

// 3. A page: its language, and the header that tells caches it depends on Accept-Language
let r = await call('/o/jetonlanguedevis0001');
const fr = await r.text();
check('page sans langue : en français', r.status === 200 && fr.includes('<html lang="fr">'), r.status);
check('page : Vary: Accept-Language', r.headers.get('vary') === 'Accept-Language', r.headers.get('vary'));
r = await call('/o/jetonlanguedevis0001', { language: 'fr-FR,fr;q=0.9' });
check('page en français : identique à la page sans langue', (await r.text()) === fr);
r = await call('/o/jetonlanguedevis0001', { language: 'en-GB,en;q=0.9' });
const en = await r.text();
check('page en anglais', r.status === 200 && en.includes('<html lang="en">') && en !== fr, r.status);
// Every French text of the pages present on the French page is gone from the English one (data stays in its language).
const texts = [];
const collect = (o) => { for (const v of Object.values(o)) { if (typeof v === 'string') texts.push(v); else if (v && typeof v === 'object') collect(v); } };
collect(FR.pages); collect(FR.texts.consent); collect(FR.texts.footer);
const englishCounterparts = new Set();
const collectEn = (o) => { for (const v of Object.values(o)) { if (typeof v === 'string') englishCounterparts.add(v); else if (v && typeof v === 'object') collectEn(v); } };
collectEn(EN.pages); collectEn(EN.texts.consent); collectEn(EN.texts.footer);
// A text counts when it is a whole text node or a whole attribute value: the document's own words (French data) do not.
const whole = (html, t) => html.includes(`>${t}<`) || html.includes(`="${t}"`);
const leftovers = texts.filter((t) => t.length > 3 && !englishCounterparts.has(t) && /[a-zà-ÿ]{3}/.test(t) && whole(fr, t) && whole(en, t));
check('page en anglais : aucun texte français de l’interface', leftovers.length === 0, leftovers.slice(0, 3).join(' | '));
r = await call('/o/jetonlangueaccord001', { language: 'en' });
check('accord en anglais', r.status === 200 && (await r.text()).includes('<html lang="en">'));

// 4. Emails: the issuer's language, whatever the browser
const o = { type: 'devis', numero: '209901-11', titre: 'Sécurité', client: { nom: 'Groupe Exemple' }, valide: '28/10/2026' };
check('mails : en français chez un émetteur français', emails(locale('fr', env)).code.subject('123456') === '123456 est votre code de connexion');
check('mails : en anglais chez un émetteur anglais', emails(locale('en', env)).code.subject('123456') === '123456 is your sign-in code'
  && emails(locale('en', env)).reminder.text(o, 'https://x/o/1').startsWith('This document is valid until 28 October.'));
check('mails : gabarit dans la langue du texte', emails(locale('en', env)).sign.html({ ...o, type: 'accord', titre: 'Accord de confidentialité' }, 'https://x', false).includes('<html lang="en">'));

// 5. Consent: the language of the text the person accepted
const choose = (language) => call('/api/choix', { method: 'POST', content: JSON.stringify({ t: 'jetonlanguedevis0001', choix: 'accord' }), language });
r = await choose('en-US,en;q=0.9');
const en1 = db.prepare("SELECT langue FROM choix WHERE jeton = 'jetonlanguedevis0001' ORDER BY rowid DESC").get();
r = await choose(null);
const fr1 = db.prepare("SELECT langue FROM choix WHERE jeton = 'jetonlanguedevis0001' ORDER BY rowid DESC").get();
check('accord : langue du texte accepté', en1?.langue === 'en' && fr1?.langue === 'fr', `${en1?.langue} ${fr1?.langue}`);

// 6. The browser scripts: the same texts in both languages
const textsOf = (file) => {
  const script = readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
  const block = script.slice(script.indexOf('const TEXTS = {') + 'const TEXTS = '.length, script.indexOf('const T = TEXTS'));
  return new Function(`return ${block.trim().replace(/;$/, '')}`)();
};
const keysOf = (x) => Object.keys(x).sort().join(',');
const TEXTS = textsOf('ecrin.js'), FILTER = textsOf('filtre.js');
check('scripts du navigateur : mêmes textes en français et en anglais', keysOf(TEXTS.fr) === keysOf(TEXTS.en) && keysOf(TEXTS.fr).length > 0
  && keysOf(FILTER.fr) === keysOf(FILTER.en) && keysOf(FILTER.fr).length > 0);
check('script du navigateur : la date sans l’heure', TEXTS.fr.now().split(TEXTS.fr.at).length === 2 && TEXTS.en.now().split(TEXTS.en.at).length === 2);
check('filtre : pluriels', FILTER.fr.outOf(FILTER.fr.documents(1), 3) === '1 document sur 3' && FILTER.en.outOf(FILTER.en.documents(0), 3) === '0 documents of 3');

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
