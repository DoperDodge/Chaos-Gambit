import {
  flipX,
  grid,
  inPoly,
  line,
  over,
  polar,
  recolor,
  rot90,
  segDist,
  shift,
  star,
  type Rows,
} from '../draw';
import { CREATURES } from './creatures';
import { OBJECTS } from './objects';
import { TERRAIN } from './terrain';

/** Procedural sprites (rings, wheels, spirals, faces) and composites of hand-drawn ones. */

const spiral = (
  cols: readonly (string | null)[],
  arms = 2,
  tight = 4.2,
  radius = 7.6,
  core = '7',
  cx = 8,
  cy = 8,
): Rows =>
  grid((x, y) => {
    const { r, a } = polar(x, y, cx, cy);
    if (r > radius) return null;
    if (r < 1.4) return core;
    const v = (((arms * a + r / tight) % 1) + 1) % 1;
    return cols[Math.floor(v * cols.length)] ?? null;
  });

const portal = spiral(['r', '3', 'j', '2']);

const eclipse = grid((x, y) => {
  const { r, a } = polar(x, y);
  if (r < 4.6) return r < 3.6 ? '1' : '2';
  if (r < 6) return r < 5.2 ? 'p' : 'b';
  const ray = Math.abs(((a * 12) % 1) - 0.5) < 0.16;
  return ray && r < 7.8 ? 'a' : null;
});

const blackhole = grid((x, y) => {
  const { r, dy } = polar(x, y);
  if (r < 3.3) return '1';
  if (r < 4.3) return r < 3.8 ? 'b' : 'a';
  if (Math.abs(dy) < 1.6 && r < 7.9) return Math.abs(dy) < 0.7 ? 'k' : 'j';
  if (r < 5) return '2';
  return null;
});

const target = over(
  grid((x, y) => {
    const { r } = polar(x, y);
    if (r > 7.5) return null;
    return Math.floor(r / 1.55) % 2 === 0 ? '8' : '7';
  }),
  line(9, 7, 14.2, 1.8, 1.2, 'h'),
  grid((x, y) => (x === 9 && y === 6 ? 'i' : null)),
  grid((x, y) => ((x === 14 || x === 15) && (y === 0 || y === 1) ? 'c' : x === 15 && y === 2 ? 'c' : null)),
);

const compass = over(
  grid((x, y) => {
    const { r } = polar(x, y);
    if (r > 7.5) return null;
    if (r > 6.3) return 'u';
    return '7';
  }),
  grid((x, y) => {
    const px = x + 0.5 - 8;
    const py = y + 0.5 - 8;
    const t = (px - py) / Math.SQRT2;
    const p = (px + py) / Math.SQRT2;
    if (Math.abs(t) > 5.6) return null;
    if (Math.abs(p) > 1.5 * (1 - Math.abs(t) / 5.6) + 0.15) return null;
    return t > 0 ? '8' : 'h';
  }),
  grid((x, y) => (polar(x, y).r < 1 ? 'b' : null)),
  grid((x, y) => {
    const { r, a } = polar(x, y);
    return r > 5.2 && r < 6.2 && Math.abs(((a * 4) % 1) - 0.5) > 0.45 ? 'h' : null;
  }),
);

const bombBody = (cx = 7.5, cy = 9.5, rad = 5.8): Rows =>
  grid((x, y) => {
    const { r, dx, dy } = polar(x, y, cx, cy);
    if (r > rad) return null;
    if (dx < -1 && dy < -1 && r > rad - 2.2 && r < rad - 0.8) return 'h';
    return 'g';
  });
const fuse: Rows = [
  '...........a.b..',
  '............ba..',
  '..........b.pa.b',
  '.........5..a...',
  '........5.......',
  '.......hhh......',
];
const pad = (rows: readonly string[]): Rows => [...rows, ...Array(16 - rows.length).fill('................')];
const bomb = over(bombBody(), pad(fuse));

