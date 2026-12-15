-- Interactive web offer: recipients and reading measurements (D1, EU jurisdiction).
CREATE TABLE IF NOT EXISTS destinataire (
  jeton TEXT PRIMARY KEY, nom TEXT NOT NULL, offre TEXT,
  lien_securite TEXT, lien_bi TEXT, pdf_securite TEXT, pdf_bi TEXT,
  cree_le TEXT NOT NULL,
  email TEXT,                    -- client's address, in lowercase: opens the client area. Never an issuer address.
  page_signataire TEXT,          -- read-only page: token of the signer's page, whose signature it follows
  peut_inviter INTEGER NOT NULL DEFAULT 0, -- signer's page: the signer can invite colleagues, if the issuer allows it
  invite_par TEXT,               -- reader page created by an invitation: token of the page that invited
  retire_le TEXT,                -- reader withdrawn by the issuer: their link no longer leads anywhere
  acces_verifie INTEGER NOT NULL DEFAULT 0, -- sign-in required to open the page (quote setting, by the issuer)
  fonction TEXT,                 -- signer's page: their job title at the client, shown next to their name
  dernier_contact TEXT,          -- last sign-in or measured visit; record deleted 3 years later (5 years after the signature
                                 -- or the acceptance)
  lien TEXT,                     -- recipient's Documenso signing link, for any document other than the first two quotes
  pdf TEXT,                      -- document's PDF in public/f/<dossier>/, same rule
  enveloppe TEXT,                -- document's Documenso envelope: the issuer's signature is read from it (table signature_emetteur)
  service TEXT,                  -- recipient's department at the client, shown on the tracking page after the company
  cosigne INTEGER NOT NULL DEFAULT 0, -- possible co-signer: page in the group of page_signataire, with its own link and
                                 -- envelope; the first signature counts for the group (2026-11-27)
  refuse_le TEXT,                -- a signer's refusal while another one can still sign: the group stays open
  refus_motif TEXT
);
-- Database created before the evening of 2026-09-30: ALTER TABLE destinataire ADD COLUMN page_signataire TEXT;
-- Before 2026-10-01: ALTER TABLE destinataire ADD COLUMN peut_inviter INTEGER NOT NULL DEFAULT 0; then invite_par TEXT; then retire_le TEXT;
-- Before 2026-10-01 at 01:00: ALTER TABLE destinataire ADD COLUMN acces_verifie INTEGER NOT NULL DEFAULT 0;
-- Database created before 2026-09-29: ALTER TABLE destinataire ADD COLUMN email TEXT;
-- Before 2026-10-01 at noon: ALTER TABLE destinataire ADD COLUMN fonction TEXT; then dernier_contact TEXT;
-- Before the evening of 2026-10-01: ALTER TABLE destinataire ADD COLUMN lien TEXT; then pdf TEXT; then enveloppe TEXT;
-- Before 2026-10-12: ALTER TABLE destinataire ADD COLUMN service TEXT;
-- Before 2026-11-27: ALTER TABLE destinataire ADD COLUMN cosigne INTEGER NOT NULL DEFAULT 0; then refuse_le TEXT; then refus_motif TEXT;
CREATE INDEX IF NOT EXISTS destinataire_email ON destinataire (email);
-- Proof of consent (GDPR, Art. 7) and of its withdrawals. A refusal is never transmitted.
CREATE TABLE IF NOT EXISTS choix (jeton TEXT NOT NULL, choix TEXT NOT NULL, a TEXT NOT NULL,
  version INTEGER,               -- banner text: empty = version 1, measurements deleted at the end of 2026; 2 = one year after the last visit
  langue TEXT);                  -- language of the text accepted, fr or en; empty = fr, before 2026-12-15
