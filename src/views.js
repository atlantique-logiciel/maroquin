// "Document" rendering (mockup B, chosen on 2026-09-28): a sheet laid on a gray background,
// dark toolbar, table of contents in a rail. The écrin keeps the conventions of the paper quote.

import { OFFERS, SECTIONS, FILES, SIGNATURE, TITLES, CLIENT, offerOf, isAgreement, isExpired, displayTitle, versionOf } from './content.js';
import { esc } from './escape.js';
import { clientKey, logoOf } from './clients.js';
import { ORIGINS, NOTE_MAX, firstIssue, todayParis } from './acceptance.js';

// Signing link and PDF of a page: generic columns, or those of the first two quotes (securite, bi).
export const linkOf = (d) => d.lien || (d.offre === 'securite' ? d.lien_securite : d.offre === 'bi' ? d.lien_bi : null) || null;
export const pdfOf = (d) => d.pdf || (d.offre === 'securite' ? d.pdf_securite : d.offre === 'bi' ? d.pdf_bi : null) || null;
const clientOf = (o) => o?.client || CLIENT;

export { esc };

// Name of a page without its offer suffix: "First Last — BI" → "First Last".
export const shortName = (name) => String(name || '').replace(/\s+—\s+[^—]*$/, '').trim();
// Name shown to the reader: without the offer suffix or the test mark.
const displayName = (name) => shortName(name).replace(/\s*\(essai\)$/, '');
// Signer's job title, spelled out in the signature box, abbreviated in the header.
const ABBREVIATIONS = { 'directeur général adjoint': 'DGA', 'directrice générale adjointe': 'DGA', 'directeur général': 'DG', 'directrice générale': 'DG' };

// Long label, and a short one on a phone: a single string serves for both.
const labels = (l) => (Array.isArray(l)
  ? `<span class="lg">${esc(l[0])}</span><span class="ct">${esc(l[1])}</span>`
  : esc(l));

export const sectionsOf = (offer) => SECTIONS.filter((s) => !s.annexe && (offer ? offerOf(s.id) === offer : true));

// ─── Reading measurements: same layout, same sheet ──────────────────────────
// "28/09/2026": numeric, the same in every language. The other dates, times and durations are in T.pages.dates.
const DATE_DAY = (iso) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
// "28/09": a day without its year, in the tracking table, for a date without a time (an acceptance).
const DAY_MONTH = (iso) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' }).format(new Date(iso));

// Openings less than two minutes apart count as one, so that each reload is not counted.
export function groupVisits(visits, gap = 120_000) {
  const groups = [];
  for (const v of [...visits].sort((a, b) => a.debut.localeCompare(b.debut))) {
    const g = groups[groups.length - 1];
    if (g && new Date(v.debut) - new Date(g.fin) < gap) {
      g.fin = v.fin > g.fin ? v.fin : g.fin;
      g.ms += v.ms || 0;
      g.n += 1;
    } else {
      groups.push({ debut: v.debut, fin: v.fin, ms: v.ms || 0, n: 1 });
    }
  }
  return groups;
}

// Text cut to at most n characters, at the end of a word, followed by an ellipsis if it had to be cut.
const truncate = (x, n) => {
  const c = Array.from(String(x || ''));
  return c.length <= n ? c.join('') : `${c.slice(0, n).join('').replace(/\s+\S*$/, '').replace(/[\s,;:]+$/, '')}…`;
};

// Check mark for a reached state: measurement accepted, document signed (2026-10-19).
// Frame flush with the stroke: the check mark aligns like text, in the center of a column as at the right edge of a card.
const CHECKMARK = '<svg viewBox="1.9 3.8 12.2 9" width="12.2" height="9" aria-hidden="true"><path d="M3 8.6l3.2 3.1L13 4.9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const checkmark = (label) => `<span class="coche" role="img" aria-label="${esc(label)}" title="${esc(label)}">${CHECKMARK}</span>`;

// Sign-in: a code sent by email, or Google. The same page for the issuer and the clients; the address decides.
// The "G" is Google's official logo.
const LOGO_GOOGLE = `<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

// The four squares: Microsoft's official logo.
const LOGO_MICROSOFT = `<svg class="ms" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>`;

const returnField = (returnTo) => (returnTo ? `<input type="hidden" name="retour" value="${esc(returnTo)}">` : '');

// The renderers of the pages, in the language of a locale T (src/i18n.js): T.pages for the texts of the pages,
// T.texts for those shared with the emails. Built once per locale.
const built = new WeakMap();
export function views(T) {
  if (!built.has(T)) built.set(T, build(T));
  return built.get(T);
}

function build(T) {
  const P = T.pages, X = T.texts;
  // Document name in the breadcrumb and the titles: "Devis 209901-3 — …" (Quote 209901-3 — …) or "Accord de
  // confidentialité" (Confidentiality agreement).
  const docName = (o) => (isAgreement(o) ? o.titre : P.doc.quoteName(o.numero, displayTitle(o)));
  // Version of a reissued quote, under its number and in its summary; empty at the first version.
  const versionMention = (o) => {
    const v = versionOf(o);
    return !v ? '' : v.replaces === null ? P.doc.version(v.version, v.date) : P.doc.versionReplacing(v.version, v.date, v.replaces);
  };
  // The issuer's address, as a link.
  const MAIL = `<a href="mailto:${P.issuer.email}">${P.issuer.email}</a>`;
  // Reading time: "45 s", "3 min 05".
  const duration = (ms) => {
    const s = Math.round(ms / 1000);
    if (s < 60) return P.dates.seconds(s);
    const m = Math.floor(s / 60);
    return P.dates.minutes(m, String(s % 60).padStart(2, '0'));
  };

  // The issuer's glyph, from the configuration (inner SVG markup): braces in the text color, diamond in bright blue
  // (brand guidelines, 2026-09-28).
  const GLYPH = (className) => `<svg class="${className}" viewBox="0 0 100 100" aria-hidden="true">${P.brand.glyph}</svg>`;
  const BRAND = `${GLYPH('glyphe')}<span class="mot">${P.brand.word}</span>`;

  // filtre: the filter script of the tracking page (public/filtre.js), on that page only.
  function page(title, content, { script = false, className = null, filter = false } = {}) {
    return `<!doctype html>
<html lang="${T.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/ecrin.css">
${script ? '<script src="/ecrin.js" defer></script>' : ''}${filter ? '<script src="/filtre.js" defer></script>' : ''}
</head>
<body${className ? ` class="${esc(className)}"` : ''}>
${content}
<div class="filigrane-marge" aria-hidden="true">${GLYPH('glyphe')}</div>
</body>
</html>`;
  }

  // Toolbar: brand, document name, status, actions. The logo leads to the issuer's website: in a new tab from a quote,
  // so as not to lose the reading or the signature in progress; in the same tab elsewhere.
  const SITE = P.brand.site;
  // fil: [{ libelle, href }], from the most general to the current page, which has no link.
  function breadcrumb(trail) {
    if (!trail.length) return '';
    const elements = trail.map((f, i) => {
      const current = i === trail.length - 1;
      if (current) return `<li aria-current="page">${esc(f.libelle)}</li>`;
      return f.href ? `<li><a href="${esc(f.href)}">${esc(f.libelle)}</a></li>` : `<li>${esc(f.libelle)}</li>`;
    });
    return `<span class="sep"></span><nav class="fil" aria-label="${P.toolbar.breadcrumb}"><ol>${elements.join('')}</ol></nav>`;
  }

  // First breadcrumb link by role: the tracking page for the issuer, their documents for the recipient.
  const ISSUER_ROOT = { libelle: P.tracking.title, href: '/suivi' };
  const READER_ROOT = { libelle: P.common.yourDocuments, href: '/espace' };

  // identite: { nom, email } of the signed-in person, on the right of the bar, with "Se déconnecter" (Sign out) (client
  // area, tracking page).
  // rail: the page has a table of contents, which carries the full brand; the bar keeps only the glyph (review of 2026-10-19).
  function toolbar({ name, trail, status, pdf, pdfLabel = [P.files.quotePdf, P.files.pdf], link, key, document = false, identity = null, rail = false }) {
    const target = document ? ' target="_blank" rel="noopener"' : '';
    return `<header class="outils${rail ? ' avec-rail' : ''}"><div class="in">
  <a class="marque" href="${SITE}"${target} aria-label="${P.brand.siteLabel}">${BRAND}</a>
  ${breadcrumb(trail || (name ? [{ libelle: name }] : []))}
  ${status ? `<span class="etat">${labels(status)}</span>` : ''}
  <span class="esp"></span>
  ${pdf ? `<a class="btn pdf" href="${esc(pdf)}" data-mesure="pdf:${key}">${labels(pdfLabel)}</a>` : ''}
  ${link ? `<a class="btn signer" href="${esc(link)}" target="_blank" rel="noopener" data-mesure="signer:${key}" data-signer>${P.toolbar.sign}</a>` : ''}
  ${identity ? `<span class="identite"><strong>${esc(identity.nom)}</strong><span class="adr"> · ${esc(identity.email)}</span></span><a class="btn" href="/deconnexion">${P.common.signOut}</a>` : ''}
</div></header>`;
  }

  const siteFooter = () =>
    `<footer class="bas"><p><a href="${SITE}">${P.brand.siteName}</a> · <a href="${P.brand.legalNotice}">${P.common.legalNotice}</a></p></footer>`;

  // accord: the last sentence speaks of the document, without the word "accord" (agreement, also consent), already used
  // for the consent.
  const dialog = (agreement = false) => `
<dialog id="consentement" class="bandeau-mesure" aria-labelledby="c-titre">
  <h2 id="c-titre">${esc(X.consent.title)}</h2>
  ${(agreement ? X.consent.bodyAgreement : X.consent.body).map((p) => `<p>${esc(p)}</p>`).join('')}
  <div class="choix">
    <button type="button" data-choix="refus">${esc(X.consent.refuse)}</button>
    <button type="button" data-choix="accord">${esc(X.consent.accept)}</button>
  </div>
