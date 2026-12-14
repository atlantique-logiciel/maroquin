// Reading measurement, only after explicit consent.
// Time runs when the tab is visible AND the reader has shown signs of life within the last
// 90 s (scroll, mouse, keyboard, touch): a tab open in front of an empty desk does not count.
// The section credited is the one that occupies the line at the top third of the screen.
(() => {
  const main = document.querySelector('[data-jeton]');
  if (!main) return;
  const pageToken = main.dataset.jeton;

  // Texts of this script, in the page's language (<html lang>, src/i18n.js): every other text comes with the page. The
  // time of a signature or a refusal, written in the browser at that moment: "14/12/2026 à 22 h 05", "14/12/2026 at 22:05".
  const TEXTS = {
    fr: {
      signedOnline: (when) => `Signé en ligne le ${when}.`, quoteSigned: 'Devis signé le', signed: 'Signé',
      declinedOnline: (when) => `Refusé en ligne le ${when}.`, declined: 'Refusé', at: ' à ',
      now: () => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
        .format(new Date()).replace(' ', ' à ').replace(/(\d{2}):(\d{2})/, (_, h, mi) => `${Number(h)}\u00a0h\u00a0${mi}`),
    },
    en: {
      signedOnline: (when) => `Signed online on ${when}.`, quoteSigned: 'Quote signed on', signed: 'Signed',
      declinedOnline: (when) => `Declined online on ${when}.`, declined: 'Declined', at: ' at ',
      now: () => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .format(new Date()).replace(', ', ' at '),
    },
  };
  const T = TEXTS[document.documentElement.lang] || TEXTS.fr;

  // Height of the toolbar, to stick the table-of-contents strip right below it on a narrow screen.
  const bar = document.querySelector('.outils');
  const putHeight = () => { if (bar) document.documentElement.style.setProperty('--haut-outils', `${bar.offsetHeight}px`); };
  putHeight();
  addEventListener('resize', putHeight, { passive: true });

  // Side table of contents: the section being read is underlined. Purely visual, nothing is sent.
  const tocLinks = [...document.querySelectorAll('.sommaire a[data-cible]')];
  if (tocLinks.length) {
    const targets = tocLinks.map((a) => document.querySelector(`[data-section="${a.dataset.cible}"]`));
    const mark = () => {
      const y = innerHeight / 3;
      let i = targets.findIndex((el) => el && el.getBoundingClientRect().top <= y && el.getBoundingClientRect().bottom > y);
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) i = targets.length - 1;
      if (i < 0 && targets[0] && targets[0].getBoundingClientRect().top > y) i = 0; // at the top of the page, before the first section
      tocLinks.forEach((a, k) => {
        const was = a.classList.contains('actif');
        a.classList.toggle('actif', k === i);
        // Tab strip on a phone: bring the active tab into view, without scrolling the page.
        if (k === i && !was && a.closest('.rail').scrollWidth > a.closest('.rail').clientWidth) {
          const band = a.closest('.rail');
          band.scrollTo({ left: a.offsetLeft - 16, behavior: 'smooth' });
        }
      });
    };
    addEventListener('scroll', mark, { passive: true });
    mark();
  }
  // Reader's choice, banner version 2 (2026-10-20): the key changes, and a choice given with the old text no longer counts.
  // Consent as well as refusal, kept six months then asked again: CNIL good practice (recommendation of 2020-09-17, trackers).
  const KEY = `ecrin-mesure-${pageToken}`;
  const SIX_MONTHS = 183 * 86400_000;
  const readChoice = () => {
    try {
      const c = JSON.parse(localStorage.getItem(KEY) || 'null');
      return c && (c.choix === 'accord' || c.choix === 'refus') && Date.now() - c.a < SIX_MONTHS ? c.choix : null;
    } catch {
      return null;
    }
  };
  const putChoice = (choice) => { try { localStorage.setItem(KEY, JSON.stringify({ choix: choice, a: Date.now() })); } catch {} };
  const forgetChoice = () => { try { localStorage.removeItem(KEY); } catch {} };
  let measureClick = null; // set by lancerMesure, only after consent

  // Embedded signing: a panel over the écrin. Ctrl, Cmd or Shift + click always opens the direct link.
  // Styling in the issuer's colors (white label of the embedding, a flag set on the organization).
  const THEME = {
    darkModeDisabled: true,
    cssVars: { primary: '#1b3a8f', primaryForeground: '#ffffff', ring: '#3d63d6', radius: '0.125rem' },
  };
  const panel = document.getElementById('signature');
  // The issuer signing an agreement on its own side: the document is not yet signed by the client. No "Signé" (Signed) in
  // the bar, no measurement, and a separate key in the browser.
  const forIssuer = Boolean(panel && panel.hasAttribute('data-emetteur'));
  const SIGNED_KEY = `ecrin-signe-${pageToken}${forIssuer ? '-emetteur' : ''}`;
  // Refusal by the signer, in the same panel (2026-10-19).
  // Never offered to the issuer: the webhook does not store its refusal, so the page could not show it.
  const REFUSAL_KEY = `ecrin-refus-${pageToken}`;
  const markSigned = (when) => {
    const sigState = document.getElementById('etat-signature');
    const zone = document.getElementById('zone-signature');
    if (!sigState || !zone) return;
    sigState.textContent = T.signedOnline(when);
    sigState.hidden = false; zone.hidden = true;
    document.querySelectorAll('.cadre-sig .refuser').forEach((p) => { p.hidden = true; });
    const validity = document.querySelector('.bandeau .validite');
    // "Accord signé le" (Agreement signed on) on an agreement, "Signé par … le" (Signed by … on) when the issuer has
    // just signed: data-signe, from the page
    if (validity) validity.textContent = `${validity.dataset.signe || T.quoteSigned} ${when.split(T.at)[0]}.`;
    if (forIssuer) return;
    const status = document.querySelector('.outils .etat');
    if (status) status.textContent = T.signed;
    document.querySelectorAll('.outils .btn.signer').forEach((b) => { b.hidden = true; });
  };
  const markRefusal = (when) => {
    const refusalState = document.getElementById('etat-refus');
    const zone = document.getElementById('zone-signature');
    if (!refusalState || !zone) return;
    refusalState.textContent = T.declinedOnline(when);
    refusalState.hidden = false; zone.hidden = true;
    // Like the page rendered after the webhook: no refusal link, no notes on the signature, no help for reading the
    // signed document.
    document.querySelectorAll('.cadre-sig .refuser, #signer > p.petit').forEach((p) => { p.hidden = true; });
    const validity = document.querySelector('.bandeau .validite');
    if (validity?.dataset.refuse) validity.textContent = `${validity.dataset.refuse} ${when.split(T.at)[0]}.`;
    const status = document.querySelector('.outils .etat');
    if (status) status.textContent = T.declined;
    document.querySelectorAll('.outils .btn.signer').forEach((b) => { b.hidden = true; });
  };
  if (panel && panel.showModal) {
    const frame = document.getElementById('cadre-signature');
    const origin = new URL(frame.dataset.src).origin;
    const fragment = btoa(encodeURIComponent(JSON.stringify(forIssuer ? THEME : { ...THEME, allowDocumentRejection: true })));
    const forSigning = `${frame.dataset.src}#${fragment}`;
    // "Refuser" (Decline): ?reject=true opens Documenso's refusal window on load. A new address on each click, to
    // reopen it after an "Annuler" (Cancel). "Signer ici" (Sign here) keeps the panel already loaded, filled fields included.
    const open = (refusal) => {
      if (refusal) frame.src = `${frame.dataset.src}?reject=true&n=${Date.now()}#${fragment}`;
      else if (frame.getAttribute('src') !== forSigning) frame.src = forSigning;
      panel.showModal();
    };
    const intercept = (refusal) => (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      open(refusal);
    };
    document.querySelectorAll('[data-signer]').forEach((a) => a.addEventListener('click', intercept(false)));
    document.querySelectorAll('[data-refuser]').forEach((a) => a.addEventListener('click', intercept(true)));
    document.getElementById('fermer-signature').addEventListener('click', () => panel.close());
    const now = T.now;
    addEventListener('message', (e) => {
      if (e.origin !== origin || !e.data || typeof e.data !== 'object') return;
      if (e.data.action === 'document-completed') {
        const when = now();
        try { localStorage.setItem(SIGNED_KEY, JSON.stringify({ quand: when, a: Date.now() })); } catch {}
        markSigned(when);
        if (measureClick && !forIssuer) measureClick(`signe:${panel.dataset.offre}`);
        setTimeout(() => panel.close(), 1500);
      }
      if (e.data.action === 'document-rejected' && !forIssuer) {
        const when = now();
        try { localStorage.setItem(REFUSAL_KEY, JSON.stringify({ quand: when, a: Date.now() })); } catch {}
        markRefusal(when);
        if (measureClick) measureClick(`refuse:${panel.dataset.offre}`);
        setTimeout(() => panel.close(), 1500);
      }
    });
    // Until Documenso's webhook arrives: a quarter of an hour at most. After that, only the database is authoritative.
    for (const [key, mark] of [[SIGNED_KEY, markSigned], [REFUSAL_KEY, markRefusal]]) {
      try {
        const q = JSON.parse(localStorage.getItem(key) || 'null');
        if (q?.quand && Date.now() - q.a < 15 * 60_000) mark(q.quand);
        else localStorage.removeItem(key);
      } catch {}
    }
  }
  const send = (route, content) => {
    const data = JSON.stringify({ t: pageToken, ...content });
    if (navigator.sendBeacon && navigator.sendBeacon(`/api/${route}`, data)) return Promise.resolve();
    return fetch(`/api/${route}`, { method: 'POST', body: data, keepalive: true }).catch(() => {});
  };

  // "Mesures de lecture" (Reading measurements) page: only the withdrawal button.
  const forget = document.getElementById('oubli');
  if (forget) {
    forget.addEventListener('click', async () => {
      await fetch('/api/oubli', { method: 'POST', body: JSON.stringify({ t: pageToken }) });
      putChoice('refus');
      location.reload();
    });
    return;
  }

  // Invitation of a colleague, on the signer's page, if the issuer allowed it: a name and an address, nothing else.
  const invite = document.getElementById('inviter');
  if (invite && invite.showModal) {
    const form = document.getElementById('form-inviter');
    const error = document.getElementById('i-erreur');
    const errors = JSON.parse(invite.dataset.erreurs || '{}');
    const say = (text) => { error.textContent = text; error.hidden = !text; };
    document.querySelectorAll('.inviter-ouvrir').forEach((b) => b.addEventListener('click', () => {
      say(''); form.reset(); invite.showModal(); form.nom.focus();
    }));
    invite.querySelector('[data-fermer]').addEventListener('click', () => invite.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      try {
        const r = await fetch('/api/inviter', { method: 'POST', body: JSON.stringify({ t: pageToken, nom: form.nom.value, email: form.email.value }) });
        const d = await r.json().catch(() => ({}));
        if (!d.ok) { say(errors[d.raison] || errors.autre); return; }
        invite.close();
        document.querySelectorAll('.lecteurs').forEach((c) => {
          const names = c.querySelector('.lecteurs-noms');
          names.textContent = names.textContent ? `${names.textContent}, ${d.nom}` : d.nom;
          c.hidden = false;
        });
        const ok = document.getElementById('invitation-envoyee');
        if (ok) { ok.textContent = invite.dataset.envoyee.replace('{nom}', d.nom); ok.hidden = false; }
      } catch {
        say(errors.autre);
      } finally {
        button.disabled = false;
      }
    });
  }

  // Issuer's preview: the page can be read, nothing is asked or measured (the server refuses anyway).
  if (main.hasAttribute('data-apercu')) return;

  // Measurement banner, at the bottom of the screen and no longer in a window (2026-10-20): the page can be read
  // right away, the title and the amount stay visible. While it is open, the page keeps the space it takes up at the bottom.
  const dialog = document.getElementById('consentement');
  const place = () => { document.body.style.paddingBottom = dialog.open ? `${dialog.offsetHeight}px` : ''; };
  const openBanner = () => { dialog.show(); place(); };
  dialog.addEventListener('close', place);
  addEventListener('resize', place, { passive: true });
  let measurementStarted = false;

  function startMeasurement() {
    if (measurementStarted) return;
    measurementStarted = true;
    const visit = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('');
    send('visite', { v: visit });

    const blocks = [...document.querySelectorAll('[data-section]')];
    let lastActivity = Date.now();
    for (const ev of ['scroll', 'mousemove', 'keydown', 'touchstart', 'wheel', 'pointerdown']) {
      addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true });
    }
    let totals = {};
    const currentSection = () => {
      // At the bottom of the page, the last visible section never goes under the one-third line: take it.
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) {
        const visible = blocks.filter((el) => el.getBoundingClientRect().top < innerHeight);
        return visible.length ? visible[visible.length - 1].dataset.section : null;
      }
      const y = innerHeight / 3;
      const b = blocks.find((el) => { const r = el.getBoundingClientRect(); return r.top <= y && r.bottom > y; });
      return b ? b.dataset.section : null;
    };
    setInterval(() => {
      if (document.visibilityState !== 'visible' || Date.now() - lastActivity > 90_000) return;
      const s = currentSection();
      if (s) totals[s] = (totals[s] || 0) + 1000;
    }, 1000);
    const clear = () => {
      if (!Object.keys(totals).length) return;
      const d = totals; totals = {};
      send('temps', { v: visit, d });
    };
    setInterval(clear, 15_000);
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clear(); });
    addEventListener('pagehide', clear);

    document.addEventListener('click', (e) => {
      const a = e.target.closest('[data-mesure]');
      if (a) send('clic', { v: visit, c: a.dataset.mesure });
    });
    measureClick = (c) => send('clic', { v: visit, c });
  }

  // Footer: a line that states the measurement status, with "Voir les mesures" (View the measurements) if there are any.
  const state = document.getElementById('etat-mesure');
  const showState = () => {
    if (!state) return;
    const choice = readChoice();
    state.hidden = !choice;
    if (!choice) return;
    state.querySelector('.etat-texte').textContent = choice === 'accord' ? state.dataset.acceptee : state.dataset.refusee;
    state.querySelector('.voir').hidden = choice !== 'accord';
    const change = document.getElementById('changer');
    if (change) change.textContent = choice === 'accord' ? state.dataset.retirer : state.dataset.changer;
  };

  function choose(choice) {
    putChoice(choice);
    showState();
    if (dialog.open) dialog.close();
    if (choice === 'accord') {
      send('choix', { choix: choice }).then(() => setTimeout(startMeasurement, 300));
    }
  }

  dialog.querySelectorAll('[data-choix]').forEach((b) => b.addEventListener('click', () => choose(b.dataset.choix)));
  dialog.addEventListener('cancel', (e) => e.preventDefault()); // Escape counts as neither consent nor refusal

  document.getElementById('changer')?.addEventListener('click', () => {
    if (readChoice() === 'accord') {
      location.href = `/o/${pageToken}/lecture#retrait`; // withdrawal deletes the measurements: the page that shows them says so
    } else {
      forgetChoice();
      openBanner();
    }
  });

  showState();
  const already = readChoice();
  if (already === 'accord') startMeasurement();
  else if (!already) openBanner();
})();
