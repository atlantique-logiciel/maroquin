# Acceptance noted by the issuer

Decision of 2026-12-15.

## Context

- Quotes are also accepted outside the tool: in a meeting, by email, by a purchase order.
- Maroquin did not see these yeses: a quote accepted in a meeting, then past its validity, still read "Devis échu" (Quote expired).
- The issuer now notes such a yes in the tracking page, with its date and origin. An online acceptance by the signer, on their page, is planned later.

## Model

- Table `acceptation`: one row per document, on the signer's page, `jeton` as primary key.
- `a`: date of the yes, `YYYY-MM-DD`.
- `moyen`: `note`, noted by the issuer, the only value today. `en_ligne` is reserved for the online acceptance.
- `origine`: `reunion`, `email`, `bon_de_commande` or `autre`.
- `note`: the issuer's note, 200 characters at most.
- `version`: the version of the quote accepted, the current one when noted.
- `enregistre_le`: ISO time of the record, server clock.
- Read on the group, like the signature: the pages of readers and co-signers show their signer's acceptance.
- No IP address, no browser.

## Form

- Tracking detail view of the signer's page of a numbered quote: "Accord" (Acceptance) block, under "Signature".
- "Version": the current version and its date, with no choice.
- "Date du oui" (Date of acceptance): from the quote's first issue, its first version once reissued, to today, Paris time. Today by default. An earlier date would bring forward the erasure of the pages, five years after the acceptance.
- "Origine" (Origin): "réunion", "e-mail", "bon de commande", "autre" (meeting, email, purchase order, other). No default: the select opens on "Choisir l'origine" (Choose the origin), and an empty origin is refused.
- "Note", optional, an order number for instance. Control characters become spaces, runs of spaces become one, and the ends are trimmed. Then 200 characters at most, cut by character.
- "Noter l'accord" (Record the acceptance): `POST /suivi/<jeton>/acceptation`, the issuer's session and the same origin only. No email, to the client or to the issuer.
- A date or an origin refused: back to the detail view, the cause at the top, nothing written.
- No form for an agreement, a reader's or a co-signer's page, a withdrawn page, a quote signed in Documenso or already accepted, or a quote without a readable first issue in the catalog.
- A declined quote can take one: a noted yes wins over any refusal, and withdrawing it brings the refusal back.
- One row per document: a second note is refused, the first one stays.

## Withdrawal

- Once noted, the block gives the date, the origin, the version and the note.
- The signer's detail view adds "Retirer l'accord noté" (Remove the recorded acceptance), for a typing error. The detail views of readers and co-signers show the acceptance read-only, and the route answers 404 for their pages.
- A page states the effect first, then the withdrawal: `POST /suivi/<jeton>/acceptation/retirer`.
- The pages return to their state before the acceptance: pending, expired or declined.

## Display

- Order of states on the pages of the signer, co-signers and readers, in the tracking table and in the client area: accepted, then signed, declined, expired, pending. An acceptance wins over expiry and refusal.
- Pages of the signer, co-signers and readers: "Accepté" (Accepted) in the bar, "Devis accepté le …" (Quote accepted on …) at the top, "Accord du …" (Accepted on …) in the client's box.
- The client's box names the signer and their job title on every page of the document, a co-signer's included: the acceptance is noted on the signer's page.
- No more "Signer ici" (Sign here), refusal link or panel. The notes on signing, "Une seule signature suffit." (One signature is enough) and the Acrobat help are dropped.
- Tracking page: a check mark, "Accepté le …" (Accepted on …) on hover, the origin in small type below, like the reason of a refusal. Filter "Acceptés" (Accepted).
- Tracking detail view: the "Signature" block keeps the Documenso state, never "expired" once accepted.
- Client area: "accepté le …" (accepted on …), no more "Signer" (Sign).

## Freeze

