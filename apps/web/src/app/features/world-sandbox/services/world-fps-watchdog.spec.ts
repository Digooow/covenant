import { describe, expect, it, vi } from 'vitest';
import { WORLD_WATCHDOG_RULES, createWorldFpsWatchdog } from './world-fps-watchdog';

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
});
