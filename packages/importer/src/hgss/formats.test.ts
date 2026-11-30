/** HeartGold's changed field formats, on bytes our own writers make (no ROM). */
import { describe, expect, it } from 'vitest';
import { readHgssAreaData, readHgssCameras, readHgssLandData, readHgssZoneHeaders, readNewGameFlags, readObjectResources, readSequenceMembers, SOUNDPLATE_MAGIC } from './formats.ts';

const u16 = (v: number) => [v & 0xff, v >> 8];
const u32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24];

describe('map headers', () => {
  it('reads the bitfields low bit first', () => {
    const bits = 1 | (5 << 1) | (4 << 8) | (17 << 12) | (2 << 18) | (6 << 20) | (1 << 25) | (1 << 28) | (1 << 31);
    const bytes = new Uint8Array([255, 25, ...u16(15 | (3 << 4) | (60 << 10)), ...u16(100), ...u16(843), ...u16(616), ...u16(543), ...u16(1066), ...u16(1018), ...u16(58), ...u16(126 | (6 << 8) | (2 << 12)), ...u32(bits)]);
    const [h] = readHgssZoneHeaders(bytes, 1);
    expect(h).toEqual({
      encounters: null,
      area: 25,
      moveModelBank: 15,
      worldMap: { x: 3, y: 60 },
      matrix: 100,
      scripts: 843,
      initScripts: 616,
      textBank: 543,
      music: { day: 1066, night: 1018 },
      events: 58,
      mapSection: 126,
      areaIcon: 6,
      momCallIntro: 2,
      region: 'kanto',
      weather: 5,
      mapType: 4,
      camera: 17,
      follow: 'allow',
      battleBg: 6,
      bike: true,
      running: false,
      escapeRope: false,
      fly: true,
      outgoingCalls: false,
      incomingCalls: false,
      radio: true,
    });
  });

  it('refuses follow mode 3 and a short table', () => {
    const bytes = new Uint8Array(24);
    bytes.set(u32(3 << 18), 20);
    expect(() => readHgssZoneHeaders(bytes, 1)).toThrow(/follow mode 3/);
    expect(() => readHgssZoneHeaders(new Uint8Array(23), 1)).toThrow(/expected 24 bytes/);
  });
});

describe('land data', () => {
  /** A member: the four sizes, the soundplate header, its payload, then the sections (a minimal NSBMD and BDHC). */
  const member = (payload: number[], header = SOUNDPLATE_MAGIC | (payload.length << 16)) => {
    const attrs = new Uint8Array(0x800);
    attrs.set(u16(0x8069), 0);
    const model = [...'BMD0'].map((c) => c.charCodeAt(0));
    const bdhc = [...[...'BDHC'].map((c) => c.charCodeAt(0)), ...new Array(12).fill(0)];
    return new Uint8Array([...u32(0x800), ...u32(0), ...u32(model.length), ...u32(bdhc.length), ...u32(header), ...payload, ...attrs, ...model, ...bdhc]);
  };

  it('reads the sections after an empty soundplate payload', () => {
    const land = readHgssLandData(member([]));
    expect(land.soundplate).toHaveLength(0);
    expect(land.tiles[0]).toBe(0x8069);
    expect(land.props).toEqual([]);
  });

  it('keeps a soundplate payload raw and reads the sections after it', () => {
    const land = readHgssLandData(member([1, 0, 0, 0x80, 8, 0x14, 0x0c, 0x18]));
    expect([...land.soundplate]).toEqual([1, 0, 0, 0x80, 8, 0x14, 0x0c, 0x18]);
    expect(land.tiles[0]).toBe(0x8069);
  });

  it('refuses a payload past the member, and a header without the magic', () => {
    expect(() => readHgssLandData(member([], SOUNDPLATE_MAGIC | (0x4000 << 16)))).toThrow(/past the member/);
    expect(() => readHgssLandData(member([], 0))).toThrow(/soundplate header/);
    const truncated = member([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(() => readHgssLandData(truncated.subarray(0, truncated.length - 1))).toThrow(/do not add up/);
  });
});

describe('area data', () => {
  const area = (kind: number, light: number, anim = 0xffff) => new Uint8Array([...u16(7), ...u16(9), ...u16(anim), kind, light]);

  it('reads an outdoor and a room area, and maps the light kind to its arealight member', () => {
    expect(readHgssAreaData(area(1, 1))).toEqual({ propSet: 7, mapTextureSet: 9, propAnimations: null, outdoor: true, light: 0 });
    expect(readHgssAreaData(area(0, 0, 1))).toEqual({ propSet: 7, mapTextureSet: 9, propAnimations: 1, outdoor: false, light: 1 });
    expect(readHgssAreaData(area(1, 2)).light).toBe(3);
  });

  it('refuses an unknown kind or light kind', () => {
    expect(() => readHgssAreaData(area(2, 0))).toThrow(/building kind 2/);
    expect(() => readHgssAreaData(area(1, 3))).toThrow(/light kind 3/);
    expect(() => readHgssAreaData(new Uint8Array(7))).toThrow(/7 bytes/);
  });
});

describe('overlay 1 tables', () => {
  it('cameras: the 24-byte entry and the target offset after it', () => {
    const fx = (v: number) => u32(Math.round(v * 4096) >>> 0);
    const bytes = new Uint8Array([...fx(41), ...u16(0xdd62), ...u16(0), ...u16(0), 0, 0, 1, 0, ...u16(0x05c1), ...fx(150), ...fx(1008), ...fx(0), ...fx(37), ...fx(-15)]);
    const [c] = readHgssCameras(bytes, 1);
    expect(c).toMatchObject({ distance: 41, projection: 'orthographic', near: 150, far: 1008, offset: [0, 37, -15] });
  });

  it('object resources: sprite, mmodel and the billboard info in the top six bits, until sprite 0xFFFF', () => {
    const bytes = new Uint8Array([...u16(0), ...u16(69), ...u16(0x060 | (7 << 10)), ...u16(0xffff), ...u16(0), ...u16(63 << 10)]);
    expect(readObjectResources(bytes)).toEqual([{ sprite: 0, mmodel: 69, flags: 0x60, billboard: 7 }]);
    expect(() => readObjectResources(bytes.subarray(0, 6))).toThrow(/no 0xFFFF sentinel/);
  });

  it('sequence members until 0xFF', () => {
    expect([...readSequenceMembers(new Uint8Array([...u16(1), ...u16(281), ...u16(0xff), ...u16(0)]))]).toEqual([[1, 281]]);
  });
});

describe('the new game script', () => {
  const script = (body: number[]) => new Uint8Array([...u32(2), ...u16(0xfd13), ...body]);

  it('reads its SetFlags, skips LotoIDSet and ends', () => {
    expect(readNewGameFlags(script([...u16(30), ...u16(0x2a6), ...u16(505), ...u16(30), ...u16(0x12b), ...u16(2)]))).toEqual({ flags: [0x2a6, 0x12b], skipped: ['LotoIDSet (the lottery id)'] });
  });

  it('refuses any other command', () => {
    expect(() => readNewGameFlags(script([...u16(41), ...u16(0x4000), ...u16(1), ...u16(2)]))).toThrow(/command 41/);
  });
});
