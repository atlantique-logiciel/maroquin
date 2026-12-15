// Texts of the pages (src/views.js), in British English: one function of the issuer's identity (src/i18n.js, identity).
// Plain text, except the keys ending in Html, which carry markup or receive it and are inserted as they are. The
// parameters of a plain function may arrive escaped, as views.js decides: a text never escapes anything itself.
// No ' " & < > in a text: ’ and “ ” only, since some texts are inserted into the page as they are.
const N = ' ';

// "https://example.org/" → "example.org", the text of the link to the issuer's site.
const host = (url) => { try { return new URL(url).host; } catch { return ''; } };
// A number stays with the word that follows it: "1 rue de la Paix, 75002 Paris".
const keep = (s) => s.replace(/(\d) /g, `$1${N}`);

// Dates and times in Paris time, dd/mm/yyyy and 24-hour clock: "Monday 28 September at 09:05".
const LONG = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const NUMERIC = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const parts = (format, d) => Object.fromEntries(format.formatToParts(new Date(d)).map((p) => [p.type, p.value]));

export default (id) => ({
  dates: {
    // "Monday 28 September at 09:05"
    long: (d) => { const p = parts(LONG, d); return `${p.weekday} ${p.day} ${p.month} at ${p.hour}:${p.minute}`; },
    // "28/09 at 09:05"
    short: (d) => { const p = parts(NUMERIC, d); return `${p.day}/${p.month} at ${p.hour}:${p.minute}`; },
    // "28/09/2026 at 20:50"
    dateTime: (d) => { const p = parts(NUMERIC, d); return `${p.day}/${p.month}/${p.year} at ${p.hour}:${p.minute}`; },
    // "09:05"
    time: (d) => { const p = parts(NUMERIC, d); return `${p.hour}:${p.minute}`; },
    seconds: (s) => `${s}${N}s`,
    minutes: (m, s) => `${m}${N}min${N}${s}${N}s`,
  },

  // The issuer, from the configuration: the logo, its site, the header of a quote, the legal line.
  brand: {
    glyph: id.glyph,
    word: id.short,
    site: id.site,
    siteName: host(id.site),
    siteLabel: `${id.company}, website`,
    legalNotice: id.legalNotice,
  },
  issuer: {
    name: id.name,
    email: id.email,
    company: id.company,
    address: keep(id.address),
    // The legal line in English, else the French one: a legal notice never disappears.
    legal: id.en.legal || id.fr.legal,
  },

  common: {
    or: 'or',
    close: 'Close',
    cancel: 'Cancel',
    signOut: 'Sign out',
    name: 'Name',
    email: 'Email address',
    details: 'details',
    you: ' (you)',
    tracking: 'Tracking',
    clientArea: 'Client area',
    yourDocuments: 'Your documents',
    signature: 'Signature',
    seePreview: 'View the preview',
    legalNotice: 'Legal notice',
  },
  toolbar: {
    breadcrumb: 'Breadcrumb',
    sign: 'Sign',
  },
  // Status in the toolbar: one label, or a long one and a short one for a phone.
  status: {
    accepted: 'Accepted',
    signed: 'Signed',
    declined: 'Declined',
    expired: 'Expired',
    preview: ['Issuer’s preview', 'Preview'],
    awaiting: ['Awaiting signature', 'Pending'],
    toSign: ['Awaiting signature', 'To sign'],
  },
  files: {
    quotePdf: 'Quote PDF',
    agreementPdf: 'Agreement PDF',
    pdf: 'PDF',
    signedPdf: 'Signed PDF',
    signedQuote: 'Signed quote',
    signedAgreement: 'Signed agreement',
    signedAppendix: 'Signed appendix',
  },
  doc: {
    quote: (number) => `Quote ${number}`,
    quoteNo: (number) => `Quote no.${N}${number}`,
    // Document name in the breadcrumb and the titles.
    quoteName: (number, title) => `Quote ${number} — ${title}`,
    documentOf: (date) => `Document dated ${date}`,
    issuedOn: (date) => `issued on ${date}`,
    version: (version, date) => `Version ${version} dated ${date}`,
    versionReplacing: (version, date, previous) => `Version ${version} dated ${date}, replacing the one dated ${previous}`,
  },
  // Sections of the Worker, after those of the document.
  sections: {
    files: 'Attachments',
    signatures: 'Signatures',
    approval: 'Acceptance',
  },
  // Roles, with a colon in a header; alone in a line.
  labels: {
    signers: 'Signers:',
    signer: 'Signer:',
    readers: 'Readers:',
  },
  roles: {
    signer: 'signer',
    coSigner: 'co-signer',
    reader: 'reader',
  },
  // Lowercase states, in a table cell.
  states: {
    toSignByYou: 'to be signed by you',
    toSign: 'to sign',
    awaitingSignature: 'awaiting signature',
    awaitingSigner: 'awaiting the signer',
    openedNotSigned: 'opened, not signed',
    notOpened: 'not opened yet',
    acceptedOn: (date) => `accepted on ${date}`,
    signedOn: (date) => `signed on ${date}`,
    declinedOn: (date) => `declined on ${date}`,
    expiredOn: (date) => `expired on ${date}`,
    withdrawnOn: (date) => `removed on ${date}`,
  },

  // Page of a document.
  offer: {
    contents: 'Contents',
    open: 'Open',
    sealedPdf: 'Sealed PDF, in your client area',
    pdfPages: (n) => `PDF, ${n}${N}page${n === 1 ? '' : 's'}`,
    signedQuote: (number) => `Signed quote ${number}`,
    appendix: (title) => `Appendix: ${title}`,
    signedAppendix: (title) => `Signed appendix: ${title}`,
    replacedHtml: (link) => `${link}, replaced`,
    from: 'From',
    to: 'For',
    fromIssuer: `From ${id.company}, ${id.city}`,
    forIssuer: `For ${id.short}`,
    // The client's name: its French form "pour" carries an article ("le Groupe X").
    forClient: ({ nom }) => `For ${nom}`,
    oneSignature: 'One signature is enough.',
    // Validity under the amount; the prefixes "… on" are also read by public/ecrin.js, which adds the date.
    quoteSignedOn: 'Quote signed on',
    quoteDeclinedOn: 'Quote declined on',
    agreementSignedOn: 'Agreement signed on',
    agreementDeclinedOn: 'Agreement declined on',
    issuerSignedOn: `Signed by ${id.short} on`,
    quoteExpired: (date) => `Quote expired on ${date}.`,
    quoteValidUntil: (date) => `Quote valid until ${date}.`,
    toSignByBoth: 'To be signed online by both parties.',
    // Quote accepted outside the signature (2026-12-15), in the same place; never read by public/ecrin.js.
    quoteAcceptedOn: 'Quote accepted on',
    amountHtml: (amount, ttc) => `<strong>${amount}${N}excl.${N}VAT</strong>, i.e. ${ttc}${N}incl.${N}VAT.`,
    // Signature boxes.
    issuerSignature: (date) => `${id.name}, ${date}`,
    issuerSignatureAlt: `Signature of ${id.name}`,
    signHere: 'Sign here',
    decline: 'Decline to sign',
    signedOnline: (date, by) => `Signed online on ${date}${by ? ` by ${by}` : ''}.`,
    declinedOnline: (date) => `Declined online on ${date}.`,
    // Acceptance noted by the issuer: its date only, the origin stays in the tracking page.
    acceptedNoted: (date) => `Accepted on ${date}.`,
    expiredClosed: (date) => `Quote expired on ${date}: signing closed.`,
    awaitingTheirSignature: 'Awaiting their signature.',
    reservedForRecipient: 'Signing is reserved for the recipient.',
    opensAfterIssuer: `Signing opens once ${id.short} has signed.`,
    linkToCome: 'Signing link to come.',
    signingUnavailable: 'Signing is unavailable at the moment. Reload the page.',
    madeAt: (place) => `Done at ${place}, by electronic signature of both parties.`,
    // Notes under the signature boxes.
    resumeHtml: (link) => `To resume the discussion, write to ${link}.`,
    newQuoteHtml: (link) => `For a new quote, write to ${link}.`,
    readOnly: (names, agreement) => `This page is addressed to you for reading. Signing is up to ${names}. The signed ${agreement ? 'agreement' : 'quote'}, with its certificate and audit log, can then be downloaded from this page or your client area, after signing in.`,
    oneOf: (choices) => `One signature is enough: ${choices}. `,
    theirs: (name) => `that of ${name}`,
    yours: 'yours',
    signing: (agreement) => `Signing is done online, with no account to create${agreement ? `, after ${id.short} has signed` : ''}. When you sign, a one-time code is sent to you by email. The signed ${agreement ? 'agreement' : 'quote'}, with its certificate and audit log, can then be downloaded from this page or your client area, after signing in. The signing platform keeps its own log, IP address and browser included: ${agreement ? 'it serves as proof of the signature, independently of the reading statistics.' : 'it serves as proof of the signature and does not depend on the consent given on this page.'}`,
    readingHelp: (agreement) => `Help with reading the signed ${agreement ? 'agreement' : 'quote'} in Adobe Acrobat`,
  },
  // Invitation of a colleague by the signer.
  invite: {
    placeholder: 'firstname.lastname',
    invite: 'Invite',
  },
  // Signing panel: Documenso's page in a frame.
  panel: {
    agreement: (title) => `Signing “${title}”`,
    quote: (number) => `Signing quote no.${N}${number}`,
    agreementFrame: 'Signing the agreement',
    quoteFrame: 'Signing the quote',
  },

  // Reading statistics: the reader's page and the tracking detail page.
  measurements: {
    clicks: {
      signingOpened: 'Signing opened',
      pdfDownloaded: 'PDF downloaded',
      appendixOpened: 'Appendix opened',
      signingDone: 'Signing completed in the panel',
      refusalOpened: 'Refusal opened',
      refusalDone: 'Refusal completed in the panel',
    },
    linkOpened: (link) => `Link opened: ${link}`,
    loads: (n, time) => `${n}${N}loads until ${time}`,
    // "Ouverture": the word of the consent banner ("each opening"); "visit" is kept for "visite".
    opens: 'Openings',
    readingTime: 'Reading time',
    lastOpened: 'Last opened',
    consentGiven: (date) => `Consent given on ${date}.`,
    timePerSection: 'Time per section',
    number: 'No.',
    date: 'Date',
    reading: 'Reading',
    actions: 'Actions',
    action: 'Action',
    backToAgreement: 'Back to the agreement',
    backToQuote: 'Back to the quote',
    allDocuments: 'All documents',
    viewPage: 'View the page',
    title: (doc) => `Tracking — ${doc}`,
    // Signature status on the detail page.
    signedOn: (date) => `Signed on ${date}.`,
    declinedOn: (date, reason) => `Declined on ${date}${reason ? '.' : ', no reason given.'}`,
    expiredOn: (date) => `Expired on ${date}, unsigned.`,
    awaitingSigner: 'Awaiting the signer.',
    openedNotSigned: 'Opened, not signed yet.',
    notOpened: 'Not opened yet.',
    reason: (reason) => `Reason: ${reason}`,
  },
  // Tracking detail page: settings, co-signers, readers.
  details: {
    settings: 'Settings',
    accessSignIn: 'Access: sign-in required',
    accessLink: 'Access: by the link alone',
    openByLink: 'Open by the link alone',
    requireSignIn: 'Require sign-in',
    invitationsAllowed: 'Invitations by the signer: allowed',
    invitationsClosed: 'Invitations by the signer: closed',
    closeInvitations: 'Close invitations',
    allowInvitations: 'Allow invitations',
    accessNote: 'Access applies to the whole document: the signer and their readers. Sign-in required: a code by email, Google or Microsoft, with the page’s email address.',
    coSigner: 'Co-signer',
    coSignerHtml: (person, signer) => `${person} can sign ${signer}’s document. The first signature counts for both.`,
    reader: 'Reader',
    readerHtml: (person, signer, origin) => `${person}, with read-only access to ${signer}’s document${origin}.`,
    invitedBy: (name, date) => `, invited by ${name} on ${date}`,
    withdrawnOn: (date) => `Removed on ${date}: their link no longer leads anywhere.`,
    restore: 'Restore this reader',
    withdraw: 'Remove this reader',
    invitedOn: (date) => `invited on ${date}`,
    addedOn: (date) => `added on ${date}`,
    addReader: 'Add a reader',
    noEmail: 'No email is sent: the link to give them appears here once added.',
    coSigners: 'Co-signers',
    firstSignature: 'The first signature counts for the document.',
    readers: 'Readers',
    noReaders: 'No readers.',
  },
  // Confirmation of a reader's withdrawal.
  withdrawal: {
    title: (name) => `Remove ${name}`,
    effect: 'Their link will no longer lead anywhere and their sessions will be closed. Their statistics remain in tracking. The reader can be restored from their detail page.',
    crumb: 'Removal',
  },
  // Acceptance of a quote received outside the tool, noted by the issuer on the tracking detail page, and its withdrawal.
  acceptance: {
    title: 'Acceptance',
    note: 'Record the acceptance',
    date: 'Date of acceptance',
    origin: 'Origin',
    // First option of the select, without a value: "required" asks for a choice, none is made by default.
    chooseOrigin: 'Choose the origin',
    // By the code kept in the database (src/acceptance.js, ORIGINS).
    origins: {
      reunion: 'meeting',
      email: 'email',
      bon_de_commande: 'purchase order',
      autre: 'other',
    },
    version: 'Version',
    versionOf: (n, date) => `version ${n} dated ${date}`,
    noteLabel: 'Note',
    noteOptional: 'optional, for example an order number',
    effect: 'The client’s page will show “Quote accepted”, with no email to anyone. Reminders stop.',
    notedOn: (date, origin) => `Accepted on ${date}, recorded by you: ${origin}.`,
    withdraw: 'Remove the recorded acceptance',
    withdrawEffect: 'The client’s page goes back to its state before the acceptance: pending, expired or declined.',
    // Causes of a refusal, after ?erreur=acceptation-<cause> (worker.js, noteAcceptance).
    errors: {
      date: 'Date of acceptance unreadable, in the future, or before the quote was first issued.',
      origine: 'Unknown origin.',
      etat: 'Acceptance not possible on this page: already signed or accepted, or not the signer’s page of a quote.',
    },
  },
  // Reminders of a quote, invitation to sign an agreement, and the preview of their email.
  reminders: {
    title: 'Reminders',
    remind: (name) => `Remind ${name}`,
    sentOn: (date) => `Reminder sent on ${date}.`,
    dropped: (date) => `Reminder of ${date} dropped: no longer needed.`,
    failed: (date) => `Reminder of ${date} failed.`,
    scheduled: (date) => `Reminder scheduled for ${date}.`,
    nextOn: (date) => `Next reminder possible on ${date}.`,
    note: `Reminder email to the signer, on behalf of ${id.name}. At most one reminder per week, at 08:30 if sent at night.`,
  },
  notify: {
    title: (name) => `Notify ${name}`,
    notifiedOn: (date) => `Notified on ${date}.`,
    note: `Email invitation to sign, on behalf of ${id.name}. At most one email per day.`,
  },
  message: {
    label: 'Message',
    optional: 'Optional',
  },
  preview: {
    kicker: (name) => `Tracking · ${name}`,
    title: 'Email preview',
    recipient: 'Recipient',
    subject: 'Subject',
    schedule: 'Schedule',
    send: 'Send',
    edit: 'Edit',
  },

  // The issuer's tracking page.
  tracking: {
    title: 'Document tracking',
    kicker: 'Issuer’s back office',
    intro: 'Reading, signature and client area of each recipient. Recipients never have access to this page.',
    // Filter chips, by signature status.
    states: {
      toSign: 'To be signed by you',
      pending: 'Pending',
      signed: 'Signed',
      accepted: 'Accepted',
      declined: 'Declined',
      expired: 'Expired',
    },
    columns: {
      document: 'Document',
      created: 'Created on',
      recipient: 'Recipient',
      measurement: 'Statistics',
      view: 'View',
    },
    signedOn: (date) => `Signed on ${date}`,
    acceptedOn: (date) => `Accepted on ${date}`,
    declinedOn: (date) => `Declined on ${date}`,
    declined: 'declined',
    expiredOn: (date) => `Expired on ${date}`,
    expired: 'expired',
    measurementOn: (date) => `Statistics allowed on ${date}`,
    measurementFigures: (date) => `Statistics allowed on ${date}, view the figures`,
    consentGivenOn: 'Consent given on',
    seeDetails: 'View the details',
    invitedBy: (name) => `invited by ${name}`,
    signInRequired: 'sign-in required',
    clientArea: 'client area',
    documents: (n) => `${n}${N}document${n === 1 ? '' : 's'}`,
    filter: 'Filter: document, client, person',
    filterLabel: 'Filter the documents',
    shortcut: 'Shortcut: /',
    clients: 'Clients',
    readers: 'Readers',
    noMatch: 'No document matches.',
    showAll: 'Show all',
    noConsent: 'Without the reader’s consent, nothing is recorded: neither the opening nor the refusal. An empty row may therefore be a page read without consent.',
    ownVisits: 'Your own visits, while signed in to this tracking page, are never counted. “Client area” shows the recipient’s area as they see it.',
  },

  // Help for reading a signed document.
  help: {
    kicker: 'Help',
    title: 'Electronic signature of documents',
    subtitle: 'Reading a signed document in Adobe Acrobat',
    pageTitle: 'Help — electronic signature of documents',
    messageTitle: 'Acrobat’s message',
    message: [
      'When a signed document is opened, Adobe Acrobat and Microsoft Edge may report that a signature has a problem, or that its validity is unknown.',
      'The Chrome browser and the previews in Gmail or Drive show nothing of the kind.',
    ],
    meaningTitle: 'Meaning',
    meaning: [
      'The document has not been modified since it was signed: Acrobat checks this and says so in its signatures panel.',
      `The certificate that seals the document is issued by ${id.company} itself, not by an authority on Adobe’s trust list. Acrobat therefore cannot guarantee its origin.`,
      `The signature remains valid: an electronic signature cannot be denied legal effect solely on the grounds that it is not qualified. This is set out in Article${N}25 of the eIDAS Regulation and in Articles${N}1366 and 1367 of the French Civil Code.`,
      'Proof of the signature is in the audit log attached to the PDF: date and time, IP address, one-time code sent by email, timestamp by DigiCert.',
    ],
    certificateTitle: 'Checking the certificate',
    certificateIntro: 'In Acrobat’s signatures panel, the signature properties give access to the signer’s certificate. Its “Details” tab shows the SHA-256 fingerprint.',
    holder: 'Holder',
    fingerprint: 'SHA-256 fingerprint',
    validity: 'Validity',
    validFromTo: (from, until) => `from ${from} to ${until}`,
    certificateCheck: `If the fingerprint matches, the document was indeed sealed by ${id.short}. The same screen lets you add this certificate to the trusted certificates: Acrobat then shows the signature as valid on this computer.`,
    contactTitle: 'Contact',
  },

  // Sign-in: a code by email, or a Google or Microsoft account.
  signIn: {
    title: 'Sign in',
    pageTitle: 'Sign in — client area',
    intro: `Your documents from ${id.company}, their status and their signed versions.`,
    note: `The code is valid for 10${N}minutes and can be used only once. The session lasts 30${N}days on this browser. Nothing is measured in the client area.`,
    documentRequires: 'This document requires sign-in. Enter the address it was sent to: a code will reach you there.',
    addressLabel: 'Email address the document was sent to',
    receiveCode: 'Receive a code',
    codeSentHtml: (email) => `If a document was addressed to ${email}, a sign-in code has just been sent there. It is valid for 10${N}minutes.`,
    codeLabel: 'Code received by email',
    signIn: 'Sign in',
    resend: 'Send a new code',
    changeAddress: 'Change address',
    nothingReceivedHtml: (link) => `Nothing received? Check your spam folder, and the exact address the document was sent to. Otherwise, write to ${link}.`,
    withGoogle: 'Sign in with Google',
    withMicrosoft: 'Sign in with Microsoft',
    sameAddress: (accounts) => `With the ${accounts} account of this same address.`,
    errors: {
      address: 'Invalid email address.',
      code: 'Incorrect, expired or already used code: check it, or request a new one.',
      google: 'Sign-in refused: no document is addressed to this Google account.',
      microsoft: 'Sign-in refused: no document is addressed to this Microsoft account.',
      origin: 'Form refused: reload the page.',
    },
  },

  // A client's area.
  clientArea: {
    columns: {
      document: 'Document',
      amount: 'Amount',
      status: 'Status',
      files: 'Files',
    },
    exclVat: (amount) => `${amount} excl.${N}VAT`,
    previewOf: (email) => `Issuer’s preview: the client area of ${email}, as they see it.`,
    backToTracking: 'Back to tracking',
    areaOf: (email) => `Client area of ${email}`,
    noDocuments: 'No documents for this address.',
    note: 'Nothing is measured in this area. On the page of a document, reading statistics remain subject to your consent.',
    contact: 'Contact:',
  },
});