-- Before 2026-10-20: ALTER TABLE choix ADD COLUMN version INTEGER;
-- Before 2026-12-15: ALTER TABLE choix ADD COLUMN langue TEXT;
CREATE TABLE IF NOT EXISTS visite (id TEXT PRIMARY KEY, jeton TEXT NOT NULL, debut TEXT NOT NULL, fin TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS temps (visite TEXT NOT NULL, section TEXT NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (visite, section));
CREATE TABLE IF NOT EXISTS clic (visite TEXT NOT NULL, cible TEXT NOT NULL, a TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS visite_jeton ON visite (jeton);
CREATE INDEX IF NOT EXISTS choix_jeton ON choix (jeton, a);

-- Signature of the issuer itself, when the document is signed by both sides (agreement): received from the Documenso webhook,
-- stored by envelope. Never an IP address or a browser: the date only.
CREATE TABLE IF NOT EXISTS signature_emetteur (enveloppe TEXT PRIMARY KEY, a TEXT NOT NULL);

-- Signature or refusal, received from the Documenso webhook (a contractual act, not a reading measurement)
CREATE TABLE IF NOT EXISTS signature (
  jeton TEXT PRIMARY KEY REFERENCES destinataire(jeton),
  statut TEXT NOT NULL,          -- signe | refuse
  a TEXT NOT NULL,               -- ISO date of the signature or of the refusal
  enveloppe TEXT,                -- Documenso identifier
  motif TEXT,                    -- reason for the refusal
  par TEXT                       -- page that signed, when the group has several signers; empty: the signer's page
);
-- Before 2026-11-27: ALTER TABLE signature ADD COLUMN par TEXT;

-- Acceptance of a quote outside the signature (2026-12-15): noted by the issuer ('note'), or given online by the
-- signer ('en_ligne', later). One per document, on the signer's page. It wins over expiry and refusal, and freezes the
-- state: a later Documenso event is ignored. No IP address, no browser.
CREATE TABLE IF NOT EXISTS acceptation (
  jeton TEXT PRIMARY KEY REFERENCES destinataire(jeton),
  a TEXT NOT NULL,               -- date of the yes, AAAA-MM-JJ when noted
  moyen TEXT NOT NULL,           -- note | en_ligne
  origine TEXT,                  -- noted: reunion | email | bon_de_commande | autre
  note TEXT,                     -- noted: the issuer's note, 200 characters at most
  version INTEGER NOT NULL,      -- version of the quote accepted
  enregistre_le TEXT NOT NULL    -- ISO date of the record, server clock
);
-- Before 2026-12-15: this table did not exist, CREATE TABLE is enough.

-- Sign-in by a code sent by email (docs/2026-09-29-client-area.md): one code per address, only its HMAC
-- digest, 10 minutes, 5 attempts.
CREATE TABLE IF NOT EXISTS code_connexion (
  email TEXT PRIMARY KEY,
  empreinte TEXT NOT NULL,
  expire INTEGER NOT NULL,       -- seconds since 1970
  essais INTEGER NOT NULL DEFAULT 0
);
-- Code requests, for rate limits: per address, and sends overall. No IP address. Purged after 24 hours.
CREATE TABLE IF NOT EXISTS envoi_code (email TEXT NOT NULL, a INTEGER NOT NULL, envoye INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS envoi_code_email ON envoi_code (email, a);
-- Security log of sign-ins. Never shown on the tracking page.
CREATE TABLE IF NOT EXISTS journal_connexion (email TEXT NOT NULL, moyen TEXT NOT NULL, a TEXT NOT NULL);
-- Revoked sessions: any session of this address opened before `a` (seconds) is refused. Set when a reader is withdrawn.
CREATE TABLE IF NOT EXISTS revocation (email TEXT PRIMARY KEY, a INTEGER NOT NULL);
-- Maroquin notifications (docs/2026-10-01-notifications.md): one row per notification, written before sending. Its key deduplicates.
-- Before the evening of 2026-10-01: this table did not exist, CREATE TABLE is enough.
CREATE TABLE IF NOT EXISTS avis (
  cle TEXT PRIMARY KEY,       -- type:target, for example signe:<jeton>, visite:<jeton>, rappel:<jeton>:2026-10-02, ouvert:<jeton>:manuel:2026-10-02
  type TEXT NOT NULL,         -- attente | rappel | signe | refuse | invite | visite | orphelin | ouvert | confirme
  jeton TEXT NOT NULL,        -- page concerned
  fil TEXT NOT NULL,          -- page of the document's signer
  a TEXT NOT NULL,            -- ISO date of the event
  prevu_le TEXT NOT NULL,     -- ISO date the row was written: the retry waits 5 minutes
  envoye_le TEXT,
  message_id TEXT,            -- Message-ID set by OCI, returned by SubmitEmail
  essais INTEGER NOT NULL DEFAULT 0,
  message TEXT,               -- the issuer's note, quoted in the invitation to sign sent by the "Prévenir" (Notify) button;
                              -- envelope title of an "orphelin" (orphan) notification (jeton and fil: the envelope)
  abandonne_le TEXT           -- nothing left to say at send time (signed, declined, withdrawn in the meantime): never sent,
                              -- and not a failure. Distinct from the five failed attempts, which the monitoring run reports
);
-- Before 2026-10-02: ALTER TABLE avis ADD COLUMN message TEXT;
-- Before 2026-10-20: ALTER TABLE avis ADD COLUMN abandonne_le TEXT;
CREATE INDEX IF NOT EXISTS avis_en_cours ON avis (envoye_le, essais);
-- Heartbeat of the 15-minute task, read by /sante (review of 2026-10-19). One row per task, its latest ISO date.
-- Before 2026-10-20: this table did not exist, CREATE TABLE is enough.
CREATE TABLE IF NOT EXISTS battement (nom TEXT PRIMARY KEY, a TEXT NOT NULL);
