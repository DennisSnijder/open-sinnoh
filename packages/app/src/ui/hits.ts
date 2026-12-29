/**
 * DS rows keep their DS size on every screen; a row alone on its line in a window
 * taps across the window's whole width, its frame included. An invisible `::after` (ui.css) carries the extension,
 * so nothing drawn moves. Rows sharing a line with another stop (a grid, a pair of choices) or button (a count's arrows) keep theirs.
 * Every row is measured before the first is changed: each change would have the browser lay out the page again for the next measure.
 */
export function widenRowHits(root: HTMLElement): void {
  const hits: [row: HTMLElement, left: number, right: number][] = [];
  for (const win of [...(root.matches('.window') ? [root] : []), ...root.querySelectorAll<HTMLElement>('.window')]) {
    const shown = (selector: string) => [...win.querySelectorAll<HTMLElement>(selector)].filter((e) => e.offsetWidth && e.closest('.window') === win);
    const rows = shown('[data-nav]');
    const rects = [...rows, ...shown('button:not([data-nav])')].map((e) => e.getBoundingClientRect());
    const w = win.getBoundingClientRect();
    rows.forEach((row, i) => {
      const r = rects[i]!;
      const alone = rects.every((o, j) => j === i || o.bottom <= r.top + 0.5 || o.top >= r.bottom - 0.5);
      const k = r.width / row.offsetWidth;
      // The window's border box (its frame is the border), within the padding box of any box that
      // clips or scrolls on the way (a wider tap area there would scroll sideways).
      let left = w.left;
      let right = w.right;
      for (let e = row.parentElement; e && win.contains(e); e = e.parentElement) {
        if (getComputedStyle(e).overflowX === 'visible') continue;
        const b = e.getBoundingClientRect();
        const ke = b.width / e.offsetWidth;
        left = Math.max(left, b.left + e.clientLeft * ke);
        right = Math.min(right, b.left + (e.clientLeft + e.clientWidth) * ke);
      }
      hits.push([row, alone ? Math.max(0, (r.left - left) / k) : 0, alone ? Math.max(0, (right - r.right) / k) : 0]);
    });
  }
  for (const [row, left, right] of hits) {
    row.style.setProperty('--hit-l', `${left}px`);
    row.style.setProperty('--hit-r', `${right}px`);
  }
}