const clockFace = (cx: number, cy: number, rad: number, rim: string, face: string): Rows =>
  over(
    grid((x, y) => {
      const { r } = polar(x, y, cx, cy);
      if (r > rad) return null;
      return r > rad - 1.1 ? rim : face;
    }),
    grid((x, y) => {
      const { r, a } = polar(x, y, cx, cy);
      return r > rad - 2.1 && r <= rad - 1.1 && Math.abs(((a * 4) % 1) - 0.5) > 0.42 ? 'h' : null;
    }),
  );

const timebomb = over(
  bomb,
  clockFace(7.5, 9.5, 3.6, 'i', '7'),
  line(7.5, 9.5, 7.5, 7, 0.9, '0'),
  line(7.5, 9.5, 9.2, 9.5, 0.9, '8'),
);

const beartrap = grid((x, y) => {
  const { r, a } = polar(x, y);
  if (r > 7.5) return null;
  if (r > 6) return r > 6.9 ? 'g' : 'h';
  if (r > 3) {
    const f = (a * 10) % 1;
    const tooth = Math.abs(f - 0.5) < ((6 - r) / 3) * 0.5;
    return tooth ? 'i' : null;
  }
  return r < 1.2 ? '8' : 'h';
});

const shockwave = grid((x, y) => {
  const { r, a } = polar(x, y);
  if (r < 2.4) return r < 1.3 ? 'p' : 'b';
  const dash = (a * 8) % 1 < 0.72;
  if (r > 4 && r < 5.1 && dash) return 'a';
  if (r > 6.4 && r < 7.6 && !dash) return '8';
  if (r > 6.4 && r < 7.6) return 'a';
  return null;
});

const boom = grid((x, y) => {
  const { r, a } = polar(x, y);
  const tri = Math.abs(((a * 9 + 0.25) % 1) - 0.5) * 2;
  const R = 4.3 + 3.4 * (1 - tri);
  if (r > R) return null;
  const k = r / R;
  return k < 0.35 ? 'p' : k < 0.6 ? 'b' : k < 0.82 ? 'a' : '8';
});

const fireworks = grid((x, y) => {
  const { r, a } = polar(x, y);
  if (r < 1.3) return '7';
  const n = 12;
  const seg = Math.round(a * n) % n;
  const off = Math.abs(a * n - Math.round(a * n));
  if (r > 7.6 || r < 2.2) return null;
  if (off > 0.22 + (0.1 * r) / 8) return null;
  if (Math.floor(r) % 2 === 1 && r < 6) return null;
  return ['b', 'k', 'q', 'd', 'a', 'r'][seg % 6]!;
});

const noRing = grid((x, y) => {
  const { r, dx, dy } = polar(x, y);
  if (r > 7.6) return null;
  if (r > 5.9) return '8';
  if (Math.abs(dx - dy) < 1.7) return '8';
  return null;
});

const noentry = grid((x, y) => {
  const { r, dx, dy } = polar(x, y);
  if (r > 7.6) return null;
  if (Math.abs(dy) < 1.6 && Math.abs(dx) < 5.2) return '7';
  return r > 6.6 ? 'o' : '8';
});

const scope = grid((x, y) => {
  const { r, dx, dy } = polar(x, y);
  if (r < 1) return '8';
  if (r > 5 && r < 6.2) return '7';
  if ((Math.abs(dx) < 0.6 || Math.abs(dy) < 0.6) && r > 2.2 && r < 7.9) return '7';
  return null;
});

const coin = over(
  grid((x, y) => {
    const { r, dx, dy } = polar(x, y);
    if (r > 7.4) return null;
    if (r > 6.3) return dx + dy < -3 ? 'p' : 'u';
    if (r > 4.6 && r < 5.4) return 'u';
    return 'b';
  }),
  star(8, 8.3, 3.6, 1.5, 'p'),
);

const gearWith = (body: string, light: string): Rows =>
  grid((x, y) => {
    const { r, a, dx, dy } = polar(x, y);
    if (r < 2.1) return null;
    const tooth = Math.abs(((a * 8) % 1) - 0.5) < 0.24;
    if (r < 5.3 || (tooth && r < 7.6)) return dx + dy < -4 && r > 3 ? light : body;
    return null;
  });
