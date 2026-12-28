import { describe, expect, it } from 'vitest';
import { computeLayout, CONTROL_SPACE, controlMetrics, controlsStrip, HUD_BAND, cardCorner, uiScales, watchCorner, type Insets, type Rect } from './layout.ts';
import { DEFAULT_PHONE, dpadDirection, parsePhone, type Direction } from './phone.ts';

describe('phone settings (device data, validated)', () => {
  it('keeps what is valid, field by field, and defaults the rest', () => {
    expect(parsePhone(null)).toEqual(DEFAULT_PHONE);
    expect(parsePhone('not json')).toEqual(DEFAULT_PHONE);
    expect(parsePhone(JSON.stringify({ size: 2, opacity: 60, haptics: false, keepAwake: false }))).toEqual({ size: 2, opacity: 60, haptics: false, keepAwake: false });
    // A bad field is its default; the good ones stay.
    expect(parsePhone(JSON.stringify({ size: 3, opacity: 5, haptics: 'yes', keepAwake: false }))).toEqual({ ...DEFAULT_PHONE, keepAwake: false });
    expect(parsePhone(JSON.stringify({ size: 1.5, opacity: 101 }))).toEqual(DEFAULT_PHONE);
  });
});

describe('the d-pad under a sliding thumb', () => {
  it('is the axis the finger is further along; a touch at the centre holds nothing', () => {
    expect([dpadDirection(0, -40, 48, null), dpadDirection(5, 40, 48, null), dpadDirection(-40, 10, 48, null), dpadDirection(90, -20, 48, null)]).toEqual(['up', 'down', 'left', 'right']);
    expect(dpadDirection(5, -8, 48, null)).toBeNull();
  });

  it('turns once on the way round, and keeps its direction near the centre and about a diagonal', () => {
    const turns = (points: [number, number][]) => {
      const seen: (Direction | null)[] = [];
      let held: Direction | null = null;
      for (const [x, y] of points) if ((held = dpadDirection(x, y, 48, held)) !== seen.at(-1)) seen.push(held);
      return seen;
    };
    const round = Array.from({ length: 121 }, (_, i): [number, number] => [48 * Math.sin((i * Math.PI) / 60), -48 * Math.cos((i * Math.PI) / 60)]);
    expect(turns(round)).toEqual(['up', 'right', 'down', 'left', 'up']);
    // A thumb trembling on the diagonal, and one crossing the centre.
    expect(turns([[30, -36], [36, -33], [33, -36], [36, -32]])).toEqual(['up']);
    expect(turns([[-40, 0], [-10, 3], [0, 4], [10, 0], [40, 0]])).toEqual(['left', 'right']);
  });
});

describe('control sizes', () => {
  it('M is the base size; the gaps around a pill keep the drawn spacing at every size', () => {
    const m = controlMetrics(1);
    expect(m).toMatchObject({ key: 48, face: 46, pillW: 72, pillH: 44, dpad: { width: 144, height: 144 }, buttons: { width: 138, height: 138 } });
    for (const scale of [0.8, 1, 1.25]) {
      const c = controlMetrics(scale);
      expect(c.pillGap + c.pillInsetY).toBe(CONTROL_SPACE);
      expect(c.pillSpace + 2 * c.pillInsetX).toBe(CONTROL_SPACE);
    }
  });

  it('the portrait strip and the landscape boxes take the size', () => {
    for (const scale of [0.8, 1, 1.25]) {
      const c = controlMetrics(scale);
      const p = computeLayout(390, 844, { controls: true, controlScale: scale });
      expect(p.main.height).toBe(844 - controlsStrip(c));
      expect(p.controls!.metrics).toEqual(c);
      const l = computeLayout(844, 390, { controls: true, controlScale: scale });
      expect(l.controls!.dpad).toMatchObject(c.dpad);
      expect(l.controls!.buttons).toMatchObject(c.buttons);
    }
  });

  it('size L shrinks to what fits a 320-px phone in portrait, and keeps 44-px targets', () => {
    const l = computeLayout(320, 568, { controls: true, controlScale: 1.25 });
    expect(l.controls!.metrics.scale).toBe(1);
    expect(computeLayout(430, 932, { controls: true, controlScale: 1.25 }).controls!.metrics.scale).toBe(1.25);
  });
});

