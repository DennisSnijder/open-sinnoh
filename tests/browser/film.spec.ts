/** `pnpm film` (tools/film/) on the fixture pack: the room's door, filmed twice, gives the same frames. */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { Camera, subjectOf } from '../../tools/film/camera.ts';
import { fold, oddFrames } from '../../tools/film/frames.ts';
import { openServer } from '../../tools/film/server.ts';
import { drawSheet, smallPictures } from '../../tools/film/sheet.ts';

const REPLAY = 'packs/fixture/replays/film-door.replay';

// The film sets its own views, and its browser is Chromium.
test.skip(({ isMobile, browserName }) => isMobile || browserName !== 'chromium', 'films once, in Chromium');

// The dev server the tool starts for itself, not the browser tests' build.
let server: Awaited<ReturnType<typeof openServer>>;
test.beforeAll(async () => {
  const subject = subjectOf(REPLAY);
  server = await openServer('packs' in subject ? [...subject.packs.dirs.values()] : []);
});
test.afterAll(() => server?.close());

test('a door films the same twice, on every tick, and its sheet is drawn', async ({ browser }, info) => {
  test.setTimeout(180_000);
  const camera = new Camera(browser, server.url, subjectOf(REPLAY), { look: 'ds', angled: false, menus: 'original' });
  const recording = await camera.record(REPLAY, { shot: false });
  const [first, last] = recording.marks.map((m) => m.tick) as [number, number];
  const one = await camera.film('phone', recording, false, info.outputPath('one'));
  const two = await camera.film('phone', recording, false, info.outputPath('two'));

  expect(one.pageErrors).toEqual([]);
  expect(one.consoleErrors).toEqual([]);
  expect(one.frames.map((f) => f.tick)).toEqual(Array.from({ length: last - first + 1 }, (_, i) => first + i));
  expect(two.frames).toEqual(one.frames);
  expect(readdirSync(info.outputPath('one', 'frames'))).toHaveLength(one.frames.length);

  // The way through the door is one black tick, found beside the on-screen controls.
  const runs = fold(one.frames, (f) => f.hash);
  const files = runs.map((r) => join(info.outputPath('one', 'frames'), r.frame.file));
  expect(runs.length).toBeGreaterThan(20);
  expect(oddFrames(runs, await smallPictures(browser, files, 390, one.controls)).map((o) => o.why)).toEqual(['fully black']);

  const sheet = info.outputPath('sheet.png');
  await drawSheet(browser, 'door', files.map((file, i) => ({ label: `tick ${runs[i]!.frame.tick}`, pictures: [file] })), { width: 390, height: 844 }, sheet);
  expect(existsSync(sheet)).toBe(true);
});
