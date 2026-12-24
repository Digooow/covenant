import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
  isInsidePlaza,
  sampleSurfaceHeight,
  worldPeriod,
  worldSpawnPosition,
} from '@covenant/shared';
import { IDLE_CHIBI_INPUT, mergeChibiInputs } from './services/chibi-locomotion.model';
import { chunkId, chunkKeyAt, chunksAround, tileHash } from './services/world-hex-chunk.model';
import { generateChunkScenery } from './services/world-scenery.model';
import { ROOTED_KINDS, SCENERY_ROOTING } from './services/world-scenery-rooting.model';
import { WorldSyncStore } from './services/world-sync.store';
import {
  TOUCH_STICK_RULES,
  WorldTouchInputStore,
  normalizeStickVector,
  stickToMoveInput,
} from './services/world-touch-input.store';
import { WorldTouchControlsComponent } from './touch-controls/world-touch-controls.component';
import {
  DEFAULT_SANDBOX_VITALS,
  toHudInventoryFromServer,
  toHudVitals,
} from './world-sandbox-hud.mappers';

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
      const ground = sampleSurfaceHeight(layout, item);
      // Árvores descem até o ponto mais baixo em volta do tronco (raiz no chão em encosta).
      expect(item.y).toBeLessThanOrEqual(ground + 1e-6);
      expect(item.y).toBeGreaterThanOrEqual(ground - SCENERY_ROOTING.MAX_SINK_M - 1e-6);
      if (!ROOTED_KINDS.has(item.kind)) expect(item.y).toBeCloseTo(ground, 6);
    }
  });

  it('spreads scenery rolls across the unit interval', () => {
    expect(tileHash(1, 2, 3)).toBe(tileHash(1, 2, 3));
    const rolls = Array.from({ length: 200 }, (_, index) => tileHash(index, index * 3, 7));
    expect(rolls.every((roll) => roll >= 0 && roll < 1)).toBe(true);
    expect(rolls.filter((roll) => roll < 0.2).length).toBeGreaterThan(0);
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
    expect(store.spawnSettled()).toBe(false);

    (store as unknown as { mapId: string }).mapId = layout.mapId;
    store.handleSpawn({ garbage: true });
    expect(store.consumeCorrection()).toBeNull();
    store.handleSpawn(spawn);
    expect(store.consumeCorrection()).toEqual({ x: 4, y: 0, z: -2 });
    expect(store.restoredPosition()).toBe(true);
    expect(store.spawnSettled()).toBe(true);
  });

  it('settles the loading screen spawn wait when the sync falls back to solo mode', () => {
    TestBed.configureTestingModule({
      providers: [WorldSyncStore, { provide: PLATFORM_ID, useValue: 'server' }],
    });
    const store = TestBed.inject(WorldSyncStore);
    const status = (store as unknown as { statusSignal: { set: (value: string) => void } })
      .statusSignal;
    status.set('connecting');
    expect(store.spawnSettled()).toBe(false);
    status.set('offline');
    expect(store.spawnSettled()).toBe(true);
    status.set('unauthenticated');
    expect(store.spawnSettled()).toBe(true);
  });
});

describe('World sandbox HUD mappers', () => {
  it('falls back to default vitals without an active character', () => {
    expect(toHudVitals(undefined)).toBe(DEFAULT_SANDBOX_VITALS);
  });

  it('maps the saved backpack with the whole stack weight per line', () => {
    const items = toHudInventoryFromServer({
      characterId: '660e8400-e29b-41d4-a716-446655440000',
      slotCount: 40,
      loadKg: 4.5,
      capacityKg: 45,
      version: 2,
      items: [
        {
          id: '880e8400-e29b-41d4-a716-446655440000',
          itemKey: 'pedra',
          name: 'Pedra',
          category: 'materialBruto',
          rarity: 'comum',
          quantity: 3,
          quality: 25,
          qualityBand: 'bom',
          durability: null,
          durabilityMax: 0,
          weightKg: 1.5,
          slotIndex: 0,
          equippedSlot: null,
        },
      ],
    });
    expect(items).toEqual([
      {
        key: '880e8400-e29b-41d4-a716-446655440000',
        name: 'Pedra',
        category: 'materialBruto',
        quantity: 3,
        weightKg: 4.5,
      },
    ]);
  });
});
