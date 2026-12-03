/**
 * `npm run sim -- --games 5000 --seed 1` (§12, M7): bot games across worker threads, then
 * `reports/balance.md`. Same arguments, same report (every game is seeded from seed + index).
 *
 * Options: --games N  --seed S  --workers W  --out FILE  --json FILE  --max-actions N
 *          --card-rate X  --mode normal|chaos|blitz  --cross N (card-aware vs no-cards games, 0 = skip)
 */
import { fork } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeStats, runSim, type SimOptions, type SimStats } from './sim.js';
import { renderReport, type ReportInput } from './report.js';

type Job = Omit<SimOptions, 'onProgress'>;
type Msg = { progress: number } | { done: SimStats };

// Workers are forked processes (they inherit tsx's loader; worker threads do not).
if (process.argv.includes('--sim-worker')) {
  process.once('message', (job: Job) => {
    const send = (m: Msg) => process.send!(m);
    const stats = runSim({ ...job, progressEvery: 10, onProgress: (n) => send({ progress: n }) });
    process.send!({ done: stats } satisfies Msg, () => process.exit(0));
  });
} else {
  void main();
}

function arg(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(`--${name}`);
  if (i >= 0 && argv[i + 1] !== undefined) return argv[i + 1]!;
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
}

function num(name: string, fallback: number): number {
  const v = Number(arg(name, String(fallback)));
  if (!Number.isFinite(v)) throw new Error(`--${name} must be a number`);
  return v;
}

/** Run `games` games split over `workers` threads; resolves with the merged stats. */
function runParallel(base: Job, workers: number, label: string): Promise<SimStats> {
  const n = base.games;
  const w = Math.max(1, Math.min(workers, n));
  const done = new Array<number>(w).fill(0);
  const started = Date.now();
  let last = 0;
  const tick = () => {
    const sum = done.reduce((a, b) => a + b, 0);
    const now = Date.now();
    if (now - last < 1000 && sum < n) return;
    last = now;
    const rate = sum / Math.max(0.001, (now - started) / 1000);
    process.stderr.write(`\r${label}: ${sum}/${n} games (${rate.toFixed(1)}/s)   `);
  };
  const jobs: Promise<SimStats>[] = [];
  for (let k = 0; k < w; k++) {
    const from = Math.floor((n * k) / w);
    const to = Math.floor((n * (k + 1)) / w);
    const job: Job = { ...base, from, to };
    jobs.push(
      new Promise<SimStats>((ok, fail) => {
        const worker = fork(fileURLToPath(import.meta.url), ['--sim-worker'], { serialization: 'advanced' });
        worker.send(job);
        worker.on('message', (m: Msg) => {
          if ('progress' in m) {
            done[k] = m.progress;
            tick();
          } else {
            done[k] = to - from;
            tick();
            ok(m.done);
          }
        });
        worker.on('error', fail);
        worker.on('exit', (code) => {
          if (code !== 0) fail(new Error(`worker ${k} exited with ${code}`));
        });
      }),
    );
  }
  return Promise.all(jobs).then((parts) => {
    process.stderr.write(`\r${label}: ${n}/${n} games in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
    return mergeStats(parts);
  });
}

async function main(): Promise<void> {
  const games = num('games', 5000);
  const seed = num('seed', 1);
  const workers = num('workers', Math.max(1, availableParallelism()));
  const maxActions = num('max-actions', 2000);
  const cardRate = num('card-rate', 0.4);
  const cross = num('cross', Math.min(1000, games));
  const m = arg('mode', 'normal');
  const mode = m === 'chaos' || m === 'blitz' ? m : 'normal';
  const out = resolve(arg('out', 'reports/balance.md'));
  const json = arg('json', '');

  const base: Job = { games, seed, maxActions, cardRate, mode, matchup: 'cards' };
  const t0 = Date.now();
  const main = await runParallel(base, workers, 'card-aware vs card-aware');
  const vs =
    cross > 0
      ? await runParallel(
          { ...base, games: cross, matchup: 'cards-vs-chess' },
          workers,
          'card-aware vs no cards',
        )
      : null;
  const input: ReportInput = {
    args: { games, seed, maxActions, cardRate, mode, cross },
    command: `npm run sim -- --games ${games} --seed ${seed}${mode !== 'normal' ? ` --mode ${mode}` : ''}`,
    seconds: (Date.now() - t0) / 1000,
    main,
    vs,
  };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, renderReport(input));
  if (json) writeFileSync(resolve(json), JSON.stringify({ ...input, seconds: undefined }, null, 1));
  const bad =
    main.crashes.length + main.violations.length + (vs ? vs.crashes.length + vs.violations.length : 0);
  process.stderr.write(`wrote ${out}${bad ? ` — ${bad} crash/invariant problems!` : ''}\n`);
  if (bad) process.exitCode = 1;
}