</dialog>`;

  // banque: the issuer's bank details, Worker secret MENTIONS_BANQUE, outside the repo. Without them, the legal notice
  // stops at the VAT number.
  // telephone: phone number in the "De" (From) header, Worker secret TELEPHONE_EMETTEUR, outside the repo. Without it,
  // the header stops at the email address.
  const legalNotice = (bank) => `${P.issuer.legal}${bank ? ` · ${esc(bank)}` : ''}`;

  // apercu: the signed-in issuer opens a recipient's page. No consent, no measurement, no signature.
  // copie: readers of the same quote, [{ nom, moi }]. peutInviter: the signer can invite a colleague (an issuer option).
  // issuerSig: agreement, issuer signed in (worker.js): { lien } to sign on behalf of the issuer, or { indisponible }.
  // signataires: when several signers are possible, [{ nom, fonction, refuse_le, moi }], the signer's page first; empty otherwise.
  function renderOffer(d, { preview = false, copy = [], canInvite = false, issuerSig = null, signers = [], now = new Date(), bank = '', telephone = '' } = {}) {
    const offer = d.offre || 'securite';
    const o = OFFERS[offer];
    // Agreement: a document signed by both sides, the issuer first (order 1 of the Documenso envelope), with no amount or annex.
    const agreement = isAgreement(o);
    const client = clientOf(o);
    const forClient = P.offer.forClient({ pour: esc(client.pour), nom: esc(client.nom) });
    const recipientLink = linkOf(d);
    // Quote accepted outside the signature (2026-12-15), noted by the issuer: it wins over a refusal and over expiry, and
    // nothing is left to sign or decline. Never an agreement, signed in Documenso by both sides.
    const acceptedOn = agreement ? null : d.acceptation_a || null;
    const signedOn = d.signature_statut === 'signe' ? d.signature_a : null;
    // Refusal by the signer, received from the webhook like the signature: the document can no longer be signed, and the
    // page says so.
    // Several signers: the refusal of one closes only their page, as long as another can sign.
    const declinedOn = acceptedOn ? null : d.signature_statut === 'refuse' ? d.signature_a : d.signature_statut ? null : d.refuse_le || null;
    const several = signers.length > 1;
    // The issuer's signature, received from the webhook (table signature_emetteur): while it is missing, the client's stays closed.
    const issuerOn = agreement ? d.emetteur_signe_le || null : null;
    // The issuer's signing link: shown to the issuer only, in the Expert's box, as long as the issuer has not signed.
    const issuerLink = agreement && !issuerOn ? issuerSig?.lien || null : null;
    // Read-only page: one more reader on the client side, who follows the signer's signature without signing.
    const readOnly = Boolean(d.page_signataire) && !d.cosigne;
    // Expired quote (closing approved on 2026-10-20): past its validity, neither signature nor refusal, a new
    // quote to resume. The envelope expires at the same instant in Documenso.
    const expired = !agreement && !acceptedOn && !signedOn && !declinedOn && isExpired(o, now);
    const link = preview || acceptedOn || signedOn || declinedOn || expired || readOnly || (agreement && !issuerOn) ? null : recipientLink;
    // Files served by the page itself, behind its guard (worker.js, servirPiece): never the file's address.
    const pdf = pdfOf(d) ? `/o/${d.jeton}/${agreement ? 'accord' : 'devis'}.pdf` : null;
    const list = sectionsOf(offer);
    const signature = pdf && !agreement ? `/o/${d.jeton}/signature.png` : null;

    const annex = pdf && !agreement ? `/o/${d.jeton}/annexe.pdf` : null;
    const thumbnail = (f) => f.replace(/\.pdf$/, '.png');
    // Signer of the quote, read from the database: the signer's page, or the one the reading page depends on.
    // Co-signer: their own name, in the signature box. Signed: the name of whoever signed.
    const signedBy = several && signedOn ? displayName(d.signe_par_nom || d.signataire_nom || d.nom) : null;
    const signer = signedBy || displayName(d.cosigne ? d.nom : d.signataire_nom || d.nom);
    const jobTitle = signedBy ? (d.signe_par && d.signe_par !== d.page_signataire ? signers.find((x) => x.nom === signedBy)?.fonction || null : d.signataire_fonction || null)
      : (d.cosigne ? d.fonction : d.signataire_fonction) || null;
    // Accepted quote: the acceptance is noted on the signer's page, so the client's box names the signer, as on a reader's
    // page, even on a co-signer's page, where their own name would read as their own yes.
    const boxSigner = acceptedOn ? displayName(d.signataire_nom || d.nom) : signer;
    const boxJobTitle = acceptedOn ? d.signataire_fonction || null : jobTitle;
    // Signed offer: the sealed quote and annex replace the original PDFs. They are served by the client area,
    // after sign-in, because the attached certificate gives the signer's IP address and device.
    const signed = (n) => `/espace/pdf/${d.jeton}/${n}`;
    const file = (href, image, title, meta, key) => `
<a class="piece" href="${esc(href)}" target="_blank" rel="noopener" data-mesure="${key}:${offer}">
  <img src="${esc(image)}" alt="" loading="lazy">
  <span><strong>${esc(title)}</strong><span class="meta">${esc(meta)}</span><span class="ouvrir">${P.offer.open}</span></span>
</a>`;
    const files = !pdf ? '' : agreement
      ? (signedOn ? file(signed(1), thumbnail(pdf), P.files.signedAgreement, P.offer.sealedPdf, 'pdf')
        : file(pdf, thumbnail(pdf), o.titre, P.offer.pdfPages(o.pages.accord), 'pdf'))
      : signedOn
        ? file(signed(1), thumbnail(pdf), P.offer.signedQuote(o.numero), P.offer.sealedPdf, 'pdf')
          + file(signed(2), thumbnail(annex), P.offer.signedAppendix(o.annexe), P.offer.sealedPdf, 'annexe')
        : file(pdf, thumbnail(pdf), P.doc.quote(o.numero), P.offer.pdfPages(o.pages.devis), 'pdf')
          + file(annex, thumbnail(annex), P.offer.appendix(o.annexe), P.offer.pdfPages(o.pages.annexe), 'annexe');
    // Replaced versions of a reissued quote: viewable as PDFs, never signable.
    const replaced = !pdf || agreement || !(o.versions || []).length ? '' : `<ul class="versions petit">${[...o.versions].reverse().map((v) =>
      `<li>${P.offer.replacedHtml(`<a href="/o/${esc(d.jeton)}/version-${v.version}.pdf" target="_blank" rel="noopener" data-mesure="version:${offer}">${P.doc.version(v.version, esc(v.emis))}</a>`)}</li>`).join('')}</ul>`;

    // Explicit roles (2026-10-01): the signer, then the readers, names only; "(vous)" (you) marks the person the
    // page is addressed to, except in the issuer's preview. "Une seule signature suffit." (One signature is enough) only
    // while the document awaits one: never once accepted or signed.
    const you = P.common.you;
    const oneSigner = (x) => `${esc(x.nom)}${x.fonction ? `, ${esc(ABBREVIATIONS[x.fonction] || x.fonction)}` : ''}${x.moi && !preview ? you : ''}`;
    const rolesLine = (several
      ? `<br>${P.labels.signers} ${signers.map(oneSigner).join(', ')}${!acceptedOn && !signedOn ? `<br><span class="petit">${P.offer.oneSignature}</span>` : ''}`
      : `<br>${P.labels.signer} ${esc(signer)}${jobTitle ? `, ${esc(ABBREVIATIONS[jobTitle] || jobTitle)}` : ''}${!readOnly && !preview ? you : ''}`)
      + `<span class="lecteurs"${copy.length ? '' : ' hidden'}><br>${P.labels.readers} <span class="lecteurs-noms">${copy.map((l) => `${esc(l.nom)}${l.moi && !preview ? you : ''}`).join(', ')}</span></span>`
      + (canInvite ? `<br><button type="button" class="lien inviter-ouvrir">${esc(X.invitation.title)}</button>` : '');
    const signatureTitle = agreement ? P.sections.signatures : P.sections.approval;
    const railBrand = `<div class="rail-marque">${GLYPH('glyphe')}<span class="mot">${P.brand.word}</span></div>`;
    const rail = `<nav class="sommaire rail" aria-label="${P.offer.contents}">${railBrand}<p>${P.offer.contents}</p><ol>${list
      .map((s, i) => `<li><a href="#s-${esc(s.id)}" data-cible="${esc(s.id)}">${esc(s.court || s.titre)}</a></li>`)
      .join('')}<li><a href="#s-pieces" data-cible="${FILES.id}">${esc(P.sections.files)}</a></li><li><a href="#signer" data-cible="signature">${signatureTitle}</a></li></ol></nav>`;

    const blocks = list
      .map((s, i) => `<section class="bloc ${esc(s.classe || '')}" id="s-${esc(s.id)}" data-section="${esc(s.id)}">
