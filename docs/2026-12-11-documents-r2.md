# Client documents in R2

Since December 2026, the repo holds only the code. Client documents live in an R2 bucket: catalog,
files and logos. They are published without a commit or a deployment.

- R2 bucket of `wrangler.toml`, in the issuer's Cloudflare account, EU jurisdiction like the database, binding `DOCS`.
- Keys: `catalogue.json`, `f/<dossier>/<fichier>`, `logos/<clé>.png`. The paths of the files stay those of the `pdf` column in the database: no address changes.
- The Worker re-reads the catalog conditionally on its ETag at each request and at each run of the task (`src/documents.js`). Without a catalog: 503, and the task stops before its heartbeat, so `/sante` turns to 503.
- Working copy: `~/.local/state/offre-ecrin/documents/`, same keys. Quote sources: `~/.local/state/offre-ecrin/devis/<numéro>/`.
- `scripts/maroquin publish|reissue|cosign` writes the working copy, then R2, under the `scripts/deploy` lock.
- Every night: `scripts/documents pull`, then `verify`, with alerting. R2 has no Time Travel.
- Tests: one fictitious document, `tests/fixtures/documents`. No client data in `tests/`.

## Cutover

On 2026-12-11, with publishing frozen: snapshot of production as the issuer sees it, R2 upload, deployment, new
snapshot. 969 responses byte-identical before and after: pages, files, versions, fixed addresses and logos.