describe('controls on a tablet', () => {
  const at = (w: number, h: number, controlScale = 1) => computeLayout(w, h, { controls: true, dpr: 2, controlScale });

  it('are 1.4 times as large upright, for about the same strip', () => {
    const l = at(820, 1180);
    expect(l.controls!.metrics).toEqual(controlMetrics(1.4));
    expect(l.controls!.metrics).toMatchObject({ key: 67, face: 64 });
    expect(l.main.height).toBe(1180 - 233); // 212 px on a phone
    expect(at(820, 1180, 1.25).controls!.metrics.scale).toBe(1.75);
    // Size L on the narrowest iPad: what leaves room for Select and Start in the row.
    const mini = at(744, 1133, 1.25).controls!;
    expect(mini.metrics.scale).toBeGreaterThan(1.4);
    expect(mini.start.x + mini.start.width).toBeLessThan(mini.buttons.x);
  });

  it('on its side grow only as far as the menus between them keep their size', () => {
    for (const [w, h, scale] of [[1180, 820, 1.2], [1366, 1024, 1.4], [1080, 810, 1.4], [1133, 744, 1.05]] as const) {
      const l = at(w, h);
      expect(l.controls!.metrics.scale, `${w}×${h}`).toBe(scale);
      const phoneSized = uiScales(w - 2 * 160, h, 2, false);
      expect(l.ui, `${w}×${h}`).toEqual(phoneSized);
    }
  });

  it('phones keep their sizes and their room for the game', () => {
    for (const [w, h] of [[375, 667], [390, 844], [430, 932]] as const) expect(at(w, h).main.height).toBe(h - 212);
    for (const [w, h] of [[844, 390], [932, 430]] as const) expect(at(w, h).room).toMatchObject({ left: 160, right: 160 });
  });
});

describe('a phone held sideways', () => {
  const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const notched = (side: number): Insets => ({ top: 0, right: side, bottom: 21, left: side });
  const at = (w: number, h: number, dpr: number, insets = NONE, controlScale = 1) => computeLayout(w, h, { controls: true, dpr, insets, controlScale });

  it('its control columns give way where the DS screens between them grow a step for it, never under a finger', () => {
    for (const [w, h, dpr, insets, before, unit] of [
      [667, 375, 2, NONE, 1, 1.5],
      [812, 375, 3, notched(44), 4 / 3, 5 / 3],
      [932, 430, 3, notched(59), 5 / 3, 2],
    ] as const) {
      const l = at(w, h, dpr, insets);
      const column = insets.left + 160;
      expect(uiScales(w - 2 * column, h - insets.bottom, dpr, false).unit, `${w}×${h}`).toBeCloseTo(before);
      expect(l.ui.unit, `${w}×${h}`).toBeCloseTo(unit);
      expect(Math.min(l.controls!.metrics.key, l.controls!.metrics.face)).toBeGreaterThanOrEqual(44);
      expect(l.controls!.dpad.x + l.controls!.dpad.width).toBeLessThanOrEqual(l.room.left);
    }
    // Nothing to win: size M as it is. L is the player's choice and is kept.
    expect(at(844, 390, 3).controls!.metrics).toEqual(controlMetrics(1));
    expect(at(667, 375, 2, NONE, 1.25).controls!.metrics).toEqual(controlMetrics(1.25));
  });

  it('the open Pokétch stands in the top right corner, over X by no more than its frame, or keeps its place', () => {
    for (const [w, h, dpr, insets] of [[667, 375, 2, NONE], [844, 390, 3, NONE], [844, 390, 3, notched(47)], [812, 375, 3, notched(44)]] as const) {
      const l = at(w, h, dpr, insets);
      const { top, right } = watchCorner(l, 192)!;
      expect(right).toBeGreaterThanOrEqual(Math.max(8, insets.right));
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top + 192 - l.controls!.buttons.y).toBeLessThanOrEqual(192 * 0.15);
      // Right of the player, who stands at the centre.
      expect(w - right! - 256).toBeGreaterThan(w / 2 + 24);
    }
    expect(watchCorner(at(844, 390, 3, notched(47), 1.25), 192)).toBeNull();
    expect(watchCorner(at(390, 844, 3), 192)).toBeNull();
    expect(watchCorner(computeLayout(1280, 720, { controls: false }), 384)).toBeNull();
  });

  it("the Underground's map stands at the right, clear of the HUD's buttons and X, and at the left without side controls", () => {
    for (const [w, h, dpr, insets] of [[844, 390, 3, NONE], [844, 390, 3, notched(47)], [1180, 820, 2, NONE]] as const) {
      const l = at(w, h, dpr, insets);
      const { right, height } = cardCorner(l)!;
      // Five buttons at most (camera, fast-forward, full screen, the watch, the menu), 52 px each.
      expect(w - right! - 256).toBeGreaterThan(l.safe.x + 5 * 52);
      // The ticker's 48 rows and the map over it, at two device px a DS px at least.
      expect(height).toBeGreaterThan(48 + 144 * 2 / dpr);
    }
    // Under a status bar it was half hidden.
    expect(cardCorner(at(390, 844, 3, { top: 47, right: 0, bottom: 34, left: 0 }))).toMatchObject({ top: 51, right: null });
    expect(cardCorner(computeLayout(1280, 800, { controls: false }))).toMatchObject({ top: 4, right: null });
  });
});

