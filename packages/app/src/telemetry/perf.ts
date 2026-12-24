/**
 * The performance summary: once per session, players who allow error reports also
 * send an anonymous summary: the device class, the graphics chip's maker, the window's size to 100 px, the pixel ratios,
 * the visual style, frame work and frame interval percentiles, dropped ticks and, after an import, its seconds. No game state. It goes through the same path as error reports and only when
 * they are on (index.ts `sendSummary`).
 */
import { frameStats } from '../debug/perf.ts';
import type { LoopStats } from '../loop.ts';
import { sendSummary } from './index.ts';

/** Game ticks before the summary is sent (2 minutes of play at 30 Hz). */
export const SUMMARY_TICKS = 3600;
/** sessionStorage: the last import's seconds, kept across the reload that follows it (main.ts). */
export const IMPORT_SECONDS_KEY = 'lantern-nds:import-seconds'; // pre-rename name, kept: players' stored data uses it

export type DeviceClass = 'phone' | 'tablet' | 'desktop';

export function deviceClass(coarse: boolean, screenMin: number): DeviceClass {
  return !coarse ? 'desktop' : screenMin < 600 ? 'phone' : 'tablet';
}

/** The makers a WebGL renderer's name can tell, the software ones first (they name the chip they stand in for, or none). */
const GPUS: [string, RegExp][] = [
  ['software', /swiftshader|llvmpipe|softpipe|software|basic render/i],
  ['nvidia', /nvidia|geforce|quadro|tegra/i],
  ['amd', /\bamd\b|radeon|\bati\b/i],
  ['intel', /intel/i],
  ['apple', /apple/i],
  ['adreno', /adreno/i],
  ['mali', /mali|immortalis/i],
  ['powervr', /powervr/i],
  ['xclipse', /xclipse/i],
];

/** Who made the graphics chip, never its model: enough to tell slow machines apart, and thousands of players share each. */
export function gpuKind(renderer: string): string {
  return GPUS.find(([, name]) => name.test(renderer))?.[0] ?? 'other';
}

/** The name a canvas's WebGL2 context gives its renderer; '' where the browser keeps it. */
function rendererName(canvas: HTMLCanvasElement): string {
  const gl = canvas.getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return String(gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
}

/** What the game draws with when the summary is made. */
export interface PerfLook {
  renderDpr: number;
  style: string;
  /** The automatic quality step is on (auto-quality.ts). */
  eased: boolean;
}

export interface PerfEnv extends PerfLook {
  coarse: boolean;
  screenMin: number;
  dpr: number;
  gpu: string;
  width: number;
  height: number;
  importSeconds: number | null;
}

export function perfSummary(loop: LoopStats, env: PerfEnv): Record<string, string | number | boolean> {
  const s = frameStats(loop.frameMs);
  const interval = frameStats(loop.intervalMs);
  const hundreds = (px: number) => Math.round(px / 100) * 100;
  return {
    device: deviceClass(env.coarse, env.screenMin),
    gpu: gpuKind(env.gpu),
    window: `${hundreds(env.width)}x${hundreds(env.height)}`,
    dpr: env.dpr,
    renderDpr: env.renderDpr,
    style: env.style,
    eased: env.eased,
    intervalP50: interval.p50,
    intervalP95: interval.p95,
    frameP50: s.p50,
    frameP95: s.p95,
    frameP99: s.p99,
    frames: loop.frames,
    ticks: loop.ticks,
    dropped: loop.dropped,
    ...(env.importSeconds === null ? {} : { importSeconds: env.importSeconds }),
  };
}

/** Sends the summary once the game has run `SUMMARY_TICKS` (checked every 10 s). */
export function watchPerf(loop: LoopStats, canvas: HTMLCanvasElement, look: () => PerfLook): void {
  const timer = setInterval(() => {
    if (loop.ticks < SUMMARY_TICKS) return;
    clearInterval(timer);
    let importSeconds: number | null = null;
    try {
      const raw = sessionStorage.getItem(IMPORT_SECONDS_KEY);
      sessionStorage.removeItem(IMPORT_SECONDS_KEY);
      if (raw !== null && Number.isFinite(Number(raw))) importSeconds = Number(raw);
    } catch {
      // Blocked storage: no import time.
    }
    sendSummary('perf', perfSummary(loop, {
      ...look(),
      coarse: matchMedia('(pointer: coarse)').matches,
      screenMin: Math.min(screen.width, screen.height),
      dpr: devicePixelRatio || 1,
      gpu: rendererName(canvas),
      width: innerWidth,
      height: innerHeight,
      importSeconds,
    }));
  }, 10_000);
}
