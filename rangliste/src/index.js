// Monatliche Rangliste für das tägliche Cover-Rätsel auf retreax.de.
// POST /submit  { day, name, token, guesses: [{ type, text }] }  → trägt ein gelöstes Rätsel von heute ein
// GET  /board?month=JJJJ-MM                                       → Top 10 des Monats
// Der Worker rechnet das Rätsel des Tages selbst nach (gleiche Auswahl wie puzzle.js) und glaubt dem
// Browser keine Punkte. Punkte: 1. Versuch 6, 2. Versuch 5, … 6. Versuch 1.

import { Duel, newCode, GAMES } from './duel.js';
export { Duel };

const SITE = 'https://retreax.de';
const ORIGINS = ['https://retreax.de', 'https://www.retreax.de', 'http://localhost:5173'];
const SEED = 'c'; // muss zu puzzle.js passen
const MAX = 6;

// Ein paar Wörter, die in Namen nicht vorkommen dürfen (Teilwort-Suche, ohne Groß/Klein)
const BLOCK = ['nazi', 'hitler', 'nigg', 'neger', 'fotze', 'hure', 'schlampe', 'wichser', 'hurensohn', 'fick', 'fuck', 'cunt', 'whore', 'bitch', 'faggot', 'schwuchtel', 'spast', 'kanake', 'sieg heil', '1488', 'porn'];

const json = (data, status, origin) => new Response(JSON.stringify(data), {
  status: status || 200,
  headers: { 'content-type': 'application/json; charset=utf-8', ...cors(origin) }
});
const cors = (origin) => ({
  'access-control-allow-origin': ORIGINS.includes(origin) ? origin : SITE,
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  vary: 'origin'
});

export const norm = (s) => String(s || '').toLocaleLowerCase('de').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const fnv = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const mix = (s) => { let h = fnv(s); h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16; return h >>> 0; };
const shift = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const START = '2026-12-06';
const GAP = 30;
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

// --- Gleiche Titel-Auswahl wie puzzle.js ---
const baseTitle = (t) => {
  const s = String(t || '').replace(/\s*(?:\d+(?:st|nd|rd|th)[\s-]*(?:season|cour)|season\s*\d+|part\s*\d+|final season)\b.*$/i, '').trim();
  const cut = s.replace(/\s+(?:[ivx]+|\d+)$/i, '').trim();
  return cut || s || String(t || '');
};
function animeGroups(list) {
  const items = list.filter((x) => x && x.title).map((x) => ({ x, key: norm(baseTitle(x.title)) })).sort((a, b) => a.key.length - b.key.length);
  const groups = [];
  for (const it of items) {
    const g = groups.find((gr) => it.key === gr.key || it.key.startsWith(gr.key + ' '));
    if (g) g.items.push(it.x); else groups.push({ key: it.key, items: [it.x] });
  }
  return groups.map((g) => {
    const rep = [...g.items].sort((a, b) => norm(a.title).length - norm(b.title).length)[0];
    const poster = rep.poster || (g.items.find((x) => x.poster) || {}).poster;
    if (!poster) return null;
    return {
      title: baseTitle(rep.title), alt: rep.alt ? baseTitle(rep.alt) : '',
      answers: g.items.flatMap((x) => [x.title, x.alt, ...(x.parts || []).flatMap((p) => [p.title, p.alt])]).filter(Boolean),
      poster, kind: 'anime', year: rep.year || '', url: rep.url || '',
      rating: rep.rating || null,
      dropped: rep.state === 'Abgebrochen'
    };
  }).filter(Boolean);
}
export async function pool() {
  const get = async (p, fb) => { try { const r = await fetch(SITE + '/' + p, { cf: { cacheTtl: 300 } }); return r.ok ? await r.json() : fb; } catch { return fb; } };
  const [feed, diary, planned] = await Promise.all([get('data/feed.json', {}), get('data/letterboxd-diary.json', { entries: [] }), get('data/puzzle.json', { days: {} })]);
  const out = [];
  const add = (list, kind) => { for (const x of list || []) if (x && x.title && x.poster) out.push({ title: x.title, alt: x.alt || '', year: x.year || '', url: x.url || x.boxd || '', rating: x.rating || null, poster: x.poster, kind }); };
  add(diary.entries, 'film');
  add(feed.series && feed.series.all, 'series');
  add(feed.games && feed.games.all, 'game');
  out.push(...animeGroups((feed.anime && feed.anime.all) || []));
  const seen = new Set();
  const list = out.filter((x) => { const k = x.kind + '|' + norm(x.title); if (seen.has(k)) return false; seen.add(k); return true; });
  return { list, fixed: planned.days || {} };
}
// Gleiche Planung wie scripts/puzzle-plan.mjs und puzzle.js: data/puzzle.json, sonst berechnet, keine Wiederholung in 30 Tagen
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
// Geplantes Cover des Tages und die nächsten (der Browser nimmt das nächste, wenn ein Bild nicht lädt)
const candidates = ({ list, fixed }, day, n = 3) => {
  const days = plan(list, fixed, day);
  const p = days[day];
  const planned = p && list.find((x) => itemKey(x) === itemKey(p));
  return [...new Set([planned, ...order(list, days, day)].filter(Boolean))].slice(0, n + 1);
};
const answersOf = (x) => [x.title, x.alt, ...(x.answers || [])].filter(Boolean).map(norm);

