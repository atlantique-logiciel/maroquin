// The fictitious issuer of the tests, the same as wrangler.example.toml [vars.ISSUER]: no real identity in the repo.
export const ISSUER = {
  name: 'Camille Martin',
  email: 'issuer@example.org',
  company: 'Société fictive des logiciels',
  short: 'SFL',
  city: 'Nantes',
  address: '2 place de l’Exemple, 44000 Nantes',
  site: 'https://www.example.org/',
  legal_notice: 'https://www.example.org/legal/',
  language: 'fr',
  glyph: '<rect x="12" y="12" width="76" height="76" rx="6" fill="currentColor"/><polygon class="losange" points="50,22 70,50 50,78 30,50"/>',
  fr: {
    company: 'la Société fictive des logiciels',
    short: 'la SFL',
    legal: 'SAS · SIRET 000 000 000 00000 · RCS Nantes · TVA FR00 000 000 000',
  },
  en: {
    legal: 'SAS · SIRET 000 000 000 00000 · RCS Nantes · VAT FR00 000 000 000',
  },
  certificate: {
    fingerprint: '00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF',
    from: '01/01/2026',
    until: '31/12/2035',
  },
};