const gear = gearWith('h', 'i');
const rustgear = over(
  gearWith('5', 'a'),
  grid((x, y) => ((x * 7 + y * 3) % 11 === 0 && polar(x, y).r < 5 && polar(x, y).r > 2.2 ? '4' : null)),
);

const net = grid((x, y) => {
  const { r, a } = polar(x, y);
  if (r > 7.6) return null;
  const spoke = Math.abs(a * 8 - Math.round(a * 8)) < 0.07 + 0.25 / Math.max(r, 1);
  if (spoke) return 'i';
  const ringR = [2.6, 4.8, 7];
  const seg = (a * 8) % 1;
  const sag = Math.sin(seg * Math.PI) * 0.6;
  for (const rr of ringR) if (Math.abs(r - (rr - sag)) < 0.5) return 'i';
  return null;
});

const rope = over(
  grid((x, y) => {
    const { r } = polar(x, y, 7.5, 7);
    if (r > 6.6 || r < 3.8) return null;
    return (x + y) % 3 === 0 ? '5' : '6';
  }),
  line(11.5, 11, 14.5, 15, 1.6, '6'),
  grid((x, y) => ((x + y) % 3 === 0 && segDist(x, y, 11.5, 11, 14.5, 15) < 0.8 ? '5' : null)),
);

const galaxy = over(
  spiral(['p', 'r', '3', null, null, null], 2, 3.4, 7.6, 'p'),
  grid((x, y) => ((x * 5 + y * 11) % 17 === 0 && polar(x, y).r > 3 ? '7' : null)),
);

const crystal = over(
  grid((x, y) => {
    const { r, dx, dy } = polar(x, y, 8, 7);
    if (r > 6.2) return null;
    if (dx < -1 && dy < -1 && r > 2.5 && r < 4.2) return 'r';
    return r < 3 ? '3' : 'j';
  }),
  grid((x, y) => ((x === 5 && y === 4) || (x === 6 && y === 3) ? '7' : null)),
  pad(
    [
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '....5uuuuuu5....',
      '...5uuuuuuuu5...',
      '..555555555555..',
    ].map((r) => r.padEnd(16, '.')),
  ),
);

const roulette = grid((x, y) => {
  const { r, a } = polar(x, y);
  if (r > 7.6) return null;
  if (r > 6.5) return 'u';
  if (r > 4.2) {
    const seg = Math.floor(a * 16);
    if (seg === 0) return 'c';
    return seg % 2 === 0 ? '8' : '1';
  }
  if (r < 1.5) return 'b';
  if (Math.abs(((a * 4) % 1) - 0.5) > 0.42) return 'b';
  return '5';
});

const cylinder = grid((x, y) => {
  const { r, dx, dy } = polar(x, y);
  if (r > 7.3) return null;
  for (let k = 0; k < 6; k++) {
    const ang = (k * Math.PI) / 3 - Math.PI / 2;
    const d = Math.hypot(dx - Math.cos(ang) * 4.1, dy - Math.sin(ang) * 4.1);
    if (d < 1.6) return k === 0 ? 'b' : '0';
  }
  if (r < 1) return 'g';
  return dx + dy < -5 ? 'i' : 'h';
});

const clover = (leaf: string, light: string, stem: string): Rows =>
  over(
    line(8.5, 9, 13.5, 15.5, 1.5, stem),
    grid((x, y) => {
      const centres: [number, number][] = [
        [4.8, 4.8],
        [11.2, 4.8],
        [4.8, 11.2],
        [11.2, 11.2],
      ];
      for (const [cx, cy] of centres) {
        const { r, dx, dy } = polar(x, y, cx, cy);
        if (r >= 3.5) continue;
        const ox = Math.sign(cx - 8);
        const oy = Math.sign(cy - 8);
        if (Math.abs(dx * oy - dy * ox) < 0.75 && dx * ox + dy * oy > 1.6) return null;
        const px = x + 0.5 - 8;
        const py = y + 0.5 - 8;
        if (Math.abs(px) < 0.6 || Math.abs(py) < 0.6) return stem;
        return dx + dy < -1.6 ? light : leaf;
      }
      return polar(x, y).r < 1.6 ? stem : null;
    }),
  );

