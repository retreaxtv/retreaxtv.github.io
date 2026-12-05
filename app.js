{
  const PLATFORMS = {
    youtube:   { name: 'YouTube',   color: '#ff3b3b', icon: '<path fill="currentColor" d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8ZM9.7 15.1V8.9l5.8 3.1-5.8 3.1Z"/>' },
    tiktok:    { name: 'TikTok',    color: '#25f4ee', icon: '<path fill="currentColor" d="M16.6 3c.4 2.3 1.9 3.9 4.4 4.1v3.1a7.6 7.6 0 0 1-4.3-1.4v6.3a6 6 0 1 1-6-6h.7v3.2a2.9 2.9 0 1 0 2.2 2.8V3h3Z"/>' },
    instagram: { name: 'Instagram', color: '#f56ba4', icon: '<path fill="none" stroke="currentColor" stroke-width="2" d="M7 2.5h10A4.5 4.5 0 0 1 21.5 7v10a4.5 4.5 0 0 1-4.5 4.5H7A4.5 4.5 0 0 1 2.5 17V7A4.5 4.5 0 0 1 7 2.5Z"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.6" cy="6.4" r="1.3" fill="currentColor"/>' },
    twitch:    { name: 'Twitch',    color: '#a970ff', icon: '<path fill="currentColor" d="M4 2 2.5 6v14h5v2.5h2.8L13 20h4l5-5V2H4Zm16 12-3 3h-4.5l-2.7 2.5V17H6V4h14v10Zm-3.5-7h-2v5h2V7Zm-5 0h-2v5h2V7Z"/>' },
    x:         { name: 'X',         color: '#e7e7e7', icon: '<path fill="currentColor" d="M17.8 2.5h3.3l-7.2 8.2 8.5 10.8h-6.6l-5.2-6.7-6 6.7H1.3l7.7-8.8L.9 2.5h6.8l4.7 6.1 5.4-6.1Zm-1.2 17h1.8L7.3 4.3H5.4l11.2 15.2Z"/>' },
    discord:   { name: 'Discord',   color: '#5865f2', icon: '<circle cx="12" cy="12" r="9" fill="currentColor"/>' },
    letterboxd:{ name: 'Letterboxd',color: '#00e054', icon: '<circle cx="5" cy="12" r="4" fill="#ff8000"/><circle cx="12" cy="12" r="4" fill="#00e054"/><circle cx="19" cy="12" r="4" fill="#40bcf4"/>' },
    other:     { name: 'Link',      color: '#ffd98a', icon: '<path fill="none" stroke="currentColor" stroke-width="2" d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>' }
  };
  const POSTER_COLORS = ['#0c447c', '#3b6d11', '#993c1d', '#534ab7', '#72243e', '#0f6e56', '#854f0b', '#3c3489'];

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : (/^[\w./-]+$/.test(u || '') ? u : '#'));
  const plat = (p) => PLATFORMS[p] || PLATFORMS.other;
  const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${plat(p).icon}</svg>`;
  const handleOf = (url) => {
    try { const u = new URL(url); const seg = u.pathname.split('/').filter(Boolean)[0] || u.hostname; return seg.startsWith('@') ? seg : '@' + seg; }
    catch { return ''; }
  };
  const ago = (iso) => {
    if (!iso) return '';
    const d = new Date(iso); if (isNaN(d)) return '';
    const days = Math.floor((Date.now() - d) / 864e5);
    if (days <= 0) return 'heute';
    if (days === 1) return 'gestern';
    if (days < 7) return `vor ${days} Tagen`;
    if (days < 14) return 'vor 1 Woche';
    if (days < 60) return `vor ${Math.floor(days / 7)} Wochen`;
    return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  async function getJSON(path, fallback) {
    try { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw 0; return await r.json(); }
    catch { return fallback; }
  }

  function renderHeader(cfg) {
    $('name').textContent = cfg.name || '';
    $('tagline').textContent = cfg.tagline || '';
    document.title = cfg.name ? `${cfg.name} · Kanäle` : 'Meine Kanäle';
    const av = $('avatar');
    if (cfg.avatar) { av.style.backgroundImage = `url("${encodeURI(safeUrl(cfg.avatar))}")`; av.textContent = ''; }
    else av.textContent = cfg.initials || (cfg.name || '?').slice(0, 2).toUpperCase();
    const dc = $('discord');
    if (cfg.discord) dc.href = safeUrl(cfg.discord); else dc.hidden = true;

    $('channels').innerHTML = (cfg.channels || []).map((c) => `
      <a class="ch" href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener" style="--c:${plat(c.platform).color}">
        ${svg(c.platform)}<span>${esc(c.label || plat(c.platform).name)}<small>${esc(c.handle || handleOf(c.url))}</small></span>
      </a>`).join('');
  }

  function renderUploads(cfg, feed) {
    const items = [
      ...(feed.youtube || []).map((v) => ({ ...v, platform: 'youtube' })),
      ...(feed.instagram || []),
      ...(feed.tiktok || []),
      ...(feed.posts || [])
    ]
      // TikToks, Instagram-Beiträge und lange YouTube-Videos; keine Shorts (Reels filtert schon das Update-Skript)
      .filter((v) => !v.short)
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
      .slice(0, 6);

    // Aktive Instagram-Stories (höchstens 24 Stunden alt). Mit "storyDemo" in config.json
    // erscheinen Platzhalter, solange keine echte Story aktiv ist.
    let stories = (feed.stories || []).filter((s) => s.date && Date.now() - Date.parse(s.date) < 864e5);
    let demo = false;
    if (!stories.length && cfg.instagram && cfg.instagram.storyDemo) {
      const pics = [...(feed.instagram || []), ...(feed.tiktok || [])].map((v) => v.thumb).filter(Boolean).slice(0, 4);
      stories = pics.map((img, i) => ({ img, video: i === 2, src: i === 2 ? 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/friday.mp4' : '', url: '', date: new Date(Date.now() - (pics.length - i) * 2.5 * 36e5).toISOString() }));
      demo = stories.length > 0;
    }
    stories.sort((a, b) => Date.parse(a.date) - Date.parse(b.date)); // älteste = 1
    if (stories.length) items.splice(5); // Stapel + 5 Uploads = 6 Karten

    if (!items.length && !stories.length) {
      $('uploads').innerHTML = '<p class="empty">Die neuesten Uploads erscheinen hier, sobald das Update-Skript das erste Mal gelaufen ist.</p>';
      return;
    }
    // Alle Karten gleich hoch (3:4). Querformat-Videos (YouTube) werden ganz gezeigt,
    // mit dem unscharfen Bild als Hintergrund, Hochformate füllen die Karte.
    const card = (v) => {
      const src = v.thumb ? esc(safeUrl(v.thumb)) : '';
      const wide = v.platform === 'youtube';
      return `
      <a class="up" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener" style="--c:${plat(v.platform).color}">
        <div class="thumb${wide ? ' fit' : ''}">
          ${src && wide ? `<img class="bg" src="${src}" alt="" loading="lazy" aria-hidden="true">` : ''}
          ${src ? `<img src="${src}" alt="" loading="lazy" onerror="this.remove()">` : ''}
          <span class="tag">${svg(v.platform)}${esc(plat(v.platform).name)}</span>
        </div>
        <h3>${esc(v.title || 'Neuer Beitrag')}</h3>
        <p>${esc(ago(v.date) || plat(v.platform).name)}</p>
      </a>`;
    };
    const igUser = handleOf((cfg.channels || []).find((c) => c.platform === 'instagram')?.url || '').replace('@', '');
    const many = stories.length > 1;
    const stack = stories.length ? `
      <div class="up story-stack" style="--c:${plat('instagram').color}">
        <div class="thumb">
          <img id="stackImg" src="" alt="" loading="lazy">
          <button type="button" class="stack-open" id="storyOpen" aria-label="Story im Großformat ansehen"></button>
          <span class="tag">${svg('instagram')}Instagram</span>
          ${many ? `<button type="button" class="stack-nav prev" aria-label="Vorherige Story">‹</button>
          <button type="button" class="stack-nav next" aria-label="Nächste Story">›</button>` : ''}
          <span class="count" id="stackCount"></span>
          <span class="play" id="stackPlay" hidden aria-hidden="true">▶</span>
        </div>
        <h3>Meine Stories${demo ? ' (Platzhalter)' : ''}</h3>
        <p id="stackTime"></p>
      </div>` : '';
    $('uploads').innerHTML = `<div class="grid-up">${stack}${items.map(card).join('')}</div>`;
    if (!stories.length) return;

    // Im Stapel mit den Pfeilen durchblättern, Klick aufs Bild öffnet den Viewer an dieser Stelle
    let cur = 0; // älteste Story zuerst, wie auf Instagram
    const paint = () => {
      const s = stories[cur];
      $('stackImg').src = s.img ? safeUrl(s.img) : '';
      $('stackCount').textContent = many ? `${cur + 1} / ${stories.length}` : '1 Story';
      $('stackTime').textContent = agoShort(s.date);
      $('stackPlay').hidden = !s.video;
    };
    const card0 = document.querySelector('.story-stack');
    card0.querySelector('.prev')?.addEventListener('click', () => { cur = (cur - 1 + stories.length) % stories.length; paint(); });
    card0.querySelector('.next')?.addEventListener('click', () => { cur = (cur + 1) % stories.length; paint(); });
    // Wischen auf dem Handy
    let x0 = null;
    card0.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    card0.addEventListener('touchend', (e) => {
      if (x0 === null || !many) return;
      const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 40) { cur = (cur + (dx < 0 ? 1 : -1) + stories.length) % stories.length; paint(); }
    });
    $('storyOpen').addEventListener('click', () => openStories(stories, { demo, user: igUser, avatar: cfg.avatar, start: cur }));
    paint();
  }

  // "vor 3 Std." für Stories
  const agoShort = (iso) => {
    const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 6e4));
    return m < 60 ? `vor ${m} Min.` : `vor ${Math.round(m / 60)} Std.`;
  };

  // Story-Viewer wie auf Instagram: Balken oben, tippen links/rechts, Pfeiltasten, Esc
  function openStories(list, { demo, user, avatar, start: first = 0 }) {
    const DUR = 5000;
    const box = document.createElement('div');
    box.className = 'sv';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Instagram-Stories');
    box.innerHTML = `
      <div class="sv-card">
        <div class="sv-bars">${list.map(() => '<span><i></i></span>').join('')}</div>
        <div class="sv-head">
          ${avatar ? `<img src="${esc(safeUrl(avatar))}" alt="">` : ''}
          <b>${esc(user || 'Instagram')}</b><small id="svTime"></small>
          ${demo ? '<em>Platzhalter</em>' : ''}
          <span class="sv-vol" id="svVol" hidden>
            <button type="button" class="sv-mute" id="svMute" aria-label="Ton einschalten">🔇</button>
            <input type="range" id="svVolume" min="0" max="1" step="0.05" value="0" aria-label="Lautstärke">
          </span>
          <button type="button" class="sv-x" aria-label="Schließen">✕</button>
        </div>
        <div class="sv-media" id="svMedia"></div>
        <button type="button" class="sv-nav prev" aria-label="Vorherige Story"></button>
        <button type="button" class="sv-nav next" aria-label="Nächste Story"></button>
        <button type="button" class="sv-arrow prev" aria-label="Vorherige Story">‹</button>
        <button type="button" class="sv-arrow next" aria-label="Nächste Story">›</button>
      </div>`;
    document.body.appendChild(box);
    document.body.style.overflow = 'hidden';
    const bars = [...box.querySelectorAll('.sv-bars i')];
    let i = 0, timer = 0, start = 0, raf = 0, muted = true, vid = null;
    let volume = 0; // startet immer stumm, Regler ganz links
    const muteBtn = box.querySelector('#svMute');
    const volWrap = box.querySelector('#svVol');
    const slider = box.querySelector('#svVolume');
    slider.value = volume;
    const applySound = () => {
      if (vid) { vid.muted = muted; vid.volume = volume; }
      muteBtn.textContent = muted || !volume ? '🔇' : volume < 0.5 ? '🔉' : '🔊';
      muteBtn.setAttribute('aria-label', muted ? 'Ton einschalten' : 'Ton ausschalten');
      slider.style.setProperty('--v', (muted ? 0 : volume) * 100 + '%');
    };
    muteBtn.addEventListener('click', () => {
      muted = !muted;
      if (!muted && !volume) { volume = 0.5; slider.value = volume; }
      applySound();
    });
    slider.addEventListener('input', () => {
      volume = Number(slider.value);
      muted = volume === 0;
      applySound();
    });
    // Klicks auf den Regler sollen die Story nicht weiterschalten
    volWrap.addEventListener('click', (e) => e.stopPropagation());
    applySound();

    const close = () => {
      clearTimeout(timer); cancelAnimationFrame(raf);
      if (vid) vid.pause();
      box.remove(); document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      $('storyOpen')?.focus();
    };
    // Fortschritt: bei Videos nach Abspielzeit, bei Bildern nach 5 Sekunden
    const tick = () => {
      const p = vid && vid.duration ? vid.currentTime / vid.duration : (Date.now() - start) / DUR;
      bars[i].style.width = Math.min(100, p * 100) + '%';
      raf = requestAnimationFrame(tick);
    };
    const show = (n) => {
      if (n < 0) n = 0;
      if (n >= list.length) return close();
      i = n;
      clearTimeout(timer); cancelAnimationFrame(raf);
      if (vid) { vid.pause(); vid = null; }
      bars.forEach((b, k) => { b.style.width = k < i ? '100%' : '0%'; });
      const s = list[i];
      const link = s.url || `https://www.instagram.com/stories/${encodeURIComponent(user)}/`;
      $('svTime').textContent = agoShort(s.date);
      const fallback = `<a class="sv-video" href="${esc(safeUrl(link))}" target="_blank" rel="noopener">▶ Video auf Instagram ansehen</a>`;
      const poster = s.img ? `<img src="${esc(safeUrl(s.img))}" alt="Story ${i + 1} von ${list.length}">` : '';
      volWrap.hidden = !(s.video && s.src);
      start = Date.now();
      if (s.video && s.src) {
        // Video direkt von Instagram abspielen, ohne Ton bis man den Lautsprecher antippt
        $('svMedia').innerHTML = `<video playsinline autoplay preload="auto" ${s.img ? `poster="${esc(safeUrl(s.img))}"` : ''}></video>`;
        vid = $('svMedia').querySelector('video');
        vid.muted = muted;
        vid.volume = volume;
        vid.src = safeUrl(s.src);
        const me = vid;
        vid.addEventListener('ended', () => { if (vid === me) show(i + 1); });
        vid.addEventListener('error', () => {
          if (vid !== me) return;
          // Abspielen blockiert oder Link abgelaufen: Vorschaubild mit Link zeigen
          vid = null; volWrap.hidden = true;
          $('svMedia').innerHTML = poster + fallback;
          start = Date.now();
          timer = setTimeout(() => show(i + 1), DUR);
        });
        vid.play().catch(() => {});
        // Sicherheitsnetz, falls das Video nie startet
        timer = setTimeout(() => { if (vid === me && !me.currentTime) me.dispatchEvent(new Event('error')); }, 8000);
      } else {
        $('svMedia').innerHTML = poster + (s.video ? fallback : '');
        timer = setTimeout(() => show(i + 1), DUR);
      }
      tick();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') show(i + 1);
      else if (e.key === 'ArrowLeft') show(i - 1);
    };
    box.querySelectorAll('.prev').forEach((b) => b.addEventListener('click', () => show(i - 1)));
    box.querySelectorAll('.next').forEach((b) => b.addEventListener('click', () => show(i + 1)));
    box.querySelector('.sv-x').addEventListener('click', close);
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    document.addEventListener('keydown', onKey);
    box.querySelector('.sv-x').focus();
    show(first);
  }

  function renderStats(feed) {
    const s = feed.lbStats;
    if (!s || !s.total) return;
    const fmtDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
    const tiles = [];
    // Ohne vollständige Daten fürs Jahr (Feed reicht nicht bis 1. Januar) steht ein "+" dahinter
    tiles.push([`Filme ${s.year}`, s.yearComplete ? s.yearCount : `${s.yearCount}+`]);
    if (s.monthComplete) tiles.push(['Diesen Monat', s.monthCount]);
    if (s.avg) tiles.push(['Ø Bewertung', `${String(s.avg).replace('.', ',')} ★`]);
    if (s.likes) tiles.push(['Mit Herz', `${s.likes} ♥`]);
    const el = $('lbStats');
    el.innerHTML = tiles.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    el.hidden = false;
  }

  async function discordCount(cfg) {
    const code = (cfg.discord || '').match(/(?:discord\.gg|discord(?:app)?\.com\/invite)\/([\w-]+)/)?.[1];
    if (!code) return;
    try {
      const r = await fetch(`https://discord.com/api/v10/invites/${encodeURIComponent(code)}?with_counts=true`);
      if (!r.ok) return;
      const d = await r.json();
      const n = (x) => Number(x).toLocaleString('de-DE');
      if (!d.approximate_member_count) return;
      const el = $('dcCount');
      el.innerHTML = `${n(d.approximate_member_count)} Mitglieder<span class="on-dot" aria-hidden="true"></span>${n(d.approximate_presence_count || 0)} online`;
      el.hidden = false;
    } catch {}
  }

  function renderPlan(cfg) {
    const plan = (cfg.twitch && cfg.twitch.plan) || [];
    if (!plan.length) return;
    const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    const today = DAYS[(new Date().getDay() + 6) % 7];
    const byDay = new Map(plan.map((p) => [String(p.day).slice(0, 2), p]));
    const el = $('plan');
    el.innerHTML = DAYS.map((d) => {
      const p = byDay.get(d);
      const time = p ? [p.from, p.to].filter(Boolean).join('–') : '';
      return `<li class="${p ? 'on' : ''}${d === today ? ' today' : ''}"${d === today ? ' aria-current="date"' : ''}>
        <b>${d}</b><span>${p ? esc(time || 'Stream') : '–'}</span>${p && p.note ? `<small>${esc(p.note)}</small>` : ''}</li>`;
    }).join('');
    el.hidden = false;
  }

  function renderBusiness(cfg) {
    const mail = cfg.business;
    if (!mail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return;
    $('bizMail').textContent = mail;
    $('bizLink').href = 'mailto:' + mail;
    const btn = $('bizCopy');
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(mail); btn.textContent = 'Kopiert'; }
      catch { btn.textContent = 'Kopieren nicht möglich'; }
      setTimeout(() => { btn.textContent = 'Adresse kopieren'; }, 2000);
    });
    $('business').hidden = false;
  }

  const stars = (r) => {
    if (!r) return '';
    const full = Math.floor(r), half = r % 1 >= 0.5;
    return `<span class="stars" aria-label="${String(r).replace('.', ',')} von 5 Sternen">${'★'.repeat(full)}${half ? '½' : ''}</span>`;
  };

  function renderReviews(cfg, feed) {
    const lb = cfg.letterboxd || {};
    const link = $('lbLink');
    if (lb.user) link.href = `https://letterboxd.com/${encodeURIComponent(lb.user)}/`; else link.hidden = true;
    const lists = { recent: feed.reviews || [], top: (feed.lbStats && feed.lbStats.top) || [] };
    const show = (which) => {
      try { localStorage.setItem('lbSort', which); } catch {}
      for (const b of document.querySelectorAll('#lbSort button')) b.setAttribute('aria-pressed', String(b.dataset.sort === which));
      drawReviews(lists[which].length ? lists[which] : lists.recent);
    };
    const seg = $('lbSort');
    if (lists.top.length) {
      seg.hidden = false;
      seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.sort); });
      let saved = 'recent';
      try { saved = localStorage.getItem('lbSort') || 'recent'; } catch {}
      show(lists[saved] ? saved : 'recent');
    } else drawReviews(lists.recent);
  }

  function drawReviews(list) {
    if (!list.length) {
      $('reviews').innerHTML = '<p class="empty">Die neuesten Reviews erscheinen hier, sobald das Update-Skript das erste Mal gelaufen ist.</p>';
      return;
    }
    $('reviews').innerHTML = list.map((r, i) => `
      <a class="review${r.text || r.spoiler ? '' : ' notext'}" href="${esc(safeUrl(r.url))}" target="_blank" rel="noopener">
        <div class="pimg" style="background:${POSTER_COLORS[i % POSTER_COLORS.length]}">
          ${r.poster ? `<img src="${esc(safeUrl(r.poster))}" alt="" loading="lazy" onerror="this.remove()">` : esc(r.title)}
        </div>
        <div class="rv-body">
          <h3>${esc(r.title)} <span class="year">${esc(r.year)}</span></h3>
          <p class="meta">${stars(r.rating)}${r.liked ? '<span class="heart" aria-label="Gefällt mir">♥</span>' : ''}${r.rewatch ? '<span class="pill">Rewatch</span>' : ''}<span class="when">${esc(ago(r.watched))}</span></p>
          ${r.spoiler
            ? `<p class="spoiler">Enthält Spoiler – auf Letterboxd lesen</p>`
            : r.text ? `<p class="rv-text">${esc(r.text)}</p>` : ''}
        </div>
      </a>`).join('');
  }

  function setupTwitch(cfg, feed) {
    const tw = cfg.twitch || {};
    // Offline-Banner von Twitch über dem Offline-Text
    if (feed.twitchOffline) {
      const img = document.createElement('img');
      img.className = 'off-banner';
      img.alt = 'Offline-Banner von ' + tw.channel;
      img.src = safeUrl(feed.twitchOffline);
      img.onerror = () => img.remove();
      $('offline').prepend(img);
      document.querySelector('.off-state')?.remove(); // Banner zeigt den Offline-Status schon
    }
    if (!tw.channel) { $('twitch').hidden = true; return; }
    // Zum Testen: "test": "lofigirl" in config.json zeigt vorübergehend einen anderen Kanal
    if (tw.test) tw.channel = tw.test;
    $('schedule').textContent = tw.schedule || 'Folg mir auf Twitch, dann verpasst du keinen Stream. Sobald ich live bin, siehst du den Stream direkt hier.';
    $('twitchLink').href = `https://www.twitch.tv/${encodeURIComponent(tw.channel)}`;
    const badge = $('liveBadge');
    const box = $('twitchBox');

    // Der Twitch-Player braucht eine echte Domain (oder localhost), nicht file://
    if (location.protocol === 'file:' || !location.hostname) return;
    const s = document.createElement('script');
    s.src = 'https://player.twitch.tv/js/embed/v1.js';
    s.onload = () => {
      const player = new Twitch.Player('player', {
        channel: tw.channel, parent: [location.hostname],
        width: '100%', height: '100%', autoplay: true, muted: true
      });
      const setLive = (live) => {
        box.classList.toggle('is-live', live);
        badge.hidden = !live;
        $('liveTools').hidden = !live;
        if (!live) setCinema(false);
        // Twitch-Chat nur laden, wenn ich live bin
        let chat = $('twitchChat');
        if (live && !chat) {
          chat = document.createElement('iframe');
          chat.id = 'twitchChat';
          chat.className = 'chat';
          chat.title = 'Twitch-Chat';
          chat.src = `https://www.twitch.tv/embed/${encodeURIComponent(tw.channel)}/chat?parent=${encodeURIComponent(location.hostname)}&darkpopout`;
          box.appendChild(chat);
        } else if (!live && chat) chat.remove();
      };
      player.addEventListener(Twitch.Player.ONLINE, () => setLive(true));
      player.addEventListener(Twitch.Player.OFFLINE, () => setLive(false));
    };
    document.head.appendChild(s);
    badge.addEventListener('click', () => $('twitch').scrollIntoView());

    // Kino-Modus: Stream und Chat füllen den ganzen Bildschirm, Esc beendet
    const btn = $('cinemaBtn');
    function setCinema(on) {
      document.body.classList.toggle('cinema', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = on ? 'Kino-Modus beenden' : 'Kino-Modus';
      if (!on && document.activeElement === document.body) btn.focus();
    }
    btn.addEventListener('click', () => setCinema(!document.body.classList.contains('cinema')));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.body.classList.contains('cinema')) setCinema(false);
    });
    badge.style.cursor = 'pointer';
  }

  // Schneefall über der ganzen Seite. Bei "Animationen aus" im System gibt es keine Flocken.
  function snow() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const still = false;
    const c = document.createElement('canvas');
    c.className = 'snow';
    c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    let w, h, flakes = [];
    const make = (top) => ({ x: Math.random() * w, y: top ? -10 : Math.random() * h, r: 0.8 + Math.random() * 2.6,
      vy: 0.3 + Math.random() * 0.9, vx: -0.3 + Math.random() * 0.6, a: 0.35 + Math.random() * 0.55, p: Math.random() * 6.28 });
    const size = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      w = innerWidth; h = innerHeight;
      c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(140, w * h / 12000));
      while (flakes.length < n) flakes.push(make(false));
      flakes.length = n;
    };
    size(); addEventListener('resize', () => { size(); if (still) step(); });
    let running = false;
    const step = () => {
      running = !document.hidden;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.p += 0.01; f.y += f.vy * (0.6 + f.r / 3); f.x += f.vx + Math.sin(f.p) * 0.3;
        if (f.y > h + 5 || f.x < -5 || f.x > w + 5) Object.assign(f, make(true));
        ctx.globalAlpha = f.a; ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
      }
      if (!document.hidden && !still) requestAnimationFrame(step);
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !running && !still) requestAnimationFrame(step); });
    requestAnimationFrame(step);
  }

  (async () => {
    const [cfg, feed] = await Promise.all([
      getJSON('config.json', null),
      getJSON('data/feed.json', {})
    ]);
    if (!cfg) {
      $('uploads').innerHTML = '<p class="empty">config.json konnte nicht geladen werden. Öffne die Seite über einen Webserver, nicht direkt als Datei.</p>';
      return;
    }
    if (!cfg.avatar && feed.avatar) cfg.avatar = feed.avatar;
    renderHeader(cfg);
    // Eigenes Banner-Bild oben (config.json: "banner": "data/banner.jpg")
    if (cfg.banner) {
      const hero = document.querySelector('.hero');
      hero.style.setProperty('--banner', `url("${safeUrl(cfg.banner)}")`);
      hero.classList.add('has-banner');
    }
    if (cfg.winter) { document.body.classList.add('winter'); snow(); }
    renderUploads(cfg, feed);
    renderReviews(cfg, feed);
    renderStats(feed);
    renderPlan(cfg);
    renderBusiness(cfg);
    discordCount(cfg);
    setupTwitch(cfg, feed);
    if (feed.updated) {
      $('updated').textContent = 'Zuletzt aktualisiert: ' + new Date(feed.updated).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
    }
  })();
}
