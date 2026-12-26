import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it, vi } from 'vitest';
import type { WorldFrameParts } from './world-frame-step';
import { WORLD_LOAD_LIMITS, createWorldLoadGate } from './world-load-gate.model';
import {
  WORLD_PRELOAD,
  WORLD_VIEW_WATCH,
  createViewWatch,
  holdIfOutrun,
  holdIfViewDefective,
  isViewClear,
  stepWorldLoad,
} from './world-load-step';
import { createViewWedge } from './world-view-wedge.model';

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

  it('holds a flight that outran the map after grace when there is a hole, ignores loaded ground', () => {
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

  it('does not hold flight when far terrain covers the view or during outrun grace', () => {
    const view = createViewWedge({
      position: { x: 0, z: 0 },
      forward: { x: 0, y: 0, z: 1 },
      fovRad: 1,
      aspect: 1,
    });
    const covered = fakeParts({ areaLoaded: false });
    runUntilReleased(covered.parts, true);
    const coveredParts = {
      ...covered.parts,
      ground: {
        ...covered.parts.ground,
        readiness: () => ({
          terrain: { done: 0, total: 1 },
          colliders: READY,
          horizon: false,
          horizonWhole: true,
          sceneryPending: 5,
          grass: { done: 0, total: 4 },
        }),
      },
      load: {
        ...covered.parts.load,
        view: () => view,
        viewWatch: createViewWatch(),
      },
    } as unknown as WorldFrameParts;
    holdIfOutrun(coveredParts, true, 1_000);
    holdIfOutrun(coveredParts, true, 5_000);
    expect(covered.gate.holding()).toBe(false);

    const hole = fakeParts({ areaLoaded: false });
    runUntilReleased(hole.parts, true);
    const holeParts = {
      ...hole.parts,
      ground: {
        ...hole.parts.ground,
        readiness: () => ({
          terrain: { done: 0, total: 1 },
          colliders: READY,
          horizon: false,
          horizonWhole: false,
          sceneryPending: 0,
          grass: READY,
        }),
      },
      load: {
        ...hole.parts.load,
        view: () => view,
        viewWatch: createViewWatch(),
      },
    } as unknown as WorldFrameParts;
    holdIfOutrun(holeParts, true, 1_000);
    expect(hole.gate.holding()).toBe(false);
    holdIfOutrun(holeParts, true, 1_000 + WORLD_VIEW_WATCH.OUTRUN_GRACE_MS);
    expect(hole.gate.holding()).toBe(true);
  });

  describe('view watch', () => {
    const view = createViewWedge({
      position: { x: 0, z: 0 },
      forward: { x: 0, y: 0, z: 1 },
      fovRad: 1,
      aspect: 1,
    });

    function watchedParts(clear: () => boolean) {
      const gate = createWorldLoadGate({ automated: false, startedAtMs: 0 });
      const readiness = vi.fn(() => ({
        terrain: clear() ? READY : { done: 3, total: 4 },
        colliders: READY,
        horizon: true,
        sceneryPending: 0,
        grass: READY,
      }));
      const parts = {
        character: { feetPosition: () => new Vector3(0, 0, 0) },
        ground: { readiness },
        load: {
          gate: { ...gate, holding: vi.fn(() => false), hold: vi.fn() },
          view: () => view,
          viewWatch: createViewWatch(),
        },
      } as unknown as WorldFrameParts;
      return { parts, readiness, hold: parts.load?.gate.hold };
    }

    function runFrames(parts: WorldFrameParts, frames: number, msPerFrame: number): void {
      for (let frame = 1; frame <= frames; frame += 1) {
        holdIfViewDefective(parts, false, frame * msPerFrame);
      }
    }

    it('opens the loading screen when something raw stays on screen past the grace time', () => {
      const { parts, hold, readiness } = watchedParts(() => false);
      const framesNeeded = Math.ceil(WORLD_VIEW_WATCH.DEFECT_GRACE_MS / 16) + 12;
      runFrames(parts, framesNeeded, 16);
      expect(hold).toHaveBeenCalledWith('viagem', expect.any(Number));
      expect(readiness).toHaveBeenCalledWith(0, 0, view);
    });

    it('does not flash the loading screen for a defect that clears at once', () => {
      let frame = 0;
      const { parts, hold } = watchedParts(() => frame % 12 !== 0);
      for (frame = 1; frame <= 200; frame += 1) holdIfViewDefective(parts, false, frame * 16);
      expect(hold).not.toHaveBeenCalled();
    });

    it('allows far tile overlap both on foot and in flight, never a hole', () => {
      const swap = {
        terrain: READY,
        colliders: READY,
        horizon: false,
        horizonWhole: true,
        sceneryPending: 0,
        grass: READY,
      };
      expect(isViewClear(swap, false)).toBe(true);
      expect(isViewClear(swap, true)).toBe(true);
      expect(isViewClear({ ...swap, horizonWhole: false }, false)).toBe(false);
      expect(isViewClear({ ...swap, horizonWhole: false }, true)).toBe(false);
    });

    it('ignores pending scenery and grass while walking or flying so streaming never freezes', () => {
      const streaming = {
        terrain: READY,
        colliders: READY,
        horizon: true,
        sceneryPending: 4,
        grass: { done: 2, total: 10 },
      };
      expect(isViewClear(streaming, false)).toBe(true);
      expect(isViewClear(streaming, true)).toBe(true);
    });

    it('releases travel flight immediately without waiting for grass or scenery', () => {
      const { parts, gate } = fakeParts({});
      runUntilReleased(parts, true);
      gate.hold('viagem', 1_000);
      const flightTravelParts = {
        ...parts,
        ground: {
          ...parts.ground,
          readiness: () => ({
            terrain: READY,
            colliders: { done: 0, total: 9 },
            horizon: false,
            horizonWhole: true,
            sceneryPending: 12,
            grass: { done: 0, total: 20 },
          }),
        },
      } as unknown as WorldFrameParts;
      const ticks = runUntilReleased(flightTravelParts, true);
      expect(ticks).toBe(WORLD_LOAD_LIMITS.SETTLE_TICKS - 1);
      expect(gate.holding()).toBe(false);
    });

    it('rests for a while after a loading screen that gave up', () => {
      const { parts, hold } = watchedParts(() => false);
      const gate = parts.load?.gate as unknown as { lastGiveUpMs: () => number };
      gate.lastGiveUpMs = () => 0;
      runFrames(parts, 60, 16);
      expect(hold).not.toHaveBeenCalled();
    });
  });
});
