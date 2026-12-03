/**
 * Measure a bot level against a UCI chess engine in plain chess (M9, DECISIONS "bot levels").
 * Nothing is bundled: bring your own engine (a native binary, or a .js/.mjs engine run by Node).
 *
 *   npx tsx tools/bot-calibrate.ts --engine /path/to/stockfish --level grandmaster --elo 2500 \
 *     --games 10 --movetime 2000 [--first 0] [--out result.json]
 *
 * The engine plays with UCI_LimitStrength at `--elo`. Openings alternate colours over a fixed
 * book; a game is adjudicated when the engine sees +-10 pawns four moves running, or a dead draw
 * after move 70. Prints the score and the implied Elo difference.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  actorOf,
  apply,
  createGame,
  fenOf,
  makeConfig,
  parseSq,
  phaseOf,
  seedFromInt,
  sqName,
  type Action,
  type GameState,
  type PromoType,
  type Side,
} from '../shared/src/index.js';
import { Searcher, botView, decide, type BotLevelId } from '../shared/src/bot/index.js';

const argv = process.argv.slice(2);
const arg = (k: string, d: string): string => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1]! : d;
};
const enginePath = arg('engine', '');
const level = arg('level', 'grandmaster') as BotLevelId;
const elo = Number(arg('elo', '2500'));
const games = Number(arg('games', '2'));
const first = Number(arg('first', '0'));
const movetime = Number(arg('movetime', '2000'));
const out = arg('out', '');

const BOOK = [
  'e2e4 e7e5 g1f3 b8c6',
  'd2d4 d7d5 c2c4 e7e6',
  'e2e4 c7c5 g1f3 d7d6',
  'd2d4 g8f6 c2c4 g7g6',
  'e2e4 e7e6 d2d4 d7d5',
  'c2c4 e7e5 b1c3 g8f6',
  'e2e4 c7c6 d2d4 d7d5',
  'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6',
  'e2e4 e7e5 g1f3 g8f6',
  'd2d4 d7d5 c2c4 c7c6',
  'e2e4 d7d5 e4d5 d8d5',
  'g1f3 d7d5 g2g3 g8f6',
].map((o) => o.split(' '));

class Uci {
  private readonly p: ChildProcessWithoutNullStreams;
  private buf = '';
  private waiters: { re: RegExp; done: (line: string) => void }[] = [];
  /** Last principal-line score (centipawns, engine's point of view). */
  score: number | null = null;

  constructor(path: string) {
    const js = /\.(c|m)?js$/.test(path);
    this.p = spawn(js ? process.execPath : path, js ? [path] : [], { stdio: 'pipe' });
    this.p.stdout.on('data', (d: Buffer) => this.read(d.toString()));
  }

  private read(chunk: string): void {
    this.buf += chunk;
    let i: number;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      const m = /score (cp|mate) (-?\d+)/.exec(line);
      if (m && !/multipv [2-9]/.test(line))
        this.score = m[1] === 'cp' ? Number(m[2]) : Number(m[2]) > 0 ? 30000 : -30000;
      const w = this.waiters.find((x) => x.re.test(line));
      if (w) {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        w.done(line);
      }
    }
  }

  send(cmd: string): void {
    this.p.stdin.write(`${cmd}\n`);
  }

  wait(re: RegExp): Promise<string> {
    return new Promise((done) => this.waiters.push({ re, done }));
  }

  async init(): Promise<void> {
    this.send('uci');
    await this.wait(/^uciok/);
    this.send('setoption name Hash value 32');
    this.send('setoption name UCI_LimitStrength value true');
    this.send(`setoption name UCI_Elo value ${elo}`);
    this.send('isready');
    await this.wait(/^readyok/);
  }

  async best(moves: string[]): Promise<string> {
    this.send(`position startpos${moves.length ? ` moves ${moves.join(' ')}` : ''}`);
    this.score = null;
    this.send(`go movetime ${movetime}`);
    return (await this.wait(/^bestmove/)).split(/\s+/)[1] ?? '(none)';
  }

  quit(): void {
    this.send('quit');
    setTimeout(() => this.p.kill(), 200);
  }
}

