// Maroquin clients. Their data, name, article, address and logo, is in the catalog (src/documents.js), in the entry of
// each of their documents. This module holds the rules shared by the Worker and scripts/maroquin.

// A client's key, derived from its name: no accents or capitals, words joined by hyphens. "Société Exemple" →
// "societe-exemple". It names the logo file when the entry carries no logo, and serves as a filter on the tracking page.
// scripts/maroquin applies the same rule (client_key): it refuses to publish a quote whose client has no logo.
export const clientKey = (name) => String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// A client's logo, a white 96 px square: the entry's own if it carries one, otherwise /logos/<clé>.png, R2 object logos/<clé>.png.
// 2026-11-30.
export const logoOf = (client) => client?.logo || (client?.nom ? `/logos/${clientKey(client.nom)}.png` : null);
