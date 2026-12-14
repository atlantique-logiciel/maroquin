// Check of the Microsoft sign-in in sign-in.js: ID token, start and return of the flow.
// Simulated Microsoft keys and responses; no network call (docs/2026-11-16-microsoft-sign-in.md).
import { ISSUER } from './identity.mjs';
const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const good = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const other = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const fixed = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const publicKey = async (k) => {
  const { kty, n, e } = await crypto.subtle.exportKey('jwk', k.publicKey);
  return { kty, n, e };
};
const Work = '5f3c1b0e-2d4a-4b8c-9e7f-1a2b3c4d5e6f';
const PERSONAL = '9188040d-6c67-4c5b-b112-36a304b66dad';
// Like the real keys: neither alg nor key_ops, an x5c, an issuer pattern. A key bound to a single tenant, to check the pattern.
const KEYS = {
  keys: [
    { ...(await publicKey(good)), kid: 'm1', use: 'sig', x5t: 'm1', x5c: ['MIIC'], issuer: 'https://login.microsoftonline.com/{tenantid}/v2.0' },
    { ...(await publicKey(fixed)), kid: 'm2', use: 'sig', x5t: 'm2', x5c: ['MIIC'], issuer: `https://login.microsoftonline.com/${PERSONAL}/v2.0` },
  ],
};

let tokenResponse = null; // what the code exchange endpoint will return
let lastExchange = null;
let keyCalls = 0;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u === 'https://login.microsoftonline.com/common/discovery/v2.0/keys') { keyCalls++; return { ok: true, json: async () => KEYS }; }
  if (u === 'https://login.microsoftonline.com/common/oauth2/v2.0/token') { lastExchange = Object.fromEntries(new URLSearchParams(init.body)); return tokenResponse; }
  throw new Error(`appel inattendu : ${url}`);
};
const M = await import(process.env.MODULE || new URL('../src/sign-in.js', import.meta.url).href);

