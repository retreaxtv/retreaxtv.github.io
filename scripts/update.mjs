// Holt neueste YouTube-Videos, TikTok-Thumbnails, Letterboxd-Reviews und das Profilbild
// und schreibt sie nach data/feed.json. Läuft per GitHub Action, geht aber auch lokal:
//   node scripts/update.mjs            (nutzt config.json)
//   node scripts/update.mjs andere.json
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { updatePlan } from './puzzle-plan.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = process.argv[2] || join(ROOT, 'config.json');
const OUT = join(ROOT, 'data', 'feed.json');
const THUMBS = join(ROOT, 'data', 'thumbs');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const get = async (url, as = 'text') => {
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'de-DE,de;q=0.9,en;q=0.8' } });
  if (!r.ok) throw new Error(`${r.status} bei ${url}`);
  return as === 'json' ? r.json() : as === 'buffer' ? Buffer.from(await r.arrayBuffer()) : r.text();
};
const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const warn = (msg) => console.warn('  ! ' + msg);

async function youtube(cfg) {
  const yt = cfg.youtube || {};
  let id = yt.channelId;
  if (!id && yt.handle) {
    const handle = yt.handle.startsWith('@') ? yt.handle : '@' + yt.handle;
    const html = await get(`https://www.youtube.com/${handle}`);
    id = (html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/channel\/(UC[\w-]{22})/) || [])[1];
    if (!id) throw new Error('Kanal-ID für ' + handle + ' nicht gefunden');
  }
  if (!id) return [];
  const xml = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`);
  const entries = xml.split('<entry>').slice(1);
  // Nur lange Videos: Shorts laufen schon über TikTok und Instagram
  return entries.map((e) => {
    const vid = (e.match(/<yt:videoId>([^<]+)/) || [])[1];
    const url = (e.match(/<link rel="alternate" href="([^"]+)/) || [])[1] || `https://www.youtube.com/watch?v=${vid}`;
    const short = url.includes('/shorts/');
    return {
      title: decode((e.match(/<title>([^<]*)/) || [])[1] || ''),
      url,
      short,
      // Shorts haben ein eigenes Hochformat-Thumbnail (oar2), normale Videos das Querformat
      thumb: `https://i.ytimg.com/vi/${vid}/${short ? 'oar2' : 'hqdefault'}.jpg`,
      date: (e.match(/<published>([^<]+)/) || [])[1] || null
    };
  }).filter((v) => !v.short).slice(0, yt.count || 3);
}

// Neueste TikToks über die offizielle Display-API. Den Zugangsschlüssel (TT_ACCESS_TOKEN)
// holt der Workflow vorher frisch, weil er nur 24 Stunden gilt.
async function tiktok(cfg) {
  const token = (process.env.TT_ACCESS_TOKEN || '').trim();
  if (!token) { console.log('  (TikTok nicht verbunden, wird übersprungen)'); return []; }
  const count = cfg.tiktok?.count || 3;
  const fields = 'id,title,video_description,cover_image_url,share_url,create_time';
  const r = await fetch(`https://open.tiktokapis.com/v2/video/list/?fields=${fields}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ max_count: count })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.error && j.error.code && j.error.code !== 'ok')) throw new Error(`${j.error?.code || r.status}: ${j.error?.message || ''}`);
  await mkdir(THUMBS, { recursive: true });
  const out = [];
  for (const v of (j.data?.videos || []).slice(0, count)) {
    let thumb = '';
    if (v.cover_image_url) {
      // TikTok-Bildlinks laufen ab, darum wird das Bild gespeichert
      const name = `tiktok-${v.id}.jpg`;
      try { await writeFile(join(THUMBS, name), await get(v.cover_image_url, 'buffer')); thumb = `data/thumbs/${name}`; }
      catch (e) { warn('TikTok-Bild: ' + e.message); }
    }
    const text = (v.title || v.video_description || '').split('\n')[0].trim();
    out.push({
      platform: 'tiktok',
      url: v.share_url || `https://www.tiktok.com/@${cfg.tiktok?.handle || ''}/video/${v.id}`,
      title: text.length > 110 ? text.slice(0, 107) + '…' : (text || 'Neues TikTok'),
      thumb,
      date: v.create_time ? new Date(v.create_time * 1000).toISOString() : null
    });
  }
  return out;
}

async function posts(cfg) {
  const out = [];
  for (const p of cfg.posts || []) {
    const item = { platform: p.platform, url: p.url, title: p.title || '', thumb: p.image || '', date: p.date || null };
    if (p.platform === 'tiktok' && !p.image) {
      try {
        const o = await get(`https://www.tiktok.com/oembed?url=${encodeURIComponent(p.url)}`, 'json');
        item.title ||= o.title || '';
        if (o.thumbnail_url) {
          // TikTok-Bildlinks laufen ab, darum wird das Bild gespeichert
          const name = 'tiktok-' + (p.url.match(/video\/(\d+)/) || [, Date.now()])[1] + '.jpg';
          await mkdir(THUMBS, { recursive: true });
          await writeFile(join(THUMBS, name), await get(o.thumbnail_url, 'buffer'));
          item.thumb = `data/thumbs/${name}`;
        }
        const idNum = (p.url.match(/video\/(\d+)/) || [])[1];
        if (!item.date && idNum) item.date = new Date(Number(BigInt(idNum) >> 32n) * 1000).toISOString();
      } catch (e) { warn('TikTok: ' + e.message); }
    }
    out.push(item);
  }
  return out;
}