- An acceptance freezes the state. A signature or a refusal read from Documenso, by the webhook or the 15-minute task, is ignored before any write, with no notification, and logged: "… ignoré : devis accepté le …" (… ignored: quote accepted on …).
- The 15-minute catch-up no longer rereads the envelopes of an accepted quote.
- Daily monitor, `scripts/monitor.py`: alert `maroquin/apres-accord` for an accepted quote whose envelope is signed, declined or closed in Documenso, on the signer's page or a co-signer's, with nothing in the database. The alert gives both dates.
- The monitor now also scans co-signer pages, reads the document's state on the signer's page, as the Worker does, and counts a page's own refusal, `refuse_le`, while another signer can still sign, as recorded.
- An accepted page never counts as a lost signature or a dead link: it no longer needs its envelope.

## Reminders and retention

- "Relancer" (Send a reminder) disappears. The route answers "Rien à relancer" (No reminder to send), and a reminder scheduled at night for 08:30 is dropped, with no email.
- An accepted quote is kept five years after the date of the yes, like a signed one (art. L110-4 of the French Commercial Code). Its `acceptation` row goes with its pages.

## Publishing tool

- `scripts/maroquin reissue` refuses an accepted quote: withdraw the noted acceptance in the tracking page first, then run the same command again.
- Its stops on a signature, a refusal or an acceptance apply to every run until the reissue has its first new envelope, whatever its saved state says. After that, a resume completes the reissue.
- `scripts/maroquin cosign` refuses an accepted quote: no second signer.
- In the publishing tool, only `reissue` and `cosign` read the table.

## The issuer's Google sign-in

Noting an acceptance changes a page that the client reads: the issuer's Google account can now be pinned.

- `EMETTEUR_GOOGLE_HD`, optional: the Google Workspace domain that the ID token must carry, `hd`, case ignored.
- `EMETTEUR_GOOGLE_SUB`, optional: the Google account IDs allowed, `sub`, comma-separated.
- Unset or empty: nothing checked, as before. The issuer only, never a client. The domain first, then the sub.
- Refused: the sign-in page, 403, and "connexion Google refusée : émetteur : domaine" or "… : sub" in the Worker's log.
- While no sub is pinned, each issuer sign-in writes its sub to the Worker's log, and nothing else from the token, on a line ending "à épingler dans EMETTEUR_GOOGLE_SUB" (to pin in EMETTEUR_GOOGLE_SUB).
- Checked at sign-in only: a session opened before stays valid, up to its 30 days. Sign out once, `/deconnexion`, which revokes every session of the address.

## Deployment

1. Database export, `scripts/export-db`.
2. Table `acceptation` created in D1, `wrangler d1 execute --remote` with its statement from `schema.sql`. Before the new code reaches the Worker or the operator's checkout: the Worker, the daily monitor, and the publishing tool's `reissue` and `cosign` read it, and fail without it. The previous code ignores it. Without it, `/sante` answers 503: a deployment fails its probe, and `scripts/deploy --rollback` brings the previous version back.
3. Deployment, `scripts/deploy`.
4. `EMETTEUR_GOOGLE_HD`, then a deployment. At the next issuer sign-in, the sub from the Worker's log goes into `EMETTEUR_GOOGLE_SUB`, then a last deployment and one sign-out.
5. Earlier yeses: none taken over, the issuer notes them one by one.

## Limits

- The issuer alone vouches for a noted yes: no trace from the client, no sealed PDF. The PDF stays the quote as issued.
- An acceptance does not close the Documenso envelope: it stays open until the quote's validity ends, hence the freeze and the alert.
- A signature made in Documenso before the acceptance, but not yet stored, is frozen out too, and reported under `maroquin/apres-accord`.
- That alert stays open as long as the acceptance stands. A signature to keep: withdraw the noted acceptance.
- A refusal, with the acceptance kept: withdraw the acceptance, wait for the refusal's notice, then note the acceptance again. Noted again before the catch-up, the refusal stays out and the alert open.
- After a withdrawal, the 15-minute catch-up stores what Documenso holds, with its usual notices: the issuer's notice, and the client's thank-you after a signature. Pages less than 120 days old only.
- An acceptance noted during a reissue, after its first new envelope, does not stop its resume.
