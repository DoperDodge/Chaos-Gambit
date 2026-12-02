/**
 * Game log (§10.6): merges chess moves and card events into readable lines. Chess moves use a
 * friendly long-algebraic form ("♘ g1→f3", "♙ e5×d6 e.p.") so no SAN disambiguation is needed.
 */
import { sqName, type GameEvent, type PieceType, type PlayerView, type Side } from '@cg/shared';

export interface LogEntry {
  id: number;
  side: Side | null;
  text: string;
  kind: 'move' | 'card' | 'system' | 'check' | 'result';
}

const ICON: Record<PieceType, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', D: '🐉' };
let seq = 1;

export function resultText(r: NonNullable<PlayerView['result']>, names: [string, string]): string {
  const who = r.winner === null ? null : names[r.winner];
  switch (r.reason) {
    case 'checkmate':
      return `Checkmate — ${who} wins`;
    case 'resign':
      return `${names[r.winner === 0 ? 1 : 0]} resigned — ${who} wins`;
    case 'timeout':
      return `${names[r.winner === 0 ? 1 : 0]} ran out of time — ${who} wins`;
    case 'forfeit':
      return `${names[r.winner === 0 ? 1 : 0]} left the game — ${who} wins`;
    case 'stalemate':
      return 'Stalemate — draw';
    case 'agreement':
      return 'Draw agreed';
    case 'insufficient':
      return 'Insufficient material — draw';
    case 'repetition':
      return 'Threefold repetition — draw';
    case 'noProgress':
      return '100 plies without progress — draw';
  }
}

export function formatEvents(events: GameEvent[], names: [string, string], view: PlayerView): LogEntry[] {
  const out: LogEntry[] = [];
  const w = (board: number) => view.boards[board]?.w ?? 8;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    switch (ev.t) {
      case 'PIECE_MOVED': {
        if (ev.castle && ev.type === 'R') break; // the king's entry describes castling
        const side = (ev.ctrl === 2 ? null : ev.ctrl) as Side | null;
        let text: string;
        if (ev.castle) text = ev.to % 8 === 6 ? 'O-O' : 'O-O-O';
        else {
          const promo = events
            .slice(i + 1, i + 3)
            .find((e) => e.t === 'PIECE_TRANSFORMED' && e.promo && e.pid === ev.pid);
          text = `${ICON[ev.type]} ${sqName(ev.from, w(ev.board))}${ev.capture ? '×' : '→'}${sqName(ev.to, w(ev.board))}`;
          if (ev.ep) text += ' e.p.';
          if (promo && promo.t === 'PIECE_TRANSFORMED') text += ` =${ICON[promo.to]}`;
          if (ev.extra) text = `(extra) ${text}`;
          if (ev.board !== 0) text = `[realm] ${text}`;
        }
        out.push({ id: seq++, side, text, kind: 'move' });
        break;
      }
      case 'CHECK':
        if (out.length && out[out.length - 1]!.kind === 'move') out[out.length - 1]!.text += '+';
        else out.push({ id: seq++, side: ev.side, text: `${names[ev.side]} is in check`, kind: 'check' });
        break;
      case 'GAME_OVER':
        if (ev.result.reason === 'checkmate' && out.length && out[out.length - 1]!.kind === 'move') {
          out[out.length - 1]!.text = out[out.length - 1]!.text.replace(/\+$/, '') + '#';
        }
        out.push({ id: seq++, side: null, text: resultText(ev.result, names), kind: 'result' });
        break;
      case 'DRAW_OFFERED':
        out.push({ id: seq++, side: ev.side, text: `${names[ev.side]} offers a draw`, kind: 'system' });
        break;
      case 'DRAW_DECLINED':
        out.push({ id: seq++, side: ev.side, text: `${names[ev.side]} declined the draw`, kind: 'system' });
        break;
      default:
        break;
    }
  }
  return out;
}
