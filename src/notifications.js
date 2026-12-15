// Maroquin notifications (docs/2026-10-01-notifications.md): emails to the issuer about the events of a document, and two
// emails to the client. One row per notification in `avis`, written before sending: its key deduplicates a replayed
// webhook, a signature seen twice, later visits. One thread per document, through an identical subject: Gmail filed
// separately an email that referenced the first one through In-Reply-To and References, and grouped the one that only had
// the same subject (test of 2026-10-01).
import { emailReady, sendEmail } from './email.js';
import { OFFERS, isAgreement, refOf, isExpired } from './content.js';
import { emails } from './texts.js';
import { issuerLocale, appOrigin } from './i18n.js';
import { codeHeaders } from './code.js';
import { shortName, esc } from './views.js';
import { documensoReady, readEnvelope } from './documenso.js';
import { isIssuer } from './sign-in.js';

export const MAX_ATTEMPTS = 5;
const RETRY_AFTER_MS = 5 * 60_000; // a send started by a request has finished well before then
const AUDIENCE = {
  attente: 'emetteur', rappel: 'emetteur', signe: 'emetteur', refuse: 'emetteur', refus_partiel: 'emetteur', invite: 'emetteur', visite: 'emetteur',
  orphelin: 'emetteur', ouvert: 'client', confirme: 'client', relance: 'client',
};

const PARTS = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export function paris(date) {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(date)).map((x) => [x.type, x.value]));
  return { jour: `${p.year}-${p.month}-${p.day}`, date: `${p.day}/${p.month}/${p.year}`, heure: `${Number(p.hour)} h ${p.minute}`, h: Number(p.hour), minute: p.minute };
}

// Notifications to the issuer: AVIS_A, the issuer's address. Notifications to clients: AVIS_CLIENTS = "oui", set by the
// issuer after acceptance testing; "essai" for acceptance testing, test pages only (prevoir).
const CLIENTS = new Set(['oui', 'essai']);
export const active = (env, type) =>
  Boolean(AUDIENCE[type]) && emailReady(env) && (AUDIENCE[type] === 'client' ? CLIENTS.has(env.AVIS_CLIENTS) : Boolean(env.AVIS_A));

