// Client documents in R2, binding DOCS, EU jurisdiction, since December 2026: nothing left in the code.
//
//   catalogue.json            entries and sections of all documents (format: installerCatalogue in src/content.js)
//   f/<dossier>/<fichier>     files: PDFs of quotes and agreements, thumbnails, the issuer's signature; same path as
//                             the `pdf` column of pages in the database, without the leading slash
//   logos/<clé>.png           client logos, served at /logos/<clé>.png
//
// scripts/maroquin writes these objects: a published or reissued document is live without a deployment.
import { installCatalog } from './content.js';

const CATALOG = 'catalogue.json';
// ETag of the catalog installed in this isolate. Each request rereads the catalog conditionally: R2 returns the body
// only if it has changed. A document published a moment ago is therefore served on the next request, with no cache to
// wait for.
let tag = null;

// Loads the catalog, or throws an error: without it, a client page would answer 404 and the task would skip its notifications.
export async function loadCatalog(env) {
  if (!env.DOCS) throw new Error('documents : binding DOCS absent');
  const o = await env.DOCS.get(CATALOG, tag ? { onlyIf: { etagDoesNotMatch: tag } } : undefined);
  if (!o) throw new Error(`documents : ${CATALOG} introuvable`);
  if (!('body' in o)) return; // unchanged since the last load
  installCatalog(await o.json());
  tag = o.etag;
}

// A file or a logo, by its served path ("/f/…", "/logos/…"): the R2 object with its body, or null.
export async function readDocument(env, path) {
  const key = String(path || '').replace(/^\/+/, '');
  if (!/^(f\/[A-Za-z0-9_-]+|logos)\/[A-Za-z0-9_.-]+$/.test(key) || key.includes('..')) return null;
  return env.DOCS.get(key);
}
