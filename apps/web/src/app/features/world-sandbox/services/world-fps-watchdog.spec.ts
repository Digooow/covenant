import { describe, expect, it, vi } from 'vitest';
import type { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import {
  WORLD_WATCHDOG_RULES,
  attachWorldFpsWatchdog,
  createWorldFpsWatchdog,
} from './world-fps-watchdog';

function feedWindow(
  watchdog: ReturnType<typeof createWorldFpsWatchdog>,
  startMs: number,
  dtMs: number,
  durationMs: number,
): number {
  let now = startMs;
  const end = startMs + durationMs;
  while (now <= end) {
    watchdog.recordFrame(dtMs, now);
    now += dtMs;
  }
  return now;
}

describe('WorldFpsWatchdog', () => {
  it('ignores spikes during warmup and scales resolution down on sustained low FPS', () => {
    const applyScalingLevel = vi.fn();
    const onDowngradeTier = vi.fn();
    const watchdog = createWorldFpsWatchdog({
      baseScalingLevel: 1,
      applyScalingLevel,
      onDowngradeTier,
    });

    const t = feedWindow(watchdog, 0, 50, WORLD_WATCHDOG_RULES.WARMUP_MS - 100);
    expect(applyScalingLevel).not.toHaveBeenCalled();

    feedWindow(watchdog, t + 200, 45, WORLD_WATCHDOG_RULES.WINDOW_MS + 100);
    expect(applyScalingLevel).toHaveBeenCalledWith(1.15);
    expect(watchdog.currentScalingLevel()).toBeCloseTo(1.15, 3);
    expect(onDowngradeTier).not.toHaveBeenCalled();
  });

  it('recovers scaling level once FPS stays healthy and triggers tier downgrade only at max scale', () => {
    const applyScalingLevel = vi.fn();
    const onDowngradeTier = vi.fn();
    const watchdog = createWorldFpsWatchdog({
      baseScalingLevel: 1,
      applyScalingLevel,
      onDowngradeTier,
    });

    let t = WORLD_WATCHDOG_RULES.WARMUP_MS + 100;
    watchdog.recordFrame(16, 0);
    for (let step = 0; step < 5; step += 1) {
      t = feedWindow(watchdog, t, 55, WORLD_WATCHDOG_RULES.WINDOW_MS + 100);
      t += WORLD_WATCHDOG_RULES.COOLDOWN_MS;
    }
    expect(watchdog.currentScalingLevel()).toBeCloseTo(1.4, 3);
    expect(onDowngradeTier).toHaveBeenCalledTimes(1);

    feedWindow(
      watchdog,
      t + WORLD_WATCHDOG_RULES.COOLDOWN_MS,
      15,
      WORLD_WATCHDOG_RULES.WINDOW_MS + 100,
    );
    expect(watchdog.currentScalingLevel()).toBeLessThan(1.4);
  });

  it('scales resolution down under critical CPU pressure and blocks recovery under high pressure', () => {
    const applyScalingLevel = vi.fn();
    let pressure: 'nominal' | 'serious' | 'critical' = 'critical';
    const watchdog = createWorldFpsWatchdog({
      baseScalingLevel: 1,
      applyScalingLevel,
      readCpuPressure: () => pressure,
    });

    watchdog.recordFrame(16, 0);
    let t = feedWindow(
      watchdog,
      WORLD_WATCHDOG_RULES.WARMUP_MS + 100,
      20,
      WORLD_WATCHDOG_RULES.WINDOW_MS + 100,
    );
    expect(applyScalingLevel).toHaveBeenCalledWith(1.15);
    expect(watchdog.currentScalingLevel()).toBeCloseTo(1.15, 3);

    pressure = 'serious';
    t = feedWindow(
      watchdog,
      t + WORLD_WATCHDOG_RULES.COOLDOWN_MS,
      15,
      WORLD_WATCHDOG_RULES.WINDOW_MS + 100,
    );
    expect(watchdog.currentScalingLevel()).toBeCloseTo(1.15, 3);

    pressure = 'nominal';
    feedWindow(
      watchdog,
      t + WORLD_WATCHDOG_RULES.COOLDOWN_MS,
      15,
      WORLD_WATCHDOG_RULES.WINDOW_MS + 100,
    );
    expect(watchdog.currentScalingLevel()).toBeCloseTo(1, 3);
  });

  it('does not measure while the world is still loading', () => {
    let afterRender: () => void = () => undefined;
    const scene = {
      onAfterRenderObservable: {
        add: (fn: () => void) => {
          afterRender = fn;
          return {};
        },
        remove: vi.fn(),
      },
      onDisposeObservable: { addOnce: vi.fn() },
    } as unknown as Scene;
    const engine = {
      getHardwareScalingLevel: () => 1,
      setHardwareScalingLevel: vi.fn(),
    };
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    let loading = true;
    attachWorldFpsWatchdog(engine as unknown as Engine, scene, vi.fn(), {
      gate: { holding: () => loading },
    });

    const loadEnd = WORLD_WATCHDOG_RULES.WARMUP_MS + 3 * WORLD_WATCHDOG_RULES.WINDOW_MS;
    for (; now < loadEnd; now += 60) afterRender();
    expect(engine.setHardwareScalingLevel).not.toHaveBeenCalled();

    loading = false;
    const measureEnd = now + WORLD_WATCHDOG_RULES.WARMUP_MS + 2 * WORLD_WATCHDOG_RULES.WINDOW_MS;
    for (; now < measureEnd; now += 60) afterRender();
    expect(engine.setHardwareScalingLevel).toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
