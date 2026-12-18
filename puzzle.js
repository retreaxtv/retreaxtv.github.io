// Tägliches Cover-Rätsel: jeden Tag ein verpixeltes Cover aus meinen Filmen, Serien, Games und Anime.
// Alle Besucher bekommen am selben Tag dasselbe Rätsel. Fortschritt und Statistik bleiben im Browser.
// Verpasste Rätsel lassen sich im Archiv nachspielen (zählen nicht für Statistik und Streak).
(() => {
  const $ = (id) => document.getElementById(id);
  const MAX = 6;
  const PIXELS = [44, 32, 23, 16, 11, 7]; // Blockgröße je Versuch (kleiner = schärfer)
  const START = '2026-12-06'; // Rätsel Nr. 1
  const SEED = 'c'; // ändern, um alle Rätsel neu auszulosen
  const ARCHIVE_DAYS = 30; // so viele vergangene Rätsel lassen sich nachspielen
  const KIND = { film: 'Film', series: 'Serie', game: 'Game', anime: 'Anime' };
  // Monatliche Rangliste (Cloudflare Worker, siehe Ordner rangliste/). Leer = Rangliste aus.
  const BOARD = 'https://retreax-rangliste.rangliste.workers.dev';
  const MARK = { wrong: '🟥', skip: '⬛', right: '🟩' };

  const getJSON = async (p, fb) => { try { const r = await fetch(p, { cache: 'no-cache' }); return r.ok ? await r.json() : fb; } catch { return fb; } };
  const store = {
    get: (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLocaleLowerCase('de').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  // Tage in deutscher Zeit, damit das Rätsel um Mitternacht wechselt
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const shift = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const dayNo = (d) => Math.round((Date.parse(d) - Date.parse(START)) / 864e5) + 1;
  const fnv = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const mix = (s) => { let h = fnv(s); h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16; return h >>> 0; };
  const stars = (r) => r ? '★'.repeat(Math.floor(r)) + (r % 1 >= 0.5 ? '½' : '') : '';
  const fmtDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const fmtWeekday = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('de-DE', { weekday: 'long', timeZone: 'UTC' });
  // Sekunden bis Mitternacht in deutscher Zeit
  const untilMidnight = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
      .formatToParts(new Date()).map((x) => [x.type, +x.value]));
    return Math.max(0, 86400 - (p.hour * 3600 + p.minute * 60 + p.second));
  };
  const clock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');

  // Anime-Seasons einer Reihe zu einem Eintrag zusammenfassen ("Haikyu!! 2nd Season", "Haikyu!! To the Top" → "Haikyu!!").
  // Geraten wird die Reihe; jede Season davon zählt als richtig.
  const baseTitle = (t) => {
    let s = String(t || '').replace(/\s*(?:\d+(?:st|nd|rd|th)[\s-]*(?:season|cour)|season\s*\d+|part\s*\d+|final season)\b.*$/i, '').trim();
    const cut = s.replace(/\s+(?:[ivx]+|\d+)$/i, '').trim();
    return cut || s || String(t || '');
  };
  function animeGroups(list) {
    const items = list.filter((x) => x && x.title).map((x) => ({ x, key: norm(baseTitle(x.title)) }))
      .sort((a, b) => a.key.length - b.key.length);
    const groups = [];
    for (const it of items) {
      // gleiche Reihe, wenn der kürzere Name am Wortanfang im längeren steckt
      const g = groups.find((gr) => it.key === gr.key || it.key.startsWith(gr.key + ' '));
      if (g) g.items.push(it.x); else groups.push({ key: it.key, items: [it.x] });
    }
    return groups.map((g) => {
      const rep = [...g.items].sort((a, b) => norm(a.title).length - norm(b.title).length)[0]; // meist die erste Season
      const poster = rep.poster || (g.items.find((x) => x.poster) || {}).poster;
      if (!poster) return null;
      return {
        title: baseTitle(rep.title), alt: rep.alt ? baseTitle(rep.alt) : '',
        answers: g.items.flatMap((x) => [x.title, x.alt, ...(x.parts || []).flatMap((p) => [p.title, p.alt])]).filter(Boolean),
        year: rep.year || '', rating: rep.rating || null, url: rep.url || '', poster, kind: 'anime',
        dropped: rep.state === 'Abgebrochen' // abgebrochen: nicht bei Higher or Lower
      };
    }).filter(Boolean);
  }

  async function pool() {
    const [feed, diary] = await Promise.all([getJSON('data/feed.json', {}), getJSON('data/letterboxd-diary.json', { entries: [] })]);
    const out = [];
    const add = (list, kind) => {
      for (const x of list || []) if (x && x.title && x.poster) out.push({ title: x.title, alt: x.alt || '', year: x.year || '', rating: x.rating || null, url: x.url || x.boxd || '', poster: x.poster, kind });
    };
    add(diary.entries, 'film');
    add(feed.series && feed.series.all, 'series');
    add(feed.games && feed.games.all, 'game');
    out.push(...animeGroups((feed.anime && feed.anime.all) || []));
    // Jeder Titel nur einmal
    const seen = new Set();
    return out.filter((x) => { const k = x.kind + '|' + norm(x.title); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // Welches Cover an welchem Tag dran ist, steht in data/puzzle.json (vom Update-Skript ein paar Tage im Voraus
  // festgelegt, nie mehr geändert). Fehlt ein Tag dort noch, wird er genauso berechnet wie in scripts/puzzle-plan.mjs:
  // innerhalb von 30 Tagen wiederholt sich kein Cover.
  const GAP = 30;
  const itemKey = (x) => x.kind + '|' + norm(x.title);
  const order = (list, days, d) => {
    const recent = new Set();
    for (let i = 1; i <= GAP; i++) { const p = days[shift(d, -i)]; if (p) recent.add(itemKey(p)); }
    return list.filter((x) => !recent.has(itemKey(x)))
      .map((x) => ({ x, h: mix(SEED + '|' + d + '|' + x.kind + '|' + x.title) }))
      .sort((a, b) => a.h - b.h).map((c) => c.x);
  };
  const plan = (list, fixed, upTo) => {
    const days = { ...fixed };
    const known = Object.keys(days).sort();
    for (let d = known.length ? shift(known[known.length - 1], 1) : START; d <= upTo; d = shift(d, 1)) {
      const best = order(list, days, d)[0];
      if (best) days[d] = { kind: best.kind, title: best.title };
    }
    return days;
  };

  const loadImg = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

  async function init() {
    const section = $('raetsel');
    if (!section) return;
    const list = await (window.rxPool = pool());
    if (list.length < 10) return; // zu wenig Cover für ein Rätsel
    const fixed = (await getJSON('data/puzzle.json', { days: {} })).days || {};

    const canvas = $('pzCanvas');
    const ctx = canvas.getContext('2d');
    const small = document.createElement('canvas');
    // Vorschläge: Titel plus Originaltitel; fast gleiche Schreibweisen ("Haikyu!!" / "Haikyuu!!") nur einmal
    const squash = (t) => norm(t).replace(/\s/g, '').replace(/(.)\1+/g, '$1');
    const similar = (a, b) => { const x = squash(a), y = squash(b); return x.startsWith(y) || y.startsWith(x); };
    const titles = [...new Map(list.flatMap((x) => [x.title, x.alt && !similar(x.alt, x.title) ? x.alt : ''].filter(Boolean).map((t) => [norm(t), t]))).values()];
    // Durchschnittlich gebrauchte Versuche bei gelösten Rätseln, z. B. "2,7"
    const avgTries = (st) => {
      const won = (st.dist || []).reduce((n, c) => n + c, 0);
      if (!won) return '–';
      const sum = st.dist.reduce((n, c, i) => n + c * (i + 1), 0);
      return (Math.round(sum / won * 10) / 10).toLocaleString('de-DE');
    };
    const stats = () => store.get('pzStats', { played: 0, wins: 0, streak: 0, best: 0, last: '', dist: [0, 0, 0, 0, 0, 0] });

    // Aktuelles Rätsel
    let day, no, answer, img, state, key, live, timer;
    // 1v1-Modus (vs.js): 5 zufällige Cover, der Server prüft die Tipps
    let duel = null, dRound = 0, dPoints = 0, pending = null;
    const ROUNDS = 5;

    const draw = () => {
      const W = canvas.width, H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      if (state.done) { ctx.imageSmoothingEnabled = true; ctx.drawImage(img, 0, 0, W, H); return; }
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

    const finish = (won) => {
      state.done = true; state.won = won;
      if (!live || duel) return; // Archiv-Rätsel zählen nicht für die Statistik
      const st = stats();
      if (st.last !== day) {
        st.played++;
        if (won) {
          st.wins++;
          st.streak = st.last === shift(day, -1) && st.lastWon ? st.streak + 1 : 1;
          st.best = Math.max(st.best, st.streak);
          st.dist[state.guesses.length - 1]++;
        } else st.streak = 0;
        st.last = day; st.lastWon = won;
        store.set('pzStats', st);
      }
    };

    // --- Rangliste ---
    const monthName = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString('de-DE', { month: 'long', timeZone: 'UTC' });
    const token = () => {
      let t = store.get('pzToken', '');
      if (!t) { t = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(36).padStart(2, '0')).join(''); store.set('pzToken', t); }
      return t;
    };
    const showBoard = (b) => {
      const list = $('pzBoardList');
      if (!list || !b) return;
      const me = store.get('pzName', '');
      $('pzBoardMonth').textContent = monthName(b.month);
      list.innerHTML = b.top.length ? b.top.map((p, i) => `<li${me && p.name.toLowerCase() === me.toLowerCase() ? ' class="me"' : ''}>
        <b class="pz-rank-no">${i + 1}.</b><span class="pz-rank-name">${esc(p.name)}</span><span class="pz-rank-days">${p.days} Rätsel</span><b class="pz-rank-pts">${p.points}</b></li>`).join('')
        : '<li class="empty">Noch keine Einträge in diesem Monat.</li>';
    };
    const loadBoard = async () => {
      try {
        const r = await fetch(BOARD + '/board', { cache: 'no-store' });
        if (!r.ok) throw 0;
        showBoard(await r.json());
      } catch { const l = $('pzBoardList'); if (l) l.innerHTML = '<li class="empty">Die Rangliste ist gerade nicht erreichbar.</li>'; }
    };
    // Rangliste in der Rätsel-Box statt des Ergebnisses
    let boardView = false;
    const boardHtml = () => `
      <div class="pz-board">
        <div class="pz-board-head"><h3>Rangliste <span id="pzBoardMonth">${monthName(today().slice(0, 7))}</span></h3>
          <button type="button" class="btn ghost" id="pzBoardBack">← Zurück</button></div>
        <ol class="pz-board-list" id="pzBoardList"><li class="empty">Lädt…</li></ol>
        <p class="pz-note">Löse das Rätsel von heute und trag deinen Namen ein. 1. Versuch 6 Punkte, 2. Versuch 5 Punkte … 6. Versuch 1 Punkt. Jeden Monat geht es von vorne los.</p>
      </div>`;
    const rankForm = () => {
      if (!BOARD || !live || !state.won) return '';
      const sent = store.get('pzSent:' + day, null);
      if (sent) return `<div class="pz-sent-box"><p class="pz-sent">✓ Eingetragen als <b>${esc(sent.name)}</b> · +${sent.points} Punkte</p>
          <span class="pz-sent-btns"><button type="button" class="btn ghost pz-board-btn" id="pzBoardBtn">🏆 Monatliche Rangliste</button>
          <button type="button" class="btn ghost pz-board-btn" id="pzDuelBtn2">⚔️ 1v1-Modus</button></span></div>`;
      return `<form class="pz-rank" id="pzRank" autocomplete="off">
          <label class="visually-hidden" for="pzName">Dein Name für die Rangliste</label>
          <input type="text" id="pzName" maxlength="20" placeholder="Dein Name" value="${esc(store.get('pzName', ''))}">
          <button type="submit" class="btn pz-go">Eintragen</button>
          <p class="pz-rank-msg" id="pzRankMsg" aria-live="polite">Trag dich in die Rangliste ein: +${MAX + 1 - state.guesses.length} Punkte</p>
        </form>`;
    };
    // Wer schon einmal eingetragen war (Name und Schlüssel im Browser), wird nach dem Lösen automatisch eingetragen
    let autoDay = '';
    const autoRank = () => {
      const form = $('pzRank');
      if (!form || autoDay === day || !store.get('pzName', '') || !store.get('pzToken', '')) return;
      autoDay = day;
      form.requestSubmit();
    };
    const sendRank = async (e) => {
      e.preventDefault();
      const name = $('pzName').value.trim();
      const msg = $('pzRankMsg');
      if (name.length < 2) { msg.textContent = 'Bitte gib einen Namen mit mindestens 2 Zeichen ein.'; return; }
      const btn = e.target.querySelector('button');
      btn.disabled = true; msg.textContent = 'Wird eingetragen…';
      try {
        const r = await fetch(BOARD + '/submit', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ day, name, token: token(), guesses: state.guesses }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { msg.textContent = j.error || 'Das hat nicht geklappt. Versuch es später nochmal.'; btn.disabled = false; return; }
        store.set('pzName', j.name);
        store.set('pzSent:' + day, { name: j.name, points: j.points });
        render();
      } catch { msg.textContent = 'Keine Verbindung zur Rangliste. Versuch es später nochmal.'; btn.disabled = false; }
    };

    const share = () => {
      const row = state.guesses.map((g) => MARK[g.type]).join('');
      return `Retreax Cover-Rätsel ${fmtDay(day)} ${state.won ? state.guesses.length : 'X'}/${MAX}\n${row}\nhttps://retreax.de/#raetsel`;
    };

    // Rätsel-Leiste: ganz links heute, rechts daneben die vergangenen Tage, mit Stand aus dem Browser
    const archive = () => {
      const first = shift(today(), -ARCHIVE_DAYS) > START ? shift(today(), -ARCHIVE_DAYS) : START;
      const days = [];
      for (let d = today(); d >= first; d = shift(d, -1)) days.push(d);
      const box = $('pzArchive');
      box.hidden = days.length < 2; // nur heute: Leiste lohnt sich noch nicht
      if (box.hidden) return;
      $('pzArchiveList').innerHTML = days.map((d) => {
        const s = store.get('pz:' + d, null);
        const status = s && s.done ? (s.won ? 'won' : 'lost') : s && s.guesses && s.guesses.length ? 'open' : 'unplayed';
        const label = { won: 'Gelöst', lost: 'Nicht gelöst', open: 'Angefangen', unplayed: 'Offen' }[status];
        return `<li><button type="button" class="pz-day ${status}${d === day ? ' current' : ''}" data-day="${d}" aria-label="Rätsel ${d === today() ? 'von heute' : `vom ${fmtDay(d)}`}, ${label}">
          <b>${d === today() ? 'Heute' : fmtDay(d)}</b><span>${d === today() ? fmtDay(d) : fmtWeekday(d)}</span><i>${{ won: '✓', lost: '✗', open: '…', unplayed: '' }[status]}</i></button></li>`;
      }).join('');
    };

    const render = () => {
      draw();
      tries();
      $('pzHint').innerHTML = state.done ? '' : hint();
      $('pzForm').hidden = state.done;
      clearInterval(timer);
      const res = $('pzResult');
      res.hidden = !state.done;
      $('pzDuelBtn').hidden = !!duel;
      $('pzDuel').hidden = !duel;
      if (duel) {
        $('pzArchive').hidden = true;
        res.closest('.pz-side').classList.remove('board-mode');
        const D = window.rxDuel, opp = D.oppName(duel);
        $('pzDuel').innerHTML = `<p class="pz-lead">${D.head(duel)}</p>
          <dl class="pz-stats hl-score tl-score">
            <div><dt>Cover</dt><dd>${Math.min(dRound + 1, ROUNDS)}/${ROUNDS}</dd></div>
            <div><dt>Du</dt><dd>${dPoints}</dd></div>
            <div><dt>${opp}</dt><dd>${duel.opp.points}</dd></div>
          </dl>
          <p class="pz-note">${opp}: ${duel.opp.round >= ROUNDS ? 'fertig' : `Cover ${duel.opp.round + 1}/${ROUNDS}`}</p>`;
        const status = D.status(duel);
        if (status) { $('pzForm').hidden = true; res.hidden = false; }
        if (res.hidden) { res.innerHTML = ''; return; }
        const last = dRound >= ROUNDS - 1;
        const g = state.guesses.at(-1);
        res.innerHTML = `${state.done ? `<p class="pz-verdict">${state.won ? `Richtig! +${MAX + 1 - state.guesses.length} Punkte.` : 'Leider nicht erraten.'}</p>
          <p class="pz-answer"><a href="${esc(answer.url)}" target="_blank" rel="noopener">${esc(answer.title)}</a> <span class="year">${esc(answer.year)}</span>
            <span class="pill">${KIND[answer.kind]}</span>${answer.rating ? ` <span class="stars">${stars(answer.rating)}</span>` : ''}</p>` : ''}
          ${status || (last
            ? `<p class="pz-note tl-wait">Warte auf ${opp} ${D.dots}</p>`
            : '<div class="pz-actions"><button type="button" class="btn pz-go" id="pzNextDuel">Nächstes Cover</button></div>')}`;
        $('pzNextDuel')?.addEventListener('click', () => { if (state.done && dRound < ROUNDS - 1) { dRound++; duelCover(); } });
        return;
      }
      archive();
      res.closest('.pz-side').classList.toggle('board-mode', state.done && boardView);
      if (!state.done) return;
      if (boardView) {
        $('pzDuelBtn').hidden = true;
        res.innerHTML = boardHtml();
        $('pzBoardBack').addEventListener('click', () => { boardView = false; render(); });
        loadBoard();
        return;
      }
      const st = stats();
      res.innerHTML = `
        <div class="pz-top"><p class="pz-verdict">${state.won ? `Richtig! Geschafft mit ${state.guesses.length} von ${MAX} Versuchen.` : 'Leider nicht erraten.'}</p>${rankForm()}</div>
        <p class="pz-answer"><a href="${esc(answer.url)}" target="_blank" rel="noopener">${esc(answer.title)}</a> <span class="year">${esc(answer.year)}</span>
          <span class="pill">${KIND[answer.kind]}</span>${answer.rating ? ` <span class="stars" aria-label="Meine Bewertung: ${String(answer.rating).replace('.', ',')} von 5 Sternen">${stars(answer.rating)}</span>` : ''}</p>
        ${live ? '' : '<p class="pz-note">Archiv-Rätsel zählen nicht für deine Statistik und Streak.</p>'}
        <dl class="pz-stats">
          <div><dt>Gespielte Rätsel</dt><dd>${st.played}</dd></div>
          <div><dt>Ø Versuche</dt><dd>${avgTries(st)}</dd></div>
          <div><dt>Streak</dt><dd>🔥 ${st.streak}</dd></div>
          <div><dt>Längste Streak</dt><dd>🔥 ${st.best}</dd></div>
        </dl>
        <div class="pz-actions">
          <button type="button" class="btn pz-share" id="pzShare">Ergebnis teilen</button>
          <span class="pz-next">Neues Cover in <b id="pzClock" role="timer">${clock(untilMidnight())}</b></span>
        </div>`;
      // Countdown bis Mitternacht; danach direkt das neue Rätsel laden
      timer = setInterval(() => {
        const left = untilMidnight();
        const c = $('pzClock');
        if (c) c.textContent = clock(left);
        if (today() !== todayAtStart) { clearInterval(timer); todayAtStart = today(); if (live) open(todayAtStart); }
      }, 1000);
      $('pzRank')?.addEventListener('submit', sendRank);
      autoRank();
      $('pzBoardBtn')?.addEventListener('click', () => { boardView = true; render(); });
      // 1v1-Modus steht dann rechts neben der Rangliste statt darunter
      $('pzDuelBtn').hidden = !!$('pzDuelBtn2');
      $('pzDuelBtn2')?.addEventListener('click', () => window.rxDuel?.menu('cover'));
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
    let todayAtStart = today();

    // Rätsel eines Tages laden (heute oder aus dem Archiv)
    const open = async (d) => {
      // Geplantes Cover des Tages; lädt sein Bild nicht, das nächste aus der Reihenfolge
      const days = plan(list, fixed, d);
      const p = days[d];
      const planned = p && list.find((x) => itemKey(x) === itemKey(p));
      const options = [...new Set([planned, ...order(list, days, d)].filter(Boolean))].slice(0, 5);
      let a, im;
      for (const x of options) {
        try { im = await loadImg(x.poster); a = x; break; } catch {}
      }
      if (!im) return false;
      boardView = false;
      day = d; no = dayNo(d); answer = a; img = im; live = d === today();
      key = 'pz:' + d;
      state = store.get(key, { guesses: [], done: false, won: false });
      if (state.answer && state.answer !== answer.title) state = { guesses: [], done: false, won: false };
      state.answer = answer.title;
      $('pzMsg').textContent = '';
      $('pzInput').value = '';
      render();
      return true;
    };

    const guess = (type, text) => {
      if (state.done) return;
      if (duel) {
        if (pending || duel.end || duel.left) return;
        if (window.rxDuel.send({ t: 'guess', text, skip: type === 'skip' })) pending = { type, text };
        return;
      }
      const right = type === 'guess' && [answer.title, answer.alt, ...(answer.answers || [])].some((t) => t && norm(t) === norm(text));
      state.guesses.push({ type: right ? 'right' : type === 'skip' ? 'skip' : 'wrong', text });
      if (right) finish(true);
      else if (state.guesses.length >= MAX) finish(false);
      store.set(key, state);
      render();
    };

    // Eingabe mit Vorschlägen aus allen Titeln
    const input = $('pzInput');
    const sug = $('pzSug');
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
    $('pzArchiveList').addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-day]');
      if (!b) return;
      if (await open(b.dataset.day)) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // --- 1v1-Modus ---
    const duelCover = async () => {
      const c = duel.cards[dRound];
      try { img = await loadImg(c.poster); } catch { img = new Image(); }
      answer = { kind: c.kind, year: c.year, title: '', url: '' };
      state = { guesses: [], done: false, won: false };
      pending = null;
      $('pzMsg').textContent = ''; $('pzInput').value = '';
      render();
    };
    $('pzDuelBtn').addEventListener('click', () => window.rxDuel?.menu('cover'));
    window.rxDuel?.register('cover', $('gmCover'), {
      start: (d) => { duel = d; dRound = 0; dPoints = 0; clearInterval(timer); duelCover(); },
      msg: (m) => {
        if (m.t !== 'guessed' || !duel || !pending) return;
        state.guesses.push({ type: m.right ? 'right' : pending.type === 'skip' ? 'skip' : 'wrong', text: pending.text });
        pending = null;
        dPoints = m.points;
        if (m.done) { state.done = true; state.won = m.right; answer = m.answer; }
        render();
      },
      redraw: () => duel && render(),
      solo: () => { duel = null; pending = null; open(today()); }
    });

    if (await open(today())) section.hidden = false;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
