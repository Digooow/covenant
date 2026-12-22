import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it, vi } from 'vitest';
import type { WorldFrameParts } from './world-frame-step';
import { WORLD_LOAD_LIMITS, createWorldLoadGate } from './world-load-gate.model';
import { WORLD_PRELOAD, holdIfOutrun, stepWorldLoad } from './world-load-step';

const READY = { done: 1, total: 1 };

function fakeParts(options: { readonly areaLoaded?: boolean; readonly withReadiness?: boolean }) {
  const gate = createWorldLoadGate({ automated: false, startedAtMs: 0 });
  gate.markMounted('physics');
  gate.markMounted('hero');
  gate.markMounted('nature');
  const feet = new Vector3(4, 10, -2);
  const parts = {
    character: {
      feetPosition: () => feet,
      settleOnGround: vi.fn(() => true),
    },
    followCamera: { snapTo: vi.fn() },
    ground: {
      follow: vi.fn(),
      isAreaLoaded: vi.fn(() => options.areaLoaded ?? true),
      readiness: options.withReadiness
        ? vi.fn(() => ({
            terrain: READY,
            colliders: { done: 0, total: 9 },
            horizon: true,
            sceneryPending: 0,
            grass: READY,
          }))
        : undefined,
    },
    load: {
      gate,
      sceneReadiness: () => ({ textures: READY, shaders: READY }),
      positionSettled: () => true,
    },
  } as unknown as WorldFrameParts;
  return { parts, gate };
}

function runUntilReleased(parts: WorldFrameParts, flying: boolean): number {
  let ticks = 0;
  while (stepWorldLoad(parts, flying, ticks) === 'holding' && ticks < 100) ticks += 1;
  return ticks;
}

describe('world load step', () => {
  it('builds the map around the held hero and settles it on the ground when released', () => {
    const { parts } = fakeParts({});
    const ticks = runUntilReleased(parts, false);
    expect(ticks).toBe(WORLD_LOAD_LIMITS.SETTLE_TICKS - 1);
    expect(parts.ground.follow).toHaveBeenCalledWith(4, -2, false);
    expect(vi.mocked(parts.ground.follow).mock.calls.length).toBeLessThanOrEqual(
      WORLD_PRELOAD.MAX_PASSES_PER_FRAME * (ticks + 1),
    );
    expect(parts.character.settleOnGround).toHaveBeenCalledWith(WORLD_PRELOAD.SETTLE_MAX_DROP_M);
    expect(parts.followCamera.snapTo).toHaveBeenCalledTimes(1);
    expect(stepWorldLoad(parts, false, 200)).toBe('idle');
  });

  it('waits for the near colliders on foot but not while flying, and keeps the flight height', () => {
    const walking = fakeParts({ withReadiness: true });
    for (let tick = 0; tick < 10; tick += 1) stepWorldLoad(walking.parts, false, tick);
    expect(walking.gate.holding()).toBe(true);

    const flying = fakeParts({ withReadiness: true });
    runUntilReleased(flying.parts, true);
    expect(flying.gate.holding()).toBe(false);
    expect(flying.parts.character.settleOnGround).not.toHaveBeenCalled();
  });

  it('holds a flight that outran the map and ignores walking or loaded ground', () => {
    const outrun = fakeParts({ areaLoaded: false });
    runUntilReleased(outrun.parts, true);
    holdIfOutrun(outrun.parts, false, 300);
    expect(outrun.gate.holding()).toBe(false);
    holdIfOutrun(outrun.parts, true, 300);
    expect(outrun.gate.holding()).toBe(true);
    expect(outrun.gate.progress().reason).toBe('viagem');

    const loaded = fakeParts({ areaLoaded: true });
    runUntilReleased(loaded.parts, true);
    holdIfOutrun(loaded.parts, true, 300);
    expect(loaded.gate.holding()).toBe(false);
  });
});
