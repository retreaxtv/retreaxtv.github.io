// Umschaltung zwischen den Minigames. Jedes Spiel meldet sich mit rxGame.ready('…'), sobald es geladen ist;
// erst dann erscheint sein Knopf. Die zuletzt gewählte Auswahl merkt sich der Browser.
(() => {
  const bar = document.getElementById('gmTabs');
  if (!bar) return;
  const PANELS = { cover: 'gmCover', hl: 'gmHL', tl: 'gmTL' };
  let want = 'cover';
  try { want = JSON.parse(localStorage.getItem('game')) || 'cover'; } catch {}

  const show = (g, save = true) => {
    for (const b of bar.querySelectorAll('button[data-game]')) b.setAttribute('aria-pressed', String(b.dataset.game === g));
    for (const [k, id] of Object.entries(PANELS)) { const el = document.getElementById(id); if (el) el.hidden = k !== g; }
    const head = document.querySelector('#raetsel .pz-head');
    if (head) head.hidden = g !== 'cover';
    if (save) try { localStorage.setItem('game', JSON.stringify(g)); } catch {}
  };
  bar.addEventListener('click', (e) => { const b = e.target.closest('button[data-game]'); if (b) show(b.dataset.game); });

  window.rxGame = {
    ready(g) {
      const b = bar.querySelector(`button[data-game="${g}"]`);
      if (!b) return;
      b.hidden = false;
      bar.hidden = bar.querySelectorAll('button[data-game]:not([hidden])').length < 2;
      if (g === want) show(g, false);
    }
  };
})();