<h2>${esc(s.titre)}</h2>
${s.html}${s.classe === 'resume' && versionMention(o) ? `\n<p class="version">${esc(versionMention(o))}.</p>` : ''}</section>`)
      .join('');

    const state = agreement
      ? (signedOn ? `${P.offer.agreementSignedOn} ${DATE_DAY(signedOn)}.` : declinedOn ? `${P.offer.agreementDeclinedOn} ${DATE_DAY(declinedOn)}.`
        : issuerOn ? `${P.offer.issuerSignedOn} ${DATE_DAY(issuerOn)}.` : P.offer.toSignByBoth)
      : (acceptedOn ? `${P.offer.quoteAcceptedOn} ${DATE_DAY(acceptedOn)}.`
        : signedOn ? `${P.offer.quoteSignedOn} ${DATE_DAY(signedOn)}.` : declinedOn ? `${P.offer.quoteDeclinedOn} ${DATE_DAY(declinedOn)}.`
        : expired ? P.offer.quoteExpired(o.valide) : P.offer.quoteValidUntil(o.valide));
    const header = agreement
      ? `<p class="ref"><strong>${P.doc.documentOf(esc(o.emis))}</strong></p>`
      : `<p class="ref"><strong>${P.doc.quoteNo(esc(o.numero))}</strong><br>${o.version > 1 ? esc(versionMention(o)) : P.doc.issuedOn(esc(o.emis))}</p>`;
    const amount = agreement
      ? `<p class="montant"><span class="validite" data-signe="${issuerLink ? P.offer.issuerSignedOn : P.offer.agreementSignedOn}" data-refuse="${P.offer.agreementDeclinedOn}">${esc(state)}</span></p>`
      // Accepted: no signing panel, so no refusal for public/ecrin.js to write here.
      : `<p class="montant">${P.offer.amountHtml(o.montant, o.ttc)} <span class="validite"${acceptedOn ? '' : ` data-refuse="${P.offer.quoteDeclinedOn}"`}>${esc(state)}</span></p>`;

    // Signature boxes: the issuer, then the client. Agreement: labels from the client's text, the issuer signs online.
    // Refusal (2026-10-19): under "Signer ici" (Sign here), the link opens the same panel on Documenso's refusal
    // window (?reject=true), which records it on behalf of the signer.
    // Without script, it leads to Documenso's signing page, with the refusal window open.
    const clientZone = acceptedOn ? `<p class="signe">${P.offer.acceptedNoted(esc(DATE_DAY(acceptedOn)))}</p>`
      : signedOn ? `<p class="signe">${P.offer.signedOnline(esc(P.dates.dateTime(signedOn)), esc(signedBy))}</p>`
      : declinedOn ? `<p class="refuse">${P.offer.declinedOnline(esc(P.dates.dateTime(declinedOn)))}</p>`
      : expired ? `<p class="attente">${P.offer.expiredClosed(esc(o.valide))}</p>`
      : link ? `<a class="zone" id="zone-signature" href="${esc(link)}" target="_blank" rel="noopener" data-mesure="signer:${offer}" data-signer>${P.offer.signHere}</a>`
        + `<p class="signe" id="etat-signature" hidden></p><p class="refuse" id="etat-refus" hidden></p>`
        // Refusal only on a page that requires sign-in (review of 2026-10-19): Documenso does not ask for its code to
        // decline, and the link alone would be enough to decline on behalf of the client.
        + (d.acces_verifie ? `<p class="refuser"><a href="${esc(link)}?reject=true" target="_blank" rel="noopener" data-mesure="refuser:${offer}" data-refuser>${P.offer.decline}</a></p>` : '')
      : `<p class="attente">${readOnly ? P.offer.awaitingTheirSignature : preview && recipientLink ? P.offer.reservedForRecipient
        : agreement && !issuerOn && recipientLink ? P.offer.opensAfterIssuer : P.offer.linkToCome}</p>`;
    // The issuer's box: its signature, or "Signer ici" for the signed-in issuer. No measurement: it is not a client reading.
    const issuerZone = issuerOn ? `<p class="signe">${P.offer.signedOnline(esc(P.dates.dateTime(issuerOn)), '')}</p>`
      : issuerLink ? `<a class="zone" id="zone-signature" href="${esc(issuerLink)}" target="_blank" rel="noopener" data-signer>${P.offer.signHere}</a><p class="signe" id="etat-signature" hidden></p>`
      : issuerSig?.indisponible ? `<p class="attente">${P.offer.signingUnavailable}</p>`
      : `<p class="attente">${P.offer.awaitingTheirSignature}</p>`;
    const frames = agreement
      ? `<div class="cadre-sig"><strong>${esc(o.parties.emetteur.titre)}</strong><p>${o.parties.emetteur.lignes.map(esc).join('<br>')}</p>`
        + `${issuerZone}</div>
      <div class="cadre-sig"><strong>${esc(o.parties.client.titre)}</strong><p>${esc(signer)}${jobTitle ? `, ${esc(jobTitle)}` : ''}${o.parties.client.lignes.map((l) => `<br>${esc(l)}`).join('')}</p>
        ${clientZone}</div>`
      : `<div class="cadre-sig"><strong>${P.offer.forIssuer}</strong><p>${P.offer.issuerSignature(esc(o.emis))}</p>${signature ? `<img src="${esc(signature)}" alt="${P.offer.issuerSignatureAlt}">` : ''}</div>
      <div class="cadre-sig"><strong>${forClient}</strong><p>${esc(boxSigner)}${boxJobTitle ? `, ${esc(boxJobTitle)}` : ''}</p>
        ${clientZone}</div>`;
    // Declined or expired document: nothing left to sign, nor to download signed. The notes on the signature give way to
    // an address to write to, to resume (review of 2026-10-19). Accepted: no note at all.
    const or = ` ${P.common.or} `;
    const notes = acceptedOn ? '' : declinedOn ? `<p class="petit">${P.offer.resumeHtml(MAIL)}</p>`
      : expired ? `<p class="petit">${P.offer.newQuoteHtml(MAIL)}</p>`
      : readOnly
      ? `<p class="petit">${P.offer.readOnly(several ? signers.map((x) => esc(x.nom)).join(or) : esc(signer), agreement)}</p>`
      : `<p class="petit">${several && !signedOn ? P.offer.oneOf(signers.filter((x) => !x.moi).map((x) => P.offer.theirs(esc(x.nom))).concat(P.offer.yours).reverse().join(or)) : ''}${P.offer.signing(agreement)}</p>`;

    const sheet = `
<article class="feuille">
  <header class="bandeau">
    <div class="bandeau-haut">
      ${header}
    </div>
    <p class="pour">${forClient}</p>
    <h1>${esc(displayTitle(o))}</h1>
    ${agreement && o.chapeau ? `<p class="chapeau">${esc(o.chapeau)}</p>` : ''}
    ${amount}
  </header>
  <div class="entete">
    <div><span class="qui">${P.offer.from}</span><strong>${P.issuer.company}</strong>${P.issuer.address}<br>${P.issuer.email}${telephone ? ` · ${esc(telephone)}` : ''}</div>
    <div><span class="qui">${P.offer.to}</span><strong>${esc(client.nom)}</strong>${esc(client.adresse || '')}<br>${rolesLine.replace(/^<br>/, '')}</div>
  </div>
  <p class="entete-court">${P.offer.fromIssuer}<br>${forClient}${rolesLine}</p>
  ${canInvite ? '<p class="petit" id="invitation-envoyee" role="status" hidden></p>' : ''}
  ${blocks}
  ${pdf ? `<section class="bloc" id="s-pieces" data-section="${FILES.id}">
    <h2>${esc(P.sections.files)}</h2>
    <div class="pieces">${files}</div>${replaced}
  </section>` : ''}
  <section class="bloc" id="signer" data-section="${SIGNATURE.id}">
    <h2>${signatureTitle}</h2>
    ${agreement ? `<p>${P.offer.madeAt(esc(o.parties.lieu))}</p>` : ''}
    <div class="accord">
      ${frames}
    </div>
    ${notes}
    ${acceptedOn || declinedOn || expired ? '' : `<p class="petit aide"><a href="/aide/signature" target="_blank" rel="noopener">${P.offer.readingHelp(agreement)}</a></p>`}
  </section>
  <p class="mentions">${legalNotice(bank)}</p>
</article>`;

    const footer = preview
      ? `<footer class="bas"><p>${esc(X.footer.controller)}</p><p class="etat-mesure">${esc(X.footer.preview)}</p></footer>`
      : `<footer class="bas"><p>${esc(X.footer.controller)}</p>
<p><a href="/espace">${esc(X.footer.area)}</a>${esc(X.footer.areaSuffix)} · <a href="${P.brand.legalNotice}">${P.common.legalNotice}</a></p>
<p class="etat-mesure" id="etat-mesure" hidden data-acceptee="${esc(X.footer.accepted)}" data-refusee="${esc(X.footer.declined)}" data-retirer="${esc(X.footer.withdraw)}" data-changer="${esc(X.footer.change)}"><span class="etat-texte"></span><span class="voir"> · <a href="/o/${esc(d.jeton)}/lecture">${esc(X.footer.see)}</a></span> · <button type="button" class="lien" id="changer">${esc(X.footer.change)}</button></p></footer>`;

    return page(
      agreement ? `${o.titre} — ${client.nom}` : docName(o),
      `${toolbar({
        trail: preview
          ? [ISSUER_ROOT, { libelle: displayName(d.nom), href: `/suivi/${d.jeton}` }, { libelle: docName(o) }]
          : [READER_ROOT, { libelle: docName(o) }],
        status: acceptedOn ? P.status.accepted : signedOn ? P.status.signed : declinedOn ? P.status.declined : expired ? P.status.expired
          : preview ? P.status.preview : readOnly ? P.status.awaiting : P.status.toSign,
        pdf: signedOn && pdf ? signed(1) : pdf,
        pdfLabel: agreement ? (signedOn ? [P.files.signedAgreement, P.files.signedPdf] : [P.files.agreementPdf, P.files.pdf]) : signedOn ? [P.files.signedQuote, P.files.signedPdf] : undefined,
        link: link, key: offer, document: true, rail: true,
      })}
<div class="cadre">${rail}<main data-jeton="${esc(d.jeton)}"${preview ? ' data-apercu' : ''}>${sheet}${footer}</main></div>
${preview ? '' : dialog(agreement)}${link ? signaturePanel(link, o, offer) : issuerLink ? signaturePanel(issuerLink, o, offer, { issuer: true }) : ''}${canInvite ? inviteDialog(d.email) : ''}`,
      { script: true },
    );
  }

  // Invitation of a colleague: name and address, nothing else. No free text: the email goes out in the issuer's name.
  function inviteDialog(email) {
    const domain = String(email || '').split('@')[1] || '';
    return `
