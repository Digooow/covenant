import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_SYNC_LIMITS,
  type WorldAvatarState,
  getWorldMapLayout,
  resolveTeleportLanding,
  worldPeriod,
  worldSpawnPosition,
} from '@covenant/shared';
import { AuthStore } from '../../../core/stores/auth.store';
import { RemoteAvatarBuffer } from '../services/remote-avatar-interpolation';
import { createPausableInput } from '../services/world-session-suspension';
import { WorldSyncStore } from '../services/world-sync.store';
import {
  ATLAS_MAP_TOGGLE_CODE,
  WorldAtlasMapLauncherComponent,
} from './world-atlas-map-launcher.component';
import { WorldAtlasMapComponent } from './world-atlas-map.component';
import { AtlasMapPainter } from './world-atlas-map.painter';
import {
  ATLAS_MAP_CONFIG,
  AtlasMapRaster,
  AtlasMapRasterCache,
  atlasFractionOf,
  atlasPointAt,
  nearbyAtlasView,
  worldAtlasView,
} from './world-atlas-map.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const spawn = worldSpawnPosition(layout);
const ACCOUNT_ID = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';

function remoteState(seq: number, x: number): WorldAvatarState {
  return {
    accountId: ACCOUNT_ID,
    username: 'viajante',
    mapId: layout.mapId,
    seq,
    position: { x, y: 0, z: 0 },
    yawRad: 0,
    locomotion: 'walk',
    serverTimeMs: seq,
  };
}

function createSyncStore(): WorldSyncStore {
  TestBed.configureTestingModule({
    providers: [WorldSyncStore, { provide: PLATFORM_ID, useValue: 'server' }],
  });
  const store = TestBed.inject(WorldSyncStore);
  (store as unknown as { mapId: string }).mapId = layout.mapId;
  return store;
}

describe('Atlas map model', () => {
  it('maps fractions to world points and back, wrapping across the seam', () => {
    const view = worldAtlasView(layout);
    expect(view.sizeM).toBe(Math.min(worldPeriod(layout).x, worldPeriod(layout).z));
    const point = atlasPointAt(view, { u: 0.25, v: 0.75 });
    const fraction = atlasFractionOf(layout, view, point);
    expect(fraction?.u).toBeCloseTo(0.25, 6);
    expect(fraction?.v).toBeCloseTo(0.75, 6);

    const shifted = { x: point.x + worldPeriod(layout).x, z: point.z };
    expect(atlasFractionOf(layout, view, shifted)?.u).toBeCloseTo(0.25, 6);

    const nearby = nearbyAtlasView({ x: 0, z: 0 });
    expect(atlasFractionOf(layout, nearby, { x: nearby.sizeM, z: 0 })).toBeNull();
    expect(atlasPointAt(nearby, { u: 0.5, v: 0 })).toEqual({ x: 0, z: nearby.sizeM / 2 });
  });

  it('paints progressively within the time budget until done', () => {
    const raster = new AtlasMapRaster(layout, { ...nearbyAtlasView(spawn), pixels: 8 });
    let now = 0;
    const clock = () => {
      now += 1;
      return now;
    };
    raster.paint(1, clock);
    expect(raster.progress).toBeCloseTo(ATLAS_MAP_CONFIG.CLOCK_CHECK_EVERY_PIXELS / 64, 6);
    expect(raster.done).toBe(false);
    raster.paint(Number.POSITIVE_INFINITY, clock);
    expect(raster.done).toBe(true);
    expect(raster.rgba[3]).toBe(ATLAS_MAP_CONFIG.OPAQUE);
  });

  it('caches the world raster and re-centres the nearby one only when the player leaves it', () => {
    const cache = new AtlasMapRasterCache(layout);
    const world = cache.rasterFor('mundo', null);
    expect(cache.rasterFor('arredores', null)).toBe(world);
    const nearby = cache.rasterFor('arredores', { x: 0, z: 0 });
    expect(cache.rasterFor('arredores', { x: 50, z: -50 })).toBe(nearby);
    expect(cache.rasterFor('arredores', { x: 900, z: 0 })).not.toBe(nearby);
  });
});

