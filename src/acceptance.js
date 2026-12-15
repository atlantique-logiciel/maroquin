// Acceptance of a quote received outside the tool, noted by the issuer (2026-12-15): the rules of its form, on the tracking
// detail page (views.js), and of its route (worker.js, noteAcceptance). Pure functions: no database, and the clock only
// through their parameters.
import { isAgreement } from './content.js';

// Where the yes came from: a meeting, an email, a purchase order, anything else. Their labels: T.pages.acceptance.origins.
export const ORIGINS = ['reunion', 'email', 'bon_de_commande', 'autre'];
// The issuer's note, an order number for instance: 200 characters at most.
export const NOTE_MAX = 200;

// Today in Paris time, "2026-10-25": the date of the yes is a day, never an instant.
const PARIS_DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
export function todayParis(now = new Date()) {
  const p = Object.fromEntries(PARIS_DAY.formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// First issue of a quote, "2026-09-21": its first version once reissued, otherwise its issue date (catalog dates are
// "21/09/2026"). A yes noted before it would bring forward the erasure of the pages, five years after the acceptance.
export function firstIssue(o) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(o?.versions?.[0]?.emis || o?.emis || ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

// The signer's page of a numbered quote: never an agreement, signed in Documenso by both sides, nor a reader's or a
// co-signer's page, nor a withdrawn page. A readable first issue in the catalog, without which no date of the yes could
// pass. Not signed in Documenso, not accepted yet: one acceptance per document. A declined quote can still take one: a
// noted yes wins over any refusal, and withdrawing it brings the refusal back.
export const canNote = (d, o) => Boolean(d && o?.numero) && !isAgreement(o) && !d.page_signataire && !d.retire_le
  && Boolean(firstIssue(o)) && d.signature_statut !== 'signe' && !d.acceptation_a;

// "2026-10-24", and a day of the calendar: neither "2026-02-30" nor "2026-13-01".
function isDay(x) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

// The fields of the form, { a, origine, note }: what to record, or the cause of the refusal. The date goes from the first
// issue to today, Paris time, by default the day of the call; without a known first issue, no date passes. In the note,
// control characters become spaces, runs of spaces become one, the ends are trimmed, then it keeps 200 characters at
// most, cut by character, never in the middle of an emoji (clean, worker.js).
export function parseNote({ a, origine, note } = {}, o, today = todayParis()) {
  const day = String(a ?? '');
  const first = firstIssue(o);
  if (!isDay(day) || !first || day < first || day > today) return { erreur: 'date' };
  if (!ORIGINS.includes(origine)) return { erreur: 'origine' };
  const text = Array.from(String(note ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, NOTE_MAX).join('');
  return { a: day, origine, note: text || null };
}
