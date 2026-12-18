// 1v1-Modus für die Minigames. Zwei Spieler bekommen dieselben Cover, der Server kennt die Lösungen und wertet aus.
//   tl    Timeline: 5 Runden × 4 Cover nach Jahr ordnen, pro richtig platziertem Cover 1 Punkt.
//   cover Cover-Rätsel: 5 zufällige Cover aus allen Reviews, je 6 Versuche; 1. Versuch 6 Punkte … 6. Versuch 1 Punkt.
//   hl    Higher or Lower: gleiche Kette für beide, bis jemand falsch liegt und der andere mehr Punkte hat.
//   GET /duel/new                           → { code } für einen Einladungs-Link
//   WebSocket /duel/queue?game=&name=&id=   → Warteschlange, meldet { t: 'match', code }, sobald zwei suchen
//   WebSocket /duel/room/CODE?game=&name=   → das Duell selbst
import { pool, checkName, norm } from './index.js';

export const GAMES = ['tl', 'cover', 'hl'];
const KINDS = ['film', 'series', 'game', 'anime'];
const ROUNDS = 5, N = 4, MAX = 6, CHAIN = 300;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => LETTERS[b % LETTERS.length]).join('');
const send = (ws, msg) => { try { ws.send(JSON.stringify(msg)); } catch {} };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pub = (x) => ({ title: x.title, kind: x.kind, poster: x.poster, year: x.year || '', url: x.url || '' });

// --- Karten verteilen ---
const DEAL = {
  // 5 × 4 Cover, in jeder Runde verschiedene Jahre, kein Cover doppelt
  tl(list) {
    const cards = shuffle(list.map((x) => ({ ...x, y: parseInt(x.year, 10) })).filter((x) => x.y >= 1900 && x.y <= 2100));
    const used = new Set();
    const rounds = [];
    for (let r = 0; r < ROUNDS; r++) {
      const pick = [];
      for (const x of cards) {
        if (pick.length === N) break;
        if (used.has(x) || pick.some((p) => p.y === x.y)) continue;
        pick.push(x);
      }
      if (pick.length < N) return null;
      pick.forEach((x) => used.add(x));
      rounds.push(pick);
    }
    return { rounds, show: rounds.map((r) => r.map(({ title, kind, poster }) => ({ title, kind, poster }))) };
  },
  // 5 zufällige Cover; die Antwort bekommt der Browser erst, wenn die Runde vorbei ist
  cover(list) {
    const rounds = shuffle([...list]).slice(0, ROUNDS);
    if (rounds.length < ROUNDS) return null;
    return { rounds, show: rounds.map((x) => ({ poster: x.poster, kind: x.kind, year: x.year || '' })) };
  },
  // Lange Kette, in der zwei Nachbarn nie gleich bewertet sind; die Bewertungen bleiben auf dem Server
  hl(list) {
    const cards = list.filter((x) => x.rating && !x.dropped);
    if (cards.length < 20) return null;
    const chain = [];
    const recent = [];
    while (chain.length < CHAIN) {
      const last = chain.at(-1);
      const options = cards.filter((x) => x !== last && x.rating !== last?.rating && !recent.includes(x));
      const x = options[Math.floor(Math.random() * options.length)];
      if (!x) break;
      chain.push(x); recent.push(x); if (recent.length > 30) recent.shift();
    }
    return { chain, show: chain.map(pub), first: chain[0].rating };
  }
};
const answersOf = (x) => [x.title, x.alt, ...(x.answers || [])].filter(Boolean).map(norm);
const reveal = (x) => ({ ...pub(x), rating: x.rating || null });

