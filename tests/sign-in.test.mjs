// Check of sign-in.js: signed cookies, Google ID token, start and return of the flow.
// Simulated Google keys and responses; no network call.
import { ISSUER } from './identity.mjs';
const ALGO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const good = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const other = await crypto.subtle.generateKey(ALGO, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', good.publicKey)), kid: 'g1', alg: 'RS256', use: 'sig' };

let tokenResponse = null; // what the code exchange endpoint will return
let lastExchange = null;
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/oauth2/v3/certs')) return { ok: true, json: async () => ({ keys: [jwk] }) };
  if (String(url).includes('oauth2.googleapis.com/token')) { lastExchange = Object.fromEntries(new URLSearchParams(init.body)); return tokenResponse; }
  throw new Error(`appel inattendu : ${url}`);
};
const M = await import(process.env.MODULE || new URL('../src/sign-in.js', import.meta.url).href);

const b64u = (b) => Buffer.from(b).toString('base64url');
// Database reduced to the revocation table, empty: only readSession queries it here.
const DB = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };
const env = { ISSUER, DB, GOOGLE_CLIENT_ID: 'client-google', GOOGLE_CLIENT_SECRET: 'secret-client', SESSION_SECRET: 'secret-session-de-test', ACCES_AUTORISES: 'emetteur@example.com' };
const now = Math.floor(Date.now() / 1000);
async function jwt(content, { kid = 'g1', key = good.privateKey, alg = 'RS256' } = {}) {
  const t = b64u(JSON.stringify({ alg, kid, typ: 'JWT' }));
  const c = b64u(JSON.stringify(content));
  const s = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${t}.${c}`)));
  return `${t}.${c}.${s}`;
}
const base = { iss: 'https://accounts.google.com', aud: 'client-google', exp: now + 3600, nonce: 'n1', email: 'emetteur@example.com', email_verified: true };
const req = (cookies) => ({ headers: new Map([['cookie', cookies || '']]) });

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'ÉCHEC'} ${name}${detail ? ' → ' + detail : ''}`); };

// 1. Signed cookies
const signed = await M.sign({ email: 'x', exp: now + 60 }, 's1');
check('cookie signé relu', (await M.readSigned(signed, 's1'))?.email === 'x');
check('cookie falsifié refusé', (await M.readSigned(signed.replace(/^./, (c) => (c === 'e' ? 'f' : 'e')), 's1')) === null);
check('autre secret refusé', (await M.readSigned(signed, 's2')) === null);
check('cookie expiré refusé', (await M.readSigned(await M.sign({ exp: now - 1 }, 's1'), 's1')) === null);

// 2. ID token
const cases = [
  ['jeton valide', await jwt(base), 'emetteur@example.com'],
  ['émetteur sans https accepté', await jwt({ ...base, iss: 'accounts.google.com' }), 'emetteur@example.com'],
  ['émetteur étranger', await jwt({ ...base, iss: 'https://evil.example' }), null],
  ['audience étrangère', await jwt({ ...base, aud: 'autre-client' }), null],
  ['expiré', await jwt({ ...base, exp: now - 5 }), null],
  ['nonce différent', await jwt({ ...base, nonce: 'n2' }), null],
  ['adresse non vérifiée', await jwt({ ...base, email_verified: false }), null],
  ['adresse quelconque : jeton valide, l’accès se décide après', await jwt({ ...base, email: 'Client@Example.com' }), 'client@example.com'],
  ['signé par une autre clé', await jwt(base, { key: other.privateKey }), null],
  ['kid inconnu', await jwt(base, { kid: 'g9' }), null],
  ['jeton malformé : refus, pas d’exception', 'pas-du-json.xx.yy', null],
];
for (const [name, j, expected] of cases) {
  const r = await M.verifyIdToken(j, { clientId: 'client-google', nonce: 'n1' });
  check(name, expected ? (!r.refus && r.email === expected) : Boolean(r.refus), r.refus || r.email);
}

// 3. Redirect to Google
const departure = await M.googleStart(new URL('https://maroquin.example.org/suivi/google?retour=/suivi/abcdefghijklmnop'), env);
const loc = new URL(departure.headers.get('location'));
const startCookie = departure.headers.get('set-cookie');
check('départ : défi PKCE S256', loc.searchParams.get('code_challenge_method') === 'S256' && loc.searchParams.get('code_challenge').length === 43);
check('départ : adresse de retour', loc.searchParams.get('redirect_uri') === 'https://maroquin.example.org/suivi/retour');
check('départ : cookie limité à /suivi, HttpOnly, Secure', /Path=\/suivi;/.test(startCookie) && /HttpOnly/.test(startCookie) && /Secure/.test(startCookie));
const passageValue = startCookie.match(/^suivi_passage=([^;]+)/)[1];
const passage = await M.readSigned(passageValue, env.SESSION_SECRET);
check('départ : state et nonce dans le cookie', passage.state === loc.searchParams.get('state') && passage.nonce === loc.searchParams.get('nonce'));
check('départ : retour gardé', passage.retour === '/suivi/abcdefghijklmnop');
const startTrap = await M.googleStart(new URL('https://maroquin.example.org/suivi/google?retour=https://evil.example'), env);
const pTrap = await M.readSigned(startTrap.headers.get('set-cookie').match(/^suivi_passage=([^;]+)/)[1], env.SESSION_SECRET);
check('départ : retour étranger écarté', pTrap.retour === null);
const startClientArea = await M.googleStart(new URL('https://maroquin.example.org/suivi/google?retour=/espace'), env);
const pClientArea = await M.readSigned(startClientArea.headers.get('set-cookie').match(/^suivi_passage=([^;]+)/)[1], env.SESSION_SECRET);
check('départ : retour /espace gardé', pClientArea.retour === '/espace');

