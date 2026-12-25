import { afterEach, describe, expect, it } from 'vitest';
import { blamedMod, modsLine, setKnownMods, startWithoutMods } from './mods-on.ts';
import { scrubText } from './telemetry/scrub.ts';

const mod = (id: string, name: string, o: { bundled?: boolean; on?: boolean } = {}) => ({ id, name, bundled: o.bundled ?? false, on: o.on ?? true });
afterEach(() => setKnownMods([], undefined));

describe('the mods that are on, for a game that does not start or stops', () => {
  it('names the one an error names, or that one of them may be the cause', () => {
    setKnownMods([mod('old-lantern', 'Old lantern'), mod('lantern', 'Lantern folk'), mod('off-mod', 'Off', { on: false })], 'demo');
    const error = new Error('drawing the field', { cause: new Error('script old-lantern:GATE[3] set_flag: no such flag') });
    expect(blamedMod(error)!.id).toBe('old-lantern');
    expect(modsLine(error)).toBe('The error came from the mod Old lantern. Mods on: Old lantern and Lantern folk.');
    expect(modsLine(new Error('x is undefined'))).toBe('Mods are on: Old lantern and Lantern folk. One of them may be the cause.');
    expect(blamedMod(new Error('off-mod:FLAG'))).toBeNull();
  });

  it('offers to start without them only when some are on and this game remembers them', () => {
    setKnownMods([mod('a', 'A', { on: false })], 'demo');
    expect([startWithoutMods(), modsLine(new Error('x'))]).toEqual([null, '']);
    // Dev packs: the page's address names the mods.
    setKnownMods([mod('a', 'A')], undefined);
    expect(startWithoutMods()).toBeNull();
    setKnownMods([mod('a', 'A')], null);
    expect(startWithoutMods()).toBeTypeOf('function');
  });

  it("a report names OpenSinnoh's own mods only", () => {
    setKnownMods([mod('johto', 'Johto', { bundled: true }), mod('folk', 'Lantern folk'), mod('folk-two', 'Zwei (2)', { on: false })], null);
    expect(scrubText('script johto:NEW_BARK[3] warp: no zone folk:SECRET_CAVE')).toBe('script johto:NEW_BARK[3] warp: no zone [mod]');
    expect(scrubText('installed mod folk has no file gfx.png; folk/gfx/a.png; folk-two@1.2.0; Lantern folk and Zwei (2)')).toBe('installed mod [mod] has no file gfx.png; [mod]; [mod]; [mod] and [mod]');
    expect(scrubText('folklore and my-folk stay')).toBe('folklore and my-folk stay');
  });
});
