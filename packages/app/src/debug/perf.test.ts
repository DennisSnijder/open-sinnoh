import { describe, expect, it } from 'vitest';
import { newLoopStats } from '../loop.ts';
import { deviceClass } from '@opensinnoh/ui/counts';
import { gpuKind, perfSummary } from '../telemetry/perf.ts';
import { frameStats } from './perf.ts';

describe('frameStats', () => {
  it('nearest-rank percentiles', () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(frameStats(xs)).toEqual({ n: 100, p50: 51, p95: 96, p99: 100, max: 100 });
    expect(frameStats([]).p95).toBeNaN();
  });
});

describe('the performance summary', () => {
  it('says what the game ran on, coarsely, and how fast', () => {
    expect(deviceClass(false, 390)).toBe('desktop');
    expect(deviceClass(true, 390)).toBe('phone');
    expect(deviceClass(true, 820)).toBe('tablet');
    const loop = { ...newLoopStats(), frames: 4, ticks: 3600, dropped: 2, frameMs: [1, 2, 3, 10], intervalMs: [16, 17, 17, 50] };
    const env = { coarse: true, screenMin: 390, dpr: 3, renderDpr: 2, style: 'ds', eased: false, gpu: 'Adreno (TM) 740', width: 393, height: 851, importSeconds: 41.5 };
    expect(perfSummary(loop, env)).toEqual({
      device: 'phone', gpu: 'adreno', window: '400x900', dpr: 3, renderDpr: 2, style: 'ds', eased: false, intervalP50: 17, intervalP95: 50, frameP50: 3, frameP95: 10, frameP99: 10, frames: 4, ticks: 3600, dropped: 2, importSeconds: 41.5,
    });
    expect(perfSummary(loop, { ...env, importSeconds: null })).not.toHaveProperty('importSeconds');
  });

  it('names the graphics chip’s maker, never its model', () => {
    const names: [string, string][] = [
      ['ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00003EA0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'intel'],
      ['ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'amd'],
      ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'software'],
      ['ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)', 'software'],
      ['Apple GPU', 'apple'],
      ['WebKit WebGL', 'other'],
      ['', 'other'],
    ];
    for (const [name, kind] of names) expect(gpuKind(name), name).toBe(kind);
  });
});
