/**
 * The Modern berry tag (modern.ts), opened from the Modern bag and laid out as it is: the flavours' graph with the size and
 * firmness in the window, the berry large on the stage over its number, name and description. The same `BerryTagView` and
 * taps as berry-tag.ts.
 */
import { h, icon } from '@opensinnoh/ui';
import type { BerryTagView } from '@opensinnoh/contracts';
import type { DrawContext } from './apps.ts';
import { berryCell, flavorGraph } from './berry-tag.ts';
import { fields, footButton, frameOf, gameText, line, plate, screen, stageScale, tapButton } from './modern.ts';
import { S } from '../strings/index.ts';

/** The picture's side in DS px. */
const PICTURE_PX = 64;

export function modernBerryTag(d: DrawContext, v: BerryTagView): HTMLElement {
  const f = frameOf(d, { desk: 0.42, tall: 0.62, side: 0.6, info: false, max: 800 });
  const phone = f.layout === 'phone';
  const cell = berryCell(d, v);
  const pic = h('span', 'mm-pic', cell === null ? d.art.itemIcon(v.item, true) : d.art.cells('poffin_cooking/berries', [cell], phone ? 2 : f.layout === 'side' ? 1 : stageScale(f, PICTURE_PX, 5)));
  const name = [h('span', 'os-num mm-lv', v.number), line('lab', v.name)];
  const facts = [v.size, v.firmness].filter((x) => x !== null);
  const desc = h('p', 'mm-desc', ...gameText(v.description));
  const step = (id: 'up' | 'down', label: string, open: boolean) => {
    const b = tapButton(d, id, [icon(id)], 'os-btn icon big', label);
    if (!open) b.setAttribute('aria-disabled', 'true');
    return b;
  };
  return screen({
    className: 'mm-bag mm-tag',
    title: v.title,
    tone: 'items',
    icon: 'berry',
    frame: f,
    main: [
      ...(phone ? [h('div', 'mm-taghead', pic, h('div', 'mm-nl mm-name', ...name))] : []),
      h('div', 'mm-tagchart', h('div', 'mm-flavors', flavorGraph(v, true, true), ...v.flavors.map((x) => line('lab', x.label)))),
      ...(facts.length ? [fields(facts)] : []),
    ],
    foot: [step('up', S.aria.previous, v.previous), step('down', S.aria.next, v.next), footButton(d, 'back', S.ui.back, false)],
    stage: phone ? [desc] : [pic, plate(name, [desc])],
  });
}
