// Sprungleiste: klebt beim Scrollen oben, markiert den aktuellen Bereich und zeigt einen roten Punkt, wenn ich live bin.
(() => {
  const nav = document.getElementById('jump');
  if (!nav) return;
  const bar = nav.querySelector('.jump-in');
  const links = [...nav.querySelectorAll('a[data-target]')];
  const target = (a) => document.getElementById(a.dataset.target);

  // Bereiche, die (noch) ausgeblendet sind, bekommen keinen Link. Andere Skripte blenden sie später ein.
  const sync = () => { for (const a of links) { const t = target(a); a.hidden = !t || t.hidden; } update(); };
  const watch = new MutationObserver(sync);
  for (const a of links) { const t = target(a); if (t) watch.observe(t, { attributes: true, attributeFilter: ['hidden'] }); }

  // Aktuellen Bereich hervorheben: der letzte, dessen Oberkante schon unter der Leiste durch ist
  let current = null;
  const update = () => {
    const line = nav.getBoundingClientRect().bottom + 40;
    let on = null;
    for (const a of links) {
      if (a.hidden) continue;
      if (target(a).getBoundingClientRect().top <= line) on = a;
    }
    // Ganz unten angekommen: letzten sichtbaren Bereich markieren
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) on = links.filter((a) => !a.hidden).at(-1) || on;
    if (on === current) return;
    current = on;
    for (const a of links) {
      a.classList.toggle('on', a === on);
      if (a === on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    }
    // Am Handy den aktiven Punkt in der wischbaren Leiste sichtbar halten
    if (on && bar.scrollWidth > bar.clientWidth) {
      const l = on.offsetLeft - bar.offsetLeft, r = l + on.offsetWidth;
      if (l < bar.scrollLeft || r > bar.scrollLeft + bar.clientWidth) bar.scrollTo({ left: Math.max(0, l - 16), behavior: 'smooth' });
    }
  };
  let ticking = false;
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; update(); }); } }, { passive: true });
  addEventListener('resize', update);

  // Roter Punkt bei "Twitch", sobald das Live-Abzeichen oben erscheint
  const badge = document.getElementById('liveBadge');
  const dot = document.getElementById('jumpLive');
  if (badge && dot) {
    const live = () => { dot.hidden = badge.hidden; };
    new MutationObserver(live).observe(badge, { attributes: true, attributeFilter: ['hidden'] });
    live();
  }

  sync();
})();
