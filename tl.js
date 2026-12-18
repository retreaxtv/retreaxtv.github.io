// Minigame "Timeline": vier Cover nach Erscheinungsjahr ordnen, vom ältesten zum neuesten.
// 5 Runden, pro richtig platziertem Cover ein Punkt (höchstens 20). Der Highscore bleibt im Browser.
// 1v1-Modus über vs.js: beide bekommen dieselben Cover, der Server kennt die Jahre und wertet aus.
(() => {
  const $ = (id) => document.getElementById(id);
  const ROUNDS = 5, N = 4;
  const KIND = { film: 'Film', series: 'Serie', game: 'Game', anime: 'Anime' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  async function init() {
    const panel = $('gmTL'), box = $('tlBody');
    if (!box || !window.rxPool) return;
    const list = (await window.rxPool)
      .map((x) => ({ ...x, y: parseInt(x.year, 10) }))
      .filter((x) => x.y >= 1900 && x.y <= 2100);
    if (new Set(list.map((x) => x.y)).size < 12) return; // zu wenig verschiedene Jahre

    let round, points, rows, items, order, checked, used, waiting = false;
    let duel = null; // im 1v1-Modus das Duell aus vs.js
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
        <button type="button" class="btn pz-go" data-act="check" ${order.length < N || waiting ? 'disabled' : ''}>Prüfen</button>
        <button type="button" class="btn ghost" data-act="reset" ${order.length ? '' : 'disabled'}>Zurücksetzen</button>
      </div>`;
    const lastRow = () => `<p class="pz-verdict">${rows.at(-1).filter(Boolean).length} von ${N} richtig${rows.at(-1).every(Boolean) ? ' 🎉' : ''}</p>`;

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
          <button type="button" class="btn ghost tl-duel-btn" data-act="duel">⚔️ 1v1-Modus</button>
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

    const renderDuel = () => {
      const d = duel, D = window.rxDuel, opp = D.oppName(d);
      const status = D.status(d);
      let act;
      if (status) act = (checked ? lastRow() : '') + status;
      else if (checked) act = lastRow() + (round >= ROUNDS
        ? `<p class="pz-note tl-wait">Warte auf ${opp} (Runde ${Math.min(d.opp.round + 1, ROUNDS)}/${ROUNDS}) ${D.dots}</p>`
        : '<div class="pz-actions"><button type="button" class="btn pz-go" data-act="dnext">Nächste Runde</button></div>');
      else act = checkButtons();
      box.innerHTML = `${cardsHtml()}
        <div class="hl-side">
          <p class="pz-lead">${D.head(d)}<br>Tippe die Cover vom ältesten zum neuesten an. Wer nach ${ROUNDS} Runden mehr Punkte hat, gewinnt.</p>
          <dl class="pz-stats hl-score tl-score">
            <div><dt>Runde</dt><dd>${Math.min(round, ROUNDS)}/${ROUNDS}</dd></div>
            <div><dt>Du</dt><dd>${points}</dd></div>
            <div><dt>${opp}</dt><dd>${d.opp.points}</dd></div>
          </dl>
          <p class="pz-note">${opp}: ${d.opp.round >= ROUNDS ? 'fertig' : `Runde ${d.opp.round + 1}/${ROUNDS}`}</p>
        </div>
        <div class="tl-act">${act}</div>`;
    };

    const render = () => (duel ? renderDuel() : renderSolo());
    const newRound = () => { items = deal(); order = []; checked = false; render(); };
    const start = () => { duel = null; round = 1; points = 0; rows = []; used = new Set(); newRound(); };
    const duelRound = () => { items = duel.cards[round - 1].map((x) => ({ ...x })); order = []; checked = false; waiting = false; render(); };

    box.addEventListener('click', async (e) => {
      const card = e.target.closest('.tl-card');
      if (card && !checked) {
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
        if (duel) { if (!waiting && window.rxDuel.send({ t: 'check', order })) { waiting = true; render(); } return; }
        checked = true;
        const row = order.map((i) => rightAt(i));
        rows.push(row);
        points += row.filter(Boolean).length;
        if (round >= ROUNDS && points > best()) store.set('tlBest', points);
        render();
      }
      if (act === 'next') { round++; newRound(); }
      if (act === 'dnext') { round++; duelRound(); }
      if (act === 'again') start();
      if (act === 'duel') window.rxDuel?.menu('tl');
      if (act === 'share') {
        const text = `Retreax Timeline: ${points}/${ROUNDS * N} Punkte\n${rows.map((r) => r.map((ok) => ok ? '🟩' : '🟥').join('')).join('\n')}\nhttps://retreax.de/#raetsel`;
        try {
          if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ text });
          else { await navigator.clipboard.writeText(text); b.textContent = 'Kopiert!'; }
        } catch { b.textContent = 'Kopieren nicht möglich'; }
        setTimeout(() => { b.textContent = 'Ergebnis teilen'; }, 2000);
      }
    });

    start();
    window.rxGame?.ready('tl');
    window.rxDuel?.register('tl', panel, {
      start: (d) => { duel = d; round = 1; points = 0; rows = []; duelRound(); },
      msg: (m) => {
        if (m.t !== 'result' || !duel) return;
        m.years.forEach((y, i) => { items[i].y = y; });
        checked = true; waiting = false;
        rows.push(order.map((i) => rightAt(i)));
        points = m.points;
        render();
      },
      redraw: () => duel && render(),
      solo: start
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
