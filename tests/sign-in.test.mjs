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
const workspace = await M.verifyIdToken(await jwt({ ...base, sub: '111', hd: 'example.com' }), { clientId: 'client-google', nonce: 'n1' });
check('jeton : sub et domaine rendus', workspace.email === 'emetteur@example.com' && workspace.sub === '111' && workspace.hd === 'example.com', JSON.stringify(workspace));
const consumer = await M.verifyIdToken(await jwt({ ...base, sub: '111' }), { clientId: 'client-google', nonce: 'n1' });
check('jeton : hd à null sans domaine', !consumer.refus && consumer.sub === '111' && consumer.hd === null, JSON.stringify(consumer));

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

// 7. The issuer's Google account: Workspace domain (hd) and subject (sub), when configured. Never for a client.
// back(claims, vars, authorize): the return from Google of section 4, with these claims in the token and these variables
// in env. console.log is captured around the call only, since check prints through it: its lines come back in logs.
const back = async (claims, vars = {}, authorize) => {
  tokenResponse = { ok: true, json: async () => ({ id_token: await jwt({ ...base, nonce: passage.nonce, ...claims }) }) };
  const logs = [];
  const print = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    return { ...(await M.googleReturn(req(`suivi_passage=${passageValue}`), returnUrl(passage.state), { ...env, ...vars }, authorize ? { authorize } : undefined)), logs };
  } finally {
    console.log = print;
  }
};
const clientRole = async (e) => (e === 'client@example.net' ? 'client' : null);
check('émetteur : domaine exigé quand il est réglé', (await back({ hd: undefined }, { EMETTEUR_GOOGLE_HD: 'example.com' })).refus
  && (await back({ hd: 'autre.example' }, { EMETTEUR_GOOGLE_HD: 'example.com' })).refus && !(await back({ hd: 'example.com' }, { EMETTEUR_GOOGLE_HD: 'example.com' })).refus);
check('émetteur : sub épinglé', (await back({ sub: '333' }, { EMETTEUR_GOOGLE_SUB: '111,222' })).refus && !(await back({ sub: '222' }, { EMETTEUR_GOOGLE_SUB: '111,222' })).refus);
check('émetteur : sans réglage, rien d’exigé', !(await back({ sub: '333', hd: undefined }, {})).refus);
check('client : ni domaine ni sub exigés', !(await back({ email: 'client@example.net', hd: undefined }, { EMETTEUR_GOOGLE_HD: 'example.com' }, clientRole)).refus);

const pinned = { EMETTEUR_GOOGLE_HD: 'example.com', EMETTEUR_GOOGLE_SUB: '111,222' };
const otherDomain = await back({ sub: '222', hd: 'example.net' }, pinned);
check('émetteur : refus nommé, domaine', otherDomain.refus === 'émetteur : domaine', otherDomain.refus);
const otherSub = await back({ sub: '333', hd: 'example.com' }, pinned);
check('émetteur : refus nommé, sub', otherSub.refus === 'émetteur : sub', otherSub.refus);
const admitted = await back({ sub: '222', hd: 'example.com' }, pinned);
check('émetteur : bon domaine et bon sub, session ouverte', !admitted.refus && admitted.role === 'emetteur' && /^suivi_session=/.test(admitted.cookies?.[0] || ''), admitted.refus);
check('émetteur : jeton sans sub refusé quand le sub est épinglé', (await back({}, { EMETTEUR_GOOGLE_SUB: '111' })).refus === 'émetteur : sub');
check('émetteur : liste des sub, espaces autour ignorés', !(await back({ sub: '222' }, { EMETTEUR_GOOGLE_SUB: ' 111 , 222 ' })).refus);
check('émetteur : réglages vides, comme absents', !(await back({ sub: '333' }, { EMETTEUR_GOOGLE_HD: ' ', EMETTEUR_GOOGLE_SUB: ' , ' })).refus);
check('émetteur : domaine sans égard à la casse', !(await back({ hd: 'example.com' }, { EMETTEUR_GOOGLE_HD: 'Example.COM' })).refus);

// The log line that gives the issuer's sub to pin, written with escapes: U+2019 apostrophe, U+202F before the colon.
const subLine = (sub) => `connexion Google de l\u2019émetteur, sub ${sub}\u202f: à épingler dans EMETTEUR_GOOGLE_SUB`;
const unpinned = await back({ sub: '333' }, {});
check('émetteur sans sub épinglé : une ligne de log, avec son sub seul', unpinned.logs.length === 1 && unpinned.logs[0] === subLine('333') && !unpinned.logs[0].includes('@'), unpinned.logs.join(' | '));
check('émetteur, réglage du sub vide : la ligne aussi', (await back({ sub: '333' }, { EMETTEUR_GOOGLE_SUB: ' , ' })).logs.join(' | ') === subLine('333'));
// The rollout order: the domain set first, the sub then read in the log.
const domainOnly = await back({ sub: '333', hd: 'example.com' }, { EMETTEUR_GOOGLE_HD: 'example.com' });
check('émetteur, domaine seul réglé : admis, la ligne aussi', !domainOnly.refus && domainOnly.logs.join(' | ') === subLine('333'), domainOnly.refus || domainOnly.logs.join(' | '));
check('émetteur au sub épinglé : aucune ligne', (await back({ sub: '222' }, { EMETTEUR_GOOGLE_SUB: '111,222' })).logs.length === 0);
check('émetteur refusé pour son domaine : aucune ligne', (await back({ sub: '333', hd: 'example.net' }, { EMETTEUR_GOOGLE_HD: 'example.com' })).logs.length === 0);
check('client : aucune ligne', (await back({ email: 'client@example.net', sub: '444' }, {}, clientRole)).logs.length === 0);
check('émetteur, jeton sans sub : aucune ligne', (await back({}, {})).logs.length === 0);

// The rule alone: the cause, the domain first. Optional call, so that its absence reads as a failure, not a crash.
check('issuerGoogleRefusal : la cause, ou null', M.issuerGoogleRefusal?.({ EMETTEUR_GOOGLE_HD: 'example.com' }, { sub: '1', hd: null }) === 'domaine'
  && M.issuerGoogleRefusal?.({ EMETTEUR_GOOGLE_SUB: '111' }, { sub: '1', hd: null }) === 'sub'
  && M.issuerGoogleRefusal?.({}, { sub: null, hd: null }) === null);
check('issuerGoogleRefusal : le domaine avant le sub', M.issuerGoogleRefusal?.({ EMETTEUR_GOOGLE_HD: 'example.com', EMETTEUR_GOOGLE_SUB: '111' }, { sub: '1', hd: 'example.net' }) === 'domaine');

console.log(failures ? `${failures} échec(s)` : 'tous les cas passent');
process.exit(failures ? 1 : 0);
