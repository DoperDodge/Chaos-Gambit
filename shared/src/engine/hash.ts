import type { GameState } from './types.js';

/** 64-bit FNV-1a (two 32-bit lanes) over a string, as 16 hex chars. Deterministic everywhere. */
export function fnv1a64(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0xcbf29ce4;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + 0x9e;
    h2 = Math.imul(h2, 0x01000193) ^ (h1 >>> 7);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/** Stable JSON (keys sorted) so hashes don't depend on object key order. */
export function stableStringify(x: unknown): string {
  if (x === null || typeof x !== 'object') return JSON.stringify(x) ?? 'null';
  if (Array.isArray(x)) return `[${x.map((v) => stableStringify(v)).join(',')}]`;
  const o = x as Record<string, unknown>;
  const keys = Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
}

export function stateHash(s: GameState): string {
  return fnv1a64(stableStringify(s));
}

/**
 * Repetition key (§2 #17): pieces, statuses, effects, side to move, castling availability and
 * en passant. Card hands are excluded (hidden and not "position").
 */
export function positionKey(s: GameState): string {
  const parts: string[] = [String(s.turn.side)];
  const pieces = s.pieces
    .filter((p) => p.sq >= 0 || p.board !== 0)
    .map(
      (p) =>
        `${p.board}.${p.sq}.${p.type}${p.color}${p.ctrl}${p.moved && (p.type === 'K' || p.type === 'R') ? 'm' : ''}` +
        (p.st.length ? `[${p.st.map((st) => `${st.k}${st.n}`).join(',')}]` : ''),
    )
    .sort();
  parts.push(pieces.join(';'));
  parts.push(
    s.effects
      .filter((e) => !e.hidden)
      .map((e) => `${e.k}:${e.n}:${(e.sqs ?? []).join(',')}`)
      .sort()
      .join(';'),
  );
  parts.push(`${s.players[0].noCastle ? 1 : 0}${s.players[1].noCastle ? 1 : 0}`);
  parts.push(s.ep ? `${s.ep.board}.${s.ep.sq}` : '-');
  return fnv1a64(parts.join('|'));
}
