/**
 * An import as one bar: how far the whole of it is, and which of five steps a player reads it is at. The importers name
 * their stages and how much of each is done; what a stage weighs was measured.
 */
import type { ImportKind } from './import-kind.ts';
import type { Strings } from './strings/index.ts';

export type ImportStep = keyof Strings['rom']['steps'];

/**
 * A stage: the step it belongs to, and when its reports came, in ms from the start of the import, evenly from none of the
 * stage done to all of it. Measured in Chromium on a desktop; in WebKit no report's place was more than 2 % of the bar away.
 */
type Stage = readonly [step: ImportStep, ...at: number[]];

export const PLANS: Record<ImportKind, Record<string, Stage>> = {
  platinum: {
    verify: ['check', 280, 280],
    text: ['data', 300, 400],
    sound: ['data', 420, 780],
    zones: ['data', 810, 810],
    maps: ['data', 830, 850],
    data: ['data', 860, 940],
    scripts: ['world', 940, 990],
    assets: ['world', 990, 2240, 2810, 3370, 3690, 3770],
    pictures: ['pictures', 3770, 4130, 4260, 4840, 5580, 6360, 7180, 7740, 7780, 8090, 10030, 11050, 11680, 11930],
    save: ['save', 11930, 12700],
  },
  heartgold: {
    verify: ['check', 290, 310],
    text: ['data', 310, 470],
    data: ['data', 470, 3980],
    sound: ['data', 4000, 4260],
    sprites: ['world', 4720, 4720],
    scripts: ['world', 4720, 4780],
    zones: ['world', 4790, 4790],
    maps: ['world', 4820, 4840],
    models: ['world', 4840, 6940, 7810],
    save: ['save', 7940, 8790],
  },
  addon: {
    verify: ['check', 280, 280],
    followers: ['pictures', 300, 1330],
    text: ['data', 1370, 1480],
    data: ['data', 1500, 1590],
    sound: ['data', 1610, 1850],
    sprites: ['world', 2450, 2450],
    scripts: ['world', 2460, 2510],
    zones: ['world', 2520, 2520],
    maps: ['world', 2560, 2580],
    models: ['world', 2580, 3840, 4560],
    save: ['save', 4570, 5150],
  },
};

/** The plan's end: 1 on the bar. */
const length = (plan: Record<string, Stage>): number => Math.max(...Object.values(plan).flatMap(([, ...at]) => at));

/** For one import: takes the importer's reports as they come. The bar never goes back. */
export function importProgress(kind: ImportKind): (stage: string, share: number) => { step: ImportStep; value: number } {
  const plan = PLANS[kind];
  const total = length(plan);
  let value = 0;
  let step: ImportStep = 'check';
  return (stage, share) => {
    const entry = plan[stage];
    if (!entry) throw new Error(`import progress: no stage ${stage} in the ${kind} import`);
    const [name, ...at] = entry;
    const place = share * (at.length - 1);
    const from = Math.floor(place);
    const now = at[from]! + (at[Math.min(from + 1, at.length - 1)]! - at[from]!) * (place - from);
    if (now / total >= value) {
      value = now / total;
      step = name;
    }
    return { step, value };
  };
}
