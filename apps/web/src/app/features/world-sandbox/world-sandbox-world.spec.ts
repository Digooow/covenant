import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import {
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
  hexTerrainHeight,
  isInsidePlaza,
  worldPeriod,
  worldSpawnPosition,
} from '@covenant/shared';
import { IDLE_CHIBI_INPUT, mergeChibiInputs } from './services/chibi-locomotion.model';
import {
  buildChunkSurface,
  chunkId,
  chunkKeyAt,
  chunksAround,
  surfaceColorFor,
  tileHash,
} from './services/world-hex-chunk.model';
import { WORLD_SCENERY_RULES, generateChunkScenery } from './services/world-scenery.model';
import { WorldSyncStore } from './services/world-sync.store';
import {
  TOUCH_STICK_RULES,
  WorldTouchInputStore,
  normalizeStickVector,
  stickToMoveInput,
} from './services/world-touch-input.store';
import { WorldTouchControlsComponent } from './touch-controls/world-touch-controls.component';
import { DEFAULT_SANDBOX_VITALS, toHudVitals } from './world-sandbox-hud.mappers';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('World hex chunks', () => {
  const spawn = worldSpawnPosition(layout);
  const spawnKey = chunkKeyAt(layout, spawn.x, spawn.z);

  it('lists the chunks around the player nearest first', () => {
    const keys = chunksAround({ cx: 3, cz: -2 }, 2);
    expect(keys).toHaveLength(25);
    expect(keys[0]).toEqual({ cx: 3, cz: -2 });
    expect(new Set(keys.map(chunkId)).size).toBe(25);
  });

  it('builds a continuous colored lattice through the hex centers, facing up', () => {
    const surface = buildChunkSurface(layout, { cx: 7, cz: 5 });
    expect(surface.positions.length / 3).toBe((layout.chunkHexes + 1) ** 2);
    expect(surface.colors.length / 4).toBe(surface.positions.length / 3);
    expect(surface.indices).toHaveLength(layout.chunkHexes ** 2 * 6);
    const normals: number[] = [];
    VertexData.ComputeNormals(surface.positions, surface.indices, normals);
    for (let offset = 1; offset < normals.length; offset += 3) {
      expect(normals[offset]).toBeGreaterThan(0);
    }
    expect(surface.positions[1]).toBe(
      hexTerrainHeight(layout, 7 * layout.chunkHexes, 5 * layout.chunkHexes),
    );
  });

  it('stitches neighbouring chunks without seams', () => {
    const span = layout.chunkHexes + 1;
    const left = buildChunkSurface(layout, spawnKey);
    const right = buildChunkSurface(layout, { cx: spawnKey.cx + 1, cz: spawnKey.cz });
    for (let row = 0; row < span; row += 1) {
      const edge = (row * span + span - 1) * 3;
      const start = row * span * 3;
      expect(right.positions.slice(start, start + 3)).toEqual(left.positions.slice(edge, edge + 3));
    }
  });

  it('repeats the same scenery after a full lap and keeps the plaza clear', () => {
    const chunksX = layout.columns / layout.chunkHexes;
    const period = worldPeriod(layout);
    const near = { cx: spawnKey.cx + 1, cz: spawnKey.cz };
    const here = generateChunkScenery(layout, near);
    const lapped = generateChunkScenery(layout, { cx: near.cx + chunksX, cz: near.cz });
    expect(here.length).toBeGreaterThan(0);
    expect(lapped.map((item) => item.kind)).toEqual(here.map((item) => item.kind));
    expect((lapped[0]?.x ?? 0) - (here[0]?.x ?? 0)).toBeCloseTo(period.x, 3);
    for (const item of generateChunkScenery(layout, spawnKey)) {
      expect(isInsidePlaza(layout, item)).toBe(false);
      expect(item.y).toBeGreaterThan(layout.waterLevelM);
    }
  });

  it('colors the ground by height', () => {
    expect(surfaceColorFor(layout, -0.5)).not.toEqual(surfaceColorFor(layout, 0.5));
    expect(surfaceColorFor(layout, 0.5)).not.toEqual(surfaceColorFor(layout, 3));
    expect(tileHash(1, 2, 3)).toBe(tileHash(1, 2, 3));
  });

  it('spreads scenery rolls across the unit interval', () => {
    const rolls = Array.from({ length: 200 }, (_, index) => tileHash(index, index * 3, 7));
    expect(rolls.every((roll) => roll >= 0 && roll < 1)).toBe(true);
    expect(
      rolls.filter((roll) => roll < WORLD_SCENERY_RULES.TREE_CHANCE * 5).length,
    ).toBeGreaterThan(0);
  });
});