const cardRect = (x0: number, y0: number, x1: number, y1: number): Rows =>
  grid((x, y) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return null;
    if (x === x0 || x === x1 || y === y0 || y === y1) return 'r';
    return (x + y) % 3 === 0 ? 'j' : '2';
  });
const deck = over(cardRect(6, 0, 15, 11), cardRect(4, 2, 13, 13), cardRect(2, 4, 11, 15));

const joker = over(
  grid((x, y) => (x >= 2 && x <= 13 && y >= 1 && y <= 14 ? (x === 13 || y === 14 ? 'i' : '7') : null)),
  pad([
    '................',
    '................',
    '...8............',
    '................',
    '....9......j....',
    '....88....jj....',
    '.....888jjj.....',
    '.....88bjjj.....',
    '.....bbbbbb.....',
    '.....llllll.....',
    '.....l0ll0l.....',
    '.....llllll.....',
    '......l88l......',
    '...........j....',
  ]),
);

const shootingstar = over(
  line(1, 15, 8, 8, 1.6, 'f'),
  line(1, 12, 6, 7, 1, '7'),
  line(4, 15, 9, 10, 1, '7'),
  star(10.5, 5.8, 5.4, 2.3, 'b', 'p'),
);

const dizzy = over(
  grid((x, y) => {
    const px = x + 0.5 - 8;
    const py = y + 0.5 - 9;
    const e = Math.hypot(px / 7, py / 3);
    return Math.abs(e - 1) < 0.16 ? 'b' : null;
  }),
  star(3, 7, 3, 1.3, 'b', 'p'),
  star(12.5, 11.5, 2.6, 1.1, 'p'),
  star(10, 3.5, 3.2, 1.4, 'b', 'p'),
);

const heartShape = (fill: string, light: string): Rows =>
  grid((x, y) => {
    const l = polar(x, y, 5, 5.6);
    const r = polar(x, y, 11, 5.6);
    const tri = inPoly(x, y, [
      [1.6, 6.4],
      [14.4, 6.4],
      [8, 14.2],
    ]);
    if (l.r > 3.6 && r.r > 3.6 && !tri) return null;
    return l.r < 2.2 && l.dx + l.dy < -0.5 ? light : fill;
  });
const heart = over(
  heartShape('8', '9'),
  line(0.8, 14.5, 15, 1.5, 1, 'u'),
  grid((x, y) => ((x === 0 || x === 1) && (y === 13 || y === 15) ? 'k' : x === 0 && y === 14 ? 'k' : null)),
  grid((x, y) => ((x === 14 && y <= 2) || (x === 15 && y <= 2) || (x === 13 && y === 1) ? 'i' : null)),
);

const cloud = (fill: string, light: string, dark: string, dy = 0): Rows =>
  grid((x, y) => {
    const bumps: [number, number, number][] = [
      [5, 6 + dy, 3.4],
      [9.5, 4.6 + dy, 4],
      [12.5, 7.4 + dy, 2.8],
      [3, 8 + dy, 2.4],
    ];
    let inside = false;
    for (const [cx, cy, rr] of bumps) if (polar(x, y, cx, cy).r < rr) inside = true;
    if (y + 0.5 > 10 + dy && y + 0.5 < 11.2 + dy && x > 1 && x < 15) inside = true;
    if (!inside) return null;
    if (y > 8 + dy) return dark;
    return y < 4 + dy ? light : fill;
  });
const thundercloud = over(
  cloud('h', 'i', 'g'),
  pad(
    [
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '........bbb.....',
      '.......bbb......',
      '......bbbbb.....',
      '........bb......',
      '.......bb.......',
      '.......b........',
    ].map((r) => r.padEnd(16, '.')),
  ),
);
const stormcloud = over(
  cloud('g', 'h', '1'),
  pad(
    [
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '..f...f.bbb...f.',
      '.f...f.bbb...f..',
      '.....f..bb..f...',
      '...f...bb.......',
      '..f....b........',
    ].map((r) => r.padEnd(16, '.')),
  ),
);

