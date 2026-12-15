// Texts of the pages (src/views.js), in French: one function of the issuer's identity (src/i18n.js, identity).
// Plain text, except the keys ending in Html, which carry markup or receive it and are inserted as they are. The
// parameters of a plain function may arrive escaped, as views.js decides: a text never escapes anything itself.
const F = ' ', N = ' ';

// "la société" → "La société", at the start of a sentence.
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// "de" before a name: "le X" → "du X", "les X" → "des X", a vowel or a mute h without article → "d’X", else "de X".
const de = (s) => (/^le /i.test(s) ? `du ${s.slice(3)}` : /^les /i.test(s) ? `des ${s.slice(4)}`
  : /^[aeiouyhàâäéèêëîïôöùûüœæ]/i.test(s) ? `d’${s}` : `de ${s}`);
// "https://example.org/" → "example.org", the text of the link to the issuer's site.
const host = (url) => { try { return new URL(url).host; } catch { return ''; } };
// A number stays with the word that follows it: "1 rue de la Paix, 75002 Paris".
const keep = (s) => s.replace(/(\d) /g, `$1${N}`);

// Dates and times in Paris time. Intl renders "12:17", French usage wants "12 h 17".
const LONG = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const SHORT = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const DAY_TIME = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const TIME = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit' });
const hours = (s) => s.replace(/(\d{2}):(\d{2})/, (_, h, mi) => `${Number(h)}${N}h${N}${mi}`);

