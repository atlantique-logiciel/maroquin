# Microsoft sign-in

In service since 2026-11-16.

## Context

- A client on Microsoft 365 did not receive their codes of 2026-11-16, requested at 11:00 and 11:06.
- OCI handed them to the client's servers at 11:01 and 11:07: `EmailsRelayed` metrics, no bounce. Beyond that, no trace.
- No code sign-in from a Microsoft domain so far: `journal_connexion` has only gmail.com and the domain of a client on Google Workspace.

## Scope

- "Se connecter avec Microsoft" (Sign in with Microsoft) button on `/connexion`, below the Google one.
- Work accounts of any tenant, and personal Microsoft accounts: `common` endpoint.
- Clients only. The issuer stays on Google alone, as it has since 2026-10-01.
- Email codes remain, for addresses that are neither Google nor Microsoft.

## Flow

- `/suivi/microsoft`: PKCE S256, state and nonce, in the signed 10-minute sign-in flow cookie, tagged with the provider.
- `/suivi/microsoft/retour`: code exchanged server-side with the secret, ID token verified, role of the address, 30-day session, method "microsoft" in the log.
- A sign-in flow opened for Google is not valid on the return from Microsoft, and vice versa.

## Token verification

- RS256, key chosen by its kid in https://login.microsoftonline.com/common/discovery/v2.0/keys, imported from `n` and `e` only. These keys have no `alg` field.
- `iss` = `https://login.microsoftonline.com/{tid}/v2.0`, with the token's `tid`, and the key's issuer pattern.
- `aud` = the application ID, `exp`, `nbf`, `nonce`.
- `email` present and `xms_edov` true: `true` according to the docs, "1" as text for a personal account, observed on 2026-11-16. Domain of the address verified by its tenant, or a personal Microsoft account. Without this check, any tenant can write any address in `email` (Microsoft, Optional claims reference: https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference).
- A rejected sign-in is logged with the address presented: a client's directory address may differ from the one on their document.

## Registration with Microsoft

- The issuer's Entra tenant, through a free Azure account.
- "Multi-tenant and personal accounts" application (`AzureADandPersonalMicrosoftAccount`), Web platform, redirect `https://maroquin.example.org/suivi/microsoft/retour`.
- `api.requestedAccessTokenVersion` set to 2, required for personal accounts.
- Optional claims of the ID token: `email`, `xms_edov`.
- Client secret: 24 months at most, reminder before expiry.
- Publisher domain: the issuer's domain, through the file `/.well-known/microsoft-identity-association.json`. No domain verification in the tenant: that tenant could then vouch for the issuer's address.
- Tenant administrator: a cloud account, member, for publisher verification. A guest or a personal account cannot do it.

## Consent

- On the first sign-in, the user consents to the application. By default, Microsoft allows this for a simple sign-in.
- Microsoft recommends that companies allow it only for verified publishers, and some forbid it: "Approbation de l'administrateur requise" (Admin approval required) (Microsoft, Configure user consent: https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-user-consent).
- Verified publisher: the issuer's Partner Center account, company verified (Microsoft, Publisher verification overview: https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview). Without it, other tenants see "non vérifié" (unverified) on the consent screen, with no blocking by default.