// Neueste Instagram-Posts über die offizielle Instagram-API.
// Braucht den Zugangsschlüssel in der Umgebungsvariable IG_TOKEN (auf GitHub als Secret).
async function instagram(cfg) {
  // Leerzeichen, Zeilenumbrüche oder Anführungszeichen vom Kopieren entfernen
  const token = (process.env.IG_TOKEN || '').trim().replace(/^["']|["']$/g, '');
  if (!token) { console.log('  (kein IG_TOKEN gesetzt, Instagram wird übersprungen)'); return []; }
  const count = cfg.instagram?.count || 3;
  const fields = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp';
  const t = encodeURIComponent(token);
  const call = async (url) => {
    const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'access_token=' + t);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error?.message || `HTTP ${r.status}`);
    return j;
  };
  // Meta gibt je nach Einrichtung zwei Arten von Schlüsseln aus:
  //  IG…  (Instagram-Login)  -> graph.instagram.com
  //  EAA… (Facebook-/Unified-Login) -> graph.facebook.com, Instagram-Konto direkt oder über die verknüpfte Facebook-Seite
  const FB = 'https://graph.facebook.com/v21.0';
  const igId = cfg.instagram?.userId;
  const tries = token.startsWith('EAA') ? [
    ...(igId ? [
      ['Facebook-API mit Instagram-Konto-ID', () => call(`${FB}/${igId}/media?fields=${fields}&limit=50`)],
      ['Instagram-API mit Instagram-Konto-ID', () => call(`https://graph.instagram.com/${igId}/media?fields=${fields}&limit=50`)]
    ] : []),
    ['Facebook-API, Instagram-Konto direkt', () => call(`${FB}/me/media?fields=${fields}&limit=50`)],
    ['Facebook-API über verknüpfte Seite', async () => {
      const pages = await call(`${FB}/me/accounts?fields=name,instagram_business_account,connected_instagram_account`);
      const ig = (pages.data || []).map((p) => p.instagram_business_account?.id || p.connected_instagram_account?.id).find(Boolean);
      if (!ig) {
        // Diagnose ohne Schlüssel: Berechtigungen und Anzahl der Seiten
        let perms = '?';
        try { perms = ((await call(`${FB}/me/permissions`)).data || []).filter((p) => p.status === 'granted').map((p) => p.permission).join(', ') || 'keine'; } catch {}
        throw new Error(`kein Instagram-Konto mit einer Facebook-Seite verknüpft (Seiten gefunden: ${(pages.data || []).length}; Berechtigungen: ${perms})`);
      }
      return call(`${FB}/${ig}/media?fields=${fields}&limit=50`);
    }]
  ] : [
    ['Instagram-API', () => call(`https://graph.instagram.com/me/media?fields=${fields}&limit=50`)]
  ];
  let json = null; const errors = [];
  for (const [label, fn] of tries) {
    try { json = await fn(); console.log(`  Instagram über: ${label}`); break; }
    catch (e) { errors.push(`${label}: ${e.message}`); }
  }
  if (!json) throw new Error(errors.join(' | ') + ` [Schlüssel beginnt mit ${token.slice(0, 3)}…, Länge ${token.length}]`);
  await mkdir(THUMBS, { recursive: true });
  const out = [];
  // Nur Beiträge vom Profil-Raster (Bilder, Karussells), keine Reels
  const isFeed = (m) => m.media_product_type ? m.media_product_type === 'FEED' : m.media_type !== 'VIDEO';
  const all = [...(json.data || [])];
  // Weiterblättern, bis genug Bild-Beiträge gefunden sind (höchstens 20 Seiten à 50 Posts)
  let next = json.paging?.next;
  for (let page = 1; next && page < 20 && all.filter(isFeed).length < count; page++) {
    const r = await fetch(next);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) { warn('Instagram weiterblättern: ' + (j.error?.message || `HTTP ${r.status}`)); break; }
    all.push(...(j.data || []));
    next = j.paging?.next;
  }
  const kinds = {};
  for (const m of all) { const k = `${m.media_product_type || '?'}/${m.media_type}`; kinds[k] = (kinds[k] || 0) + 1; }
  console.log(`  Instagram: ${all.length} Posts durchsucht – ${JSON.stringify(kinds)}`);
  const feedPosts = all.filter(isFeed);
  for (const m of feedPosts.slice(0, count)) {
    let thumb = '';
    const src = m.media_type === 'VIDEO' ? (m.thumbnail_url || '') : (m.media_url || m.thumbnail_url || '');
    if (src) {
      // Instagram-Bildlinks laufen ab, darum wird das Bild gespeichert
      const name = `ig-${m.id}.jpg`;
      try { await writeFile(join(THUMBS, name), await get(src, 'buffer')); thumb = `data/thumbs/${name}`; }
      catch (e) { warn('Instagram-Bild: ' + e.message); }
    }
    const caption = (m.caption || '').split('\n')[0].trim();
    out.push({
      platform: 'instagram',
      url: m.permalink,
      title: caption.length > 110 ? caption.slice(0, 107) + '…' : (caption || (m.media_type === 'VIDEO' ? 'Neues Reel' : 'Neuer Post')),
      thumb,
      date: m.timestamp ? new Date(m.timestamp).toISOString() : null
    });
  }
  return out;
}

