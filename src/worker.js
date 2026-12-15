// The issuer's interactive web offer: one page per recipient, reading measurement with consent.
//
//   GET  /o/<jeton>            the document; for the signed-in issuer, the issuer's signature when an agreement awaits it
//   GET  /document/<réf.>      fixed address of a document (D-<n°> for a quote, NDA-<CLIENT>…): after sign-in,
//                              each recipient goes to their own page
//   GET  /o/<jeton>/lecture    what is measured, as seen by the reader (the same figures as the issuer's)
//   GET  /o/<jeton>/devis.pdf|annexe.pdf|devis.png|annexe.png|signature.png   files of the quote, behind the page's guard
//   GET  /o/<jeton>/accord.pdf|accord.png       files of an agreement, same guard
//   POST /api/visite|temps|clic|oubli   measurements, sent only after consent (see public/ecrin.js)
//   GET  /suivi[/<jeton>]      the issuer's tracking page, through their session (sign-in.js)
//   GET  /connexion            sign-in: email code (code.js) or Google; the address decides the role
//   POST /connexion/code       code request; same response, same duration, whether the address has documents or not
//   POST /connexion/verifier   code entry
//   GET  /espace               client area: their documents, their status, the files; nothing there is measured
//   GET  /espace/pdf/<jeton>/<1|2>   sealed quote or annex, read from Documenso
//   GET|POST /desabonnement    target of the codes' List-Unsubscribe header: nothing to turn off, no write
//   GET  /aide/signature       help for reading a signed quote in Acrobat (public, nothing there is measured)
//   POST /api/documenso        Documenso webhook: the envelope is reread from Documenso, then the signature or refusal is
//                              attached to the page through the signer's token. Refusal happens in Documenso's panel
//                              (public/ecrin.js), on behalf of the signer. The 15-minute task catches up on a lost webhook
//   GET  /sante                health, for the sentinel: live version, last run of the task
//   POST /api/inviter          invitation of a colleague by the signer, if the issuer allowed it: reading page and email
//   POST /suivi/<jeton>/retirer   withdrawal of a reader by the issuer, after a page that states its effect: their link
//                                 no longer leads anywhere; /retablir restores it
//   POST /suivi/<jeton>/lecteur   addition of a reader by the issuer, on the signer's page: no email goes out
//   POST /suivi/<jeton>/reglage   quote settings by the issuer: sign-in required, invitations allowed
//   POST /suivi/<jeton>/prevenir  invitation to sign an agreement, by the issuer: preview, then send, one per day
//   POST /suivi/<jeton>/relancer  reminder for a quote awaiting its signature, by the issuer: preview, then send, one per
//                                 week, at 08:30 when requested at night
//   POST /suivi/<jeton>/acceptation           acceptance of a quote received outside the tool, noted by the issuer on the
//                                             signer's page: date of the yes, origin, note; no email goes out
//   POST /suivi/<jeton>/acceptation/retirer   withdrawal of that noted acceptance, after a page that states its effect
//
// Reading measurement: nothing is written without consent; no IP address, browser or header is kept.
// Sign-in: the email address and the date, for rate limits (24 hours) and the security log; never the IP.
// The signed-in issuer is never measured on a recipient's page: they see it as a preview.
// An agreement is signed by both sides, the issuer first: the signed-in issuer signs from the signer's page.
// Languages: each request computes its locale once, T (pageLocale, src/i18n.js), and passes it to whatever renders a
// text; emails speak the issuer's language (issuerLocale).

import { TITLES, OFFERS, refOf, isAgreement, isExpired } from './content.js';
import { loadCatalog, readDocument } from './documents.js';
import { emails } from './texts.js';
import { views, groupVisits, shortName, esc, pdfOf, linkOf } from './views.js';
import { pageLocale, issuerLocale, identity, appOrigin } from './i18n.js';
import { googleStart, googleReturn, microsoftStart, microsoftReturn, microsoftSignInReady, endSession, signInReady, readSession, roleOf, returnFor, home, openSession, normalize, isIssuer, issuerSession as issuer, revoke, SESSION_DURATION } from './sign-in.js';
import { requestCode, verifyCode, isValidAddress, codeHeaders, REQUEST_RETENTION } from './code.js';
import { emailReady, sendEmail } from './email.js';
import { signedPdf, documensoReady, documensoOrigin, issuerSignature, readEnvelope } from './documenso.js';
import { schedule, openNotification, task, previewOpen, notify, previewReminder, remind, reminders, reminderAllowedOn, departure, paris } from './notifications.js';
import { canNote, parseNote, todayParis } from './acceptance.js';

// Reading measurement extended beyond 2026 (2026-10-20): consent given with the current text, version 2,
// covers measurements deleted one year after the last visit. Measurements taken under version 1 are still deleted at the
// end of 2026, as that text announced.
const MEASUREMENT_END_V1 = '2026-12-31T23:59:59+01:00';
const CONSENT_VERSION = 2;
const MEASUREMENT_RETENTION_MS = 365 * 86400_000;
// Consent valid for six months, then asked again, as the banner does in the browser: CNIL good practice
// (recommendation of 2020-09-17 on trackers). The measurements themselves stay one year after the last visit.
const CONSENT_VALIDITY_MS = 183 * 86400_000;
// Allowed click targets: an action on a catalog document, or an outgoing link. The catalog changes without a deployment.
const clickTarget = (target) => {
  const m = /^(signer|signe|refuser|refuse|pdf|version|annexe):([a-z]+)$/.exec(target);
  return m ? m[2] !== 'tout' && Object.hasOwn(OFFERS, m[2]) : /^lien:https:\/\//.test(target);
};
// Site files, served by ASSETS: fonts, stylesheet, scripts, favicon, robots.txt.
const SITE_FILE = /^\/(fonts\/[a-z0-9-]+\.woff2|[a-z]+\.(css|js|svg|txt))$/;
const MS_MAX_PER_SEND = 20_000; // the script sends every 15 s: beyond that, it is an error or fraud
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
const VISIT = /^[a-z0-9]{8,32}$/;

