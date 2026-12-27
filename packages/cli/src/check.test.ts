/** `opensinnoh check` on mistakes a first mod makes, on a copy of the demo mod: what loads, but not as its author meant it. */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { checkPack } from './check.ts';
import { COMMANDS, main } from './index.ts';
import { problemsOf } from './plugin.ts';
import { repeatedKeys } from './repeated-keys.ts';
import { CHECKOUT } from './workspace.ts';

const root = mkdtempSync(join(tmpdir(), 'opensinnoh-check-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let copies = 0;
/** A copy of the demo mod with one of its files edited as text. */
function edited(file: string, edit: (text: string) => string): string {
  const dir = join(root, String(copies++), 'demo-mod');
  cpSync(join(CHECKOUT, 'packs/demo-mod'), dir, { recursive: true });
  const was = readFileSync(join(dir, file), 'utf8');
  const now = edit(was);
  expect(now).not.toBe(was);
  writeFileSync(join(dir, file), now);
  return dir;
}
const found = (dir: string) => checkPack(dir).diagnostics.map((d) => `${d.severity} ${d.location}: ${d.message}`);

describe('check warns of what the game does not do as written', () => {
  it('a text that runs out of the message box: too wide, or a third line', () => {
    const wide = found(edited('data.json', (t) => t.replace('Come back when you are ready.', 'Come back to me here when you are quite ready.')));
    expect(wide).toEqual([expect.stringMatching(/^warning texts demo-mod:Text_KeeperStay: it runs out of the message box \(line is \d+px wide: Come back to me here when you are quite ready\.\)/)]);
    const third = found(edited('data.json', (t) => t.replace('without a companion.', 'without\\na companion.')));
    expect(third).toEqual([expect.stringMatching(/^warning texts demo-mod:Text_KeeperNotYet: it runs out of the message box \(page has 3 lines: /)]);
    // A new box, a scroll and an empty line at the end are fine.
    expect(found(edited('data.json', (t) => t.replace('without a companion.', 'without{scroll}a companion.{clear}Farewell.\\n')))).toEqual([]);
  });

  it('a text that is not shown in the message box may be as long as it likes', () => {
    expect(found(edited('data.json', (t) => t.replace('"texts": [', '"texts": [{ "id": "demo-mod:Text_ItemInfo", "text": "One\\nTwo\\nThree lines, as an item\'s description in the bag has" },')))).toEqual([]);
  });

  it("a person, a way out or a trigger outside the map; not what the game's own map holds", () => {
    expect(found(edited('data.json', (t) => t.replace('"x": 16, "z": 23', '"x": 9999, "z": 23')))).toEqual([
      'warning zones demo-mod:HOLLOW events.objects[0]: object 1 is at 9999, 23, outside the map: demo-mod:MATRIX_HOLLOW has the tiles 0 to 31 across and 0 to 31 down',
    ]);
    expect(found(edited('data.json', (t) => t.replace('"x": 15, "z": 27', '"x": 15, "z": 32')))).toEqual([expect.stringContaining('events.coords[0]: it is at 15, 32, outside the map')]);
    // Patched into a map of the game: only the mod's object is named.
    expect(found(edited('patches.json', (t) => t.replace('"x": 20, "z": 24', '"x": -1, "z": 24')))).toEqual([expect.stringMatching(/^warning zones fixture:TOWN events\.objects\[\d+\]: object 100 is at -1, 24, outside the map/)]);
  });

  it('a pack.json without a base; a game of its own needs none', () => {
    expect(found(edited('pack.json', (t) => t.replace('  "base": "fixture",\n', '')))).toEqual([expect.stringMatching(/^warning pack\.json base: it is missing: .*\("base": "fixture"\)/)]);
    expect(checkPack(join(CHECKOUT, 'packs/fixture')).diagnostics.filter((d) => d.location.startsWith('pack.json'))).toEqual([]);
  });

  it('a list given twice in data.json: beside the errors about what the first one held', () => {
    const list = found(edited('data.json', (t) => t.replace('"flags": [', '"texts": [],\n  "flags": [')));
    expect(list).toContain('warning data.json texts: it is there twice (lines 2 and 9), and only the last one counts: make them one');
    expect(list).toContainEqual(expect.stringContaining('unknown texts demo-mod:Text_KeeperAsk'));
    // Also when the mod does not load at all.
    expect(found(edited('pack.json', (t) => t.replace('"id": "demo-mod",', '"id": "demo-mod",\n  "id": "Not An Id",')))).toEqual([expect.stringMatching(/^error /), 'warning pack.json id: it is there twice (lines 2 and 3), and only the last one counts: make them one']);
  });

  it('finds repeated keys at any depth, in lists and across odd strings', () => {
    expect(repeatedKeys('{"a": [{"b": 1}, {"b": 1, "c": {"b": 2}, "b": 3}], "b": "\\"a\\": {[", "a": "x"}')).toEqual([
      { path: 'a[1].b', lines: [1, 1] },
      { path: 'a', lines: [1, 1] },
    ]);
    expect(repeatedKeys('{\n"a"\n: 1,\n"a": 2,\n"a": 3 }')).toEqual([{ path: 'a', lines: [2, 4, 5] }]);
    expect(repeatedKeys('[[], {}, "x"]')).toEqual([]);
  });
});

describe('the commands', () => {
  const run = async (...argv: string[]) => {
    const out: string[] = [];
    const write = (s: string | Uint8Array) => (out.push(String(s)), true);
    const [o, e] = [vi.spyOn(process.stdout, 'write').mockImplementation(write), vi.spyOn(process.stderr, 'write').mockImplementation(write)];
    try {
      return { code: await main(argv), text: out.join('') };
    } finally {
      o.mockRestore();
      e.mockRestore();
    }
  };

  it("check --no-build runs nothing of the mod; check runs its scripts, as it says", async () => {
    const dir = join(root, 'stranger/demo-mod');
    cpSync(join(CHECKOUT, 'packs/demo-mod'), dir, { recursive: true });
    const mark = join(root, 'ran');
    writeFileSync(join(dir, 'scripts/a.ts'), `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(mark)}, '');\nexport default [];\n`);
    expect((await run('check', dir, '--no-build')).code).toBe(0);
    expect(existsSync(mark)).toBe(false);
    // Nothing is written into its folder either.
    expect(existsSync(join(dir, 'node_modules'))).toBe(false);
    rmSync(join(dir, 'scripts.ir'));
    expect((await run('check', dir, '--no-build')).text).toContain('warning: scripts.ir: it is missing, and --no-build does not make it');
    expect((await run('check', dir)).code).toBe(0);
    expect(existsSync(mark)).toBe(true);
  });

  it('every command has a line in the help and a help of its own', async () => {
    const { code, text } = await run('--help');
    expect(code).toBe(0);
    for (const [name, { does }] of Object.entries(COMMANDS)) {
      expect(text).toMatch(new RegExp(`^  ${name} +${does.replace(/[.*+?()/]/g, '\\$&')}$`, 'm'));
      const own = await run(name, '--help');
      expect(own.code).toBe(0);
      expect(own.text).toMatch(new RegExp(`^usage: opensinnoh ${name} `));
      expect(own.text.includes("on your computer")).toBe(['check', 'build', 'test', 'pack', 'dev'].includes(name));
    }
    expect(await run('chekc')).toMatchObject({ code: 1, text: expect.stringContaining('there is no command chekc') });
    await expect(main(['check'])).rejects.toThrow('usage: opensinnoh check <mod>');
  });
});

describe("what the dev server tells the game about an edit (the notice in place of a reload)", () => {
  it('is empty for a good mod, warnings or not, and names what is not there', () => {
    expect(problemsOf(join(CHECKOUT, 'packs/demo-mod'))).toBe('');
    expect(problemsOf(edited('data.json', (t) => t.replace('Come back when you are ready.', 'Come back to me here when you are quite ready.')))).toBe('');
    expect(problemsOf(edited('scripts.ir', (t) => t.replace('text(demo-mod:Text_KeeperAsk)', 'text(demo-mod:Text_KeeperAks)')))).toMatch(/^label demo-mod:Town_Keeper #\d+ message: unknown texts demo-mod:Text_KeeperAks$/);
    const many = problemsOf(edited('data.json', (t) => t.replace(/"texts": \[[^\]]*\]/, '"texts": []')));
    expect(many.split('; ')).toHaveLength(4);
    expect(many).toMatch(/; and 2 more \(pnpm opensinnoh check lists them\)$/);
  });
});