export default (id) => ({
  dates: {
    // "lundi 28 septembre à 12 h 17"
    long: (d) => hours(LONG.format(new Date(d))),
    // "28/09 à 12 h 17"
    short: (d) => hours(SHORT.format(new Date(d))).replace(' ', ' à '),
    // "28/09/2026 à 20 h 50", like the status set by the script after signing
    dateTime: (d) => hours(DAY_TIME.format(new Date(d))).replace(' ', ' à '),
    // "9 h 05"
    time: (d) => TIME.format(new Date(d)).replace(/(\d{1,2}):(\d{2})/, `$1${N}h${N}$2`),
    seconds: (s) => `${s}${N}s`,
    minutes: (m, s) => `${m}${N}min${N}${s}`,
  },

  // The issuer, from the configuration: the logo, its site, the header of a quote, the legal line.
  brand: {
    glyph: id.glyph,
    word: id.short,
    site: id.site,
    siteName: host(id.site),
    siteLabel: `${id.company}, site`,
    legalNotice: id.legalNotice,
  },
  issuer: {
    name: id.name,
    email: id.email,
    company: id.company,
    address: keep(id.address),
    legal: id.fr.legal,
  },

  common: {
    or: 'ou',
    close: 'Fermer',
    cancel: 'Annuler',
    signOut: 'Se déconnecter',
    name: 'Nom',
    email: 'Adresse e-mail',
    details: 'détail',
    you: ' (vous)',
    tracking: 'Suivi',
    clientArea: 'Espace client',
    yourDocuments: 'Vos documents',
    signature: 'Signature',
    seePreview: 'Voir l’aperçu',
    legalNotice: 'Mentions légales',
  },
  toolbar: {
    breadcrumb: 'Fil d’Ariane',
    sign: 'Signer',
  },
  // Status in the toolbar: one label, or a long one and a short one for a phone.
  status: {
    accepted: 'Accepté',
    signed: 'Signé',
    declined: 'Refusé',
    expired: 'Échu',
    preview: ['Aperçu de l’émetteur', 'Aperçu'],
    awaiting: ['En attente de signature', 'En attente'],
    toSign: ['En attente de signature', 'À signer'],
  },
  files: {
    quotePdf: 'Devis PDF',
    agreementPdf: 'Accord PDF',
    pdf: 'PDF',
    signedPdf: 'PDF signé',
    signedQuote: 'Devis signé',
    signedAgreement: 'Accord signé',
    signedAppendix: 'Annexe signée',
  },
  doc: {
    quote: (number) => `Devis ${number}`,
    quoteNo: (number) => `Devis n°${N}${number}`,
    // Document name in the breadcrumb and the titles.
    quoteName: (number, title) => `Devis ${number} — ${title}`,
    documentOf: (date) => `Document du ${date}`,
    issuedOn: (date) => `émis le ${date}`,
    version: (version, date) => `Version ${version} du ${date}`,
    versionReplacing: (version, date, previous) => `Version ${version} du ${date}, qui remplace celle du ${previous}`,
  },
  // Sections of the Worker, after those of the document.
  sections: {
    files: 'Pièces jointes',
    signatures: 'Signatures',
    approval: 'Bon pour accord',
  },
  // Roles, with a colon in a header; alone in a line.
  labels: {
    signers: `Signataires${F}:`,
    signer: `Signataire${F}:`,
    readers: `Lecteurs${F}:`,
  },
  roles: {
    signer: 'signataire',
    coSigner: 'second signataire',
    reader: 'lecteur',
  },
  // Lowercase states, in a table cell.
  states: {
    toSignByYou: 'à signer par vous',
    toSign: 'à signer',
    awaitingSignature: 'en attente de signature',
    awaitingSigner: 'en attente du signataire',
    openedNotSigned: 'ouverte, pas signée',
    notOpened: 'pas encore ouverte',
    acceptedOn: (date) => `accepté le ${date}`,
    signedOn: (date) => `signé le ${date}`,
    declinedOn: (date) => `refusé le ${date}`,
    expiredOn: (date) => `échu le ${date}`,
    withdrawnOn: (date) => `retiré le ${date}`,
  },

  // Page of a document.
  offer: {
    contents: 'Sommaire',
    open: 'Ouvrir',
    sealedPdf: 'PDF scellé, dans votre espace client',
    pdfPages: (n) => `PDF, ${n}${N}page${n > 1 ? 's' : ''}`,
    signedQuote: (number) => `Devis ${number} signé`,
    appendix: (title) => `Annexe${F}: ${title}`,
    signedAppendix: (title) => `Annexe signée${F}: ${title}`,
    replacedHtml: (link) => `${link}, remplacée`,
    from: 'De',
    to: 'Pour',
    fromIssuer: `${cap(de(id.fr.company))}, ${id.city}`,
    forIssuer: `Pour ${id.fr.short}`,
    forClient: ({ pour }) => `Pour ${pour}`,
    oneSignature: 'Une seule signature suffit.',
    // Validity under the amount; the prefixes "… le" are also read by public/ecrin.js, which adds the date.
    quoteSignedOn: 'Devis signé le',
    quoteDeclinedOn: 'Devis refusé le',
    agreementSignedOn: 'Accord signé le',
    agreementDeclinedOn: 'Accord refusé le',
    issuerSignedOn: `Signé par ${id.fr.short} le`,
    quoteExpired: (date) => `Devis échu le ${date}.`,
    quoteValidUntil: (date) => `Devis valable jusqu’au ${date}.`,
    toSignByBoth: 'À signer en ligne par les deux parties.',
    // Quote accepted outside the signature (2026-12-15), in the same place; never read by public/ecrin.js.
    quoteAcceptedOn: 'Devis accepté le',
    amountHtml: (amount, ttc) => `<strong>${amount}${N}HT</strong>, soit ${ttc}${N}TTC.`,
    // Signature boxes.
    issuerSignature: (date) => `${id.name}, le ${date}`,
    issuerSignatureAlt: `Signature ${de(id.name)}`,
    signHere: 'Signer ici',
    decline: 'Refuser la signature',
    signedOnline: (date, by) => `Signé en ligne le ${date}${by ? ` par ${by}` : ''}.`,
    declinedOnline: (date) => `Refusé en ligne le ${date}.`,
    // Acceptance noted by the issuer: its date only, the origin stays in the tracking page.
    acceptedNoted: (date) => `Accord du ${date}.`,
    expiredClosed: (date) => `Devis échu le ${date}${F}: signature close.`,
    awaitingTheirSignature: 'En attente de sa signature.',
    reservedForRecipient: 'Signature réservée au destinataire.',
    opensAfterIssuer: `Signature ouverte après celle ${de(id.fr.short)}.`,
    linkToCome: 'Lien de signature à venir.',
    signingUnavailable: 'Signature indisponible pour le moment. Rechargez la page.',
    madeAt: (place) => `Fait à ${place}, par signature électronique des deux parties.`,
    // Notes under the signature boxes.
    resumeHtml: (link) => `Pour reprendre la discussion, écrivez à ${link}.`,
    newQuoteHtml: (link) => `Pour un nouveau devis, écrivez à ${link}.`,
    readOnly: (names, agreement) => `Cette page vous est adressée pour lecture. La signature revient à ${names}. ${agreement ? 'L’accord signé' : 'Le devis signé'}, avec son certificat et son journal d’audit, se télécharge ensuite depuis cette page ou votre espace client, après connexion.`,
    oneOf: (choices) => `Une seule signature suffit${F}: ${choices}. `,
    theirs: (name) => `celle de ${name}`,
    yours: 'la vôtre',
    signing: (agreement) => `La signature se fait en ligne, sans compte à créer${agreement ? `, après celle ${de(id.fr.short)}` : ''}. Au moment de signer, un code à usage unique vous est envoyé par e-mail. ${agreement ? 'L’accord signé' : 'Le devis signé'}, avec son certificat et son journal d’audit, se télécharge ensuite depuis cette page ou votre espace client, après connexion. La plateforme de signature tient son propre journal, adresse IP et navigateur compris${F}: ${agreement ? 'il sert de preuve de la signature, indépendamment de la mesure de lecture.' : 'il sert de preuve de la signature et ne dépend pas de l’accord donné sur cette page.'}`,
    readingHelp: (agreement) => `Aide à la lecture ${agreement ? 'de l’accord signé' : 'du devis signé'} dans Adobe Acrobat`,
  },
  // Invitation of a colleague by the signer.
  invite: {
    placeholder: 'prenom.nom',
    invite: 'Inviter',
  },
  // Signing panel: Documenso's page in a frame.
  panel: {
    agreement: (title) => `Signature de l’${title.toLowerCase()}`,
    quote: (number) => `Signature du devis n°${N}${number}`,
    agreementFrame: 'Signature de l’accord',
    quoteFrame: 'Signature du devis',
  },

  // Reading measurements: the reader's page and the tracking detail page.
  measurements: {
    clicks: {
      signingOpened: 'Ouverture de la signature',
      pdfDownloaded: 'Téléchargement du PDF',
      appendixOpened: 'Ouverture de l’annexe',
      signingDone: 'Signature terminée dans le panneau',
      refusalOpened: 'Ouverture du refus',
      refusalDone: 'Refus terminé dans le panneau',
    },
    linkOpened: (link) => `Lien ouvert${F}: ${link}`,
    loads: (n, time) => `${n}${N}chargements jusqu’à ${time}`,
    opens: 'Ouvertures',
    readingTime: 'Temps de lecture',
    lastOpened: 'Dernière ouverture',
    consentGiven: (date) => `Accord donné le ${date}.`,
    timePerSection: 'Temps par section',
    number: 'N°',
    date: 'Date',
    reading: 'Lecture',
    actions: 'Actions',
    action: 'Action',
    backToAgreement: 'Revenir à l’accord',
    backToQuote: 'Revenir au devis',
    allDocuments: 'Tous les documents',
    viewPage: 'Voir la page',
    title: (doc) => `Suivi — ${doc}`,
    // Signature status on the detail page.
    signedOn: (date) => `Signé le ${date}.`,
    declinedOn: (date, reason) => `Refusé le ${date}${reason ? '.' : ', sans motif.'}`,
    expiredOn: (date) => `Échu le ${date}, sans signature.`,
    awaitingSigner: 'En attente du signataire.',
    openedNotSigned: 'Ouverte, pas encore signée.',
    notOpened: 'Pas encore ouverte.',
    reason: (reason) => `Motif${F}: ${reason}`,
  },
  // Tracking detail page: settings, co-signers, readers.
  details: {
    settings: 'Réglages',
    accessSignIn: `Accès${F}: connexion exigée`,
    accessLink: `Accès${F}: par le lien seul`,
    openByLink: 'Ouvrir par le lien seul',
    requireSignIn: 'Exiger la connexion',
    invitationsAllowed: `Invitations par le signataire${F}: permises`,
    invitationsClosed: `Invitations par le signataire${F}: fermées`,
    closeInvitations: 'Fermer les invitations',
    allowInvitations: 'Permettre les invitations',
    accessNote: `L’accès vaut pour tout le document${F}: le signataire et ses lecteurs. Connexion exigée${F}: code par e-mail, Google ou Microsoft, avec l’adresse de la page.`,
    coSigner: 'Second signataire',
    coSignerHtml: (person, signer) => `${person}, peut signer le document de ${signer}. La première signature vaut pour les deux.`,
    reader: 'Lecteur',
    readerHtml: (person, signer, origin) => `${person}, en lecture seule du document de ${signer}${origin}.`,
    invitedBy: (name, date) => `, invité par ${name} le ${date}`,
    withdrawnOn: (date) => `Retiré le ${date}${F}: son lien ne mène plus nulle part.`,
    restore: 'Rétablir ce lecteur',
    withdraw: 'Retirer ce lecteur',
    invitedOn: (date) => `invité le ${date}`,
    addedOn: (date) => `ajouté le ${date}`,
    addReader: 'Ajouter un lecteur',
    noEmail: `Aucun e-mail ne part${F}: le lien à lui donner s’affiche ici après l’ajout.`,
    coSigners: 'Seconds signataires',
    firstSignature: 'La première signature vaut pour le document.',
    readers: 'Lecteurs',
    noReaders: 'Aucun lecteur.',
  },
  // Confirmation of a reader's withdrawal.
  withdrawal: {
    title: (name) => `Retirer ${name}`,
    effect: 'Son lien ne mènera plus nulle part et ses sessions seront fermées. Ses mesures restent au suivi. Le lecteur se rétablit depuis son détail.',
    crumb: 'Retrait',
  },
  // Acceptance of a quote received outside the tool, noted by the issuer on the tracking detail page, and its withdrawal.
  acceptance: {
    title: 'Accord',
    note: 'Noter l’accord',
    date: 'Date du oui',
    origin: 'Origine',
    // First option of the select, without a value: "required" asks for a choice, none is made by default.
    chooseOrigin: 'Choisir l’origine',
    // By the code kept in the database (src/acceptance.js, ORIGINS).
    origins: {
      reunion: 'réunion',
      email: 'e-mail',
      bon_de_commande: 'bon de commande',
      autre: 'autre',
    },
    version: 'Version',
    versionOf: (n, date) => `version ${n} du ${date}`,
    noteLabel: 'Note',
    noteOptional: 'facultative, par exemple un numéro de commande',
    effect: `La page du client affichera «${F}Devis accepté${F}», sans e-mail à personne. Les relances s’arrêtent.`,
    notedOn: (date, origin) => `Accord du ${date}, noté par vous${F}: ${origin}.`,
    withdraw: 'Retirer l’accord noté',
    withdrawEffect: `La page du client retrouve son état d’avant l’accord${F}: en attente, échu ou refusé.`,
    // Causes of a refusal, after ?erreur=acceptation-<cause> (worker.js, noteAcceptance).
    errors: {
      date: 'Date du oui illisible, dans le futur, ou avant la première émission du devis.',
      origine: 'Origine inconnue.',
      etat: `Accord impossible sur cette page${F}: déjà signé ou accepté, ou ce n’est pas la page du signataire d’un devis.`,
    },
  },
  // Reminders of a quote, invitation to sign an agreement, and the preview of their email.
  reminders: {
    title: 'Relances',
    remind: (name) => `Relancer ${name}`,
    sentOn: (date) => `Relancé le ${date}.`,
    dropped: (date) => `Relance du ${date} abandonnée${F}: plus rien à relancer.`,
    failed: (date) => `Relance du ${date} en échec.`,
    scheduled: (date) => `Relance programmée le ${date}.`,
    nextOn: (date) => `Prochaine relance possible le ${date}.`,
    note: `E-mail de rappel au signataire, au nom ${de(id.name)}. Une relance par semaine au plus, à 8 h 30 si elle part la nuit.`,
  },
  notify: {
    title: (name) => `Prévenir ${name}`,
    notifiedOn: (date) => `Prévenu le ${date}.`,
    note: `E-mail d’invitation à signer, au nom ${de(id.name)}. Un envoi par jour au plus.`,
  },
  message: {
    label: 'Message',
    optional: 'Facultatif',
  },
  preview: {
    kicker: (name) => `Suivi · ${name}`,
    title: 'Aperçu de l’e-mail',
    recipient: 'Destinataire',
    subject: 'Objet',
    schedule: 'Programmer',
    send: 'Envoyer',
    edit: 'Modifier',
  },

  // The issuer's tracking page.
  tracking: {
    title: 'Suivi des documents',
    kicker: 'Back-office de l’émetteur',
    intro: 'Lecture, signature et espace de chaque destinataire. Les destinataires n’ont jamais accès à cette page.',
    // Filter chips, by signature status.
    states: {
      toSign: 'À signer par vous',
      pending: 'En attente',
      signed: 'Signés',
      accepted: 'Acceptés',
      declined: 'Refusés',
      expired: 'Échus',
    },
    columns: {
      document: 'Document',
      created: 'Créée le',
      recipient: 'Destinataire',
      measurement: 'Mesure',
      view: 'Voir',
    },
    signedOn: (date) => `Signé le ${date}`,
    acceptedOn: (date) => `Accepté le ${date}`,
    declinedOn: (date) => `Refusé le ${date}`,
    declined: 'refusé',
    expiredOn: (date) => `Échu le ${date}`,
    expired: 'échu',
    measurementOn: (date) => `Mesure acceptée le ${date}`,
    measurementFigures: (date) => `Mesure acceptée le ${date}, voir les chiffres`,
    consentGivenOn: 'Accord donné le',
    seeDetails: 'Voir le détail',
    invitedBy: (name) => `invité par ${name}`,
    signInRequired: 'connexion exigée',
    clientArea: 'espace client',
    documents: (n) => `${n}${N}document${n > 1 ? 's' : ''}`,
    filter: `Filtrer${F}: document, client, personne`,
    filterLabel: 'Filtrer les documents',
    shortcut: `Raccourci${F}: /`,
    clients: 'Clients',
    readers: 'Lecteurs',
    noMatch: 'Aucun document ne correspond.',
    showAll: 'Tout afficher',
    noConsent: `Sans l’accord du lecteur, rien n’est enregistré${F}: ni l’ouverture, ni le refus. Une ligne vide peut donc être une page lue sans accord.`,
    ownVisits: `Vos propres visites, connecté à ce suivi, ne sont jamais comptées. «${F}Espace client${F}» montre l’espace du destinataire tel qu’il le voit.`,
  },

  // Help for reading a signed document.
  help: {
    kicker: 'Aide',
    title: 'Signature électronique des documents',
    subtitle: 'Lecture d’un document signé dans Adobe Acrobat',
    pageTitle: 'Aide — signature électronique des documents',
    messageTitle: 'Message d’Acrobat',
    message: [
      'À l’ouverture d’un document signé, Adobe Acrobat et Microsoft Edge peuvent annoncer qu’une signature présente un problème, ou que sa validité est inconnue.',
      'Le navigateur Chrome et les aperçus de Gmail ou de Drive n’affichent rien de tel.',
    ],
    meaningTitle: 'Signification',
    meaning: [
      `Le document n’a pas été modifié depuis sa signature${F}: Acrobat le vérifie et le dit dans son panneau des signatures.`,
      `Le certificat qui scelle le document est délivré par ${id.fr.company} elle-même, et non par une autorité inscrite sur la liste de confiance d’Adobe. Acrobat ne peut donc pas en garantir l’origine.`,
      `La signature reste valable${F}: une signature électronique ne peut être privée d’effet juridique au seul motif qu’elle n’est pas qualifiée. C’est l’article${N}25 du règlement eIDAS, et les articles${N}1366 et 1367 du Code civil.`,
      `La preuve de la signature figure dans le journal d’audit joint au PDF${F}: date et heure, adresse IP, code à usage unique envoyé par e-mail, horodatage par DigiCert.`,
    ],
    certificateTitle: 'Vérification du certificat',
    certificateIntro: `Dans le panneau des signatures d’Acrobat, les propriétés de la signature donnent accès au certificat du signataire. Son onglet «${F}Détails${F}» affiche l’empreinte SHA-256.`,
    holder: 'Titulaire',
    fingerprint: 'Empreinte SHA-256',
    validity: 'Validité',
    validFromTo: (from, until) => `du ${from} au ${until}`,
    certificateCheck: `Si l’empreinte est identique, le document a bien été scellé par ${id.fr.short}. Le même écran permet d’ajouter ce certificat aux certificats approuvés${F}: Acrobat affiche alors la signature comme valide sur cet ordinateur.`,
    contactTitle: 'Contact',
  },

  // Sign-in: a code by email, or a Google or Microsoft account.
  signIn: {
    title: 'Connexion',
    pageTitle: 'Connexion — espace client',
    intro: `Vos documents ${de(id.fr.company)}, leur état et leurs versions signées.`,
    note: `Le code vaut 10${N}minutes et ne sert qu’une fois. La session dure 30${N}jours sur ce navigateur. Rien n’est mesuré dans l’espace client.`,
    documentRequires: `Ce document demande une connexion. Saisissez l’adresse à laquelle il vous a été envoyé${F}: un code vous y parvient.`,
    addressLabel: 'Adresse e-mail à laquelle le document vous a été envoyé',
    receiveCode: 'Recevoir un code',
    codeSentHtml: (email) => `Si un document a été adressé à ${email}, un code de connexion vient d’y être envoyé. Il vaut 10${N}minutes.`,
    codeLabel: 'Code reçu par e-mail',
    signIn: 'Se connecter',
    resend: 'Renvoyer un code',
    changeAddress: 'Changer d’adresse',
    nothingReceivedHtml: (link) => `Rien reçu${F}? Vérifiez vos indésirables, et l’adresse exacte à laquelle le document vous a été envoyé. Sinon, écrivez à ${link}.`,
    withGoogle: 'Se connecter avec Google',
    withMicrosoft: 'Se connecter avec Microsoft',
    sameAddress: (accounts) => `Avec le compte ${accounts} de cette même adresse.`,
    errors: {
      address: 'Adresse e-mail invalide.',
      code: `Code incorrect, expiré ou déjà utilisé${F}: vérifiez-le, ou demandez-en un nouveau.`,
      google: `Connexion refusée${F}: aucun document n’est adressé à ce compte Google.`,
      microsoft: `Connexion refusée${F}: aucun document n’est adressé à ce compte Microsoft.`,
      origin: `Formulaire refusé${F}: rechargez la page.`,
    },
  },

  // A client's area.
  clientArea: {
    columns: {
      document: 'Document',
      amount: 'Montant',
      status: 'État',
      files: 'Pièces',
    },
    exclVat: (amount) => `${amount} HT`,
    previewOf: (email) => `Aperçu de l’émetteur${F}: l’espace de ${email}, tel qu’il le voit.`,
    backToTracking: 'Retour au suivi',
    areaOf: (email) => `Espace de ${email}`,
    noDocuments: 'Aucun document pour cette adresse.',
    note: 'Rien n’est mesuré dans cet espace. Sur la page d’un document, la mesure de lecture reste soumise à votre accord.',
    contact: `Contact${F}:`,
  },
});
