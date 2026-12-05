// Liest einen Letterboxd-Export (entpackter Ordner) ein und füllt data/letterboxd-diary.json
// mit dem kompletten Tagebuch. Danach hält das normale Update-Skript alles über den RSS-Feed aktuell.
//   node scripts/import-letterboxd.mjs "C:\Pfad\zum\entpackten\export"
// Genutzt werden nur diary.csv, reviews.csv und likes/films.csv (keine Profildaten).
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIARY = join(ROOT, 'data', 'letterboxd-diary.json');
const DIR = process.argv[2];
if (!DIR) { console.error('Pfad zum entpackten Letterboxd-Export angeben.'); process.exit(1); }
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

// Kleiner CSV-Parser (Anführungszeichen, Kommas und Zeilenumbrüche in Feldern)
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.some((x) => x !== ''));
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const csv = async (name) => { try { return parseCsv(await readFile(join(DIR, name), 'utf8')); } catch { return []; } };

const diaryCsv = await csv('diary.csv');
const reviewsCsv = await csv('reviews.csv');
const likesCsv = await csv(join('likes', 'films.csv'));
if (!diaryCsv.length) { console.error('diary.csv nicht gefunden oder leer.'); process.exit(1); }

const k = (name, year, watched) => `${name}|${year}|${watched}`;
const reviewText = new Map(reviewsCsv.map((r) => [k(r.Name, r.Year, r['Watched Date']), (r.Review || '').replace(/<[^>]+>/g, '').trim()]));
const liked = new Set(likesCsv.map((r) => `${r.Name}|${r.Year}`));

let diary = { entries: [] };
try { diary = JSON.parse(await readFile(DIARY, 'utf8')); } catch {}
const key = (e) => `${e.title}|${e.year}|${e.watched}`;
const known = new Map(diary.entries.map((e) => [key(e), e]));

let added = 0;
for (const r of diaryCsv) {
  const e = {
    title: r.Name, year: r.Year, watched: r['Watched Date'] || r.Date,
    rating: parseFloat(r.Rating) || null,
    rewatch: r.Rewatch === 'Yes',
    liked: liked.has(`${r.Name}|${r.Year}`),
    text: reviewText.get(k(r.Name, r.Year, r['Watched Date'])) || '',
    boxd: r['Letterboxd URI']
  };
  const prev = known.get(key(e));
  if (!prev) added++;
  // Daten aus dem Feed (Poster, Link) behalten, Export ergänzt den Rest
  known.set(key(e), { ...e, ...(prev || {}), liked: prev?.liked ?? e.liked, text: prev?.text || e.text, boxd: e.boxd });
}

// Fehlende Poster und Links über die boxd.it-Kurzlinks nachladen
const missing = [...known.values()].filter((e) => !e.poster && e.boxd);
console.log(`${added} neue Einträge, ${missing.length} Poster werden nachgeladen …`);
for (const e of missing) {
  try {
    const r = await fetch(e.boxd, { headers: { 'user-agent': UA }, redirect: 'follow' });
    const html = await r.text();
    if (!r.ok || /Just a moment/.test(html)) throw new Error('blockiert');
    e.url ||= r.url;
    e.poster = ((html.match(/"image":"([^"]+)"/) || [])[1] || '').replace(/-0-230-0-345-crop/, '-0-600-0-900-crop');
    process.stdout.write('.');
  } catch (err) { process.stdout.write('x'); }
  await new Promise((res) => setTimeout(res, 400));
}
console.log('');

const all = [...known.values()].sort((a, b) => b.watched.localeCompare(a.watched));
const since = all.at(-1)?.watched || null;
await writeFile(DIARY, JSON.stringify({ since, complete: true, entries: all }, null, 1) + '\n');
console.log(`Fertig: ${all.length} Einträge seit ${since}, ${all.filter((e) => e.poster).length} mit Poster.`);
