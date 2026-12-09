// The homepage sky window: a round view of Tokyo's sky right now.
//
// Day: a dotted sky (denser up high), an amber sun on an arc that rises at
// the left and sets at the right, an amber horizon at dawn and dusk.
// Night: a solid sky, a faint city glow, a few stars, lit windows, and the
// moon on the same arc in its real phase. A fixed rooftop skyline along
// the bottom (same on every load) and a dotted rim. It's a circle, so it
// never meets an edge; the corners stay transparent.
//
// How: the canvas is N×N "pixels" (2 CSS px each, drawn with
// image-rendering: pixelated). Each pixel gets a darkness value, then a
// 4×4 Bayer matrix turns that into ink-or-paper dots (ordered dithering):
// that's the 1-bit look. Colours come from the --sky-* tokens.
//
// Painted by TokyoStatus's script (JS piece 4), not a script of its own.

const PIXEL = 2;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const SYNODIC_DAYS = 29.530588853;
const KNOWN_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);

type RGB = [number, number, number];

/** 0 = new moon, 0.25 = first quarter, 0.5 = full, 0.75 = last quarter */
export function moonPhase(now: Date = new Date()): number {
  const days = (now.getTime() - KNOWN_NEW_MOON) / 864e5;
  return (((days % SYNODIC_DAYS) + SYNODIC_DAYS) % SYNODIC_DAYS) / SYNODIC_DAYS;
}

// deterministic per-pixel noise, so the skyline and stars never change
function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function hex(value: string, fallback: RGB): RGB {
  const m = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function palette() {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string) => hex(css.getPropertyValue(name), [0, 0, 0]);
  return {
    paper: read('--bg'),
    ink: read('--sky-ink'),
    night: read('--sky-night'),
    roofNight: read('--sky-roof-night'),
    glow: read('--sky-glow'),
    amber: read('--sky-amber'),
    moon: read('--sky-moon'),
    moonRim: read('--sky-moon-rim'),
  };
}

// the rooftops: one height per column, as a fraction of the window from
// the top (bigger = lower). Seeded, so it's the same skyline every time.
function skyline(n: number): number[] {
  const roofs: number[] = [];
  let height = 0.78;
  for (let x = 0; x < n; x++) {
    const block = Math.floor((x * 66) / n / 5); // same blocks at any size
    if (hash(block, 7) > 0.62 || x % 11 === 0) height = 0.62 + hash(block, 3) * 0.26;
    if (hash(Math.floor((x * 66) / n / 23), 9) > 0.86) height = Math.min(height, 0.5);
    roofs.push(height);
  }
  return roofs;
}

/**
 * hour: Tokyo hour with minutes as a fraction (13.5 = 13:30).
 * phase: moonPhase() for the date.
 */
export function paintSky(canvas: HTMLCanvasElement, hour: number, phase: number) {
  const n = Math.max(24, Math.round(canvas.clientWidth / PIXEL));
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const c = palette();
  const img = ctx.createImageData(n, n);

  // same day/night split as the status line's ☀︎/☾︎ (05:00 to 18:59)
  const night = hour < 5 || hour >= 19;
  const dawn = hour >= 5 && hour < 7.5;
  const dusk = hour >= 16.5 && hour < 19;
  const top = dawn ? 0.55 : dusk ? 0.62 : 0.26;
  const bottom = dawn ? 0.18 : dusk ? 0.2 : 0.06;

  // sun or moon along one arc: rises left, highest at the middle, sets right
  const t = night ? ((hour - 19 + 24) % 24) / 10 : (hour - 5) / 14;
  const bx = -0.72 + 1.44 * t;
  const by = 0.45 - 0.95 * Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
  const roofs = skyline(n);

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const ux = ((x + 0.5) / n) * 2 - 1;
      const uy = ((y + 0.5) / n) * 2 - 1;
      const r = Math.hypot(ux, uy);
      const i = (y * n + x) * 4;
      if (r > 1) {
        img.data[i + 3] = 0; // corners stay see-through
        continue;
      }

      const v = (uy + 1) / 2; // 0 at the top, 1 at the bottom
      const b = (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
      let px: RGB;

      if (night) {
        px = v > 0.5 && b > 0.9 - (v - 0.5) * 0.5 ? c.glow : c.night; // city glow low down
        if (hash(x, y) > 0.985 && v < 0.6) px = c.moon; // stars
      } else {
        const tone = top + (bottom - top) * v;
        px = tone > b ? c.ink : c.paper;
        if ((dawn || dusk) && v > 0.45 && v < 0.85 && b > 0.55 && tone < b + 0.2) px = c.amber;
      }

      const d = Math.hypot(ux - bx, uy - by);
      if (!night) {
        if (d < 0.17) px = c.amber; // the sun
        else if (d < 0.3 && b > (d - 0.17) / 0.13) px = c.amber; // its glow, dithered
      } else if (d < 0.2) {
        // the moon: lit side by phase, with a faint rim so a new moon still reads
        const mx = (ux - bx) / 0.2;
        const my = (uy - by) / 0.2;
        const w = Math.sqrt(Math.max(0, 1 - my * my));
        const edge = w * Math.cos(2 * Math.PI * phase);
        const lit = phase < 0.5 ? mx > edge : mx < -edge;
        px = lit ? c.moon : Math.hypot(mx, my) > 0.82 && b > 0.55 ? c.moonRim : c.night;
      }

      if (v > roofs[x]) {
        px = night ? c.roofNight : c.ink;
        if (night && hash(x >> 1, Math.floor(y / 3)) > 0.9 && v > roofs[x] + 0.04) px = c.amber; // lit windows
      }

      if (r > 0.96 && b > 0.5) px = night ? c.roofNight : c.ink; // the dotted rim

      img.data[i] = px[0];
      img.data[i + 1] = px[1];
      img.data[i + 2] = px[2];
      img.data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}
