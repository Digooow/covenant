import { WORLD_SYNC_LIMITS } from '@covenant/shared';
import type { LocalAvatarFrame } from '../../../core/engine-ports/world-sandbox.port';
import {
  WORLD_PRESENCE_KEEPALIVE_MS,
  createWorldSessionSuspension,
  restingFrame,
} from './world-session-suspension';

function hooks() {
  return { pause: vi.fn(), resume: vi.fn(), keepAlive: vi.fn() };
}

describe('world session suspension', () => {
  afterEach(() => vi.useRealTimers());

  it('refreshes presence well inside the server TTL', () => {
    expect(WORLD_PRESENCE_KEEPALIVE_MS).toBeLessThan(WORLD_SYNC_LIMITS.PRESENCE_TTL_SEC * 1000);
  });

  it('turns a moving frame into a resting idle frame at the same spot', () => {
    const frame: LocalAvatarFrame = {
      position: { x: 3, y: 1, z: -2 },
      velocity: { x: 4, y: 0, z: 1 },
      yawRad: 1.2,
      locomotion: 'run',
    };
    expect(restingFrame(frame)).toEqual({
      position: frame.position,
      velocity: { x: 0, y: 0, z: 0 },
      yawRad: 1.2,
      locomotion: 'idle',
    });
  });

  it('pauses once, keeps presence alive while suspended and resumes once', () => {
    vi.useFakeTimers();
    const calls = hooks();
    const suspension = createWorldSessionSuspension(calls, 1000);

    suspension.set(false);
    expect(calls.resume).not.toHaveBeenCalled();

    suspension.set(true);
    suspension.set(true);
    expect(suspension.suspended()).toBe(true);
    expect(calls.pause).toHaveBeenCalledTimes(1);
    expect(calls.keepAlive).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3000);
    expect(calls.keepAlive).toHaveBeenCalledTimes(4);

    suspension.set(false);
    vi.advanceTimersByTime(3000);
    expect(calls.resume).toHaveBeenCalledTimes(1);
    expect(calls.keepAlive).toHaveBeenCalledTimes(4);
    expect(suspension.suspended()).toBe(false);
  });

  it('stops the keepalive timer on dispose', () => {
    vi.useFakeTimers();
    const calls = hooks();
    const suspension = createWorldSessionSuspension(calls, 1000);
    suspension.set(true);
    suspension.dispose();
    vi.advanceTimersByTime(5000);
    expect(calls.keepAlive).toHaveBeenCalledTimes(1);
  });
});