describe('the controls composition', () => {
  const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const notch: Insets = { top: 47, right: 0, bottom: 34, left: 0 };
  const sideNotch: Insets = { top: 0, right: 47, bottom: 21, left: 47 };
  const cases: [number, number, Insets][] = [
    [320, 568, { top: 20, right: 0, bottom: 0, left: 0 }],
    [375, 667, { top: 20, right: 0, bottom: 0, left: 0 }],
    [375, 812, notch],
    [390, 844, notch],
    [430, 932, notch],
    [820, 1180, { top: 24, right: 0, bottom: 20, left: 0 }],
    [568, 320, { top: 0, right: 0, bottom: 0, left: 0 }],
    [844, 390, sideNotch],
    [932, 430, sideNotch],
    [1180, 820, { top: 24, right: 0, bottom: 20, left: 0 }],
  ];
  for (const [w, h, insets] of cases) {
    for (const scale of [0.8, 1, 1.25]) {
      it(`${w}×${h} at ${scale}: mirrored, Select and Start centred, equal drawn margins, nothing overlaps, whole pixels`, () => {
        const l = computeLayout(w, h, { controls: true, insets, controlScale: scale });
        const c = l.controls!;
        const m = c.metrics;
        const rects = [c.dpad, c.buttons, c.select, c.start];
        for (const r of rects) for (const v of [r.x, r.y, r.width, r.height]) expect(Number.isInteger(v)).toBe(true);
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i]!, rects[j]!)).toBe(false);
        // Inside the safe area.
        for (const r of rects) {
          expect(r.x).toBeGreaterThanOrEqual(insets.left);
          expect(r.x + r.width).toBeLessThanOrEqual(w - insets.right);
          expect(r.y + r.height).toBeLessThanOrEqual(h - insets.bottom);
        }
        const centre = (r: Rect) => r.x + r.width / 2;
        const middle = (r: Rect) => r.y + r.height / 2;
        const line = l.mode === 'portrait' ? insets.left + (w - insets.left - insets.right) / 2 : w / 2;
        // The d-pad and the diamond mirror each other about the centre line, their centres level; so do the pills.
        expect(Math.abs(centre(c.dpad) + centre(c.buttons) - 2 * line)).toBeLessThanOrEqual(1);
        expect(Math.abs(centre(c.select) + centre(c.start) - 2 * line)).toBeLessThanOrEqual(1);
        expect(Math.abs(middle(c.dpad) - middle(c.buttons))).toBeLessThanOrEqual(1);
        expect(c.select.y).toBe(c.start.y);
        const drawnBottom = c.select.y + c.select.height - m.pillInsetY;
        if (l.mode === 'portrait') {
          // Equal drawn margins above (from the field view's bottom) and below (to the bottom inset).
          const above = Math.min(c.dpad.y, c.buttons.y) - l.main.height;
          const tablet = w >= 700;
          const below = h - insets.bottom - (tablet ? Math.max(c.dpad.y + c.dpad.height, c.buttons.y + c.buttons.height) : drawnBottom);
          expect(above).toBe(CONTROL_SPACE);
          expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
          if (tablet) {
            // The pills stand in the row, level with it, between the d-pad and the diamond.
            expect(Math.abs(middle(c.select) - middle(c.dpad))).toBeLessThanOrEqual(1);
            expect(c.select.x).toBeGreaterThan(c.dpad.x + c.dpad.width);
            expect(c.start.x + c.start.width).toBeLessThan(c.buttons.x);
          } else {
            // The pills sit centred under the row, the drawn gap the same as the margins.
            expect(c.select.y + m.pillInsetY - (c.dpad.y + c.dpad.height)).toBe(CONTROL_SPACE);
          }
          expect(c.dpad.x - insets.left).toBeGreaterThanOrEqual(8);
          expect(c.buttons.x - (c.dpad.x + c.dpad.width)).toBeGreaterThanOrEqual(16);
        } else {
          // Select under the d-pad, Start under the diamond, the drawn bottom CONTROL_SPACE above the inset.
          expect(Math.abs(centre(c.select) - centre(c.dpad))).toBeLessThanOrEqual(1);
          expect(Math.abs(centre(c.start) - centre(c.buttons))).toBeLessThanOrEqual(1);
          expect(h - insets.bottom - drawnBottom).toBe(CONTROL_SPACE);
          expect(c.dpad.y).toBeGreaterThanOrEqual(insets.top);
        }
        // Hit areas: at least 44 px at sizes M and L (S may go under, by choice).
        if (scale >= 1) for (const r of rects.slice(2)) expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44);
        if (scale >= 1) expect(Math.min(m.key, m.face)).toBeGreaterThanOrEqual(44);
      });
    }
  }
});

