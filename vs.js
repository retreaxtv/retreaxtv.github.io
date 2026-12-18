// 1v1-Modus für alle Minigames: Name, Gegnersuche, Einladungs-Link und die Verbindung zum Server
// (rangliste/src/duel.js). Jedes Spiel meldet sich mit rxDuel.register(...) an und übernimmt ab "start".
(() => {
  const API = 'https://retreax-rangliste.rangliste.workers.dev';
  const WS = API.replace(/^http/, 'ws');
  const NAMES = { tl: 'Timeline', cover: 'Cover-Rätsel', hl: 'Higher or Lower' };
  const RULES = {
    tl: 'Ihr bekommt beide dieselben Cover: 5 Runden mit je 4 Covern. Wer am Ende mehr richtig sortiert hat, gewinnt.',
    cover: 'Ihr bekommt beide dieselben 5 Cover aus meinen Reviews. 1. Versuch 6 Punkte, 2. Versuch 5 Punkte … 6. Versuch 1 Punkt. Wer am Ende mehr Punkte hat, gewinnt.',
    hl: 'Ihr bekommt beide dieselben Cover. Es geht so lange, bis einer falsch liegt und der andere mehr Punkte hat.'
  };
  const KINDS = [['film', 'Filme'], ['series', 'Serien'], ['game', 'Games'], ['anime', 'Anime']];
  const kindNames = (ks) => KINDS.filter(([k]) => ks.includes(k)).map(([, l]) => l).join(', ');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const myName = () => store.get('duelName', '') || store.get('pzName', '') || '';
  // Kennung dieses Browsers, damit man in der Warteschlange nicht gegen sich selbst landet
  const myId = () => { let id = store.get('duelId', ''); if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('duelId', id); } return id; };

  const games = {}; // g → { panel, lobby, start, msg, redraw, solo }
  let duel = null; // { game, you, names, cards, opp: { round, points, out }, end, left, meAgain, oppAgain }
  let ws = null, ping = null, cur = null, view = '', code = '', note = '';
  // Beim Einladen gewählte Kategorien (bleiben im Browser gespeichert)
  let kinds = store.get('duelKinds', KINDS.map(([k]) => k));

  const hangUp = () => {
    clearInterval(ping); ping = null;
    if (ws) { const w = ws; ws = null; try { w.close(1000); } catch {} }
  };
  // Lobby über dem Spiel ein- und ausblenden
  const showLobby = (on) => { for (const g of Object.values(games)) g.panel.classList.toggle('vs-on', on && g === games[cur]); };

  const render = () => {
    const g = games[cur];
    if (!g) return;
    const field = `<label class="tl-name">Dein Name<input id="vsName" maxlength="20" autocomplete="nickname" placeholder="z. B. Retreax" value="${esc(myName())}"></label>`;
    const dots = '<span class="tl-dots"><i></i><i></i><i></i></span>';
    const inner = {
      menu: `<p class="pz-lead">${RULES[cur]}</p>${field}
        <div class="pz-actions">
          <button type="button" class="btn pz-go" data-vs="search">🎲 Zufälligen Gegner suchen</button>
          <button type="button" class="btn pz-go" data-vs="host">🔗 Freund einladen</button>
        </div>
        <button type="button" class="btn ghost" data-vs="exit">← Zurück</button>`,
      join: `<p class="pz-lead">Du wurdest zu einem Duell eingeladen! ${RULES[cur]}</p>${field}
        <div class="pz-actions">
          <button type="button" class="btn pz-go" data-vs="join">Beitreten</button>
          <button type="button" class="btn ghost" data-vs="exit">Abbrechen</button>
        </div>`,
      search: `<p class="pz-lead tl-wait">Suche Gegner ${dots}</p>
        <p class="pz-note">Sobald noch jemand sucht, geht es los. Niemand da? Lade einfach einen Freund ein.</p>
        <div class="pz-actions">
          <button type="button" class="btn pz-go" data-vs="host">🔗 Freund einladen</button>
          <button type="button" class="btn ghost" data-vs="menu">Abbrechen</button>
        </div>`,
      setup: `<p class="pz-lead">Welche Kategorien sollen im Duell vorkommen? Tippe an, was du drin haben willst.</p>
        <div class="vs-kinds" role="group" aria-label="Kategorien">${KINDS.map(([k, l]) => `<label class="vs-kind" data-kind="${k}"><input type="checkbox" value="${k}" ${kinds.includes(k) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <div class="pz-actions">
          <button type="button" class="btn pz-go" data-vs="create">🔗 Link erstellen</button>
          <button type="button" class="btn ghost" data-vs="menu">Zurück</button>
        </div>`,
      host: `<p class="pz-lead">Schick diesen Link an deinen Gegner. Sobald er ihn öffnet, geht es los.</p>
        <div class="tl-link"><input id="vsLink" readonly value="${esc(location.origin + location.pathname + '#' + cur + '-' + code)}">
          <button type="button" class="btn pz-go" data-vs="copy">Kopieren</button></div>
        <p class="pz-note">Kategorien: ${kindNames(kinds)}</p>
        <p class="pz-lead tl-wait">Warte auf deinen Gegner ${dots}</p>
        <button type="button" class="btn ghost" data-vs="menu">Abbrechen</button>`
    }[view];
    g.lobby.innerHTML = `<h3>⚔️ ${NAMES[cur]} · 1v1-Modus</h3>${inner}${note ? `<p class="pz-rank-msg">${esc(note)}</p>` : ''}`;
    showLobby(true);
  };

  const saveName = () => {
    const v = (document.getElementById('vsName')?.value || '').trim();
    if (v.length < 2) { note = 'Bitte gib einen Namen mit mindestens 2 Zeichen ein.'; render(); return null; }
    store.set('duelName', v);
    return v;
  };
  const connect = (path, onMsg) => {
    hangUp();
    const w = new WebSocket(`${WS}${path}`);
    ws = w;
    w.onmessage = (e) => { if (ws !== w) return; let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
    w.onclose = () => {
      if (ws !== w) return;
      ws = null; clearInterval(ping);
      if (view === 'search' || view === 'host' || view === 'join') { view = 'menu'; note = 'Die Verbindung ist abgebrochen. Versuch es nochmal.'; render(); }
      else if (view === 'game' && duel && !duel.left) { duel.left = true; games[cur]?.redraw(); }
    };
    ping = setInterval(() => { try { w.send('{"t":"ping"}'); } catch {} }, 25000);
  };
  const enterRoom = (c, name, ks) => {
    code = c;
    const g = cur;
    connect(`/duel/room/${c}?game=${g}&name=${encodeURIComponent(name)}${ks ? '&kinds=' + ks.join(',') : ''}`, (m) => {
      if (m.t === 'error') { hangUp(); view = 'menu'; note = m.msg; render(); return; }
      if (m.t === 'wait') return;
      const G = games[g];
      if (m.t === 'start') {
        view = 'game'; note = '';
        showLobby(false);
        G.lobby.innerHTML = '';
        if (location.hash.startsWith('#' + g + '-')) history.replaceState(null, '', location.pathname + location.search);
        duel = { ...m, opp: { round: 0, points: 0, out: false }, end: null, left: false, meAgain: false, oppAgain: false };
        return G.start(duel);
      }
      if (!duel) return;
      if (m.t === 'opp') duel.opp = { round: m.round, points: m.points, out: m.out };
      else if (m.t === 'end') duel.end = m.points;
      else if (m.t === 'left') duel.left = true;
      else if (m.t === 'again') duel.oppAgain = true;
      else return G.msg(m);
      G.redraw();
    });
  };

  // Reichen die Cover der gewählten Kategorien für das Spiel? (gleiche Grenzen wie auf dem Server)
  const enough = async (g, ks) => {
    const list = (await window.rxPool).filter((x) => ks.includes(x.kind));
    if (g === 'cover') return list.length >= 5;
    if (g === 'hl') { const r = list.filter((x) => x.rating && !x.dropped); return r.length >= 20 && new Set(r.map((x) => x.rating)).size > 1; }
    const years = new Set(list.map((x) => parseInt(x.year, 10)).filter((y) => y >= 1900 && y <= 2100));
    return list.length >= 20 && years.size >= 8;
  };

  const open = (g, v) => {
    if (cur && cur !== g) leave();
    cur = g; view = v; note = '';
    render();
    games[g].panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  // Duell beenden und zum normalen Spiel zurück
  const leave = () => {
    hangUp();
    const g = games[cur];
    view = ''; duel = null; showLobby(false);
    if (g) { g.lobby.innerHTML = ''; g.solo(); }
  };

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-vs]');
    if (!b || !cur) return;
    const act = b.dataset.vs;
    if (act === 'exit') return leave();
    if (act === 'again' && ws && duel) { duel.meAgain = true; ws.send('{"t":"again"}'); games[cur]?.redraw(); return; }
    if (act === 'menu') { hangUp(); open(cur, 'menu'); }
    if (act === 'search') {
      const name = saveName(); if (!name) return;
      const g = cur;
      view = 'search'; note = ''; render();
      connect(`/duel/queue?game=${g}&name=${encodeURIComponent(name)}&id=${encodeURIComponent(myId())}`, (m) => {
        if (m.t === 'match') enterRoom(m.code, name);
      });
    }
    if (act === 'host') {
      if (document.getElementById('vsName') && !saveName()) return;
      hangUp();
      view = 'setup'; note = ''; render();
    }
    if (act === 'create') {
      const name = myName() || 'Gast';
      const ks = [...document.querySelectorAll('.vs-kind input:checked')].map((i) => i.value);
      if (!ks.length) { note = 'Wähl mindestens eine Kategorie aus.'; return render(); }
      kinds = ks; store.set('duelKinds', ks);
      if (!(await enough(cur, ks))) { note = `In ${kindNames(ks)} gibt es zu wenige Cover für dieses Spiel. Nimm noch eine Kategorie dazu.`; return render(); }
      try {
        const r = await fetch(`${API}/duel/new`);
        const c = (await r.json()).code;
        if (!c) throw new Error();
        view = 'host'; note = ''; code = c; render();
        enterRoom(c, name, ks);
      } catch { view = 'setup'; note = 'Der Server ist gerade nicht erreichbar. Versuch es später nochmal.'; render(); }
    }
    if (act === 'join') { const name = saveName(); if (!name) return; note = ''; enterRoom(code, name); }
    if (act === 'copy') {
      try { await navigator.clipboard.writeText(document.getElementById('vsLink').value); b.textContent = 'Kopiert!'; }
      catch { document.getElementById('vsLink').select(); b.textContent = 'Markiert'; }
      setTimeout(() => { b.textContent = 'Kopieren'; }, 2000);
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'vsName') e.target.closest('.vs-lobby')?.querySelector('.pz-go')?.click(); });

  // Einladungs-Link: retreax.de/#tl-CODE öffnet direkt das Spiel mit "Beitreten"
  const invite = (only) => {
    const inv = location.hash.match(/^#(tl|cover|hl)-([A-Z0-9]{5})$/i);
    if (!inv) return;
    const g = inv[1].toLowerCase();
    if (!games[g] || (only && only !== g)) return;
    if (view === 'game' || ((view === 'host' || view === 'search') && cur === g)) return;
    hangUp();
    open(g, 'join');
    code = inv[2].toUpperCase();
    window.rxGame?.show?.(g);
    const sec = document.getElementById('raetsel');
    const go = () => sec?.scrollIntoView({ block: 'start' });
    if (sec?.hidden) { const t = setInterval(() => { if (!sec.hidden) { clearInterval(t); go(); } }, 200); setTimeout(() => clearInterval(t), 10000); } else go();
  };
  window.addEventListener('hashchange', () => invite());

  window.rxDuel = {
    // panel: Bereich des Spiels; start(m) / msg(m): Nachrichten im Duell; solo(): zurück zum normalen Spiel
    register(g, panel, { start, msg, redraw, solo }) {
      const lobby = document.createElement('div');
      lobby.className = 'vs-lobby tl-lobby';
      panel.prepend(lobby);
      games[g] = { panel, lobby, start, msg, redraw, solo };
      invite(g);
    },
    menu: (g) => open(g, 'menu'),
    send: (m) => { if (ws) ws.send(JSON.stringify(m)); return !!ws; },
    leave,
    // Anzeige oben im Duell: "Du gegen X"
    head: (d) => `<b>⚔️ Du gegen ${esc(d.names[1 - d.you])}</b>${d.kinds && d.kinds.length < KINDS.length ? ` <span class="vs-only">· nur ${kindNames(d.kinds)}</span>` : ''}`,
    oppName: (d) => esc(d.names[1 - d.you]),
    // Ende des Duells oder Gegner weg: Ergebnis und Knöpfe; sonst ''
    status(d) {
      const opp = esc(d.names[1 - d.you]);
      if (d.left && !d.end) return `<p class="pz-verdict">${opp} hat das Duell verlassen.</p>
        <div class="pz-actions"><button type="button" class="btn pz-go" data-vs="menu">Neues Duell</button><button type="button" class="btn ghost" data-vs="exit">Zurück</button></div>`;
      if (!d.end) return '';
      const [a, b] = [d.end[d.you], d.end[1 - d.you]];
      const head = a > b ? 'Du hast gewonnen! 🏆' : a < b ? `${opp} hat gewonnen.` : 'Unentschieden! 🤝';
      return `<p class="pz-verdict tl-final">${head} <span>${a} : ${b}</span></p>
        ${d.left ? `<p class="pz-note">${opp} ist nicht mehr da.</p>` : d.meAgain ? `<p class="pz-note">Warte, ob ${opp} auch nochmal will …</p>` : d.oppAgain ? `<p class="pz-note">${opp} will eine Revanche!</p>` : ''}
        <div class="pz-actions">
          ${d.left || d.meAgain ? '' : '<button type="button" class="btn pz-go" data-vs="again">Revanche</button>'}
          <button type="button" class="btn ghost" data-vs="exit">Zurück</button>
        </div>`;
    },
    dots: '<span class="tl-dots"><i></i><i></i><i></i></span>'
  };
})();