export class Duel {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.waiting = null; // Warteschlange: { ws, id }
    this.players = []; // Raum: { ws, name, round, points, tries, out, wantsAgain }
    this.type = null;
    this.kinds = KINDS; // beim Einladen wählbar: nur bestimmte Kategorien
    this.game = null;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const name = checkName(url.searchParams.get('name')).name || 'Gast';
    const type = GAMES.includes(url.searchParams.get('game')) ? url.searchParams.get('game') : 'tl';
    const picked = String(url.searchParams.get('kinds') || '').split(',').filter((k) => KINDS.includes(k));
    const pair = new WebSocketPair();
    const [client, ws] = Object.values(pair);
    ws.accept();
    if (url.pathname === '/duel/queue') this.queue(ws, String(url.searchParams.get('id') || '').slice(0, 80));
    else this.join(ws, name, type, picked.length ? picked : KINDS);
    return new Response(null, { status: 101, webSocket: client });
  }

  // --- Warteschlange (eine Instanz je Spiel) ---
  queue(ws, id) {
    const other = this.waiting;
    if (other && other.id !== id) {
      this.waiting = null;
      const code = newCode();
      send(other.ws, { t: 'match', code });
      send(ws, { t: 'match', code });
      return;
    }
    if (other) try { other.ws.close(1000, 'ersetzt'); } catch {}
    const me = { ws, id };
    this.waiting = me;
    send(ws, { t: 'waiting' });
    const gone = () => { if (this.waiting === me) this.waiting = null; };
    ws.addEventListener('close', gone);
    ws.addEventListener('error', gone);
  }

  // --- Raum ---
  join(ws, name, type, kinds) {
    this.players = this.players.filter((p) => !p.gone);
    if (!this.players.length) { this.type = type; this.kinds = kinds; }
    const fail = (msg) => { send(ws, { t: 'error', msg }); try { ws.close(1000, 'abgelehnt'); } catch {} };
    if (this.players.length >= 2) return fail('Dieses Duell ist schon voll.');
    if (this.type !== type) return fail('Dieser Link gehört zu einem anderen Minigame.');
    const me = { ws, name, round: 0, points: 0, tries: 0, out: false, wantsAgain: false, gone: false };
    this.players.push(me);
    ws.addEventListener('message', (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.onMessage(me, m); });
    const leave = () => {
      if (me.gone) return;
      me.gone = true;
      this.players = this.players.filter((p) => p !== me);
      for (const p of this.players) send(p.ws, { t: 'left' });
      this.game = null;
    };
    ws.addEventListener('close', leave);
    ws.addEventListener('error', leave);
    if (this.players.length === 1) send(ws, { t: 'wait' });
    else this.start();
  }

  async start() {
    const { list } = await pool();
    const game = DEAL[this.type](list.filter((x) => this.kinds.includes(x.kind)));
    if (this.players.length < 2) return;
    if (!game) { for (const p of this.players) send(p.ws, { t: 'error', msg: 'In den gewählten Kategorien gibt es zu wenige Cover für dieses Spiel.' }); return; }
    this.game = { ...game, ended: false };
    const names = this.players.map((p) => p.name);
    this.players.forEach((p, i) => {
      Object.assign(p, { round: 0, points: 0, tries: 0, out: false, wantsAgain: false });
      send(p.ws, { t: 'start', game: this.type, you: i, names, kinds: this.kinds, cards: game.show, first: game.first });
    });
  }

  tell(me, msg) { send(me.ws, msg); for (const p of this.players) if (p !== me) send(p.ws, { t: 'opp', round: me.round, points: me.points, out: me.out }); }

  checkEnd() {
    if (this.players.length < 2 || !this.game || this.game.ended) return;
    const [a, b] = this.players;
    const over = this.type === 'hl'
      ? (a.out && b.out) || (a.out && b.points > a.points) || (b.out && a.points > b.points)
      : a.round >= ROUNDS && b.round >= ROUNDS;
    if (!over) return;
    this.game.ended = true;
    const points = this.players.map((p) => p.points);
    for (const p of this.players) send(p.ws, { t: 'end', points });
  }

  onMessage(me, m) {
    const g = this.game;
    if (m.t === 'again' && g?.ended) {
      me.wantsAgain = true;
      for (const p of this.players) if (p !== me) send(p.ws, { t: 'again' });
      if (this.players.length === 2 && this.players.every((p) => p.wantsAgain)) this.start();
      return;
    }
    if (!g || g.ended) return;

    // Timeline: Reihenfolge der 4 Cover prüfen
    if (this.type === 'tl' && m.t === 'check' && me.round < ROUNDS) {
      const items = g.rounds[me.round];
      const order = Array.isArray(m.order) ? m.order.map(Number) : [];
      if (order.length !== N || new Set(order).size !== N || order.some((i) => !(i >= 0 && i < N))) return;
      const sorted = items.map((x) => x.y).sort((a, b) => a - b);
      me.points += order.filter((i, pos) => sorted[pos] === items[i].y).length;
      me.round++;
      this.tell(me, { t: 'result', round: me.round, years: items.map((x) => x.y), points: me.points });
    }

    // Cover-Rätsel: ein Tipp oder Überspringen
    if (this.type === 'cover' && m.t === 'guess' && me.round < ROUNDS) {
      const item = g.rounds[me.round];
      const right = !m.skip && answersOf(item).includes(norm(String(m.text || '').slice(0, 200)));
      me.tries++;
      const done = right || me.tries >= MAX;
      const gained = right ? MAX + 1 - me.tries : 0;
      me.points += gained;
      if (done) { me.round++; me.tries = 0; }
      this.tell(me, { t: 'guessed', right, done, gained, points: me.points, answer: done ? reveal(item) : null });
    }

    // Higher or Lower: ist das nächste Cover besser bewertet als das aktuelle?
    if (this.type === 'hl' && m.t === 'pick' && !me.out) {
      const a = g.chain[me.round], b = g.chain[me.round + 1];
      if (!b) { me.out = true; this.tell(me, { t: 'hl', ok: false, rating: null, points: me.points }); return this.checkEnd(); }
      const ok = (m.up === true) === (b.rating > a.rating);
      if (ok) me.points++; else me.out = true;
      me.round++;
      if (!g.chain[me.round + 1]) me.out = true; // Kette zu Ende
      this.tell(me, { t: 'hl', ok, rating: b.rating, points: me.points });
    }
    this.checkEnd();
  }
}
