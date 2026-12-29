import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readPackFolder, type Id } from '@opensinnoh/core';
import { MENU_TEXT_NAMES } from '../packages/menus/src/strings.ts';
import { demoBuild, DEMO_PACK_DIR, shipped } from './demo-pack.ts';

const temps: string[] = [];
afterEach(() => temps.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('the demo in the build', () => {
  it('ships the pack folder the game reads and its file list, in a folder named by their hash', () => {
    const { root, files } = demoBuild(DEMO_PACK_DIR);
    expect(root).toMatch(/^\/demo\/[0-9a-f]{12}\/$/);
    const list = (JSON.parse(files.get('files.json') as string) as { files: string[] }).files;
    expect(list).toEqual([...files.keys()].filter((p) => p !== 'files.json'));
    // The pack reads from its shipped files as from its folder.
    const pack = readPackFolder((p) => files.get(p)?.toString(), 'demo');
    expect(pack.manifest.base).toBeUndefined();
    expect(Object.keys(pack.registries).length).toBeGreaterThan(10);
    expect(list.some((p) => p.endsWith('.gltf'))).toBe(true);
    expect(list.some((p) => p.endsWith('.png'))).toBe(true);
    // The pack's tests are not shipped.
    expect(list.filter((p) => p.startsWith('replays/'))).toEqual([]);
    // The same files, the same folder.
    expect(demoBuild(DEMO_PACK_DIR).root).toBe(root);
  });

  it('holds the texts every menu asks for: run `pnpm demo` after a new one', () => {
    const texts = readPackFolder((p) => demoBuild(DEMO_PACK_DIR).files.get(p)?.toString(), 'demo').registries.texts!;
    const ids = new Set(texts.map((t) => t.id));
    expect(MENU_TEXT_NAMES.filter((name) => !ids.has(`demo:${name}` as Id))).toEqual([]);
  });

  it('a changed file is a new folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'demo-pack-'));
    temps.push(dir);
    cpSync(DEMO_PACK_DIR, dir, { recursive: true });
    const before = demoBuild(dir).root;
    writeFileSync(join(dir, 'models', 'extra.bin'), 'x');
    expect(demoBuild(dir).root).not.toBe(before);
  });

  it("leaves out the author's files: tests, TypeScript sources, dev.json, dotfiles", () => {
    expect(['pack.json', 'data.json', 'scripts.ir', 'models/a.gltf', 'poketch/tally.js', 'sound/x.bin', 'notes.png'].every(shipped)).toBe(true);
    expect(['files.json', 'dev.json', 'README.md', 'replays/a.replay', 'scripts/a.ts', 'poketch/tally.ts', '.DS_Store', 'models/.hidden'].some(shipped)).toBe(false);
  });

  it('refuses a mod: the demo is a base game', () => {
    expect(() => demoBuild('packs/demo-mod')).toThrow('the demo must be a base pack, but demo-mod is a mod of fixture');
  });
});
