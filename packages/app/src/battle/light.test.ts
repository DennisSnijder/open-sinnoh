import { describe, expect, it } from 'vitest';
import type { Weather, Zone } from '@opensinnoh/contracts';
import { battleLight, lightGround, lightPicture, shade, type BattlePlace } from './light.ts';

const light = (o: Partial<BattlePlace> & { mapType?: Zone['mapType'] } = {}) =>
  battleLight({ zone: { mapType: o.mapType ?? 'route', battleBackground: o.background ?? undefined } as Zone, place: 'open', weather: {} as Weather, hour: 12, background: 'platinum:BACKGROUND_PLAIN', ...o });
const warmth = ([r, , b]: readonly [number, number, number]) => r / b;

describe("Cinematic's light on battles", () => {
  it('goes by the hour under the sky: a low sun is warm and from its side, the night is blue and dark', () => {
    const [day, dusk, dawn, night] = [light(), light({ hour: 18 }), light({ hour: 6.2 }), light({ hour: 23 })];
    expect(warmth(dusk.picture.rim)).toBeGreaterThan(warmth(day.picture.rim));
    expect(warmth(night.picture.rim)).toBeLessThan(1);
    // Over the field too the morning sun comes from the right, the evening's from the left.
    for (const [l, side] of [[dawn, 1], [dusk, -1]] as const) {
      expect(Math.sign(l.pool.x - 128)).toBe(side);
      expect(l.picture.from).toBe(side);
    }
    expect(night.pool.dark[1]).toBeLessThan(day.pool.dark[1]);
  });

  it('a cave is darkest, and a room has one light at every hour', () => {
    const cave = light({ place: 'cave', mapType: 'cave', background: 'platinum:BACKGROUND_CAVE_1' });
    expect(cave.pool.dark[0]).toBeLessThan(light({ hour: 23 }).pool.dark[0]);
    expect(light({ place: 'indoors', hour: 23 })).toEqual(light({ place: 'indoors', hour: 12 }));
    // The Old Chateau is typed a cave, and is none.
    expect(light({ place: 'cave', mapType: 'cave', background: 'platinum:BACKGROUND_INDOORS_3' })).not.toEqual(cave);
  });

  it('rain greys the scene and takes the sun off the edges', () => {
    const rain = light({ weather: { particles: { kind: 'rain' } } as Weather });
    expect(rain.ground.saturation).toBeLessThan(light().ground.saturation);
    expect(rain.picture.amount).toBeLessThan(light().picture.amount / 2);
  });

  it('falling ash and sand are warm, not a rain cloud', () => {
    const [ash, sand, rain] = ['ash', 'sand', 'rain'].map((kind) => light({ weather: { particles: { kind }, layer: { follow: {} }, fog: {} } as unknown as Weather }));
    for (const l of [ash!, sand!]) expect(warmth(l.ground.gain)).toBeGreaterThan(warmth(light().ground.gain));
    expect(warmth(rain!.ground.gain)).toBeLessThan(warmth(light().ground.gain));
    expect(warmth(ash!.picture.rim)).toBeGreaterThan(warmth(sand!.picture.rim));
  });

  it("fog greys the scene, the fog of the DS's clearest skies does not", () => {
    expect(light({ weather: { fog: {}, layer: { under: true }, fair: true } as unknown as Weather })).toEqual(light());
    expect(light({ weather: { fog: {} } as unknown as Weather }).picture.amount).toBeLessThan(light().picture.amount / 2);
  });

  it('never adds to the bright greens and whites of the day', () => {
    const px = new Uint8ClampedArray([90, 255, 70, 255, 255, 255, 255, 255]);
    lightGround(px, light());
    expect(px[1]).toBeLessThan(255);
    expect(px[0]! / px[1]!).toBeGreaterThan(90 / 255);
    expect(Math.max(px[4]!, px[5]!, px[6]!)).toBeLessThanOrEqual(255);
  });

  it('lights the edge of a picture that faces it, and leaves what is clear clear', () => {
    // A 10 × 10 square of one colour in a clear 14 × 14 picture.
    const w = 14;
    const px = new Uint8ClampedArray(w * w * 4);
    for (let y = 2; y < 12; y++) for (let x = 2; x < 12; x++) px.set([40, 80, 160, 255], (y * w + x) * 4);
    lightPicture(px, w, light({ hour: 6.5 }));
    const red = (x: number, y: number) => px[(y * w + x) * 4]!;
    expect(red(10, 6)).toBeGreaterThan(red(6, 7));
    expect(red(2, 7)).toBeLessThan(red(6, 7));
    expect(px.filter((_, i) => i % 4 === 3 && _ > 0)).toHaveLength(100);
    expect(red(0, 0)).toBe(0);
  });

  it('shades the backdrop from white at the light down to its dark', () => {
    const l = light({ hour: 23 });
    const px = new Uint8ClampedArray(256 * 192 * 4);
    shade(px, 256, 0, 0, l);
    const at = (x: number, y: number) => px[(y * 256 + x) * 4]!;
    expect(at(l.pool.x, l.pool.y)).toBe(255);
    expect(at(0, 191)).toBeLessThan(at(60, 120));
    expect(at(0, 191)).toBeGreaterThanOrEqual(Math.floor(255 * l.pool.dark[0]));
  });
});