describe('WorldAtlasMapComponent', () => {
  it('shows the player, peers and the plaza, describes the terrain and emits teleports', () => {
    const fixture = TestBed.createComponent(WorldAtlasMapComponent);
    fixture.componentRef.setInput('layout', layout);
    fixture.componentRef.setInput('player', { x: spawn.x + 40, z: spawn.z });
    fixture.componentRef.setInput('peers', [{ name: 'outro', point: { x: spawn.x, z: spawn.z } }]);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.atlas-map__title')?.textContent).toContain(layout.displayName);
    expect(host.querySelector('.atlas-map__marker--player')).not.toBeNull();
    expect(host.querySelector('.atlas-map__marker--spawn')).not.toBeNull();
    expect(host.querySelectorAll('.atlas-map__marker--peer')).toHaveLength(1);

    const surface = host.querySelector<HTMLButtonElement>('.atlas-map__surface');
    if (!surface) throw new Error('missing map surface');
    surface.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    const targets: { x: number; z: number }[] = [];
    fixture.componentInstance.teleport.subscribe((target) => targets.push(target));
    surface.dispatchEvent(new MouseEvent('click', { clientX: 50, clientY: 50, bubbles: true }));
    expect(targets[0]?.x).toBeCloseTo(spawn.x, 6);
    expect(targets[0]?.z).toBeCloseTo(spawn.z, 6);

    surface.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 50 }));
    expect(fixture.componentInstance.hoverLabel()).toContain('· x ');
    fixture.componentInstance.onMapLeave();
    expect(fixture.componentInstance.hoverLabel()).toBeNull();

    fixture.componentInstance.viewKind.set('arredores');
    fixture.detectChanges();
    expect(fixture.componentInstance.raster().view.kind).toBe('arredores');
  });

  it('turns the player dot into an arrow pointing where the hero faces (north = up)', async () => {
    let facingRad = 0;
    const fixture = TestBed.createComponent(WorldAtlasMapComponent);
    fixture.componentRef.setInput('layout', layout);
    fixture.componentRef.setInput('player', { x: spawn.x, z: spawn.z });
    fixture.componentRef.setInput('readHeading', () => ({ cameraRad: 0, facingRad }));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.atlas-map__marker--player')).not.toBeNull();

    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    facingRad = Math.PI / 2;
    await nextFrame();
    await nextFrame();
    fixture.detectChanges();
    const arrow = host.querySelector<HTMLElement>('.atlas-map__arrow');
    expect(host.querySelector('.atlas-map__marker--player')).toBeNull();
    expect(arrow?.style.transform).toBe('translate(-50%, -50%) rotate(90deg)');

    facingRad = Math.PI;
    await nextFrame();
    await nextFrame();
    fixture.detectChanges();
    expect(arrow?.style.transform).toBe('translate(-50%, -50%) rotate(180deg)');
  });
});

describe('WorldAtlasMapLauncherComponent', () => {
  function createLauncher(isAdmin: boolean) {
    TestBed.configureTestingModule({
      providers: [
        WorldSyncStore,
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: AuthStore, useValue: { isAdmin: signal(isAdmin) } },
      ],
    });
    const fixture = TestBed.createComponent(WorldAtlasMapLauncherComponent);
    fixture.componentRef.setInput('layout', layout);
    fixture.componentRef.setInput('locate', () => ({ x: spawn.x, z: spawn.z }));
    fixture.detectChanges();
    return fixture;
  }

  it('stays hidden for players', () => {
    const fixture = createLauncher(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('button')).toBeNull();
    fixture.componentInstance.onKeydown(
      new KeyboardEvent('keydown', { code: ATLAS_MAP_TOGGLE_CODE }),
    );
    expect(fixture.componentInstance.open()).toBe(false);
  });

  it('opens with M for admins, ignores typing, and teleports through the sync store', () => {
    const fixture = createLauncher(true);
    const launcher = fixture.componentInstance;
    const input = document.createElement('input');
    document.body.append(input);
    input.dispatchEvent(
      new KeyboardEvent('keydown', { code: ATLAS_MAP_TOGGLE_CODE, bubbles: true }),
    );
    input.remove();
    expect(launcher.open()).toBe(false);
    launcher.onKeydown(new KeyboardEvent('keydown', { code: ATLAS_MAP_TOGGLE_CODE }));
    expect(launcher.open()).toBe(true);
    expect(launcher.player()).toEqual({ x: spawn.x, z: spawn.z });
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('cov-world-atlas-map'),
    ).not.toBeNull();

    launcher.onKeydown(
      new KeyboardEvent('keydown', { code: ATLAS_MAP_TOGGLE_CODE, ctrlKey: true }),
    );
    expect(launcher.open()).toBe(true);

    const sync = TestBed.inject(WorldSyncStore);
    (sync as unknown as { mapId: string }).mapId = layout.mapId;
    launcher.onTeleport({ x: 120, z: -80 });
    expect(launcher.open()).toBe(false);
    expect(sync.consumeTeleport()).toEqual(resolveTeleportLanding(layout, { x: 120, z: -80 }));
  });
});

