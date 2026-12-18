// Minigame "Timeline": vier Cover nach Erscheinungsjahr ordnen, vom ältesten zum neuesten.
// 5 Runden, pro richtig platziertem Cover ein Punkt (höchstens 20). Der Highscore bleibt im Browser.
// 1v1: zufälligen Gegner suchen oder per Link einladen. Beide bekommen dieselben Cover, der Server
// (rangliste/src/duel.js) kennt die Jahre und wertet aus; wer nach 5 Runden mehr Punkte hat, gewinnt.
(() => {
  const $ = (id) => document.getElementById(id);
  const ROUNDS = 5, N = 4;
  const API = 'https://retreax-rangliste.rangliste.workers.dev';
  const WS = API.replace(/^http/, 'ws');
  const KIND = { film: 'Film', series: 'Serie', game: 'Game', anime: 'Anime' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const myName = () => store.get('duelName', '') || store.get('pzName', '') || '';
  // Kennung dieses Browsers, damit man in der Warteschlange nicht gegen sich selbst landet
  const myId = () => { let id = store.get('duelId', ''); if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('duelId', id); } return id; };

  async function init() {
    const box = $('gmTL');
    if (!box || !window.rxPool) return;
    const list = (await window.rxPool)
      .map((x) => ({ ...x, y: parseInt(x.year, 10) }))
      .filter((x) => x.y >= 1900 && x.y <= 2100);
    if (new Set(list.map((x) => x.y)).size < 12) return; // zu wenig verschiedene Jahre

    // view: 'solo' | 'menu' | 'search' | 'host' | 'join' | 'duel'
    let view = 'solo', round, points, rows, items, order, checked, used;
    let ws = null, ping = null, code = '', msg = '';
    let duel = null; // { you, names, rounds, opp: { round, points }, end, left, oppAgain, meAgain }
    const best = () => store.get('tlBest', 0);

    // Vier Cover mit verschiedenen Jahren, möglichst noch nicht in diesem Spiel gezeigt
    const deal = () => {
      const pick = [];
      for (const x of shuffle([...list])) {
        if (pick.length === N) break;
        if (used.has(x) || pick.some((p) => p.y === x.y)) continue;
        pick.push(x);
      }
      for (const x of pick) used.add(x);
      return pick;
    };
    const sortedYears = () => items.map((x) => x.y).sort((a, b) => a - b);
    // Ist das Cover an der vom Spieler gewählten Stelle richtig?
    const rightAt = (i) => sortedYears()[order.indexOf(i)] === items[i].y;

    const cardsHtml = () => `
      <div class="tl-row">
        ${items.map((x, i) => {
          const n = order.indexOf(i) + 1;
          const cls = checked ? (rightAt(i) ? ' right' : ' wrong') : n ? ' picked' : '';
          return `<button type="button" class="tl-card${cls}" data-i="${i}" ${checked ? 'disabled' : ''} aria-label="${esc(x.title)}${n ? `, Platz ${n}` : ''}">
            <span class="tl-img"><img src="${esc(x.poster)}" alt="" onerror="this.remove()">${n ? `<b class="tl-no">${n}</b>` : ''}</span>
            <span class="tl-title">${esc(x.title)}</span>
            <span class="hl-meta"><span class="pill">${KIND[x.kind] || ''}</span></span>
            <span class="tl-year">${checked ? x.y : '????'}</span>
          </button>`;
        }).join('')}
      </div>`;
    const checkButtons = () => `
      <div class="pz-actions">
        <button type="button" class="btn pz-go" data-act="check" ${order.length < N ? 'disabled' : ''}>Prüfen</button>
        <button type="button" class="btn ghost" data-act="reset" ${order.length ? '' : 'disabled'}>Zurücksetzen</button>
      </div>`;
    const lastRow = () => `<p class="pz-verdict">${rows.at(-1).filter(Boolean).length} von ${N} richtig${rows.at(-1).every(Boolean) ? ' 🎉' : ''}</p>`;
    const nameField = () => `
      <label class="tl-name">Dein Name
        <input id="tlName" maxlength="20" autocomplete="nickname" placeholder="z. B. Retreax" value="${esc(myName())}">
      </label>`;

    const renderSolo = () => {
      const done = checked && round >= ROUNDS;
      box.innerHTML = `${cardsHtml()}
        <div class="hl-side">
          <p class="pz-lead">Wann ist was erschienen? Tippe die Cover in der richtigen Reihenfolge an, <b>vom ältesten zum neuesten</b>. Nochmal tippen nimmt die Auswahl zurück.</p>
          <dl class="pz-stats hl-score tl-score">
            <div><dt>Runde</dt><dd>${Math.min(round, ROUNDS)}/${ROUNDS}</dd></div>
            <div><dt>Punkte</dt><dd>${points}</dd></div>
            <div><dt>Highscore</dt><dd>🔥 ${best()}</dd></div>
          </dl>
          <button type="button" class="btn ghost tl-duel-btn" data-act="menu">⚔️ 1v1 spielen</button>
        </div>
        <div class="tl-act">
          ${checked ? `${lastRow()}
            ${done ? `
              <p class="pz-note">Fertig! ${points} von ${ROUNDS * N} Punkten.${points > 0 && points === best() ? ' Neuer Highscore! 🔥' : ''}</p>
              <div class="pz-actions">
                <button type="button" class="btn pz-go" data-act="again">Nochmal</button>
                <button type="button" class="btn ghost" data-act="share">Ergebnis teilen</button>
              </div>` : `
              <div class="pz-actions"><button type="button" class="btn pz-go" data-act="next">Nächste Runde</button></div>`}` : checkButtons()}
        </div>`;
    };

    const lobby = (inner) => { box.innerHTML = `<div class="tl-lobby"><h3>⚔️ Timeline 1v1</h3>${inner}${msg ? `<p class="pz-rank-msg">${esc(msg)}</p>` : ''}</div>`; };
    const renderLobby = () => {
      if (view === 'menu') lobby(`
        <p class="pz-lead">Ihr bekommt beide dieselben Cover: 5 Runden mit je 4 Covern. Wer am Ende mehr richtig sortiert hat, gewinnt.</p>
        ${nameField()}
        <div class="pz-actions">
          <button type="button" class="btn pz-go" data-act="search">🎲 Zufälligen Gegner suchen</button>
          <button type="button" class="btn pz-go" data-act="host">🔗 Freund einladen</button>
        </div>
        <button type="button" class="btn ghost" data-act="solo">← Zurück zum Solo</button>`);
      if (view === 'join') lobby(`
        <p class="pz-lead">Du wurdest zu einem Duell eingeladen! Ihr bekommt beide dieselben Cover, wer nach 5 Runden mehr richtig hat, gewinnt.</p>
        ${nameField()}
        <div class="pz-actions">
          <button type="button" class="btn pz-go" data-act="join">Beitreten</button>
          <button type="button" class="btn ghost" data-act="solo">Abbrechen</button>
        </div>`);
      if (view === 'search') lobby(`
        <p class="pz-lead tl-wait">Suche Gegner <span class="tl-dots"><i></i><i></i><i></i></span></p>
        <p class="pz-note">Sobald noch jemand sucht, geht es los. Niemand da? Lade einfach einen Freund ein.</p>
        <div class="pz-actions">
          <button type="button" class="btn pz-go" data-act="host">🔗 Freund einladen</button>
          <button type="button" class="btn ghost" data-act="menu">Abbrechen</button>
        </div>`);
      if (view === 'host') lobby(`
        <p class="pz-lead">Schick diesen Link an deinen Gegner. Sobald er ihn öffnet, geht es los.</p>
        <div class="tl-link"><input id="tlLink" readonly value="${esc(location.origin + location.pathname + '#tl-' + code)}">
          <button type="button" class="btn pz-go" data-act="copy">Kopieren</button></div>
        <p class="pz-lead tl-wait">Warte auf deinen Gegner <span class="tl-dots"><i></i><i></i><i></i></span></p>
        <button type="button" class="btn ghost" data-act="menu">Abbrechen</button>`);
    };

    const renderDuel = () => {
      const d = duel, me = d.you, opp = 1 - me;
      const doneMe = round >= ROUNDS && checked;
      const oppTile = `<div><dt>${esc(d.names[opp])}</dt><dd>${d.opp.points}</dd></div>`;
      let act;
      if (d.left && !d.end) act = `<p class="pz-verdict">${esc(d.names[opp])} hat das Duell verlassen.</p>
        <div class="pz-actions"><button type="button" class="btn pz-go" data-act="menu">Neues Duell</button><button type="button" class="btn ghost" data-act="solo">Zurück zum Solo</button></div>`;
      else if (d.end) {
        const [a, b] = [d.end[me], d.end[opp]];
        const head = a > b ? 'Du hast gewonnen! 🏆' : a < b ? `${esc(d.names[opp])} hat gewonnen.` : 'Unentschieden! 🤝';
        act = `${lastRow()}<p class="pz-verdict tl-final">${head} <span>${a} : ${b}</span></p>
          ${d.left ? `<p class="pz-note">${esc(d.names[opp])} ist nicht mehr da.</p>` : d.meAgain ? `<p class="pz-note">Warte, ob ${esc(d.names[opp])} auch nochmal will …</p>` : d.oppAgain ? `<p class="pz-note">${esc(d.names[opp])} will eine Revanche!</p>` : ''}
          <div class="pz-actions">
            ${d.left || d.meAgain ? '' : '<button type="button" class="btn pz-go" data-act="rematch">Revanche</button>'}
            <button type="button" class="btn ghost" data-act="solo">Zurück zum Solo</button>
          </div>`;
      } else if (checked) act = `${lastRow()}${doneMe
        ? `<p class="pz-note tl-wait">Warte auf ${esc(d.names[opp])} (Runde ${Math.min(d.opp.round + 1, ROUNDS)}/${ROUNDS}) <span class="tl-dots"><i></i><i></i><i></i></span></p>`
        : '<div class="pz-actions"><button type="button" class="btn pz-go" data-act="dnext">Nächste Runde</button></div>'}`;
      else act = checkButtons();
      box.innerHTML = `${cardsHtml()}
        <div class="hl-side">
          <p class="pz-lead"><b>⚔️ Du gegen ${esc(d.names[opp])}</b><br>Tippe die Cover vom ältesten zum neuesten an. Wer nach ${ROUNDS} Runden mehr Punkte hat, gewinnt.</p>
          <dl class="pz-stats hl-score tl-score">
            <div><dt>Runde</dt><dd>${Math.min(round, ROUNDS)}/${ROUNDS}</dd></div>
            <div><dt>Du</dt><dd>${points}</dd></div>
            ${oppTile}
          </dl>
          <p class="pz-note">${esc(d.names[opp])}: ${d.opp.round >= ROUNDS ? 'fertig' : `Runde ${d.opp.round + 1}/${ROUNDS}`}</p>
        </div>
        <div class="tl-act">${act}</div>`;
    };

    const render = () => (view === 'solo' ? renderSolo() : view === 'duel' ? renderDuel() : renderLobby());

    const newRound = () => { items = deal(); order = []; checked = false; render(); };
    const start = () => { round = 1; points = 0; rows = []; used = new Set(); newRound(); };

    // --- Verbindung zum Server ---
    const hangUp = () => {
      clearInterval(ping); ping = null;
      if (ws) { const w = ws; ws = null; try { w.close(1000); } catch {} }
    };
    const saveName = () => {
      const v = ($('tlName')?.value || '').trim();
      if (v.length < 2) { msg = 'Bitte gib einen Namen mit mindestens 2 Zeichen ein.'; render(); return null; }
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
        if (view === 'search' || view === 'host') { view = 'menu'; msg = 'Die Verbindung ist abgebrochen. Versuch es nochmal.'; render(); }
        if (view === 'duel' && duel && !duel.left) { duel.left = true; render(); }
      };
      ping = setInterval(() => { try { w.send('{"t":"ping"}'); } catch {} }, 25000);
    };
    const enterRoom = (c, name) => {
      code = c;
      connect(`/duel/room/${c}?name=${encodeURIComponent(name)}`, (m) => {
        if (m.t === 'error') { hangUp(); view = 'menu'; msg = m.msg; render(); }
        if (m.t === 'start') {
          duel = { you: m.you, names: m.names, rounds: m.rounds, opp: { round: 0, points: 0 }, end: null, left: false, oppAgain: false, meAgain: false };
          view = 'duel'; msg = ''; round = 1; points = 0; rows = [];
          items = duel.rounds[0].map((x) => ({ ...x })); order = []; checked = false;
          if (location.hash.startsWith('#tl-')) history.replaceState(null, '', location.pathname + location.search);
          render();
        }
        if (!duel || view !== 'duel') return;
        if (m.t === 'result') {
          m.years.forEach((y, i) => { items[i].y = y; });
          checked = true;
          rows.push(order.map((i) => rightAt(i)));
          points = m.points;
          render();
        }
        if (m.t === 'opp') { duel.opp = { round: m.round, points: m.points }; render(); }
        if (m.t === 'end') { duel.end = m.points; render(); }
        if (m.t === 'left') { duel.left = true; render(); }
        if (m.t === 'again') { duel.oppAgain = true; render(); }
      });
    };

    box.addEventListener('click', async (e) => {
      const card = e.target.closest('.tl-card');
      if (card && !checked && (view === 'solo' || view === 'duel')) {
        const i = +card.dataset.i;
        const at = order.indexOf(i);
        if (at >= 0) order.splice(at, 1); else if (order.length < N) order.push(i);
        return render();
      }
      const b = e.target.closest('[data-act]');
      const act = b?.dataset.act;
      if (!act) return;
      if (act === 'reset') { order = []; render(); }
      if (act === 'check' && order.length === N) {
        if (view === 'duel') {
          if (!ws) return;
          b.disabled = true;
          ws.send(JSON.stringify({ t: 'check', order }));
          return;
        }
        checked = true;
        const row = order.map((i) => rightAt(i));
        rows.push(row);
        points += row.filter(Boolean).length;
        if (round >= ROUNDS && points > best()) store.set('tlBest', points);
        render();
      }
      if (act === 'next') { round++; newRound(); }
      if (act === 'dnext') { round++; items = duel.rounds[round - 1].map((x) => ({ ...x })); order = []; checked = false; render(); }
      if (act === 'again') start();
      if (act === 'menu') { hangUp(); duel = null; view = 'menu'; msg = ''; render(); }
      if (act === 'solo') { hangUp(); duel = null; view = 'solo'; msg = ''; start(); }
      if (act === 'search') {
        const name = saveName(); if (!name) return;
        view = 'search'; msg = ''; render();
        connect(`/duel/queue?name=${encodeURIComponent(name)}&id=${encodeURIComponent(myId())}`, (m) => {
          if (m.t === 'match') enterRoom(m.code, name);
        });
      }
      if (act === 'host') {
        let name = myName() || 'Gast';
        if ($('tlName')) { name = saveName(); if (!name) return; }
        hangUp();
        try {
          const r = await fetch(`${API}/duel/new`);
          const c = (await r.json()).code;
          if (!c) throw new Error();
          view = 'host'; msg = ''; code = c; render();
          enterRoom(c, name);
        } catch { view = 'menu'; msg = 'Der Server ist gerade nicht erreichbar. Versuch es später nochmal.'; render(); }
      }
      if (act === 'join') { const name = saveName(); if (!name) return; msg = ''; enterRoom(code, name); }
      if (act === 'copy') {
        try { await navigator.clipboard.writeText($('tlLink').value); b.textContent = 'Kopiert!'; }
        catch { $('tlLink').select(); b.textContent = 'Markiert'; }
        setTimeout(() => { b.textContent = 'Kopieren'; }, 2000);
      }
      if (act === 'rematch' && ws) { duel.meAgain = true; ws.send('{"t":"again"}'); render(); }
      if (act === 'share') {
        const text = `Retreax Timeline: ${points}/${ROUNDS * N} Punkte\n${rows.map((r) => r.map((ok) => ok ? '🟩' : '🟥').join('')).join('\n')}\nhttps://retreax.de/#raetsel`;
        try {
          if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ text });
          else { await navigator.clipboard.writeText(text); b.textContent = 'Kopiert!'; }
        } catch { b.textContent = 'Kopieren nicht möglich'; }
        setTimeout(() => { b.textContent = 'Ergebnis teilen'; }, 2000);
      }
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'tlName') box.querySelector('.tl-lobby .pz-go')?.click(); });

    start();
    window.rxGame?.ready('tl');

    // Einladungs-Link: retreax.de/#tl-CODE öffnet direkt die Timeline mit "Beitreten"
    const invite = (location.hash.match(/^#tl-([A-Z0-9]{5})$/i) || [])[1];
    if (invite) {
      code = invite.toUpperCase(); view = 'join'; render();
      window.rxGame?.show?.('tl');
      const sec = $('raetsel');
      const go = () => sec?.scrollIntoView({ block: 'start' });
      if (sec?.hidden) { const t = setInterval(() => { if (!sec.hidden) { clearInterval(t); go(); } }, 200); setTimeout(() => clearInterval(t), 10000); } else go();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
