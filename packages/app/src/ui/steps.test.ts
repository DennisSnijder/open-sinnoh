import { describe, expect, it } from 'vitest';
import { changes } from './steps.ts';

describe('changes between two views', () => {
  const rows = [{ name: 'Tonic', count: 2 }, { name: 'Lamp Oil', count: 1 }];
  const view = { app: 'bag', cursor: 0, rows, menu: { cursor: 1, items: ['USE', 'GIVE'] }, moving: null };

  it('names the places, with what they are now and what they were', () => {
    expect(changes(view, { ...view, cursor: 1, menu: { ...view.menu, cursor: 0 } })).toEqual([['cursor', 1, 0], ['menu.cursor', 0, 1]]);
  });

  it('finds none in a view made again with the same contents', () => {
    expect(changes(view, structuredClone(view))).toEqual([]);
  });

  it('a field deeper down is a change of the whole place, as is a window that opens or closes', () => {
    const sold = [rows[0], { name: 'Lamp Oil', count: 0 }];
    expect(changes(view, { ...view, rows: sold })).toEqual([['rows', sold, rows]]);
    const { menu, ...closed } = view;
    expect(changes(view, closed)).toEqual([['menu', undefined, menu]]);
    expect(changes({ ...view, moving: { row: 1 } }, view)).toEqual([['moving', null, { row: 1 }]]);
  });

  it('a missing field is an undefined one', () => {
    expect(changes(view, { ...view, yesNo: undefined })).toEqual([]);
  });
});
