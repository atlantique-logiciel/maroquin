# Maroquin notifications

Request of 2026-10-01: an agreement was waiting for the issuer's signature without their knowing it.

Decisions of 2026-10-01:

- Notifications 1 to 5 for the issuer, 6 and 7 for clients. "Document completed" has since merged into the client's signature: 1 to 4 and 5 to 6 below.
- A single sender for all of Maroquin, `EXPEDITEUR`, under the issuer's name.
- Sent by the Worker, email only, one thread per document, no night queue.
- A reminder every morning as long as the issuer's signature is missing.

## Notifications

To the issuer, from `maroquin@` to `AVIS_A`:

1. Agreement awaiting the issuer's signature. A reminder every morning at 08:00, as long as it is missing.
2. Signature or refusal by a client, reason for the refusal included. Link to the sealed PDF.
3. Reader invited by a signer.
4. First measured visit to a page.

To the client, from `maroquin@` under the issuer's name, with replies to `REPONSE_A`:

5. Agreement: the issuer has signed, the client's signature is open. To the signer only.
6. Signed quote: confirmation, link to their page, where the sealed PDF can be downloaded.

"Document completed", first planned separately, coincides with the client's signature. The issuer always signs first, and a quote has only one signer. Notification 2 therefore carries the link to the sealed PDF.

## Rules

- No notification for an action by the issuer on a recipient's page. The Worker already excludes it from measurements.
- Test pages, whose name contains "(essai)": notifications sent, with "(essai)" in the subject, for acceptance testing.
- No notification when measurement is declined.
- Notification 4 only after consent to measurement. The consent text already covers it: "`<Société émettrice>` voit ces mesures" (`<Issuer's company>` sees these measurements).
- Withdrawn reader: no more notifications about them.
- No Telegram, no night queue.

## Triggers

- Documenso webhook, `documensoWebhook()`: notification 2, and 5 when the issuer signs.
- Page display, `fetchIssuerSignature()`: notification 5, if the issuer's signature is seen there before the webhook.
- `invite()`: notification 3, after the invitation is sent successfully.
- `api()`, route `visite`: notification 4, on the first visit to the page.
- Scheduled task `scheduled`, cron `*/15 * * * *`:
  - notification 1 for any agreement without `signature_emetteur` whose signer page is neither withdrawn nor signed;
  - the day's reminder, from 08:00 Paris time, for an agreement created before that day;
  - retry of failed sends.

## Module

`src/notifications.js`:

- `schedule(env, ctx, notification)`: writes the row, then sends in `ctx.waitUntil`.
- `send(env, key)`: builds the email, calls `sendEmail`.
- `task(env, now)`: the cron's work.
- Texts in `src/locales/<language>/texts.js`, `emails.notification`, next to the others; assembled by `src/texts.js`.

## Data

```sql
CREATE TABLE IF NOT EXISTS avis (
  cle TEXT PRIMARY KEY,       -- type:target, for example signe:<jeton>, visite:<jeton>, attente:<enveloppe>:2026-10-02
  type TEXT NOT NULL,         -- attente | rappel | signe | refuse | invite | visite | ouvert | confirme
  jeton TEXT NOT NULL,        -- page concerned
  fil TEXT NOT NULL,          -- signer's page: one thread per document and per email recipient
  a TEXT NOT NULL,            -- ISO date of the event
  prevu_le TEXT NOT NULL,     -- ISO date the row was written: the retry waits 5 minutes
  envoye_le TEXT,
  message_id TEXT,            -- Message-ID set by OCI, returned by SubmitEmail
  essais INTEGER NOT NULL DEFAULT 0
);
```

The rows are deleted with the document's record, in `eraseExpiredRecords`.

## Deduplication

- `INSERT OR IGNORE` on `cle` before any send. Row already there: nothing is sent.
- Covers a replayed webhook, the issuer's signature seen at page display then by the webhook, and later visits.

## Failures

- Success: `envoye_le` and `message_id` set.
- Failure: `essais` incremented, the 15-minute task retries the row. Five attempts at most.
- A notification 1 or a reminder left unsent skips its turn when the day changes: the next reminder replaces it.

## Threads

- One thread per document, through an identical subject.
- Test of 2026-10-01: Gmail grouped two emails with the same subject. It filed separately a third one, with the same subject, which referenced the first through `In-Reply-To` and `References`.
- Hence none of these headers. Besides, OCI rejects a supplied `Message-ID` ("reserved mail header").
- The `Message-ID` set by OCI is kept in `avis.message_id`, to find an email.

## Sender

- `maroquin@` declared as an approved sender in the issuer's OCI compartment, before deployment.
- `EXPEDITEUR` changes to `maroquin@` in `wrangler.toml`. Codes and invitations follow.
- The tests follow too.
- `signature@` stays in OCI: Documenso uses it over SMTP for the agreement's sealed PDF.
- Our own `List-Unsubscribe` on every email. Without it, OCI adds its own link, seen in the test of 2026-10-01.

## Texts

To be approved by the issuer. `<…>`: value read from the database or the configuration. No greeting in the notifications to the issuer.

Subject of the notifications to the issuer: the document's, for the thread. "Accord de confidentialité — `<client>`" (Confidentiality agreement — `<client>`), "Devis `<numéro>` — `<titre>`" (Quote `<number>` — `<document title>`).

