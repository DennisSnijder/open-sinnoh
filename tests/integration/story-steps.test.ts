import { expect, it } from 'vitest';
import { STEP_NAMES } from '../../packages/app/src/telemetry/progress.ts';
import { STEPS, STORY } from './story.ts';

it("the story's replays pass the counts' steps one by one, in the counts' order, to the last one of Sinnoh's story", () => {
  const passed = STORY.flatMap((file) => STEPS[file] ?? []);
  expect(Object.keys(STEPS).filter((file) => !STORY.includes(file))).toEqual([]);
  expect(passed).toEqual(STEP_NAMES.slice(0, STEP_NAMES.indexOf('stark_mountain') + 1));
});