describe('World touch input', () => {
  it('normalizes and clamps the joystick vector to the pad radius', () => {
    expect(normalizeStickVector(30, 0, 60)).toEqual({ x: 0.5, y: 0 });
    const clamped = normalizeStickVector(0, -200, 50);
    expect(clamped.y).toBeCloseTo(-1);
    expect(normalizeStickVector(10, 10, 0)).toEqual({ x: 0, y: 0 });
  });

  it('maps the stick to movement, ignoring the dead zone and running at the edge', () => {
    expect(stickToMoveInput({ x: 0.05, y: 0.05 })).toEqual({ forward: 0, right: 0, run: false });
    expect(stickToMoveInput({ x: 0.3, y: -0.4 })).toEqual({ forward: 0.4, right: 0.3, run: false });
    expect(stickToMoveInput({ x: 0, y: -TOUCH_STICK_RULES.RUN_THRESHOLD }).run).toBe(true);
  });

  it('consumes jumps once and releases the stick', () => {
    const store = new WorldTouchInputStore();
    store.setStick({ x: 0, y: -0.5 });
    store.queueJump();
    expect(store.consume()).toEqual({ forward: 0.5, right: 0, run: false, jump: true });
    expect(store.consume().jump).toBe(false);
    store.releaseStick();
    expect(store.consume()).toEqual({ forward: 0, right: 0, run: false, jump: false });
  });

  it('merges keyboard and touch input with clamped axes', () => {
    const merged = mergeChibiInputs(
      { ...IDLE_CHIBI_INPUT, forward: 1, superSprint: true },
      { forward: 0.8, right: -0.4, run: true, jump: true },
    );
    expect(merged).toEqual({
      ...IDLE_CHIBI_INPUT,
      forward: 1,
      right: -0.4,
      run: true,
      jump: true,
      superSprint: true,
    });
  });
});

describe('WorldTouchControlsComponent', () => {
  function pointer(type: string, clientX: number, clientY: number): PointerEvent {
    const event = new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true });
    Object.defineProperty(event, 'pointerId', { value: 7 });
    return event as PointerEvent;
  }

  it('drives the touch store from the joystick and the jump button', () => {
    TestBed.configureTestingModule({
      imports: [WorldTouchControlsComponent],
      providers: [WorldTouchInputStore],
    });
    const fixture = TestBed.createComponent(WorldTouchControlsComponent);
    fixture.detectChanges();
    const store = TestBed.inject(WorldTouchInputStore);
    const host = fixture.nativeElement as HTMLElement;
    const pad = host.querySelector<HTMLElement>('.touch-controls__pad');
    expect(pad).not.toBeNull();
    if (!pad) return;
    pad.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);

    fixture.componentInstance.onPadDown(pointer('pointerdown', 50, 50));
    fixture.componentInstance.onPadMove(pointer('pointermove', 50, 0));
    expect(store.stick()).toEqual({ x: 0, y: -1 });
    fixture.detectChanges();
    expect(host.querySelector<HTMLElement>('.touch-controls__knob')?.style.transform).toContain(
      'translate',
    );

    fixture.componentInstance.onPadUp(pointer('pointerup', 50, 0));
    expect(store.stick()).toEqual({ x: 0, y: 0 });

    host
      .querySelector<HTMLButtonElement>('.touch-controls__jump')
      ?.dispatchEvent(pointer('pointerdown', 0, 0));
    expect(store.consume().jump).toBe(true);
  });
});

describe('WorldSyncStore spawn', () => {
  it('teleports to the server spawn only for the joined map and flags restored positions', () => {
    TestBed.configureTestingModule({
      providers: [WorldSyncStore, { provide: PLATFORM_ID, useValue: 'server' }],
    });
    const store = TestBed.inject(WorldSyncStore);
    const spawn = { mapId: layout.mapId, position: { x: 4, y: 0, z: -2 }, restored: true };

    store.handleSpawn(spawn);
    expect(store.consumeCorrection()).toBeNull();

    (store as unknown as { mapId: string }).mapId = layout.mapId;
    store.handleSpawn({ garbage: true });
    expect(store.consumeCorrection()).toBeNull();
    store.handleSpawn(spawn);
    expect(store.consumeCorrection()).toEqual({ x: 4, y: 0, z: -2 });
    expect(store.restoredPosition()).toBe(true);
  });
});

describe('World sandbox HUD mappers', () => {
  it('falls back to default vitals without an active character', () => {
    expect(toHudVitals(undefined)).toBe(DEFAULT_SANDBOX_VITALS);
  });
});
