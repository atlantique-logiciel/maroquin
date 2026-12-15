# Maroquin

Maroquin publishes an issuer's quotes and agreements, one web page per recipient, and has them signed through
Documenso. Pages in French or English, by the browser's language; emails in the issuer's language.

Code under the MIT license. Neither the client documents nor the issuer's identity are in this repo: the documents
live in an R2 bucket, the identity in the deployment's configuration. The repo has one fictitious document and one
fictitious issuer, for tests.

The data model (D1 tables and columns, catalog keys) is in French. The Worker, the D1 database, the R2 bucket and the
local folders of the first deployment keep the tool's original name, `offre-ecrin`.

## Architecture

- Cloudflare Worker, `src/worker.js`: document pages, issuer tracking page, client area, Documenso webhook, 15-minute scheduled task.
- D1 database, EU jurisdiction: recipients, signatures, acceptances, measured visits, notifications. Schema: `schema.sql`.
- R2 bucket, EU jurisdiction: document catalog, files, logos. Design: `docs/2026-12-11-documents-r2.md`.
- Signing: a Documenso instance, `DOCUMENSO_URL`. The webhook reads the envelope again from Documenso; the 15-minute scheduled task catches up on a lost webhook.
- Sign-in: Google, Microsoft, or an email code sent through OCI Email Delivery.

## Configuration

`wrangler.toml` stays out of git: copy `wrangler.example.toml`, then fill in your accounts, addresses and identity.

- `[vars]`: the issuer's sign-in, email sending, notifications, Documenso.
- `[vars.ISSUER]`: the issuer and their company, address, legal line, logo glyph, language, and the certificate that seals the signed documents.
- `public/favicon.svg`, out of git too: the issuer's icon.
- Secrets: `SESSION_SECRET`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_SECRET`, `OCI_CLE`, `DOCUMENSO_API`, `DOCUMENSO_SECRET`, `MENTIONS_BANQUE` (bank details under the legal line), `TELEPHONE_EMETTEUR` (phone number in the header of a quote).

The scripts read their settings from the same file, and the operator's tools (signing server, Documenso tools) from
`~/.config/offre-ecrin/exploitation.toml`: `scripts/settings.py`.

## Languages

- Texts: `src/locales/fr.js` and `src/locales/en.js`, each split by area, `pages`, `server` and `texts`, with the same keys (`tests/i18n.test.mjs`).
- A page speaks the browser's language (Accept-Language), French or English, otherwise the issuer's (`ISSUER.language`).
- Emails speak the issuer's language: they reach people before any visit, and the issuer approves their text in it.
- Documents keep their own language: PDF, titles, sections and client names come from the catalog.
- `public/ecrin.js` keeps its few texts at the top, for both languages: the time of a signature, written in the browser.
- Consent records the language of the text accepted (`choix.langue`).
- Another language: a folder `src/locales/<code>/`, then its code in `src/i18n.js` and in `public/ecrin.js`.

## Routes

- `GET /o/<jeton>`: a recipient's document. `GET /o/<jeton>/lecture`: the reading measurement, as seen by the reader.
- `GET /document/<référence>`: a document's fixed URL, the same for all its recipients.
- `GET /suivi[/<jeton>]`: the issuer's tracking page, through the issuer's session.
- `GET /espace`: a signed-in client's documents.
- `GET /sante`: live version, last run of the scheduled task, catalog read. 503 after 40 minutes without a run, without a catalog, or without the `acceptation` table.

## Rules

- Nothing is measured or sent before the reader's consent. A refusal is never sent.
- No IP or browser is kept. Measurements are deleted one year after the last visit.
- Consent and refusal are equally prominent, in a banner, following the CNIL recommendation of 2026-03-12 on pixels and its guidelines on trackers.
- Recipient records are deleted three years after the last contact, five years after the quote is signed or accepted.

## Tests

`npm ci`, then `npm test`: eighteen suites, offline, on the fictitious document and issuer, without `wrangler.toml`.
Reissue test bench, failures and resumptions included: `python3 -I tests/reissue_bench.py`.
Daily monitor test bench, simulated signing server: `python3 -I tests/monitor_bench.py`.

## Deployment

Only through `scripts/deploy`, from a clean, pushed main: lock, tests, check of the documents in R2, database export,
deployment, probe. `--check` for the checks alone, `--rollback <version>` to roll back. wrangler is pinned in
`package.json`.

## Publishing a document

`scripts/maroquin`, with no commit and no deployment: the document is served as soon as the catalog is uploaded to R2.

- `show <number>`: the quote as read from Indy, and the generated document.
- `publish <number> …`: files and catalog entry, envelope and expiry, signer and reader pages. An interrupted publication resumes with the same command.
- `reissue <number>`: after "Modifier le devis" (Edit the quote) in Indy, the next version, with new envelopes. The replaced version stays readable as a PDF. Refused for an accepted quote: withdraw the noted acceptance first.
- `cosign <number> --signer … --email …`: a co-signer. The first signature counts for the document. Refused for an accepted quote.

Indy is the source of truth for the number, dates, amounts, PDF and table of services. The summary and conditions are
still written by hand. Issuing the quote in Indy and the email to the client are left to the issuer.

## Features

- Two document types: the quote, and the agreement, signed by both sides, the issuer first.
- Expired quote: past "valable jusqu'au" (valid until), at the end of the day, Paris time, no signing or declining. The envelope expires at the same moment in Documenso.
- Refusal to sign: "Refuser la signature" (Decline to sign), under "Signer ici" (Sign here). Documenso records it in the signer's name, reason optional.
- Acceptance noted by the issuer: a yes received outside the tool, in a meeting, by email or by a purchase order, noted in the tracking detail view with its date and origin. The pages then read "Devis accepté le …" (Quote accepted on …), with nothing left to sign.
- Reminder: "Relancer" (Send a reminder), in the tracking detail view, at most one per week. No automatic reminder.
- Email notifications: to the issuer, and to the client for an agreement to sign or a signed quote.
- Readers: a person in cc gets their own page. A known client gets its readers automatically.
- Tracking page filters: text, client, signature status, readers. The state lives in the URL.
- Client logo: R2 object `logos/<clé>.png`. `scripts/maroquin publish` refuses a client without a logo.

## Design

- `docs/2026-09-29-client-area.md`: client area and sign-in.
- `docs/2026-10-01-readers-invitations.md`: readers and invitations.
- `docs/2026-10-01-agreement.md`: the agreement, signed by both sides.
- `docs/2026-10-01-notifications.md`: email notifications.
- `docs/2026-10-19-refusal.md`: refusal to sign.
- `docs/2026-11-16-microsoft-sign-in.md`: Microsoft sign-in.
- `docs/2026-12-11-documents-r2.md`: client documents in R2.
- `docs/2026-12-15-acceptance.md`: acceptance noted by the issuer.

## Security

Vulnerabilities are reported privately: `SECURITY.md`.

## License

MIT, © 2026 Société atlantique des sciences du logiciel. Text: `LICENSE`. The fonts in `public/fonts` keep their own license, the SIL Open Font License 1.1: `NOTICE.md`.