const uciOf = (a: Action): string => {
  if (a.t !== 'MOVE') throw new Error(`not a move: ${JSON.stringify(a)}`);
  return `${sqName(a.from)}${sqName(a.to)}${a.promo ? a.promo.toLowerCase() : ''}`;
};

const actionOf = (u: string): Action => {
  const promo = u[4] ? (u[4].toUpperCase() as PromoType) : undefined;
  return { t: 'MOVE', from: parseSq(u.slice(0, 2)), to: parseSq(u.slice(2, 4)), ...(promo ? { promo } : {}) };
};

function step(s: GameState, side: Side, a: Action): GameState {
  const r = apply(s, side, a);
  if (!r.ok) throw new Error(`illegal ${JSON.stringify(a)}: ${r.error}`);
  return r.state;
}

interface GameResult {
  g: number;
  score: number;
  plies: number;
  why: string;
  ms: number;
  moves: string;
  fen: string;
}

async function play(g: number): Promise<GameResult> {
  const t0 = performance.now();
  const botSide: Side = g % 2 === 0 ? 0 : 1;
  let s = createGame(makeConfig('pure'), seedFromInt(1000 + g));
  const moves: string[] = [];
  for (const u of BOOK[Math.floor(g / 2) % BOOK.length]!) {
    s = step(s, s.turn.side, actionOf(u));
    moves.push(u);
  }
  const engine = new Uci(enginePath);
  await engine.init();
  const searcher = new Searcher(19);
  let big = 0;
  let quiet = 0;
  let why = '';
  let score = 0.5;
  while (!s.result && moves.length < 400) {
    const actor = actorOf(s);
    if (actor === null) break;
    if (phaseOf(s) === 'extra') {
      s = step(s, actor, { t: 'END_TURN' });
      continue;
    }
    let a: Action;
    if (actor === botSide) {
      const d = decide(botView(s, actor, 7 + g), actor, {
        level,
        now: () => performance.now(),
        seed: 13 * g + moves.length,
        searcher,
      });
      if (!d) throw new Error('the bot had no decision');
      a = d.action;
    } else {
      const u = await engine.best(moves);
      if (u === '(none)') break;
      a = actionOf(u);
      const sc = engine.score;
      if (sc !== null) {
        big = Math.abs(sc) >= 1000 ? big + 1 : 0;
        quiet = moves.length > 140 && Math.abs(sc) <= 15 ? quiet + 1 : 0;
        if (big >= 4 || quiet >= 12) {
          score = big >= 4 ? (sc > 0 ? 0 : 1) : 0.5;
          why = big >= 4 ? 'adjudicated' : 'adjudicated draw';
          break;
        }
      }
    }
    moves.push(uciOf(a));
    s = step(s, actor, a);
  }
  engine.quit();
  if (!why) {
    why = s.result?.reason ?? 'move limit';
    score = !s.result || s.result.winner === null ? 0.5 : s.result.winner === botSide ? 1 : 0;
  }
  return {
    g,
    score,
    plies: moves.length,
    why,
    ms: Math.round(performance.now() - t0),
    moves: moves.join(' '),
    fen: fenOf(s),
  };
}

async function main(): Promise<void> {
  if (!enginePath) {
    console.error(
      'usage: tsx tools/bot-calibrate.ts --engine <uci engine> [--level grandmaster] [--elo 2500]',
    );
    process.exit(2);
  }
  const results: GameResult[] = [];
  for (let g = first; g < first + games; g++) {
    const r = await play(g);
    results.push(r);
    console.log(`game ${g}: ${r.score} (${r.why}, ${r.plies} plies, ${(r.ms / 1000).toFixed(0)} s)`);
    if (out) writeFileSync(out, JSON.stringify({ level, elo, movetime, results }, null, 1));
  }
  const total = results.reduce((a, r) => a + r.score, 0);
  const p = total / results.length;
  const diff = p <= 0 ? -800 : p >= 1 ? 800 : -400 * Math.log10(1 / p - 1);
  console.log(
    `${level} vs engine@${elo}: ${total}/${results.length} (${(p * 100).toFixed(0)} %) -> ${diff >= 0 ? '+' : ''}${diff.toFixed(0)} Elo`,
  );
}

void main().then(() => process.exit(0));
