// 1v1 in der Timeline: zwei Spieler bekommen dieselben 5 Runden mit je 4 Covern und ordnen sie nach Jahr.
// Wer nach 5 Runden mehr richtig platziert hat, gewinnt. Die Jahre kennt nur der Server; er wertet aus.
//   GET /duel/new                      → { code } für einen Einladungs-Link
//   WebSocket /duel/queue?name=&id=    → Warteschlange, meldet { t: 'match', code } sobald zwei suchen
//   WebSocket /duel/room/CODE?name=    → das Duell selbst
import { pool, checkName } from './index.js';

const ROUNDS = 5, N = 4;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => LETTERS[b % LETTERS.length]).join('');
const send = (ws, msg) => { try { ws.send(JSON.stringify(msg)); } catch {} };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// 5 × 4 Cover, in jeder Runde verschiedene Jahre, kein Cover doppelt
async function deal() {
  const { list } = await pool();
  const cards = shuffle(list.map((x) => ({ title: x.title, kind: x.kind, poster: x.poster, y: parseInt(x.year, 10) })).filter((x) => x.y >= 1900 && x.y <= 2100));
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
  return rounds;
}
// Punkte einer Runde: Cover an der gewählten Stelle steht dort, wo es nach Jahr hingehört
const score = (items, order) => {
  const sorted = items.map((x) => x.y).sort((a, b) => a - b);
  return order.map((i, pos) => sorted[pos] === items[i].y);
};

export class Duel {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.waiting = null; // Warteschlange: { ws, id }
    this.players = []; // Raum: { ws, name, round, points, wantsAgain }
    this.game = null;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const name = checkName(url.searchParams.get('name')).name || 'Gast';
    const pair = new WebSocketPair();
    const [client, ws] = Object.values(pair);
    ws.accept();
    if (url.pathname === '/duel/queue') this.queue(ws, String(url.searchParams.get('id') || '').slice(0, 80));
    else this.join(ws, name);
    return new Response(null, { status: 101, webSocket: client });
  }

  // --- Warteschlange (eine gemeinsame Instanz) ---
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
  join(ws, name) {
    this.players = this.players.filter((p) => !p.gone);
    if (this.players.length >= 2) { send(ws, { t: 'error', msg: 'Dieses Duell ist schon voll.' }); try { ws.close(1000, 'voll'); } catch {} return; }
    const me = { ws, name, round: 0, points: 0, wantsAgain: false, gone: false };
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
    const rounds = await deal();
    if (this.players.length < 2) return;
    if (!rounds) { for (const p of this.players) send(p.ws, { t: 'error', msg: 'Gerade können keine Karten verteilt werden.' }); return; }
    this.game = { rounds, ended: false };
    const names = this.players.map((p) => p.name);
    const cards = rounds.map((r) => r.map(({ title, kind, poster }) => ({ title, kind, poster })));
    this.players.forEach((p, i) => {
      Object.assign(p, { round: 0, points: 0, wantsAgain: false });
      send(p.ws, { t: 'start', you: i, names, rounds: cards });
    });
  }

  onMessage(me, m) {
    if (m.t === 'check' && this.game && me.round < ROUNDS) {
      const items = this.game.rounds[me.round];
      const order = Array.isArray(m.order) ? m.order.map(Number) : [];
      if (order.length !== N || new Set(order).size !== N || order.some((i) => !(i >= 0 && i < N))) return;
      const row = score(items, order);
      me.points += row.filter(Boolean).length;
      me.round++;
      send(me.ws, { t: 'result', round: me.round, years: items.map((x) => x.y), points: me.points });
      for (const p of this.players) if (p !== me) send(p.ws, { t: 'opp', round: me.round, points: me.points });
      if (this.players.length === 2 && this.players.every((p) => p.round >= ROUNDS) && !this.game.ended) {
        this.game.ended = true;
        const points = this.players.map((p) => p.points);
        for (const p of this.players) send(p.ws, { t: 'end', points });
      }
    }
    if (m.t === 'again' && this.game?.ended) {
      me.wantsAgain = true;
      for (const p of this.players) if (p !== me) send(p.ws, { t: 'again' });
      if (this.players.length === 2 && this.players.every((p) => p.wantsAgain)) this.start();
    }
  }
}
