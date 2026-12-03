/**
 * Rebuild a GameState-shaped object from a PlayerView so the client can run the shared card code
 * (playability reasons, target enumeration, prompt targets) on exactly what it is allowed to see.
 * Hidden things are simply absent (opponent hand empty, unknown face-down cards are blanks, RNG
 * zeroed). The server re-validates everything.
 */
import { emptyBoard } from './board.js';
import type { PlayerView } from './project.js';
import type { GameState, Piece, PlayerState, Side } from './types.js';

export function viewToState(view: PlayerView): GameState {
  const boards = view.boards.map((b) => emptyBoard(b.w, b.h));
  const pieces: Piece[] = view.pieces.map((p) => ({
    id: p.id,
    type: p.type,
    baseType: p.baseType,
    color: p.color,
    ctrl: p.ctrl,
    board: p.board,
    sq: p.sq,
    moved: p.moved,
    origin: p.origin ?? p.sq,
    st: p.st.map((x) => ({ ...x })),
    ...(p.noPromote ? { noPromote: true } : {}),
    ...(p.lastMoved !== undefined ? { lastMoved: p.lastMoved } : {}),
  }));
  for (const p of pieces) if (p.sq >= 0 && boards[p.board]) boards[p.board]!.cells[p.sq] = p.id;
  const players = view.players.map(
    (seat): PlayerState => ({
      side: seat.side,
      // Hidden hands become placeholders so public counts (Heist, Tithe...) still work client-side.
      hand: seat.hand
        ? seat.hand.map((c) => ({ ...c }))
        : Array.from({ length: seat.handCount }, (_, i) => ({ iid: -100 - i, id: '?', got: 0 })),
      faceDown: seat.faceDown.map((fd) => ({
        iid: fd.iid ?? -1 - fd.slot,
        id: fd.id ?? '',
        born: 0,
        n: fd.n ?? -1,
        ...(fd.sq !== undefined ? { sq: fd.sq } : {}),
        ...(fd.board !== undefined ? { board: fd.board } : {}),
        ...(fd.pieceId !== undefined ? { pieceId: fd.pieceId } : {}),
        ...(fd.choice !== undefined ? { choice: fd.choice } : {}),
      })),
      primed: seat.primed.map((x) => ({ ...x })),
      slots: seat.slots,
      redrawTokens: seat.redrawTokens,
      spinsSinceEpic: seat.spinsSinceEpic ?? 0,
      captured: seat.captured.map((x) => ({ ...x })),
      st: seat.st.map((x) => ({ ...x })),
      discardCount: 0,
      noCastle: seat.noCastle,
      pendingWheel: seat.pendingWheel.map((w) => ({
        card: w.card ?? { iid: -1, id: '', got: 0 },
        rarity: w.rarity,
        wedge: w.wedge,
        wheel: w.wheel,
        ...(w.canReroll ? { canReroll: true } : {}),
      })),
      extraTurns: seat.extraTurns,
      lastMove: seat.lastMove ? { ...seat.lastMove } : null,
    }),
  ) as [PlayerState, PlayerState];
  const t = view.turn;
  return {
    v: view.v,
    rng: [0, 0, 0, 0],
    nextId: Math.max(1, ...pieces.map((p) => p.id + 1)),
    config: { ...view.config },
    players,
    boards,
    pieces,
    effects: view.effects.map(({ fresh, ...e }) => ({ ...e, born: fresh ? t.seq : -1 })),
    realm: view.realm ? JSON.parse(JSON.stringify(view.realm)) : null,
    realmSeq: 0,
    reveals: [],
    turn: {
      seq: t.seq,
      side: t.side,
      ownTurn: [t.ownTurn[0], t.ownTurn[1]],
      round: t.round,
      ply: t.ply,
      cardsPlayed: t.cardsPlayed,
      bonusCards: Math.max(0, t.cardCap - view.config.cardsPerTurn),
      moved: t.moved,
      extra: t.extra.map((e) => ({ ...e })),
      mateChecked: true,
      inCheck: t.inCheck === t.side,
      lastChance: t.lastChance ? { ...t.lastChance } : null,
      noProgress: t.noProgress,
      lastMove: t.lastMove ? { ...t.lastMove } : null,
      hastedUsed: [],
      captures: 0,
    },
    ep: view.ep ? { ...view.ep, pid: -1 } : null,
    prompt: view.prompt ? { ...view.prompt, d: { ...view.prompt.d } } : null,
    drawOffer: view.drawOffer,
    history: { snaps: [], reps: [] },
    result: view.result ? { ...view.result } : null,
  };
}

export const viewerOf = (view: PlayerView): Side => view.me;