// Neueste Letterboxd-Reviews (nur Einträge mit geschriebenem Text) aus dem RSS-Feed
async function reviews(cfg) {
  const lb = cfg.letterboxd || {};
  if (!lb.user) return [];
  const xml = await get(`https://letterboxd.com/${encodeURIComponent(lb.user)}/rss/`);
  const tag = (s, t) => decode((s.match(new RegExp(`<${t}(?:\\s[^>]*)?>([^<]*)</${t}>`)) || [])[1] || '');
  const out = [];
  for (const it of xml.split('<item>').slice(1)) {
    const link = tag(it, 'link');
    if (!/\/film\//.test(link)) continue; // Listen u. Ä. überspringen
    const desc = (it.match(/<description><!\[CDATA\[([\s\S]*?)\]\]>/) || [])[1] || '';
    const poster = (desc.match(/<img src="([^"]+)"/) || [])[1] || '';
    const paras = [...desc.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => m[1])
      .filter((p) => !/^\s*<img/.test(p))
      .map((p) => decode(p.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')).trim())
      .filter(Boolean);
    const spoiler = paras.some((p) => /may contain spoilers/i.test(p));
    const text = paras.filter((p) => !/may contain spoilers/i.test(p) && !/^Watched on /.test(p)).join('\n\n');
    out.push({
      id: tag(it, 'guid'),
      title: tag(it, 'letterboxd:filmTitle'),
      year: tag(it, 'letterboxd:filmYear'),
      rating: parseFloat(tag(it, 'letterboxd:memberRating')) || null,
      liked: tag(it, 'letterboxd:memberLike') === 'Yes',
      rewatch: tag(it, 'letterboxd:rewatch') === 'Yes',
      watched: tag(it, 'letterboxd:watchedDate') || null,
      url: link, poster, text, spoiler
    });
  }
  return out;
}

// Letterboxd-Statistik. Der Feed enthält nur die letzten ~50 Einträge, darum merkt sich das Skript
// jeden Eintrag in data/letterboxd-diary.json. So wird die Statistik mit der Zeit vollständig.
const DIARY = join(ROOT, 'data', 'letterboxd-diary.json');
async function letterboxdStats(entries) {
  let diary = { entries: [] };
  try { diary = JSON.parse(await readFile(DIARY, 'utf8')); } catch {}
  // Schlüssel: Titel + Jahr + Datum, damit Einträge aus Feed und Export nicht doppelt zählen
  const key = (e) => `${e.title}|${e.year}|${e.watched}`;
  const known = new Map(diary.entries.map((e) => [key(e), e]));
  for (const e of entries) {
    if (!e.watched) continue;
    const prev = known.get(key(e)) || {};
    known.set(key(e), { ...prev, id: e.id, title: e.title, year: e.year, rating: e.rating, liked: e.liked, watched: e.watched,
      rewatch: e.rewatch, url: e.url, poster: e.poster || prev.poster || '', text: e.text || prev.text || '', spoiler: e.spoiler });
  }
  const all = [...known.values()].sort((a, b) => b.watched.localeCompare(a.watched));
  // Laufzeit je Film einmalig von der Filmseite holen und im Tagebuch merken
  const filmSlug = (u) => (/\/film\/([^/]+)/.exec(u || '') || [])[1] || '';
  const runtimes = new Map(all.filter((e) => e.runtime).map((e) => [filmSlug(e.url), e.runtime]));
  let fetched = 0;
  for (const e of all) {
    if (e.runtime || !(e.url || e.boxd) || fetched >= 120) continue;
    let slug = filmSlug(e.url);
    try {
      // Einträge aus dem Letterboxd-Export haben nur einen Kurzlink (boxd.it), der zum Eintrag weiterleitet
      if (!slug) { fetched++; slug = filmSlug((await fetch(e.boxd, { headers: { 'user-agent': UA } })).url); }
      if (slug && !runtimes.has(slug)) {
        fetched++;
        runtimes.set(slug, Number((await get('https://letterboxd.com/film/' + slug + '/')).match(/(\d+)&nbsp;mins/)?.[1]) || 0);
      }
    } catch (err) { warn('Filmlänge: ' + err.message); }
    if (runtimes.get(slug)) e.runtime = runtimes.get(slug);
  }
  // Ab wann sind die Daten lückenlos? Nach einem Letterboxd-Export von Anfang an (complete),
  // sonst ab dem ältesten Eintrag, den das Skript je gesehen hat.
  const since = diary.since && diary.since < (all.at(-1)?.watched || '9') ? diary.since : (all.at(-1)?.watched || null);
  await writeFile(DIARY, JSON.stringify({ since, complete: !!diary.complete, entries: all }, null, 1) + '\n');

  const now = new Date();
  const y = String(now.getFullYear());
  const m = `${y}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rated = all.filter((e) => e.rating);
  return {
    since,
    year: y,
    yearCount: all.filter((e) => e.watched.startsWith(y)).length,
    yearComplete: !!diary.complete || (!!since && since <= `${y}-01-01`),
    monthCount: all.filter((e) => e.watched.startsWith(m)).length,
    monthComplete: !!diary.complete || (!!since && since <= `${m}-01`),
    total: all.length,
    avg: rated.length ? Math.round((rated.reduce((s, e) => s + e.rating, 0) / rated.length) * 10) / 10 : null,
    likes: all.filter((e) => e.liked).length,
    minutes: all.reduce((s, e) => s + (e.runtime || 0), 0),
    // Bestbewertet: höchste Sterne, bei Gleichstand die neueren zuerst; jeder Film nur einmal
    top: (() => {
      const seen = new Set();
      return [...rated].sort((a, b) => b.rating - a.rating || b.watched.localeCompare(a.watched))
        .filter((e) => { const k = e.title + e.year; if (seen.has(k)) return false; seen.add(k); return true; })
        .slice(0, 6)
        .map(({ id, ...e }) => e);
    })()
  };
}

// Aktive Instagram-Stories (nur die letzten 24 Stunden). Bilder werden gespeichert,
// von Video-Stories nur das Vorschaubild (Videos würden das Repo zu stark aufblähen).
async function stories(cfg) {
  const token = (process.env.IG_TOKEN || '').trim().replace(/^["']|["']$/g, '');
  if (!token) return [];
  const fields = 'id,media_type,media_url,thumbnail_url,permalink,timestamp';
  const igId = cfg.instagram?.userId;
  const url = token.startsWith('EAA')
    ? `https://graph.facebook.com/v21.0/${igId || 'me'}/stories?fields=${fields}`
    : `https://graph.instagram.com/me/stories?fields=${fields}`;
  const r = await fetch(url + '&access_token=' + encodeURIComponent(token));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.message || `HTTP ${r.status}`);
  await mkdir(THUMBS, { recursive: true });
  const out = [];
  // Älteste zuerst, wie auf Instagram
  const list = (j.data || []).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  for (const s of list) {
    const video = s.media_type === 'VIDEO';
    const src = video ? s.thumbnail_url : s.media_url;
    let img = '';
    if (src) {
      const name = `story-${s.id}.jpg`;
      try { await writeFile(join(THUMBS, name), await get(src, 'buffer')); img = `data/thumbs/${name}`; }
      catch (e) { warn('Story-Bild: ' + e.message); }
    }
    // Videos nicht speichern, sondern direkt von Instagram abspielen (Link wird bei jedem Update erneuert)
    out.push({ video, img, src: video ? (s.media_url || '') : '', url: s.permalink || '', date: s.timestamp ? new Date(s.timestamp).toISOString() : null });
  }
  return out;
}

// Profilbild vom YouTube-Kanal (für den Kreis oben), falls in config.json keins gesetzt ist
async function avatar(cfg) {
  if (cfg.avatar || !cfg.youtube?.handle) return [];
  const handle = cfg.youtube.handle.startsWith('@') ? cfg.youtube.handle : '@' + cfg.youtube.handle;
  const html = await get(`https://www.youtube.com/${handle}`);
  const img = decode((html.match(/<meta property="og:image" content="([^"]+)/) || [])[1] || '');
  if (!img) return [];
  // Bild lokal speichern, damit es nicht von Googles Server nachgeladen werden muss
  await mkdir(THUMBS, { recursive: true });
  await writeFile(join(THUMBS, 'avatar.jpg'), await get(img.replace(/=s\d+-/, '=s240-'), 'buffer'));
  return ['data/thumbs/avatar.jpg'];
}

