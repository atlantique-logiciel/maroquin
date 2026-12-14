# Confidentiality agreement in Maroquin

2026-10-01.

## Scope

- A second client and a second document type, the agreement, alongside the quote.
- Project owner's page: the agreement in sections, the PDF, embedded signing, the client area, the tracking page.
- Fixed URL: `/document/NDA-<CLIENT>`.
- Quote pages do not change.

## Model

- `OFFERS.confidentialite`: `type: 'accord'`, `ref`, `client`, `parties`, sections `nda-*`.
- Each offer carries its client. `CLIENT` remains the client of the first quotes.
- Generic columns `lien`, `pdf` and `enveloppe` on `destinataire`. The first two quotes keep `lien_securite`, `lien_bi`, `pdf_securite` and `pdf_bi`.
- Table `signature_emetteur (enveloppe, a)`: the issuer's signature, received from the Documenso webhook.
- Agreement files: `/o/<jeton>/accord.pdf` and `accord.png`, behind the page's access guard. File `Accord-<nom>.pdf` in `public/f/<dossier>/`.

## Signing

- Documenso envelope on the signing server, in the issuer's team: the issuer at order 1, then the project owner at order 2, in sequence.
- Email code for both.
- Only email from Documenso: the sealed PDF, at the end.
- The issuer signs before the link is sent to the project owner. Until the issuer has signed, the project owner's page does not open signing.

## The issuer's signature

2026-10-01: signing from Maroquin approved.

- Tracking page: "à signer par vous" (for you to sign) on the signer's row, linking to `/o/<jeton>#signer`.
- Signer's page, issuer signed in: "Signer ici" (Sign here) in the Expert's box, the same embedded panel as for the client.
- The issuer's link is read from Documenso at display time, on the envelope in the `enveloppe` column, with the Worker's token. Never in the database.
- Neither the client nor their readers receive this link. Their page does not call Documenso.
- Test page: the issuer sees the client's page there, and also signs there for the issuer's company.
- Signature known to Documenso before the webhook: stored in `signature_emetteur` at display time.
- Documenso unreachable: "Signature indisponible pour le moment." (Signing unavailable for now.)
- Direct link from the signing server: still valid; the envelope creation tool, outside this repo, shows it.

## Project owner's page

- Sign-in required, role "porteur de projet" (project owner), invitations closed.
- `dernier_contact` = `cree_le`, like any page created by hand.

## Tests

- `tests/agreement.test.mjs`: the agreement end to end in the Worker. The three existing suites pass with no substantive change.
- In production: test page and alias, real signature, before anything is sent to the project owner.

## Steps

1. Agreement tests, red.
2. Model and rendering, tests green.
3. PDF and thumbnail in `public/f/`, agreement sections.
4. Database backup, D1 migration, deployment.
5. Test envelope and page, end to end.
6. Project owner's envelope, their page, the issuer's signature.
7. Draft of the email to the project owner: the link replaces the attached PDF.
