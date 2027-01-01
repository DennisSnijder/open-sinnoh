/** The moving parts of props that the field sets going (`FieldView.doors`). */
import { expect, it } from 'vitest';
import type { DoorView } from '@opensinnoh/contracts';
import { Chunks } from './chunks.ts';

/** A prop on a tile with these clips, each posing into `log`. */
function prop(log: string[], ...uses: DoorView['anim'][]) {
  const clips = Object.fromEntries(uses.map((use) => [use, { ticks: 10, pose: (frame: number) => log.push(`${use} ${frame}`) }]));
  return { tileX: 5, tileZ: 7, clips, playing: null, rest: () => log.push(`${uses[0]} rests`) };
}

function drawn(...props: ReturnType<typeof prop>[]) {
  const chunks = new Chunks({ stats: {} } as never);
  (chunks as unknown as { byCell: Map<number, unknown> }).byCell.set(0, { built: { doors: props } });
  return (...doors: DoorView[]) => chunks.updateDoors(doors, 1);
}

it('an escalator runs its clip backwards where the player arrives', () => {
  const log: string[] = [];
  const draw = drawn(prop(log, 'escalator'));
  for (const tick of [0, 3, 30]) draw({ x: 5, z: 7, anim: 'escalator', tick });
  for (const tick of [0, 3, 30]) draw({ x: 5, z: 7, anim: 'escalator', tick, reverse: true });
  expect(log).toEqual(['escalator rests', 'escalator 0', 'escalator 3', 'escalator 9', 'escalator 9', 'escalator 6', 'escalator 0']);
});

it("a slope's two halves slide at once, each to its own end", () => {
  const log: string[] = [];
  const draw = drawn(prop(log, 'slope-bottom'), prop(log, 'slope-top'));
  const bottom = (tick: number): DoorView => ({ x: 5, z: 7, anim: 'slope-bottom', tick });
  const top = (tick: number): DoorView => ({ x: 5, z: 7, anim: 'slope-top', tick });
  draw(bottom(4));
  draw(bottom(5), top(1));
  draw(top(2));
  draw();
  draw();
  expect(log).toEqual(['slope-bottom rests', 'slope-bottom 4', 'slope-bottom 5', 'slope-top rests', 'slope-top 1', 'slope-bottom rests', 'slope-top 2', 'slope-top rests']);
});
