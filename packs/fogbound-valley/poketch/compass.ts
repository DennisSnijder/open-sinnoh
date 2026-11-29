// The Mist Compass, the elder's heirloom, as a Pokétch app (a mod app: this module runs in the mod sandbox; built to
// compass.js by `pnpm build:poketch-apps`). The elder lends it at the quest's start (Compass_Give) and takes it back in
// the epilogue (Compass_Return); it shows only on Route 210 north and in the valley (data.json `poketchApps`). Its
// needle points toward what the mist hides next: the shrine stone to read (Dusk, Noon, Dawn), then the pond, then the
// way out; on Route 210 toward the elder's nook. A tap on the face spins the needle. Original art, drawn here.
import type { PoketchModInput, PoketchModView, PoketchRect } from '@opensinnoh/contracts';

const MOD = 'fogbound-valley';
const VALLEY = `${MOD}:FOGBOUND_VALLEY`;
const ROUTE = 'platinum:MAP_HEADER_ROUTE_210_NORTH';
const QUEST = `${MOD}:VAR_FOGBOUND_QUEST`;

interface State {
  /** Ticks the app has run (the needle's sway). */
  t: number;
  /** Ticks left of a spin after a tap on the face. */
  spin: number;
  /** What the needle points to, null: nothing here. */
  target: string | null;
  /** The bearing to it in degrees clockwise from north (up), in 22.5° steps. */
  bearing: number;
  /** Steps to it (across and down), or null. */
  steps: number | null;
}

/** What the needle seeks: an object of the zone (its local id) or a fixed tile, by the quest's progress (VAR_FOGBOUND_QUEST). */
function seek(input: PoketchModInput): { name: string; x: number; z: number } | null {
  const object = (localId: number, name: string) => {
    const o = input.objects.find((x) => x.localId === localId);
    return o ? { name, x: o.x, z: o.z } : null;
  };
  if (input.zone === ROUTE) return object(100, 'THE ELDER');
  if (input.zone !== VALLEY) return null;
  const quest = input.vars[QUEST] ?? 0;
  if (quest <= 2) return object(3, 'DUSK STONE');
  if (quest === 3) return object(4, 'NOON STONE');
  if (quest === 4) return object(5, 'DAWN STONE');
  // The pond's bg tile, where the Dragonite (object 6) comes down; then the valley's south mouth.
  if (quest === 5) return object(6, 'THE POND');
  return { name: 'THE WAY OUT', x: 16, z: 21 };
}

/** The face: a circle the needle turns in (LCD px). */
const FACE = { x: 112, y: 92, r: 52 };
const FACE_RECT: PoketchRect = { x: FACE.x - FACE.r, y: FACE.y - FACE.r, width: FACE.r * 2, height: FACE.r * 2 };

export function init(): State {
  return { t: 0, spin: 0, target: null, bearing: 0, steps: null };
}

export function step(s: State, input: PoketchModInput): State {
  const goal = seek(input);
  const tap = input.tapped && input.touch !== null && (input.touch.x - FACE.x) ** 2 + (input.touch.y - FACE.y) ** 2 < FACE.r ** 2;
  if (!goal) return { t: s.t + 1, spin: tap ? 24 : Math.max(0, s.spin - 1), target: null, bearing: (s.bearing + 45) % 360, steps: null };
  const dx = goal.x - input.player.x;
  const dz = goal.z - input.player.z;
  // North is up on the face (z grows southward); 16 points, as the art can draw them cleanly.
  const bearing = dx === 0 && dz === 0 ? s.bearing : (Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) / 22.5) * 22.5) % 360;
  return { t: s.t + 1, spin: tap ? 24 : Math.max(0, s.spin - 1), target: goal.name, bearing, steps: Math.abs(dx) + Math.abs(dz) };
}

// ---------- drawing (LCD palette indexes: 0 clear, 1 ink, 8 dark, 15 light, 4 the lightest, the LCD's ground) ----------

const W = FACE_RECT.width;
const H = FACE_RECT.height;

/** The face without the needle: a double rim, a misty dotted ring and the cardinal ticks. Drawn once. */
const DIAL: string[] = (() => {
  const px: string[] = new Array(W * H).fill('0');
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - W / 2, y + 0.5 - H / 2);
      if (d <= FACE.r && d > FACE.r - 2) px[y * W + x] = '1';
      else if (d <= FACE.r - 3 && d > FACE.r - 4) px[y * W + x] = '8';
      // The mist: a light dither just inside the rim.
      else if (d <= FACE.r - 4 && d > FACE.r - 16 && (x + y) % 2 === 0) px[y * W + x] = 'f';
    }
  // Ticks every 45° (long at north, east, south, west).
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const long = k % 2 === 0;
    for (let i = FACE.r - (long ? 14 : 9); i < FACE.r - 4; i++) {
      const x = Math.round(W / 2 + Math.sin(a) * i - 0.5);
      const y = Math.round(H / 2 - Math.cos(a) * i - 0.5);
      px[y * W + x] = '1';
      // The cardinal ticks are two pixels wide: beside a vertical one, under a horizontal one.
      if (long) px[y * W + x + (k % 4 === 0 ? 1 : W)] = '1';
    }
  }
  return px;
})();

/** The needle at `deg` (clockwise from up): a diamond, the seeking half in ink, the tail dark, and a hub. */
function needle(px: string[], deg: number): void {
  const a = (deg * Math.PI) / 180;
  const [ux, uy] = [Math.sin(a), -Math.cos(a)];
  const [cx, cy] = [W / 2, H / 2];
  const tip = FACE.r - 12;
  const tail = FACE.r - 24;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [px0, py0] = [x + 0.5 - cx, y + 0.5 - cy];
      const along = px0 * ux + py0 * uy;
      const across = Math.abs(px0 * -uy + py0 * ux);
      // Half-width: widest (4 px) at the hub, to a point at each end.
      const half = along >= 0 ? 4 * (1 - along / tip) : 4 * (1 + along / tail);
      if (half > 0 && across <= half && along <= tip && along >= -tail) px[y * W + x] = along >= 0 ? '1' : '8';
    }
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (x * x + y * y <= 5) px[(cy + y) * W + cx + x] = x * x + y * y <= 1 ? 'f' : '1';
}

export function view(s: State): PoketchModView {
  // The mist makes the needle waver by a point now and then; a spin turns it once around.
  const sway = s.target && s.steps !== null && s.steps > 3 && s.t % 90 >= 80 ? 22.5 : 0;
  const deg = s.spin > 0 ? (s.bearing + (24 - s.spin) * 15) % 360 : s.bearing + sway;
  const px = DIAL.slice();
  needle(px, deg);
  const here = s.steps !== null && s.steps <= 1;
  return {
    fill: 4,
    bitmap: { ...FACE_RECT, scale: 1, data: px.join('') },
    text: [
      { text: s.target ?? 'THE MIST IS SILENT', x: 112, y: 22, align: 'center' },
      { text: s.steps === null ? '' : here ? 'IT IS HERE' : `${s.steps} STEPS`, x: 112, y: 150, align: 'center' },
    ],
    targets: [FACE_RECT],
    info: { target: s.target, bearing: s.bearing, steps: s.steps, here },
  };
}
