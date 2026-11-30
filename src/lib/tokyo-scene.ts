// The terminal's hidden `tokyo` command: the hand-drawn city from the
// 2026-11 homepage mockup (the full scene was dropped from the homepage
// as too much; it lives here instead). Only the 45-column core is kept --
// the terminal is a fixed width, so the mockup's generated side
// buildings aren't needed -- plus its time-of-day sky and lit windows.
//
// In CORE: `w` = a window slot, `#` = solid wall (drawn blank).

import { tokyoClock } from './tokyo-status';

const CORE = [
  '                      |                      ',
  '      T               |                      ',
  '      |              /_\\                     ',
  '      |              [=]              ^      ',
  '     ___             |X|              |      ',
  '    |w#w|            /X\\             ___     ',
  '   _|w#w|_           |X|            |w#w|    ',
  '  |w#w#w#w|         /XXX\\      [ ~ ]|w#w|    ',
  '  |w#w#w#w|        _/XXX\\_     _|_|_|w#w|_n_ ',
  '  |w#w#w#w|___    [=======]   |w#w#w|w#w|___ ',
  '  |w#w#w#w|w#w|   |\'|\'|\'|\'|   |w#w#w|w#w|w#w|',
  ' _|w#w#w#w|w#w|    /X/ \\X\\ ___|w#w#w|w#w|w#w|',
  '|w|w#w#w#w|w#w|___/X/   \\X|w#w|w#w#w|w#w|w#w|',
  '|w|w#w#w#w|w#w|w#w|_______|w#w|w#w#w|w#w|w#w|',
  '|w|w#w#w#w|w#w|w#w|w#w#w#w|w#w|w#w#w|w#w|w#w|',
  '|w|w#w#w#w|w#w|w#w|w#w#w#w|w#w|w#w#w|w#w|w#w|',
  '|_|_______|___|___|_______|___|_____|___|___|',
];
const W = CORE[0].length; // 45
const H = CORE.length; // 17
const STAR_ROWS = 9;

const SUN = [' \\  |  / ', '  .---.  ', '-(     )-', "  '---'  ", ' /  |  \\ '];
const MOON = ['  .--.', " /  .'", '|  (  ', " \\  '.", "  '--'"];
const CLOUD = ['    .--.    ', ' .-(    ).  ', '(___.__)__) '];
const CLOUD_S = ['  .-.   ', ' (   ). ', '(___(__)'];