describe('the room keeps clear of the safe areas', () => {
  it('portrait: the HUD row sits under the top inset; no controls strip: the bottom inset too', () => {
    expect(computeLayout(390, 844, { controls: false }).room).toEqual({ top: HUD_BAND, right: 0, bottom: 0, left: 0 });
    expect(computeLayout(390, 844, { controls: false, insets: { top: 47, right: 0, bottom: 34, left: 0 } }).room).toEqual({ top: 47 + HUD_BAND - 8, right: 0, bottom: 34, left: 0 });
    // With the strip, the strip holds the bottom inset.
    expect(computeLayout(390, 844, { controls: true, insets: { top: 47, right: 0, bottom: 34, left: 0 } }).room.bottom).toBe(0);
  });

  it('landscape: both sides take the larger inset (or the control columns), the bottom inset is kept', () => {
    const noControls = computeLayout(844, 390, { controls: false, insets: { top: 0, right: 47, bottom: 21, left: 30 } }).room;
    expect(noControls).toEqual({ top: 0, right: 47, bottom: 21, left: 47 });
    const withControls = computeLayout(844, 390, { controls: true, insets: { top: 0, right: 47, bottom: 21, left: 47 } });
    expect(withControls.room.left).toBe(withControls.room.right);
    expect(withControls.room.left).toBeGreaterThanOrEqual(47 + 160);
  });
});

describe('the safe rect', () => {
  it('is the view clear of the insets; the controls strip already holds the bottom one', () => {
    expect(computeLayout(390, 844, { controls: false }).safe).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    expect(computeLayout(844, 390, { controls: false, insets: { top: 0, right: 47, bottom: 21, left: 47 } }).safe).toEqual({ x: 47, y: 0, width: 750, height: 369 });
    const withStrip = computeLayout(390, 844, { controls: true, insets: { top: 47, right: 0, bottom: 34, left: 0 } });
    expect(withStrip.safe).toEqual({ x: 0, y: 47, width: 390, height: withStrip.main.height - 47 });
  });
});