<dialog id="inviter" aria-labelledby="i-titre" data-erreurs="${esc(JSON.stringify(X.invitation.errors))}" data-envoyee="${esc(X.invitation.sent('{nom}'))}">
  <h2 id="i-titre">${esc(X.invitation.title)}</h2>
  <p>${esc(X.invitation.intro)}</p>
  <form class="formulaire" id="form-inviter" novalidate>
    <label for="i-nom">${P.common.name}</label>
    <div class="ligne"><input id="i-nom" name="nom" autocomplete="off" maxlength="80" required></div>
    <label for="i-email">${P.common.email}</label>
    <div class="ligne"><input id="i-email" name="email" type="email" autocomplete="off" required placeholder="${P.invite.placeholder}@${esc(domain)}"></div>
    <p class="erreur" id="i-erreur" role="alert" hidden></p>
    <div class="choix"><button type="button" data-fermer>${P.common.cancel}</button><button type="submit" class="principal">${P.invite.invite}</button></div>
  </form>
</dialog>`;
  }

  // Embedded signing: Documenso's signing page, in a panel of the écrin.
  // The direct link remains as a fallback (new tab, script disabled). issuer: the issuer signs on its own side (data-emetteur).
  function signaturePanel(link, o, offer, { issuer = false } = {}) {
    const embedded = link.replace('/sign/', '/embed/sign/');
    const title = isAgreement(o) ? P.panel.agreement(o.titre) : P.panel.quote(esc(o.numero));
    return `
<dialog id="signature" class="signature" aria-label="${title}" data-offre="${esc(offer)}"${issuer ? ' data-emetteur' : ''}>
  <div class="sig-tete"><strong>${title}</strong><button type="button" class="fermer" id="fermer-signature">${P.common.close}</button></div>
  <iframe id="cadre-signature" title="${isAgreement(o) ? P.panel.agreementFrame : P.panel.quoteFrame}" data-src="${esc(embedded)}"></iframe>
</dialog>`;
  }

  // Click labels, document by document: computed on each render, since the catalog changes without a deployment.
  const clickLabels = () => Object.fromEntries(Object.entries(OFFERS).filter(([k]) => k !== 'tout').flatMap(([k, o]) => [
    [`signer:${k}`, P.measurements.clicks.signingOpened],
    [`pdf:${k}`, P.measurements.clicks.pdfDownloaded],
    [`annexe:${k}`, P.measurements.clicks.appendixOpened],
    // End of signing or refusal as seen by the browser, not by Documenso (review of 2026-10-19): a separate label.
    [`signe:${k}`, P.measurements.clicks.signingDone],
    [`refuser:${k}`, P.measurements.clicks.refusalOpened],
    [`refuse:${k}`, P.measurements.clicks.refusalDone],
  ]));

  // Tracking detail page: the signature status, refusal and reason included, even without reading measurement.
  function signatureBlock(m, o, expired) {
    const s = m.signature;
    const state = s?.statut === 'signe' ? P.measurements.signedOn(P.dates.dateTime(s.a))
      : s?.statut === 'refuse' ? P.measurements.declinedOn(P.dates.dateTime(s.a), Boolean(s.motif))
      : expired ? P.measurements.expiredOn(o.valide)
      : m.lectureSeule ? P.measurements.awaitingSigner
      : m.clics.some((c) => c.cible.startsWith('signer:')) ? P.measurements.openedNotSigned : P.measurements.notOpened;
    return `<h2>${P.common.signature}</h2>\n<p>${esc(state)}</p>\n${s?.statut === 'refuse' && s.motif ? `<p>${P.measurements.reason(esc(s.motif))}</p>\n` : ''}`;
  }

  // Origin of a noted acceptance, in the page's language; null for an unknown code.
  const originOf = (code) => (ORIGINS.includes(code) ? P.acceptance.origins[code] : null);
  // "version 2 du 24/11/2026": version n of a quote and its date, the current one or a replaced one.
  const versionLine = (o, n) => P.acceptance.versionOf(n, esc((n === (o.version || 1) ? versionOf(o)?.date
    : (o.versions || []).find((v) => v.version === n)?.emis) || o.emis));

  // Tracking detail page, after the signature (2026-12-15): the acceptance noted by the issuer, its origin, version and
  // note, and its withdrawal from the signer's page; otherwise, on a page that can take one (canNote, src/acceptance.js),
  // the form. The version is the current one, without a choice; the date of the yes goes from the first issue to today,
  // Paris time, today by default.
  function acceptanceBlock(m, o, pageToken, canNote, now) {
    const x = isAgreement(o) ? null : m.acceptation;
    const title = `<h2>${P.acceptance.title}</h2>\n`;
    if (x?.moyen === 'note') {
      return `${title}<p>${P.acceptance.notedOn(esc(DATE_DAY(x.a)), esc(originOf(x.origine) || ''))}</p>\n`
        + `<dl class="resume-mesures"><div><dt>${P.acceptance.version}</dt><dd>${versionLine(o, x.version)}</dd></div>`
        + `${x.note ? `<div><dt>${P.acceptance.noteLabel}</dt><dd>${esc(x.note)}</dd></div>` : ''}</dl>\n`
        + (m.signataire ? `<form method="post" action="/suivi/${esc(pageToken)}/acceptation/retirer" class="retour"><input type="hidden" name="etape" value="confirmer"><button type="submit" class="danger">${P.acceptance.withdraw}</button></form>\n` : '');
    }
    if (x || !canNote) return '';
    const today = todayParis(now);
    return `${title}<form method="post" action="/suivi/${esc(pageToken)}/acceptation" class="formulaire noter-accord">`
      + `<dl class="resume-mesures"><div><dt>${P.acceptance.version}</dt><dd>${versionLine(o, o.version || 1)}</dd></div></dl>`
      + `<label for="a-date">${P.acceptance.date}</label><div class="ligne"><input id="a-date" name="a" type="date" min="${esc(firstIssue(o) || '')}" max="${today}" value="${today}" required></div>`
      + `<label for="a-origine">${P.acceptance.origin}</label><div class="ligne"><select id="a-origine" name="origine" required>`
      + `<option value="">${P.acceptance.chooseOrigin}</option>`
      + ORIGINS.map((k) => `<option value="${k}">${esc(originOf(k))}</option>`).join('') + '</select></div>'
      + `<label for="a-note">${P.acceptance.noteLabel}</label><div class="ligne"><input id="a-note" name="note" type="text" maxlength="${NOTE_MAX}" autocomplete="off" placeholder="${P.acceptance.noteOptional}">`
      + `<button type="submit" class="bouton">${P.acceptance.note}</button></div></form>\n`
      + `<p class="petit">${P.acceptance.effect}</p>\n`;
  }

  // Tracking detail page: for a signer's page, their readers and adding a reader; for a reader's page, their signer,
  // withdrawal and restoring. An address is shown as a link, on the name (2026-10-19).
  function pagesBlock(pageToken, { signer, readers = [], cosigners = [], canInvite = false, me = {}, access = false, notify = null, remind = null }) {
    const on = (iso) => esc(DATE_DAY(iso));
    // Document settings: access by the link alone or sign-in required (the whole document); invitations (signer's page).
    const setting = (key, value, state, action) => `<form method="post" action="/suivi/${esc(pageToken)}/reglage" class="reglage">`
      + `<input type="hidden" name="reglage" value="${key}"><input type="hidden" name="valeur" value="${value}">`
      + `${state} · <button type="submit" class="lien">${action}</button></form>`;
    const settings = `<h2>${P.details.settings}</h2>\n`
      + setting('acces', access ? 0 : 1, access ? P.details.accessSignIn : P.details.accessLink, access ? P.details.openByLink : P.details.requireSignIn)
      + (signer ? '' : setting('invitations', canInvite ? 0 : 1, canInvite ? P.details.invitationsAllowed : P.details.invitationsClosed, canInvite ? P.details.closeInvitations : P.details.allowInvitations))
      + `<p class="petit">${P.details.accessNote}</p>`;
    const nameAsLink = (x) => (x.email ? `<a href="mailto:${esc(x.email)}" title="${esc(x.email)}">${esc(shortName(x.nom))}</a>` : esc(shortName(x.nom)));
    const signerLink = signer ? `<a href="/suivi/${esc(signer.jeton)}">${esc(shortName(signer.nom))}</a>` : '';
    // Co-signer (2026-11-27): their own signature, which counts for the document; their reminders.
    if (signer && me.cosigne) {
      return `<h2>${P.details.coSigner}</h2>\n<p>${P.details.coSignerHtml(nameAsLink(me), signerLink)}</p>\n${remindBlock(pageToken, remind)}${me.retire_le ? '' : settings}`;
    }
    if (signer) {
      const origin = me.invite_par ? P.details.invitedBy(esc(shortName(signer.nom)), on(me.cree_le)) : '';
      // Withdrawal: a confirmation page states its effect before acting; a withdrawn page can be restored.
      const state = me.retire_le
        ? `<p>${P.details.withdrawnOn(on(me.retire_le))}</p>\n<form method="post" action="/suivi/${esc(pageToken)}/retablir" class="retour"><button type="submit" class="btn-clair">${P.details.restore}</button></form>`
        : `<form method="post" action="/suivi/${esc(pageToken)}/retirer" class="retour"><input type="hidden" name="etape" value="confirmer"><button type="submit" class="danger">${P.details.withdraw}</button></form>`;
      return `<h2>${P.details.reader}</h2>\n<p>${P.details.readerHtml(nameAsLink(me), signerLink, origin)}</p>\n${state}\n${me.retire_le ? '' : settings}`;
    }
    const rows = readers.map((l) => `<li>${nameAsLink(l)}`
      + `${l.invite_par ? ` · ${P.details.invitedOn(on(l.cree_le))}` : ` · ${P.details.addedOn(on(l.cree_le))}`}${l.retire_le ? ` · ${P.states.withdrawnOn(on(l.retire_le))}` : ''} · <a href="/suivi/${esc(l.jeton)}">${P.common.details}</a></li>`).join('');
    // Adding a reader by the issuer (review of 2026-10-19: a reader forgotten on 2026-10-18, added by hand in the
    // database): name and address, no email goes out. The link to give them is shown after the addition.
    const addForm = `<form method="post" action="/suivi/${esc(pageToken)}/lecteur" class="formulaire ajouter-lecteur">`
      + `<label for="l-nom">${P.common.name}</label><div class="ligne"><input id="l-nom" name="nom" autocomplete="off" maxlength="80" required></div>`
      + `<label for="l-email">${P.common.email}</label><div class="ligne"><input id="l-email" name="email" type="email" autocomplete="off" required>`
      + `<button type="submit" class="bouton">${P.details.addReader}</button></div></form>\n`
      + `<p class="petit">${P.details.noEmail}</p>\n`;
    const others = cosigners.length ? `<h2>${P.details.coSigners}</h2>\n<ul class="lecteurs">${cosigners.map((l) => `<li>${nameAsLink(l)} · <a href="/suivi/${esc(l.jeton)}">${P.common.details}</a></li>`).join('')}</ul>\n<p class="petit">${P.details.firstSignature}</p>\n` : '';
    return `${others}<h2>${P.details.readers}</h2>\n${readers.length ? `<ul class="lecteurs">${rows}</ul>` : `<p class="vide">${P.details.noReaders}</p>`}\n${addForm}${remindBlock(pageToken, remind)}${notifyBlock(pageToken, notify)}${settings}`;
  }

  // Confirmation of a reader's withdrawal, before acting: the sentence states the effect, the button acts, "Annuler" (Cancel)
  // goes back to the detail page.
  function renderWithdrawal({ pageToken, name }) {
    const who = shortName(name);
    const sheet = `
