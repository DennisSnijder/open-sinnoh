/**
 * Every US-pinned ROM region the importer reads, as relocate-scan.ts `Pin`s, keyed `<set>.<table>` (the keys of the
 * importer's layouts, packages/importer/src/layout.ts). A new pinned table set belongs here too, so `pnpm relocate`
 * finds it in the other builds.
 */
import { ANIM_TABLES } from '../packages/importer/src/battle/anim.ts';
import { PLATINUM_TABLES } from '../packages/importer/src/platinum.ts';
import { UI2D_TABLES } from '../packages/importer/src/ui2d/index.ts';
import type { Pin } from './relocate-scan.ts';

export const PINS: Pin[] = [
  ...Object.entries(PLATINUM_TABLES).map(([k, t]): Pin => ({ key: `platinum.${k}`, where: t.where, offset: t.offset, length: t.count * t.size, size: t.size, sha1: t.sha1 })),
  ...Object.entries(ANIM_TABLES).map(([k, t]): Pin => ({ key: `anim.${k}`, where: t.overlay, offset: t.offset, length: t.size, size: t.size, sha1: t.sha1 })),
  ...Object.entries(UI2D_TABLES).map(([k, t]): Pin => ({ key: `ui2d.${k}`, where: t.where, offset: t.offset, length: t.size, size: t.size, sha1: t.sha1 })),
];

/**
 * Pins the scan can't prove, placed by hand per build (`<gameCode>-rev<n>`): the offset, a row count where the
 * build's table is longer or shorter, and why. The layout takes the build's own SHA-1 there; the importer's readers
 * check the contents. A manual entry for a pin the scan finds elsewhere is an error (it would hide a change).
 */
export interface ManualPin {
  offset: number;
  count?: number;
  why: string;
}

/** What every localized European build has of its own, at the same places: the same 224 staff rows and pool rows in all four. */
const LOCALIZED: Record<string, ManualPin> = {
  'platinum.credits': { offset: 0x3f64, count: 224, why: 'The localized builds’ staff rows: 224 (US 237), messages 0–223 in order; creditsRows after it moved −0x50.' },
  'platinum.factoryLevel50Pools': { offset: 0x125ac, why: 'Other set ranges than US (no pointers); its ov104 neighbours are unmoved.' },
  'platinum.factoryOpenOpponentPools': { offset: 0x125fc, why: 'Other set ranges than US (no pointers); its ov104 neighbours are unmoved.' },
};

export const MANUAL: Record<string, Record<string, ManualPin>> = {
  'CPUD-rev0': {
    ...LOCALIZED,
    'platinum.weatherTasks': { offset: 0x31018, why: 'ov5 function pointers (code moves unlike data). Shift +0x20 (not the +0x1c before it): each 28-byte row has its task function at +24 there. formats/weather.ts matches the tasks by rank.' },
    'platinum.contestEffectClasses': { offset: 0x189bc, why: 'ov17 handler pointers (not read); at the ov17 shift +0x4, after contestActingMessages.' },
    'ui2d.healthboxParts': { offset: 0x34588, why: 'German status icons; the ov16 shift +0x1c (the tiles line up at +0x1c, not +0x20).' },
  },
  'CPUF-rev0': {
    ...LOCALIZED,
    'ui2d.healthboxParts': { offset: 0x34674, why: 'French level mark, status icons and labels; 54 of the 78 tiles are the US ones at the ov16 shift +0x108 (typeChart’s), at most 4 at any other.' },
  },
  'CPUS-rev0': {
    ...LOCALIZED,
    'ui2d.healthboxParts': { offset: 0x34674, why: 'Spanish level mark, status icons and labels; 49 of the 78 tiles are the US ones at the ov16 shift +0x108 (typeChart’s), at most 4 at any other.' },
  },
  'CPUI-rev0': {
    ...LOCALIZED,
    'ui2d.healthboxParts': { offset: 0x34588, why: 'Italian level mark, status icons and labels; 51 of the 78 tiles are the US ones at the ov16 shift +0x1c (typeChart’s), at most 4 at any other.' },
  },
  // The Asian games number their text banks otherwise (packages/nds/src/text-banks.ts), so the tables that name one are not the US bytes.
  'CPUJ-rev0': {
    'platinum.keyboardRows': { offset: 0x100048, count: 20, why: 'The Japanese keyboard has a page more (US 3): hiragana, katakana, Latin letters, symbols.' },
    'platinum.zoneHeaders': { offset: 0xe56f0, why: 'The 593 US headers, but for the text bank, which is the US one by the Japanese build’s bank map in every row.' },
    'platinum.credits': { offset: 0x3f68, count: 184, why: 'The Japanese staff rows: 184 (US 237), messages 0–183 in order; the next pinned table follows.' },
    'platinum.frontierScenes': { offset: 0x11580, why: 'The 17 US scenes, but for their function pointers and the text bank, which is the US one by the bank map in every row.' },
    'platinum.hallClassesByCell': { offset: 0x12570, why: 'One cell of the 18 has other trainer classes than US (row 10); its ov104 neighbours are at the same shift.' },
    'ui2d.healthboxParts': { offset: 0x34560, why: 'Japanese level mark, status icons and labels; 63 of the 78 tiles are the US ones at the shift −0xc, at most 6 at any other.' },
  },
  'CPUK-rev0': {
    'platinum.zoneHeaders': { offset: 0xe6aa4, why: 'The 593 US headers, but for the text bank, which is the US one by the Korean build’s bank map in every row.' },
    'platinum.credits': { offset: 0x3f68, count: 209, why: 'The Korean staff rows: 209 (US 237), messages 0–208 in order; the next pinned table follows.' },
    'platinum.frontierScenes': { offset: 0x116ac, why: 'The 17 US scenes, but for their function pointers and the text bank, which is the US one by the bank map in every row.' },
    'platinum.factoryLevel50Pools': { offset: 0x125a4, why: 'The set ranges of the localized European builds.' },
    'platinum.factoryOpenOpponentPools': { offset: 0x125f4, why: 'The set ranges of the localized European builds.' },
    'ui2d.healthboxParts': { offset: 0x34584, why: 'Korean level mark, status icons and labels; 63 of the 78 tiles are the US ones at the shift +0x18, at most 6 at any other.' },
  },
};