// Twitch-Offline-Banner über die offizielle Helix-API (App-Zugang, kein Login nötig).
// Braucht TWITCH_CLIENT_ID und TWITCH_CLIENT_SECRET (auf GitHub als Secrets).
async function twitchBanner(cfg) {
  const id = (process.env.TWITCH_CLIENT_ID || '').trim();
  const secret = (process.env.TWITCH_CLIENT_SECRET || '').trim();
  if (!id || !secret || !cfg.twitch?.channel) { console.log('  (keine Twitch-Schlüssel gesetzt, Offline-Banner wird übersprungen)'); return []; }
  const tr = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' })
  });
  const tj = await tr.json().catch(() => ({}));
  if (!tj.access_token) throw new Error('Twitch-Anmeldung: ' + (tj.message || `HTTP ${tr.status}`));
  const ur = await fetch(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(cfg.twitch.channel.toLowerCase())}`,
    { headers: { 'Client-Id': id, Authorization: `Bearer ${tj.access_token}` } });
  const uj = await ur.json().catch(() => ({}));
  if (!ur.ok) throw new Error(uj.message || `HTTP ${ur.status}`);
  const src = uj.data?.[0]?.offline_image_url;
  if (!src) { console.log('  (auf Twitch ist kein Offline-Banner hinterlegt)'); return []; }
  // Dateiname aus der Bild-Adresse, damit ein neuer Banner auch neu geladen wird
  const tag = (src.match(/([0-9a-f-]{8,})/i) || [])[1] || 'banner';
  const name = `twitch-offline-${tag.slice(0, 12)}.${/\.png/i.test(src) ? 'png' : 'jpg'}`;
  await mkdir(THUMBS, { recursive: true });
  await writeFile(join(THUMBS, name), await get(src, 'buffer'));
  return [`data/thumbs/${name}`];
}

// Twitch-Extras über die Helix-API: beliebteste Clips, letzter Stream, nächster geplanter Stream
async function twitchExtras(cfg) {
  const id = (process.env.TWITCH_CLIENT_ID || '').trim();
  const secret = (process.env.TWITCH_CLIENT_SECRET || '').trim();
  if (!id || !secret || !cfg.twitch?.channel) return null;
  const tr = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' })
  });
  const tj = await tr.json().catch(() => ({}));
  if (!tj.access_token) throw new Error('Twitch-Anmeldung: ' + (tj.message || `HTTP ${tr.status}`));
  const api = async (path, okMissing = false) => {
    const r = await fetch('https://api.twitch.tv/helix/' + path, { headers: { 'Client-Id': id, Authorization: `Bearer ${tj.access_token}` } });
    if (okMissing && r.status === 404) return { data: null };
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${path.split('?')[0]}: ${j.message || r.status}`);
    return j;
  };
  const user = (await api(`users?login=${encodeURIComponent(cfg.twitch.channel.toLowerCase())}`)).data?.[0];
  if (!user) throw new Error('Twitch-Kanal nicht gefunden');
  const uid = user.id;

  // Clips: die 3 neuesten, aber nur aus den letzten 7 Tagen (nach einer längeren Pause fällt der Bereich weg)
  const since = new Date(Date.now() - (cfg.twitch?.clipDays || 7) * 864e5).toISOString();
  const clipsRaw = (await api(`clips?broadcaster_id=${uid}&started_at=${encodeURIComponent(since)}&first=100`)).data || [];
  const top = clipsRaw.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, cfg.twitch?.clips || 3);
  await mkdir(THUMBS, { recursive: true });
  const clips = [];
  for (const c of top) {
    let thumb = '';
    if (c.thumbnail_url) {
      const name = `clip-${String(c.id).replace(/[^\w-]/g, '').slice(0, 60)}.jpg`;
      try { await writeFile(join(THUMBS, name), await get(c.thumbnail_url, 'buffer')); thumb = `data/thumbs/${name}`; }
      catch (e) { warn('Clip-Bild: ' + e.message); }
    }
    clips.push({ title: c.title, url: c.url, thumb, views: c.view_count, date: c.created_at, duration: c.duration });
  }

  // Letzter Stream: Datum aus dem neuesten VOD (falls VODs gespeichert werden), Spiel aus den Kanal-Infos
  const channel = (await api(`channels?broadcaster_id=${uid}`)).data?.[0] || {};
  const vod = (await api(`videos?user_id=${uid}&type=archive&first=1`)).data?.[0];
  const last = vod || channel.game_name
    ? { date: vod?.created_at || null, duration: vod?.duration || '', title: vod?.title || channel.title || '', game: channel.game_name || '' }
    : null;

  // Nächster Stream aus dem Twitch-Streamplan (falls eingerichtet)
  const sched = (await api(`schedule?broadcaster_id=${uid}&first=10`, true)).data;
  const seg = (sched?.segments || []).find((s) => !s.canceled_until && Date.parse(s.end_time || s.start_time) > Date.now());
  const next = seg ? { start: seg.start_time, end: seg.end_time || null, title: seg.title || '', game: seg.category?.name || '' } : null;

  return { clips, last, next };
}

