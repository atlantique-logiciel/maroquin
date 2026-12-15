// The Worker's own sign-in, without Cloudflare Access (decisions of 2026-09-29): Google, Microsoft since
// 2026-11-16, or a code sent by email (code.js). Two roles: the issuer (ACCES_AUTORISES) and the clients
// (destinataire.email). The issuer signs in with Google only.
//
//   /connexion          sign-in page, in the colors of the écrin
//   /suivi/google       redirect to Google: PKCE, state and nonce kept in a signed 10-minute cookie
//   /suivi/retour       return from Google: code exchanged server-side, ID token verified, 30-day session
//   /suivi/microsoft    redirect to Microsoft, work and personal accounts (docs/2026-11-16-microsoft-sign-in.md)
//   /suivi/microsoft/retour  return from Microsoft, same checks, clients only
//   /deconnexion        end of session
//
// The ID token is verified in full: RS256 signature against Google's public keys, issuer, audience, expiry, nonce,
// address verified by Google. Access is decided afterward, by the address's role. For the issuer only, the Google
// Workspace domain (hd) and the Google account (sub) are then checked, when configured.
// Worker secrets: GOOGLE_CLIENT_SECRET, MICROSOFT_CLIENT_SECRET, SESSION_SECRET. Variables: GOOGLE_CLIENT_ID,
// MICROSOFT_CLIENT_ID, and the optional EMETTEUR_GOOGLE_HD and EMETTEUR_GOOGLE_SUB.

const AUTHORIZATION = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const KEYS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const SESSION = 'suivi_session';
const PASSAGE = 'suivi_passage';
export const SESSION_DURATION = 30 * 24 * 3600; // seconds
const PASSAGE_DURATION = 600;

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
};
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

// ─── Signed cookies (HMAC-SHA256) ────────────────────────────────────────────
async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function sign(object, secret) {
  const payload = b64url(enc.encode(JSON.stringify(object)));
  const sig = b64url(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(payload)));
  return `${payload}.${sig}`;
}

export async function readSigned(value, secret) {
  if (!value || !secret) return null;
  const [payload, sig] = String(value).split('.');
  if (!payload || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64url(sig), enc.encode(payload));
    if (!ok) return null;
    const object = JSON.parse(dec.decode(fromB64url(payload)));
    return object.exp && object.exp > Date.now() / 1000 ? object : null;
  } catch {
    return null;
  }
}

export function cookie(request, name) {
  const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;\\s]+)`));
  return m ? m[1] : null;
}

const put = (name, value, age, path = '/') =>
  `${name}=${value}; Path=${path}; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;

// ─── Roles and sessions ──────────────────────────────────────────────────────
export const normalize = (x) => String(x || '').trim().toLowerCase();
export const authorized = (env) => String(env.ACCES_AUTORISES || '').split(',').map(normalize).filter(Boolean);
export const isIssuer = (env, email) => Boolean(email) && authorized(env).includes(normalize(email));

// "emetteur", "client" or null. The issuer wins: their address never opens a client area.
export async function roleOf(env, email) {
  const e = normalize(email);
  if (!e) return null;
  if (isIssuer(env, e)) return 'emetteur';
  // A withdrawn reader no longer has a role: no code, no sign-in.
  const r = await env.DB.prepare('SELECT 1 AS un FROM destinataire WHERE email = ? AND retire_le IS NULL LIMIT 1').bind(e).first();
  return r ? 'client' : null;
}

export const home = (role) => (role === 'emetteur' ? '/suivi' : '/espace');