Emails to the client (2026-10-01): notifications, not letters. No "Madame, Monsieur" (Dear Sir or Madam), no "Cordialement" (Kind regards), no company name. HTML in the approved template, `src/template.js`. Sign-in required: link to the document's fixed address, `/document/<réf.>`, and a note about the code.

1. Waiting

> Ta signature manque sur l'accord. `<Signataire>` ne peut pas signer avant.
> Signer: `<maroquin>`/o/`<jeton>`#signer

(Your signature is missing on the agreement. `<Signer>` cannot sign before you do. Sign: `<url>`)

Reminder:

> Rappel: ta signature manque toujours sur l'accord, depuis le `<date>`.
> Signer: `<maroquin>`/o/`<jeton>`#signer

(Reminder: your signature is still missing on the agreement, since `<date>`. Sign: `<url>`)

2. Signature or refusal

> Signé par `<Signataire>` le `<date>` à `<heure>`.
> PDF scellé: `<maroquin>`/suivi/`<jeton>`

(Signed by `<Signer>` on `<date>` at `<hour>`. Sealed PDF: `<url>`)

> Refusé par `<Signataire>` le `<date>` à `<heure>`.
> Motif: `<motif>`
> Suivi: `<maroquin>`/suivi/`<jeton>`

(Declined by `<Signer>` on `<date>` at `<hour>`. Reason: `<reason>`. Tracking page: `<url>`)

3. Reader invited

> `<Signataire>` a invité `<Nom>` (`<adresse>`) à lire le document.
> Suivi: `<maroquin>`/suivi/`<jeton>`

(`<Signer>` invited `<Name>` (`<email>`) to read the document. Tracking page: `<url>`)

4. First visit

> Première visite de `<Nom>` le `<date>` à `<heure>`.
> Mesures: `<maroquin>`/suivi/`<jeton>`

(First visit by `<Name>` on `<date>` at `<hour>`. Measurements: `<url>`)

5. Agreement open for signature

Subject: "`<Émetteur>` vous invite à signer '`<titre>`'" (`<Issuer>` invites you to sign "`<document title>`")

> `<Émetteur>` vous invite à signer l'`<titre en minuscules>` entre `<client>` et `<société émettrice>`.
>
> "`<message de l'émetteur, s'il y en a un>`"
>
> Signer le document: `<lien>`
> La page vous demandera un code, envoyé à cette adresse.

(`<Issuer>` invites you to sign the `<document title in lowercase>` between `<client>` and `<issuer's company>`. "`<the issuer's message, if there is one>`". Sign the document: `<url>`. The page will ask you for a code, sent to this address.)

6. Signed quote

Subject: "Devis `<n°>` signé" (Quote `<no.>` signed)

> Le devis `<n°>`, "`<titre>`", est signé. Merci.
>
> Télécharger le devis signé: `<lien>`

(Quote `<no.>`, "`<document title>`", is signed. Thank you. Download the signed quote: `<url>`)

Reader invited by the signer, outside the notifications

Subject: "`<Hôte>` a partagé un document avec vous" (`<Host>` shared a document with you)

> `<Hôte>` a partagé avec vous le devis `<n°>`, "`<titre>`".
>
> Lire le document: `<lien>`

(`<Host>` shared quote `<no.>`, "`<document title>`", with you. Read the document: `<url>`)

## "Prévenir" (Notify) button

- Tracking page detail, signer page of an agreement: the issuer has signed, the client has neither signed nor declined, page not withdrawn, address known, email sending configured.
- An optional note, 300 characters at most, quoted in email 5.
- Preview first: recipient, subject, email in an isolated frame. Then "Envoyer" (Send) or "Modifier" (Edit).
- Restricted to the issuer, origin checked.
- Explicit action: does not depend on `AVIS_CLIENTS`.
- At most one send per day: key `ouvert:<jeton>:manuel:<jour de Paris>`, note kept in `avis.message`.
- The send is awaited. Rejected by OCI: row deleted, the error is shown, a new attempt is possible. The 15-minute retry never touches a manual send.
- After sending: "Prévenu le `<date>` à `<heure>`" (Notified on `<date>` at `<hour>`) in the detail. The block stays, for a reminder on another day.

## Tests

- `tests/notifications.test.mjs`: each trigger, deduplication, the retry, the 08:00 reminder in Paris time, no notification on an issuer action, no notification for a withdrawn reader.
- The four existing suites stay green.
- Acceptance testing in production on a test page, before any real document.

## Deployment

- From `main`, brought up to date and pushed, never from the worktree: `public/f` is not versioned.
- Database backup, then D1 migration, then deployment.
- Migration for the "Prévenir" button: `ALTER TABLE avis ADD COLUMN message TEXT;`
- Client notifications switched off by the `AVIS_CLIENTS` variable, absent at deployment. The issuer turns it on after acceptance testing.
- `AVIS_CLIENTS = "essai"`: client notifications for "(essai)" pages only, for acceptance testing before `"oui"`.
- Notification 5 only when the `signature_emetteur` row is created. An agreement already signed by the issuer before go-live triggers nothing.
- Go-live: the 15-minute task will see the agreement in progress, if it is still waiting for the issuer's signature. First real notification to the issuer, none to the client.