// Pile of Games (pileof.games): neueste Einträge, Reviews und Statistik vom öffentlichen Profil.
// Die Seite liefert ihre Daten als Next.js-Schnipsel ("self.__next_f.push"), die hier ausgelesen werden.
function nextData(html) {
  return [...html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)]
    .map((m) => JSON.parse('"' + m[1] + '"')).join('');
}
function initialItems(s) {
  const k = '"initialItems":';
  const i = s.indexOf(k);
  if (i < 0) return [];
  let j = i + k.length, d = 0;
  for (; j < s.length; j++) {
    const ch = s[j];
    if (ch === '"') { j++; while (s[j] !== '"') { if (s[j] === '\\') j++; j++; } continue; }
    if (ch === '[' || ch === '{') d++;
    else if (ch === ']' || ch === '}') { d--; if (!d) { j++; break; } }
  }
  return JSON.parse(s.slice(i + k.length, j));
}
async function games(cfg) {
  const user = cfg.games?.user;
  if (!user) return null;
  const base = `https://pileof.games/u/${encodeURIComponent(user)}`;
  const diaryPage = nextData(await get(`${base}/diary`));
  const reviewPage = nextData(await get(`${base}/reviews`));
  const diary = initialItems(diaryPage);
  if (!diary.length) throw new Error('keine Einträge gefunden');
  // Geschriebene Reviews (Originaltext) je Spiel
  const texts = new Map(initialItems(reviewPage).map((r) => [r.game?.slug, r]));
  // Lange Texte stehen als Verweis ("$2c") in einem eigenen Schnipsel: "2c:T<Länge in Bytes, hex>,<Text>"
  const resolveIn = (page, v) => {
    const m = /^\$([0-9a-f]+)$/.exec(v || '');
    if (!m) return v || '';
    const at = page.indexOf(m[1] + ':T');
    if (at < 0) return '';
    const comma = page.indexOf(',', at);
    const len = parseInt(page.slice(at + m[1].length + 2, comma), 16);
    return Buffer.from(page.slice(comma + 1, comma + 1 + len * 2)).subarray(0, len).toString('utf8');
  };
  const resolve = (v) => resolveIn(reviewPage, v);
  // Ein Spiel kann mehrfach im Tagebuch stehen (z. B. "durchgespielt" und "Review"): nur der neueste Eintrag zählt
  const seen = new Set();
  const list = [];
  for (const e of diary) {
    const g = e.game || {};
    if (!g.slug || seen.has(g.slug)) continue;
    seen.add(g.slug);
    const rv = texts.get(g.slug);
    list.push({
      slug: g.slug,
      title: g.name,
      year: g.releaseYear ? String(g.releaseYear) : '',
      rating: typeof e.rating === 'number' ? e.rating / 2 : null, // POG bewertet mit 1–10, die Seite zeigt Sterne bis 5
      liked: !!e.liked || diary.some((x) => x.game?.slug === g.slug && x.liked),
      done: diary.some((x) => x.game?.slug === g.slug && x.completed),
      // Spielstunden: höchster eingetragener Gesamtwert aus allen Einträgen zum Spiel
      hours: Math.max(0, ...diary.filter((x) => x.game?.slug === g.slug).map((x) => Number(x.hoursTotal ?? x.hoursPlayed) || 0)) || null,
      watched: e.loggedOn || null,
      url: `https://pileof.games/games/${g.slug}`,
      cover: g.coverImageId || '',
      text: rv && !rv.containsSpoilers ? resolve(rv.body).trim() : '',
      spoiler: !!(rv && rv.containsSpoilers)
    });
  }
  // Ganze Spielesammlung: Die Seite /games liefert die Liste nur mit Status-Filter direkt mit,
  // darum jeden Status einzeln abrufen (das Tagebuch zeigt nur die neuesten 30 Einträge).
  const gamesPage = nextData(await get(`${base}/games`));
  const statuses = Object.keys(JSON.parse(gamesPage.match(/"statuses":(\{[^}]*\})/)?.[1] || '{}'));
  for (const st of statuses) {
    let page;
    try { page = nextData(await get(`${base}/games?status=${encodeURIComponent(st)}`)); }
    catch (e) { warn(`Spiele (${st}): ${e.message}`); continue; }
    const items = initialItems(page);
    const total = Number(page.match(/"resultCount":(\d+)/)?.[1]) || 0;
    if (total > items.length) warn(`Spiele (${st}): nur ${items.length} von ${total} geladen`);
    for (const g of items) {
      const known = list.find((x) => x.slug === g.slug);
      const rating = typeof g.rating === 'number' ? g.rating / 2 : null;
      if (known) {
        known.rating ??= rating;
        known.liked ||= !!g.liked;
        known.done ||= st === 'finished';
        known.hours ||= Number(g.hours) || null;
        continue;
      }
      seen.add(g.slug);
      list.push({
        slug: g.slug,
        title: g.name,
        year: g.releaseYear ? String(g.releaseYear) : '',
        rating,
        liked: !!g.liked,
        done: st === 'finished',
        hours: Number(g.hours) || null,
        watched: null,
        url: `https://pileof.games/games/${g.slug}`,
        cover: g.coverImageId || '',
        text: '',
        spoiler: false
      });
    }
  }

  // Ältere Reviews: Das Profil zeigt nur die 10 neuesten. Die übrigen stehen auf der Seite des jeweiligen Spiels.
  // Schon bekannte Texte aus dem letzten Lauf übernehmen; sonst die Spielseite abrufen (Bestbewertete zuerst).
  const oldText = new Map((old.games?.all || []).filter((x) => x.text || x.spoiler).map((x) => [x.url, x]));
  const missing = list.filter((x) => !x.text && !x.spoiler);
  for (const x of missing) { const o = oldText.get(x.url); if (o) { x.text = o.text || ''; x.spoiler = !!o.spoiler; } }
  const todo = missing.filter((x) => !x.text && !x.spoiler).sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 25);
  for (const x of todo) {
    try {
      const page = nextData(await get(`https://pileof.games/games/${encodeURIComponent(x.slug)}`));
      const mine = initialItems(page).find((r) => r.author?.username?.toLowerCase() === user.toLowerCase());
      if (mine) { x.spoiler = !!mine.containsSpoilers; x.text = x.spoiler ? '' : resolveIn(page, mine.body).trim(); }
    } catch (e) { warn(`Game-Review (${x.slug}): ${e.message}`); }
  }

  // Cover lokal speichern
  await mkdir(THUMBS, { recursive: true });
  for (const g of list) {
    if (!g.cover) { g.poster = ''; continue; }
    const name = `game-${g.cover}.jpg`;
    try { await writeFile(join(THUMBS, name), await get(`https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover}.jpg`, 'buffer')); g.poster = `data/thumbs/${name}`; }
    catch (e) { warn('Spiele-Cover: ' + e.message); g.poster = ''; }
  }
  const clean = list.map(({ slug, cover, ...r }) => r);
  const rated = clean.filter((g) => g.rating);
  const num = (re) => Number((diaryPage.match(re)?.[1] || '').replace(/[,.]/g, '')) || 0;
  const count = cfg.games?.count || 6;
  return {
    recent: clean.slice(0, count),
    all: clean,
    top: [...rated].sort((a, b) => b.rating - a.rating || (Date.parse(b.watched) || 0) - (Date.parse(a.watched) || 0)).slice(0, count),
    stats: {
      entries: num(/([\d,.]+) entries/),
      hours: num(/([\d,.]+) hours/),
      games: seen.size,
      avg: rated.length ? Math.round(rated.reduce((s, g) => s + g.rating, 0) / rated.length * 10) / 10 : null,
      likes: clean.filter((g) => g.liked).length
    }
  };
}

