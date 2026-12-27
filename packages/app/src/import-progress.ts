/**
 * An import as one bar: how far the whole of it is, and which of five steps a player reads it is at. The importers name
 * their stages and how much of each is done; what a stage weighs was measured.
 */
import type { ImportKind } from './import-kind.ts';
import type { Strings } from './strings/index.ts';

export type ImportStep = keyof Strings['rom']['steps'];

/**
 * A stage: the step it belongs to, and when its reports came, in ms from the start of the import, evenly from none of the
 * stage done to all of it. The device sets the pace, not the shares: a slow phone takes ten times as long for each.
 */
type Stage = readonly [step: ImportStep, ...at: number[]];

const PLANS: Record<ImportKind, Record<string, Stage>> = {
  platinum: {},
  heartgold: {},
  addon: {},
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
