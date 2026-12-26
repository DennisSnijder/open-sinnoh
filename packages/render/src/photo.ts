/**
 * Photo mode's camera: the game's own camera, turned, tilted, zoomed and moved a little around the player while the app
 * holds the world still. Where the picture would show past the edge of the land, the camera rises, and then comes closer,
 * until it does not. Plain geometry, without three.js: the renderer gives the lens and says where there is land.
 */

const DEG = Math.PI / 180;
/** World units to a tile. */
const TILE = 16;

export interface PhotoView {
  /** Degrees to the right of the game's camera, as the picture turns. */
  turn: number;
  /** Degrees below the horizon the camera looks. */
  tilt: number;
  /** 1: as large as the game draws it. */
  zoom: number;
  /** Tiles the camera has moved to the right and away from the player. */
  right: number;
  away: number;
}

/**
 * How far each goes: `turn` degrees either way, and down to `tilt`. Past `turn` a house shows that it has no back wall; a
 * room and a cave show the outside of their nearest wall and the floors beside them sooner. The picture shows no more
 * without land than the game's own does there, and at most the share `empty`: a room stands in the dark, and outside a
 * few cracks between chunks show in the game too. The camera moves `move` tiles, over the zoom, so the player stays in the picture.
 */
export const PHOTO_LIMITS = {
  outside: { turn: 45, tilt: 25, empty: 0.004 },
  inside: { turn: 30, tilt: 40, empty: 1 },
  highest: 80,
  zoom: [0.75, 3],
  move: 6,
} as const;

/** The lens the picture is taken with. */
export interface Lens {
  perspective: boolean;
  /** From the camera to the point it looks at, world units. */
  distance: number;
  /** Half the picture's height at that point over the distance, at zoom 1, and its width over its height. */
  tan: number;
  aspect: number;
  /** How far the camera sees. */
  far: number;
}

type Vec = readonly [number, number, number];

/** What a point of the picture looks along: `from + t * along`, `t` the distance in front of the camera. World units from where the game's camera looks. */
export interface Ray {
  from: Vec;
  along: Vec;
}

/** The ray through a point of the picture (-1..1 to the right and up). */
export function rayThrough(view: PhotoView, lens: Lens, x: number, y: number): Ray {
  const [sinT, cosT, sinY, cosY] = [Math.sin(view.tilt * DEG), Math.cos(view.tilt * DEG), Math.sin(view.turn * DEG), Math.cos(view.turn * DEG)];
  const right = [cosY, 0, -sinY] as const;
  const up = [-sinY * sinT, cosT, -cosY * sinT] as const;
  const ahead = [-sinY * cosT, -sinT, -cosY * cosT] as const;
  const across = (x * lens.tan * lens.aspect) / view.zoom;
  const high = (y * lens.tan) / view.zoom;
  const aim = photoAim(view);
  const spread = (axis: 0 | 1 | 2) => right[axis] * across + up[axis] * high;
  const vec = (of: (axis: 0 | 1 | 2) => number): Vec => [of(0), of(1), of(2)];
  const eye = vec((axis) => [aim.x, 0, aim.z][axis]! - ahead[axis] * lens.distance);
  return lens.perspective ? { from: eye, along: vec((axis) => ahead[axis] + spread(axis)) } : { from: vec((axis) => eye[axis] + spread(axis) * lens.distance), along: ahead };
}

/** Where a point of the picture meets the level of the point the game's camera looks at, or null where that is past what the camera sees. */
export function groundAt(view: PhotoView, lens: Lens, x: number, y: number): { x: number; z: number } | null {
  const { from, along } = rayThrough(view, lens, x, y);
  const t = -from[1] / along[1];
  return t > 0 && t <= lens.far ? { x: from[0] + t * along[0], z: from[2] + t * along[2] } : null;
}

/** The point the camera looks at, from where the game's camera looks (world units). */
export function photoAim(view: PhotoView): { x: number; z: number } {
  const [sinY, cosY] = [Math.sin(view.turn * DEG), Math.cos(view.turn * DEG)];
  return { x: (view.right * cosY - view.away * sinY) * TILE, z: (-view.right * sinY - view.away * cosY) * TILE };
}

/**
 * Steps along the picture's longer side: of the grid that is looked at for land, and of its edge, where the land's end
 * comes in. A few points come first: a view that shows the void there needs no closer look.
 */
const FIRST = { grid: 8, edge: 24 };
const CLOSE = { grid: 24, edge: 96 };

/** The points of the picture that are looked at for land, evenly apart whatever its shape, and what each weighs: the grid half, the edge half. */
function pointsOf(aspect: number, { grid, edge }: typeof FIRST): (readonly [number, number, number])[] {
  const inner: [number, number][] = [];
  const outer: [number, number][] = [];
  const steps = (n: number) => [Math.ceil(n * Math.min(1, aspect)), Math.ceil(n * Math.min(1, 1 / aspect))] as const;
  const [columns, rows] = steps(grid);
  for (let j = 1; j < rows; j++) for (let i = 1; i < columns; i++) inner.push([(2 * i) / columns - 1, (2 * j) / rows - 1]);
  const [across, up] = steps(edge);
  for (let i = 0; i <= across; i++) outer.push([(2 * i) / across - 1, -1], [(2 * i) / across - 1, 1]);
  for (let j = 1; j < up; j++) outer.push([-1, (2 * j) / up - 1], [1, (2 * j) / up - 1]);
  return [inner, outer].flatMap((points) => points.map(([x, y]) => [x, y, 0.5 / points.length] as const));
}
/** How far off the first few points' share may be. */
const ROUGHLY = 0.08;
let points = { aspect: 1, first: pointsOf(1, FIRST), close: pointsOf(1, CLOSE) };