describe('Teleport sync', () => {
  it('lands locally when offline and accepts only the server arrival for the joined map', () => {
    const store = createSyncStore();
    store.requestTeleport({ x: 10, z: 20 });
    expect(store.consumeTeleport()).toEqual(resolveTeleportLanding(layout, { x: 10, z: 20 }));
    expect(store.consumeTeleport()).toBeNull();

    store.handleCorrection({ seq: 1, position: { x: 1, y: 0, z: 1 } });
    store.handleTeleported({ mapId: 'outro-mapa', seq: 7, position: { x: 5, y: 1, z: 5 } });
    store.handleTeleported({ garbage: true });
    expect(store.consumeTeleport()).toBeNull();
    store.handleTeleported({ mapId: layout.mapId, seq: 7, position: { x: 5, y: 1, z: 5 } });
    expect(store.consumeTeleport()).toEqual({ x: 5, y: 1, z: 5 });
    expect(store.consumeCorrection()).toBeNull();
  });

  it('snaps remote avatars that teleport instead of sliding across the map', () => {
    const buffer = new RemoteAvatarBuffer(100);
    buffer.push(remoteState(1, 0), 1_000);
    buffer.push(remoteState(2, WORLD_SYNC_LIMITS.TELEPORT_SNAP_DISTANCE_M * 4), 1_100);
    expect(buffer.sample(1_150)?.position.x).toBe(WORLD_SYNC_LIMITS.TELEPORT_SNAP_DISTANCE_M * 4);
  });

  it('re-binds live input after a teleport but never while paused', () => {
    const bind = vi.fn(() => ({ read: () => 1, dispose: vi.fn() }));
    const input = createPausableInput(bind, 0);
    input.reset();
    expect(bind).toHaveBeenCalledTimes(2);
    input.pause();
    input.reset();
    expect(bind).toHaveBeenCalledTimes(2);
    expect(input.read()).toBe(0);
  });
});

describe('AtlasMapPainter', () => {
  class FakeWorker extends EventTarget {
    readonly requests: unknown[] = [];
    readonly terminate = vi.fn();
    postMessage(request: unknown): void {
      this.requests.push(request);
    }
  }

  it('fills the raster from worker slices and resumes where it stopped', () => {
    const worker = new FakeWorker();
    const painter = new AtlasMapPainter(() => worker as unknown as Worker);
    const raster = new AtlasMapRaster(layout, { ...nearbyAtlasView(spawn), pixels: 2 });
    const frames = vi.fn();
    const queued: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
      queued.push(callback);
      return queued.length;
    });
    const flush = () => queued.splice(0).forEach((callback) => callback(0));
    painter.start(raster, frames);
    expect(worker.requests[0]).toEqual({
      mapId: layout.mapId,
      view: raster.view,
      fromPixel: 0,
      toPixel: 4,
    });
    const half = new Uint8ClampedArray(2 * ATLAS_MAP_CONFIG.RGBA_STRIDE).fill(9);
    worker.dispatchEvent(new MessageEvent('message', { data: { start: 0, rgba: half } }));
    expect(raster.progress).toBe(0.5);
    flush();
    worker.dispatchEvent(new MessageEvent('message', { data: { start: 2, rgba: half } }));
    expect(raster.done).toBe(true);
    expect(worker.terminate).toHaveBeenCalled();
    flush();
    expect(frames).toHaveBeenCalledTimes(3);
    painter.stop();
    vi.restoreAllMocks();
  });

  it('splits the map into bands painted by several workers at once, in any order', () => {
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 1);
    const workers = [0, 1, 2, 3].map(() => new FakeWorker());
    let spawned = 0;
    const painter = new AtlasMapPainter(() => workers[spawned++] as unknown as Worker, 4);
    const raster = new AtlasMapRaster(layout, { ...nearbyAtlasView(spawn), pixels: 128 });
    painter.start(raster, vi.fn());
    const bands = workers.map(
      (worker) => worker.requests[0] as { fromPixel: number; toPixel: number },
    );
    expect(bands.map((band) => [band.fromPixel, band.toPixel])).toEqual([
      [0, 4096],
      [4096, 8192],
      [8192, 12288],
      [12288, 16384],
    ]);
    for (const index of [2, 0, 3, 1]) {
      const band = bands[index] ?? { fromPixel: 0, toPixel: 0 };
      const rgba = new Uint8ClampedArray(
        (band.toPixel - band.fromPixel) * ATLAS_MAP_CONFIG.RGBA_STRIDE,
      );
      workers[index]?.dispatchEvent(
        new MessageEvent('message', { data: { start: band.fromPixel, rgba } }),
      );
      expect(workers[index]?.terminate).toHaveBeenCalled();
    }
    expect(raster.done).toBe(true);
    painter.stop();
    vi.restoreAllMocks();
  });

  it('falls back to the main thread when workers are unavailable or fail', () => {
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    const raster = new AtlasMapRaster(layout, { ...nearbyAtlasView(spawn), pixels: 4 });
    new AtlasMapPainter(() => null).start(raster, vi.fn());
    expect(raster.done).toBe(true);

    const worker = new FakeWorker();
    const retry = new AtlasMapRaster(layout, { ...nearbyAtlasView(spawn), pixels: 4 });
    new AtlasMapPainter(() => worker as unknown as Worker).start(retry, vi.fn());
    worker.dispatchEvent(new Event('error'));
    expect(retry.done).toBe(true);
    vi.restoreAllMocks();
  });
});