const b64u = (b) => Buffer.from(b).toString('base64url');
const DB = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };
const env = {
  ISSUER,
  DB, GOOGLE_CLIENT_ID: 'client-google', GOOGLE_CLIENT_SECRET: 'secret-client', SESSION_SECRET: 'secret-session-de-test',
  ACCES_AUTORISES: 'issuer@example.org', MICROSOFT_CLIENT_ID: 'app-ms', MICROSOFT_CLIENT_SECRET: 'secret-ms',
};
const now = Math.floor(Date.now() / 1000);
async function jwt(content, { kid = 'm1', key = good.privateKey, alg = 'RS256' } = {}) {
  const t = b64u(JSON.stringify({ alg, kid, typ: 'JWT' }));
  const c = b64u(JSON.stringify(content));
  const s = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${t}.${c}`)));
  return `${t}.${c}.${s}`;
}
const iss = (tid) => `https://login.microsoftonline.com/${tid}/v2.0`;
const base = {
  iss: iss(Work), tid: Work, aud: 'app-ms', exp: now + 3600, nbf: now - 60, iat: now - 60, nonce: 'n1',
  email: 'rmartin@travaux.example', xms_edov: true, oid: '00000000-0000-0000-0000-00000000000a',
};
const personal = { ...base, iss: iss(PERSONAL), tid: PERSONAL, email: 'client.perso@outlook.example' };
const req = (cookies) => ({ headers: new Map([['cookie', cookies || '']]) });

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. ID token
const cases = [
  ['compte professionnel valide', await jwt(base), 'rmartin@travaux.example'],
  ['compte personnel valide', await jwt(personal), 'client.perso@outlook.example'],
  ['adresse ramenée en minuscules', await jwt({ ...base, email: 'RMartin@Travaux.Example' }), 'rmartin@travaux.example'],
  ['tenant de l’émetteur différent du tid', await jwt({ ...base, iss: iss(PERSONAL) }), null],
  ['émetteur étranger', await jwt({ ...base, iss: `https://evil.example/${Work}/v2.0` }), null],
  ['émetteur v1 refusé', await jwt({ ...base, iss: `https://sts.windows.net/${Work}/` }), null],
  ['tid malformé', await jwt({ ...base, iss: iss('pas-un-tenant'), tid: 'pas-un-tenant' }), null],
  ['audience étrangère', await jwt({ ...base, aud: 'autre-app' }), null],
  ['expiré', await jwt({ ...base, exp: now - 5 }), null],
  ['pas encore valide', await jwt({ ...base, nbf: now + 3600 }), null],
  ['nonce différent', await jwt({ ...base, nonce: 'n2' }), null],
  ['domaine de l’adresse non vérifié', await jwt({ ...base, xms_edov: false }), null],
  ['domaine non vérifié, en texte', await jwt({ ...base, xms_edov: 'false' }), null],
  // Observed on 2026-11-16 on a personal account: xms_edov arrives as text, "1", despite the boolean in the docs.
  ['domaine vérifié, « 1 » en texte', await jwt({ ...personal, xms_edov: '1' }), 'client.perso@outlook.example'],
  ['domaine vérifié, « true » en texte', await jwt({ ...base, xms_edov: 'true' }), 'rmartin@travaux.example'],
  ['domaine vérifié, 1 en nombre', await jwt({ ...base, xms_edov: 1 }), 'rmartin@travaux.example'],
  ['domaine non vérifié, « 0 » en texte', await jwt({ ...personal, xms_edov: '0' }), null],
  ['domaine non vérifié, 0 en nombre', await jwt({ ...base, xms_edov: 0 }), null],
  ['xms_edov absent', await jwt({ ...base, xms_edov: undefined }), null],
  ['adresse absente', await jwt({ ...base, email: undefined }), null],
  ['signé par une autre clé', await jwt(base, { key: other.privateKey }), null],
  ['kid inconnu', await jwt(base, { kid: 'm9' }), null],
  ['algorithme autre que RS256', await jwt(base, { alg: 'HS256' }), null],
  ['clé d’un seul tenant, jeton d’un autre', await jwt(base, { kid: 'm2', key: fixed.privateKey }), null],
  ['clé d’un seul tenant, jeton de ce tenant', await jwt(personal, { kid: 'm2', key: fixed.privateKey }), 'client.perso@outlook.example'],
  ['jeton malformé : refus, pas d’exception', 'pas-du-json.xx.yy', null],
];
for (const [name, j, expected] of cases) {
  const r = await M.verifyMicrosoftToken(j, { clientId: 'app-ms', nonce: 'n1' });
  check(name, expected ? (!r.refus && r.email === expected) : Boolean(r.refus), r.refus || r.email);
}
const unverified = await M.verifyMicrosoftToken(await jwt({ ...base, xms_edov: false }), { clientId: 'app-ms', nonce: 'n1' });
check('refus du domaine non vérifié : adresse présentée gardée pour le journal', unverified.refus && unverified.email === 'rmartin@travaux.example', JSON.stringify(unverified));
const noEdov = await M.verifyMicrosoftToken(await jwt({ ...personal, xms_edov: undefined }), { clientId: 'app-ms', nonce: 'n1' });
check('refus du domaine non vérifié : tenant et valeur reçue de xms_edov gardés pour le journal', unverified.tid === Work && unverified.xms_edov === false && noEdov.tid === PERSONAL && noEdov.xms_edov === null, JSON.stringify([unverified, noEdov]));
check('clés lues une fois, puis en cache', keyCalls === 2, String(keyCalls)); // the second one: the unknown kid forces a reread

// 2. Redirect to Microsoft
const departure = await M.microsoftStart(new URL('https://maroquin.example.org/suivi/microsoft?retour=/document/D-209903-32'), env);
const loc = new URL(departure.headers.get('location'));
const startCookie = departure.headers.get('set-cookie');
check('départ : point d’autorisation commun', `${loc.origin}${loc.pathname}` === 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
check('départ : application et code', loc.searchParams.get('client_id') === 'app-ms' && loc.searchParams.get('response_type') === 'code');
check('départ : openid et email demandés', ['openid', 'email'].every((s) => loc.searchParams.get('scope').split(' ').includes(s)), loc.searchParams.get('scope'));
check('départ : défi PKCE S256', loc.searchParams.get('code_challenge_method') === 'S256' && loc.searchParams.get('code_challenge').length === 43);
check('départ : adresse de retour', loc.searchParams.get('redirect_uri') === 'https://maroquin.example.org/suivi/microsoft/retour');
check('départ : choix du compte', loc.searchParams.get('prompt') === 'select_account');
check('départ : cookie limité à /suivi, HttpOnly, Secure', /Path=\/suivi;/.test(startCookie) && /HttpOnly/.test(startCookie) && /Secure/.test(startCookie));
const passageValue = startCookie.match(/^suivi_passage=([^;]+)/)[1];
const passage = await M.readSigned(passageValue, env.SESSION_SECRET);
check('départ : state et nonce dans le cookie', passage.state === loc.searchParams.get('state') && passage.nonce === loc.searchParams.get('nonce'));
check('départ : passage marqué Microsoft', passage.fournisseur === 'microsoft');
check('départ : retour gardé', passage.retour === '/document/D-209903-32');
const startTrap = await M.microsoftStart(new URL('https://maroquin.example.org/suivi/microsoft?retour=https://evil.example'), env);
const pTrap = await M.readSigned(startTrap.headers.get('set-cookie').match(/^suivi_passage=([^;]+)/)[1], env.SESSION_SECRET);
check('départ : retour étranger écarté', pTrap.retour === null);

// 3. Return from Microsoft
const returnUrl = (state, extra = '') => new URL(`https://maroquin.example.org/suivi/microsoft/retour?state=${state}&code=c0de${extra}`);
const client = async (e) => (e === 'rmartin@travaux.example' || e === 'client.perso@outlook.example' ? 'client' : null);
tokenResponse = { ok: true, json: async () => ({ id_token: await jwt({ ...base, nonce: passage.nonce }) }) };
const ok = await M.microsoftReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state), env, { authorize: client });
check('retour : session ouverte vers le document', !ok.refus && ok.redirection === '/document/D-209903-32' && /^suivi_session=/.test(ok.cookies?.[0] || ''), ok.refus || ok.redirection);
check('retour : cookie de passage effacé', /^suivi_passage=;/.test(ok.cookies?.[1] || ''), ok.cookies?.[1]);
check('retour : code échangé avec le vérificateur PKCE et le secret', lastExchange?.code_verifier === passage.verifier && lastExchange?.client_secret === 'secret-ms'
  && lastExchange?.client_id === 'app-ms' && lastExchange?.grant_type === 'authorization_code' && lastExchange?.redirect_uri === 'https://maroquin.example.org/suivi/microsoft/retour');
