# Client area and sign-in by code

Decision of 2026-09-29, on the proposal.

## Scope

- A shared sign-in page, `/connexion`: a code sent by email, or Google.
- The address decides the role. The issuer goes to the tracking page, a client to their area, `/espace`.
- The area lists the offers addressed to the client:
  - number, title, amount, issue date
  - status: to sign, signed on …, declined on …
  - link to the offer page, quote PDF, sealed PDF once signed
- Nothing is measured in the client area. Sign-ins are logged for security, never shown in the tracking page.
- Sign-in required on all pages since 2026-10-01, configurable per quote (`docs/2026-10-01-readers-invitations.md`).

## Email code

- 6 digits, drawn without bias, valid for 10 minutes, single use.
- 5 attempts at most, then the code is destroyed.
- In the database, an HMAC-SHA256 digest of the code, never the code.
- One code per address at a time: a new request replaces the previous one.
- Accepted addresses: those in `destinataire.email`, except withdrawn readers.
- Since 2026-10-01, the issuer, `ACCES_AUTORISES`, signs in with Google only: the back office cannot rest on a six-digit code.

## Indistinguishability

- Same page whether or not the address has offers, whether or not the limit is reached.
- Same response time: the email is sent through `ctx.waitUntil`.
- The per-address counter also counts unknown addresses.
- On entry, a single message and a single status for any rejected code: wrong, expired, already used, or no pending code. Otherwise the response would tell whether a code is pending, and so whether the address belongs to a client.

## Rate limits

- 3 requests per address per 15 minutes, 6 over 24 hours (review of 2026-10-01: without this cap, about a 4% chance per month of guessing a code).
- 10 requests per minute per IP address, counter kept by Cloudflare (`LIMITE_CONNEXION`): nothing in the database.
- Beyond that, a client can still sign in with Google.
- Global cap of 60 sends per hour, all addresses combined: it bounds the cost and volume at OCI.
- No IP address kept: the header comment of `worker.js` promises "no IP address, no browser, no header".

## Roles and sessions

- Same session cookie as today, `suivi_session`, HMAC-signed, 30 days, with the sign-in method.
- `isIssuer()` does not change: it knows only `ACCES_AUTORISES`. A signed-in client is still measured on their page, with their consent, as before.
- The client is recognized by another function, which looks up the address in `destinataire.email`.
- The issuer takes precedence. An issuer address is refused in `destinataire.email`.

## Redirects

- `/connexion` with a valid session: the role's home page, `/suivi` or `/espace`.
- `/suivi` with a client session: 403, with a link to their area. Never a redirect to `/connexion`: that would be a loop.
- `/espace` with an issuer session: redirect to `/suivi`.
- `retour` accepts only `/suivi` and `/suivi/<jeton>` for the issuer, `/espace` for the client, and `/espace/pdf/<jeton>/<1|2>` for both.
- `/suivi/connexion` redirects to `/connexion`. `/suivi/google` and `/suivi/retour` remain the return URL registered with Google.

## Google

- `verifyIdToken` checks the token alone: signature, issuer, audience, expiry, nonce, verified address.
- `googleReturn` decides access: issuer or known client. A Google account that is neither is refused.

## Forms

- CSP `form-action 'self'` on the sign-in pages only. The others keep `'none'`.
- `POST /connexion/code` and `/connexion/verifier` reject a foreign `Origin` header.
- Pages without JavaScript.

## Code email

- OCI Email Delivery HTTPS API, `src/email.js`.
- OCI identity limited to the sender's compartment.
- Text and HTML. The only plain-text test, on 2026-09-29, did not reach the inbox.
- Replies go to the issuer's address, `REPONSE_A`.
- Subject: "123456 est votre code de connexion" (123456 is your sign-in code), with the code in one block and at the start since 2026-10-01.

## Sealed PDF

- `GET /espace/pdf/<jeton>/<1|2>`, quote then annex: session of the client who owns the page, or of the issuer.
- Without a session: redirect to `/connexion`, then back to the requested PDF, by code as well as by Google.
- The signed page points to these same URLs. Never a sealed PDF without sign-in: Documenso's certificate, attached to the PDF, gives the signer's IP address and device.
- No email from Documenso with the signed PDF after the test signature of 2026-09-29: the client area seems to be the only path.
- Documenso: `GET /envelope/{enveloppe}` for the item, then `GET /envelope/item/{id}/download?version=signed`.
- Streamed response, `content-disposition: attachment`, `no-store`.
- Documenso API token dedicated to the Worker, revocable on its own.

## Data

- `destinataire.email`, lowercase, with an index.
- `code_connexion`: address, digest, expiry, attempts.
- `envoi_code`: address and date, for the limits. Purged after 24 hours.
- `journal_connexion`: address, method, date.
- Recipient records: deleted three years after the last contact, five years after the quote is signed (art. L110-4 of the French Commercial Code). A quote is deleted as a whole, signer and readers. Last contact: creation, sign-in, measured visit, withdrawal (2026-10-01).
- Test pages: an issuer test address. The real signer's address is set last, with no code request for it.

## Order

1. Schema, additions only.
2. Code and unit tests.
3. Rendering checked locally, `wrangler dev`.
4. Deployment: OCI variables, key and Documenso token through standard input.
5. Real test with the test address, code read in its inbox.
6. Real signer's address.
