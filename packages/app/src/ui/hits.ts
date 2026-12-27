/**
 * DS rows keep their DS size on every screen; a row alone on its line in a window
 * taps across the window's whole width, its frame included. An invisible `::after` (ui.css) carries the extension,
 * so nothing drawn moves. Rows sharing a line with another stop (a grid, a pair of choices) keep theirs.
 *
 * Measures every row and answers with what sets them: a row set between two that are measured has the browser lay the page out again.
 */
export function measureRowHits(root: HTMLElement): () => void {
  const hits: [row: HTMLElement, left: number, right: number][] = [];
  for (const win of [...(root.matches('.window') ? [root] : []), ...root.querySelectorAll<HTMLElement>('.window')]) {
    const rows = [...win.querySelectorAll<HTMLElement>('[data-nav]')].filter((e) => e.offsetWidth && e.closest('.window') === win);
    if (!rows.length) continue;
    const rects = rows.map((e) => e.getBoundingClientRect());
    const w = win.getBoundingClientRect();
    /**
     * How far a row in `box` reaches: the window's border box (its frame is the border), within the padding box of any box
     * that clips or scrolls on the way (a wider tap area there would scroll sideways).
     */
    const reaches = new Map<Element, readonly [number, number]>();
    const reach = (box: HTMLElement): readonly [number, number] => {
      let at = reaches.get(box);
      if (!at) reaches.set(box, (at = within(box, box === win ? [w.left, w.right] : reach(box.parentElement!))));
      return at;
    };
    rows.forEach((row, i) => {
      const r = rects[i]!;
      const alone = rects.every((o, j) => j === i || o.bottom <= r.top + 0.5 || o.top >= r.bottom - 0.5);
      const k = r.width / row.offsetWidth;
      const [left, right] = alone ? reach(row.parentElement!) : [r.left, r.right];
      hits.push([row, Math.max(0, (r.left - left) / k), Math.max(0, (right - r.right) / k)]);
    });
  }
  return () => {
    for (const [row, left, right] of hits) {
      row.style.setProperty('--hit-l', `${left}px`);
      row.style.setProperty('--hit-r', `${right}px`);
    }
  };
}

function within(box: HTMLElement, [left, right]: readonly [number, number]): readonly [number, number] {
  if (getComputedStyle(box).overflowX === 'visible') return [left, right];
  const b = box.getBoundingClientRect();
  const k = b.width / box.offsetWidth;
  return [Math.max(left, b.left + box.clientLeft * k), Math.min(right, b.left + (box.clientLeft + box.clientWidth) * k)];
}