const wobble = over(
  grid((x, y) => {
    if (x < 4 || x > 11 || y < 4 || y > 11) return null;
    return (x + y) % 2 === 0 ? '7' : '3';
  }),
  pad([
    '................',
    '................',
    '...7........7...',
    '..7..........7..',
    '.7............7.',
    '7..............7',
    '................',
    '................',
    '................',
    '................',
    '7..............7',
    '.7............7.',
    '..7..........7..',
    '...7........7...',
  ]),
);

/** Yellow emoticon face; features are overlaid per sprite. */
const face = (fill = 'b', shade = 'u', cy = 8, rad = 7.3): Rows =>
  grid((x, y) => {
    const { r, dx, dy } = polar(x, y, 8, cy);
    if (r > rad) return null;
    return dx + dy > rad * 0.85 ? shade : fill;
  });
const feat = (rows: readonly string[]): Rows => pad(rows.map((r) => r.padEnd(16, '.')));

const zipper = over(
  face(),
  feat([
    '',
    '',
    '',
    '',
    '',
    '....00....00....',
    '....00....00....',
    '',
    '',
    '...hihihihihih..',
    '............i...',
    '............i...',
  ]),
);
const angry = over(
  face('a', '8'),
  feat([
    '',
    '',
    '',
    '...00......00...',
    '....00....00....',
    '....00....00....',
    '....00....00....',
    '',
    '',
    '.....000000.....',
    '....0......0....',
    '',
    '.77..........77.',
    '7777........7777',
    '.77..........77.',
  ]),
);
const devil = over(
  face('j', '2', 9, 6.8),
  feat([
    '.r............r.',
    '.rr..........rr.',
    '..rr........rr..',
    '',
    '....0......0....',
    '....00....00....',
    '....b0....0b....',
    '....00....00....',
    '',
    '...0........0...',
    '....07777770....',
    '.....000000.....',
  ]),
);
const halo = over(
  face('b', 'u', 9.5, 6.4),
  grid((x, y) => {
    const e = Math.hypot((x + 0.5 - 8) / 5.6, (y + 0.5 - 1.6) / 1.5);
    return Math.abs(e - 1) < 0.3 ? 'p' : null;
  }),
  feat([
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '....0....0......',
    '...0.0..0.0.....',
    '',
    '',
    '....0....0......',
    '.....0000.......',
  ]),
);
const hush = over(
  face(),
  feat([
    '',
    '',
    '',
    '',
    '',
    '.....00...00....',
    '.....00...00....',
    '',
    '',
    '.......ll.......',
    '......0ll0......',
    '.......ll.......',
    '......llll......',
    '......llll......',
    '.......ll.......',
  ]),
);
const zombie = over(
  face('d', 'c'),
  feat([
    '...4444444444...',
    '..44.44..44.44..',
    '................',
    '',
    '...777....00....',
    '...707....00....',
    '...777..........',
    '',
    '',
    '...0h0h0h0h0....',
    '....0.0.0.0.....',
  ]),
);
const thief = over(
  face('l', '6'),
  feat([
    '....11111111....',
    '...1g1g1g1g11...',
    '..1111111111111.',
    '',
    '.11111111111111.',
    '.11177111177111.',
    '.11170111107111.',
    '..111111111111..',
    '',
    '',
    '.....666666.....',
  ]),
);

const snail = over(
  feat([
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '..............l.',
    '.............l..',
    '..........llll..',
    '.....lllllllll..',
    '...lllllllllll..',
    '..66666666666...',
  ]),
  spiral(['6', '5', '4'], 1, 3.2, 5.4, 'b', 7, 8),
);