const session = ok.cookies?.[0]?.match(/^suivi_session=([^;]+)/)?.[1];
const readBack = session && (await M.readSession(req(`suivi_session=${session}`), env));
check('session : moyen « microsoft »', readBack?.moyen === 'microsoft' && readBack?.email === 'rmartin@travaux.example', JSON.stringify(readBack));
check('session : jamais émetteur', session && (await M.issuerSession(req(`suivi_session=${session}`), env)) === null);
const forged = (await M.openSession('issuer@example.org', 'microsoft', env)).match(/^suivi_session=([^;]+)/)[1];
check('session Microsoft à l’adresse de l’émetteur : jamais émetteur', (await M.issuerSession(req(`suivi_session=${forged}`), env)) === null);
const viaGoogle = (await M.openSession('issuer@example.org', 'google', env)).match(/^suivi_session=([^;]+)/)[1];
check('session Google de l’émetteur : reconnue', (await M.issuerSession(req(`suivi_session=${viaGoogle}`), env)) === 'issuer@example.org');
check('retour : state différent refusé', Boolean((await M.microsoftReturn(req(`suivi_passage=${passageValue}`), returnUrl('autre'), env, { authorize: client })).refus));
check('retour : sans cookie de passage refusé', Boolean((await M.microsoftReturn(req(''), returnUrl(passage.state), env, { authorize: client })).refus));
check('retour : erreur de Microsoft refusée', Boolean((await M.microsoftReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state, '&error=access_denied'), env, { authorize: client })).refus));
tokenResponse = { ok: true, json: async () => ({ id_token: await jwt({ ...base, nonce: 'rejoue' }) }) };
check('retour : jeton d’un autre passage (nonce) refusé', Boolean((await M.microsoftReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state), env, { authorize: client })).refus));
tokenResponse = { ok: false, status: 400, json: async () => ({}) };
check('retour : échange du code en échec refusé', Boolean((await M.microsoftReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state), env, { authorize: client })).refus));

