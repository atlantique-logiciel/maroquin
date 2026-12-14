// English texts of the reader's side, on behalf of the issuer: measurement banner, footer and page of the reading
// measurements, certificate, invitation of a colleague, emails. Same keys as src/locales/fr/texts.js.
// The emails speak the issuer's language (src/i18n.js): an issuer whose language is French never sends these.
// Address without a break after a number: "2 place", "44000 Nantes".
const tight = (address) => String(address).replace(/(\d) /g, '$1\u00a0');
// Client name on a single line: a two-word name does not break.
const nonBreaking = (name) => String(name).replace(/ /g, '\u00a0');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// 24-hour clock of a time from paris() (notifications.js): "9:05" → "09:05".
const clock = (q) => `${String(q.h).padStart(2, '0')}:${q.minute}`;

export default (id) => {
  const agreementBetween = (o, e) => `the ${e(o.titre.toLowerCase())} between ${nonBreaking(e(o.client.nom))} and ${id.short}`;
  const theQuote = (o, e) => `quote ${e(o.numero)}, “${e(o.titre)}”`;
  return {
    consent: {
      title: 'Reading statistics',
      body: [
        'With your consent, this page measures your reading: each opening, the time spent on each section, only while the tab is visible, and the links you open. The date of your consent is kept. Nothing else: no IP address, no browser, no tracking of the email that brought you here.',
        `${id.company} sees these statistics, and so do you, through the “View the statistics” link at the bottom of the page. They are deleted one year after your last visit, or as soon as you withdraw your consent.`,
        'Without consent, you can read the page and sign quotes just the same.',
      ],
      bodyAgreement: [
        'With your consent, this page measures your reading: each opening, the time spent on each section, only while the tab is visible, and the links you open. The date of your consent is kept. Nothing else: no IP address, no browser, no tracking of the email that brought you here.',
        `${id.company} sees these statistics, and so do you, through the “View the statistics” link at the bottom of the page. They are deleted one year after your last visit, or as soon as you withdraw your consent.`,
        'Without your consent, you can read and sign the page just the same.',
      ],
      accept: 'Allow statistics',
      refuse: 'Read without statistics',
    },
    footer: {
      controller:
        `Data controller: ${id.company} (${id.short}), ${tight(id.address)}. Legal basis: your consent. Statistics kept in the European Union for one year after the last visit. Contact: ${id.email}.`,
      see: 'View the statistics',
      accepted: 'Reading statistics allowed',
      preview: 'Issuer’s preview: your reading is not measured.',
      declined: 'Reading not measured',
      change: 'Change my mind',
      withdraw: 'Withdraw my consent',
      area: 'Client area',
      areaSuffix: ': your documents, their status and their signed versions.',
    },
    reading: {
      title: 'Reading statistics',
      introReader: `${id.company} sees the figures below about your reading, nothing else.`,
      empty: 'No statistics.',
      withdraw: 'Withdraw my consent and delete these statistics',
      erased: 'Statistics deleted.',
    },
    certificate: { holder: `${id.company}, ${id.city}`, fingerprint: id.certificate.fingerprint, from: id.certificate.from, until: id.certificate.until },
    invitation: {
      title: 'Share the document',
      intro: `The person receives an email from ${id.name} with the link to the document. They can read it but not sign it. Five readers at most.`,
      sent: (name) => `Document shared with ${name}.`,
      errors: {
        nom: 'Enter their name.',
        adresse: 'Invalid email address.',
        deja: 'This person already has access to the document.',
        limite: 'Five readers at most.',
        autre: 'The invitation is not possible at the moment. Try again later.',
      },
    },
    emails: {
      clientFooter: `Sent by ${id.name}. To answer them, reply to this email.`,
      codeNote: 'The page will ask you for a code, sent to this address.',
      quotation: (c) => `“${c}”`,
      buttonLine: (button, link) => `${button}: ${link}`,
      documentSubject: (o) => (o.type === 'accord' ? `${o.titre} — ${o.client.nom}` : `Quote ${o.numero} — ${o.titre}`),
      invitation: {
        subject: (hostName) => `${hostName} has shared a document with you`,
        title: 'Document shared with you',
        // The document last, as in French: the quote's title closes the sentence.
        intro: (hostName, o, e) => `${hostName} has shared with you ${o.type === 'accord' ? agreementBetween(o, e) : theQuote(o, e)}.`,
        button: 'Read the document',
      },
      sign: {
        subject: (o) => `${id.name} invites you to sign “${o.titre}”`,
        title: (o, e) => `${e(o.titre)} to sign`,
        intro: (o, e) => `${id.name} invites you to sign ${agreementBetween(o, e)}.`,
        button: 'Sign the document',
      },
      signedQuote: {
        subject: (o) => `Quote ${o.numero} signed`,
        title: (o, e) => `Quote ${e(o.numero)} signed`,
        intro: (o, e) => `Quote ${e(o.numero)}, “${e(o.titre)}”, has been signed. Thank you.`,
        button: 'Download the signed quote',
      },
      reminder: {
        subject: (o) => `Reminder: quote ${o.numero} awaiting signature — ${o.titre}`,
        title: (o, e) => `Quote ${e(o.numero)} — ${e(o.titre)}`,
        intro: (validUntil) => `This document is valid until ${validUntil}.`,
        button: 'Read the document',
      },
      code: {
        subject: (c) => `${c} is your sign-in code`,
        text: (c, url) => [
          `Your sign-in code for the client area of ${id.company}:`,
          '',
          c,
          '',
          'It is valid for 10 minutes and can be used only once.',
          'If you did not ask for it, ignore this message: without this code, nobody can open your client area.',
          '',
          id.company,
          url ? `Client area: ${url}` : '',
        ].join('\n'),
        html: (c, url) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="format-detection" content="telephone=no, date=no, address=no, email=no"><title>Sign-in code</title></head>
<body>
<p>Your sign-in code for the client area of ${id.company}:</p>
<p>${c}</p>
<p>It is valid for 10 minutes and can be used only once.<br>
If you did not ask for it, ignore this message: without this code, nobody can open your client area.</p>
<p>${id.company}${url ? `<br><a href="${url}">Client area</a>` : ''}</p>
</body></html>`,
      },
      notification: {
        text: {
          attente: (signer, url) => [`Your signature is missing from the agreement. ${signer} cannot sign until you do.`, `Sign: ${url}`].join('\n'),
          rappel: (since, url) => [`Reminder: your signature has been missing from the agreement since ${since}.`, `Sign: ${url}`].join('\n'),
          signe: (who, q, url) => [`Signed by ${who} on ${q.date} at ${clock(q)}.`, `Sealed PDF: ${url}`].join('\n'),
          refuse: (who, q, reason, url) => [`Declined by ${who} on ${q.date} at ${clock(q)}.`, ...(reason ? [`Reason: ${reason}`] : []), `Tracking: ${url}`].join('\n'),
          invite: (hostName, name, email, url) => [`${hostName} has invited ${name} (${email}) to read the document.`, `Tracking: ${url}`].join('\n'),
          visite: (name, q, url) => [`First visit by ${name} on ${q.date} at ${clock(q)}.`, `Statistics: ${url}`].join('\n'),
          orphelin: (status, q, envelope, url) => [`${status === 'refuse' ? 'Declined' : 'Signed'} in the signing service on ${q.date} at ${clock(q)}, but no Maroquin page carries this link.`,
            `Envelope: ${envelope}`, `Tracking: ${url}`].join('\n'),
        },
        html: {
          attente: (signer) => ({ title: 'Your signature is missing', rest: `${signer} cannot sign until you do.`, button: 'Sign' }),
          rappel: (signer, since) => ({ title: 'Your signature is still missing', rest: `Since ${since}. ${signer} cannot sign until you do.`, button: 'Sign' }),
          signe: (who, q) => ({ title: `Signed by ${who}`, rest: `Signed on ${q.date} at ${clock(q)}. The document is complete.`, button: 'View tracking' }),
          refuse: (who, q) => ({ title: `Declined by ${who}`, rest: `Declined on ${q.date} at ${clock(q)}.`, button: 'View tracking' }),
          invite: (hostName, name, email) => ({ title: 'Reader invited', rest: `${hostName} has invited ${name} (${email}) to read the document.`, button: 'View tracking' }),
          visite: (name, q) => ({ title: `First visit by ${name}`, rest: `On ${q.date} at ${clock(q)}.`, button: 'View tracking' }),
          orphelin: (status, q, envelope) => ({ title: `${status === 'refuse' ? 'Refusal' : 'Signature'} without a page`,
            rest: `${status === 'refuse' ? 'Declined' : 'Signed'} in the signing service on ${q.date} at ${clock(q)}, but no Maroquin page carries this link. Envelope: ${envelope}.`, button: 'View tracking' }),
        },
        theDocument: (o, esc) => (o.type === 'accord' ? `${esc(o.titre)}, ${esc(o.client.nom)}.` : `Quote ${esc(o.numero)}, “${esc(o.titre)}”.`),
        footer: 'Document tracking',
      },
    },
    // "28/10/2026" → "28 October", the year only if it is not the current year.
    longDate: (ddmmyyyy, now = new Date()) => {
      const [d, m, y] = String(ddmmyyyy).split('/').map(Number);
      const year = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric' }).format(now);
      return `${d} ${MONTHS[m - 1]}${String(y) === year ? '' : ` ${y}`}`;
    },
  };
};