// Best effort: a notification must never make the webhook, the invitation or the visit that triggered it fail.
// message: the issuer's note for an invitation to sign, or the envelope title for an "orphelin" (orphan) notification.
export async function schedule(env, ctx, { type, key, pageToken, trail, a = new Date().toISOString(), now = new Date(), message = null }) {
  if (!active(env, type)) return false;
  try {
    if (AUDIENCE[type] === 'client' && env.AVIS_CLIENTS === 'essai') {
      const sig = await env.DB.prepare('SELECT nom FROM destinataire WHERE jeton = ?').bind(trail).first();
      if (!/\(essai\)/.test(sig?.nom || '')) return false;
    }
    const r = await env.DB.prepare('INSERT OR IGNORE INTO avis (cle, type, jeton, fil, a, prevu_le, message) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(key, type, pageToken, trail, a, now.toISOString(), message).run();
    if (!r.meta?.changes) return false;
    ctx.waitUntil(send(env, key, { now: now }).catch((e) => console.error('avis :', e.message)));
    return true;
  } catch (e) {
    console.error('avis :', e.message);
    return false;
  }
}

// The issuer has just signed an agreement: its signer can sign in turn. Never its readers, nor a signer who has already
// signed or declined: the issuer's signature was lost, then seen in the client's webhook.
export async function openNotification(env, ctx, envelope) {
  try {
    const pages = (await env.DB.prepare(
      `SELECT d.jeton FROM destinataire d LEFT JOIN signature s ON s.jeton = d.jeton
        WHERE d.enveloppe = ? AND d.page_signataire IS NULL AND d.retire_le IS NULL AND s.jeton IS NULL`,
    ).bind(envelope).all()).results;
    for (const p of pages) await schedule(env, ctx, { type: 'ouvert', key: `ouvert:${p.jeton}`, pageToken: p.jeton, trail: p.jeton });
  } catch (e) {
    console.error('avis :', e.message);
  }
}

const nameOf = (d) => shortName(d.nom).replace(/\s*\(essai\)$/, '');
const first = (sql, ...a) => (env) => env.DB.prepare(sql).bind(...a).first();

// Link in an email to the client: sign-in required, the document's fixed address, as for an invited reader; otherwise their page.
const clientLink = (env, sig, o) => (sig.acces_verifie && refOf(o) ? `${appOrigin(env)}/document/${refOf(o)}` : `${appOrigin(env)}/o/${sig.jeton}`);

// The email of a notification, read from the database at send time; null when there is nothing left to say.
async function compose(env, l) {
  // In the issuer's language, like every email (src/i18n.js).
  const E = emails(issuerLocale(env), appOrigin(env));
  const MAROQUIN = appOrigin(env);
  // Signature or refusal received from Documenso with no page carrying this link: the envelope and its title, nothing
  // else to read.
  if (l.type === 'orphelin') {
    const status = l.cle.split(':').pop();
    const title = l.message || l.jeton;
    return { to: env.AVIS_A, subject: title, text: E.notification.text.orphelin(status, paris(l.a), l.jeton, `${MAROQUIN}/suivi`),
      html: E.notification.html.orphelin(esc(title), status, paris(l.a), esc(l.jeton), `${MAROQUIN}/suivi`) };
  }
  const read = (pageToken) => first('SELECT * FROM destinataire WHERE jeton = ?', pageToken)(env);
  const pg = await read(l.jeton);
  const sig = l.fil === l.jeton ? pg : await read(l.fil);
  if (!pg || !sig || pg.retire_le || sig.retire_le || !OFFERS[sig.offre]) return null;
  const o = OFFERS[sig.offre];
  const test = /\(essai\)/.test(sig.nom || '') ? ' (essai)' : '';
  const subject = `${E.documentSubject(o)}${test}`;
  const tracking = `${MAROQUIN}/suivi/${l.fil}`;
  const TX = E.notification.text, H = E.notification.html;
  // Notifications to the issuer: approved plain text, HTML from the template, names and reason escaped.
  const forMe = (text, html) => ({ to: env.AVIS_A, subject, text, html });
  switch (l.type) {
    case 'attente':
    case 'rappel': {
      if (await first('SELECT 1 AS x FROM signature_emetteur WHERE enveloppe = ?', sig.enveloppe)(env)) return null;
      const sign = `${MAROQUIN}/o/${l.fil}#signer`;
      const since = paris(sig.cree_le).date;
      return l.type === 'attente'
        ? forMe(TX.attente(nameOf(sig), sign), H.attente(o, esc(nameOf(sig)), sign))
        : forMe(TX.rappel(since, sign), H.rappel(o, esc(nameOf(sig)), since, sign));
    }
    case 'signe':
    case 'refuse': {
      const s = await first('SELECT a, motif, statut FROM signature WHERE jeton = ?', l.fil)(env);
      if (s?.statut !== l.type) return null;
      const q = paris(s.a);
      // The page that signed or declined: the signer's, or a co-signer of the same document.
      return l.type === 'signe'
        ? forMe(TX.signe(nameOf(pg), q, tracking), H.signe(o, esc(nameOf(pg)), q, tracking))
        : forMe(TX.refuse(nameOf(pg), q, s.motif, tracking), H.refuse(o, esc(nameOf(pg)), q, s.motif ? esc(s.motif) : null, tracking));
    }
    case 'refus_partiel': {
      // One signer declines, another can still sign: the document stays open.
      if (!pg.refuse_le || await first('SELECT 1 AS x FROM signature WHERE jeton = ?', l.fil)(env)) return null;
      const q = paris(pg.refuse_le);
      return forMe(TX.refuse(nameOf(pg), q, pg.refus_motif, tracking), H.refuse(o, esc(nameOf(pg)), q, pg.refus_motif ? esc(pg.refus_motif) : null, tracking));
    }
    case 'invite':
      return forMe(TX.invite(nameOf(sig), nameOf(pg), pg.email, tracking), H.invite(o, esc(nameOf(sig)), esc(nameOf(pg)), esc(pg.email), tracking));
    case 'visite': {
      const measurements = `${MAROQUIN}/suivi/${l.jeton}`;
      return forMe(TX.visite(nameOf(pg), paris(l.a), measurements), H.visite(o, esc(nameOf(pg)), paris(l.a), measurements));
    }
    case 'ouvert': {
      if (await first('SELECT 1 AS x FROM signature WHERE jeton = ?', l.fil)(env)) return null; // already signed or declined
      const v = [o, clientLink(env, sig, o), Boolean(sig.acces_verifie)];
      return { to: sig.email, subject: `${E.sign.subject(o)}${test}`,
        text: E.sign.text(...v, l.message), html: E.sign.html(...v, l.message ? esc(l.message) : null) };
    }
    case 'relance': {
      // Numbered quote, page of the signer or of a co-signer, neither accepted, signed nor declined, not expired:
      // otherwise, no reminder left to send.
      const signer = l.fil === l.jeton || (pg.cosigne && pg.page_signataire === l.fil);
      if (isAgreement(o) || !o.numero || !signer || pg.refuse_le || isExpired(o)) return null;
      if (await first('SELECT 1 AS x FROM acceptation WHERE jeton = ?', l.fil)(env)) return null;
      if (await first('SELECT 1 AS x FROM signature WHERE jeton = ?', l.fil)(env)) return null;
      const v = [o, clientLink(env, pg, o), Boolean(pg.acces_verifie)];
      return { to: pg.email, subject: `${E.reminder.subject(o)}${test}`,
        text: E.reminder.text(...v, l.message), html: E.reminder.html(...v, l.message ? esc(l.message) : null) };
    }
    case 'confirme': {
      if ((await first('SELECT statut FROM signature WHERE jeton = ?', l.fil)(env))?.statut !== 'signe') return null;
      const v = [o, clientLink(env, pg, o), Boolean(pg.acces_verifie)];
      return { to: pg.email, subject: `${E.signedQuote.subject(o)}${test}`, text: E.signedQuote.text(...v), html: E.signedQuote.html(...v) };
    }
    default:
      return null;
  }
}

export async function send(env, key, { now = new Date() } = {}) {
  const l = await first('SELECT * FROM avis WHERE cle = ?', key)(env);
  if (!l || l.envoye_le || l.essais >= MAX_ATTEMPTS) return false;
  const m = await compose(env, l);
  if (!m?.to) {
    // Nothing left to say: the row is closed, marked abandoned rather than failed, so that the monitoring run does not report it.
    await env.DB.prepare('UPDATE avis SET essais = ?, abandonne_le = ? WHERE cle = ?').bind(MAX_ATTEMPTS, now.toISOString(), key).run();
    return false;
  }
  // Marked sent before sending (review of 2026-10-19): a database failure after the email has left no longer sends it
  // twice. The mark is set only once: a send already started elsewhere skips its turn. Rejected by OCI: mark removed.
  const marked = await env.DB.prepare('UPDATE avis SET envoye_le = ? WHERE cle = ? AND envoye_le IS NULL').bind(now.toISOString(), key).run();
  if (!marked.meta?.changes) return false;
  let messageId;
  try {
    ({ messageId } = await sendEmail(env, { to: m.to, subject: m.subject, text: m.text, html: m.html, headerFields: codeHeaders(env) }));
  } catch (e) {
    await env.DB.prepare('UPDATE avis SET envoye_le = NULL, essais = essais + 1 WHERE cle = ?').bind(key).run();
    e.envoi = true; // nothing was sent: prevenir deletes its row
    throw e;
  }
  try {
    await env.DB.prepare('UPDATE avis SET message_id = ? WHERE cle = ?').bind(messageId || null, key).run();
  } catch (e) {
    console.error('avis, Message-ID non noté :', e.message); // sent, marked: nothing to retry
  }
  return true;
}

// "Prévenir" (Notify) button of the tracking page (2026-10-01): the invitation to sign, sent by the issuer
// themselves, with their note. Explicit action: it does not depend on AVIS_CLIENTS. At most one send per day and per page,
// through the key. The send is awaited; rejected by OCI, the row disappears and the issuer can try again. Sent but not
// recorded, the row stays: no second send that day. The 15-minute retry never touches a manual send.
export const previewOpen = (env, pageToken, message) => compose(env, { type: 'ouvert', jeton: pageToken, fil: pageToken, message });

export async function notify(env, pageToken, message, now = new Date()) {
  const key = `ouvert:${pageToken}:manuel:${paris(now).jour}`;
  const iso = now.toISOString();
  const r = await env.DB.prepare('INSERT OR IGNORE INTO avis (cle, type, jeton, fil, a, prevu_le, message) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(key, 'ouvert', pageToken, pageToken, iso, iso, message || null).run();
  if (!r.meta?.changes) return 'deja';
  const erase = () => env.DB.prepare('DELETE FROM avis WHERE cle = ?').bind(key).run();
  try {
    if (await send(env, key, { now: now })) return 'envoye';
  } catch (e) {
    if (e.envoi) await erase();
    throw e;
  }
  await erase(); // nothing left to say: signed or withdrawn between display and send
  return 'rien';
}

// Is an agreement's envelope still waiting for the issuer's signature in Documenso? No if it is deleted, declined,
// completed, or if the issuer has passed its expiry: no more notifications or reminders (review of 2026-10-19). Documenso
// unreachable, or not configured: yes, as before, for lack of anything better.
async function waitsForIssuer(env, envelope, now) {
  if (!documensoReady(env)) return true;
  let x;
  try {
    x = await readEnvelope(env, envelope);
  } catch (e) {
    console.error('avis, lecture de l’enveloppe :', e.message);
    return true;
  }
  const r = (x?.recipients || []).find((y) => isIssuer(env, y.email));
  return Boolean(x && x.status === 'PENDING' && r && r.signingStatus === 'NOT_SIGNED' && !(r.expiresAt && new Date(r.expiresAt) <= now));
}

// "Relancer" (Send a reminder) button of the tracking page (2026-10-19). A reminder for a quote awaiting its
// signature, with the issuer's note, at most one per week and per page, counted from the last one, sent or scheduled. Between
// 21:00 and 08:00, Paris time, it is scheduled for 08:30 and leaves with the 15-minute task: nothing goes out to a client
// at night (2026-10-19).
export const WEEK_MS = 7 * 86400_000;
export const previewReminder = (env, pageToken, message, trail = pageToken) => compose(env, { type: 'relance', jeton: pageToken, fil: trail, message });
export async function reminders(env, pageToken) {
  return (await env.DB.prepare(
    "SELECT envoye_le, prevu_le, essais, abandonne_le FROM avis WHERE jeton = ? AND type = 'relance' ORDER BY prevu_le",
  ).bind(pageToken).all()).results;
}
// Next allowed reminder: one week after the last one, sent or scheduled; null if nothing holds it back.
export async function reminderAllowedOn(env, pageToken) {
  const r = await env.DB.prepare(
    "SELECT MAX(COALESCE(envoye_le, prevu_le)) AS a FROM avis WHERE jeton = ? AND type = 'relance' AND abandonne_le IS NULL AND essais < ?",
  ).bind(pageToken, MAX_ATTEMPTS).first();
  return r?.a ? new Date(new Date(r.a).getTime() + WEEK_MS) : null;
}
// Send time of an email to the client: right away during the day; requested at night, between 21:00 and 08:00, it
// leaves at 08:30 Paris time.
export function departure(now = new Date()) {
  const q = paris(now);
  if (q.h >= 8 && q.h < 21) return now;
  // 08:30 in Paris the same day before 08:00, the next day after 21:00: daylight saving time is handled by trying both offsets.
  const day = new Date(`${q.jour}T12:00:00Z`);
  if (q.h >= 21) day.setUTCDate(day.getUTCDate() + 1);
  const j = day.toISOString().slice(0, 10);
  return [`${j}T06:30:00Z`, `${j}T07:30:00Z`].map((x) => new Date(x)).find((x) => paris(x).heure === '8 h 30');
}
export async function remind(env, pageToken, message, now = new Date(), trail = pageToken) {
  const allowedOn = await reminderAllowedOn(env, pageToken);
  if (allowedOn && now < allowedOn) return 'deja';
  const sendAt = departure(now);
  const key = `relance:${pageToken}:${sendAt.toISOString()}`;
  const r = await env.DB.prepare('INSERT OR IGNORE INTO avis (cle, type, jeton, fil, a, prevu_le, message) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(key, 'relance', pageToken, trail, now.toISOString(), sendAt.toISOString(), message || null).run();
  if (!r.meta?.changes) return 'deja';
  if (sendAt > now) return 'programmee';
  const erase = () => env.DB.prepare('DELETE FROM avis WHERE cle = ?').bind(key).run();
  try {
    if (await send(env, key, { now: now })) return 'envoye';
  } catch (e) {
    if (e.envoi) await erase(); // rejected by OCI: nothing was sent, the issuer can try again
    throw e;
  }
  await erase(); // no reminder left to send: signed, declined or expired between the preview and the send
  return 'rien';
}

// Every 15 minutes (wrangler.toml): retry of failed sends, never those of the "Prévenir" button, which the issuer sees
// fail; then agreements awaiting the issuer's signature.
// A waiting notification from creation; one reminder per day, from 08:00, if the notification was created on an earlier
// day, sent or not: an exhausted notification does not stop the reminders. A notification created in this run is dated
// today: never a reminder with it.
export async function task(env, now = new Date()) {
  const promises = [];
  const ctx = { waitUntil: (p) => promises.push(p) };
  const q = paris(now);
  // A reminder scheduled at night leaves at its time, 08:30, without waiting for the five minutes of the retry.
  const failed = (await env.DB.prepare(
    `SELECT cle FROM avis WHERE envoye_le IS NULL AND abandonne_le IS NULL AND essais < ? AND (prevu_le < ? OR (type = 'relance' AND prevu_le <= ?))
        AND (type <> 'rappel' OR cle LIKE ?) AND cle NOT LIKE '%:manuel:%'`,
  ).bind(MAX_ATTEMPTS, new Date(now.getTime() - RETRY_AFTER_MS).toISOString(), now.toISOString(), `%:${q.jour}`).all()).results;
  for (const { cle: key } of failed) promises.push(send(env, key, { now: now }).catch((e) => console.error('avis, reprise :', e.message)));
  const pending = (await env.DB.prepare(
    `SELECT d.jeton, d.offre, d.enveloppe FROM destinataire d
       LEFT JOIN signature_emetteur e ON e.enveloppe = d.enveloppe
       LEFT JOIN signature s ON s.jeton = d.jeton
      WHERE d.enveloppe IS NOT NULL AND d.page_signataire IS NULL AND d.retire_le IS NULL AND e.enveloppe IS NULL AND s.jeton IS NULL`,
  ).all()).results.filter((d) => isAgreement(OFFERS[d.offre]));
  for (const d of pending) {
    if (!(await waitsForIssuer(env, d.enveloppe, now))) continue;
    const base = { pageToken: d.jeton, trail: d.jeton, now };
    await schedule(env, ctx, { ...base, type: 'attente', key: `attente:${d.jeton}` });
    const notification = await first('SELECT prevu_le FROM avis WHERE cle = ?', `attente:${d.jeton}`)(env);
    if (q.h >= 8 && notification && paris(notification.prevu_le).jour < q.jour) {
      await schedule(env, ctx, { ...base, type: 'rappel', key: `rappel:${d.jeton}:${q.jour}` });
    }
  }
  await Promise.all(promises);
}
