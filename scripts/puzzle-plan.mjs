// Plan fürs tägliche Cover-Rätsel: data/puzzle.json legt fest, welches Cover an welchem Tag dran ist.
// Einmal geplante Tage ändern sich nie mehr (sonst würden Spielstände im Browser verloren gehen),
// neue Tage werden so gewählt, dass sich innerhalb von 30 Tagen kein Cover wiederholt.
// Die gleiche Auswahl steckt auch in puzzle.js und rangliste/src/index.js; Änderungen dort mitziehen.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const START = '2026-12-06';
const SEED = 'c';
const GAP = 30; // so viele Tage darf sich kein Cover wiederholen
const AHEAD = 3; // so viele Tage im Voraus festlegen

export const norm = (s) => String(s || '').toLocaleLowerCase('de').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const shift = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const fnv = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
// Gut durchmischte Zahl pro Tag und Titel (FNV allein landet bei ähnlichen Titeln oft auf denselben)
const mix = (s) => { let h = fnv(s); h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16; return h >>> 0; };
const key = (x) => x.kind + '|' + norm(x.title);

// Reihenfolge der Kandidaten für einen Tag, ohne die Cover der letzten 30 Tage
export function order(list, days, d) {
  const recent = new Set();
  for (let i = 1; i <= GAP; i++) { const p = days[shift(d, -i)]; if (p) recent.add(key(p)); }
  return list.filter((x) => !recent.has(key(x)))
    .map((x) => ({ x, h: mix(SEED + '|' + d + '|' + x.kind + '|' + x.title) }))
    .sort((a, b) => a.h - b.h).map((c) => c.x);
}
// Fehlende Tage nach dem letzten geplanten Tag bis einschließlich upTo ergänzen
export function plan(list, fixed, upTo) {
  const days = { ...fixed };
  const known = Object.keys(days).sort();
  for (let d = known.length ? shift(known[known.length - 1], 1) : START; d <= upTo; d = shift(d, 1)) {
    const best = order(list, days, d)[0];
    if (best) days[d] = { kind: best.kind, title: best.title };
  }
  return days;
}

// --- Gleicher Titel-Vorrat wie puzzle.js ---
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
    return poster ? { title: baseTitle(rep.title), kind: 'anime' } : null;
  }).filter(Boolean);
}
export function pool(feed, diary) {
  const out = [];
  const add = (list, kind) => { for (const x of list || []) if (x && x.title && x.poster) out.push({ title: x.title, kind }); };
  add(diary.entries, 'film');
  add(feed.series && feed.series.all, 'series');
  add(feed.games && feed.games.all, 'game');
  out.push(...animeGroups((feed.anime && feed.anime.all) || []));
  const seen = new Set();
  return out.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

// data/puzzle.json fortschreiben (nur neue Tage anhängen)
export async function updatePlan(root) {
  const file = join(root, 'data', 'puzzle.json');
  const read = async (p, fb) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fb; } };
  const old = await read(file, { days: {} });
  const list = pool(await read(join(root, 'data', 'feed.json'), {}), await read(join(root, 'data', 'letterboxd-diary.json'), { entries: [] }));
  if (list.length < 40) return 0;
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const days = plan(list, old.days || {}, shift(today, AHEAD));
  const added = Object.keys(days).length - Object.keys(old.days || {}).length;
  if (added > 0) await writeFile(file, JSON.stringify({ note: 'Cover-Rätsel: welches Cover an welchem Tag. Geplante Tage nie ändern.', days }, null, 1) + '\n');
  return added;
}