<article class="feuille">
  <div class="refs"><div><span class="k">${P.common.tracking}</span><h1>${P.withdrawal.title(esc(who))}</h1></div></div>
  <p>${P.withdrawal.effect}</p>
  <form method="post" action="/suivi/${esc(pageToken)}/retirer" class="retour"><input type="hidden" name="etape" value="retirer"><button type="submit" class="danger">${P.details.withdraw}</button><a class="btn-clair" href="/suivi/${esc(pageToken)}">${P.common.cancel}</a></form>
</article>`;
    return page(P.withdrawal.title(who), `${toolbar({ trail: [ISSUER_ROOT, { libelle: who, href: `/suivi/${pageToken}` }, { libelle: P.withdrawal.crumb }] })}
<div class="cadre seul"><main>${sheet}</main></div>`);
  }

  // Confirmation of the withdrawal of a noted acceptance, before acting, on the model of a reader's: the acceptance, the
  // effect, the button; "Annuler" (Cancel) goes back to the detail page. on: the date of the yes.
  function renderAcceptanceWithdrawal({ pageToken, name, on }) {
    const who = shortName(name);
    const sheet = `
<article class="feuille">
  <div class="refs"><div><span class="k">${P.common.tracking}</span><h1>${P.acceptance.withdraw}</h1></div></div>
  <p>${P.offer.acceptedNoted(esc(DATE_DAY(on)))}</p>
  <p>${P.acceptance.withdrawEffect}</p>
  <form method="post" action="/suivi/${esc(pageToken)}/acceptation/retirer" class="retour"><input type="hidden" name="etape" value="retirer"><button type="submit" class="danger">${P.acceptance.withdraw}</button><a class="btn-clair" href="/suivi/${esc(pageToken)}">${P.common.cancel}</a></form>
</article>`;
    return page(P.acceptance.withdraw, `${toolbar({ trail: [ISSUER_ROOT, { libelle: who, href: `/suivi/${pageToken}` }, { libelle: P.withdrawal.crumb }] })}
<div class="cadre seul"><main>${sheet}</main></div>`);
  }

  // Reminders for a quote, by the issuer (worker.js, remindClient): the record of each one, then the issuer's note and the
  // preview, as long as the quote awaits its signature. At most one per week, never at night.
  function remindBlock(pageToken, r) {
    if (!r) return '';
    const rows = r.trace.map((x) => (x.envoye_le ? `<li>${P.reminders.sentOn(esc(P.dates.dateTime(x.envoye_le)))}</li>`
      : x.abandonne_le ? `<li>${P.reminders.dropped(esc(P.dates.dateTime(x.prevu_le)))}</li>`
      : x.essais >= 5 ? `<li>${P.reminders.failed(esc(P.dates.dateTime(x.prevu_le)))}</li>`
      : `<li>${P.reminders.scheduled(esc(P.dates.dateTime(x.prevu_le)))}</li>`)).join('');
    const trace = rows ? `<ul class="lecteurs">${rows}</ul>\n` : '';
    if (!r.open) return `<h2>${P.reminders.title}</h2>\n${trace}`;
    const onHold = r.allowedOn && r.allowedOn > new Date();
    return `<h2>${P.reminders.remind(esc(r.firstName))}</h2>\n${trace}`
      + (onHold ? `<p>${P.reminders.nextOn(esc(DATE_DAY(r.allowedOn.toISOString())))}</p>\n`
        : `<form method="post" action="/suivi/${esc(pageToken)}/relancer" class="formulaire prevenir"><input type="hidden" name="etape" value="apercu">${messageField('', P.common.seePreview)}</form>\n`)
      + `<p class="petit">${P.reminders.note}</p>\n`;
  }

  // Invitation to sign an agreement, by the issuer (worker.js, notifyClient): the issuer's note, then the email preview.
  const messageField = (value, button) => `<label for="message">${P.message.label}</label>`
    + `<div class="ligne"><input id="message" name="message" type="text" maxlength="300" placeholder="${P.message.optional}" value="${esc(value)}">`
    + `<button type="submit" class="bouton">${button}</button></div>`;
  function notifyBlock(pageToken, p) {
    if (!p) return '';
    return `<h2>${P.notify.title(esc(p.firstName))}</h2>\n${p.notifiedOn ? `<p>${P.notify.notifiedOn(esc(P.dates.dateTime(p.notifiedOn)))}</p>\n` : ''}`
      + `<form method="post" action="/suivi/${esc(pageToken)}/prevenir" class="formulaire prevenir"><input type="hidden" name="etape" value="apercu">${messageField('', P.common.seePreview)}</form>\n`
      + `<p class="petit">${P.notify.note}</p>\n`;
  }

  // Preview of the invitation to sign, before sending: the email as it will go out, in an isolated frame (sandbox, no script).
  // action: "prevenir" (invitation to sign an agreement) or "relancer" (reminder for a quote); note: a line about when the
  // send leaves, scheduled for 08:30 when requested at night.
  function renderPreview({ pageToken, name, to, subject, mail, message, error = null, action: route = 'prevenir', note = null }) {
    const action = `/suivi/${esc(pageToken)}/${route}`;
    const sheet = `
<article class="feuille">
  <div class="refs"><div><span class="k">${esc(P.preview.kicker(name))}</span><h1>${P.preview.title}</h1></div></div>
  ${error ? `<p class="refus" role="alert">${esc(error)}</p>` : ''}${note ? `<p class="source">${esc(note)}</p>` : ''}
  <dl class="resume-mesures"><div><dt>${P.preview.recipient}</dt><dd>${esc(to)}</dd></div><div><dt>${P.preview.subject}</dt><dd>${esc(subject)}</dd></div></dl>
  <iframe class="apercu-courriel" title="${P.preview.title}" sandbox srcdoc="${esc(mail)}"></iframe>
  <form method="post" action="${action}" class="retour"><input type="hidden" name="etape" value="envoyer"><input type="hidden" name="message" value="${esc(message)}"><button type="submit" class="bouton">${note ? P.preview.schedule : P.preview.send}</button><a class="btn-clair" href="/suivi/${esc(pageToken)}">${P.common.cancel}</a></form>
  <form method="post" action="${action}" class="formulaire prevenir"><input type="hidden" name="etape" value="apercu">${messageField(message, P.preview.edit)}</form>
</article>`;
    return page(P.preview.title, `${toolbar({ trail: [ISSUER_ROOT, { libelle: shortName(name), href: `/suivi/${pageToken}` }, { libelle: P.preview.title }] })}