/** What the view is checked against. */
export interface PhotoGround {
  lens: Lens;
  /** Whether a point of the picture shows land. */
  land(ray: Ray): boolean;
  /** `PHOTO_LIMITS` for the place. */
  turn: number;
  tilt: number;
}

/** The share of the picture that shows no land, and where that is from its middle. `most`: more than that needs no exact number. */
export function emptyPart(view: PhotoView, { lens, land }: PhotoGround, most = 0): { share: number; x: number; y: number } {
  if (lens.aspect !== points.aspect) points = { aspect: lens.aspect, first: pointsOf(lens.aspect, FIRST), close: pointsOf(lens.aspect, CLOSE) };
  const look = (at: typeof points.first) => {
    const empty = { share: 0, x: 0, y: 0 };
    for (const [x, y, weight] of at) {
      if (land(rayThrough(view, lens, x, y))) continue;
      empty.share += weight;
      empty.x += x * weight;
      empty.y += y * weight;
    }
    return empty;
  };
  const first = look(points.first);
  return first.share > (most && most + ROUGHLY) ? first : look(points.close);
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The view inside the limits, whatever the land. */
export function withinLimits(view: PhotoView, { turn, tilt }: Pick<PhotoGround, 'turn' | 'tilt'>): PhotoView {
  const zoom = clamp(view.zoom, ...PHOTO_LIMITS.zoom);
  const move = PHOTO_LIMITS.move / zoom;
  return { turn: clamp(view.turn, -turn, turn), tilt: clamp(view.tilt, tilt, PHOTO_LIMITS.highest), zoom, right: clamp(view.right, -move, move), away: clamp(view.away, -move, move) };
}

/** The search's steps: a tile aside, so many degrees up, and so many times closer. */
const RISE = 5;
const CLOSER = 1.2;
/** Halvings of the way from the wanted view to the one found: the camera stops at the edge, and does not jump off it. */
const HALVINGS = 7;

/**
 * The view nearest to `wanted` that shows no more than `most` of the picture empty: moved away from the edge, or higher, or
 * closer. Where even the closest shows more, the one with the least.
 */
export function allowedView(wanted: PhotoView, ground: PhotoGround, most = 0): PhotoView {
  const start = withinLimits(wanted, ground);
  let found = search(start, ground, most);
  let from = start;
  for (let i = 0; i < HALVINGS && found !== start; i++) {
    const [a, b] = [from, found];
    const half: PhotoView = { turn: a.turn, tilt: (a.tilt + b.tilt) / 2, zoom: (a.zoom + b.zoom) / 2, right: (a.right + b.right) / 2, away: (a.away + b.away) / 2 };
    if (emptyPart(half, ground, most).share <= most) found = half;
    else from = half;
  }
  return found;
}

function search(start: PhotoView, ground: PhotoGround, most: number): PhotoView {
  let best = start;
  let least = Infinity;
  for (let zoom = start.zoom; ; zoom = Math.min(PHOTO_LIMITS.zoom[1], zoom * CLOSER)) {
    for (let tilt = start.tilt; ; tilt = Math.min(PHOTO_LIMITS.highest, tilt + RISE)) {
      let view = zoom === start.zoom && tilt === start.tilt ? start : withinLimits({ ...start, zoom, tilt }, ground);
      let last = Infinity;
      for (;;) {
        const empty = emptyPart(view, ground, most);
        if (empty.share <= most) return view;
        if (empty.share < least) {
          least = empty.share;
          best = view;
        }
        // A step away from the empty side, for as long as that helps.
        const off = Math.hypot(empty.x, empty.y);
        if (empty.share >= last || off < 1e-6) break;
        last = empty.share;
        view = withinLimits({ ...view, right: view.right - empty.x / off, away: view.away - empty.y / off }, ground);
      }
      if (tilt >= PHOTO_LIMITS.highest) break;
    }
    if (zoom >= PHOTO_LIMITS.zoom[1]) return best;
  }
}

/** What the app and the renderer share while photo mode is open. */
export interface PhotoMode {
  /** The view to draw: the app writes what the player asks for, and drawing brings it inside what may be shown. Null: `own`. */
  view: PhotoView | null;
  /** The game's own camera as a view, from the first frame on. */
  own: PhotoView | null;
}

let mode: PhotoMode | null = null;

/** Opens photo mode, or closes it with null (module state, as the enhanced visuals': a load mounts a new renderer). */
export function setPhotoMode(m: PhotoMode | null): void {
  mode = m;
}

export function photoMode(): PhotoMode | null {
  return mode;
}
