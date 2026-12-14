// English texts of the Worker's own pages: errors and refusals, the lines of the tracking detail page. Same keys as
// src/locales/fr/server.js. A key ending in Html holds markup, inserted as is; the others are plain text.
export default (id) => ({
  // Error and refusal pages (simplePage): a title, then one line.
  notFound: {
    title: 'Not found',
    textHtml: 'This page does not exist. <a href="/espace">Your documents</a>',
  },
  unavailable: {
    title: 'Unavailable',
    page: 'This page is temporarily unavailable. Try again in a few minutes.',
    signedPdf: 'The signed document is temporarily unavailable. Try again in a few minutes.',
    email: 'Email sending is not configured.',
  },
  restricted: {
    title: 'Restricted access',
    issuer: 'This page is reserved for the issuer.',
    trackingHtml: 'Document tracking is reserved for the issuer. <a href="/espace">Your client area</a>.',
    notInArea: 'This document is not in your client area.',
    otherAddressHtml: 'This document is addressed to another address. <a href="/deconnexion">Sign out</a>',
    notAddressedHtml: 'This document is not addressed to you. <a href="/espace">Your documents</a>',
    origin: 'Origin refused.',
  },
  unsubscribe: {
    title: 'Unsubscribe',
    text: 'No regular mailings: an email is only sent for a document addressed to you, whether a sign-in code, an invitation or a signature. Nothing to turn off.',
  },
  // Sign-in page: the code cannot be sent (no session secret or no email sending).
  signIn: {
    codeNotConfigured: 'Sign-in by code is not configured yet.',
  },
  // Tracking detail page: quote settings, reminder, invitation to sign, reader added by the issuer.
  setting: {
    title: 'Unknown setting',
    unknown: 'Unknown setting.',
  },
  reminder: {
    nothingTitle: 'No reminder to send',
    nothing: 'This quote is not awaiting a signature.',
    // date: dd/mm/yyyy, Paris time.
    already: (date) => `A reminder was sent less than a week ago: the next one is possible on ${date}.`,
    scheduled: (date) => `Sending scheduled for ${date} at 08:30: nothing goes out to a client between 21:00 and 08:00.`,
  },
  notify: {
    nothingTitle: 'Nothing to send',
    nothing: 'This page is not awaiting a signature.',
    already: 'Already notified today: at most one email per day.',
  },
  sendFailed: 'Sending is not possible at the moment. Try again later.',
  // name and link arrive escaped.
  readerAddedHtml: (name, link) => `Reader added: ${name}. No email was sent. The link to give them: <a href="${link}">${link}</a>`,
});
