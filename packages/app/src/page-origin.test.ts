import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keepPageAtOrigin, pageMoved } from './page-origin.ts';

/** A page as iOS leaves it: where the document is, and who listens. `scrollTo` puts both back. */
function phone() {
  const at = { scrollY: 0, bodyTop: 0, scale: 1, typing: false, gallery: false };
  const heard = new Map<string, (() => void)[]>();
  const listen = (on: string) => (type: string, cb: () => void) => void heard.set(`${on}${type}`, [...(heard.get(`${on}${type}`) ?? []), cb]);
  const w = {
    get scrollY() { return at.scrollY; },
    visualViewport: { get scale() { return at.scale; }, addEventListener: listen('view ') },
    document: { body: { getBoundingClientRect: () => ({ top: at.bodyTop }), classList: { contains: () => at.gallery } }, get activeElement() { return { matches: () => at.typing }; } },
    addEventListener: listen(''),
    setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
    clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
    scrollTo: vi.fn(() => void Object.assign(at, { scrollY: 0, bodyTop: 0 })),
  };
  return { at, w: w as unknown as Window, scrollTo: w.scrollTo, fire: (type: string) => heard.get(type)!.forEach((cb) => cb()) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

// Both as measured on iOS 27 after portrait, landscape, portrait in a Home Screen app (docs/decisions.md).
it.each([{ scrollY: 0, bodyTop: -59 }, { scrollY: 62, bodyTop: -62 }])('a page iOS left moved by the status bar goes back ($scrollY, $bodyTop)', (moved) => {
  for (const event of ['resize', 'orientationchange', 'pageshow', 'scroll', 'view resize', 'view scroll', 'touchend']) {
    const { at, w, fire, scrollTo } = phone();
    keepPageAtOrigin(w);
    Object.assign(at, moved);
    fire(event);
    expect([event, at.scrollY, at.bodyTop]).toEqual([event, 0, 0]);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  }
});

it('looks again once iOS has settled after the turn', () => {
  const { at, w, fire } = phone();
  keepPageAtOrigin(w);
  fire('orientationchange');
  vi.advanceTimersByTime(500);
  at.bodyTop = -59;
  vi.advanceTimersByTime(600);
  expect(at.bodyTop).toBe(0);
});

it('a page in its place, zoomed in, moved for the keyboard or made to scroll is left alone', () => {
  const { at, w, fire, scrollTo } = phone();
  keepPageAtOrigin(w);
  fire('resize');
  Object.assign(at, { scrollY: 120, bodyTop: -120, scale: 2 });
  fire('view scroll');
  Object.assign(at, { scale: 1, typing: true });
  fire('view resize');
  Object.assign(at, { typing: false, gallery: true });
  fire('scroll');
  vi.advanceTimersByTime(2000);
  expect(pageMoved(w)).toBe(false);
  expect(scrollTo).not.toHaveBeenCalled();
});