const snakeBody = over(
  grid((x, y) => {
    const pts: [number, number][] = [
      [11, 3.5],
      [5.5, 4.5],
      [4.5, 7.5],
      [11, 9],
      [12, 12.5],
      [3, 13.5],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i]!;
      const [x2, y2] = pts[i + 1]!;
      const d = segDist(x, y, x1, y1, x2, y2);
      if (d < 0.5) return 'd';
      if (d < 1.45) return 'c';
    }
    return null;
  }),
  grid((x, y) => {
    const { r } = polar(x, y, 12, 3.5);
    return r < 2.3 ? 'c' : null;
  }),
  grid((x, y) => (x === 12 && y === 2 ? '0' : (x === 14 || x === 15) && y === 4 ? '8' : null)),
);

const walkerNo = over(OBJECTS.walker!, noRing);
const phoneNo = over(OBJECTS.phone!, noRing);
const returnArrow = feat([
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '..........8.....',
  '.........88888..',
  '........8888888.',
  '.........88...88',
  '..........8...88',
  '.............88.',
]);
const returnMail = over(OBJECTS.envelope!, returnArrow);
const spark = grid((x, y) => {
  const { r, a } = polar(x, y, 8, 7.5);
  if (r < 1.2) return '7';
  return r < 3 && Math.abs(((a * 8) % 1) - 0.5) > 0.32 ? 'b' : null;
});
const parry = over(OBJECTS.swords!, spark);
const recycle = recolor(TERRAIN.cycle!, { f: 'c', e: 'm' });
const speedLines = feat([
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '7...............',
  '..7.............',
  '7...............',
  '................',
  '.7..............',
]);
const racehorse = over(CREATURES.horse!, speedLines);
const steelwall = recolor(TERRAIN.wall!, { '9': 'i', '8': 'h', h: 'g' });
const goldclover = clover('b', 'p', 'u');
const dice = over(
  recolor(TERRAIN.ice!, { f: '7', q: 'i', e: 'h' }),
  feat([
    '',
    '',
    '',
    '',
    '.......00.......',
    '',
    '',
    '',
    '..00.........0..',
    '..00.......0....',
    '.........0......',
    '.....00.........',
    '.....00.........',
  ]),
);
const starburst = star(8, 8.4, 7.6, 3.2, 'b', 'p');
const seal = over(
  grid((x, y) => {
    const { r, a } = polar(x, y);
    const wob = 6.4 + 0.9 * Math.sin(a * Math.PI * 2 * 9);
    if (r > wob) return null;
    return r < 4.4 ? '9' : '8';
  }),
  star(8, 8.3, 3.4, 1.4, 'o'),
);

const smoke = over(
  shift(cloud('i', '7', 'h', 1), 2, 0),
  feat(['', '', '', '', '', '', '777.............', '', '77..............', '', '', '777.............']),
);

const chain = grid((x, y) => {
  const links: [number, number, boolean][] = [
    [4, 12, true],
    [8, 8, false],
    [12, 4, true],
  ];
  for (const [cx, cy, faceOn] of links) {
    const dx = x + 0.5 - cx;
    const dy = y + 0.5 - cy;
    const t = (dx - dy) / Math.SQRT2;
    const p = (dx + dy) / Math.SQRT2;
    if (faceOn) {
      const e = Math.hypot(t / 4.2, p / 2.9);
      if (e <= 1 && e >= 0.42) return p < -0.8 ? 'i' : 'h';
    } else if (Math.abs(p) < 1.1 && Math.abs(t) < 4.4) return 'i';
  }
  return null;
});

const cookie = over(
  grid((x, y) => {
    const { r, dx, dy } = polar(x, y, 8, 8.5);
    if (r > 7) return null;
    if ((x * 7 + y * 5) % 9 === 0 && r < 5.6) return '4';
    return dx + dy < -5 ? 'l' : r > 6 ? '5' : '6';
  }),
  line(1, 6.5, 15, 3.5, 2.6, '7'),
  grid((x, y) => (segDist(x, y, 4, 5.7, 11, 4.2) < 0.4 && x % 2 === 0 ? '8' : null)),
);