// Security headers, from the configuration: frames come only from Documenso's origin (DOCUMENSO_URL), for its signing
// panel; without it, no frame-src, hence no frame at all.
const security = (env) => {
  const documenso = documensoOrigin(env);
  return {
    'content-security-policy':
      `default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; img-src 'self'; connect-src 'self'; ${documenso ? `frame-src ${documenso}; ` : ''}base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    'x-content-type-options': 'nosniff',
    // same-origin rather than no-referrer (review of 2026-10-19): under no-referrer, Firefox sends "Origin: null" on
    // sendBeacon, and the origin check refused all measurement. No referrer goes out to another site for all that.
    'referrer-policy': 'same-origin',
    'x-robots-tag': 'noindex, nofollow',
    'strict-transport-security': 'max-age=31536000',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  };
};

// Sign-in pages: their forms must be able to submit. Everywhere else, form-action 'none'.
// Referrer-Policy same-origin, as everywhere: with no-referrer, the browser sends "Origin: null" on a POST, even to
// the same site, and the origin check would refuse every form (measured on 2026-09-29).
const forms = (env) => ({
  'content-security-policy': security(env)['content-security-policy'].replace("form-action 'none'", "form-action 'self'"),
});

// vary: a page speaks the browser's language (Accept-Language), and no cache may serve it to another language.
const html = (env, content, status = 200, extra = {}) =>
  new Response(content, {
    status: status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', vary: 'Accept-Language', ...security(env), ...extra },
  });

const json = (env, obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status: status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...security(env) },
  });

// A page of the Worker itself, in the layout of the others: a title and one line. text: plain text, or the markup of a
// …Html key of the locale.
const notice = (env, T, title, text, status = 200) => html(env, views(T).simplePage(title, `<p class="vide">${text}</p>`), status);
const notFound = (env, T) => notice(env, T, T.server.notFound.title, T.server.notFound.textHtml, 404);
const restricted = (env, T) => notice(env, T, T.server.restricted.title, T.server.restricted.issuer, 403);
const restrictedClient = (env, T) => notice(env, T, T.server.restricted.title, T.server.restricted.trackingHtml, 403);
const redirect = (location, cookies = []) => {
  const h = new Headers({ location: location, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
};
const signInPage = (env, T, options, status = 200) =>
  // MICROSOFT_BOUTON = "non" hides the button, routes kept for tests (wrangler.toml).
  html(env, views(T).renderSignIn({ google: signInReady(env), microsoft: microsoftSignInReady(env) && env.MICROSOFT_BOUTON !== 'non', ...options }), status, forms(env));

// Security log of sign-ins, kept for one year.
const LOG_RETENTION = 365 * 86400_000;
async function log(env, email, signInMethod) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM journal_connexion WHERE a < ?').bind(new Date(Date.now() - LOG_RETENTION).toISOString()),
    env.DB.prepare('INSERT INTO journal_connexion (email, moyen, a) VALUES (?, ?, ?)').bind(email, signInMethod, new Date().toISOString()),
    env.DB.prepare('UPDATE destinataire SET dernier_contact = ? WHERE email = ?').bind(new Date().toISOString(), email),
  ]);
}

// Session and role of the request: { email, role } or null. The role is reread on each request.
async function who(request, env) {
  const s = await readSession(request, env);
  if (!s) return null;
  const role = await roleOf(env, s.email);
  // The issuer role only counts through Google, as for the tracking page (issuerSession).
  if (role === 'emetteur' && s.moyen !== 'google') return null;
  return role ? { email: s.email, role } : null;
}

// Sign-in form: refused if it comes from another origin.
const foreignOrigin = (request, url) => {
  const o = request.headers.get('origin');
  return Boolean(o) && o !== url.origin;
};

async function fields(request) {
  try {
    const f = await request.formData();
    return { email: normalize(f.get('email')), code: String(f.get('code') || ''), retour: String(f.get('retour') || '') || null };
  } catch {
    return { email: '', code: '', retour: null };
  }
}

async function postSignIn(route, request, env, T, ctx, url) {
  const { email, code, retour: returnTo } = await fields(request);
  if (foreignOrigin(request, url)) return signInPage(env, T, { error: 'origine', returnTo: returnTo }, 403);
  if (!env.SESSION_SECRET || !emailReady(env)) return signInPage(env, T, { error: T.server.signIn.codeNotConfigured, returnTo: returnTo }, 503);
  if (!isValidAddress(email)) return signInPage(env, T, { error: 'adresse', email, returnTo: returnTo }, 400);
  // Per-IP-address limit, kept by Cloudflare (wrangler.toml, LIMITE_CONNEXION): nothing of it stays in the database or the log.
  // Beyond it, a code request gets the same page as any other, without a send; a code entry is refused.
  const ip = request.headers.get('cf-connecting-ip');
  const allowed = !env.LIMITE_CONNEXION || !ip || (await env.LIMITE_CONNEXION.limit({ key: ip })).success;

  if (route === 'code') {
    if (!allowed) return signInPage(env, T, { step: 'code', email, returnTo: returnTo });
    // Same page and same duration in every case: the work runs after the response.
    ctx.waitUntil(
      requestCode(env, email, { roleOf: roleOf })
        .then((outcome) => console.log('demande de code :', outcome))
        .catch((e) => console.error('demande de code, échec :', e.message)),
    );
    return signInPage(env, T, { step: 'code', email, returnTo: returnTo });
  }

  if (!allowed) return signInPage(env, T, { step: 'code', email, returnTo: returnTo, error: 'code' }, 400);
  const v = await verifyCode(env, email, code);
  // Same page, same status, whatever the reason: a pending code must not be guessable.
  if (!v.ok) return signInPage(env, T, { step: 'code', email, returnTo: returnTo, error: 'code' }, 400);
  const role = await roleOf(env, email);
  if (!role) return signInPage(env, T, { step: 'code', email, returnTo: returnTo, error: 'code' }, 400); // address withdrawn between the request and the entry
  await log(env, email, 'code');
  return redirect(returnFor(role, returnTo), [await openSession(email, 'code', env)]);
}

// Sealed PDF: to the client whose address is the page's, or to the issuer.
async function sealedPdf(request, env, T, pageToken, order) {
  const q = await who(request, env);
  if (!q) return redirect(`/connexion?retour=${encodeURIComponent(`/espace/pdf/${pageToken}/${order}`)}`);
  const d = await recipient(env, pageToken);
  if (!d) return notFound(env, T);
  if (q.role !== 'emetteur' && normalize(d.email) !== q.email) {
    // Another recipient of the same quote: the same sealed quote, through their own page.
    const ownPage = await quotePageFor(env, d, q.email);
    if (!ownPage) return notice(env, T, T.server.restricted.title, T.server.restricted.notInArea, 403);
    return redirect(`/espace/pdf/${ownPage}/${order}`);
  }
  return serveSignedPdf(env, T, d, order);
}

// The sealed quote or annex of a signed page. Always behind sign-in: Documenso's certificate,
// attached to the PDF, gives the signer's IP address and device.
async function serveSignedPdf(env, T, d, order) {
  // Read-only page: the signature is that of the signer's page.
  const sig = await env.DB.prepare('SELECT statut, enveloppe FROM signature WHERE jeton = ?').bind(d.page_signataire || d.jeton).first();
  if (sig?.statut !== 'signe' || !documensoReady(env)) return notFound(env, T);
  if (isAgreement(OFFERS[d.offre]) && order !== 1) return notFound(env, T); // an agreement has no annex
  let stream;
  try {
    stream = await signedPdf(env, sig.enveloppe, order);
  } catch (e) {
    console.error('PDF scellé :', e.message);
    return notice(env, T, T.server.unavailable.title, T.server.unavailable.signedPdf, 502);
  }
  if (!stream) return notFound(env, T);
  const o = OFFERS[d.offre] || null;
  // File names follow those of the documents, in their language; without a number, the issuer's short name.
  const name = isAgreement(o) ? `${o.fichier}-signe.pdf` : `${order === 1 ? 'Devis' : 'Annexe'}-${o?.numero || identity(env).short}-signe.pdf`;
  return new Response(stream, {
    headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store', ...security(env) },
  });
}

// The issuer's test pages carry "(essai)" (test) in their name: the issuer can test the measurement there.
const isTest = (d) => /\(essai\)/.test(d.nom || '');

// A page withdrawn by the issuer no longer exists for anyone: no page, no measurement, no PDF. Only the tracking page sees it.
// The acceptance of a quote (2026-12-15) is read on the group, like its signature: the signer's page carries it.
async function recipient(env, pageToken, { withdrawn = false } = {}) {
  if (!TOKEN.test(pageToken || '')) return null;
  return env.DB.prepare(
    `SELECT d.*, s.statut AS signature_statut, s.a AS signature_a, g.nom AS signataire_nom, g.fonction AS signataire_fonction,
            e.a AS emetteur_signe_le, s.par AS signe_par, p.nom AS signe_par_nom,
            x.a AS acceptation_a, x.moyen AS acceptation_moyen, x.origine AS acceptation_origine, x.note AS acceptation_note,
            x.version AS acceptation_version
       FROM destinataire d LEFT JOIN signature s ON s.jeton = COALESCE(d.page_signataire, d.jeton)
       LEFT JOIN destinataire g ON g.jeton = COALESCE(d.page_signataire, d.jeton)
       LEFT JOIN destinataire p ON p.jeton = s.par
       LEFT JOIN signature_emetteur e ON e.enveloppe = g.enveloppe
       LEFT JOIN acceptation x ON x.jeton = COALESCE(d.page_signataire, d.jeton)
      WHERE d.jeton = ?${withdrawn ? '' : ' AND d.retire_le IS NULL'}`,
  ).bind(pageToken).first();
}

// Page of this address in the same quote (signer and readers), or null.
async function quotePageFor(env, d, email) {
  const r = await env.DB.prepare(
    'SELECT jeton FROM destinataire WHERE COALESCE(page_signataire, jeton) = ? AND email = ? AND retire_le IS NULL ORDER BY cree_le LIMIT 1',
  ).bind(d.page_signataire || d.jeton, email).first();
  return r?.jeton || null;
}

// Files of a page: the quote, the annex, their thumbnails and the issuer's signature. R2 objects f/…, never
// served directly: each goes through its page's guard, sign-in required or not according to the quote's setting.
const PAGE_FILES = { 'devis.pdf': (f) => f, 'annexe.pdf': (f) => f.replace(/Devis-/, 'Annexe-'),
  'devis.png': (f) => f.replace(/\.pdf$/, '-p1.png'), 'annexe.png': (f) => f.replace(/Devis-/, 'Annexe-').replace(/\.pdf$/, '-p1.png'),
  'signature.png': (f) => f.replace(/[^/]+$/, 'signature-bp.png'),
  'accord.pdf': (f) => f, 'accord.png': (f) => f.replace(/\.pdf$/, '-p1.png') };
// An agreement serves only its own files, a quote its own: never one through the other.
const AGREEMENT_FILES = new Set(['accord.pdf', 'accord.png']);
// Replaced version of a reissued quote (versions approved on 2026-10-30): "version-1.pdf" serves
// Devis-<numéro>-v1.pdf, next to the current quote, only for a version that the quote declares.
const FILE_VERSION = /^version-(\d{1,2})\.pdf$/;
async function serveFile(request, env, T, url, d, name) {
  const agreement = isAgreement(OFFERS[d.offre]);
  const v = name.match(FILE_VERSION);
  if (v && (agreement || !(OFFERS[d.offre]?.versions || []).some((x) => x.version === Number(v[1])))) return notFound(env, T);
  const path = v ? (f) => f.replace(/\.pdf$/, `-v${v[1]}.pdf`) : PAGE_FILES[name];
  if (agreement !== AGREEMENT_FILES.has(name)) return notFound(env, T);
  const source = pdfOf(d);
  const reason = agreement ? /^\/f\/[A-Za-z0-9_-]+\/Accord-[A-Za-z0-9-]+\.pdf$/ : /^\/f\/[A-Za-z0-9_-]+\/Devis-[\d-]+\.pdf$/;
  if (!source || !reason.test(source)) return notFound(env, T);
  const r = await readDocument(env, path(source));
  if (!r) return notFound(env, T);
  const file = path(source).split('/').pop();
  return new Response(r.body, {
    headers: {
      'content-type': name.endsWith('.pdf') ? 'application/pdf' : 'image/png',
      ...(name.endsWith('.pdf') ? { 'content-disposition': `inline; filename="${file}"` } : {}),
      'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer',
    },
  });
}

// A client's logo, at /logos/<clé>.png: R2 object logos/<clé>.png.
async function serveLogo(env, T, p) {
  const o = await readDocument(env, p);
  if (!o) return notFound(env, T);
  return new Response(o.body, {
    headers: { 'content-type': 'image/png', etag: o.httpEtag, 'cache-control': 'private, max-age=0, must-revalidate', 'x-content-type-options': 'nosniff' },
  });
}

// Sign-in required (quote setting): the page, its measurements and its calls open only to the session of its address,
// or to the issuer's. Without a session: redirect to sign-in, then back to the page. Another address: refusal.
async function accessGuard(request, env, T, d, path, { api = false } = {}) {
  if (!d.acces_verifie) return null;
  const q = await who(request, env);
  if (q && (q.role === 'emetteur' || q.email === normalize(d.email))) return null;
  if (q) {
    // Another recipient of the same quote: to their own page. Every link of the document takes each person to their own
    // page (2026-10-01).
    const ownPage = await quotePageFor(env, d, q.email);
    if (ownPage && !api) return redirect(`/o/${ownPage}${path.replace(/^\/o\/[^/]+/, '')}`);
  }
  if (api) return json(env, { ok: false, raison: 'connexion' }, 401);
  if (q) return notice(env, T, T.server.restricted.title, T.server.restricted.otherAddressHtml, 403);
  return redirect(`/connexion?retour=${encodeURIComponent(path)}`);
}

// The issuer's signature on an agreement (2026-10-01):
// offered to the signed-in issuer, on the signer's page, as long as it is missing. Its link is read from Documenso,
// never from the database.
// Signed in Documenso but not yet in the database (late or lost webhook): stored here, as the webhook would.
// Documenso unreachable: { indisponible }, the page is displayed and says so.
async function fetchIssuerSignature(env, d, ctx) {
  if (!isAgreement(OFFERS[d.offre]) || d.page_signataire || d.emetteur_signe_le || !d.enveloppe) return null;
  let s;
  try {
    s = await issuerSignature(env, d.enveloppe, (email) => isIssuer(env, email));
  } catch {
    return { indisponible: true };
  }
  if (s?.signeLe) {
    const inserted = await env.DB.prepare('INSERT INTO signature_emetteur (enveloppe, a) VALUES (?, ?) ON CONFLICT (enveloppe) DO NOTHING').bind(d.enveloppe, s.signeLe).run();
    if (inserted.meta?.changes) await openNotification(env, ctx, d.enveloppe);
    d.emetteur_signe_le = s.signeLe;
  }
  return s;
}

// Readers of the same quote, for the "Lecteurs" (Readers) line of the page: names only, never the addresses; moi: the
// page itself.
async function readersOf(env, d) {
  return (await env.DB.prepare(
    'SELECT jeton, nom FROM destinataire WHERE page_signataire = ? AND cosigne = 0 AND retire_le IS NULL ORDER BY cree_le, nom',
  ).bind(d.page_signataire || d.jeton).all()).results
    .map((r) => ({ nom: shortName(r.nom).replace(/\s*\(essai\)$/, ''), moi: r.jeton === d.jeton }));
}

// Possible signers of a document (2026-11-27): the signer's page, then the co-signers.
// The first signature counts for all. Only one: the page is displayed as before.
export async function signersOf(env, grp) {
  return (await env.DB.prepare(
    `SELECT jeton, nom, email, fonction, refuse_le, refus_motif, page_signataire FROM destinataire
      WHERE (jeton = ? OR (page_signataire = ? AND cosigne = 1)) AND retire_le IS NULL ORDER BY page_signataire IS NOT NULL, cree_le, nom`,
  ).bind(grp, grp).all()).results;
}

// Linked pages, for the tracking detail page: a signer's readers, or a reader's signer.
async function linkedPages(env, d) {
  if (d.page_signataire) {
    const signer = await env.DB.prepare('SELECT jeton, nom FROM destinataire WHERE jeton = ?').bind(d.page_signataire).first();
    return { signer, me: d, access: Boolean(d.acces_verifie), remind: d.cosigne ? await reminderBlockOf(env, d) : null };
  }
  const readers = (await env.DB.prepare(
    'SELECT jeton, nom, email, cree_le, invite_par, retire_le, cosigne FROM destinataire WHERE page_signataire = ? ORDER BY cree_le, nom',
  ).bind(d.jeton).all()).results;
  let notifyBlock = null;
  if (canNotify(d) && emailReady(env)) {
    const last = await env.DB.prepare("SELECT MAX(envoye_le) AS a FROM avis WHERE jeton = ? AND type = 'ouvert'").bind(d.jeton).first();
    notifyBlock = { firstName: shortName(d.nom).split(/\s+/)[0], notifiedOn: last?.a || null };
  }
  return { readers: readers.filter((l) => !l.cosigne), cosigners: readers.filter((l) => l.cosigne), canInvite: Boolean(d.peut_inviter),
    access: Boolean(d.acces_verifie), notify: notifyBlock, remind: await reminderBlockOf(env, d) };
}

// Reminders for a quote: the record, always; the button, as long as the quote awaits its signature.
async function reminderBlockOf(env, d) {
  const trace = OFFERS[d.offre]?.numero && !isAgreement(OFFERS[d.offre]) ? await reminders(env, d.jeton) : [];
  if (!trace.length && !(canRemind(d) && emailReady(env))) return null;
  return { firstName: shortName(d.nom).split(/\s+/)[0], trace, open: canRemind(d) && emailReady(env), allowedOn: await reminderAllowedOn(env, d.jeton) };
}

// "Relancer" (Send a reminder) button: the signer's page of a numbered quote, not accepted, signed, declined, expired or
// withdrawn, with an address. A co-signer can also be reminded, as long as they have not declined.
const canRemind = (d) => Boolean(OFFERS[d.offre]?.numero) && !isAgreement(OFFERS[d.offre]) && (!d.page_signataire || Boolean(d.cosigne))
  && !d.retire_le && !d.refuse_le && Boolean(d.email) && !d.acceptation_a && !d.signature_statut && !isExpired(OFFERS[d.offre]);

// "Prévenir" (Notify) button: the signer's page of an agreement that the issuer has signed, and that the signer has neither
// signed nor declined; an address to write to.
const canNotify = (d) => isAgreement(OFFERS[d.offre]) && !d.page_signataire && !d.retire_le && Boolean(d.email)
  && Boolean(d.emetteur_signe_le) && !d.signature_statut;

// Consent in force: the page's last choice is consent given with the current text. A version 1 consent no longer
// covers a new measurement: the reader sees the banner again, with the text that announces the one-year retention.
async function hasConsented(env, pageToken) {
  const r = await env.DB.prepare(
    "SELECT choix, version, a FROM choix WHERE jeton = ? ORDER BY a DESC LIMIT 1",
  ).bind(pageToken).first();
  return r?.choix === 'accord' && (r.version || 1) >= CONSENT_VERSION && Date.now() - new Date(r.a).getTime() < CONSENT_VALIDITY_MS;
}

async function measurements(env, pageToken) {
  const visits = (await env.DB.prepare(
    `SELECT v.id, v.debut, v.fin, COALESCE(SUM(t.ms), 0) AS ms
       FROM visite v LEFT JOIN temps t ON t.visite = v.id
      WHERE v.jeton = ? GROUP BY v.id ORDER BY v.debut`,
  ).bind(pageToken).all()).results;
  const sections = (await env.DB.prepare(
    `SELECT t.section, SUM(t.ms) AS ms FROM temps t JOIN visite v ON v.id = t.visite
      WHERE v.jeton = ? GROUP BY t.section`,
  ).bind(pageToken).all()).results;
  const clicks = (await env.DB.prepare(
    `SELECT c.cible, c.a FROM clic c JOIN visite v ON v.id = c.visite WHERE v.jeton = ? ORDER BY c.a`,
  ).bind(pageToken).all()).results;
  const agreement = await env.DB.prepare(
    "SELECT a FROM choix WHERE jeton = ? AND choix = 'accord' ORDER BY a DESC LIMIT 1",
  ).bind(pageToken).first();
  const d = await env.DB.prepare('SELECT offre, page_signataire, cosigne, refuse_le, refus_motif FROM destinataire WHERE jeton = ?').bind(pageToken).first();
  const sig = await env.DB.prepare('SELECT statut, a, motif FROM signature WHERE jeton = ?').bind(d?.page_signataire || pageToken).first()
    || (d?.refuse_le ? { statut: 'refuse', a: d.refuse_le, motif: d.refus_motif } : null);
  // The document's acceptance, on the signer's page like its signature. signataire: the signer's own page, neither a reader
  // nor a co-signer.
  const acceptance = await env.DB.prepare('SELECT a, moyen, origine, note, version, enregistre_le FROM acceptation WHERE jeton = ?')
    .bind(d?.page_signataire || pageToken).first();
  return { visites: visits, sections, clics: clicks, accord: agreement?.a, offre: d?.offre || null, signature: sig || null,
    acceptation: acceptance || null, lectureSeule: Boolean(d?.page_signataire) && !d?.cosigne, signataire: Boolean(d) && !d.page_signataire };
}

// One row per page sent, for the tracking table.
async function tracking(env) {
  const rows = (await env.DB.prepare(
    `SELECT d.jeton, d.nom, d.offre, d.service, d.cree_le, d.email, d.page_signataire, d.invite_par, d.retire_le, d.acces_verifie,
            d.cosigne, d.refuse_le, d.refus_motif,
            (SELECT g.nom FROM destinataire g WHERE g.jeton = d.invite_par) AS invite_par_nom,
            (SELECT g.cree_le FROM destinataire g WHERE g.jeton = COALESCE(d.page_signataire, d.jeton)) AS groupe_cree_le,
            (SELECT g.nom FROM destinataire g WHERE g.jeton = COALESCE(d.page_signataire, d.jeton)) AS groupe_nom,
            (SELECT COUNT(*) FROM visite v WHERE v.jeton = d.jeton) AS visites,
            (SELECT MAX(v.debut) FROM visite v WHERE v.jeton = d.jeton) AS derniere,
            (SELECT COALESCE(SUM(t.ms), 0) FROM temps t JOIN visite v ON v.id = t.visite WHERE v.jeton = d.jeton) AS ms,
            (SELECT MAX(c.a) FROM choix c WHERE c.jeton = d.jeton AND c.choix = 'accord') AS accord,
            (SELECT COUNT(*) FROM clic c JOIN visite v ON v.id = c.visite WHERE v.jeton = d.jeton AND c.cible LIKE 'signer:%') AS signature_ouverte,
            (SELECT s.statut FROM signature s WHERE s.jeton = COALESCE(d.page_signataire, d.jeton)) AS signature_statut,
            (SELECT s.a FROM signature s WHERE s.jeton = COALESCE(d.page_signataire, d.jeton)) AS signature_a,
            (SELECT s.motif FROM signature s WHERE s.jeton = COALESCE(d.page_signataire, d.jeton)) AS signature_motif,
            (SELECT x.a FROM acceptation x WHERE x.jeton = COALESCE(d.page_signataire, d.jeton)) AS acceptation_a,
            (SELECT x.origine FROM acceptation x WHERE x.jeton = COALESCE(d.page_signataire, d.jeton)) AS acceptation_origine,
            d.enveloppe, (SELECT e.a FROM signature_emetteur e WHERE e.enveloppe = d.enveloppe) AS emetteur_signe_le
       FROM destinataire d
      ORDER BY groupe_cree_le DESC, groupe_nom, COALESCE(d.page_signataire, d.jeton),
               (d.page_signataire IS NOT NULL) + (d.page_signataire IS NOT NULL AND d.cosigne = 0), d.cree_le, d.nom`,
  ).all()).results;
  // The pages of the same signer stay together, even when two groups have the same date and the same name: four
  // quotes created in the same second for the same signer got mixed up. Within the group: the signer,
  // the co-signer, then the readers.
  // Openings grouped as on the measurements page: a reload does not count as an opening.
  const visits = (await env.DB.prepare('SELECT jeton, debut, fin FROM visite ORDER BY jeton, debut').all()).results;
  const byToken = {};
  for (const v of visits) (byToken[v.jeton] ||= []).push(v);
  return rows.map((l) => ({ ...l, ouvertures: groupVisits(byToken[l.jeton] || []).length }));
}

// ─── Measurement API ─────────────────────────────────────────────────────────
async function readBody(request) {
  try {
    return JSON.parse(await request.text()); // sendBeacon sends text/plain
  } catch {
    return null;
  }
}

async function api(route, request, env, T, ctx) {
  // A page from another host of the domain (the company website) would send the session: only the offer page talks to the API.
  if (foreignOrigin(request, new URL(request.url))) return json(env, { ok: false }, 403);
  const b = await readBody(request);
  if (!b) return json(env, { ok: false }, 400);
  const d = await recipient(env, b.t);
  if (!d) return json(env, { ok: false }, 404);
  const guard = await accessGuard(request, env, T, d, '', { api: true });
  if (guard) return guard;
  // The signed-in issuer leaves no trace on a recipient's page: no consent, no measurement, no withdrawal.
  if (!isTest(d) && (await issuer(request, env))) return json(env, { ok: false, raison: 'émetteur' }, 403);
  const now = new Date().toISOString();

  if (route === 'choix') {
    if (b.choix !== 'accord' && b.choix !== 'refus') return json(env, { ok: false }, 400);
    // A refusal is only kept in the browser; here, only consent is recorded as proof (GDPR, art. 7), with the language of
    // the text accepted: the page's, the browser's (src/i18n.js).
    if (b.choix === 'accord') {
      await env.DB.prepare('INSERT INTO choix (jeton, choix, a, version, langue) VALUES (?, ?, ?, ?, ?)').bind(d.jeton, 'accord', now, CONSENT_VERSION, T.lang).run();
    }
    return json(env, { ok: true });
  }

  if (route === 'oubli') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM temps WHERE visite IN (SELECT id FROM visite WHERE jeton = ?)').bind(d.jeton),
      env.DB.prepare('DELETE FROM clic WHERE visite IN (SELECT id FROM visite WHERE jeton = ?)').bind(d.jeton),
      env.DB.prepare('DELETE FROM visite WHERE jeton = ?').bind(d.jeton),
      env.DB.prepare("INSERT INTO choix (jeton, choix, a, version) VALUES (?, 'retrait', ?, ?)").bind(d.jeton, now, CONSENT_VERSION),
    ]);
    return json(env, { ok: true });
  }

  // Every measurement requires consent in force, checked here and not only in the browser.
  if (!(await hasConsented(env, d.jeton))) return json(env, { ok: false, raison: 'sans accord' }, 403);
  if (!VISIT.test(b.v || '')) return json(env, { ok: false }, 400);

  if (route === 'visite') {
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO visite (id, jeton, debut, fin) VALUES (?, ?, ?, ?)').bind(b.v, d.jeton, now, now),
      env.DB.prepare('UPDATE destinataire SET dernier_contact = ? WHERE jeton = ?').bind(now, d.jeton),
    ]);
    // First measured visit of the page: the key allows only one notification, even after a withdrawal then a new consent.
    await schedule(env, ctx, { type: 'visite', key: `visite:${d.jeton}`, pageToken: d.jeton, trail: d.page_signataire || d.jeton, a: now });
    return json(env, { ok: true });
  }

  const visit = await env.DB.prepare('SELECT id FROM visite WHERE id = ? AND jeton = ?').bind(b.v, d.jeton).first();
  if (!visit) return json(env, { ok: false }, 404);

  if (route === 'temps') {
    const batches = [];
    for (const [section, ms] of Object.entries(b.d || {})) {
      if (!Object.hasOwn(TITLES, section)) continue;
      const n = Math.min(Math.max(0, Math.round(Number(ms) || 0)), MS_MAX_PER_SEND);
      if (!n) continue;
      batches.push(
        env.DB.prepare(
          'INSERT INTO temps (visite, section, ms) VALUES (?, ?, ?) ON CONFLICT (visite, section) DO UPDATE SET ms = ms + excluded.ms',
        ).bind(b.v, section, n),
      );
    }
    batches.push(env.DB.prepare('UPDATE visite SET fin = ? WHERE id = ?').bind(now, b.v));
    await env.DB.batch(batches);
    return json(env, { ok: true });
  }

  if (route === 'clic') {
    const target = String(b.c || '').slice(0, 300);
    if (!clickTarget(target)) return json(env, { ok: false }, 400);
    await env.DB.prepare('INSERT INTO clic (visite, cible, a) VALUES (?, ?, ?)').bind(b.v, target, now).run();
    return json(env, { ok: true });
  }

  return json(env, { ok: false }, 404);
}

// ─── Invitation of a colleague by the signer ──────────────────────────────────
// An issuer option, page by page (destinataire.peut_inviter). The invitee receives their reading page and an email in
// the issuer's name and language (texts.js). Nothing the signer types goes into the email: the invitee's name only serves
// for the "Lecteurs" line and the tracking page. Any address (2026-10-01), at most five
// pending invitations per page.
const INVITATIONS_PER_PAGE = 5;
const INVITATIONS_PER_HOUR = 20; // all pages combined

function newToken() {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let j = '';
  while (j.length < 24) {
    const t = crypto.getRandomValues(new Uint8Array(32));
    for (const x of t) if (x < 248 && j.length < 24) j += A[x % 62]; // 248 = 4 × 62: no character more likely than another
  }
  return j;
}

// Reading page of a quote, for a guest of the signer or a reader added by the issuer: same files, same envelope,
// same access setting as the signer's page. Returns its token.
async function createReader(env, d, name, email, invitedBy = null) {
  const pageToken = newToken();
  await env.DB.prepare(
    `INSERT INTO destinataire (jeton, nom, offre, pdf_securite, pdf_bi, pdf, enveloppe, cree_le, email, page_signataire, invite_par, acces_verifie)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(pageToken, `${name}${isTest(d) ? ' (essai)' : ''} — ${OFFERS[d.offre]?.libelle}`, d.offre, d.pdf_securite, d.pdf_bi, d.pdf ?? null, d.enveloppe ?? null,
    new Date().toISOString(), email, d.jeton, invitedBy, d.acces_verifie ? 1 : 0).run();
  return pageToken;
}
// Quote that requires sign-in: its fixed address, and sign-in takes the reader to their page. Otherwise, the link to their page.
// origin: the app's (appOrigin, src/i18n.js); for a link shown on the issuer's page only, the page's own without it.
const readerLink = (origin, d, pageToken) => (d.acces_verifie ? `${origin}/document/${refOf(OFFERS[d.offre])}` : `${origin}/o/${pageToken}`);
// Name typed in a form: no control characters or angle brackets, 80 characters at most.
const enteredName = (x) => String(x || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

async function invite(request, env, T, ctx) {
  if (foreignOrigin(request, new URL(request.url))) return json(env, { ok: false }, 403);
  const b = await readBody(request);
  if (!b) return json(env, { ok: false }, 400);
  const d = await recipient(env, b.t);
  if (!d) return json(env, { ok: false }, 404);
  if (!d.peut_inviter || d.page_signataire || !OFFERS[d.offre]) return json(env, { ok: false, raison: 'ferme' }, 403);
  const guard = await accessGuard(request, env, T, d, '', { api: true });
  if (guard) return guard;
  if (!isTest(d) && (await issuer(request, env))) return json(env, { ok: false, raison: 'émetteur' }, 403);
  const name = enteredName(b.nom);
  if (name.length < 2) return json(env, { ok: false, raison: 'nom' }, 400);
  const email = normalize(b.email);
  if (!isValidAddress(email) || isIssuer(env, email)) return json(env, { ok: false, raison: 'adresse' }, 400);
  const already = email === normalize(d.email) || (await env.DB.prepare(
    'SELECT 1 AS x FROM destinataire WHERE page_signataire = ? AND email = ? AND retire_le IS NULL',
  ).bind(d.jeton, email).first());
  if (already) return json(env, { ok: false, raison: 'deja' }, 409);
  const byPage = await env.DB.prepare('SELECT COUNT(*) AS n FROM destinataire WHERE invite_par = ? AND retire_le IS NULL').bind(d.jeton).first();
  if (byPage.n >= INVITATIONS_PER_PAGE) return json(env, { ok: false, raison: 'limite' }, 429);
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM destinataire WHERE invite_par IS NOT NULL AND cree_le > ?')
    .bind(new Date(Date.now() - 3_600_000).toISOString()).first();
  // Without the app's address (URL_CONNEXION), no absolute link to put in the email: no invitation.
  const origin = appOrigin(env);
  if (recent.n >= INVITATIONS_PER_HOUR || !emailReady(env) || !origin) return json(env, { ok: false, raison: 'autre' }, 503);

  // The page first, the email next; if the send fails, the page disappears: never a dead link in an inbox.
  const pageToken = await createReader(env, d, name, email, d.jeton);
  const o = OFFERS[d.offre];
  const hostName = shortName(d.nom).replace(/\s*\(essai\)$/, '');
  const link = readerLink(origin, d, pageToken);
  // In the issuer's language, like every email (src/i18n.js).
  const E = emails(issuerLocale(env)).invitation;
  try {
    await sendEmail(env, {
      to: email, subject: E.subject(hostName), text: E.text(hostName, o, link, Boolean(d.acces_verifie)),
      html: E.html(esc(hostName), o, link, Boolean(d.acces_verifie)), headerFields: codeHeaders(env),
    });
  } catch (e) {
    console.error('invitation :', e.message);
    await env.DB.prepare('DELETE FROM destinataire WHERE jeton = ?').bind(pageToken).run();
    return json(env, { ok: false, raison: 'autre' }, 502);
  }
  await schedule(env, ctx, { type: 'invite', key: `invite:${pageToken}`, pageToken: pageToken, trail: d.jeton });
  return json(env, { ok: true, nom: name });
}

// Quote settings, from the tracking detail page. Access applies to the whole quote (signer and readers);
// invitations, to the signer's page only.
async function saveSetting(request, env, T, url, pageToken) {
  if (!(await issuer(request, env))) return restricted(env, T);
  if (foreignOrigin(request, url)) return notice(env, T, T.server.restricted.title, T.server.restricted.origin, 403);
  const d = await recipient(env, pageToken, { withdrawn: true });
  if (!d) return notFound(env, T);
  let f;
  try {
    f = await request.formData();
  } catch {
    f = new FormData();
  }
  const setting = String(f.get('reglage') || '');
  const v = f.get('valeur') === '1' ? 1 : 0;
  if (setting === 'acces') {
    await env.DB.prepare('UPDATE destinataire SET acces_verifie = ? WHERE COALESCE(page_signataire, jeton) = ?').bind(v, d.page_signataire || d.jeton).run();
  } else if (setting === 'invitations' && !d.page_signataire) {
    await env.DB.prepare('UPDATE destinataire SET peut_inviter = ? WHERE jeton = ?').bind(v, d.jeton).run();
  } else {
    return notice(env, T, T.server.setting.title, T.server.setting.unknown, 400);
  }
  return redirect(`/suivi/${d.jeton}`);
}

// Invitation to sign, from the tracking detail page (2026-10-01): the issuer's note, optional, a preview, then the send.
// Reserved to the issuer; it does not depend on AVIS_CLIENTS, but on email sending. At most one send per day.
const MESSAGE_MAX = 300;
// Cut by character, not by UTF-16 unit: never in the middle of an emoji.
const clean = (x) => Array.from(String(x || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, MESSAGE_MAX).join('');
// Reminder for a quote, from the tracking detail page (2026-10-19): the issuer's note, optional, the preview,
// then the send.
async function remindClient(request, env, T, url, pageToken) {
  if (!(await issuer(request, env))) return restricted(env, T);
  if (foreignOrigin(request, url)) return notice(env, T, T.server.restricted.title, T.server.restricted.origin, 403);
  const d = await recipient(env, pageToken, { withdrawn: true });
  if (!d) return notFound(env, T);
  const nothing = () => notice(env, T, T.server.reminder.nothingTitle, T.server.reminder.nothing, 409);
  if (!canRemind(d)) return nothing();
  if (!emailReady(env)) return notice(env, T, T.server.unavailable.title, T.server.unavailable.email, 503);
  let f;
  try {
    f = await request.formData();
  } catch {
    f = new FormData();
  }
  const message = clean(f.get('message'));
  let error = null, status = 200;
  if (f.get('etape') === 'envoyer') {
    let outcome;
    try {
      outcome = await remind(env, d.jeton, message, new Date(), d.page_signataire || d.jeton);
    } catch (e) {
      console.error('relance :', e.message);
      outcome = 'echec';
    }
    if (outcome === 'envoye' || outcome === 'programmee') return redirect(`/suivi/${d.jeton}`);
    if (outcome === 'rien') return nothing();
    if (outcome === 'deja') {
      const on = await reminderAllowedOn(env, d.jeton);
      [error, status] = [T.server.reminder.already(paris(on).date), 409];
    } else [error, status] = [T.server.sendFailed, 502];
  }
  const m = await previewReminder(env, d.jeton, message, d.page_signataire || d.jeton);
  if (!m) return nothing();
  const sendAt = departure();
  const night = sendAt > new Date() ? T.server.reminder.scheduled(paris(sendAt).date) : null;
  return html(env, views(T).renderPreview({ pageToken: d.jeton, name: d.nom, to: m.to, subject: m.subject, mail: m.html, message, error: error, action: 'relancer', note: night }), status, forms(env));
}

async function notifyClient(request, env, T, url, pageToken) {
  if (!(await issuer(request, env))) return restricted(env, T);
  if (foreignOrigin(request, url)) return notice(env, T, T.server.restricted.title, T.server.restricted.origin, 403);
  const d = await recipient(env, pageToken, { withdrawn: true });
  if (!d) return notFound(env, T);
  const nothing = () => notice(env, T, T.server.notify.nothingTitle, T.server.notify.nothing, 409);
  if (!canNotify(d)) return nothing();
  if (!emailReady(env)) return notice(env, T, T.server.unavailable.title, T.server.unavailable.email, 503);
  let f;
  try {
    f = await request.formData();
  } catch {
    f = new FormData();
  }
  const message = clean(f.get('message'));
  let error = null, status = 200;
  if (f.get('etape') === 'envoyer') {
    let outcome;
    try {
      outcome = await notify(env, d.jeton, message);
    } catch (e) {
      console.error('prévenir :', e.message);
      outcome = 'echec';
    }
    if (outcome === 'envoye') return redirect(`/suivi/${d.jeton}`);
    if (outcome === 'rien') return nothing();
    [error, status] = outcome === 'deja' ? [T.server.notify.already, 409] : [T.server.sendFailed, 502];
  }
  const m = await previewOpen(env, d.jeton, message);
  if (!m) return nothing();
  return html(env, views(T).renderPreview({ pageToken: d.jeton, name: d.nom, to: m.to, subject: m.subject, mail: m.html, message, error: error }), status, forms(env));
}

// Withdrawal of a reader, from the tracking detail page: their link no longer leads anywhere. Their measurements stay in
// the tracking page. First a page that states the effect (review of 2026-10-19: withdrawal on the first click); the
// withdrawal starts from its button.
async function withdraw(request, env, T, url, pageToken) {
  if (!(await issuer(request, env))) return restricted(env, T);
  if (foreignOrigin(request, url)) return notice(env, T, T.server.restricted.title, T.server.restricted.origin, 403);
  const d = await recipient(env, pageToken, { withdrawn: true });
  if (!d || !d.page_signataire) return notFound(env, T);
  let step = 'confirmer';
  try {
    step = String((await request.formData()).get('etape') || 'confirmer');
  } catch {}
  if (step !== 'retirer' && !d.retire_le) return html(env, views(T).renderWithdrawal({ pageToken: d.jeton, name: d.nom }), 200, forms(env));
  if (!d.retire_le) {
    await env.DB.prepare('UPDATE destinataire SET retire_le = ? WHERE jeton = ?').bind(new Date().toISOString(), d.jeton).run();
    // Their current sessions are dropped; if they remain a recipient of another quote, they sign in again.
    if (d.email) await revoke(env, d.email);
  }
  return redirect(`/suivi/${d.jeton}`);
}

// Restoring a withdrawn reader: their link leads to their page again. Their sessions, closed at withdrawal, stay closed.
async function restore(request, env, T, url, pageToken) {
  if (!(await issuer(request, env))) return restricted(env, T);
  if (foreignOrigin(request, url)) return notice(env, T, T.server.restricted.title, T.server.restricted.origin, 403);
  const d = await recipient(env, pageToken, { withdrawn: true });
  if (!d || !d.page_signataire) return notFound(env, T);
  await env.DB.prepare('UPDATE destinataire SET retire_le = NULL WHERE jeton = ?').bind(d.jeton).run();
  return redirect(`/suivi/${d.jeton}`);
}

// Adding a reader by the issuer, from the signer's detail page (review of 2026-10-19): the reading page, without an email.
// The detail page then shows the link to give them. Error: back to the detail page, with its reason.
async function addReader(request, env, T, url, pageToken) {
  if (!(await issuer(request, env))) return restricted(env, T);
  if (foreignOrigin(request, url)) return notice(env, T, T.server.restricted.title, T.server.restricted.origin, 403);
  const d = await recipient(env, pageToken);
  if (!d || d.page_signataire || !OFFERS[d.offre]) return notFound(env, T);
  let f;
  try {
    f = await request.formData();
  } catch {
    f = new FormData();
  }
  const name = enteredName(f.get('nom'));
  const email = normalize(f.get('email'));
  const refusal = (cause) => redirect(`/suivi/${d.jeton}?erreur=${cause}`);
  if (name.length < 2) return refusal('nom');
  if (!isValidAddress(email) || isIssuer(env, email)) return refusal('adresse');
  const already = email === normalize(d.email) || (await env.DB.prepare(
    'SELECT 1 AS x FROM destinataire WHERE page_signataire = ? AND email = ? AND retire_le IS NULL',
  ).bind(d.jeton, email).first());
  if (already) return refusal('deja');
  return redirect(`/suivi/${d.jeton}?ajoute=${await createReader(env, d, name, email)}`);
}

// Acceptance of a quote received outside the tool (2026-12-15), noted by the issuer from the signer's detail page: the
// date of the yes, its origin and a note, on the quote's current version. No email, to the client or to the issuer.
// Refusal: back to the detail page, with its cause; "etat" (state) for a page that cannot take one (canNote).
async function noteAcceptance(request, env, T, url, pageToken) {
  if (!(await issuer(request, env))) return restricted(env, T);
  if (foreignOrigin(request, url)) return notice(env, T, T.server.restricted.title, T.server.restricted.origin, 403);
  const d = await recipient(env, pageToken, { withdrawn: true });
  if (!d) return notFound(env, T);
  const o = OFFERS[d.offre];
  const refusal = (cause) => redirect(`/suivi/${d.jeton}?erreur=acceptation-${cause}`);
  if (!canNote(d, o)) return refusal('etat');
  let f;
  try {
    f = await request.formData();
  } catch {
    f = new FormData();
  }
  const x = parseNote({ a: f.get('a'), origine: f.get('origine'), note: f.get('note') }, o, todayParis());
  if (x.erreur) return refusal(x.erreur);
  await env.DB.prepare(
    "INSERT INTO acceptation (jeton, a, moyen, origine, note, version, enregistre_le) VALUES (?, ?, 'note', ?, ?, ?, ?) ON CONFLICT (jeton) DO NOTHING",
  ).bind(d.jeton, x.a, x.origine, x.note, o.version || 1, new Date().toISOString()).run();
  return redirect(`/suivi/${d.jeton}`);
}

// Withdrawal of a noted acceptance, for a typing error, from the signer's detail page: first a page that states its
// effect, then the withdrawal from its button. The pages go back to their state before the acceptance: pending, expired
// or declined. Nothing noted (already withdrawn): back to the detail page.
async function withdrawAcceptance(request, env, T, url, pageToken) {
  if (!(await issuer(request, env))) return restricted(env, T);
  if (foreignOrigin(request, url)) return notice(env, T, T.server.restricted.title, T.server.restricted.origin, 403);
  const d = await recipient(env, pageToken, { withdrawn: true });
  if (!d || d.page_signataire) return notFound(env, T);
  let step = 'confirmer';
  try {
    step = String((await request.formData()).get('etape') || 'confirmer');
  } catch {}
  if (d.acceptation_moyen !== 'note') return redirect(`/suivi/${d.jeton}`);
  if (step !== 'retirer') return html(env, views(T).renderAcceptanceWithdrawal({ pageToken: d.jeton, name: d.nom, on: d.acceptation_a }), 200, forms(env));
  await env.DB.prepare("DELETE FROM acceptation WHERE jeton = ? AND moyen = 'note'").bind(d.jeton).run();
  return redirect(`/suivi/${d.jeton}`);
}

// ─── Documenso webhook ───────────────────────────────────────────────────────
// The signature is an act of the contract, not a reading measurement: it is recorded without any consent
// condition. Documenso sends the secret in clear text in X-Documenso-Secret; constant-time comparison.
const SIGNATURE_EVENTS = new Set(['DOCUMENT_SIGNED', 'DOCUMENT_RECIPIENT_COMPLETED', 'DOCUMENT_COMPLETED', 'DOCUMENT_REJECTED']);

function sameSecret(a, b) {
  const x = new TextEncoder().encode(String(a || ''));
  const y = new TextEncoder().encode(String(b || ''));
  if (!x.length || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function documensoWebhook(request, env, ctx) {
  if (!env.DOCUMENSO_SECRET || !sameSecret(request.headers.get('x-documenso-secret'), env.DOCUMENSO_SECRET)) {
    return json(env, { ok: false }, 401);
  }
  const content = await readBody(request);
  if (!content || typeof content !== 'object') return json(env, { ok: false }, 400);
  if (!SIGNATURE_EVENTS.has(content.event)) return json(env, { ok: true, ignore: content.event || null });
  // The payload is not trusted (review of 2026-10-19): the envelope is reread from Documenso, and only its state is stored.
  // Documenso unreachable: 502, it retries the call, and the 15-minute task catches up afterward.
  const id = String(content.payload?.envelopeId || '');
  if (!/^envelope_[a-z0-9]{8,40}$/.test(id)) return json(env, { ok: false }, 400);
  let x;
  try {
    x = await readEnvelope(env, id);
  } catch (e) {
    console.error('webhook, lecture de l’enveloppe :', e.message);
    return json(env, { ok: false }, 502);
  }
  if (!x) {
    console.error('webhook : enveloppe inconnue de Documenso,', id);
    return json(env, { ok: true, maj: 0 });
  }
  return json(env, { ok: true, maj: await storeEnvelope(env, ctx, id, x) });
}

// Signatures and refusals of an envelope read from Documenso, for the webhook as for the 15-minute task. The issuer, when
// the document is signed by both sides, is stored per envelope, never on a page; each client, on the page that carries
// their link. A client signed or declined with no page: notification to the issuer, once per envelope. An accepted quote:
// nothing, the acceptance freezes it. Returns the number of rows stored.
async function storeEnvelope(env, ctx, id, x) {
  let updated = 0;
  let issuerNew = false;
  for (const r of x.recipients || []) {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(r.token || '')) continue;
    const status = r.signingStatus === 'SIGNED' ? 'signe' : r.signingStatus === 'REJECTED' ? 'refuse' : null;
    if (!status) continue;
    const a = new Date(r.signedAt || x.completedAt || Date.now()).toISOString();
    const suffix = `/sign/${r.token}`;
    if (isIssuer(env, r.email)) {
      if (status !== 'signe') continue;
      // New row: the issuer has just signed, and the agreement's signer is notified after the loop, once their own
      // signature is stored, whatever the order of the recipients. Otherwise, only the date is updated.
      const inserted = await env.DB.prepare('INSERT INTO signature_emetteur (enveloppe, a) VALUES (?, ?) ON CONFLICT (enveloppe) DO NOTHING').bind(id, a).run();
      if (inserted.meta?.changes) issuerNew = true;
      const date = issuerNew ? null : await env.DB.prepare('UPDATE signature_emetteur SET a = ? WHERE enveloppe = ? AND a <> ?').bind(a, id, a).run();
      if (issuerNew || date?.meta?.changes) updated++;
      continue;
    }
    const pages = (await env.DB.prepare(
      'SELECT jeton, offre, lien, lien_securite, lien_bi, page_signataire, cosigne FROM destinataire WHERE substr(lien_securite, -length(?)) = ? OR substr(lien_bi, -length(?)) = ? OR substr(lien, -length(?)) = ?',
    ).bind(suffix, suffix, suffix, suffix, suffix, suffix).all()).results;
    if (!pages.length) {
      await schedule(env, ctx, { type: 'orphelin', key: `orphelin:${id}:${status}`, pageToken: id, trail: id, a, message: String(x.title || '').slice(0, 200) });
      continue;
    }
    for (const pg of pages) {
      // Several possible signers (2026-11-27): the signature is stored on the group, the signer's page,
      // along with the page that signed. Only one: as before, on their page.
      const grp = pg.cosigne && pg.page_signataire ? pg.page_signataire : pg.jeton;
      // An acceptance freezes the document (2026-12-15): a signature or a refusal reported after it is ignored, before
      // any write and without a notification, and logged; the daily monitoring run reports it to the issuer. Read on the
      // signer's page, as everywhere else.
      const accepted = await env.DB.prepare('SELECT a FROM acceptation WHERE jeton = ?').bind(pg.page_signataire || pg.jeton).first();
      if (accepted) {
        console.error(`${status} sur ${id} ignoré : devis accepté le ${accepted.a}`);
        continue;
      }
      const signers = await signersOf(env, grp);
      const several = signers.length > 1;
      const reason = r.rejectionReason ? String(r.rejectionReason).slice(0, 500) : null;
      if (several) {
        const already = await env.DB.prepare('SELECT statut, enveloppe FROM signature WHERE jeton = ?').bind(grp).first();
        if (already?.statut === 'signe' && already.enveloppe !== id.slice(0, 64)) {
          console.error(`signature de trop sur ${id} : le document est déjà signé par une autre enveloppe`);
          continue;
        }
        if (status === 'refuse' && !already) {
          // Refusal by one signer: the document stays open as long as another can sign. All have declined: refusal of the group.
          const isNew = await env.DB.prepare('UPDATE destinataire SET refuse_le = ?, refus_motif = ? WHERE jeton = ? AND refuse_le IS NULL')
            .bind(a, reason, pg.jeton).run();
          if (!isNew.meta?.changes) continue;
          updated++;
          const remaining = signers.filter((x) => x.jeton !== pg.jeton && !x.refuse_le);
          if (remaining.length) {
            await schedule(env, ctx, { type: 'refus_partiel', key: `refus_partiel:${pg.jeton}`, pageToken: pg.jeton, trail: grp });
            continue;
          }
        }
        if (status === 'refuse' && already) continue;
      }
      await env.DB.prepare(
        `INSERT INTO signature (jeton, statut, a, enveloppe, motif, par) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (jeton) DO UPDATE SET statut = excluded.statut, a = excluded.a, enveloppe = excluded.enveloppe, motif = excluded.motif, par = excluded.par`,
      ).bind(grp, status, a, id.slice(0, 64), reason, several ? pg.jeton : null).run();
      await schedule(env, ctx, { type: status, key: `${status}:${grp}`, pageToken: pg.jeton, trail: grp });
      // Thank-you to the client: a numbered quote, signed through the link of its own document, never through another's.
      if (status === 'signe' && OFFERS[pg.offre]?.numero && linkOf(pg)?.endsWith(suffix)) {
        await schedule(env, ctx, { type: 'confirme', key: `confirme:${grp}`, pageToken: pg.jeton, trail: grp });
      }
      updated++;
    }
  }
  if (issuerNew) await openNotification(env, ctx, id);
  return updated;
}

// Webhook catch-up (review of 2026-10-19): Documenso retries it three times within a few seconds, then gives up.
// Every 15 minutes, each envelope of a signer's page still without a signature or refusal in the database is reread from
// Documenso, and stored as by the webhook. Pages less than 120 days old: an envelope expires after 90. Never the envelopes
// of an accepted quote (2026-12-15): the acceptance freezes it.
const RECONCILIATION_MS = 120 * 86400_000;
export async function reconcile(env, ctx, now = new Date()) {
  if (!documensoReady(env)) return 0;
  const envelopes = (await env.DB.prepare(
    `SELECT DISTINCT d.enveloppe FROM destinataire d LEFT JOIN signature s ON s.jeton = COALESCE(d.page_signataire, d.jeton)
            LEFT JOIN acceptation x ON x.jeton = COALESCE(d.page_signataire, d.jeton)
      WHERE d.enveloppe IS NOT NULL AND (d.page_signataire IS NULL OR d.cosigne = 1) AND d.refuse_le IS NULL AND d.retire_le IS NULL
        AND s.jeton IS NULL AND x.jeton IS NULL AND d.cree_le > ?`,
  ).bind(new Date(now.getTime() - RECONCILIATION_MS).toISOString()).all()).results;
  let updated = 0;
  for (const { enveloppe: envelope } of envelopes) {
    let x;
    try {
      x = await readEnvelope(env, envelope);
    } catch (e) {
      console.error(`rapprochement, ${envelope} :`, e.message);
      continue;
    }
    if (x) updated += await storeEnvelope(env, ctx, envelope, x);
  }
  if (updated) console.log('rapprochement : lignes rangées', updated);
  return updated;
}

// Health, for the sentinel: the live version and the last complete run of the 15-minute task. Nothing
// personal. 503 if the task has not run for 40 minutes, if the database does not respond, or if it lacks the table
// acceptation (2026-12-15): the table comes before the code that reads it, and a deployment made without it fails the
// probe of scripts/deploy. Empty or not, the table only has to exist.
const HEARTBEAT_MAX_MS = 40 * 60_000;
async function health(env) {
  let heartbeat = null;
  let documents = false;
  let acceptances = false;
  try {
    heartbeat = (await env.DB.prepare("SELECT a FROM battement WHERE nom = 'tache'").first())?.a || null;
  } catch (e) {
    console.error('santé :', e.message);
  }
  try {
    await env.DB.prepare('SELECT 1 FROM acceptation LIMIT 1').first();
    acceptances = true;
  } catch (e) {
    console.error('santé, table acceptation :', e.message);
  }
  try {
    await loadCatalog(env);
    documents = true;
  } catch (e) {
    console.error('santé, catalogue :', e.message);
  }
  const ok = documents && acceptances && Boolean(heartbeat) && Date.now() - new Date(heartbeat).getTime() < HEARTBEAT_MAX_MS;
  // banque, telephone: the secrets MENTIONS_BANQUE and TELEPHONE_EMETTEUR are set, without their values. identite: the
  // issuer's identity of wrangler.toml, [vars.ISSUER], has its name, company and legal line. The probe of scripts/deploy
  // refuses a deployment without them.
  const id = env.ISSUER || {};
  return json(env, { ok, version: env.VERSION || null, battement: heartbeat, documents, banque: Boolean(env.MENTIONS_BANQUE),
    telephone: Boolean(env.TELEPHONE_EMETTEUR), identite: Boolean(id.name && id.company && id.fr?.legal) }, ok ? 200 : 503);
}

// ─── Routing ─────────────────────────────────────────────────────────────────
// Recipient records (2026-10-01, the site's legal notice): kept three years after the last
// contact, five years after the quote's signature or acceptance (limitation period between merchants, art. L110-4 of the
// French Commercial Code). The date of the yes stands for the signature's (2026-12-15).
// A quote is deleted as a whole, signer and readers together: never a reader without their signer's page.
// Last contact: page creation, sign-in, measured visit, withdrawal. Nothing is written about a reading without consent.
const YEARS_WITHOUT_SIGNATURE = 3;
const YEARS_AFTER_SIGNATURE = 5;
const plusYears = (iso, n) => { const x = new Date(iso); x.setUTCFullYear(x.getUTCFullYear() + n); return x; };
const PURGE_BATCH = 100;

export async function eraseExpiredRecords(env, now = new Date()) {
  const pages = (await env.DB.prepare(
    `SELECT d.jeton, COALESCE(d.page_signataire, d.jeton) AS groupe, d.cree_le, d.dernier_contact, d.retire_le, s.statut, s.a AS signe_le,
            x.a AS accepte_le
       FROM destinataire d LEFT JOIN signature s ON s.jeton = COALESCE(d.page_signataire, d.jeton)
       LEFT JOIN acceptation x ON x.jeton = COALESCE(d.page_signataire, d.jeton)`,
  ).all()).results;
  const groups = {};
  for (const p of pages) {
    const g = (groups[p.groupe] ||= { jetons: [], contact: '', signeLe: p.accepte_le || (p.statut === 'signe' ? p.signe_le : null) });
    g.jetons.push(p.jeton);
    for (const x of [p.cree_le, p.dernier_contact, p.retire_le]) if (x && x > g.contact) g.contact = x;
  }
  const expired = Object.values(groups)
    .filter((g) => (g.signeLe ? plusYears(g.signeLe, YEARS_AFTER_SIGNATURE) : plusYears(g.contact, YEARS_WITHOUT_SIGNATURE)) < now);
  if (!expired.length) return 0;
  // One bound value per page, and D1 caps them at 100 per query: batches of at most 100 pages, each group whole in
  // its own batch, its thread included. Never a reader without their signer's page.
  const batches = [];
  for (const g of expired) {
    const last = batches[batches.length - 1];
    if (last && last.length + g.jetons.length <= PURGE_BATCH) last.push(...g.jetons);
    else batches.push([...g.jetons]);
  }
  let n = 0;
  for (const batch of batches) {
    const placeholders = batch.map(() => '?').join(', ');
    const byVisit = `visite IN (SELECT id FROM visite WHERE jeton IN (${placeholders}))`;
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM temps WHERE ${byVisit}`).bind(...batch),
      env.DB.prepare(`DELETE FROM clic WHERE ${byVisit}`).bind(...batch),
      env.DB.prepare(`DELETE FROM visite WHERE jeton IN (${placeholders})`).bind(...batch),
      env.DB.prepare(`DELETE FROM choix WHERE jeton IN (${placeholders})`).bind(...batch),
      env.DB.prepare(`DELETE FROM signature WHERE jeton IN (${placeholders})`).bind(...batch),
      env.DB.prepare(`DELETE FROM acceptation WHERE jeton IN (${placeholders})`).bind(...batch),
      env.DB.prepare(`DELETE FROM avis WHERE jeton IN (${placeholders})`).bind(...batch),
      env.DB.prepare(`DELETE FROM destinataire WHERE jeton IN (${placeholders})`).bind(...batch),
    ]);
    n += batch.length;
  }
  // A revocation older than the longest session is no longer useful. By age, never by the absence of a record:
  // the issuer's address has no record, and its revocation must hold to the end.
  await env.DB.prepare('DELETE FROM revocation WHERE a < ?').bind(Math.floor(now.getTime() / 1000) - SESSION_DURATION).run();
  console.log('fiches effacées :', n);
  return n;
}

// Deletion of measurements, on each run of the task. A page whose last visit is more than a year old loses all its
// measurements. After 2026, visits taken under a version 1 consent, without a version 2 consent preceding them, are
// deleted, along with the version 1 choices: the "Mesure acceptée" (Measurement accepted) check mark of the tracking
// page goes with them.
export async function eraseMeasurements(env, now = new Date()) {
  const stale = 'SELECT jeton FROM visite GROUP BY jeton HAVING MAX(fin) < ?';
  const cutoff = new Date(now.getTime() - MEASUREMENT_RETENTION_MS).toISOString();
  const batches = [
    env.DB.prepare(`DELETE FROM temps WHERE visite IN (SELECT id FROM visite WHERE jeton IN (${stale}))`).bind(cutoff),
    env.DB.prepare(`DELETE FROM clic WHERE visite IN (SELECT id FROM visite WHERE jeton IN (${stale}))`).bind(cutoff),
    env.DB.prepare(`DELETE FROM visite WHERE jeton IN (${stale})`).bind(cutoff),
  ];
  if (now > new Date(MEASUREMENT_END_V1)) {
    const v1 = `SELECT id FROM visite v WHERE NOT EXISTS (SELECT 1 FROM choix c WHERE c.jeton = v.jeton AND c.choix = 'accord'
      AND c.version >= ${CONSENT_VERSION} AND c.a <= v.debut)`;
    batches.push(
      env.DB.prepare(`DELETE FROM temps WHERE visite IN (${v1})`),
      env.DB.prepare(`DELETE FROM clic WHERE visite IN (${v1})`),
      env.DB.prepare(`DELETE FROM visite WHERE id IN (${v1})`),
      env.DB.prepare('DELETE FROM choix WHERE version IS NULL OR version < ?').bind(CONSENT_VERSION),
    );
  }
  await env.DB.batch(batches);
}

// Purges by the 15-minute task, and no longer by requests (review of 2026-10-19): measurements at their expiry, expired
// records, code requests older than 24 hours, codes never entered, log entries older than one year.
async function purge(env, now) {
  const s = Math.floor(now.getTime() / 1000);
  await eraseMeasurements(env, now);
  await eraseExpiredRecords(env, now);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM envoi_code WHERE a < ?').bind(s - REQUEST_RETENTION),
    env.DB.prepare('DELETE FROM code_connexion WHERE expire < ?').bind(s),
    env.DB.prepare('DELETE FROM journal_connexion WHERE a < ?').bind(new Date(now.getTime() - LOG_RETENTION).toISOString()),
  ]);
}

// 15-minute task (wrangler.toml): signature catch-up, notifications, purges. A failed step does not stop the
// following ones. The heartbeat, which /sante reads, is set only if all of them ran.
export async function passage(env, now = new Date()) {
  await loadCatalog(env); // no catalog, no heartbeat: /sante switches to 503
  const promises = [];
  const ctx = { waitUntil: (p) => promises.push(p) };
  let ok = true;
  const step = async (name, f) => {
    try {
      await f();
    } catch (e) {
      ok = false;
      console.error(`tâche, ${name} :`, e.message);
    }
  };
  await step('rapprochement', () => reconcile(env, ctx, now));
  await step('avis', () => task(env, now));
  await step('purges', () => purge(env, now));
  await Promise.allSettled(promises);
  if (ok) {
    await env.DB.prepare("INSERT INTO battement (nom, a) VALUES ('tache', ?) ON CONFLICT (nom) DO UPDATE SET a = excluded.a")
      .bind(now.toISOString()).run();
  }
  return ok;
}

export default {
  async fetch(request, env, ctx) {
    // The page's language, once per request: the browser's, otherwise the issuer's (src/i18n.js).
    const T = pageLocale(request, env);
    try {
      return await dispatch(request, env, T, ctx);
    } catch (e) {
      // Our own page rather than Cloudflare's error 1101; the error goes to the Worker's log.
      console.error('requête :', request.method, new URL(request.url).pathname, e.stack || e.message);
      return notice(env, T, T.server.unavailable.title, T.server.unavailable.page, 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(passage(env, new Date(event.scheduledTime)).catch((e) => console.error('tâche :', e.message)));
  },
};

async function dispatch(request, env, T, ctx) {
  const url = new URL(request.url);
  const p = url.pathname;
  // Canonical address since 2026-09-29: the app's (URL_CONNEXION). Another host of the Worker (the former address)
  // redirects pages to it; its /api calls are still served, for a page still open at the old address. Without
  // URL_CONNEXION, no redirect.
  const canonical = appOrigin(env);
  if (canonical && url.hostname !== new URL(canonical).hostname && (request.method === 'GET' || request.method === 'HEAD') && !p.startsWith('/api/')) {
    return Response.redirect(`${canonical}${p}${url.search}`, 301);
  }
  if (p === '/sante' && (request.method === 'GET' || request.method === 'HEAD')) return health(env);
  // Client logos: R2, without the catalog, for the tracking page only, hence for the issuer's session. Their key comes
  // from the client's name: open to everyone, they would reveal who is a client. Site files do not need the catalog either.
  if (p.startsWith('/logos/') && (request.method === 'GET' || request.method === 'HEAD')) {
    return (await issuer(request, env)) ? serveLogo(env, T, p) : notFound(env, T);
  }
  if (!SITE_FILE.test(p)) {
    try {
      await loadCatalog(env);
    } catch (e) {
      console.error('catalogue :', e.message);
      return notice(env, T, T.server.unavailable.title, T.server.unavailable.page, 503);
    }
  }

  // One-click unsubscribe (RFC 8058), for any email: nothing to turn off, an email is only sent for a document
  // addressed to the reader (code, invitation, signature). POST: empty response, no write. GET: a line of explanation.
  if (p === '/desabonnement') {
    if (request.method === 'POST') return new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } });
    if (request.method === 'GET' || request.method === 'HEAD') {
      return notice(env, T, T.server.unsubscribe.title, T.server.unsubscribe.text);
    }
  }

  if (request.method === 'POST') {
    if (p === '/api/documenso') return documensoWebhook(request, env, ctx);
    if (p === '/api/inviter') return invite(request, env, T, ctx);
    const r = p.match(/^\/suivi\/([^/]+)\/retirer$/);
    if (r) return withdraw(request, env, T, url, r[1]);
    const rt = p.match(/^\/suivi\/([^/]+)\/retablir$/);
    if (rt) return restore(request, env, T, url, rt[1]);
    const lc = p.match(/^\/suivi\/([^/]+)\/lecteur$/);
    if (lc) return addReader(request, env, T, url, lc[1]);
    const g = p.match(/^\/suivi\/([^/]+)\/reglage$/);
    if (g) return saveSetting(request, env, T, url, g[1]);
    const v = p.match(/^\/suivi\/([^/]+)\/prevenir$/);
    if (v) return notifyClient(request, env, T, url, v[1]);
    const rl = p.match(/^\/suivi\/([^/]+)\/relancer$/);
    if (rl) return remindClient(request, env, T, url, rl[1]);
    const ac = p.match(/^\/suivi\/([^/]+)\/acceptation$/);
    if (ac) return noteAcceptance(request, env, T, url, ac[1]);
    const ar = p.match(/^\/suivi\/([^/]+)\/acceptation\/retirer$/);
    if (ar) return withdrawAcceptance(request, env, T, url, ar[1]);
    const c = p.match(/^\/connexion\/(code|verifier)$/);
    if (c) return postSignIn(c[1], request, env, T, ctx, url);
    const m = p.match(/^\/api\/(choix|visite|temps|clic|oubli)$/);
    return m ? api(m[1], request, env, T, ctx) : json(env, { ok: false }, 404);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return json(env, { ok: false }, 405);

  // Fixed address of a document, the same for all its recipients (2026-10-01):
  // D-<n°> for a quote, its reference for another document (NDA-<CLIENT>).
  // The session tells who is reading: each person goes to their own page; an address that did not receive this document
  // is refused.
  let m = p.match(/^\/document\/([A-Z][A-Z0-9-]{2,40})\/?$/);
  if (m) {
    const offer = Object.keys(OFFERS).find((k) => k !== 'tout' && refOf(OFFERS[k]) === m[1]);
    if (!offer) return notFound(env, T);
    const q = await who(request, env);
    if (!q) return redirect(`/connexion?retour=${encodeURIComponent(`/document/${m[1]}`)}`);
    if (q.role === 'emetteur') return redirect('/suivi');
    const pages = (await env.DB.prepare(
      'SELECT jeton FROM destinataire WHERE email = ? AND offre = ? AND retire_le IS NULL ORDER BY cree_le DESC LIMIT 2',
    ).bind(q.email, offer).all()).results;
    if (!pages.length) return notice(env, T, T.server.restricted.title, T.server.restricted.notAddressedHtml, 403);
    // The same quote received twice: the client area lists both, and the reader chooses.
    return redirect(pages.length > 1 ? '/espace' : `/o/${pages[0].jeton}`);
  }

  m = p.match(/^\/o\/([^/]+)\/?$/);
  if (m) {
    const d = await recipient(env, m[1]);
    if (!d) return notFound(env, T);
    const guard = await accessGuard(request, env, T, d, `/o/${d.jeton}`);
    if (guard) return guard;
    const issuerSignedIn = Boolean(await issuer(request, env));
    const preview = !isTest(d) && issuerSignedIn;
    const canInvite = Boolean(d.peut_inviter) && !d.page_signataire && !preview;
    const issuerSig = issuerSignedIn ? await fetchIssuerSignature(env, d, ctx) : null;
    const signers = (await signersOf(env, d.page_signataire || d.jeton))
      .map((x) => ({ nom: shortName(x.nom).replace(/\s*\(essai\)$/, ''), fonction: x.fonction, refuse_le: x.refuse_le, moi: x.jeton === d.jeton }));
    return html(env, views(T).renderOffer(d, { preview: preview, copy: await readersOf(env, d), canInvite: canInvite, issuerSig: issuerSig, signers: signers.length > 1 ? signers : [], bank: env.MENTIONS_BANQUE, telephone: env.TELEPHONE_EMETTEUR }));
  }

  m = p.match(/^\/o\/([^/]+)\/(devis\.pdf|version-\d{1,2}\.pdf|annexe\.pdf|devis\.png|annexe\.png|signature\.png|accord\.pdf|accord\.png)$/);
  if (m) {
    const d = await recipient(env, m[1]);
    if (!d) return notFound(env, T);
    const guard = await accessGuard(request, env, T, d, `/o/${d.jeton}/${m[2]}`);
    if (guard) return guard;
    return serveFile(request, env, T, url, d, m[2]);
  }

  m = p.match(/^\/o\/([^/]+)\/lecture$/);
  if (m) {
    const d = await recipient(env, m[1]);
    if (!d) return notFound(env, T);
    const guard = await accessGuard(request, env, T, d, `/o/${d.jeton}/lecture`);
    if (guard) return guard;
    const preview = !isTest(d) && Boolean(await issuer(request, env));
    return html(env, views(T).renderMeasurements(await measurements(env, d.jeton), { reader: true, pageToken: d.jeton, name: d.nom, preview: preview }));
  }

  if (p === '/aide/signature' || p === '/aide/signature/') return html(env, views(T).renderHelp());
  if (p === '/aide' || p === '/aide/') return Response.redirect(`${url.origin}/aide/signature`, 302);

  // Sign-in (sign-in.js, code.js). A valid session goes to its role's home page, never in a loop.
  if (p === '/connexion' || p === '/connexion/') {
    const q = await who(request, env);
    const returnTo = url.searchParams.get('retour');
    if (q) return redirect(returnFor(q.role, returnTo));
    return signInPage(env, T, { returnTo: returnTo });
  }
  if (p === '/suivi/connexion') {
    const returnTo = url.searchParams.get('retour') || '/suivi';
    return redirect(`/connexion?retour=${encodeURIComponent(returnTo)}`);
  }
  if (p === '/suivi/google') return signInReady(env) ? googleStart(url, env) : notFound(env, T);
  if (p === '/suivi/retour') {
    if (!signInReady(env)) return notFound(env, T);
    const r = await googleReturn(request, url, env, { authorize: (e) => roleOf(env, e) });
    if (r.refus) {
      console.log('connexion Google refusée :', r.refus);
      return signInPage(env, T, { error: 'google' }, 403);
    }
    await log(env, r.email, 'google');
    return redirect(r.redirection, r.cookies);
  }
  // Microsoft, clients only (docs/2026-11-16-microsoft-sign-in.md). The presented address goes to the Worker's log:
  // a client's directory address may differ from the one on their document.
  if (p === '/suivi/microsoft') return microsoftSignInReady(env) ? microsoftStart(url, env) : notFound(env, T);
  if (p === '/suivi/microsoft/retour') {
    if (!microsoftSignInReady(env)) return notFound(env, T);
    const r = await microsoftReturn(request, url, env, { authorize: (e) => roleOf(env, e) });
    if (r.refus) {
      console.log('connexion Microsoft refusée :', r.refus, r.email || '', r.tid ? `tenant ${r.tid}` : '', r.xms_edov !== undefined ? `xms_edov ${JSON.stringify(r.xms_edov)}` : '');
      return signInPage(env, T, { error: 'microsoft' }, 403);
    }
    await log(env, r.email, 'microsoft');
    return redirect(r.redirection, r.cookies);
  }
  // Effective sign-out (review of 2026-10-19): all sessions of the address are dropped, on every device, and the same
  // cookie no longer reopens anything. Without a valid session, only the cookie is cleared.
  if (p === '/deconnexion' || p === '/suivi/deconnexion') {
    const s = await readSession(request, env);
    if (s) await revoke(env, s.email);
    return redirect('/connexion', endSession());
  }

  // Root: the role's home page, or sign-in.
  if (p === '/') {
    const q = await who(request, env);
    return redirect(q ? home(q.role) : '/connexion');
  }

  if (p === '/espace' || p === '/espace/') {
    const q = await who(request, env);
    if (!q) return redirect('/connexion?retour=/espace');
    // The issuer sees a recipient's client area only as a preview, requested from the tracking page.
    const forAddress = q.role === 'emetteur' ? normalize(url.searchParams.get('apercu')) : q.email;
    if (!forAddress) return redirect('/suivi');
    const offers = (await env.DB.prepare(
      `SELECT d.jeton, d.offre, d.pdf_securite, d.pdf_bi, d.pdf, d.cree_le, d.page_signataire, d.cosigne,
              COALESCE(s.statut, CASE WHEN d.refuse_le IS NOT NULL THEN 'refuse' END) AS statut, COALESCE(s.a, d.refuse_le) AS a,
              x.a AS acceptation_a
         FROM destinataire d LEFT JOIN signature s ON s.jeton = COALESCE(d.page_signataire, d.jeton)
         LEFT JOIN acceptation x ON x.jeton = COALESCE(d.page_signataire, d.jeton)
        WHERE d.email = ? AND d.offre IS NOT NULL AND d.retire_le IS NULL ORDER BY d.cree_le DESC, d.nom`,
    ).bind(forAddress).all()).results;
    // Roles for each quote, names only; and the name of the signed-in person, for the bar.
    const nameOf = (x) => shortName(x.nom).replace(/\s*\(essai\)$/, '');
    const roles = {};
    for (const group of new Set(offers.map((o) => o.page_signataire || o.jeton))) {
      const pages = (await env.DB.prepare(
        'SELECT nom, email, page_signataire, cosigne FROM destinataire WHERE COALESCE(page_signataire, jeton) = ? AND retire_le IS NULL ORDER BY page_signataire IS NOT NULL, cree_le, nom',
      ).bind(group).all()).results;
      const signed = (x) => !x.page_signataire || x.cosigne;
      roles[group] = {
        signataires: pages.filter(signed).map((x) => ({ nom: nameOf(x), email: normalize(x.email) })),
        lecteurs: pages.filter((x) => !signed(x)).map((x) => ({ nom: nameOf(x), email: normalize(x.email) })),
      };
    }
    const me = await env.DB.prepare('SELECT nom FROM destinataire WHERE email = ? ORDER BY cree_le LIMIT 1').bind(forAddress).first();
    const person = { nom: me ? nameOf(me) : forAddress, email: forAddress };
    return html(env, views(T).renderClientArea(forAddress, offers, { preview: q.role === 'emetteur', identity: person, roles }));
  }
  m = p.match(/^\/espace\/pdf\/([^/]+)\/([12])$/);
  if (m) return sealedPdf(request, env, T, m[1], Number(m[2]));

  m = p.match(/^\/suivi(?:\/([^/]*))?\/?$/);
  if (m) {
    if (!(await issuer(request, env))) {
      if (await who(request, env)) return restrictedClient(env, T); // a client's session: no redirect, which would loop
      return signInReady(env) || emailReady(env) ? redirect(`/connexion?retour=${encodeURIComponent(p)}`) : restricted(env, T);
    }
    if (!m[1]) return html(env, views(T).renderTracking(await tracking(env), { identity: { nom: identity(env).name, email: await issuer(request, env) } }));
    const d = await recipient(env, m[1], { withdrawn: true });
    if (!d) return notFound(env, T);
    const pages = await linkedPages(env, d);
    // After adding a reader: their name and the link to give them, read from the database; or the reason the addition
    // was refused, or the cause of a refused acceptance ("acceptation-<cause>"). Own keys of the texts only.
    let note = null;
    const added = url.searchParams.get('ajoute');
    const addedReader = added ? await env.DB.prepare('SELECT jeton, nom FROM destinataire WHERE jeton = ? AND page_signataire = ?').bind(added, d.jeton).first() : null;
    if (addedReader) note = T.server.readerAddedHtml(esc(shortName(addedReader.nom)), esc(readerLink(appOrigin(env) || url.origin, d, addedReader.jeton)));
    const cause = url.searchParams.get('erreur') || '';
    const textOf = (texts, key) => (Object.hasOwn(texts, key) ? texts[key] : null);
    const error = textOf(T.texts.invitation.errors, cause) || textOf(T.pages.acceptance.errors, cause.replace(/^acceptation-/, ''));
    // The detail page carries forms (settings, withdrawal, addition, acceptance): they must be able to submit.
    return html(env, views(T).renderMeasurements(await measurements(env, d.jeton),
      { reader: false, pageToken: d.jeton, name: d.nom, pages, note, error: error, canNote: canNote(d, OFFERS[d.offre]) }), 200, forms(env));
  }

  // Fonts, stylesheet, script, favicon. Quote files (/f/) only go out through their page.
  // Everything else: our not-found page, not the browser's.
  if (p.startsWith('/f/')) return notFound(env, T);
  const asset = await env.ASSETS.fetch(request);
  return asset.status === 404 ? notFound(env, T) : asset;
}