// 4. Flows crossed between Google and Microsoft
const startG = await M.googleStart(new URL('https://maroquin.example.org/suivi/google?retour=/espace'), env);
const valueG = startG.headers.get('set-cookie').match(/^suivi_passage=([^;]+)/)[1];
const passageG = await M.readSigned(valueG, env.SESSION_SECRET);
tokenResponse = { ok: true, json: async () => ({ id_token: await jwt({ ...base, nonce: passageG.nonce }) }) };
const crossed = await M.microsoftReturn(req(`suivi_passage=${valueG}`), returnUrl(passageG.state), env, { authorize: client });
check('passage ouvert pour Google refusé au retour de Microsoft', Boolean(crossed.refus), crossed.refus);
const crossedG = await M.googleReturn(req(`suivi_passage=${passageValue}`), new URL(`https://maroquin.example.org/suivi/retour?state=${passage.state}&code=c0de`), env, { authorize: client });
check('passage ouvert pour Microsoft refusé au retour de Google', Boolean(crossedG.refus), crossedG.refus);

// 5. Access decided by the address's role
const returnWith = async (content, authorize) => {
  const d = await M.microsoftStart(new URL('https://maroquin.example.org/suivi/microsoft?retour=/espace'), env);
  const v = d.headers.get('set-cookie').match(/^suivi_passage=([^;]+)/)[1];
  const p = await M.readSigned(v, env.SESSION_SECRET);
  tokenResponse = { ok: true, json: async () => ({ id_token: await jwt({ ...content, nonce: p.nonce }) }) };
  return M.microsoftReturn(req(`suivi_passage=${v}`), returnUrl(p.state), env, authorize ? { authorize } : undefined);
};
const intruder = await returnWith({ ...base, email: 'intrus@example.com' }, client);
check('adresse sans document refusée, adresse présentée gardée', intruder.refus === 'adresse non autorisée' && intruder.email === 'intrus@example.com', JSON.stringify(intruder));
const issuer = await returnWith({ ...base, email: 'issuer@example.org' }, async () => 'emetteur');
check('émetteur refusé : Google seul', Boolean(issuer.refus) && !issuer.cookies, issuer.refus);
const defaultIssuer = await returnWith({ ...base, email: 'issuer@example.org' });
check('émetteur refusé, même sans règle d’accès passée', Boolean(defaultIssuer.refus) && !defaultIssuer.cookies, defaultIssuer.refus);
const personalOk = await returnWith(personal, client);
check('compte personnel admis, renvoyé vers /espace', !personalOk.refus && personalOk.role === 'client' && personalOk.redirection === '/espace', personalOk.refus || personalOk.redirection);

// 6. Activation
check('connexion Microsoft prête avec ses deux réglages', M.microsoftSignInReady(env) === true);
check('sans secret, pas de connexion Microsoft', M.microsoftSignInReady({ ...env, MICROSOFT_CLIENT_SECRET: '' }) === false);
check('sans application, pas de connexion Microsoft', M.microsoftSignInReady({ ...env, MICROSOFT_CLIENT_ID: undefined }) === false);

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