// deterministic hash -> [0,1), so the same window/star shows every time
// within the same hour
function hash(a: number, b: number, c: number): number {
  let x = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

type Sky = 'late' | 'predawn' | 'dawn' | 'morning' | 'day' | 'dusk' | 'evening' | 'night';

function skyState(h: number): Sky {
  if (h < 4) return 'late';
  if (h < 5) return 'predawn';
  if (h < 7) return 'dawn';
  if (h < 9) return 'morning';
  if (h < 16) return 'day';
  if (h < 19) return 'dusk';
  if (h < 21) return 'evening';
  return 'night';
}

// share of windows lit, by hour
function litRatio(h: number, weekend: boolean): number {
  if (h < 4) return 0.1;
  if (h < 7) return weekend ? 0.05 : h < 5 ? 0.15 : 0.2;
  if (h < 16) return 0;
  if (h < 19) return 0.35;
  if (h < 21) return 0.6;
  return 0.4;
}

// sky objects: [art, row, fraction of the width, kind]
type Obj = [string[], number, number, Kind];
// `sparkle`: the deep-night skies also get brighter stars (+ and *)
const SKY: Record<Sky, { objs: Obj[]; stars?: number; sparkle?: boolean }> = {
  late: { objs: [[MOON, 1, 0.8, 'sky']], stars: 0.055, sparkle: true },
  predawn: { objs: [[MOON, 4, 0.04, 'sky']], stars: 0.025 },
  dawn: { objs: [[SUN, 5, 0.92, 'sky']], stars: 0.008 },
  morning: { objs: [[SUN, 2, 0.8, 'sky'], [CLOUD, 2, 0.14, 'soft']] },
  day: { objs: [[SUN, 0, 0.3, 'sky'], [CLOUD, 2, 0.06, 'soft'], [CLOUD_S, 1, 0.66, 'soft']] },
  dusk: { objs: [[SUN, 5, 0.03, 'sky'], [['v'], 1, 0.22, 'star'], [['v'], 2, 0.27, 'star'], [['v'], 0, 0.31, 'star']] },
  evening: { objs: [[MOON, 4, 0.94, 'sky']], stars: 0.025 },
  night: { objs: [[MOON, 1, 0.28, 'sky']], stars: 0.05, sparkle: true },
};

// what each character is, for coloring: city, lit/unlit window, sun or
// moon, star/bird, cloud, or empty sky
export type Kind = 'city' | 'lit' | 'unlit' | 'sky' | 'star' | 'soft' | '';
export interface Cell {
  c: string;
  k: Kind;
}

export function tokyoScene(now: Date = new Date()): Cell[][] {
  const { hour: h, weekend } = tokyoClock(now);
  const centre = Math.floor(W / 2);
  const grid: Cell[][] = CORE.map((line) => [...line].map((c) => ({ c, k: c === ' ' ? '' : 'city' }) as Cell));

  // windows: lit by position + hour, so the same windows stay lit all hour
  const lit = litRatio(h, weekend);
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const cell = grid[r][c];
      if (cell.c === 'w') {
        grid[r][c] = hash(c - centre, r, h * 7 + (weekend ? 3 : 0)) < lit ? { c: '▪', k: 'lit' } : { c: '·', k: 'unlit' };
      } else if (cell.c === '#') {
        grid[r][c] = { c: ' ', k: 'city' };
      }
    }

  // sun/moon/clouds sit in open sky: slide sideways from their target to
  // the nearest spot clear of the city (with a 1-cell margin); the sun or
  // moon climbs if there's no room at its height, clouds just skip
  const reserved = new Set<string>();
  const clearAt = (art: string[], row: number, col: number) => {
    for (let i = -1; i <= art.length; i++)
      for (let j = -1; j <= art[0].length; j++) {
        const rr = row + i;
        const cc = col + j;
        if (rr < 0 || rr >= H || cc < 0 || cc >= W) continue;
        if (grid[rr][cc].k || reserved.has(`${rr},${cc}`)) return false;
      }
    return true;
  };
  const sky = SKY[skyState(h)];
  for (const [art, startRow, f, kind] of sky.objs) {
    const w = Math.max(...art.map((l) => l.length));
    const target = Math.round(f * (W - w));
    const search = (row: number) => {
      for (let d = 0; d < W; d++) {
        if (target + d <= W - w && clearAt(art, row, target + d)) return target + d;
        if (target - d >= 0 && clearAt(art, row, target - d)) return target - d;
      }
      return -1;
    };
    let row = startRow;
    let col = search(row);
    while (col < 0 && kind === 'sky' && row > 0) col = search(--row);
    if (col < 0) continue;
    art.forEach((line, i) =>
      [...line].forEach((ch, j) => {
        const rr = row + i;
        const cc = col + j;
        if (rr < 0 || rr >= H || cc < 0 || cc >= W) return;
        reserved.add(`${rr},${cc}`);
        if (ch !== ' ' && !grid[rr][cc].k) grid[rr][cc] = { c: ch, k: kind };
      })
    );
  }

  // stars, with a 1-cell gap from everything else
  if (sky.stars) {
    for (let r = 0; r < STAR_ROWS; r++)
      for (let c = 0; c < W; c++) {
        if (reserved.has(`${r},${c}`) || grid[r][c].k) continue;
        if (hash(c - centre, r, 991) >= sky.stars) continue;
        let crowded = false;
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) if (grid[r + dr]?.[c + dc]?.k) crowded = true;
        if (crowded) continue;
        const pick = hash(c - centre, r, 17);
        const ch = sky.sparkle && pick > 0.82 ? (pick > 0.91 ? '*' : '+') : pick > 0.4 ? '.' : '·';
        grid[r][c] = { c: ch, k: 'star' };
      }
  }

  return grid;
}
