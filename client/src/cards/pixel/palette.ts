/**
 * The pixel-art palette (card art, VFX glyphs). One character per colour so sprites can be
 * written as text rows; `.` is transparent. Each colour has a darker and a lighter neighbour for
 * automatic shading.
 */
export const PALETTE: Record<string, string> = {
  '0': '#120d1c', // outline
  '1': '#2b2142', // deep purple
  '2': '#4f3d7a', // purple
  '3': '#8f78d6', // lavender
  r: '#c3b2ff', // pale lavender
  j: '#b05cff', // violet
  '4': '#5a3220', // dark brown
  '5': '#9a5b32', // brown
  '6': '#d9a066', // tan
  l: '#ffd0a8', // skin
  '7': '#f7f3ff', // white
  i: '#c3c8d4', // light grey
  h: '#7d8494', // grey
  g: '#3e4250', // dark grey
  o: '#6e1530', // dark red
  '8': '#c4283f', // red
  '9': '#ff5a5f', // light red
  k: '#ff8ccf', // pink
  a: '#ff9330', // orange
  u: '#c98a1b', // dark gold
  b: '#ffd84a', // yellow
  p: '#fff2a8', // pale yellow
  m: '#1c5e3c', // dark green
  c: '#2e9e57', // green
  d: '#8ee07a', // light green
  n: '#1b3a7a', // navy
  e: '#2d6fe0', // blue
  f: '#8cc9ff', // light blue
  q: '#63e3ea', // cyan
};

/** [darker, lighter] neighbour of each colour, for shading. */
export const RAMP: Record<string, [string, string]> = {
  '0': ['0', '1'],
  '1': ['0', '2'],
  '2': ['1', '3'],
  '3': ['2', 'r'],
  r: ['3', '7'],
  j: ['2', 'r'],
  '4': ['0', '5'],
  '5': ['4', '6'],
  '6': ['5', 'l'],
  l: ['6', '7'],
  '7': ['i', '7'],
  i: ['h', '7'],
  h: ['g', 'i'],
  g: ['1', 'h'],
  o: ['0', '8'],
  '8': ['o', '9'],
  '9': ['8', 'k'],
  k: ['9', '7'],
  a: ['8', 'b'],
  u: ['5', 'b'],
  b: ['a', 'p'],
  p: ['b', '7'],
  m: ['0', 'c'],
  c: ['m', 'd'],
  d: ['c', 'p'],
  n: ['1', 'e'],
  e: ['n', 'f'],
  f: ['e', '7'],
  q: ['e', '7'],
};
