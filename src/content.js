// Maroquin documents, quotes and agreements: their entry (OFFERS) and their sections (SECTIONS). They have not been code
// since December 2026: the Worker reads them from R2, catalogue.json, through loadCatalog (src/documents.js),
// at the start of each request and of each run of the task. This module holds the catalog state and the shared rules.

// One entry per document, under its key: the `offre` column of pages in the database. "tout": the page with no document
// of its own.
export const OFFERS = {};
// The sections of all documents, in catalog order. Each section carries a stable identifier: it is the key of the
// reading measurements. Its prefix, before the first hyphen, tells which document it belongs to.
export const SECTIONS = [];
const PREFIXES = {};
// Client of an entry that has none, for the "Pour" (For) header and the signature box: `client_defaut` from the catalog.
export let CLIENT = null;
export const offerOf = (id) => PREFIXES[id.split('-')[0]] || null;

// Fixed address of an offer: D-<n° Indy> for a quote, its reference for the other documents.
export const refOf = (o) => o?.ref || (o?.numero ? `D-${o.numero}` : null);
export const isAgreement = (o) => o?.type === 'accord';
// On-screen title of a quote: its group in front, on one line, like its titles in Indy since 2026-10-23. Group spelled
// out, never an acronym. The theme is the title, or `theme` when the title repeats the group: a quote titled
// "Business intelligence" in the group of the same name. Non-breaking space before the dash: no line starts with "–".
// Emails and envelopes keep the title alone. The `chapeau` of an agreement stays a subtitle, under its title.
export const displayTitle = (o) => (o.chapeau && !isAgreement(o) ? `${o.chapeau}\u00a0– ${o.theme || o.titre}` : o.titre);

// Expiry of a quote (closing approved on 2026-10-20): "valable jusqu'au 28/10/2026" (valid until 2026-10-28)
// holds until the end of 2026-10-28, Paris time. After that moment, signing is closed on the page, and the Documenso
// envelope expires at the same instant, through the expiry tool of the Documenso instance, outside this repo. An
// agreement has no expiry.
const PARIS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const parisOffset = (d) => {
  const p = Object.fromEntries(PARIS.formatToParts(d).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - d.getTime();
};
export function validUntil(o) {
  const m = String(o?.valide || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (isAgreement(o) || !m) return null;
  const midnight = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1] + 1)); // midnight of the next day, in UTC
  return new Date(midnight.getTime() - parisOffset(midnight));
}
// Version of a reissued quote (2026-10-30): same number, the version and its date, the one it replaces.
// A quote without `version` is at its first. Replaced versions remain viewable, only the latest can be signed.
// `version_du` dates the version when Indy keeps the original issue date, to keep a number taken from the month of issue.
// null at the first version; the words are those of the page (views.js, T.pages.doc).
export const versionOf = (o) => {
  const before = (o?.versions || []).at(-1);
  return o?.version > 1 ? { version: o.version, date: o.version_du || o.emis, replaces: before ? before.emis : null } : null;
};
export const isExpired = (o, now = new Date()) => Boolean(validUntil(o)) && now >= validUntil(o);

// Attachments and signature sections: rendered by the Worker, which places in them the links specific to the recipient,
// and titled in the page's language (views.js, T.pages.sections).
export const FILES = { id: 'pieces' };
export const SIGNATURE = { id: 'signature' };

const titleOf = (s) => (s.groupe === s.titre ? s.titre : `${s.groupe} · ${s.titre}`);
export const TITLES = {};

// A document: its entry in OFFERS, its prefix, its sections and their titles. A key, a prefix or a number already
// taken stops everything: two pages must never carry the same quote.
export function registerQuotes(list) {
  for (const d of list) {
    const taken = OFFERS[d.cle] || (d.prefixe && PREFIXES[d.prefixe]) || Object.values(OFFERS).some((o) => o?.numero && o.numero === d.offre?.numero);
    if (taken) throw new Error(`document ${d.offre?.numero || d.cle} : clé ${d.cle}, préfixe ${d.prefixe} ou numéro déjà pris`);
    OFFERS[d.cle] = d.offre;
    if (d.prefixe) PREFIXES[d.prefixe] = d.cle;
    SECTIONS.push(...d.sections);
    for (const s of d.sections) TITLES[s.id] = titleOf(s);
  }
}

// Replaces the catalog in place: the other modules keep the same objects. An inconsistent catalog (duplicate key,
// prefix or number) is rejected before any change, and the old one stays in place.
export function installCatalog(catalog) {
  if (catalog?.format !== 1 || !Array.isArray(catalog.documents)) throw new Error('catalogue : format inconnu');
  const keys = new Set(), prefixes = new Set(), numbers = new Set();
  for (const d of catalog.documents) {
    const n = d.offre?.numero;
    if (!d.cle || !d.offre || !Array.isArray(d.sections) || keys.has(d.cle) || (d.prefixe && prefixes.has(d.prefixe)) || (n && numbers.has(n))) {
      throw new Error(`catalogue : document ${n || d.cle} invalide ou en double`);
    }
    keys.add(d.cle);
    if (d.prefixe) prefixes.add(d.prefixe);
    if (n) numbers.add(n);
  }
  for (const k of Object.keys(OFFERS)) delete OFFERS[k];
  for (const k of Object.keys(PREFIXES)) delete PREFIXES[k];
  for (const k of Object.keys(TITLES)) delete TITLES[k];
  SECTIONS.length = 0;
  // The Worker's two sections: known to the reading measurements (worker.js), titled by the page itself.
  TITLES[FILES.id] = null;
  TITLES[SIGNATURE.id] = null;
  CLIENT = catalog.client_defaut || null;
  registerQuotes(catalog.documents);
}
