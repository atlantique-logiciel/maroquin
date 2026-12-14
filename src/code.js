// Sign-in with a code sent by email (docs/2026-09-29-client-area.md).
//
// A 6-digit code, drawn without bias, valid for 10 minutes, single use, 5 attempts at most. In the database, only its
// HMAC digest. A request reveals nothing: same page, same response time (the send goes through ctx.waitUntil), whether
// the address has documents or not, limit reached or not. No IP address is kept: the limits apply to the requested
// address, and to the total number of sends. The per-IP-address limit is Cloudflare's (LIMITE_CONNEXION, worker.js),
// which leaves nothing in the database. The issuer never receives a code.

import { sendEmail } from './email.js';
import { emails } from './texts.js';
import { issuerLocale } from './i18n.js';

export const CODE_DURATION = 600;             // seconds
export const MAX_ATTEMPTS = 5;
// Caps per address, on codes sent and not on requests (review of 2026-10-19): a refused request does not count, and a
// third party who sends request after request no longer locks a client's address for 24 hours.
export const REQUESTS_PER_ADDRESS = 3;     // codes sent per window
export const REQUESTS_PER_DAY = 6;        // codes sent per address, over 24 hours: bounds attempts and sends
export const ADDRESS_WINDOW = 900;        // seconds
export const SENDS_PER_HOUR = 60;        // all addresses combined
export const REQUEST_RETENTION = 86400;

const enc = new TextEncoder();
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const seconds = () => Math.floor(Date.now() / 1000);

export const isValidAddress = (x) => x.length <= 254 && /^[^\s@<>"',;:()[\]\\]+@[^\s@<>"',;:()[\]\\]+\.[^\s@<>"',;:()[\]\\]{2,}$/.test(x);

// 6 digits. Draws beyond the last multiple of one million are rejected: no code is more likely than another.
export function drawCode(draw = (t) => crypto.getRandomValues(t)) {
  const t = new Uint32Array(1);
  for (;;) {
    draw(t);
    if (t[0] < 4_294_000_000) return String(t[0] % 1_000_000).padStart(6, '0');
  }
}
export const entry = (x) => String(x || '').replace(/\s+/g, '');

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
export const codeDigest = (env, email, code) => hmac(env.SESSION_SECRET, `code:${email}:${code}`);

function sameString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Our own unsubscribe header: without it, OCI sets its own, where one click puts the address on the suppression list
// shared by the whole tenancy, and no code would reach it anymore. Our address does nothing: a code is only sent on
// request (docs.oracle.com/iaas/Content/Email/Reference/list-unsubscribe.htm, test of 2026-09-30).
export const codeHeaders = (env) => ({
  ...(env.URL_CONNEXION ? {
    'List-Unsubscribe': `<${new URL('/desabonnement', env.URL_CONNEXION).href}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  } : {}),
});

export function codeMessage(env, email, code) {
  // Six digits in one block, at the start of the subject: the notification shows them right away, the phone offers to
  // copy them, and the mail client does not take them for an address or a phone number (2026-10-01). In the issuer's
  // language, like every email.
  const c = code;
  const E = emails(issuerLocale(env)).code;
  return {
    to: email,
    subject: E.subject(c),
    text: E.text(c, env.URL_CONNEXION),
    html: E.html(c, env.URL_CONNEXION),
    headerFields: codeHeaders(env),
    // From the issuer's own address since 2026-11-17 (EXPEDITEUR_CODE): sent from the app's address, the codes ended up
    // in quarantine at a client on Microsoft 365.
    sender: env.EXPEDITEUR_CODE || null,
  };
}

// Records the request, then sends the code if the address is entitled to one and the limits allow it.
// To run through ctx.waitUntil: the caller gives the same response in every case. Returns the outcome, for the tests.
export async function requestCode(env, email, { roleOf, now = seconds(), send = sendEmail } = {}) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM envoi_code WHERE a < ?').bind(now - REQUEST_RETENTION),
    env.DB.prepare('DELETE FROM code_connexion WHERE expire < ?').bind(now), // codes never entered
    env.DB.prepare('INSERT INTO envoi_code (email, a, envoye) VALUES (?, ?, 0)').bind(email, now),
  ]);
  const byAddress = await env.DB.prepare('SELECT COUNT(*) AS n FROM envoi_code WHERE email = ? AND envoye = 1 AND a > ?')
    .bind(email, now - ADDRESS_WINDOW).first();
  if (byAddress.n >= REQUESTS_PER_ADDRESS) return 'limite-adresse';
  const byDay = await env.DB.prepare('SELECT COUNT(*) AS n FROM envoi_code WHERE email = ? AND envoye = 1 AND a > ?')
    .bind(email, now - REQUEST_RETENTION).first();
  if (byDay.n >= REQUESTS_PER_DAY) return 'limite-jour';
  const role = await roleOf(env, email);
  if (!role) return 'inconnue';
  // The issuer signs in with Google only: the back office never rests on a six-digit code.
  if (role === 'emetteur') return 'emetteur';
  const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM envoi_code WHERE envoye = 1 AND a > ?')
    .bind(now - 3600).first();
  if (total.n >= SENDS_PER_HOUR) return 'limite-globale';

  const code = drawCode();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO code_connexion (email, empreinte, expire, essais) VALUES (?, ?, ?, 0)
       ON CONFLICT (email) DO UPDATE SET empreinte = excluded.empreinte, expire = excluded.expire, essais = 0`,
    ).bind(email, await codeDigest(env, email, code), now + CODE_DURATION),
    env.DB.prepare('UPDATE envoi_code SET envoye = 1 WHERE rowid = (SELECT MAX(rowid) FROM envoi_code WHERE email = ?)').bind(email),
  ]);
  await send(env, codeMessage(env, email, code));
  return 'envoye';
}

// { ok: true } or { refus: 'inconnu' | 'expire' | 'faux' | 'trop' }. The attempt is counted before the comparison:
// parallel attempts do not exceed the limit.
export async function verifyCode(env, email, code, { now = seconds() } = {}) {
  const row = await env.DB.prepare(
    'UPDATE code_connexion SET essais = essais + 1 WHERE email = ? RETURNING empreinte, expire, essais',
  ).bind(email).first();
  if (!row) {
    await codeDigest(env, email, entry(code)); // same work as for an address awaiting a code
    return { refus: 'inconnu' };
  }
  const erase = () => env.DB.prepare('DELETE FROM code_connexion WHERE email = ?').bind(email).run();
  if (row.expire <= now) {
    await erase();
    return { refus: 'expire' };
  }
  if (row.essais > MAX_ATTEMPTS) {
    await erase();
    return { refus: 'trop' };
  }
  const c = entry(code);
  if (/^\d{6}$/.test(c) && sameString(row.empreinte, await codeDigest(env, email, c))) {
    await erase();
    return { ok: true };
  }
  if (row.essais >= MAX_ATTEMPTS) {
    await erase();
    return { refus: 'trop' };
  }
  return { refus: 'faux' };
}
