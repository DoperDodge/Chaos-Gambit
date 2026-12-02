import { memo } from 'react';
import type { PieceType } from '@cg/shared';

/**
 * "Chaos" piece set, drawn for this project (no third-party art). 100x100 viewBox, base at y=92.
 * Each piece is a few overlapping shapes sharing one fill + outline; `detail` strokes are drawn
 * in a contrasting colour.
 */

const BASE = 'M20 84 Q20 80 24 80 H76 Q80 80 80 84 V89 Q80 92 77 92 H23 Q20 92 20 89 Z';

interface Shape {
  d?: string;
  circle?: [number, number, number];
  detail?: boolean;
  /** Filled with the detail colour (eyes). */
  dot?: boolean;
}

const SHAPES: Record<PieceType, Shape[]> = {
  P: [
    { d: BASE },
    { d: 'M42 47 Q41 64 30 80 H70 Q59 64 58 47 Z' },
    { d: 'M37 44 Q37 40 41 40 H59 Q63 40 63 44 Q63 48 59 48 H41 Q37 48 37 44 Z' },
    { circle: [50, 27, 12.5] },
  ],
  R: [
    { d: BASE },
    { d: 'M33 42 H67 L70 77 H30 Z' },
    { d: 'M26 76 H74 V81 H26 Z' },
    { d: 'M30 36 H70 V43 H30 Z' },
    { d: 'M27 17 H36 V24 H44 V17 H56 V24 H64 V17 H73 V37 H27 Z' },
    { d: 'M38 55 H62', detail: true },
    { d: 'M36 66 H64', detail: true },
  ],
  N: [
    { d: BASE },
    {
      d: 'M31 80 C33 70 39 63 46 57 C40 59.5 34 60.5 29 58.5 C23.5 56.5 21.5 51 25 46 L40 28 C44 23 48 21 52 21 L55 11 L60 20 C70 23 77 34 77 48 C77 60 75 70 72 80 Z',
    },
    { d: 'M60 25 C67 31 70.5 41 70.5 53 C70.5 62 69 71 67 78', detail: true },
    { circle: [44.5, 33.5, 2.6], dot: true },
    { circle: [28.5, 50.5, 1.3], dot: true },
  ],
  B: [
    { d: BASE },
    { d: 'M41 63 Q42 72 31 80 H69 Q58 72 59 63 Z' },
    { d: 'M38 57 H62 Q64.5 57 64.5 60 Q64.5 63 62 63 H38 Q35.5 63 35.5 60 Q35.5 57 38 57 Z' },
    { d: 'M50 20 C38 28 32.5 40 36.5 51 Q38 56 42 57 H58 Q62 56 63.5 51 C67.5 40 62 28 50 20 Z' },
    { circle: [50, 14.5, 5.5] },
    { d: 'M55.5 30 L46.5 43', detail: true },
  ],
  Q: [
    { d: BASE },
    { d: 'M34 67 Q36 75 27 80 H73 Q64 75 66 67 Z' },
    { d: 'M30 60 H70 Q72 60 72 63.5 Q72 67 70 67 H30 Q28 67 28 63.5 Q28 60 30 60 Z' },
    { d: 'M18 27 L30 60 H70 L82 27 L66 46 L67 18 L57 43 L50 14 L43 43 L33 18 L34 46 Z' },
    { circle: [18, 26, 4.6] },
    { circle: [33, 17, 4.6] },
    { circle: [50, 12.5, 4.6] },
    { circle: [67, 17, 4.6] },
    { circle: [82, 26, 4.6] },
  ],
  K: [
    { d: BASE },
    { d: 'M36 67 Q38 75 28 80 H72 Q62 75 64 67 Z' },
    { d: 'M33 60 H67 Q69 60 69 63.5 Q69 67 67 67 H33 Q31 67 31 63.5 Q31 60 33 60 Z' },
    {
      d: 'M50 28 C58 20 77 22 77.5 35.5 C78 46 68 52.5 66 60.5 H34 C32 52.5 22 46 22.5 35.5 C23 22 42 20 50 28 Z',
    },
    { d: 'M50 29 V58', detail: true },
    { d: 'M46 4 H54 V10 H60 V17.5 H54 V26 H46 V17.5 H40 V10 H46 Z' },
  ],
  D: [
    { d: BASE },
    {
      d: 'M22 80 C25 66 34 59 43 55 C35 53.5 25.5 51 19.5 44.5 C29 44.5 37 42.5 43.5 38.5 C39.5 32 40 24 46 17 L52 27.5 C56 21.5 63.5 17.5 72.5 17 L66.5 25.5 C74.5 30 80.5 40 80.5 52.5 C80.5 64 77 72.5 74.5 80 Z',
    },
    { d: 'M30 47 L37 46.5 M47 47 C53 50 60 50 64 47', detail: true },
    { circle: [57, 34.5, 3], dot: true },
  ],
};

export type PieceSet = 'chaos' | 'minimal';

export interface PieceSvgProps {
  type: PieceType;
  /** 0 = white, 1 = black, 2 = neutral */
  tone: 0 | 1 | 2;
  set?: PieceSet;
  className?: string;
}

const TONES = [
  { fill: '#fbf9ff', line: '#1c1630', detail: '#1c1630' },
  { fill: '#2b2442', line: '#0b0913', detail: '#ddd5f8' },
  { fill: '#c0262d', line: '#3b0a0c', detail: '#fde68a' },
] as const;

const LETTER: Record<PieceType, string> = { P: '', N: 'N', B: 'B', R: 'R', Q: 'Q', K: 'K', D: 'D' };

function PieceSvgImpl({ type, tone, set = 'chaos', className }: PieceSvgProps) {
  const c = TONES[tone];
  if (set === 'minimal') {
    return (
      <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
        <circle cx="50" cy="52" r={type === 'P' ? 24 : 34} fill={c.fill} stroke={c.line} strokeWidth="4" />
        {LETTER[type] && (
          <text
            x="50"
            y="53"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="38"
            fontWeight="800"
            fontFamily="system-ui, sans-serif"
            fill={c.detail}
          >
            {LETTER[type]}
          </text>
        )}
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <g strokeLinejoin="round" strokeLinecap="round">
        {SHAPES[type].map((s, i) =>
          s.circle ? (
            <circle
              key={i}
              cx={s.circle[0]}
              cy={s.circle[1]}
              r={s.circle[2]}
              fill={s.dot ? c.detail : c.fill}
              stroke={s.dot ? 'none' : c.line}
              strokeWidth={3}
            />
          ) : s.detail ? (
            <path key={i} d={s.d} fill="none" stroke={c.detail} strokeWidth={2.4} opacity={0.85} />
          ) : (
            <path key={i} d={s.d} fill={c.fill} stroke={c.line} strokeWidth={3} />
          ),
        )}
      </g>
    </svg>
  );
}

export const PieceSvg = memo(PieceSvgImpl);
