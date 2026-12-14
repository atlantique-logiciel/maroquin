// Filters of the issuer's tracking page (src/views.js, renderTracking): text, client, signature status, readers.
// Everything happens in the browser, on the list already loaded: nothing is sent. The text ignores accents and
// capitals, and every word must be found in the row. The state lives in the address (?q=…&client=…&etat=…&lecteurs=non),
// for the back button and bookmarks. "/" goes to the field, Escape clears it, then removes the other filters.
(() => {
  const bar = document.querySelector('[data-filtres]');
  const table = document.querySelector('table.suivi');
  if (!bar || !table || !table.tBodies[0]) return;

  const flatten = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const rows = [...table.tBodies[0].rows].map((tr) => ({ tr, texte: flatten(tr.dataset.q) }));
  const field = bar.querySelector('#filtre-texte');
  const readers = bar.querySelector('#filtre-lecteurs');
  const count = bar.querySelector('.compte');
  const total = Number(count.dataset.documents) || 0;
  const empty = document.querySelector('[data-vide-filtre]');
  const chips = [...bar.querySelectorAll('.puce')];
  const state = { q: '', client: '', etat: '', lecteurs: true };

  const read = () => {
    const p = new URLSearchParams(location.search);
    state.q = p.get('q') || '';
    state.client = p.get('client') || '';
    state.etat = p.get('etat') || '';
    state.lecteurs = p.get('lecteurs') !== 'non';
  };
  const write = () => {
    const p = new URLSearchParams();
    if (state.q.trim()) p.set('q', state.q.trim());
    if (state.client) p.set('client', state.client);
    if (state.etat) p.set('etat', state.etat);
    if (!state.lecteurs) p.set('lecteurs', 'non');
    const s = p.toString();
    history.replaceState(history.state, '', `${location.pathname}${s ? `?${s}` : ''}`);
  };
  // Texts of this script, in the page's language (<html lang>, src/i18n.js): every other text comes with the page.
  const TEXTS = {
    fr: { documents: (n) => `${n} document${n > 1 ? 's' : ''}`, outOf: (shown, total) => `${shown} sur ${total}` },
    en: { documents: (n) => `${n} document${n === 1 ? '' : 's'}`, outOf: (shown, total) => `${shown} of ${total}` },
  };
  const T = TEXTS[document.documentElement.lang] || TEXTS.fr;
  const plural = T.documents;

  const apply = () => {
    const words = flatten(state.q).split(/\s+/).filter(Boolean);
    const documents = new Set();
    let group = null;
    let band = true;
    for (const { tr, texte: text } of rows) {
      const d = tr.dataset;
      const guard = (!state.client || d.client === state.client) && (!state.etat || d.etat === state.etat)
        && (state.lecteurs || d.role !== 'lecteur') && words.every((m) => text.includes(m));
      tr.hidden = !guard;
      if (!guard) continue;
      documents.add(d.doc);
      // Every other document banded, among the rows shown.
      if (d.groupe !== group) { group = d.groupe; band = !band; }
      tr.classList.toggle('bande', band);
    }
    const filter = Boolean(words.length || state.client || state.etat || !state.lecteurs);
    count.textContent = filter ? T.outOf(plural(documents.size), total) : plural(total);
    empty.hidden = documents.size > 0;
    for (const b of chips) {
      const active = b.dataset.client ? b.dataset.client === state.client : b.dataset.etat === state.etat;
      b.setAttribute('aria-pressed', String(active));
    }
    if (field.value !== state.q) field.value = state.q;
    if (readers) readers.checked = state.lecteurs;
  };
  const change = () => { apply(); write(); };

  field.addEventListener('input', () => { state.q = field.value; change(); });
  field.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (state.q) state.q = '';
    else Object.assign(state, { client: '', etat: '', lecteurs: true });
    change();
  });
  for (const b of chips) {
    b.addEventListener('click', () => {
      const key = b.dataset.client ? 'client' : 'etat';
      const value = b.dataset.client || b.dataset.etat;
      state[key] = state[key] === value ? '' : value;
      change();
    });
  }
  if (readers) readers.addEventListener('change', () => { state.lecteurs = readers.checked; change(); });
  document.querySelector('[data-tout]')?.addEventListener('click', () => {
    Object.assign(state, { q: '', client: '', etat: '', lecteurs: true });
    change();
    field.focus();
  });
  // "/": to the field, from anywhere, except while typing elsewhere.
  addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    if (active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))) return;
    e.preventDefault();
    field.focus();
    field.select();
  });
  addEventListener('popstate', () => { read(); apply(); });

  read();
  bar.hidden = false;
  apply();
  // On a computer, the field takes focus: typing is enough to filter. Not on a phone, so as not to open the keyboard.
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) field.focus({ preventScroll: true });
})();