// --- Name prüfen ---
export function checkName(raw) {
  const name = String(raw || '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 20) return { error: 'Der Name muss 2 bis 20 Zeichen haben.' };
  if (!/^[\p{L}\p{N} ._\-]+$/u.test(name)) return { error: 'Erlaubt sind Buchstaben, Zahlen, Leerzeichen, Punkt, _ und -.' };
  const flat = norm(name).replace(/\s/g, '').replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's');
  if (BLOCK.some((w) => flat.includes(w.replace(/\s/g, '')))) return { error: 'Dieser Name ist nicht erlaubt.' };
  return { name, key: norm(name).replace(/\s/g, '') };
}

async function submit(req, env, origin) {
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Ungültige Anfrage.' }, 400, origin); }
  const day = today();
  if (body.day !== day) return json({ error: 'Nur das Rätsel von heute zählt für die Rangliste.' }, 400, origin);
  const n = checkName(body.name);
  if (n.error) return json({ error: n.error }, 400, origin);
  const token = String(body.token || '');
  if (!/^[a-zA-Z0-9_-]{20,80}$/.test(token)) return json({ error: 'Ungültige Anfrage.' }, 400, origin);
  const guesses = Array.isArray(body.guesses) ? body.guesses.slice(0, MAX + 1) : [];
  if (!guesses.length || guesses.length > MAX) return json({ error: 'Ungültige Versuche.' }, 400, origin);

  // Gelöst? Der letzte Versuch muss die richtige Antwort sein, alle davor falsch oder übersprungen.
  const list = await pool();
  const stored = await env.DB.prepare('SELECT answers FROM days WHERE day = ?').bind(day).first();
  const options = candidates(list, day).map(answersOf);
  if (stored) options.unshift(JSON.parse(stored.answers));
  const last = guesses[guesses.length - 1];
  const right = options.find((a) => last && last.type === 'right' && a.includes(norm(last.text)));
  if (!right) return json({ error: 'Das Ergebnis passt nicht zum heutigen Rätsel.' }, 400, origin);
  if (guesses.slice(0, -1).some((g) => g.type === 'right' || (g.type === 'wrong' && right.includes(norm(g.text))))) return json({ error: 'Ungültige Versuche.' }, 400, origin);
  if (!stored) await env.DB.prepare('INSERT OR IGNORE INTO days (day, answers) VALUES (?, ?)').bind(day, JSON.stringify(right)).run();

  // Name gehört dem Browser, der ihn zuerst benutzt hat
  const tokenHash = await sha(token);
  if (await env.DB.prepare('SELECT 1 AS x FROM scores WHERE day = ? AND token_hash = ?').bind(day, tokenHash).first()) {
    return json({ error: 'Für heute bist du schon eingetragen.' }, 409, origin);
  }
  const owner = await env.DB.prepare('SELECT token_hash FROM players WHERE name_key = ?').bind(n.key).first();
  if (owner && owner.token_hash !== tokenHash) return json({ error: 'Der Name ist schon vergeben. Nimm bitte einen anderen.' }, 409, origin);
  if (!owner) await env.DB.prepare('INSERT INTO players (name_key, name, token_hash, created) VALUES (?, ?, ?, ?)').bind(n.key, n.name, tokenHash, Date.now()).run();
  else await env.DB.prepare('UPDATE players SET name = ? WHERE name_key = ?').bind(n.name, n.key).run();

  const points = MAX + 1 - guesses.length;
  const res = await env.DB.prepare('INSERT OR IGNORE INTO scores (day, month, name_key, token_hash, points, tries, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(day, day.slice(0, 7), n.key, tokenHash, points, guesses.length, Date.now()).run();
  if (!res.meta.changes) return json({ error: 'Für heute bist du schon eingetragen.' }, 409, origin);
  return json({ ok: true, name: n.name, points, board: await board(env, day.slice(0, 7)) }, 200, origin);
}

async function board(env, month) {
  const { results } = await env.DB.prepare(
    `SELECT p.name AS name, SUM(s.points) AS points, COUNT(*) AS days
     FROM scores s JOIN players p ON p.name_key = s.name_key
     WHERE s.month = ? GROUP BY s.name_key ORDER BY points DESC, days ASC, MIN(s.created) ASC LIMIT 10`
  ).bind(month).all();
  return { month, top: results };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    try {
      // 1v1 in der Timeline
      if (url.pathname === '/duel/new') return json({ code: newCode() }, 200, origin);
      const room = url.pathname.match(/^\/duel\/room\/([A-Z0-9]{5})$/);
      if (room || url.pathname === '/duel/queue') {
        if (req.headers.get('upgrade') !== 'websocket') return json({ error: 'Nur per WebSocket.' }, 426, origin);
        if (!ORIGINS.includes(origin)) return json({ error: 'Nicht erlaubt.' }, 403, origin);
        const game = GAMES.includes(url.searchParams.get('game')) ? url.searchParams.get('game') : 'tl';
        const id = env.DUEL.idFromName(room ? 'room:' + room[1] : 'lobby:' + game);
        return env.DUEL.get(id).fetch(req);
      }
      if (req.method === 'POST' && url.pathname === '/submit') return await submit(req, env, origin);
      if (req.method === 'GET' && url.pathname === '/board') {
        const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : today().slice(0, 7);
        return json(await board(env, month), 200, origin);
      }
      return json({ error: 'Nicht gefunden.' }, 404, origin);
    } catch (e) {
      return json({ error: 'Serverfehler, bitte später nochmal versuchen.' }, 500, origin);
    }
  }
};
