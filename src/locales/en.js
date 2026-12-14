// English texts: one function of the issuer's identity (src/i18n.js, identity), which returns the texts of the pages,
// of the Worker's own messages and of the emails. Same keys in every language (tests/i18n.test.mjs).
import pages from './en/pages.js';
import server from './en/server.js';
import texts from './en/texts.js';

export default (id) => ({ lang: 'en', pages: pages(id), server: server(id), texts: texts(id) });