// Page to return to after sign-in: only a page of the role, otherwise its home page. A page's sealed PDF counts
// for both roles: the Worker then checks that the page belongs to the client, or that it is the issuer.
const SEALED_PDF = /^\/espace\/pdf\/[A-Za-z0-9_-]+\/[12]$/;
// Offer page that requires sign-in, or a document's fixed address (D-<n°>, NDA-<CLIENT>): the user returns there
// after sign-in; the Worker checks that it does belong to this address.
const OFFER_PAGE = /^\/o\/[A-Za-z0-9_-]{16,64}(\/lecture|\/(devis|annexe|accord)\.(pdf|png)|\/signature\.png)?$|^\/document\/(D-\d{6}-\d{1,3}|[A-Z]{2,8}(-[A-Z0-9]{1,16}){1,4})$/;
export function returnFor(role, path) {
  if (role === 'emetteur' && /^\/suivi(\/[A-Za-z0-9_-]*)?$/.test(path || '')) return path;
  if (role === 'client' && path === '/espace') return path;
  if (SEALED_PDF.test(path || '') || OFFER_PAGE.test(path || '')) return path;
  return home(role);
}

// The signed session, if it is valid and not revoked: { email, moyen }. The role is decided on each request.
// A session from before 2026-10-01 has no opening date: it is derived from its expiry.
export async function readSession(request, env) {
  const s = await readSigned(cookie(request, SESSION), env.SESSION_SECRET);
  const email = normalize(s?.email);
  if (!email) return null;
  const openedAt = s.iat || s.exp - SESSION_DURATION;
  const r = await env.DB.prepare('SELECT a FROM revocation WHERE email = ?').bind(email).first();
  if (r && openedAt < r.a) return null;
  return { email, moyen: s.moyen || null };
}

// Revokes every session opened so far for this address.
export async function revoke(env, email) {
  await env.DB.prepare('INSERT INTO revocation (email, a) VALUES (?, ?) ON CONFLICT (email) DO UPDATE SET a = excluded.a')
    .bind(normalize(email), Math.ceil(Date.now() / 1000)).run();
}

// The issuer's address if the request carries a valid, authorized session, otherwise null.
// A session opened by any means other than Google never counts as the issuer, even at the issuer's address.
export async function issuerSession(request, env) {
  const s = await readSession(request, env);
  return s && s.moyen === 'google' && isIssuer(env, s.email) ? s.email : null;
}

// The client's address if the request carries a valid client session, otherwise null.
export async function clientSession(request, env) {
  const s = await readSession(request, env);
  return s && (await roleOf(env, s.email)) === 'client' ? s.email : null;
}

export async function openSession(email, signInMethod, env) {
  const iat = Date.now() / 1000;
  const value = await sign({ email: normalize(email), moyen: signInMethod, iat, exp: iat + SESSION_DURATION }, env.SESSION_SECRET);
  return put(SESSION, value, SESSION_DURATION);
}

// ─── Google ID token ─────────────────────────────────────────────────────────
let cache = null; // { expire, parKid }
async function googleKeys(force = false) {
  if (!force && cache && cache.expire > Date.now()) return cache.parKid;
  const r = await fetch(KEYS);
  if (!r.ok) throw new Error(`clés Google : ${r.status}`);
  const byKid = {};
  for (const k of (await r.json()).keys || []) {
    byKid[k.kid] = await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  }
  cache = { expire: Date.now() + 3600_000, parKid: byKid };
  return byKid;
}

// Returns { email, sub, hd } if the token is valid for this client and this nonce, otherwise { refus }. hd, the Google
// Workspace domain of the account, is null for any other account. Does not decide access: that depends on the
// address's role, checked by googleReturn.
export async function verifyIdToken(jwt, { clientId, nonce }) {
  const [t, c, s] = String(jwt || '').split('.');
  if (!t || !c || !s) return { refus: 'jeton illisible' };
  let header, content;
  try {
    header = JSON.parse(dec.decode(fromB64url(t)));
    content = JSON.parse(dec.decode(fromB64url(c)));
  } catch {
    return { refus: 'jeton illisible' };
  }
  if (header.alg !== 'RS256') return { refus: 'algorithme' };
  let key = (await googleKeys())[header.kid];
  if (!key) key = (await googleKeys(true))[header.kid];
  if (!key) return { refus: 'clé inconnue' };
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(s), enc.encode(`${t}.${c}`)))) return { refus: 'signature' };
  const now = Date.now() / 1000;
  if (!ISSUERS.has(content.iss)) return { refus: 'émetteur' };
  if (content.aud !== clientId) return { refus: 'audience' };
  if (!(content.exp > now)) return { refus: 'expiré' };
  if (!nonce || content.nonce !== nonce) return { refus: 'nonce' };
  if (content.email_verified !== true) return { refus: 'adresse non vérifiée' };
  const who = normalize(content.email);
  return who ? { email: who, sub: content.sub || null, hd: content.hd || null } : { refus: 'adresse absente' };
}