const masksBack = feat([
  '.......3333333..',
  '......333333333.',
  '......3r3333333.',
  '......300333003.',
  '......330333033.',
  '......333333333.',
  '......333000333.',
  '......330333033.',
  '.......3333333..',
  '........33333...',
  '.........333....',
]);
const masksFront = feat([
  '',
  '',
  '',
  '',
  '..77777777......',
  '.7777777777.....',
  '.7707777077.....',
  '.7070770707.....',
  '.7777777777.....',
  '.7707777077.....',
  '.7770000777.....',
  '..77700777......',
  '...777777.......',
  '....7777........',
]);
const frozenClock = over(
  clockFace(8, 7.6, 7, 'e', 'f'),
  line(8, 7.6, 8, 3.2, 1, 'n'),
  line(8, 7.6, 11, 7.6, 1, 'n'),
  grid((x, y) => (polar(x, y, 8, 7.6).r < 0.9 ? '7' : null)),
  feat([
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '...7..7..7..7...',
    '...7.....7......',
    '.........7......',
  ]),
);

const masks = over(masksBack, masksFront);
const push = over(
  shift(rot90(OBJECTS.hand!), 1, 0),
  feat([
    '',
    '',
    '',
    '',
    '7...............',
    '................',
    '7...............',
    '................',
    '7...............',
  ]),
);
const boot = feat([
  '',
  '............77..',
  '...5555....7777.',
  '...5665.....77..',
  '...5555....7777.',
  '...5555...777777',
  '...5555.........',
  '...55555........',
  '...555555555....',
  '...5555555555...',
  '...55555555555..',
  '...44444444444..',
  '...gggggggggggg.',
]);
const wind = feat([
  '',
  '',
  '...........fff..',
  '..........f...f.',
  '..............f.',
  'fffffffffffffff.',
  '',
  '',
  '.ffffffffffff...',
  '.............f..',
  '.........f...f..',
  '..........fff...',
  '',
  '..ffffffff......',
]);
const linkA = feat([
  '',
  '',
  '',
  '',
  '.iiiiiii........',
  'ii.....ii.......',
  'i.......i.......',
  'i.......i.......',
  'i.......i.......',
  'ii.....ii.......',
  '.iiiiiii........',
]);
const link = over(shift(linkA, 7, 2), linkA);
const canyon = feat([
  '',
  '',
  '',
  '666..........666',
  '5566........6655',
  '55566......66555',
  '555566....665555',
  '5555566..6655555',
  '5555555ee5555555',
  '555555effe555555',
  '44444eeffee44444',
  '4444eeeeeeee4444',
]);
const rewind = flipX(OBJECTS.ffwd!);

// The Overdrive heat gauge: a thermometer running hot, heat shimmering off it.
const heat: Rows = [
  '................',
  '.....777........',
  '.....7i7....9...',
  '.....7i7...9....',
  '.....7i7....9...',
  '.....7a7...9....',
  '.....7a7........',
  '.....787....a...',
  '.....787...a....',
  '.....787....a...',
  '....78887...a...',
  '...7888887......',
  '...7889887......',
  '...7888887......',
  '....78887.......',
  '.....777........',
];

export const GENERATED: Record<string, Rows> = {
  smoke,
  chain,
  cookie,
  masks,
  push,
  boot,
  wind,
  link,
  canyon,
  rewind,
  portal,
  eclipse,
  blackhole,
  target,
  compass,
  bomb,
  timebomb,
  pause: frozenClock,
  beartrap,
  shockwave,
  boom,
  fireworks,
  no: noRing,
  noentry,
  scope,
  coin,
  gear,
  rustgear,
  net,
  rope,
  galaxy,
  crystal,
  roulette,
  cylinder,
  clover: clover('c', 'd', 'm'),
  goldclover,
  deck,
  joker,
  shootingstar,
  dizzy,
  heart,
  thundercloud,
  stormcloud,
  wobble,
  zipper,
  angry,
  devil,
  halo,
  hush,
  zombie,
  thief,
  snail,
  snake: snakeBody,
  nopass: walkerNo,
  nosignal: phoneNo,
  returnmail: returnMail,
  parry,
  recycle,
  racehorse,
  steelwall,
  dice,
  starburst,
  seal,
  heat,
};