<div class="cadre seul"><main>${sheet}</main></div>`);
  }

  // lecteur: the measurements page the reader sees. Otherwise, the tracking detail page (review of 2026-10-19): the
  // document as title, the person below, then "Signature", "Mesures de lecture" (Reading measurements), "Lecteurs"
  // (Readers), "Prévenir" (Notify), "Réglages" (Settings). note: a status line at the top, after adding a reader; erreur:
  // the refusal of that addition, or of an acceptance. canNote: the issuer can note an acceptance on this page
  // (src/acceptance.js), which shows its form under "Accord" (Acceptance).
  function renderMeasurements(m, { reader, pageToken, name, preview = false, pages = null, now = new Date(), note = null, error = null, canNote = false }) {
    const o = OFFERS[m.offre || 'securite'];
    const agreement = isAgreement(o);
    // Quote accepted outside the signature (2026-12-15): first of the states, a date without a time. Never expired after it.
    const acceptedOn = agreement ? null : m.acceptation?.a || null;
    const expired = !acceptedOn && !m.signature && isExpired(o, now);
    let content;
    if (!m.visites.length) {
      content = `<p class="vide">${esc(X.reading.empty)}</p>`;
    } else {
      const bySection = Object.fromEntries(m.sections.map((s) => [s.section, s.ms]));
      const total = m.sections.reduce((a, s) => a + s.ms, 0);
      const max = Math.max(1, ...m.sections.map((s) => s.ms));
      const groups = groupVisits(m.visites);
      const last = groups[groups.length - 1];
      const list = sectionsOf(m.offre || 'securite');
      const order = [...list.map((s) => s.id), FILES.id, SIGNATURE.id];
      const signatureOpened = m.clics.some((c) => c.cible.startsWith('signer:'));
      const bars = order
        .map((id) => {
          const ms = bySection[id] || 0;
          const sec = list.find((s) => s.id === id);
          const title = id === SIGNATURE.id ? (agreement ? P.sections.signatures : P.sections.approval) : id === FILES.id ? P.sections.files : sec?.court || sec?.titre || TITLES[id];
          return `<tr class="${ms ? '' : 'nulle'}"><td>${esc(title)}</td><td class="jauge"><span style="--l:${((100 * ms) / max).toFixed(1)}%"></span></td><td class="num">${ms ? duration(ms) : '—'}</td></tr>`;
        })
        .join('');
      const visits = groups
        .map((g, i) => `<tr><td class="num">${i + 1}</td><td>${esc(P.dates.long(new Date(g.debut)))}${g.n > 1 ? `, ${P.measurements.loads(g.n, esc(P.dates.time(g.fin)))}` : ''}</td><td class="num">${duration(g.ms)}</td></tr>`)
        .join('');
      const labels = clickLabels();
      const clicks = m.clics.length
        ? `<h2>${P.measurements.actions}</h2><table><thead><tr><th>${P.measurements.date}</th><th>${P.measurements.action}</th></tr></thead><tbody>${m.clics
            .map((c) => `<tr><td>${esc(P.dates.long(new Date(c.a)))}</td><td>${esc(labels[c.cible] || P.measurements.linkOpened(c.cible.replace(/^lien:/, '')))}</td></tr>`)
            .join('')}</tbody></table>`
        : '';
      content = `
<dl class="resume-mesures">
  <div><dt>${P.measurements.opens}</dt><dd>${groups.length}</dd></div>
  <div><dt>${P.measurements.readingTime}</dt><dd>${duration(total)}</dd></div>
  <div><dt>${P.measurements.lastOpened}</dt><dd>${esc(P.dates.short(new Date(last.debut)))}</dd></div>
  ${reader ? `<div><dt>${P.common.signature}</dt><dd>${acceptedOn ? P.states.acceptedOn(esc(DATE_DAY(acceptedOn)))
      : m.signature?.statut === 'signe' ? P.states.signedOn(esc(P.dates.short(new Date(m.signature.a))))
      : m.signature?.statut === 'refuse' ? P.states.declinedOn(esc(P.dates.short(new Date(m.signature.a))))
      : expired ? P.states.expiredOn(esc(o.valide))
      : m.lectureSeule ? P.states.awaitingSigner
      : signatureOpened ? P.states.openedNotSigned : P.states.notOpened}</dd></div>` : ''}
</dl>
${m.accord ? `<p class="petit">${P.measurements.consentGiven(esc(P.dates.long(new Date(m.accord))))}</p>` : ''}
<h2>${P.measurements.timePerSection}</h2>
<table class="barres"><tbody>${bars}</tbody></table>
<h2>${P.measurements.opens}</h2>
<table><thead><tr><th class="num">${P.measurements.number}</th><th>${P.measurements.date}</th><th class="num">${P.measurements.reading}</th></tr></thead><tbody>${visits}</tbody></table>
${clicks}`;
    }
    const actions = reader
      ? `<div class="retour" id="retrait"><a class="btn-clair" href="/o/${esc(pageToken)}">${agreement ? P.measurements.backToAgreement : P.measurements.backToQuote}</a>${preview || !m.visites.length ? '' : `<button type="button" id="oubli" class="danger" data-ancre="retrait">${esc(X.reading.withdraw)}</button>`}</div>`
      : `<div class="retour"><a class="btn-clair" href="/suivi">${P.measurements.allDocuments}</a><a class="btn-clair" href="/o/${esc(pageToken)}">${P.measurements.viewPage}</a></div>`;
    const role = pages?.signer ? (pages.me?.cosigne ? P.roles.coSigner : P.roles.reader) : P.roles.signer;
    const head = reader
      ? `<div class="refs"><div><span class="k">${esc(agreement ? o.titre : P.doc.quoteNo(o.numero))}</span><h1>${esc(X.reading.title)}</h1>
  <p class="chapeau">${esc(X.reading.introReader)}</p></div></div>`
      : `<div class="refs"><div><span class="k">${P.common.tracking}</span><h1>${esc(docName(o))}</h1>
  <p class="chapeau">${esc(shortName(name).replace(/\s*\(essai\)$/, ''))}, ${role}</p></div></div>
  ${note ? `<p class="source" role="status">${note}</p>` : ''}${error ? `<p class="refus" role="alert">${esc(error)}</p>` : ''}`;
    const sheet = `
<article class="feuille">
  ${head}
  ${reader ? content : `${signatureBlock(m, o, expired)}${acceptanceBlock(m, o, pageToken, canNote, now)}<h2>${esc(X.reading.title)}</h2>\n${content}${pages ? pagesBlock(pageToken, pages) : ''}`}${actions}
</article>`;
    // Breadcrumb of the detail page: the document then the person, never the page's internal name ("First Last — quote theme").
    const trail = reader
      ? [preview ? ISSUER_ROOT : READER_ROOT, { libelle: agreement ? o.titre : P.doc.quote(o.numero), href: `/o/${pageToken}` }, { libelle: X.reading.title }]
      : [ISSUER_ROOT, { libelle: `${displayTitle(o)} · ${shortName(name).replace(/\s*\(essai\)$/, '')}` }];
    return page(reader ? X.reading.title : P.measurements.title(docName(o)), `${toolbar({ trail: trail, document: reader })}
<div class="cadre seul"><main class="lecture" data-jeton="${esc(pageToken)}">${sheet}</main></div>`, { script: reader && !preview });
  }

  // The issuer's tracking page: one row per page sent, the status as two check marks, the measurement figures on click.
  // Document: the client's logo, then the document name, which opens it, and the quote number below. Date: the creation
  // of the page; the date the mail was sent is unknown to the tracking page. "Destinataire" (Recipient): the document's
  // company, and its department if there is one. The person comes below, signer or reader, their address as a link only
  // (2026-10-19).
  // "Mesure" (Measurement): the check mark opens a native window (popover, no script): the figures of the detail page, in
  // summary.
  // "Voir" (View): the detail page, the only path to the readers and settings of a page without measurement, and the
  // client's area.
  // Filters, since 2026-11-30: text, client, signature status, readers,
  // through public/filtre.js, in the browser. Each row carries its keys; the bar is rendered hidden and the script shows it,
  // without script the list stays whole. The pages of the same document share their background: every other document banded.
  const TRACKING_STATES = [['a-signer', P.tracking.states.toSign], ['attente', P.tracking.states.pending], ['signe', P.tracking.states.signed],
    ['accepte', P.tracking.states.accepted], ['refuse', P.tracking.states.declined], ['echu', P.tracking.states.expired]];
  const TRACKING_ROLES = { signataire: P.roles.signer, cosignataire: P.roles.coSigner, lecteur: P.roles.reader };
  function renderTracking(rows, { identity = null, now = new Date() } = {}) {
    const date = (x) => esc(P.dates.short(new Date(x)));
    // Documents per client and per state, for the filter chips. A document: its offer, or the page of the two quotes.
    const clients = new Map();
    const states = new Map();
    let group = null;
    let band = true;
    const content = rows
      .map((l) => {
        const o = l.offre ? OFFERS[l.offre] : null;
        const doc = o || OFFERS.tout;
        const client = clientOf(o);
        const pageToken = esc(l.jeton);
        // Agreement awaiting the issuer: its signature first, from the Expert's box on the signer's page.
        const toSign = isAgreement(o) && !l.page_signataire && !l.retire_le && l.enveloppe && !l.emetteur_signe_le;
        // Only the signature known to Documenso: a measured click on the page is posted from the browser, so a reader
        // could set a false check mark (review of 2026-10-19). The 15-minute task catches up on a lost webhook.
        // Quote accepted outside the signature (2026-12-15), read on the group: it wins over a refusal and over expiry, as on
        // the client's pages; its origin goes under the check mark, like the reason of a refusal.
        const acceptedOn = isAgreement(o) ? null : l.acceptation_a || null;
        const declined = !acceptedOn && (l.signature_statut === 'refuse' || (!l.signature_statut && Boolean(l.refuse_le)));
        const reader = Boolean(l.page_signataire) && !l.cosigne;
        const signedOn = l.signature_statut === 'signe' ? l.signature_a : null;
        const expired = !acceptedOn && !signedOn && !declined && isExpired(o, now);
        const origin = acceptedOn ? originOf(l.acceptation_origine) : null;
        const signature = toSign ? `<a href="/o/${pageToken}#signer">${P.states.toSignByYou}</a>`
          : acceptedOn ? checkmark(P.tracking.acceptedOn(DAY_MONTH(acceptedOn))) + (origin ? `<span class="sous motif">${esc(origin)}</span>` : '')
          : signedOn ? checkmark(P.tracking.signedOn(P.dates.short(new Date(signedOn))))
          : declined ? `<span title="${P.tracking.declinedOn(date(l.signature_a || l.refuse_le))}${(l.signature_motif || l.refus_motif) ? ` · ${P.measurements.reason(esc(l.signature_motif || l.refus_motif))}` : ''}">${P.tracking.declined}</span>`
            // Reason in plain text under "refusé" (declined), readable on touch screens (review of 2026-10-19); in full on
            // hover and in the detail page.
            + ((l.signature_motif || l.refus_motif) ? `<span class="sous motif">${esc(truncate(l.signature_motif || l.refus_motif, 60))}</span>` : '')
          : expired ? `<span title="${P.tracking.expiredOn(esc(o.valide))}">${P.tracking.expired}</span>` : '—';
        // Measurement figures, as at the top of the detail page.
        const signatureState = toSign ? P.states.toSignByYou : acceptedOn ? P.states.acceptedOn(esc(DAY_MONTH(acceptedOn)))
          : signedOn ? P.states.signedOn(date(signedOn)) : declined ? P.states.declinedOn(date(l.signature_a || l.refuse_le))
          : expired ? P.states.expiredOn(esc(o.valide)) : reader ? P.states.awaitingSigner : l.signature_ouverte ? P.states.openedNotSigned : P.states.notOpened;
        const card = `mesure-${pageToken}`;
        const measurement = l.accord ? `<button type="button" class="coche" popovertarget="${card}" title="${P.tracking.measurementOn(date(l.accord))}" aria-label="${P.tracking.measurementFigures(date(l.accord))}">${CHECKMARK}</button>