// The issuer's Google account, pinned when configured: EMETTEUR_GOOGLE_HD, the Google Workspace domain its token must
// carry, and EMETTEUR_GOOGLE_SUB, the Google accounts allowed, comma-separated. An unset or empty variable checks
// nothing. Returns the cause of a refusal, 'domaine' or 'sub', otherwise null. Never applied to a client.
const issuerGoogleSubs = (env) => String(env.EMETTEUR_GOOGLE_SUB || '').split(',').map((x) => x.trim()).filter(Boolean);
export function issuerGoogleRefusal(env, { sub, hd }) {
  const domain = normalize(env.EMETTEUR_GOOGLE_HD);
  if (domain && normalize(hd) !== domain) return 'domaine';
  const subs = issuerGoogleSubs(env);
  if (subs.length && !subs.includes(sub)) return 'sub';
  return null;
}

// ─── Sign-in flow ────────────────────────────────────────────────────────────
const safeReturn = (path) => (/^\/suivi(\/[A-Za-z0-9_-]*)?$|^\/espace$/.test(path || '') || SEALED_PDF.test(path || '') || OFFER_PAGE.test(path || '') ? path : null);

export async function googleStart(url, env) {
  const verifier = random(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
  const passage = { fournisseur: 'google', state: random(), nonce: random(), verifier, retour: safeReturn(url.searchParams.get('retour')), exp: Date.now() / 1000 + PASSAGE_DURATION };
  const target = new URL(AUTHORIZATION);
  target.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${url.origin}/suivi/retour`, response_type: 'code', scope: 'openid email',
    state: passage.state, nonce: passage.nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  });
  return new Response(null, { status: 302, headers: { location: target.toString(), 'set-cookie': put(PASSAGE, await sign(passage, env.SESSION_SECRET), PASSAGE_DURATION, '/suivi'), 'cache-control': 'no-store' } });
}

// Returns { redirection, cookies, email, role } if all is well, otherwise { refus }.
// roleOf(env, email) gives the address's role, or null: by default, the issuer only. The issuer's account must then
// match EMETTEUR_GOOGLE_HD and EMETTEUR_GOOGLE_SUB, when they are set (issuerGoogleRefusal).
export async function googleReturn(request, url, env, { authorize = async (e) => (isIssuer(env, e) ? 'emetteur' : null) } = {}) {
  const passage = await readSigned(cookie(request, PASSAGE), env.SESSION_SECRET);
  if (!passage) return { refus: 'passage expiré ou absent' };
  // A passage cookie from before 2026-11-16 has no provider: it is a Google one.
  if (passage.fournisseur && passage.fournisseur !== 'google') return { refus: 'passage d’un autre fournisseur' };
  if (url.searchParams.get('error')) return { refus: `Google : ${url.searchParams.get('error')}` };
  if (!url.searchParams.get('state') || url.searchParams.get('state') !== passage.state) return { refus: 'state' };
  const code = url.searchParams.get('code');
  if (!code) return { refus: 'code absent' };
  const r = await fetch(TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: `${url.origin}/suivi/retour`,
      grant_type: 'authorization_code', code_verifier: passage.verifier,
    }),
  });
  if (!r.ok) return { refus: `échange du code : ${r.status}` };
  const { id_token: jwt } = await r.json();
  const v = await verifyIdToken(jwt, { clientId: env.GOOGLE_CLIENT_ID, nonce: passage.nonce });
  if (!v.email || v.refus) return { refus: v.refus || 'refus' };
  const role = await authorize(v.email);
  if (!role) return { refus: 'adresse non autorisée', email: v.email };
  if (role === 'emetteur') {
    const cause = issuerGoogleRefusal(env, v);
    if (cause) return { refus: `émetteur : ${cause}` };
    // Until it is pinned, the account's sub goes to the Worker's log, for the operator to copy. Nothing else of the token.
    if (v.sub && !issuerGoogleSubs(env).length) console.log(`connexion Google de l’émetteur, sub ${v.sub}\u202f: à épingler dans EMETTEUR_GOOGLE_SUB`);
  }
  return {
    redirection: returnFor(role, passage.retour),
    cookies: [await openSession(v.email, 'google', env), put(PASSAGE, '', 0, '/suivi')],
    email: v.email,
    role,
  };
}

// ─── Microsoft (docs/2026-11-16-microsoft-sign-in.md) ─────────────────────
// "common" endpoint: work accounts from any tenant, and personal Microsoft accounts. The token is verified like
// Google's, then the address is accepted only if Microsoft vouches for its domain (xms_edov): without this check,
// any tenant can write any address into the email claim.
const MS_AUTHORIZATION = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const MS_TOKEN = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const MS_KEYS = 'https://login.microsoftonline.com/common/discovery/v2.0/keys';
const MS_ISSUER = /^https:\/\/login\.microsoftonline\.com\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/v2\.0$/;
const MS_SCOPE = 'openid email';
const MS_OFFSET = 300; // seconds of tolerance on nbf, for a clock running ahead

let cacheMs = null; // { expire, parKid: { <kid>: { cle, emetteur } } }
async function microsoftKeys(force = false) {
  if (!force && cacheMs && cacheMs.expire > Date.now()) return cacheMs.parKid;
  const r = await fetch(MS_KEYS);
  if (!r.ok) throw new Error(`clés Microsoft : ${r.status}`);
  const byKid = {};
  for (const k of (await r.json()).keys || []) {
    if (k.kty !== 'RSA' || !k.kid || !k.n || !k.e || (k.use && k.use !== 'sig')) continue;
    // n and e only: Microsoft's keys have no alg, and carry x5c, x5t and an issuer pattern.
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    byKid[k.kid] = { cle: key, emetteur: k.issuer || null };
  }
  cacheMs = { expire: Date.now() + 3600_000, parKid: byKid };
  return byKid;
}

// Returns { email, tid } if the token is valid for this application and this nonce, otherwise { refus }, with the
// presented address when it is readable, for the log. Does not decide access.
export async function verifyMicrosoftToken(jwt, { clientId, nonce }) {
  const [t, c, s] = String(jwt || '').split('.');
  if (!t || !c || !s) return { refus: 'jeton illisible' };
  let header, content;
  try {
    header = JSON.parse(dec.decode(fromB64url(t)));
    content = JSON.parse(dec.decode(fromB64url(c)));
  } catch {
    return { refus: 'jeton illisible' };
  }
  if (header.alg !== 'RS256') return { refus: 'algorithme' };
  let k = (await microsoftKeys())[header.kid];
  if (!k) k = (await microsoftKeys(true))[header.kid];
  if (!k) return { refus: 'clé inconnue' };
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k.cle, fromB64url(s), enc.encode(`${t}.${c}`)))) return { refus: 'signature' };
  const tenant = MS_ISSUER.exec(String(content.iss || ''))?.[1];
  if (!tenant || content.tid !== tenant) return { refus: 'émetteur' };
  if (k.emetteur && k.emetteur.replace('{tenantid}', tenant) !== content.iss) return { refus: 'émetteur de la clé' };
  const now = Date.now() / 1000;
  if (content.aud !== clientId) return { refus: 'audience' };
  if (!(content.exp > now)) return { refus: 'expiré' };
  if (content.nbf && content.nbf > now + MS_OFFSET) return { refus: 'pas encore valide' };
  if (!nonce || content.nonce !== nonce) return { refus: 'nonce' };
  const who = normalize(content.email);
  if (!who) return { refus: 'adresse absente' };
  // A boolean according to the docs, "1" as text for a personal account (observed on 2026-11-16): any true form, nothing else.
  const verifiedDomain = [true, 1, '1', 'true'].includes(content.xms_edov);
  if (!verifiedDomain) return { refus: 'domaine de l’adresse non vérifié', email: who, tid: tenant, xms_edov: content.xms_edov ?? null };
  return { email: who, tid: tenant };
}

export async function microsoftStart(url, env) {
  const verifier = random(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
  const passage = { fournisseur: 'microsoft', state: random(), nonce: random(), verifier, retour: safeReturn(url.searchParams.get('retour')), exp: Date.now() / 1000 + PASSAGE_DURATION };
  const target = new URL(MS_AUTHORIZATION);
  target.search = new URLSearchParams({
    client_id: env.MICROSOFT_CLIENT_ID, redirect_uri: `${url.origin}/suivi/microsoft/retour`, response_type: 'code', response_mode: 'query',
    scope: MS_SCOPE, state: passage.state, nonce: passage.nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  });
  return new Response(null, { status: 302, headers: { location: target.toString(), 'set-cookie': put(PASSAGE, await sign(passage, env.SESSION_SECRET), PASSAGE_DURATION, '/suivi'), 'cache-control': 'no-store' } });
}

// Returns { redirection, cookies, email, role } if all is well, otherwise { refus }, with the presented address if it was read.
// roleOf(env, email) gives the address's role. The issuer is refused: they sign in with Google only.
export async function microsoftReturn(request, url, env, { authorize = (e) => roleOf(env, e) } = {}) {
  const passage = await readSigned(cookie(request, PASSAGE), env.SESSION_SECRET);
  if (!passage) return { refus: 'passage expiré ou absent' };
  if (passage.fournisseur !== 'microsoft') return { refus: 'passage d’un autre fournisseur' };
  if (url.searchParams.get('error')) return { refus: `Microsoft : ${url.searchParams.get('error')}` };
  if (!url.searchParams.get('state') || url.searchParams.get('state') !== passage.state) return { refus: 'state' };
  const code = url.searchParams.get('code');
  if (!code) return { refus: 'code absent' };
  const r = await fetch(MS_TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.MICROSOFT_CLIENT_ID, client_secret: env.MICROSOFT_CLIENT_SECRET, code, redirect_uri: `${url.origin}/suivi/microsoft/retour`,
      grant_type: 'authorization_code', code_verifier: passage.verifier, scope: MS_SCOPE,
    }),
  });
  if (!r.ok) return { refus: `échange du code : ${r.status}` };
  const { id_token: jwt } = await r.json();
  const v = await verifyMicrosoftToken(jwt, { clientId: env.MICROSOFT_CLIENT_ID, nonce: passage.nonce });
  if (v.refus || !v.email) return { refus: v.refus || 'refus', email: v.email, tid: v.tid, xms_edov: v.xms_edov };
  if (isIssuer(env, v.email)) return { refus: 'émetteur : Google seul', email: v.email };
  const role = await authorize(v.email);
  if (role === 'emetteur') return { refus: 'émetteur : Google seul', email: v.email };
  if (!role) return { refus: 'adresse non autorisée', email: v.email };
  return {
    redirection: returnFor(role, passage.retour),
    cookies: [await openSession(v.email, 'microsoft', env), put(PASSAGE, '', 0, '/suivi')],
    email: v.email,
    role,
  };
}

export const microsoftSignInReady = (env) => Boolean(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET && env.SESSION_SECRET);

export const endSession = () => [put(SESSION, '', 0)];
export const signInReady = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.SESSION_SECRET);
