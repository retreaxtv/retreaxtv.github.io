// Minispiel "Höher oder Tiefer": Habe ich das rechte Cover besser oder schlechter bewertet als das linke?
// Endlos, bis man falsch liegt. Der Highscore bleibt im Browser. Dazu die Umschaltung zwischen den Minispielen.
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

  // Umschaltung Cover-Rätsel / Höher oder Tiefer; die Auswahl merkt sich der Browser
  function tabs(hlReady) {
    const bar = $('gmTabs');
    if (!bar || !hlReady) return;
    const show = (g) => {
      for (const b of bar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.game === g));
      $('gmCover').hidden = g !== 'cover';
      $('gmHL').hidden = g !== 'hl';
      document.querySelector('#raetsel .pz-head').hidden = g !== 'cover';
      store.set('game', g);
    };
    bar.addEventListener('click', (e) => { const b = e.target.closest('button[data-game]'); if (b) show(b.dataset.game); });
    bar.hidden = false;
    show(store.get('game', 'cover') === 'hl' ? 'hl' : 'cover');
  }

  async function init() {
    const box = $('gmHL');
    if (!box || !window.rxPool) return;
    const list = (await window.rxPool).filter((x) => x.rating);
    if (list.length < 20) return tabs(false);

    let left, right, upcoming, score = 0, busy = false;
    const recent = [];
    // Nächstes Cover: zufällig, mit anderer Bewertung als das aktuelle (sonst gäbe es kein Höher oder Tiefer)
    const next = (than) => {
      const options = list.filter((x) => x !== than && x.rating !== than?.rating && !recent.includes(x));
      const x = options[Math.floor(Math.random() * options.length)] || list[0];
      recent.push(x); if (recent.length > 30) recent.shift();
      return x;
    };
    const best = () => store.get('hlBest', 0);
    const scoreTiles = () => `<div><dt>Punkte</dt><dd>${score}</dd></div><div><dt>Highscore</dt><dd>🔥 ${best()}</dd></div>`;

    const card = (x, hidden, side) => `
      <figure class="hl-card ${side}">
        <a class="hl-img" href="${esc(x.url)}" target="_blank" rel="noopener" tabindex="-1"><img src="${esc(x.poster)}" alt="" onerror="this.remove()"></a>
        ${side === 'r' ? `<div class="hl-buttons">
          <button type="button" class="btn hl-btn" data-pick="up">▲ Higher</button>
          <button type="button" class="btn hl-btn" data-pick="down">▼ Lower</button>
        </div>` : ''}
        <figcaption>
          <b>${esc(x.title)}</b>
          <span class="hl-meta"><span class="pill">${KIND[x.kind]}</span>${x.year ? ` <span class="year">${esc(x.year)}</span>` : ''}</span>
          <span class="hl-rate" ${hidden ? 'data-hidden' : ''}>${hidden ? '?' : `<span class="stars" aria-label="${said(x.rating)} von 5 Sternen">${starText(x.rating)}</span>`}</span>
        </figcaption>
      </figure>`;

    const render = (msg = '') => {
      box.innerHTML = `
        <div class="hl-pair">
          ${card(left, false, 'l')}
          <div class="hl-vs" aria-hidden="true">VS</div>
          ${card(right, true, 'r')}
        </div>
        <div class="hl-side">
          <p class="pz-lead">Habe ich <b>${esc(right.title)}</b> besser oder schlechter bewertet als <b>${esc(left.title)}</b>? Liegst du richtig, geht es weiter.</p>
          <dl class="pz-stats hl-score" aria-live="polite">${scoreTiles()}</dl>
          <div id="hlEnd"></div>
          <p class="pz-msg" aria-live="polite">${msg}</p>
        </div>`;
      // Nächstes Cover schon vorladen
      upcoming = next(right);
      new Image().src = upcoming.poster;
    };

    const start = () => { score = 0; recent.length = 0; left = next(); right = next(left); render(); };

    const answer = (pick) => {
      if (busy) return;
      busy = true;
      const up = right.rating > left.rating;
      const ok = (pick === 'up') === up;
      const rate = box.querySelector('.hl-card.r .hl-rate');
      rate.removeAttribute('data-hidden');
      rate.innerHTML = `<span class="stars" aria-label="${said(right.rating)} von 5 Sternen">${starText(right.rating)}</span>`;
      box.querySelector('.hl-card.r').classList.add(ok ? 'right' : 'wrong');
      for (const b of box.querySelectorAll('.hl-btn')) b.disabled = true;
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
            <p class="pz-verdict">${score ? `Vorbei! ${score} ${score === 1 ? 'Punkt' : 'Punkte'}.` : 'Leider daneben.'}</p>
            <p class="pz-note">${esc(right.title)} hat ${said(right.rating)} Sterne, ${esc(left.title)} ${said(left.rating)}.${record ? ' Neuer Highscore! 🔥' : ''}</p>
            <div class="pz-actions">
              <button type="button" class="btn" id="hlAgain">Nochmal</button>
              <button type="button" class="btn ghost" id="hlShare">Ergebnis teilen</button>
            </div>
          </div>`;
        $('hlAgain').addEventListener('click', start);
        $('hlShare').addEventListener('click', async () => {
          const text = `Retreax Higher or Lower: ${score} ${score === 1 ? 'Punkt' : 'Punkte'} 🔥\nhttps://retreax.de/#raetsel`;
          const b = $('hlShare');
          try {
            if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ text });
            else { await navigator.clipboard.writeText(text); b.textContent = 'Kopiert!'; }
          } catch { b.textContent = 'Kopieren nicht möglich'; }
          setTimeout(() => { b.textContent = 'Ergebnis teilen'; }, 2000);
        });
      }, 700);
    };

    box.addEventListener('click', (e) => { const b = e.target.closest('.hl-btn'); if (b) answer(b.dataset.pick); });
    start();
    tabs(true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
