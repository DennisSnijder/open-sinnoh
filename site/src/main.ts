/**
 * opensinnoh.com's script: the theme pick (the app's key and setter), the hero loop's play/pause (paused for
 * reduced motion), the DS and Cinematic comparison, the whole-pixel snap and the anonymous visit count (analytics.ts). The art is markup and the tokens are CSS from the build (prerender.ts).
 */
import 'virtual:os-tokens.css';
import '@opensinnoh/ui/fonts.css';
import '@opensinnoh/ui/os.css';
import './site.css';
import cityCin from '../shots/look-city-cin.webp';
import cityDs from '../shots/look-city-ds.webp';
import harbourCin from '../shots/look-harbour-cin.webp';
import harbourDs from '../shots/look-harbour-ds.webp';
import woodsCin from '../shots/look-woods-cin.webp';
import woodsDs from '../shots/look-woods-ds.webp';
import { setThemeMode, snapPixels, themeMode, type ThemeMode } from '@opensinnoh/ui';
import { installAnalytics } from './analytics.ts';

const picks = [...document.querySelectorAll<HTMLButtonElement>('[data-theme-pick]')];
const showTheme = () => {
  const mode = themeMode();
  for (const b of picks) b.setAttribute('aria-pressed', String(b.dataset.themePick === mode));
};
for (const b of picks)
  b.addEventListener('click', () => {
    setThemeMode(b.dataset.themePick as ThemeMode);
    showTheme();
  });
showTheme();

const video = document.querySelector<HTMLVideoElement>('video.loop')!;
const toggle = document.querySelector<HTMLButtonElement>('[data-loop-toggle]')!;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const showLoop = () => {
  toggle.setAttribute('aria-label', `Gameplay montage, press to ${video.paused ? 'play' : 'pause'}`);
};
const play = () => {
  video.preload = 'auto';
  // A refused autoplay (data saver, a browser policy) leaves the poster; the video itself is the play button.
  video.play().catch(showLoop);
};
video.addEventListener('play', showLoop);
video.addEventListener('pause', showLoop);
toggle.addEventListener('click', () => (video.paused ? play() : video.pause()));
still.addEventListener('change', () => (still.matches ? video.pause() : play()));
if (!still.matches) play();
showLoop();

/**
 * The comparison: how much of the picture is in the DS look. The range input is the control (keys, screen readers);
 * a pointer drags anywhere on the picture. The other places' pictures load when they are picked.
 */
const compare = document.querySelector<HTMLElement>('[data-compare]')!;
const range = compare.querySelector('input')!;
const side = (name: 'cin' | 'ds') => compare.querySelector<HTMLImageElement>(`img[data-side="${name}"]`)!;
const SCENES: Record<string, { cin: string; ds: string; altCin: string; altDs: string }> = {
  city: { cin: cityCin, ds: cityDs, altCin: side('cin').alt, altDs: side('ds').alt },
  harbour: {
    cin: harbourCin, ds: harbourDs,
    altCin: 'Canalave City at night in the Cinematic look: bright harbour lamps on both sides of the canal, a boat at the quay, small lights on the water.',
    altDs: 'The same quay in the DS look: the lamps are unlit and the water is one flat blue.',
  },
  woods: {
    cin: woodsCin, ds: woodsDs,
    altCin: 'Eterna Forest at noon in the Cinematic look: patches of sunlight on the grass between the trees, and drifting leaves.',
    altDs: 'The same clearing in the DS look: darker, with star-shaped spots of light lying over the trees and the ground alike.',
  },
};
const showSplit = () => {
  compare.style.setProperty('--at', `${range.value}%`);
  range.setAttribute('aria-valuetext', `${range.value}% DS, ${100 - Number(range.value)}% Cinematic`);
};
const splitAt = (e: MouseEvent) => {
  const r = compare.getBoundingClientRect();
  range.value = String(((e.clientX - r.left) / r.width) * 100);
  showSplit();
};
range.addEventListener('input', showSplit);
// Where the pointer went down, until it has moved further sideways than up or down: a finger that scrolls the page moves nothing.
let from: PointerEvent | null = null;
compare.addEventListener('pointerdown', (e) => {
  from = e;
  compare.setPointerCapture(e.pointerId);
});
compare.addEventListener('pointermove', (e) => {
  if (!e.buttons || (from && Math.abs(e.clientX - from.clientX) <= Math.abs(e.clientY - from.clientY))) return;
  from = null;
  splitAt(e);
});
compare.addEventListener('click', splitAt);
showSplit();

const places = [...document.querySelectorAll<HTMLButtonElement>('[data-scene]')];
for (const b of places)
  b.addEventListener('click', () => {
    const s = SCENES[b.dataset.scene!]!;
    Object.assign(side('cin'), { src: s.cin, alt: s.altCin });
    Object.assign(side('ds'), { src: s.ds, alt: s.altDs });
    for (const o of places) o.setAttribute('aria-pressed', String(o === b));
    for (const c of document.querySelectorAll<HTMLElement>('[data-cap]')) c.hidden = c.dataset.cap !== b.dataset.scene;
  });

const snap = () => snapPixels(document.body);
void document.fonts.ready.then(snap);
addEventListener('resize', snap);

installAnalytics(video, toggle);
