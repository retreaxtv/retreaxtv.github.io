// Minispiel "Höher oder Tiefer": Habe ich das rechte Cover besser oder schlechter bewertet als das linke?
// Endlos, bis man falsch liegt. Der Highscore bleibt im Browser.
// 1v1-Modus über vs.js: beide bekommen dieselbe Kette. Es geht so lange, bis einer falsch liegt und der andere mehr Punkte hat.
(() => {
  const $ = (id) => document.getElementById(id);
  const KIND = { film: 'Film', series: 'Serie', game: 'Game', anime: 'Anime' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get: (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const starText = (r) => '★'.repeat(Math.floor(r)) + (r % 1 >= 0.5 ? '½' : '');
  const said = (r) => String(r).replace('.', ',');
  const pts = (n) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;

  async function init() {
    const panel = $('gmHL'), box = $('hlBody');
    if (!box || !window.rxPool) return;
    const list = (await window.rxPool).filter((x) => x.rating && !x.dropped); // abgebrochene Anime zählen nicht
    if (list.length < 20) return;

    let left, right, upcoming, score = 0, busy = false;
    let duel = null, pos = 0, out = false, last = null; // 1v1: Stelle in der Kette, raus?, letzte Auflösung
    const recent = [];
    // Nächstes Cover: zufällig, mit anderer Bewertung als das aktuelle (sonst gäbe es kein Höher oder Tiefer)
    const next = (than) => {
      const options = list.filter((x) => x !== than && x.rating !== than?.rating && !recent.includes(x));
      const x = options[Math.floor(Math.random() * options.length)] || list[0];
      recent.push(x); if (recent.length > 30) recent.shift();
      return x;
    };
    const best = () => store.get('hlBest', 0);
    const scoreTiles = () => duel
      ? `<div><dt>Du</dt><dd>${score}</dd></div><div><dt>${window.rxDuel.oppName(duel)}</dt><dd>${duel.opp.points}${duel.opp.out ? ' ✗' : ''}</dd></div>`
      : `<div><dt>Punkte</dt><dd>${score}</dd></div><div><dt>Highscore</dt><dd>🔥 ${best()}</dd></div>`;

    const card = (x, hidden, side) => `
      <figure class="hl-card ${side}">
        <a class="hl-img" href="${esc(x.url)}" target="_blank" rel="noopener" tabindex="-1"><img src="${esc(x.poster)}" alt="" onerror="this.remove()"></a>
        ${side === 'r' ? `<div class="hl-buttons">
          <button type="button" class="btn hl-btn" data-pick="up" ${out || duel?.end || duel?.left ? 'disabled' : ''}>▲ Higher</button>
          <button type="button" class="btn hl-btn" data-pick="down" ${out || duel?.end || duel?.left ? 'disabled' : ''}>▼ Lower</button>
        </div>` : ''}
        <figcaption>
          <b>${esc(x.title)}</b>
          <span class="hl-meta"><span class="pill">${KIND[x.kind]}</span>${x.year ? ` <span class="year">${esc(x.year)}</span>` : ''}</span>
          <span class="hl-rate" ${hidden ? 'data-hidden' : ''}>${hidden ? '?' : `<span class="stars" aria-label="${said(x.rating)} von 5 Sternen">${starText(x.rating)}</span>`}</span>
        </figcaption>
      </figure>`;

    // Text unter den Punkten im 1v1-Modus
    const duelInfo = () => {
      const D = window.rxDuel, d = duel, opp = D.oppName(d);
      const status = D.status(d);
      const lost = out && last ? `<p class="pz-note">${esc(right.title)} hat ${said(right.rating)} Sterne, ${esc(left.title)} ${said(left.rating)}.</p>` : '';
      if (status) return lost + status;
      if (out) return `<p class="pz-verdict">Daneben! Du hast ${pts(score)}.</p>${lost}
        <p class="pz-note tl-wait">Warte, ob ${opp} dich überholt (gerade ${pts(d.opp.points)}) ${D.dots}</p>`;
      if (d.opp.out) return `<p class="pz-note"><b>${opp} ist raus mit ${pts(d.opp.points)}.</b> ${score > d.opp.points ? '' : `Schaffst du ${d.opp.points + 1}, gewinnst du!`}</p>`;
      return '';
    };

    const render = (msg = '') => {
      box.innerHTML = `
        <div class="hl-pair">
          ${card(left, false, 'l')}
          <div class="hl-vs" aria-hidden="true">VS</div>
          ${card(right, !(duel && out && last), 'r')}
        </div>
        <div class="hl-side">
          <p class="pz-lead">${duel ? window.rxDuel.head(duel) + '<br>' : ''}Habe ich <b>${esc(right.title)}</b> besser oder schlechter bewertet als <b>${esc(left.title)}</b>? Liegst du richtig, geht es weiter.</p>
          <dl class="pz-stats hl-score" aria-live="polite">${scoreTiles()}</dl>
          ${duel ? `<div id="hlDuel">${duelInfo()}</div>` : '<button type="button" class="btn ghost tl-duel-btn" id="hlDuelBtn">⚔️ 1v1-Modus</button>'}
          <div id="hlEnd"></div>
          <p class="pz-msg" aria-live="polite">${msg}</p>
        </div>`;
      if (out && last) box.querySelector('.hl-card.r').classList.add('wrong');
      // Nächstes Cover schon vorladen
      upcoming = duel ? duel.cards[pos + 2] : next(right);
      if (upcoming) new Image().src = upcoming.poster;
    };

    const start = () => { duel = null; out = false; last = null; score = 0; recent.length = 0; left = next(); right = next(left); busy = false; render(); };

    // Auflösung anzeigen: Sterne aufdecken, Rahmen grün oder rot
    const show = (ok) => {
      const rate = box.querySelector('.hl-card.r .hl-rate');
      rate.removeAttribute('data-hidden');
      rate.innerHTML = `<span class="stars" aria-label="${said(right.rating)} von 5 Sternen">${starText(right.rating)}</span>`;
      box.querySelector('.hl-card.r').classList.add(ok ? 'right' : 'wrong');
      for (const b of box.querySelectorAll('.hl-btn')) b.disabled = true;
    };

    const answer = (pick) => {
      if (busy || out || duel?.end || duel?.left) return;
      busy = true;
      if (duel) {
        if (!window.rxDuel.send({ t: 'pick', up: pick === 'up' })) busy = false;
        else for (const b of box.querySelectorAll('.hl-btn')) b.disabled = true;
        return;
      }
      const up = right.rating > left.rating;
      const ok = (pick === 'up') === up;
      show(ok);
      if (ok) {
        score++;
        if (score > best()) store.set('hlBest', score);
        box.querySelector('.hl-score').innerHTML = scoreTiles();
        setTimeout(() => {
          left = right;
          right = upcoming; // schon vorgeladen
          busy = false;
          render();
        }, 1100);
        return;
      }
      const record = score > 0 && score === best();
      setTimeout(() => {
        busy = false;
        $('hlEnd').innerHTML = `
          <div class="hl-over">
            <p class="pz-verdict">${score ? `Vorbei! ${pts(score)}.` : 'Leider daneben.'}</p>
            <p class="pz-note">${esc(right.title)} hat ${said(right.rating)} Sterne, ${esc(left.title)} ${said(left.rating)}.${record ? ' Neuer Highscore! 🔥' : ''}</p>
            <div class="pz-actions">
              <button type="button" class="btn pz-go" id="hlAgain">Nochmal</button>
              <button type="button" class="btn ghost" id="hlShare">Ergebnis teilen</button>
            </div>
          </div>`;
        $('hlAgain').addEventListener('click', start);
        $('hlShare').addEventListener('click', async () => {
          const text = `Retreax Higher or Lower: ${pts(score)} 🔥\nhttps://retreax.de/#raetsel`;
          const b = $('hlShare');
          try {
            if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ text });
            else { await navigator.clipboard.writeText(text); b.textContent = 'Kopiert!'; }
          } catch { b.textContent = 'Kopieren nicht möglich'; }
          setTimeout(() => { b.textContent = 'Ergebnis teilen'; }, 2000);
        });
      }, 700);
    };

    box.addEventListener('click', (e) => {
      const b = e.target.closest('.hl-btn');
      if (b) return answer(b.dataset.pick);
      if (e.target.closest('#hlDuelBtn')) window.rxDuel?.menu('hl');
    });
    start();
    window.rxGame?.ready('hl');
    window.rxDuel?.register('hl', panel, {
      start: (d) => {
        duel = d; pos = 0; score = 0; out = false; last = null; busy = false;
        left = { ...d.cards[0], rating: d.first }; right = { ...d.cards[1] };
        render();
      },
      msg: (m) => {
        if (m.t !== 'hl' || !duel) return;
        right.rating = m.rating;
        score = m.points;
        if (m.rating == null) { out = true; busy = false; return render(); }
        show(m.ok);
        box.querySelector('.hl-score').innerHTML = scoreTiles();
        if (!m.ok) { out = true; last = { ...right }; setTimeout(() => { busy = false; render(); }, 700); return; }
        setTimeout(() => {
          pos++;
          left = right; right = { ...duel.cards[pos + 1] };
          busy = false;
          if (!duel.cards[pos + 1]) { out = true; right = left; }
          render();
        }, 1100);
      },
      redraw: () => {
        if (!duel) return;
        if (busy) { const s = box.querySelector('.hl-score'); if (s) s.innerHTML = scoreTiles(); return; } // Auflösung läuft noch
        render();
      },
      solo: start
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