// 4. Return from Google
const returnUrl = (state, extra = '') => new URL(`https://maroquin.example.org/suivi/retour?state=${state}&code=c0de${extra}`);
tokenResponse = { ok: true, json: async () => ({ id_token: await jwt({ ...base, nonce: passage.nonce }) }) };
const ok = await M.googleReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state), env);
check('retour : session ouverte', !ok.refus && ok.redirection === '/suivi/abcdefghijklmnop' && /^suivi_session=/.test(ok.cookies[0]), ok.refus);
check('retour : code échangé avec le vérificateur PKCE', lastExchange?.code_verifier === passage.verifier && lastExchange?.client_secret === 'secret-client');
const session = ok.cookies[0].match(/^suivi_session=([^;]+)/)[1];
check('session reconnue', (await M.issuerSession(req(`suivi_session=${session}`), env)) === 'emetteur@example.com');
check('session d’une adresse retirée de la liste refusée', (await M.issuerSession(req(`suivi_session=${session}`), { ...env, ACCES_AUTORISES: 'autre@example.com' })) === null);
check('retour : state différent refusé', Boolean((await M.googleReturn(req(`suivi_passage=${passageValue}`), returnUrl('autre'), env)).refus));
check('retour : sans cookie de passage refusé', Boolean((await M.googleReturn(req(''), returnUrl(passage.state), env)).refus));
check('retour : erreur de Google refusée', Boolean((await M.googleReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state, '&error=access_denied'), env)).refus));
tokenResponse = { ok: true, json: async () => ({ id_token: await jwt({ ...base, nonce: 'rejoue' }) }) };
check('retour : jeton d’un autre passage (nonce) refusé', Boolean((await M.googleReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state), env)).refus));
tokenResponse = { ok: false, status: 400, json: async () => ({}) };
check('retour : échange du code en échec refusé', Boolean((await M.googleReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state), env)).refus));

// 5. Access decided by the address's role
const returnWith = async (email, authorize, passageCookie = passageValue, p = passage) => {
  tokenResponse = { ok: true, json: async () => ({ id_token: await jwt({ ...base, email, nonce: p.nonce }) }) };
  return M.googleReturn(req(`suivi_passage=${passageCookie}`), returnUrl(p.state), env, authorize ? { authorize } : undefined);
};
const intruder = await returnWith('intrus@example.com');
check('Google : adresse ni émetteur ni client refusée (défaut)', intruder.refus === 'adresse non autorisée', intruder.refus);
const unknown = await returnWith('intrus@example.com', async () => null);
check('Google : adresse inconnue refusée', Boolean(unknown.refus));
const clientAreaValue = startClientArea.headers.get('set-cookie').match(/^suivi_passage=([^;]+)/)[1];
const client = await returnWith('hugo@example.com', async (e) => (e === 'hugo@example.com' ? 'client' : null), clientAreaValue, pClientArea);
check('Google : client admis, renvoyé vers /espace', !client.refus && client.role === 'client' && client.redirection === '/espace', client.refus || client.redirection);
const clientSession = client.cookies?.[0]?.match(/^suivi_session=([^;]+)/)?.[1];
check('session du client : jamais émetteur', clientSession && (await M.issuerSession(req(`suivi_session=${clientSession}`), env)) === null);
const clientOnTracking = await returnWith('hugo@example.com', async () => 'client');
check('Google : client, retour /suivi remplacé par /espace', clientOnTracking.redirection === '/espace', clientOnTracking.redirection);

// 6. Allowed return paths by role
check('retourPour : émetteur vers /suivi/<jeton>', M.returnFor('emetteur', '/suivi/abcdefghijklmnop') === '/suivi/abcdefghijklmnop');
check('retourPour : émetteur, /espace ramené à /suivi', M.returnFor('emetteur', '/espace') === '/suivi');
check('retourPour : client, /suivi ramené à /espace', M.returnFor('client', '/suivi') === '/espace');
check('retourPour : chemin étranger ramené à l’accueil', M.returnFor('client', 'https://evil.example') === '/espace');
check('retourPour : PDF scellé admis, pour le client et l’émetteur', M.returnFor('client', '/espace/pdf/abc_D-1/1') === '/espace/pdf/abc_D-1/1' && M.returnFor('emetteur', '/espace/pdf/abc/2') === '/espace/pdf/abc/2');
check('retourPour : page d’offre admise', M.returnFor('client', '/o/abcdefghijklmnop') === '/o/abcdefghijklmnop' && M.returnFor('emetteur', '/o/abcdefghijklmnop/lecture') === '/o/abcdefghijklmnop/lecture');
check('retourPour : adresse fixe d’un devis admise', M.returnFor('client', '/document/D-209901-12') === '/document/D-209901-12');
check('retourPour : fausses adresses de document refusées', ['/document/x', '/document/D-2026', '/document/D-209901-12/x', '/document/209901-12'].every((c) => M.returnFor('client', c) === '/espace'));
check('retourPour : faux chemins de page refusés', ['/o/abc', '/o/abcdefghijklmnop/x', '/o/../suivi', '//o/abcdefghijklmnop'].every((c) => M.returnFor('client', c) === '/espace'));
check('retourPour : faux chemins de PDF refusés', ['/espace/pdfx', '/espace/pdf/abc/3', '/espace/pdf/../suivi', '/espace/pdf/abc/1/x', '/espace/pdf//1', '//evil.example/espace/pdf/abc/1'].every((c) => M.returnFor('client', c) === '/espace'));

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