// AniList: öffentliche Animeliste (ohne "Geplant") über die offizielle GraphQL-Schnittstelle, ohne Schlüssel.
async function anime(cfg) {
  const user = cfg.anime?.user;
  if (!user) return null;
  const query = `query ($u: String) {
    MediaListCollection(userName: $u, type: ANIME) { lists { entries {
      status progress updatedAt score(format: POINT_10_DECIMAL)
      media { id format episodes siteUrl title { romaji english } startDate { year month day } coverImage { extraLarge large }
        relations { edges { relationType node { id } } } }
    } } }
    User(name: $u) { statistics { anime { minutesWatched episodesWatched } } }
  }`;
  const r = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
    body: JSON.stringify({ query, variables: { u: user } })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(j.errors?.[0]?.message || `HTTP ${r.status}`);
  // Jeder Anime nur einmal (eigene Listen können Einträge doppelt enthalten), "Geplant" weglassen
  const byId = new Map();
  for (const e of (j.data?.MediaListCollection?.lists || []).flatMap((l) => l.entries || [])) {
    if (e.status !== 'PLANNING' && e.media) byId.set(e.media.id, e);
  }
  const seen = [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if (!seen.length) throw new Error('Liste leer oder privat');
  const STATUS = { CURRENT: 'Schaut gerade', REPEATING: 'Schaut erneut', PAUSED: 'Pausiert', DROPPED: 'Abgebrochen' };
  await mkdir(THUMBS, { recursive: true });
  const have = new Set(await readdir(THUMBS));
  const one = [];
  for (const e of seen) {
    const m = e.media;
    const name = `anime-al-${m.id}.jpg`;
    let poster = '';
    if (have.has(name)) poster = `data/thumbs/${name}`;
    else if (m.coverImage?.extraLarge || m.coverImage?.large) {
      try { await writeFile(join(THUMBS, name), await get(m.coverImage.extraLarge || m.coverImage.large, 'buffer')); poster = `data/thumbs/${name}`; }
      catch (err) { warn('Anime-Bild: ' + err.message); }
    }
    const done = e.status === 'COMPLETED';
    const sd = m.startDate || {};
    one.push({
      id: m.id, format: m.format, start: (sd.year || 9999) * 1e4 + (sd.month || 12) * 100 + (sd.day || 31),
      links: (m.relations?.edges || []).filter((x) => x.relationType === 'SEQUEL' || x.relationType === 'PREQUEL').map((x) => x.node.id),
      updated: e.updatedAt || 0,
      title: m.title.english || m.title.romaji,
      alt: m.title.english && m.title.romaji && m.title.english !== m.title.romaji ? m.title.romaji : '',
      year: sd.year ? String(sd.year) : '',
      // AniList speichert bis 10 (mit Kommastellen), die Seite zeigt Sterne bis 5 in halben Schritten
      score: e.score || 0,
      done,
      state: STATUS[e.status] || '',
      eps: done ? m.episodes || e.progress || null : e.progress || null,
      url: m.siteUrl || `https://anilist.co/anime/${m.id}`,
      poster
    });
  }
  // Staffeln einer Reihe zusammenfassen: Fortsetzungen (Sequel/Prequel) hängen zusammen, auch über einen
  // Film dazwischen. Filme selbst bleiben eigene Einträge.
  const byMedia = new Map(one.map((x) => [x.id, x]));
  const root = new Map(one.map((x) => [x.id, x.id]));
  const find = (id) => { while (root.get(id) !== id) id = root.get(id); return id; };
  for (const x of one) for (const y of x.links) if (byMedia.has(y)) root.set(find(x.id), find(y));
  // Fehlt eine Staffel dazwischen in der Liste, reißt die Kette: dann hilft der gleiche Grundname
  // ("Attack on Titan Final Season" → "Attack on Titan").
  const baseName = (t) => {
    const b = String(t).replace(/\s*(?:\d+(?:st|nd|rd|th)[\s-]*(?:season|cour)|season\s*\d+|part\s*\d+|final season)\b.*$/i, '').trim() || String(t);
    return b.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
  };
  const byName = new Map();
  for (const x of one) {
    if (x.format === 'MOVIE') continue;
    const k = baseName(x.title);
    if (byName.has(k)) root.set(find(x.id), find(byName.get(k))); else byName.set(k, x.id);
  }
  const groups = new Map();
  for (const x of one) {
    const key = x.format === 'MOVIE' ? 'm' + x.id : 'g' + find(x.id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(x);
  }
  const list = [...groups.values()].map((g) => {
    g.sort((a, b) => a.start - b.start);
    const first = g[0];
    const scored = g.filter((x) => x.score);
    const avg = scored.length ? scored.reduce((n, x) => n + x.score, 0) / scored.length : 0;
    const latest = [...g].sort((a, b) => b.updated - a.updated)[0];
    const open = g.filter((x) => !x.done).sort((a, b) => b.updated - a.updated)[0];
    const eps = g.reduce((n, x) => n + (x.eps || 0), 0);
    return {
      title: first.title,
      alt: first.alt,
      year: first.year,
      rating: avg ? Math.round(avg) / 2 : null,
      done: !open,
      state: open ? open.state : '',
      eps: eps || null,
      seasons: g.length > 1 ? g.length : undefined,
      parts: g.length > 1 ? g.map((x) => ({ title: x.title, alt: x.alt, rating: x.score ? Math.round(x.score) / 2 : null, state: x.done ? '' : x.state })) : undefined,
      watched: latest.updated ? new Date(latest.updated * 1000).toISOString() : null,
      url: first.url,
      poster: first.poster || (g.find((x) => x.poster) || {}).poster || ''
    };
  }).sort((a, b) => Date.parse(b.watched || 0) - Date.parse(a.watched || 0));
  const rated = list.filter((x) => x.rating);
  const count = cfg.anime?.count || 6;
  const st = j.data?.User?.statistics?.anime || {};
  return {
    recent: list.slice(0, count),
    all: list,
    top: [...rated].sort((a, b) => b.rating - a.rating || Date.parse(b.watched) - Date.parse(a.watched)).slice(0, count),
    stats: {
      anime: list.length,
      done: list.filter((x) => x.done).length,
      minutes: st.minutesWatched || 0,
      episodes: st.episodesWatched || list.reduce((n, x) => n + (x.eps || 0), 0),
      avg: rated.length ? Math.round(rated.reduce((n, x) => n + x.rating, 0) / rated.length * 10) / 10 : null
    }
  };
}

// Trakt: gesehene und bewertete Serien vom öffentlichen Profil (braucht nur den Client-ID-Schlüssel der App).
async function series(cfg) {
  const user = cfg.series?.user;
  const key = (process.env.TRAKT_CLIENT_ID || '').trim();
  if (!user) return null;
  if (!key) { console.log('  (kein TRAKT_CLIENT_ID gesetzt, Serien werden übersprungen)'); return null; }
  const api = async (path) => {
    const r = await fetch('https://api.trakt.tv' + path, {
      headers: { 'content-type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': key, 'user-agent': 'retreax-website/1.0' }
    });
    if (r.status === 401 || r.status === 403) throw new Error(`Trakt ${r.status}: Profil privat oder Schlüssel falsch`);
    if (!r.ok) throw new Error(`Trakt ${r.status} bei ${path}`);
    return r.json();
  };
  const u = encodeURIComponent(user);
  const [watched, ratings, stats] = await Promise.all([
    api(`/users/${u}/watched/shows?extended=full,images`),
    api(`/users/${u}/ratings/shows?extended=full,images`),
    api(`/users/${u}/stats`).catch(() => null)
  ]);
  // "Unbekanntes Datum" speichert Trakt als Platzhalter (1970); solche Daten zählen nicht als Datum
  const real = (d) => (d && Date.parse(d) > Date.UTC(1980, 0, 1) ? d : null);
  const shows = new Map();
  const entry = (show) => {
    const id = show.ids?.trakt;
    if (!shows.has(id)) shows.set(id, { show, rating: null, rated: null, eps: 0, last: null });
    return shows.get(id);
  };
  for (const w of watched || []) {
    const e = entry(w.show);
    e.eps = (w.seasons || []).filter((s) => s.number > 0).reduce((n, s) => n + (s.episodes || []).length, 0);
    e.last = real(w.last_watched_at);
    e.logged = w.last_updated_at || null;
  }
  // Zweiter Weg: einzelne gesehene Folgen aus dem Verlauf (falls die Übersicht oben leer bleibt)
  let history = [];
  try {
    for (let page = 1; page <= 10; page++) {
      const part = await api(`/users/${u}/history/episodes?limit=1000&page=${page}&extended=full`);
      history.push(...part);
      if (part.length < 1000) break;
    }
  } catch (err) { warn('Serien-Verlauf: ' + err.message); }
  const fromHistory = new Map();
  const runtime = new Map();
  for (const h of history) {
    if (!h.show || !h.episode || !(h.episode.season > 0)) continue;
    const e = entry(h.show);
    const set = fromHistory.get(e) || new Set();
    const k = `${h.show.ids?.trakt}:${h.episode.season}x${h.episode.number}`;
    set.add(k);
    runtime.set(k, h.episode.runtime || h.show.runtime || 0);
    fromHistory.set(e, set);
    if (real(h.watched_at) && (!e.last || h.watched_at > e.last)) e.last = h.watched_at;
  }
  for (const [e, set] of fromHistory) if (set.size > e.eps) e.eps = set.size;
  const histMinutes = [...runtime.values()].reduce((n, m) => n + m, 0);
  // Wie viele Einträge Trakt je Quelle gemeldet hat (zur Fehlersuche, wird nicht angezeigt)
  const src = { watched: (watched || []).length, history: history.length, ratings: (ratings || []).length, at: new Date().toISOString() };
  for (const r of ratings || []) {
    const e = entry(r.show);
    e.rating = r.rating;
    e.rated = r.rated_at || null;
  }
  await mkdir(THUMBS, { recursive: true });
  const have = new Set(await readdir(THUMBS));
  const list = [];
  let fullMinutes = 0, fullEpisodes = 0;
  for (const [id, e] of shows) {
    const s = e.show;
    let poster = '';
    // Poster: aus der Liste, sonst einzeln über die Serie nachladen (nicht jeder Endpunkt liefert Bilder mit)
    const pick = (im) => [im?.poster, im?.thumb, im?.fanart].flat().find((x) => typeof x === 'string' && x) || '';
    let img = pick(s.images);
    if (!img && !have.has(`serie-${id}.webp`) && !have.has(`serie-${id}.jpg`)) {
      try { img = pick((await api(`/shows/${s.ids?.slug || id}?extended=images`)).images); }
      catch (err) { warn('Serien-Bild: ' + err.message); }
      // Ersatz: TVmaze (frei, ohne Schlüssel) über die IMDb- oder TheTVDB-Nummer
      for (const [k, v] of [['imdb', s.ids?.imdb], ['thetvdb', s.ids?.tvdb]]) {
        if (img || !v) continue;
        try {
          const r = await fetch(`https://api.tvmaze.com/lookup/shows?${k}=${encodeURIComponent(v)}`, { headers: { 'user-agent': 'retreax-website/1.0' } });
          if (r.ok) img = (await r.json()).image?.medium || '';
        } catch {}
      }
    }
    if (!img) {
      const known = [`serie-${id}.webp`, `serie-${id}.jpg`].find((n) => have.has(n));
      if (known) poster = `data/thumbs/${known}`;
    }
    if (img) {
      const ext = /\.webp$/i.test(img) ? 'webp' : 'jpg';
      const name = `serie-${id}.${ext}`;
      if (have.has(name)) poster = `data/thumbs/${name}`;
      else {
        try { await writeFile(join(THUMBS, name), await get(/^https?:/.test(img) ? img : 'https://' + img, 'buffer')); poster = `data/thumbs/${name}`; }
        catch (err) { warn('Serien-Bild: ' + err.message); }
      }
    }
    const aired = s.aired_episodes || 0;
    // Stunden so gerechnet, als wäre jede Serie komplett geschaut: alle bisher ausgestrahlten Folgen × Folgenlänge
    fullMinutes += aired * (s.runtime || 0);
    fullEpisodes += aired;
    list.push({
      title: s.title,
      year: s.year ? String(s.year) : '',
      rating: e.rating ? e.rating / 2 : null, // Trakt bewertet mit 1–10, die Seite zeigt Sterne bis 5
      done: !!aired && e.eps >= aired && s.status === 'ended',
      state: '',
      eps: e.eps || null,
      // Angezeigt wird nur ein echtes Schau-Datum; sortiert wird nach der letzten Aktivität
      watched: e.last || null,
      logged: [e.last, e.logged, e.rated].filter(Boolean).sort().at(-1) || null,
      url: `https://trakt.tv/shows/${s.ids?.slug || id}`,
      poster
    });
  }
  list.sort((a, b) => (Date.parse(b.logged) || 0) - (Date.parse(a.logged) || 0));
  const rated = list.filter((x) => x.rating);
  const count = cfg.series?.count || 6;
  return {
    recent: list.slice(0, count),
    all: list,
    top: [...rated].sort((a, b) => b.rating - a.rating || (Date.parse(b.watched) || 0) - (Date.parse(a.watched) || 0)).slice(0, count),
    stats: {
      series: list.length,
      episodes: fullEpisodes || stats?.episodes?.watched || list.reduce((n, x) => n + (x.eps || 0), 0),
      minutes: fullMinutes || Math.max(stats?.episodes?.minutes || 0, histMinutes),
      src,
      avg: rated.length ? Math.round(rated.reduce((s, x) => s + x.rating, 0) / rated.length * 10) / 10 : null
    }
  };
}

const cfg = JSON.parse(await readFile(CONFIG, 'utf8'));
let old = {};
try { old = JSON.parse(await readFile(OUT, 'utf8')); } catch {}

const safe = async (label, fn, fallback) => {
  try { const r = await fn(); console.log(`✓ ${label}: ${r.length}`); return r; }
  catch (e) { warn(`${label}: ${e.message} (alter Stand bleibt)`); return fallback; }
};

const feed = {
  youtube: await safe('YouTube', () => youtube(cfg), old.youtube || []),
  posts: await safe('Posts', () => posts(cfg), old.posts || []),
  instagram: await safe('Instagram', () => instagram(cfg), old.instagram || []),
  // Stories: bei einem Fehler nur noch nicht abgelaufene alte behalten
  stories: await safe('Instagram-Stories', () => stories(cfg), (old.stories || []).filter((s) => Date.now() - Date.parse(s.date) < 864e5)),
  tiktok: await safe('TikTok', () => tiktok(cfg), old.tiktok || []),
  reviews: [],
  lbStats: old.lbStats || null,
  avatar: (await safe('Profilbild', () => avatar(cfg), old.avatar ? [old.avatar] : []))[0] || '',
  twitchOffline: (await safe('Twitch-Banner', () => twitchBanner(cfg), old.twitchOffline ? [old.twitchOffline] : []))[0] || ''
};

// Letterboxd: neueste Einträge (mit oder ohne Text) und Statistik aus demselben Feed
{
  const entries = await safe('Letterboxd', () => reviews(cfg), null);
  if (entries) {
    feed.reviews = entries.slice(0, cfg.letterboxd?.count || 6).map(({ id, ...r }) => r);
    try { feed.lbStats = await letterboxdStats(entries); } catch (e) { warn('Letterboxd-Statistik: ' + e.message); }
  } else feed.reviews = old.reviews || [];
}

// Twitch-Clips, letzter und nächster Stream
try {
  const t = await twitchExtras(cfg);
  if (t) { feed.twitch = t; console.log('✓ Twitch-Clips: ' + t.clips.length + (t.last ? ', letzter Stream bekannt' : '') + (t.next ? ', nächster Stream geplant' : '')); }
} catch (e) { warn('Twitch-Extras: ' + e.message + ' (alter Stand bleibt)'); if (old.twitch) feed.twitch = old.twitch; }

// Games von Pile of Games
try {
  const g = await games(cfg);
  if (g) { feed.games = g; console.log('✓ Games: ' + g.recent.length); }
} catch (e) { warn('Games: ' + e.message + ' (alter Stand bleibt)'); if (old.games) feed.games = old.games; }

// Anime von AniList
try {
  const a = await anime(cfg);
  if (a) { feed.anime = a; console.log('✓ Anime: ' + a.all.length); }
} catch (e) { warn('Anime: ' + e.message + ' (alter Stand bleibt)'); if (old.anime) feed.anime = old.anime; }

// Serien von Trakt
try {
  const s = await series(cfg);
  if (s) { feed.series = s; console.log('✓ Serien: ' + s.all.length); }
  else if (old.series) feed.series = old.series;
} catch (e) { warn('Serien: ' + e.message + ' (alter Stand bleibt)'); if (old.series) feed.series = old.series; }

// Alte gespeicherte Bilder löschen, die nicht mehr gebraucht werden
try {
  const used = JSON.stringify(feed);
  for (const f of await readdir(THUMBS)) {
    if (/^(ig|tiktok|twitch-offline|story|game|anime|serie|clip)-/.test(f) && !used.includes(`data/thumbs/${f}`)) await unlink(join(THUMBS, f));
  }
} catch {}

// Nur neu schreiben, wenn sich inhaltlich etwas geändert hat (sonst unnötige Commits)
const same = JSON.stringify({ ...old, updated: undefined }) === JSON.stringify({ ...feed, updated: undefined });
if (same) { console.log('Keine Änderungen.'); }
else {
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), ...feed }, null, 2) + '\n');
  console.log('data/feed.json aktualisiert.');
}

// Cover-Rätsel: die nächsten Tage festlegen (ohne Wiederholung innerhalb von 30 Tagen)
try { const n = await updatePlan(ROOT); if (n) console.log('✓ Cover-Rätsel: ' + n + ' Tag(e) neu geplant'); }
catch (e) { warn('Cover-Rätsel-Plan: ' + e.message); }
