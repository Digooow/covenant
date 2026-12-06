import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { IDLE_CHIBI_INPUT, mergeChibiInputs } from './services/chibi-locomotion.model';
import {
  WORLD_SCENERY_RULES,
  createSeededRandom,
  generateBoundaryPosts,
  generateWorldScenery,
} from './services/world-scenery.model';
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

describe('World scenery model', () => {
  it('produces a deterministic seeded sequence', () => {
    const first = createSeededRandom(4.2);
    const second = createSeededRandom(4.2);
    const values = [first(), first(), first()];
    expect([second(), second(), second()]).toEqual(values);
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  it('scatters the same trees and rocks for every player, away from spawn and the edge', () => {
    const scenery = generateWorldScenery(layout);
    expect(generateWorldScenery(layout)).toEqual(scenery);
    const trees = scenery.filter((item) => item.kind === 'tree');
    expect(trees.length).toBeGreaterThan(WORLD_SCENERY_RULES.TREE_COUNT / 2);
    for (const item of scenery) {
      const radius = Math.hypot(item.x, item.z);
      expect(radius).toBeGreaterThan(layout.flatCoreRadiusM);
      expect(radius).toBeLessThan(layout.playableRadiusM);
      expect(item.y).toBeGreaterThanOrEqual(layout.waterLevelM);
    }
  });

  it('closes the playable area with a ring of overlapping boundary segments', () => {
    const posts = generateBoundaryPosts(layout);
    expect(posts).toHaveLength(WORLD_SCENERY_RULES.BOUNDARY_SEGMENTS);
    const circumference = 2 * Math.PI * layout.playableRadiusM;
    const covered = posts.reduce((total, post) => total + post.lengthM, 0);
    expect(covered).toBeGreaterThan(circumference);
    expect(Math.hypot(posts[0]?.x ?? 0, posts[0]?.z ?? 0)).toBeCloseTo(layout.playableRadiusM);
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
    expect(store.consume()).toEqual({ ...IDLE_CHIBI_INPUT });
  });

  it('merges keyboard and touch input with clamped axes', () => {
    const merged = mergeChibiInputs(
      { forward: 1, right: 0, run: false, jump: false },
      { forward: 0.8, right: -0.4, run: true, jump: true },
    );
    expect(merged).toEqual({ forward: 1, right: -0.4, run: true, jump: true });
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
