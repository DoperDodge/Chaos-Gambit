/**
 * sfc32 PRNG (§7.1). The state is four uint32s stored in `GameState.rng`, so randomness is part
 * of the serialized game and replays are exact. The server seeds it from crypto.randomBytes; the
 * seed never leaves the server.
 */
export type RngState = [number, number, number, number];

export function rngNext(s: RngState): number {
  let a = s[0] >>> 0;
  let b = s[1] >>> 0;
  let c = s[2] >>> 0;
  let d = s[3] >>> 0;
  let t = (a + b) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  d = (d + 1) | 0;
  t = (t + d) | 0;
  c = (c + t) | 0;
  s[0] = a >>> 0;
  s[1] = b >>> 0;
  s[2] = c >>> 0;
  s[3] = d >>> 0;
  return t >>> 0;
}

/** Seed from four uint32 words (e.g. crypto.randomBytes(16)). Mixes 15 rounds. */
export function rngFromSeed(seed: readonly number[]): RngState {
  const s: RngState = [
    (seed[0] ?? 0x9e3779b9) >>> 0,
    (seed[1] ?? 0x243f6a88) >>> 0,
    (seed[2] ?? 0xb7e15162) >>> 0,
    (seed[3] ?? 1) >>> 0,
  ];
  for (let i = 0; i < 15; i++) rngNext(s);
  return s;
}

/** Deterministic seed from a small integer (tests, Sandbox, bot sims). */
export function seedFromInt(n: number): [number, number, number, number] {
  let x = (n >>> 0) ^ 0x5bd1e995;
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    // splitmix32
    x = (x + 0x9e3779b9) >>> 0;
    let z = x;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    out.push((z ^ (z >>> 16)) >>> 0);
  }
  return [out[0]!, out[1]!, out[2]!, out[3]!];
}

/** Float in [0, 1). */
export function rngFloat(s: RngState): number {
  return rngNext(s) / 4294967296;
}

/** Integer in [0, n). */
export function rngInt(s: RngState, n: number): number {
  if (n <= 1) return 0;
  return Math.floor(rngFloat(s) * n);
}

export function rngPick<T>(s: RngState, arr: readonly T[]): T {
  if (arr.length === 0) throw new Error('rngPick on empty array');
  return arr[rngInt(s, arr.length)]!;
}

/** Returns a shuffled copy (Fisher–Yates). */
export function rngShuffle<T>(s: RngState, arr: readonly T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rngInt(s, i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/** Index chosen with probability proportional to weights[i] (weights >= 0). */
export function rngWeighted(s: RngState, weights: readonly number[]): number {
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  if (total <= 0) return 0;
  let r = rngFloat(s) * total;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i]!);
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** Pick k distinct items (order random). */
export function rngSample<T>(s: RngState, arr: readonly T[], k: number): T[] {
  return rngShuffle(s, arr).slice(0, Math.max(0, k));
}
