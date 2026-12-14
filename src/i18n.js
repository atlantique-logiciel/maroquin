// Languages: the pages speak the browser's language, French or English (Accept-Language), and the issuer's language
// otherwise. The emails speak the issuer's language: they leave before any visit, and their texts were approved in it.
// Texts: src/locales/<language>.js, one module per language, the same keys in each (tests/i18n.test.mjs).
import fr from './locales/fr.js';
import en from './locales/en.js';

const LOCALES = { fr, en };
export const LANGUAGES = Object.keys(LOCALES);

// The issuer's identity, [vars.ISSUER] of wrangler.toml (see wrangler.example.toml): none of it is in the code.
export function identity(env) {
  const i = env?.ISSUER || {};
  return {
    name: i.name || '', email: i.email || '', company: i.company || '', short: i.short || '', city: i.city || '',
    address: i.address || '', site: i.site || '', legalNotice: i.legal_notice || '', glyph: i.glyph || '',
    fr: { company: i.fr?.company || i.company || '', short: i.fr?.short || i.short || '', legal: i.fr?.legal || '' },
    en: { legal: i.en?.legal || '' },
    certificate: { fingerprint: i.certificate?.fingerprint || '', from: i.certificate?.from || '', until: i.certificate?.until || '' },
  };
}

// The app's own address, from the sign-in URL of the emails (URL_CONNEXION); empty without it, never a guess.
export const appOrigin = (env) => { try { return new URL(env.URL_CONNEXION).origin; } catch { return ''; } };

export const issuerLanguage = (env) => (Object.hasOwn(LOCALES, env?.ISSUER?.language || '') ? env.ISSUER.language : 'fr');

// "en-US,en;q=0.9,fr;q=0.8" → the supported language with the highest weight, the first one listed on a tie; the
// fallback when none is supported.
export function negotiate(header, fallback) {
  const ranked = String(header || '').split(',').map((part, i) => {
    const [tag, ...params] = part.trim().split(';');
    const q = params.map((p) => p.trim()).find((p) => /^q=/i.test(p));
    const weight = q ? Number(q.slice(2)) : 1;
    return { lang: tag.trim().toLowerCase().split('-')[0], weight: Number.isFinite(weight) ? weight : 0, i };
  }).filter((x) => x.weight > 0 && Object.hasOwn(LOCALES, x.lang)).sort((a, b) => b.weight - a.weight || a.i - b.i);
  return ranked[0]?.lang || fallback;
}

// One locale per language and identity, built once per isolate: the ISSUER object does not change between requests.
const cache = new WeakMap();
const NO_ISSUER = {};
export function locale(lang, env) {
  const key = env?.ISSUER || NO_ISSUER;
  if (!cache.has(key)) cache.set(key, new Map());
  const byLang = cache.get(key);
  if (!byLang.has(lang)) byLang.set(lang, LOCALES[lang](identity(env)));
  return byLang.get(lang);
}
export const languageOf = (request, env) => negotiate(request?.headers?.get('accept-language'), issuerLanguage(env));
export const pageLocale = (request, env) => locale(languageOf(request, env), env);
export const issuerLocale = (env) => locale(issuerLanguage(env), env);
