// French texts of the reader's side, on behalf of the issuer: measurement banner, footer and page of the reading
// measurements, certificate, invitation of a colleague, emails. Each one is reviewed by the issuer before anything is sent.
const F = '\u202f';
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Address without a break after a number: "2 place", "44000 Nantes".
const tight = (address) => String(address).replace(/(\d) /g, '$1\u00a0');
// Client name on a single line: a two-word name does not break.
const nonBreaking = (name) => String(name).replace(/ /g, '\u00a0');
// "de la Société X", "du Cabinet X", "d’Atelier X": the preposition before a name that carries its article.
const de = (x) => (/^le /.test(x) ? `du ${x.slice(3)}` : /^les /.test(x) ? `des ${x.slice(4)}` : /^[aeiouyhàâéèêëîïôûù]/i.test(x) ? `d’${x}` : `de ${x}`);
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export default (id) => {
  // "l’accord de confidentialité entre Atelier Exemple et …", with the issuer at the end: e escapes for the HTML, or leaves raw for the text.
  const agreementBetween = (o, e) => `l’${e(o.titre.toLowerCase())} entre ${nonBreaking(e(o.client.nom))} et ${id.fr.short}`;
  const theQuote = (o, e) => `le devis ${e(o.numero)}, «${F}${e(o.titre)}${F}»`;
  return {
    consent: {
      title: 'Mesure de lecture',
      body: [
      'Avec votre accord, cette page mesure votre lecture : chaque ouverture, le temps passé sur chaque section, onglet visible seulement, et les liens ouverts. La date de votre accord est conservée. Rien d’autre : ni adresse IP, ni navigateur, ni suivi de l’e-mail qui vous a conduit ici.',
      `${cap(id.fr.company)} voit ces mesures, et vous aussi, par le lien « Voir les mesures » en bas de page. Elles sont effacées un an après votre dernière visite, ou dès que vous retirez votre accord.`,
      'Sans accord, la page se lit et les devis se signent de la même façon.',
      ],
      // Page of a confidentiality agreement: the same, without the word "accord" for the document.
      bodyAgreement: [
      'Avec votre accord, cette page mesure votre lecture : chaque ouverture, le temps passé sur chaque section, onglet visible seulement, et les liens ouverts. La date de votre accord est conservée. Rien d’autre : ni adresse IP, ni navigateur, ni suivi de l’e-mail qui vous a conduit ici.',
      `${cap(id.fr.company)} voit ces mesures, et vous aussi, par le lien « Voir les mesures » en bas de page. Elles sont effacées un an après votre dernière visite, ou dès que vous retirez votre accord.`,
        'Sans votre accord, la page se lit et se signe de la même façon.',
      ],
      accept: 'Accepter la mesure',
      refuse: 'Lire sans mesure',
    },
    footer: {
      controller:
        `Responsable du traitement : ${id.company} (${id.short}), ${tight(id.address)}. Base légale : votre consentement. Mesures conservées dans l’Union européenne un an après la dernière visite. Contact : ${id.email}.`,
      see: 'Voir les mesures',
      accepted: 'Mesure de lecture acceptée',
      preview: 'Aperçu de l’émetteur : votre lecture n’est pas mesurée.',
      declined: 'Lecture non mesurée',
      change: 'Changer d’avis',
      withdraw: 'Retirer mon accord',
      area: 'Espace client',
      areaSuffix: '\u202f: vos documents, leur état et leurs versions signées.',
    },
    reading: {
      title: 'Mesures de lecture',
      introReader: `${cap(id.fr.company)} voit de votre lecture les chiffres ci-dessous, rien d’autre.`,
      empty: 'Aucune mesure.',
      withdraw: 'Retirer mon accord et effacer ces mesures',
      erased: 'Mesures effacées.',
    },
    // Certificate that seals the signed documents: the fingerprint published on the help page must remain that of the
    // certificate in service, an operations check compares it.
    certificate: { holder: `${id.company}, ${id.city}`, fingerprint: id.certificate.fingerprint, from: id.certificate.from, until: id.certificate.until },
    // Invitation of a colleague by the signer (an issuer option, page by page). The text goes out under the issuer's name.
    invitation: {
      title: 'Partager le document',
      intro: `La personne reçoit un e-mail de ${id.name} avec le lien du document. Elle le lit, sans le signer. Cinq lecteurs au plus.`,
      sent: (name) => `Document partagé avec ${name}.`,
      // Error codes read by public/ecrin.js: keys unchanged.
      errors: {
      nom: 'Indiquez son nom.',
      adresse: 'Adresse e-mail invalide.',
      deja: 'Cette personne a déjà accès au document.',
      limite: 'Cinq lecteurs au plus.',
      autre: 'Invitation impossible pour le moment. Réessayez plus tard.',
      },
    },
    // Emails to clients (2026-10-01): notifications, not letters. No "Madame, Monsieur" (Dear Sir or Madam), no
    // "Cordialement" (Kind regards), no company name in the sentences. e escapes for the HTML, or leaves raw for the text.
    emails: {
      clientFooter: `Envoyé par ${id.name}. Pour lui répondre, répondez à cet e-mail.`,
      codeNote: 'La page vous demandera un code, envoyé à cette adresse.',
      // Plain text: the quotation, then "Button: link".
      quotation: (c) => `«${F}${c}${F}»`,
      buttonLine: (button, link) => `${button}${F}: ${link}`,
      // Subject of the notifications to the issuer: one thread per document, through the identical subject. It does not change.
      documentSubject: (o) => (o.type === 'accord' ? `${o.titre} — ${o.client.nom}` : `Devis ${o.numero} — ${o.titre}`),
      invitation: {
        subject: (hostName) => `${hostName} a partagé un document avec vous`,
        title: 'Document partagé avec vous',
        intro: (hostName, o, e) => `${hostName} a partagé avec vous ${o.type === 'accord' ? agreementBetween(o, e) : theQuote(o, e)}.`,
        button: 'Lire le document',
      },
      sign: {
        subject: (o) => `${id.name} vous invite à signer «${F}${o.titre}${F}»`,
        title: (o, e) => `${e(o.titre)} à signer`,
        intro: (o, e) => `${id.name} vous invite à signer ${agreementBetween(o, e)}.`,
        button: 'Signer le document',
      },
      signedQuote: {
        subject: (o) => `Devis ${o.numero} signé`,
        title: (o, e) => `Devis ${e(o.numero)} signé`,
        intro: (o, e) => `Le devis ${e(o.numero)}, «${F}${e(o.titre)}${F}», est signé. Merci.`,
        button: 'Télécharger le devis signé',
      },
      reminder: {
        subject: (o) => `Rappel : devis ${o.numero} en attente de signature — ${o.titre}`,
        title: (o, e) => `Devis ${e(o.numero)} — ${e(o.titre)}`,
        intro: (validUntil) => `Ce document est valable jusqu’au ${validUntil}.`,
        button: 'Lire le document',
      },
      // Sign-in code for the client area (code.js). Text and HTML: a plain-text-only test, on 2026-09-29, did not
      // reach the inbox.
      code: {
        subject: (c) => `${c} est votre code de connexion`,
        text: (c, url) => [
          `Votre code de connexion à l’espace client ${de(id.fr.company)}${F}:`,
          '',
          c,
          '',
          'Il vaut 10 minutes et ne sert qu’une fois.',
          `Si vous n’avez rien demandé, ignorez ce message${F}: sans ce code, personne ne peut ouvrir votre espace.`,
          '',
          id.company,
          url ? `Espace client${F}: ${url}` : '',
        ].join('\n'),
        // Bare HTML, like an email written by hand (2026-10-01).
        html: (c, url) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="format-detection" content="telephone=no, date=no, address=no, email=no"><title>Code de connexion</title></head>
<body>
<p>Votre code de connexion à l’espace client ${de(id.fr.company)}${F}:</p>
<p>${c}</p>
<p>Il vaut 10 minutes et ne sert qu’une fois.<br>
Si vous n’avez rien demandé, ignorez ce message${F}: sans ce code, personne ne peut ouvrir votre espace.</p>
<p>${id.company}${url ? `<br><a href="${url}">Espace client</a>` : ''}</p>
</body></html>`,
      },
      // Maroquin notifications to the issuer (docs/2026-10-01-notifications.md), approved on 2026-10-01: plain text, no
      // greeting. Keys: the notification types of the database.
      notification: {
        text: {
        attente: (signer, url) => [`Ta signature manque sur l’accord. ${signer} ne peut pas signer avant.`, `Signer${F}: ${url}`].join('\n'),
        rappel: (since, url) => [`Rappel${F}: ta signature manque toujours sur l’accord, depuis le ${since}.`, `Signer${F}: ${url}`].join('\n'),
        signe: (who, q, url) => [`Signé par ${who} le ${q.date} à ${q.heure}.`, `PDF scellé${F}: ${url}`].join('\n'),
        refuse: (who, q, reason, url) => [`Refusé par ${who} le ${q.date} à ${q.heure}.`, ...(reason ? [`Motif${F}: ${reason}`] : []), `Suivi${F}: ${url}`].join('\n'),
        invite: (hostName, name, email, url) => [`${hostName} a invité ${name} (${email}) à lire le document.`, `Suivi${F}: ${url}`].join('\n'),
        visite: (name, q, url) => [`Première visite de ${name} le ${q.date} à ${q.heure}.`, `Mesures${F}: ${url}`].join('\n'),
        // Signature or refusal received from Documenso, with no Maroquin page carrying this link (review of 2026-10-19).
        orphelin: (status, q, envelope, url) => [`${status === 'refuse' ? 'Refusé' : 'Signé'} dans le parapheur le ${q.date} à ${q.heure}, mais aucune page du maroquin ne porte ce lien.`,
          `Enveloppe${F}: ${envelope}`, `Suivi${F}: ${url}`].join('\n'),
        },
        // The same in HTML, through the template: title, then the sentence after the document, then the button.
        html: {
          attente: (signer) => ({ title: 'Ta signature manque', rest: `${signer} ne peut pas signer avant.`, button: 'Signer' }),
          rappel: (signer, since) => ({ title: 'Ta signature manque toujours', rest: `Depuis le ${since}. ${signer} ne peut pas signer avant.`, button: 'Signer' }),
          signe: (who, q) => ({ title: `Signé par ${who}`, rest: `Signé le ${q.date} à ${q.heure}. Le document est complet.`, button: 'Voir le suivi' }),
          refuse: (who, q) => ({ title: `Refusé par ${who}`, rest: `Refusé le ${q.date} à ${q.heure}.`, button: 'Voir le suivi' }),
          invite: (hostName, name, email) => ({ title: 'Lecteur invité', rest: `${hostName} a invité ${name} (${email}) à lire le document.`, button: 'Voir le suivi' }),
          visite: (name, q) => ({ title: `Première visite de ${name}`, rest: `Le ${q.date} à ${q.heure}.`, button: 'Voir le suivi' }),
          orphelin: (status, q, envelope) => ({ title: `${status === 'refuse' ? 'Refus' : 'Signature'} sans page`,
            rest: `${status === 'refuse' ? 'Refusé' : 'Signé'} dans le parapheur le ${q.date} à ${q.heure}, mais aucune page du maroquin ne porte ce lien. Enveloppe${F}: ${envelope}.`, button: 'Voir le suivi' }),
        },
        // The document named under the title: an agreement by its title and client, a quote by its number and title.
        theDocument: (o, esc) => (o.type === 'accord' ? `${esc(o.titre)}, ${esc(o.client.nom)}.` : `Devis ${esc(o.numero)}, «${F}${esc(o.titre)}${F}».`),
        footer: 'Suivi des documents',
      },
    },
    // "28/10/2026" → "28 octobre", the year only if it is not the current year; "1er" (1st) for the first of the month.
    longDate: (ddmmyyyy, now = new Date()) => {
      const [j, m, a] = String(ddmmyyyy).split('/').map(Number);
      const year = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric' }).format(now);
      return `${j === 1 ? '1er' : j}\u00a0${MONTHS[m - 1]}${String(a) === year ? '' : `\u00a0${a}`}`;
    },
  };
};
