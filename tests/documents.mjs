// Test documents: a fake R2, binding DOCS, that serves a folder in the src/documents.js format (catalogue.json,
// f/…, logos/…). The catalog is installed on import, before the body of the test: the test can read OFFERS right away.
// Folder: DOCUMENTS_ESSAI, otherwise tests/fixtures/documents, the fictitious document.
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadCatalog } from '../src/documents.js';

const root = process.env.DOCUMENTS_ESSAI ? pathToFileURL(`${process.env.DOCUMENTS_ESSAI.replace(/\/?$/, '/')}`) : new URL('./fixtures/documents/', import.meta.url);
const TAG = 'catalogue-essai';

// File in the folder for a served path, "/logos/x.png" or "/f/d/Devis-1.pdf".
export const documentFile = (path) => new URL(`.${path}`, root);

const object = (key, content, etag) => ({
  key: key, etag, httpEtag: `"${etag}"`, body: content,
  text: async () => String(content), json: async () => JSON.parse(String(content)), arrayBuffer: async () => new TextEncoder().encode(String(content)).buffer,
});

export const DOCS = {
  // File served instead of the folder, for a test that wants to see the requests go by: (key) => content, or null.
  piece: null,
  async get(key, options) {
    if (key === 'catalogue.json') {
      if (options?.onlyIf?.etagDoesNotMatch === TAG) return { key: key, etag: TAG, httpEtag: `"${TAG}"` };
      return object(key, readFileSync(new URL(key, root), 'utf8'), TAG);
    }
    if (DOCS.piece) {
      const c = DOCS.piece(key);
      return c == null ? null : object(key, c, 'piece-essai');
    }
    const f = new URL(key, root);
    return existsSync(f) ? object(key, readFileSync(f), 'fichier-essai') : null;
  },
};

await loadCatalog({ DOCS });
