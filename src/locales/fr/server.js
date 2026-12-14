// French texts of the Worker's own pages: errors and refusals, the lines of the tracking detail page. Same keys as
// src/locales/en/server.js. A key ending in Html holds markup, inserted as is; the others are plain text.
export default (id) => ({
  // Error and refusal pages (simplePage): a title, then one line.
  notFound: {
    title: 'Introuvable',
    textHtml: 'Cette page n’existe pas. <a href="/espace">Vos documents</a>',
  },
  unavailable: {
    title: 'Indisponible',
    page: 'Cette page est momentanément indisponible. Réessayez dans quelques minutes.',
    signedPdf: 'Le document signé est momentanément indisponible. Réessayez dans quelques minutes.',
    email: 'L’envoi d’e-mails n’est pas configuré.',
  },
  restricted: {
    title: 'Accès réservé',
    issuer: 'Cette page est réservée à l’émetteur.',
    trackingHtml: 'Le suivi des documents est réservé à l’émetteur. <a href="/espace">Votre espace client</a>.',
    notInArea: 'Ce document n’est pas dans votre espace.',
    otherAddressHtml: 'Ce document est adressé à une autre adresse. <a href="/deconnexion">Se déconnecter</a>',
    notAddressedHtml: 'Ce document ne vous est pas adressé. <a href="/espace">Vos documents</a>',
    origin: 'Origine refusée.',
  },
  unsubscribe: {
    title: 'Désabonnement',
    text: 'Aucun envoi régulier : un e-mail ne part que pour un document qui vous est adressé, code de connexion, invitation ou signature. Rien à désactiver.',
  },
  // Sign-in page: the code cannot be sent (no session secret or no email sending).
  signIn: {
    codeNotConfigured: 'La connexion par code n’est pas encore configurée.',
  },
  // Tracking detail page: quote settings, reminder, invitation to sign, reader added by the issuer.
  setting: {
    title: 'Réglage inconnu',
    unknown: 'Réglage inconnu.',
  },
  reminder: {
    nothingTitle: 'Rien à relancer',
    nothing: 'Ce devis n’attend pas de signature.',
    // date: dd/mm/yyyy, Paris time.
    already: (date) => `Déjà relancé il y a moins d’une semaine : prochaine relance possible le ${date}.`,
    scheduled: (date) => `Envoi programmé le ${date} à 8 h 30 : rien ne part chez un client entre 21 h et 8 h.`,
  },
  notify: {
    nothingTitle: 'Rien à envoyer',
    nothing: 'Cette page n’attend pas de signature.',
    already: 'Déjà prévenu aujourd’hui : un envoi par jour au plus.',
  },
  sendFailed: 'Envoi impossible pour le moment. Réessayez plus tard.',
  // name and link arrive escaped.
  readerAddedHtml: (name, link) => `Lecteur ajouté : ${name}. Aucun e-mail n’est parti. Le lien à lui donner : <a href="${link}">${link}</a>`,
});
