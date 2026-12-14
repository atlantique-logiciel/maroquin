// Emails, assembled from the texts of the issuer's language (src/locales/<language>/texts.js, emails): plain text
// "Button: link"; HTML through the template. In HTML, values from the database or from a form arrive escaped by the
// caller; the document's title and client are escaped here (e), and left raw in the text.
import { template } from './template.js';
import { esc } from './escape.js';

const raw = (x) => x;

// T: the issuer's locale (issuerLocale, src/i18n.js). origin: the app's address, for the link to the tracking page at the
// foot of the issuer's notifications.
export function emails(T, origin = '') {
  const M = T.texts.emails;
  const asText = ({ intro, citation, button, link, note }) =>
    [intro, '', ...(citation ? [M.quotation(citation), ''] : []), M.buttonLine(button, link), ...(note ? [note] : [])].join('\n');
  // An email to the client: its fields, raw for the text, escaped for the HTML.
  const forClient = (fields) => ({
    text: (...a) => asText(fields(raw, ...a)),
    html: (...a) => template({ ...fields(esc, ...a), footer: M.clientFooter, lang: T.lang }),
  });
  const note = (isProtected) => (isProtected ? M.codeNote : null);

  // Notifications to the issuer: a short title, the document, the date, a button.
  const footer = `<a href="${origin}/suivi" style="color:#5a6272">${M.notification.footer}</a>`;
  const N = M.notification.html;
  const notification = (o, { title, rest, button }, link, citation = null) =>
    template({ title, intro: `${M.notification.theDocument(o, esc)}<br>${rest}`, citation, button, link, footer, lang: T.lang });

  return {
    documentSubject: M.documentSubject,
    // Reader invited by the signer (inviter, worker.js). Host (hostName): the signer's name, escaped for the HTML.
    invitation: {
      subject: M.invitation.subject,
      ...forClient((e, hostName, o, url, isProtected = false) => ({
        title: M.invitation.title, intro: M.invitation.intro(hostName, o, e), button: M.invitation.button, link: url, note: note(isProtected),
      })),
    },
    // Agreement signed by the issuer: the signer is invited to sign (the ouvert notification, the "Prévenir" (Notify)
    // button of the tracking page). Message: the issuer's note, optional, escaped for the HTML.
    sign: {
      subject: M.sign.subject,
      ...forClient((e, o, url, isProtected = false, message = null) => ({
        title: M.sign.title(o, e), intro: M.sign.intro(o, e), citation: message || null, button: M.sign.button, link: url, note: note(isProtected),
      })),
    },
    // Quote signed by the client: confirmation, link to their page, where the sealed PDF can be downloaded.
    signedQuote: {
      subject: M.signedQuote.subject,
      ...forClient((e, o, url, isProtected = false) => ({
        title: M.signedQuote.title(o, e), intro: M.signedQuote.intro(o, e), button: M.signedQuote.button, link: url, note: note(isProtected),
      })),
    },
    // Reminder for a quote awaiting its signature, through the "Relancer" (Send a reminder) button of the tracking page
    // (2026-10-19). Neutral tone since 2026-11-27. Message: the issuer's note, optional, escaped for the HTML.
    reminder: {
      subject: M.reminder.subject,
      ...forClient((e, o, url, isProtected = false, message = null) => ({
        title: M.reminder.title(o, e), intro: M.reminder.intro(T.texts.longDate(o.valide)), citation: message || null,
        button: M.reminder.button, link: url, note: note(isProtected),
      })),
    },
    // Sign-in code for the client area (code.js): plain text and bare HTML, without the template.
    code: M.code,
    notification: {
      text: M.notification.text,
      html: {
        attente: (o, signer, url) => notification(o, N.attente(signer), url),
        rappel: (o, signer, since, url) => notification(o, N.rappel(signer, since), url),
        signe: (o, who, q, url) => notification(o, N.signe(who, q), url),
        refuse: (o, who, q, reason, url) => notification(o, N.refuse(who, q), url, reason || null),
        invite: (o, hostName, name, email, url) => notification(o, N.invite(hostName, name, email), url),
        visite: (o, name, q, url) => notification(o, N.visite(name, q), url),
        // No page, hence no Maroquin document: the envelope title, escaped by the caller, stands in for it.
        orphelin: (title, status, q, envelope, url) => {
          const p = N.orphelin(status, q, envelope);
          return template({ title: p.title, intro: `${title}.<br>${p.rest}`, button: p.button, link: url, footer, lang: T.lang });
        },
      },
    },
  };
}
