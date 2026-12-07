import {
  advanceStageFpsWatchdog,
  createStageOrbitState,
  restartStageFpsWatchdog,
} from './stage-orbit.util';

describe('stage fps watchdog', () => {
  it('reports low fps after a slow three-second window', () => {
    const state = createStageOrbitState({ autoRotate: false, reducedMotion: true });
    state.fpsWindowStart = 0;
    const onLowFps = vi.fn();
    advanceStageFpsWatchdog(state, 3_100, onLowFps);
    expect(onLowFps).toHaveBeenCalledTimes(1);
  });

  it('ignores the stall of loading a character once the window restarts', () => {
    const state = createStageOrbitState({ autoRotate: false, reducedMotion: true });
    state.fpsWindowStart = 0;
    const onLowFps = vi.fn();
    advanceStageFpsWatchdog(state, 2_900, onLowFps);
    restartStageFpsWatchdog(state, 2_900);
    advanceStageFpsWatchdog(state, 4_000, onLowFps);
    for (let frame = 1; frame <= 260; frame += 1) {
      advanceStageFpsWatchdog(state, 4_400 + frame * 16, onLowFps);
    }
    expect(onLowFps).not.toHaveBeenCalled();
  });
});
