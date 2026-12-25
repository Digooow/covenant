import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorldLoadProgress } from '../../../core/engine-ports/world-sandbox.port';
import {
  WORLD_LOAD_LIMITS,
  type WorldLoadReadiness,
  createWorldLoadGate,
  maxHoldMs,
} from './world-load-gate.model';

const DONE = { done: 1, total: 1 };

function readyWorld(overrides: Partial<WorldLoadReadiness> = {}): WorldLoadReadiness {
  return {
    position: true,
    terrain: { done: 9, total: 9 },
    colliders: { done: 9, total: 9 },
    horizon: true,
    region: { done: 1089, total: 1089 },
    sceneryPending: 0,
    grass: { done: 40, total: 40 },
    textures: { done: 66, total: 66 },
    shaders: { done: 500, total: 500 },
    ...overrides,
  };
}

function mountedGate(onProgress?: (progress: WorldLoadProgress) => void) {
  const gate = createWorldLoadGate({ automated: false, startedAtMs: 0, onProgress });
  gate.markMounted('physics');
  gate.markMounted('hero');
  gate.markMounted('nature');
  return gate;
}

describe('world load gate', () => {
  afterEach(() => vi.restoreAllMocks());

  it('holds on entry and releases only after everything stays ready for a few frames', () => {
    const gate = mountedGate();
    expect(gate.holding()).toBe(true);
    expect(gate.tick(readyWorld({ terrain: { done: 3, total: 9 } }), 16)).toBe('holding');
    for (let tick = 1; tick < WORLD_LOAD_LIMITS.SETTLE_TICKS; tick += 1) {
      expect(gate.tick(readyWorld(), 16 + tick * 16)).toBe('holding');
    }
    expect(gate.tick(readyWorld(), 200)).toBe('released');
    expect(gate.holding()).toBe(false);
    expect(gate.tick(readyWorld(), 216)).toBe('idle');
    expect(gate.progress().fraction).toBe(1);
  });

  it('keeps holding while the mount stages, the spawn or the colliders are missing', () => {
    const gate = createWorldLoadGate({ automated: false, startedAtMs: 0 });
    for (let tick = 0; tick < 10; tick += 1) gate.tick(readyWorld(), tick * 16);
    expect(gate.holding()).toBe(true);
    gate.markMounted('physics');
    gate.markMounted('hero');
    gate.markMounted('nature');
    for (let tick = 0; tick < 10; tick += 1) {
      gate.tick(readyWorld({ position: false, colliders: { done: 8, total: 9 } }), 200 + tick);
    }
    expect(gate.holding()).toBe(true);
    const stages = gate.progress().stages;
    expect(stages.find((stage) => stage.id === 'position')).toMatchObject({ done: 0, total: 1 });
    expect(stages.find((stage) => stage.id === 'colliders')).toMatchObject({ done: 8, total: 9 });
  });

  it('waits for the region kept in memory around the hero before the entry opens', () => {
    const gate = mountedGate();
    const partial = readyWorld({ region: { done: 600, total: 1089 } });
    for (let tick = 0; tick < 10; tick += 1) expect(gate.tick(partial, tick * 16)).toBe('holding');
    const region = gate.progress().stages.find((stage) => stage.id === 'region');
    expect(region).toMatchObject({ label: 'Região guardada em volta', done: 600, total: 1089 });
  });

  it('counts scenery down from the largest backlog it has seen', () => {
    const gate = mountedGate();
    gate.tick(readyWorld({ sceneryPending: 20 }), 10);
    gate.tick(readyWorld({ sceneryPending: 5 }), 20);
    const scenery = gate.progress().stages.find((stage) => stage.id === 'scenery');
    expect(scenery).toMatchObject({ done: 15, total: 20 });
  });

  it('releases and warns when nothing moves for the stall window or the cap is reached', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const stalled = mountedGate();
    const stuck = readyWorld({ shaders: { done: 3, total: 4 } });
    expect(stalled.tick(stuck, 0)).toBe('holding');
    expect(stalled.tick(stuck, WORLD_LOAD_LIMITS.STALL_MS + 1)).toBe('released');
    expect(warn).toHaveBeenCalledWith('[WorldLoad] Liberado sem terminar: shaders.');
    expect(stalled.lastGiveUpMs()).toBe(WORLD_LOAD_LIMITS.STALL_MS + 1);
    expect(mountedGate().lastGiveUpMs()).toBe(Number.NEGATIVE_INFINITY);

    const automated = createWorldLoadGate({ automated: true, startedAtMs: 0 });
    let moving = 0;
    let result = 'holding';
    for (let now = 0; result === 'holding' && now < 60_000; now += 500) {
      moving += 1;
      result = automated.tick(readyWorld({ terrain: { done: moving, total: 10_000 } }), now);
    }
    expect(result).toBe('released');
    expect(maxHoldMs('entrada', true)).toBe(WORLD_LOAD_LIMITS.AUTOMATED_MAX_MS);
    automated.hold('viagem', 70_000);
    expect(automated.holding()).toBe(false);
  });

  it('holds again for a long trip and reports the reason, throttling progress events', () => {
    const onProgress = vi.fn();
    const gate = mountedGate(onProgress);
    for (let tick = 0; tick <= WORLD_LOAD_LIMITS.SETTLE_TICKS; tick += 1)
      gate.tick(readyWorld(), tick);
    expect(gate.holding()).toBe(false);
    gate.hold('viagem', 1_000);
    gate.hold('entrada', 1_001);
    expect(gate.progress().reason).toBe('viagem');
    expect(gate.progress().holding).toBe(true);
    onProgress.mockClear();
    gate.tick(readyWorld({ grass: { done: 1, total: 2 } }), 1_010);
    gate.tick(readyWorld({ grass: { done: 1, total: 2 } }), 1_020);
    expect(onProgress).toHaveBeenCalledTimes(0);
    gate.tick(readyWorld({ grass: DONE }), 1_000 + WORLD_LOAD_LIMITS.PROGRESS_EMIT_MS + 10);
    expect(onProgress).toHaveBeenCalledTimes(1);
  });

  it('reports how long the screen has been up and logs when each stage finished', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    let clock = 0;
    const gate = createWorldLoadGate({ automated: false, startedAtMs: 0, now: () => clock });
    clock = 400;
    gate.markMounted('physics');
    clock = 900;
    gate.markMounted('hero');
    gate.markMounted('nature');
    expect(gate.progress().elapsedMs).toBe(900);
    gate.tick(readyWorld({ grass: { done: 1, total: 2 } }), 5_000);
    for (let tick = 0; tick <= WORLD_LOAD_LIMITS.SETTLE_TICKS; tick += 1) {
      gate.tick(readyWorld(), 20_000 + tick * 16);
    }
    expect(gate.holding()).toBe(false);
    const line = String(info.mock.calls.at(-1)?.[0]);
    expect(line).toMatch(/^\[WorldLoad\] Entrada pronta em 20,0 s: /);
    expect(line).toContain('Física 0,4 s');
    expect(line).toContain('Grama 20,0 s');
  });
});