<div popover id="${card}" class="fiche-mesure" role="dialog" aria-labelledby="${card}-titre">
<h2 id="${card}-titre">${esc(X.reading.title)}</h2>
<p class="petit">${esc(displayTitle(doc))} · ${esc(shortName(l.nom))}</p>
<dl class="resume-mesures">
<div><dt>${P.tracking.consentGivenOn}</dt><dd>${date(l.accord)}</dd></div>
<div><dt>${P.measurements.opens}</dt><dd>${l.ouvertures || 0}</dd></div>
<div><dt>${P.measurements.lastOpened}</dt><dd>${l.derniere ? date(l.derniere) : '—'}</dd></div>
<div><dt>${P.measurements.readingTime}</dt><dd>${l.ms ? duration(l.ms) : '—'}</dd></div>
<div><dt>${P.common.signature}</dt><dd>${signatureState}</dd></div>
</dl>
<div class="retour"><a class="btn-clair" href="/suivi/${pageToken}">${P.tracking.seeDetails}</a><button type="button" class="btn-clair" popovertarget="${card}" popovertargetaction="hide">${P.common.close}</button></div>
</div>` : '—';
        const clientLogo = logoOf(client);
        const logo = clientLogo ? `<img class="logo-client" src="${esc(clientLogo)}" alt="" width="24" height="24">` : '';
        // Withdrawn page: it now exists only in the tracking page, with no link to the document or to the client area.
        const name = l.retire_le ? esc(displayTitle(doc)) : `<a href="/o/${pageToken}">${esc(displayTitle(doc))}</a>`;
        const number = !isAgreement(doc) && doc.numero ? `<br><span class="sous">${P.doc.quote(esc(doc.numero))}</span>` : '';
        const person = l.email ? `<a href="mailto:${esc(l.email)}" title="${esc(l.email)}">${esc(shortName(l.nom))}</a>` : esc(shortName(l.nom));
        const invitedBy = l.invite_par ? ` · ${P.tracking.invitedBy(esc(shortName(l.invite_par_nom)))}` : '';
        // Sign-in required: on each page that requires it, readers included, as the guard checks it (accessGuard, worker.js).
        const withdrawal = l.retire_le ? ` · ${P.states.withdrawnOn(esc(DATE_DAY(l.retire_le)))}` : l.acces_verifie ? ` · ${P.tracking.signInRequired}` : '';
        const clientArea = l.email && !l.retire_le ? ` · <a href="/espace?apercu=${encodeURIComponent(l.email)}">${P.tracking.clientArea}</a>` : '';
        // Filter keys: the signature status as the row shows it, the page's role, the client, the document.
        const state = toSign ? 'a-signer' : acceptedOn ? 'accepte' : signedOn ? 'signe' : declined ? 'refuse' : expired ? 'echu' : 'attente';
        const role = reader ? 'lecteur' : l.cosigne ? 'cosignataire' : 'signataire';
        const key = clientKey(client.nom);
        const docKey = l.offre || 'tout';
        if (!clients.has(key)) clients.set(key, { nom: client.nom, logo: clientLogo, docs: new Set() });
        clients.get(key).docs.add(docKey);
        if (!states.has(state)) states.set(state, new Set());
        states.get(state).add(docKey);
        const g = l.page_signataire || l.jeton;
        if (g !== group) { group = g; band = !band; }
        const search = [displayTitle(doc), doc.numero ? P.doc.quote(doc.numero) : '', client.nom, l.service, shortName(l.nom), l.email,
          TRACKING_ROLES[role], TRACKING_STATES.find(([k]) => k === state)[1]].filter(Boolean).join(' ');
        const classes = [reader && 'lecteur', reader && l.retire_le && 'retire', band && 'bande'].filter(Boolean).join(' ');
        return `<tr${classes ? ` class="${classes}"` : ''} data-client="${esc(key)}" data-etat="${state}" data-role="${role}" data-doc="${esc(docKey)}" data-groupe="${esc(g)}" data-q="${esc(search)}">
<td><div class="doc">${logo}<div>${name}${number}</div></div></td>
<td data-l="${P.tracking.columns.created}">${l.cree_le ? esc(DATE_DAY(l.cree_le)) : '—'}</td>
<td data-l="${P.tracking.columns.recipient}" class="texte"><span>${esc(client.nom)}${l.service ? ` · ${esc(l.service)}` : ''}<br><span class="sous">${person} · ${reader ? P.roles.reader : l.cosigne ? P.roles.coSigner : P.roles.signer}${invitedBy}${withdrawal}</span></span></td>
<td data-l="${P.tracking.columns.measurement}" class="etat">${measurement}</td>
<td data-l="${P.common.signature}" class="etat">${signature}</td>
<td data-l="${P.tracking.columns.view}"><span><a href="/suivi/${pageToken}">${P.common.details}</a>${clientArea}</span></td>
</tr>`;
      })
      .join('');
    // Filter bar: the field and the count, the clients (logo and number of documents), the states, the readers.
    const chip = (attribute, value, label, n, image = '') =>
      `<button type="button" class="puce" ${attribute}="${esc(value)}" aria-pressed="false">${image}${esc(label)}<span class="n"> ${n}</span></button>`; // a space read aloud, not seen: "Société 1"
    const clientChips = clients.size > 1 ? [...clients.entries()]
      .sort(([, a], [, b]) => b.docs.size - a.docs.size || a.nom.localeCompare(b.nom, 'fr'))
      .map(([key, c]) => chip('data-client', key, c.nom, c.docs.size, c.logo ? `<img src="${esc(c.logo)}" alt="" width="18" height="18">` : ''))
      .join('') : '';
    const stateChips = TRACKING_STATES.filter(([k]) => states.has(k)).map(([k, label]) => chip('data-etat', k, label, states.get(k).size)).join('');
    const documents = new Set(rows.map((l) => l.offre || 'tout')).size;
    const hasReaders = rows.some((l) => l.page_signataire && !l.cosigne);
    const filters = rows.length ? `<div class="filtres" data-filtres hidden>
  <div class="recherche"><input type="search" id="filtre-texte" placeholder="${P.tracking.filter}" aria-label="${P.tracking.filterLabel}" aria-keyshortcuts="/" title="${P.tracking.shortcut}" autocomplete="off" spellcheck="false"><span class="compte" aria-live="polite" data-documents="${documents}">${P.tracking.documents(documents)}</span></div>
  ${clientChips ? `<div class="puces" role="group" aria-label="${P.tracking.clients}">${clientChips}</div>` : ''}
  <div class="puces" role="group" aria-label="${P.common.signature}">${stateChips}${hasReaders ? `<label class="bascule"><input type="checkbox" id="filtre-lecteurs" checked> ${P.tracking.readers}</label>` : ''}</div>
</div>` : '';
    return page(P.tracking.title, `${toolbar({ trail: [{ libelle: P.tracking.title }], identity: identity?.email ? identity : null })}
<div class="cadre seul"><main><article class="feuille large">
  <div class="refs"><div><span class="k">${P.tracking.kicker}</span><h1>${P.tracking.title}</h1>
  <p class="chapeau">${P.tracking.intro}</p></div></div>
  ${filters}
  <div class="defile"><table class="suivi"><thead><tr><th>${P.tracking.columns.document}</th><th>${P.tracking.columns.created}</th><th>${P.tracking.columns.recipient}</th><th class="etat">${P.tracking.columns.measurement}</th><th class="etat">${P.common.signature}</th><th>${P.tracking.columns.view}</th></tr></thead>
  <tbody>${content}</tbody></table></div>
  <p class="petit vide-filtre" data-vide-filtre hidden>${P.tracking.noMatch} <button type="button" class="lien" data-tout>${P.tracking.showAll}</button></p>
  <p class="petit">${P.tracking.noConsent}</p>
  <p class="petit">${P.tracking.ownVisits}</p>
  <p class="petit"><a href="/deconnexion">${P.common.signOut}</a></p>
</article>${siteFooter()}</main></div>`, { filter: true });
  }

  // Help for reading a signed document: Acrobat's message, scope, checking the certificate by its fingerprint.
  function renderHelp() {
    const content = `
