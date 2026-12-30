import { describe, expect, it } from 'vitest';
import { browserProps, viewportClass, whereFrom } from './counts.ts';

const WEBKIT = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const BLINK = 'AppleWebKit/537.36 (KHTML, like Gecko)';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const PHONE = 'Mozilla/5.0 (Linux; Android 10; K)';

describe('browserProps', () => {
  it.each([
    [`${WINDOWS} ${BLINK} Chrome/143.0.0.0 Safari/537.36`, 0, 'Chrome', 143, 'Windows'],
    [`${WINDOWS} ${BLINK} Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0`, 0, 'Microsoft Edge', 143, 'Windows'],
    [`${WINDOWS} ${BLINK} Chrome/142.0.0.0 Safari/537.36 OPR/126.0.0.0`, 0, 'Opera', 126, 'Windows'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', 0, 'Firefox', 146, 'Linux'],
    [`Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${BLINK} Chrome/143.0.0.0 Safari/537.36`, 0, 'Chrome', 143, 'Chrome OS'],
    [`${PHONE} ${BLINK} Chrome/143.0.0.0 Mobile Safari/537.36`, 5, 'Chrome', 143, 'Android'],
    [`${PHONE} ${BLINK} SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36`, 5, 'Samsung Internet', 29, 'Android'],
    [`${MAC} ${WEBKIT} Version/26.1 Safari/605.1.15`, 0, 'Safari', 26, 'Mac OS X'],
    // An iPad asks for the desktop's pages, as a Mac with a touch screen.
    [`${MAC} ${WEBKIT} Version/26.1 Safari/605.1.15`, 5, 'Safari', 26, 'iOS'],
    [`${IPHONE} ${WEBKIT} Version/26.1 Mobile/15E148 Safari/604.1`, 5, 'Mobile Safari', 26, 'iOS'],
    [`${IPHONE} ${WEBKIT} CriOS/143.0.7499.38 Mobile/15E148 Safari/604.1`, 5, 'Chrome iOS', 143, 'iOS'],
    [`${IPHONE} ${WEBKIT} FxiOS/146.0 Mobile/15E148 Safari/605.1.15`, 5, 'Firefox iOS', 146, 'iOS'],
    [`${IPHONE} ${WEBKIT} Version/26.0 EdgiOS/143.0.3650.75 Mobile/15E148 Safari/604.1`, 5, 'Microsoft Edge', 143, 'iOS'],
    // The game on an iPhone's home screen.
    [`${IPHONE} ${WEBKIT} Mobile/15E148`, 5, 'Mobile Safari', undefined, 'iOS'],
    ['TestBrowser/1', 0, undefined, undefined, undefined],
  ])('%s, %i touch points', (ua, touch, browser, version, os) => {
    expect(browserProps(ua, touch)).toEqual({ $browser: browser, $browser_version: version, $os: os });
  });
});

describe('whereFrom', () => {
  const page = (search = '') => ({ host: 'play.opensinnoh.com', search });
  it('has the referring host alone, never the address', () => {
    expect(whereFrom('https://www.reddit.com/r/emulation/comments/abc?user=kai', page()).$referring_domain).toBe('www.reddit.com');
    expect(whereFrom('android-app://com.google.android.gm/', page()).$referring_domain).toBe('com.google.android.gm');
    expect(whereFrom('https://opensinnoh.com/', page()).$referring_domain).toBe('opensinnoh.com');
  });
  it('is direct without one, and from the page itself', () => {
    expect(whereFrom('', page())).toEqual({ $referring_domain: '$direct', utm_source: undefined, utm_campaign: undefined });
    expect(whereFrom('https://play.opensinnoh.com/?reimport', page()).$referring_domain).toBe('$direct');
  });
  it('takes a campaign that looks like one of ours and nothing else', () => {
    expect(whereFrom('', page('?utm_source=youtube&utm_campaign=trailer-1&utm_medium=x&id=7'))).toEqual({ $referring_domain: '$direct', utm_source: 'youtube', utm_campaign: 'trailer-1' });
    expect(whereFrom('', page(`?utm_source=kai%40example.test&utm_campaign=${'x'.repeat(41)}`))).toEqual({ $referring_domain: '$direct', utm_source: undefined, utm_campaign: undefined });
  });
});

it('puts a window in one of three sizes', () => {
  expect([360, 820, 1920].map(viewportClass)).toEqual(['small', 'medium', 'large']);
});
