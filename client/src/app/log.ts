/**
 * Game log (§10.6): merges chess moves and card events into readable lines. Chess moves use a
 * friendly long-algebraic form ("♘ g1→f3", "♙ e5×d6 e.p.") so no SAN disambiguation is needed.
 */
import {
  BURNOUT_TURNS,
  PIECE_NAME,
  RARITY_META,
  areaSquares,
  cardDef,
  fileSquares,
  rankSquares,
  sqName,
  type GameEvent,
  type Pick,
  type PieceType,
  type PlayerView,
  type Side,
} from '@cg/shared';

export interface LogEntry {
  id: number;
  side: Side | null;
  text: string;
  kind: 'move' | 'card' | 'system' | 'check' | 'result';
}

const ICON: Record<PieceType, string> = {
  K: '♔',
  Q: '♕',
  R: '♖',
  B: '♗',
  N: '♘',
  P: '♙',
  D: '🐉',
  T: 'T',
  U: 'U',
  L: 'L',
};
let seq = 1;

/** Against the bot your seat is called "You": "You offer a draw", "Your Trap sprang". */
const says = (name: string, they: string, you: string) => `${name} ${name === 'You' ? you : they}`;
const whose = (name: string) => (name === 'You' ? 'Your' : `${name}'s`);

export function resultText(r: NonNullable<PlayerView['result']>, names: [string, string]): string {
  const wins = r.winner === null ? '' : says(names[r.winner], 'wins', 'win');
  switch (r.reason) {
    case 'checkmate':
      return `Checkmate — ${wins}`;
    case 'resign':
      return `${names[r.winner === 0 ? 1 : 0]} resigned — ${wins}`;
    case 'timeout':
      return `${names[r.winner === 0 ? 1 : 0]} ran out of time — ${wins}`;
    case 'forfeit':
      return `${names[r.winner === 0 ? 1 : 0]} left the game — ${wins}`;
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

const cname = (id: string) => cardDef(id)?.name ?? id;

/** Human description of a card's picks ("on e4–f5", "on the knight at g5"). */
/** Targets as they stood when the card was played (`before`), falling back to the result. */
function describePicks(card: string, picks: Pick[], view: PlayerView, before?: PlayerView | null): string {
  const def = cardDef(card);
  const b = { w: 8, h: 8, cells: new Array<number>(64).fill(0) };
  const parts: string[] = [];
  picks.forEach((p, i) => {
    const spec = def?.targets[i];
    switch (p.k) {
      case 'piece': {
        const pc = before?.pieces.find((x) => x.id === p.id) ?? view.pieces.find((x) => x.id === p.id);
        if (pc) parts.push(`${PIECE_NAME[pc.type]} ${sqName(pc.sq)}`);
        break;
      }
      case 'sq':
        parts.push(sqName(p.sq));
        break;
      case 'area': {
        const sqs = spec && spec.kind === 'area' ? (areaSquares(b, p.sq, spec.w, spec.h) ?? [p.sq]) : [p.sq];
        parts.push(`${sqName(sqs[0]!)}–${sqName(sqs[sqs.length - 1]!)}`);
        break;
      }
      case 'line': {
        const sqs = p.axis === 'rank' ? rankSquares(b, p.i) : fileSquares(b, p.i);
        parts.push(p.axis === 'rank' ? `rank ${p.i + 1}` : `${sqName(sqs[0]!)[0]}-file`);
        break;
      }
      case 'squares':
        parts.push(p.sqs.map((q) => sqName(q)).join(' '));
        break;
      case 'type':
        parts.push(PIECE_NAME[p.t]);
        break;
      default:
        break;
    }
  });
  return parts.length ? ` on ${parts.join(', ')}` : '';
}

export function formatEvents(
  events: GameEvent[],
  names: [string, string],
  view: PlayerView,
  before?: PlayerView | null,
): LogEntry[] {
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
          if (ev.path) text += ` · ${ev.path.length}-step dash`;
          if (promo && promo.t === 'PIECE_TRANSFORMED') text += ` =${ICON[promo.to]}`;
          if (ev.extra) text = `(extra) ${text}`;
          if (ev.board !== 0) text = `[realm] ${text}`;
        }
        out.push({ id: seq++, side, text, kind: 'move' });
        break;
      }
      case 'CHECK':
        if (out.length && out[out.length - 1]!.kind === 'move') out[out.length - 1]!.text += '+';
        else
          out.push({
            id: seq++,
            side: ev.side,
            text: says(names[ev.side], 'is in check', 'are in check'),
            kind: 'check',
          });
        break;
      case 'GAME_OVER':
        if (ev.result.reason === 'checkmate' && out.length && out[out.length - 1]!.kind === 'move') {
          out[out.length - 1]!.text = out[out.length - 1]!.text.replace(/\+$/, '') + '#';
        }
        out.push({ id: seq++, side: null, text: resultText(ev.result, names), kind: 'result' });
        break;
      case 'CARD_PLAYED':
        out.push({
          id: seq++,
          side: ev.side,
          text: `${names[ev.side]} played ${cname(ev.card)}${describePicks(ev.card, ev.picks, view, before)}`,
          kind: 'card',
        });
        break;
      case 'CARD_SET':
        out.push({
          id: seq++,
          side: ev.side,
          text: ev.card
            ? `You set ${cname(ev.card)} face-down${ev.sq !== undefined ? ` on ${sqName(ev.sq)}` : ''}`
            : `${names[ev.side]} set a card face-down`,
          kind: 'card',
        });
        break;
      case 'CARD_CANCELLED':
        out.push({
          id: seq++,
          side: ev.bySide,
          text: `${cname(ev.by)} cancelled ${cname(ev.card)}!`,
          kind: 'card',
        });
        break;
      case 'TRAP_SPRUNG':
        out.push({
          id: seq++,
          side: ev.side,
          text: `${whose(names[ev.side])} ${cname(ev.card)} sprang${ev.sq !== undefined ? ` on ${sqName(ev.sq)}` : ''}`,
          kind: 'card',
        });
        break;
      case 'CARD_FIZZLED':
        out.push({ id: seq++, side: ev.side, text: `${cname(ev.card)} fizzled`, kind: 'card' });
        break;
      case 'WHEEL_SPUN':
        out.push({
          id: seq++,
          side: ev.side,
          text: `${names[ev.side]} spun ${RARITY_META[ev.rarity].shape} ${RARITY_META[ev.rarity].name}${ev.card ? ` — ${cname(ev.card)}` : ''}`,
          kind: 'card',
        });
        break;
      case 'CARD_DISCARDED':
        if (ev.reason === 'unset')
          out.push({
            id: seq++,
            side: ev.side,
            text: `${names[ev.side]} took ${ev.card ? cname(ev.card) : 'a face-down card'} off the table`,
            kind: 'card',
          });
        else if (ev.reason !== 'swap' && ev.reason !== 'declined' && ev.reason !== 'redraw')
          out.push({
            id: seq++,
            side: ev.side,
            text: `${names[ev.side]} discarded ${ev.card ? cname(ev.card) : `a ${ev.rarity ?? ''} card`}`,
            kind: 'card',
          });
        break;
      case 'PIECE_DESTROYED':
        if (ev.cause === 'parry')
          out.push({
            id: seq++,
            side: null,
            text: `Parried! ${PIECE_NAME[ev.type]} on ${sqName(ev.sq)} destroyed`,
            kind: 'system',
          });
        else if (ev.cause !== 'sacrifice')
          out.push({
            id: seq++,
            side: null,
            text: `${PIECE_NAME[ev.type]} on ${sqName(ev.sq)} destroyed`,
            kind: 'system',
          });
        else
          out.push({
            id: seq++,
            side: ev.color,
            text: `${PIECE_NAME[ev.type]} on ${sqName(ev.sq)} sacrificed`,
            kind: 'system',
          });
        break;
      case 'PRIMED':
        out.push({
          id: seq++,
          side: ev.side,
          text: `${cname(ev.card)} primed (${ev.n} turns)`,
          kind: 'card',
        });
        break;
      case 'PRIMED_ACTIVATED':
        out.push({ id: seq++, side: ev.side, text: `${cname(ev.card)} activated`, kind: 'card' });
        break;
      case 'PRIMED_EXPIRED':
        out.push({ id: seq++, side: ev.side, text: `${cname(ev.card)} fizzled unused`, kind: 'card' });
        break;
      case 'REALM_ENTERED':
        out.push({
          id: seq++,
          side: ev.caster,
          text: `${cname(ev.card)}: a realm opens (${ev.turns} turns)`,
          kind: 'card',
        });
        break;
      case 'REALM_ENDED':
        out.push({ id: seq++, side: ev.caster, text: `The realm closes (${ev.reason})`, kind: 'system' });
        break;
      case 'LAST_CHANCE':
        out.push({ id: seq++, side: ev.side, text: `${names[ev.side]}: Last Chance!`, kind: 'check' });
        break;
      case 'EXTRA_TURN':
        out.push({
          id: seq++,
          side: ev.side,
          text: says(names[ev.side], 'takes an extra turn', 'take an extra turn'),
          kind: 'system',
        });
        break;
      case 'DRAW_OFFERED':
        out.push({
          id: seq++,
          side: ev.side,
          text: says(names[ev.side], 'offers a draw', 'offer a draw'),
          kind: 'system',
        });
        break;
      case 'DRAW_DECLINED':
        out.push({ id: seq++, side: ev.side, text: `${names[ev.side]} declined the draw`, kind: 'system' });
        break;
      case 'FX':
        if (ev.key === 'burnout')
          out.push({
            id: seq++,
            side: null,
            text: `No Limits burnt out: it works for the other side for ${BURNOUT_TURNS} turns`,
            kind: 'system',
          });
        break;
      default:
        break;
    }
  }
  return out;
}