<div class="refs"><div><span class="k">${P.help.kicker}</span><h1>${P.help.title}</h1>
<p class="chapeau">${P.help.subtitle}</p></div></div>
<h2 id="message">${P.help.messageTitle}</h2>
${P.help.message.map((p) => `<p>${p}</p>`).join('\n')}
<h2 id="signification">${P.help.meaningTitle}</h2>
<ul>
${P.help.meaning.map((p) => `<li>${p}</li>`).join('\n')}
</ul>
<h2 id="empreinte">${P.help.certificateTitle}</h2>
<p>${P.help.certificateIntro}</p>
<table class="certificat"><tbody>
<tr><td>${P.help.holder}</td><td>${esc(X.certificate.holder)}</td></tr>
<tr><td>${P.help.fingerprint}</td><td class="empreinte">${esc(X.certificate.fingerprint)}</td></tr>
<tr><td>${P.help.validity}</td><td>${P.help.validFromTo(esc(X.certificate.from), esc(X.certificate.until))}</td></tr>
</tbody></table>
<p>${P.help.certificateCheck}</p>
<h2 id="contact">${P.help.contactTitle}</h2>
<p>${P.issuer.name}, ${MAIL}.</p>`;
    return page(P.help.pageTitle, `${toolbar({ name: P.help.kicker })}<div class="cadre seul"><main><article class="feuille">${content}</article>${siteFooter()}</main></div>`);
  }

  const SIGN_IN_ERRORS = {
    adresse: P.signIn.errors.address,
    // One message for every rejected code: otherwise the response would tell whether a code is pending, hence whether the
    // address belongs to a client.
    code: P.signIn.errors.code,
    google: P.signIn.errors.google,
    microsoft: P.signIn.errors.microsoft,
    origine: P.signIn.errors.origin,
  };

  // etape "adresse": entering the address, or Google. etape "code": entering the code received.
  // Buttons for Google and Microsoft accounts, under the address form, with a shared help line.
  function accountButtons(q, { google, microsoft }) {
    if (!google && !microsoft) return '';
    const accounts = [google && 'Google', microsoft && 'Microsoft'].filter(Boolean).join(` ${P.common.or} `);
    return `<p class="ou">${P.common.or}</p><div class="connexion comptes">${google ? `<a class="bouton-compte" href="/suivi/google${esc(q)}">${LOGO_GOOGLE}<span>${P.signIn.withGoogle}</span></a>` : ''}${microsoft ? `<a class="bouton-compte" href="/suivi/microsoft${esc(q)}">${LOGO_MICROSOFT}<span>${P.signIn.withMicrosoft}</span></a>` : ''}</div>
<p class="petit">${P.signIn.sameAddress(accounts)}</p>`;
  }

  function renderSignIn({ step = 'adresse', email = '', returnTo = null, error = null, google = false, microsoft = false } = {}) {
    const alert = error ? `<p class="refus" role="alert">${esc(SIGN_IN_ERRORS[error] || error)}</p>` : '';
    const q = returnTo ? `?retour=${encodeURIComponent(returnTo)}` : '';
    let block;
    if (step === 'code') {
      block = `
<p>${P.signIn.codeSentHtml(`<strong>${esc(email)}</strong>`)}</p>
${alert}
<form class="connexion formulaire" method="post" action="/connexion/verifier">
  <input type="hidden" name="email" value="${esc(email)}">${returnField(returnTo)}
  <label for="code">${P.signIn.codeLabel}</label>
  <div class="ligne"><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus>
  <button type="submit" class="bouton">${P.signIn.signIn}</button></div>
</form>
<form class="autre" method="post" action="/connexion/code">
  <input type="hidden" name="email" value="${esc(email)}">${returnField(returnTo)}
  <button type="submit" class="lien">${P.signIn.resend}</button> · <a href="/connexion${q}">${P.signIn.changeAddress}</a>
</form>
<p class="petit">${P.signIn.nothingReceivedHtml(MAIL)}</p>`;
    } else {
      block = `
${/^\/(o|document)\//.test(returnTo || '') ? `<p>${P.signIn.documentRequires}</p>` : ''}
${alert}
<form class="connexion formulaire" method="post" action="/connexion/code">${returnField(returnTo)}
  <label for="email">${P.signIn.addressLabel}</label>
  <div class="ligne"><input id="email" name="email" type="email" autocomplete="email" value="${esc(email)}" required autofocus>
  <button type="submit" class="bouton">${P.signIn.receiveCode}</button></div>
</form>
${accountButtons(q, { google, microsoft })}`;
    }
    const content = `
<div class="refs"><div><span class="k">${P.common.clientArea}</span><h1>${P.signIn.title}</h1>
<p class="chapeau">${P.signIn.intro}</p></div></div>
${block}
<p class="petit">${P.signIn.note}</p>`;
    return page(P.signIn.pageTitle, `${toolbar({ trail: [{ libelle: P.signIn.title }] })}<div class="cadre seul"><main><article class="feuille">${content}</article>${siteFooter()}</main></div>`);
  }

  // A client's area: their documents, their status, the files. No measurement. Modeled on the tracking page (review of
  // 2026-10-19): the document title as a link to its page, the number and date below, then the signer and the readers; the
  // action spelled out.
  // roles: per quote (signer's page), { signataires: [{ nom, email }], lecteurs: [{ nom, email }] }; identite: { nom, email }.
  function renderClientArea(email, offers, { preview = false, identity = null, roles = {}, now = new Date() } = {}) {
    const you = (p) => `${esc(p.nom)}${p.email === email ? P.common.you : ''}`;
    const date = (x) => (x ? esc(DATE_DAY(x)) : '—');
    const rows = offers
      .map((l) => {
        const o = OFFERS[l.offre] || OFFERS.tout;
        const agreement = isAgreement(o);
        const pageToken = esc(l.jeton);
        const pdf = pdfOf(l) ? `/o/${l.jeton}/${agreement ? 'accord' : 'devis'}.pdf` : null;
        // Quote accepted outside the signature (2026-12-15): it wins over a refusal and over expiry, nothing left to sign.
        const acceptedOn = agreement ? null : l.acceptation_a || null;
        const expired = !acceptedOn && !l.statut && isExpired(o, now);
        const state = acceptedOn ? P.states.acceptedOn(date(acceptedOn))
          : l.statut === 'signe' ? P.states.signedOn(date(l.a)) : l.statut === 'refuse' ? P.states.declinedOn(date(l.a))
          : expired ? P.states.expiredOn(esc(o.valide)) : l.page_signataire && !l.cosigne ? P.states.awaitingSignature : P.states.toSign;
        const isSigned = l.statut === 'signe';
        const toSign = !acceptedOn && !isSigned && l.statut !== 'refuse' && !expired && (!l.page_signataire || Boolean(l.cosigne));
        const files = [
          toSign ? `<a href="/o/${pageToken}#signer">${P.toolbar.sign}</a>` : '',
          pdf && !isSigned ? `<a href="${esc(pdf)}" target="_blank" rel="noopener">${agreement ? P.files.agreementPdf : P.files.quotePdf}</a>` : '',
          isSigned ? `<a href="/espace/pdf/${pageToken}/1">${agreement ? P.files.signedAgreement : P.files.signedQuote}</a>` : '',
          isSigned && !agreement ? `<a href="/espace/pdf/${pageToken}/2">${P.files.signedAppendix}</a>` : '',
        ].filter(Boolean).join(' · ');
        const subtitle = agreement ? P.doc.documentOf(o.emis) : `${P.doc.quote(o.numero)}${o.emis ? ` · ${P.doc.issuedOn(o.emis)}` : ''}`;
        const r = roles[l.page_signataire || l.jeton];
        const theRoles = r ? `<span class="roles">${r.signataires.length > 1 ? P.labels.signers : P.labels.signer} ${r.signataires.length ? r.signataires.map(you).join(', ') : '—'}`
          + `${r.lecteurs.length ? `<br>${P.labels.readers} ${r.lecteurs.map(you).join(', ')}` : ''}</span>` : '';
        return `<tr>
<td><a href="/o/${pageToken}">${esc(displayTitle(o))}</a><br><span class="sous">${esc(subtitle)}</span>${theRoles}</td>
<td data-l="${P.clientArea.columns.amount}" class="num">${o.montant ? P.clientArea.exclVat(esc(o.montant)) : '—'}</td>
<td data-l="${P.clientArea.columns.status}">${state}</td>
<td data-l="${P.clientArea.columns.files}" class="documents">${files || '—'}</td>
</tr>`;
      })
      .join('');
    const content = `
<div class="refs"><div><span class="k">${P.common.clientArea}</span><h1>${P.common.yourDocuments}</h1></div></div>
${preview ? `<p class="source">${P.clientArea.previewOf(esc(email))} <a href="/suivi">${P.clientArea.backToTracking}</a></p>` : ''}
${offers.length ? `<div class="defile"><table class="suivi espace"><thead><tr><th>${P.clientArea.columns.document}</th><th class="num">${P.clientArea.columns.amount}</th><th>${P.clientArea.columns.status}</th><th>${P.clientArea.columns.files}</th></tr></thead>
<tbody>${rows}</tbody></table></div>` : `<p class="vide">${P.clientArea.noDocuments}</p>`}
<p class="petit">${P.clientArea.note}</p>
<p class="petit">${P.clientArea.contact} ${MAIL}</p>
${preview ? '' : `<p class="petit deconnexion"><a href="/deconnexion">${P.common.signOut}</a></p>`}`;
    const trail = preview ? [ISSUER_ROOT, { libelle: P.clientArea.areaOf(email) }] : [{ libelle: P.common.yourDocuments }];
    return page(P.common.clientArea, `${toolbar({ trail: trail, status: preview ? P.status.preview : null, identity: preview ? null : identity })}<div class="cadre seul"><main><article class="feuille large">${content}</article>${siteFooter()}</main></div>`);
  }

  // Error page, in the same layout.
  const simplePage = (title, html) =>
    page(title, `${toolbar({ trail: [{ libelle: title }] })}<div class="cadre seul"><main><article class="feuille">${html}</article>${siteFooter()}</main></div>`);

  return { renderOffer, renderWithdrawal, renderAcceptanceWithdrawal, renderPreview, renderMeasurements, renderTracking, renderHelp, renderSignIn, renderClientArea, simplePage };
}
