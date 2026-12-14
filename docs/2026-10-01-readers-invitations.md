# Readers and invitations

Decisions of 2026-09-30: one signer and named readers per document, and invitations by the signer, as an issuer option.

## Model

- One page per person and per quote, each with its own URL.
- `destinataire.page_signataire`: on a reader's page, the token of the signer's page for the same quote.
- The reader has their own link, their own consent to measurement, their own client area. They do not sign.
- Their page follows the signer's signature: "En attente de sa signature" (Awaiting their signature), then "Devis signé le …" (Quote signed on …).
- The sealed quote is downloaded from their own page, after sign-in.
- Each page has the "Copie" (Cc) line, with the names of the quote's readers. Never their addresses.

## Invitation

- Issuer option, page by page: `destinataire.peut_inviter`, set by hand.
- On the signer's page, "Inviter un collègue" (Invite a colleague): a name and an address, nothing else.
- Any address, with no domain check (2026-10-01). At most five pending invitations per page, twenty per hour in total.
- Refused: an issuer address, the signer themself, a reader already invited, a reader who invites, the signed-in issuer.
- The reader's page is created, then the email is sent. If sending fails, the page is deleted.
- `destinataire.invite_par` keeps the page that sent the invitation. The tracking page shows "invité par … le …" (invited by … on …).

## Email

- Through the OCI API, like the codes, under the issuer's name, replies to `REPONSE_A`.
- Text in `src/locales/<language>/texts.js`, `emails.invitation`, to be approved by the issuer.
- Nothing the signer types goes into it. The inviter's name comes from the database.
- Own `List-Unsubscribe` header: without it, OCI adds its own, and a click would put the address on the suppression list.

## Withdrawal

- From a reader's detail view in the tracking page, "Retirer ce lecteur" (Withdraw this reader).
- `destinataire.retire_le`: page, measurements, PDF and client area no longer exist for them. The tracking page keeps the row.
- Issuer only, origin checked, never a signer's page.

## Required sign-in

- Quote setting, in the tracking detail view: "Exiger la connexion" (Require sign-in) or "Ouvrir par le lien seul" (Open with the link alone). It applies to the signer and their readers, and an invitee inherits it.
- Decision of 2026-10-01. All pages have required it since 01:12. A page created by hand gets it too.
- Without a session, the link leads to sign-in, email code or Google, then back to the offer.
- Any link to the document takes each person to their own page, once signed in (2026-10-01). An address outside the quote is refused.
- Measurements, invitations and sealed PDFs follow the same rule.
- The invitation email says so: "La page vous demandera un code de connexion, envoyé à cette adresse." (The page will ask you for a sign-in code, sent to this address.)
