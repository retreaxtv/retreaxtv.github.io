// Tägliches Cover-Rätsel: jeden Tag ein verpixeltes Cover aus meinen Filmen, Serien, Games und Anime.
// Alle Besucher bekommen am selben Tag dasselbe Rätsel. Fortschritt und Statistik bleiben im Browser.
(() => {
  const $ = (id) => document.getElementById(id);
  const MAX = 6;
  const PIXELS = [44, 32, 23, 16, 11, 7]; // Blockgröße je Versuch (kleiner = schärfer)
  const START = '2026-12-06'; // Rätsel Nr. 1
  const KIND = { film: 'Film', series: 'Serie', game: 'Game', anime: 'Anime' };
  const MARK = { wrong: '🟥', skip: '⬛', right: '🟩' };

  const getJSON = async (p, fb) => { try { const r = await fetch(p, { cache: 'no-cache' }); return r.ok ? await r.json() : fb; } catch { return fb; } };
  const store = {
    get: (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLocaleLowerCase('de').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  // Heutiger Tag in deutscher Zeit, damit das Rätsel um Mitternacht wechselt
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const dayNo = (d) => Math.round((Date.parse(d) - Date.parse(START)) / 864e5) + 1;
  const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const stars = (r) => r ? '★'.repeat(Math.floor(r)) + (r % 1 >= 0.5 ? '½' : '') : '';

  async function pool() {
    const [feed, diary] = await Promise.all([getJSON('data/feed.json', {}), getJSON('data/letterboxd-diary.json', { entries: [] })]);
    const out = [];
    const add = (list, kind) => {
      for (const x of list || []) if (x && x.title && x.poster) out.push({ title: x.title, alt: x.alt || '', year: x.year || '', rating: x.rating || null, url: x.url || x.boxd || '', poster: x.poster, kind });
    };
    add(diary.entries, 'film');
    add(feed.series && feed.series.all, 'series');
    add(feed.games && feed.games.all, 'game');
    add(feed.anime && feed.anime.all, 'anime');
    // Jeder Titel nur einmal
    const seen = new Set();
    return out.filter((x) => { const k = x.kind + '|' + norm(x.title); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // Das Rätsel des Tages: der Titel mit dem kleinsten Hash aus Datum und Titel.
  // Neue Einträge verschieben die Auswahl so nur selten.
  const pick = (list, day, skip) => list
    .filter((x) => !skip.has(x.poster))
    .reduce((best, x) => { const h = hash(day + '|' + x.kind + '|' + x.title); return !best || h < best.h ? { x, h } : best; }, null)?.x;

  const loadImg = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

  async function init() {
    const section = $('raetsel');
    if (!section) return;
    const list = await pool();
    if (list.length < 10) return; // zu wenig Cover für ein Rätsel
    const day = today();
    const no = dayNo(day);

    // Passendes Cover laden; klappt eins nicht, das nächste nehmen
    const bad = new Set();
    let answer, img;
    for (let i = 0; i < 5 && !img; i++) {
      answer = pick(list, day, bad);
      if (!answer) return;
      try { img = await loadImg(answer.poster); } catch { bad.add(answer.poster); }
    }
    if (!img) return;

    const key = 'pz:' + day;
    const state = store.get(key, { guesses: [], done: false, won: false });
    if (state.answer && state.answer !== answer.title) { state.guesses = []; state.done = false; state.won = false; }
    state.answer = answer.title;

    const canvas = $('pzCanvas');
    const ctx = canvas.getContext('2d');
    const small = document.createElement('canvas');
    const draw = () => {
      const W = canvas.width, H = canvas.height;
      ctx.imageSmoothingEnabled = true;
      if (state.done) { ctx.drawImage(img, 0, 0, W, H); return; }
      const px = PIXELS[Math.min(state.guesses.length, MAX - 1)];
      small.width = Math.max(1, Math.round(W / px));
      small.height = Math.max(1, Math.round(H / px));
      const s = small.getContext('2d');
      s.imageSmoothingEnabled = true;
      s.drawImage(img, 0, 0, small.width, small.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, W, H);
    };

    const hint = () => {
      const wrong = state.guesses.length;
      const parts = [];
      if (wrong >= 2) parts.push(`Es ist ein${answer.kind === 'series' ? 'e' : ''} <b>${KIND[answer.kind]}</b>`);
      if (wrong >= 4 && answer.year) parts.push(`aus dem Jahr <b>${esc(answer.year)}</b>`);
      return parts.length ? 'Hinweis: ' + parts.join(' ') + '.' : '';
    };

    const tries = () => {
      $('pzTries').innerHTML = Array.from({ length: MAX }, (_, i) => {
        const g = state.guesses[i];
        if (!g) return `<li class="pz-slot"></li>`;
        if (g.type === 'skip') return `<li class="pz-slot skip">Übersprungen</li>`;
        return `<li class="pz-slot ${g.type}">${esc(g.text)}</li>`;
      }).join('');
    };

    const stats = () => store.get('pzStats', { played: 0, wins: 0, streak: 0, best: 0, last: '', dist: [0, 0, 0, 0, 0, 0] });
    const finish = (won) => {
      state.done = true; state.won = won;
      const st = stats();
      if (st.last !== day) {
        st.played++;
        if (won) {
          st.wins++;
          const y = new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10);
          st.streak = st.last === y && st.lastWon ? st.streak + 1 : 1;
          st.best = Math.max(st.best, st.streak);
          st.dist[state.guesses.length - 1]++;
        } else st.streak = 0;
        st.last = day; st.lastWon = won;
        store.set('pzStats', st);
      }
    };

    const share = () => {
      const row = state.guesses.map((g) => MARK[g.type]).join('');
      return `Retreax Cover-Rätsel #${no} ${state.won ? state.guesses.length : 'X'}/${MAX}\n${row}\nhttps://retreax.de/#raetsel`;
    };

    const render = () => {
      draw();
      tries();
      $('pzHint').innerHTML = state.done ? '' : hint();
      $('pzForm').hidden = state.done;
      const res = $('pzResult');
      res.hidden = !state.done;
      if (!state.done) return;
      const st = stats();
      res.innerHTML = `
        <p class="pz-verdict">${state.won ? `Richtig! Geschafft mit ${state.guesses.length} von ${MAX} Versuchen.` : 'Leider nicht erraten.'}</p>
        <p class="pz-answer"><a href="${esc(answer.url)}" target="_blank" rel="noopener">${esc(answer.title)}</a> <span class="year">${esc(answer.year)}</span>
          <span class="pill">${KIND[answer.kind]}</span>${answer.rating ? ` <span class="stars" aria-label="Meine Bewertung: ${String(answer.rating).replace('.', ',')} von 5 Sternen">${stars(answer.rating)}</span>` : ''}</p>
        <dl class="pz-stats">
          <div><dt>Gespielte Rätsel</dt><dd>${st.played}</dd></div>
          <div><dt>Winrate</dt><dd>${st.played ? Math.round(st.wins / st.played * 100) : 0}%</dd></div>
          <div><dt>Streak</dt><dd>🔥 ${st.streak}</dd></div>
          <div><dt>Längste Streak</dt><dd>🔥 ${st.best}</dd></div>
        </dl>
        <div class="pz-actions">
          <button type="button" class="btn pz-share" id="pzShare">Ergebnis teilen</button>
          <span class="pz-next">Morgen um Mitternacht gibt's ein neues Cover.</span>
        </div>`;
      $('pzShare').addEventListener('click', async () => {
        const text = share();
        const b = $('pzShare');
        try {
          if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ text });
          else { await navigator.clipboard.writeText(text); b.textContent = 'Kopiert!'; }
        } catch { b.textContent = 'Kopieren nicht möglich'; }
        setTimeout(() => { b.textContent = 'Ergebnis teilen'; }, 2000);
      });
    };

    const guess = (type, text) => {
      if (state.done) return;
      const right = type === 'guess' && [answer.title, answer.alt].some((t) => t && norm(t) === norm(text));
      state.guesses.push({ type: right ? 'right' : type === 'skip' ? 'skip' : 'wrong', text });
      if (right) finish(true);
      else if (state.guesses.length >= MAX) finish(false);
      store.set(key, state);
      render();
    };

    // Eingabe mit Vorschlägen aus allen Titeln
    const input = $('pzInput');
    const sug = $('pzSug');
    const titles = [...new Map(list.flatMap((x) => [x.title, x.alt].filter(Boolean).map((t) => [norm(t), t]))).values()];
    let hits = [], active = -1;
    const showSug = () => {
      const q = norm(input.value);
      hits = q.length < 2 ? [] : titles.filter((t) => norm(t).includes(q)).sort((a, b) => norm(a).indexOf(q) - norm(b).indexOf(q) || a.length - b.length).slice(0, 7);
      active = -1;
      sug.innerHTML = hits.map((t, i) => `<li role="option" id="pzOpt${i}" data-i="${i}">${esc(t)}</li>`).join('');
      sug.hidden = !hits.length;
      input.setAttribute('aria-expanded', String(!!hits.length));
    };
    const mark = () => {
      [...sug.children].forEach((li, i) => li.classList.toggle('on', i === active));
      if (active >= 0) input.setAttribute('aria-activedescendant', 'pzOpt' + active); else input.removeAttribute('aria-activedescendant');
    };
    const submit = (text) => {
      const t = titles.find((x) => norm(x) === norm(text));
      if (!t) { $('pzMsg').textContent = 'Wähl bitte einen Titel aus der Liste.'; return; }
      if (state.guesses.some((g) => norm(g.text) === norm(t))) { $('pzMsg').textContent = 'Den hast du schon probiert.'; return; }
      $('pzMsg').textContent = '';
      input.value = ''; sug.hidden = true;
      guess('guess', t);
    };
    input.addEventListener('input', () => { $('pzMsg').textContent = ''; showSug(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); active = (active + 1) % hits.length; mark(); }
      else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); active = (active - 1 + hits.length) % hits.length; mark(); }
      else if (e.key === 'Escape') { sug.hidden = true; }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); submit(hits[active]); }
    });
    input.addEventListener('blur', () => setTimeout(() => { sug.hidden = true; }, 150));
    sug.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); submit(hits[+li.dataset.i]); } });
    $('pzForm').addEventListener('submit', (e) => { e.preventDefault(); submit(input.value); });
    $('pzSkip').addEventListener('click', () => { $('pzMsg').textContent = ''; guess('skip', ''); });

    $('pzNo').textContent = `Nr. ${no}`;
    section.hidden = false;
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
