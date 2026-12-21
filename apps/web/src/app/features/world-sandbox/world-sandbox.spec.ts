import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_SYNC_LIMITS,
  type WorldAvatarState,
  getWorldMapLayout,
  nearestImage,
  seededCharacterKitLook,
  worldPeriod,
} from '@covenant/shared';
import { WORLD_SANDBOX_MOUNTER } from '../../core/engine-ports/world-sandbox.port';
import { QualityStore } from '../../core/stores/quality.store';
import { WorldSandboxPageComponent } from './world-sandbox-page.component';
import { readChibiInput } from './services/chibi-keyboard-input';
import {
  CHIBI_MOVEMENT,
  GROUNDED_JUMP_WINDOW,
  IDLE_CHIBI_INPUT,
  advanceJumpWindow,
  airborneVerticalSpeed,
  approachPlanarVelocity,
  cameraHeadingFromAlpha,
  computeDesiredPlanarVelocity,
  locomotionPlaybackScale,
  resolveLocomotionClip,
  dampAngle,
  resolveLocomotion,
  shortestAngleDelta,
  yawFromPlanarVelocity,
} from './services/chibi-locomotion.model';
import {
  CAMERA_ROTATE_BUTTON,
  WORLD_FOLLOW_CAMERA,
  betaClearingGround,
  worldCameraInputMap,
} from './services/chibi-follow-camera';
import { LOCAL_AVATAR_LOD, REMOTE_AVATAR_LOD } from './services/local-avatar.slot';
import {
  KIT_CLIP_CADENCE,
  TRIPO_OWN_RIG_CLIP_CADENCE,
} from '../../core/engine-ports/character-kit/character-clip-cadence';
import { createRemoteAvatarsView, smoothRemoteSpeed } from './services/remote-avatars.view';
import type { CharacterKitAssets } from '../../core/engine-ports/character-kit/character-kit.assets';
import { RemoteAvatarBuffer } from './services/remote-avatar-interpolation';
import { WorldSyncStore } from './services/world-sync.store';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

function avatarState(
  seq: number,
  x: number,
  overrides?: Partial<WorldAvatarState>,
): WorldAvatarState {
  return {
    accountId: ACCOUNT_ID,
    username: 'Kael',
    mapId: 'porto-alvor',
    seq,
    position: { x, y: 0, z: 0 },
    yawRad: 0,
    locomotion: 'walk',
    serverTimeMs: seq * 100,
    ...overrides,
  };
}

describe('Chibi locomotion model', () => {
  it('maps WASD to camera-relative velocity with normalized diagonals', () => {
    const forward = computeDesiredPlanarVelocity({ ...IDLE_CHIBI_INPUT, forward: 1 }, 0);
    expect(forward.x).toBeCloseTo(0);
    expect(forward.z).toBeCloseTo(CHIBI_MOVEMENT.WALK_SPEED_MPS);

    const strafe = computeDesiredPlanarVelocity({ ...IDLE_CHIBI_INPUT, right: 1 }, Math.PI / 2);
    expect(strafe.x).toBeCloseTo(0);
    expect(strafe.z).toBeCloseTo(-CHIBI_MOVEMENT.WALK_SPEED_MPS);

    const diagonal = computeDesiredPlanarVelocity(
      { ...IDLE_CHIBI_INPUT, forward: 1, right: 1, run: true },
      0,
    );
    expect(Math.hypot(diagonal.x, diagonal.z)).toBeCloseTo(CHIBI_MOVEMENT.RUN_SPEED_MPS);
    expect(computeDesiredPlanarVelocity(IDLE_CHIBI_INPUT, 1)).toEqual({ x: 0, z: 0 });
  });

  it('keeps chibi speeds under the authoritative server ceiling', () => {
    expect(CHIBI_MOVEMENT.RUN_SPEED_MPS).toBeLessThan(WORLD_SYNC_LIMITS.MAX_RUN_SPEED_MPS);
    expect(CHIBI_MOVEMENT.WALK_SPEED_MPS).toBeLessThan(WORLD_SYNC_LIMITS.MAX_WALK_SPEED_MPS);
  });

  it('walks faster than the old run pace and super sprints well above the run', () => {
    expect(CHIBI_MOVEMENT.WALK_SPEED_MPS).toBeGreaterThan(4.9);
    expect(CHIBI_MOVEMENT.RUN_SPEED_MPS).toBeGreaterThan(CHIBI_MOVEMENT.WALK_SPEED_MPS * 1.5);
    expect(CHIBI_MOVEMENT.SPRINT_SPEED_MPS).toBeGreaterThan(CHIBI_MOVEMENT.RUN_SPEED_MPS * 1.4);
    expect(CHIBI_MOVEMENT.SPRINT_SPEED_MPS).toBeLessThan(WORLD_SYNC_LIMITS.MAX_SPRINT_SPEED_MPS);
    expect(
      resolveLocomotion({
        grounded: true,
        verticalSpeed: 0,
        planarSpeed: CHIBI_MOVEMENT.WALK_SPEED_MPS,
      }),
    ).toBe('run');
  });

  it('plays locomotion clips at the pace of the real speed and selects sprint at high speed', () => {
    const tripo = TRIPO_OWN_RIG_CLIP_CADENCE;
    expect(locomotionPlaybackScale('run', tripo.run.naturalMps, 'run', tripo)).toBe(1);
    expect(locomotionPlaybackScale('run', KIT_CLIP_CADENCE.run.naturalMps, 'run')).toBe(1);
    expect(locomotionPlaybackScale('run', 3, 'run', tripo)).toBeCloseTo(3 / tripo.run.naturalMps);
    expect(locomotionPlaybackScale('run', CHIBI_MOVEMENT.WALK_SPEED_MPS, 'run', tripo)).toBe(
      CHIBI_MOVEMENT.MAX_PLAYBACK_SCALE,
    );
    expect(locomotionPlaybackScale('run', 50)).toBe(CHIBI_MOVEMENT.MAX_PLAYBACK_SCALE);
    expect(locomotionPlaybackScale('walk', 0.1)).toBe(CHIBI_MOVEMENT.MIN_PLAYBACK_SCALE);
    expect(locomotionPlaybackScale('idle', 3)).toBe(1);
    expect(resolveLocomotionClip('walk', 1)).toBe('walk');
    expect(resolveLocomotionClip('run', CHIBI_MOVEMENT.WALK_SPEED_MPS)).toBe('run');
    expect(resolveLocomotionClip('run', CHIBI_MOVEMENT.RUN_SPEED_MPS)).toBe('sprint');
    expect(resolveLocomotionClip('run', CHIBI_MOVEMENT.SPRINT_SPEED_MPS)).toBe('sprint');
    expect(resolveLocomotionClip('jump', 5)).toBe('jump');
  });

  it('derives camera heading from ArcRotate alpha (alpha = -PI/2 looks to +Z)', () => {
    expect(cameraHeadingFromAlpha(-Math.PI / 2)).toBeCloseTo(0);
    expect(Math.abs(cameraHeadingFromAlpha(Math.PI / 2))).toBeCloseTo(Math.PI);
  });

  it('accelerates with a bounded rate and has reduced air control', () => {
    const target = { x: 0, z: 4 };
    const ground = approachPlanarVelocity({ x: 0, z: 0 }, target, 0.1, true);
    const air = approachPlanarVelocity({ x: 0, z: 0 }, target, 0.1, false);
    expect(ground.z).toBeCloseTo(CHIBI_MOVEMENT.GROUND_ACCEL_MPS2 * 0.1);
    expect(air.z).toBeLessThan(ground.z);
    expect(approachPlanarVelocity(target, target, 0.1, true)).toEqual(target);
  });

  it('launches a buffered jump inside the coyote window only once', () => {
    const airborne = { supported: false, jumpPressed: false, verticalSpeed: 0, dtSec: 0.05 };
    const leaving = advanceJumpWindow(GROUNDED_JUMP_WINDOW, airborne);
    expect(leaving.launch).toBe(false);
    expect(leaving.next.coyoteSec).toBeCloseTo(CHIBI_MOVEMENT.COYOTE_SEC - 0.05);

    const late = advanceJumpWindow(leaving.next, { ...airborne, jumpPressed: true, dtSec: 0.02 });
    expect(late.launch).toBe(true);
    expect(late.next.ascending).toBe(true);

    const rising = { ...airborne, verticalSpeed: 3 };
    const supportedWhileRising = { ...rising, supported: true, jumpPressed: true };
    expect(advanceJumpWindow(late.next, supportedWhileRising).launch).toBe(false);
  });

  it('remembers a jump pressed just before landing', () => {
    const falling = { supported: false, jumpPressed: true, verticalSpeed: -4, dtSec: 0.05 };
    const expired = advanceJumpWindow({ coyoteSec: 0, bufferSec: 0, ascending: false }, falling);
    expect(expired.launch).toBe(false);
    const landed = advanceJumpWindow(expired.next, {
      ...falling,
      supported: true,
      jumpPressed: false,
    });
    expect(landed.launch).toBe(true);
  });

  it('falls faster than it rises and caps fall speed under the server limit', () => {
    expect(airborneVerticalSpeed(2, 0.1)).toBeCloseTo(2 - CHIBI_MOVEMENT.RISE_GRAVITY_MPS2 * 0.1);
    expect(airborneVerticalSpeed(-2, 0.1)).toBeCloseTo(-2 - CHIBI_MOVEMENT.FALL_GRAVITY_MPS2 * 0.1);
    expect(airborneVerticalSpeed(-50, 1)).toBe(-CHIBI_MOVEMENT.MAX_FALL_SPEED_MPS);
    expect(CHIBI_MOVEMENT.MAX_FALL_SPEED_MPS).toBeLessThan(
      WORLD_SYNC_LIMITS.MAX_VERTICAL_SPEED_MPS,
    );
  });

  it('lifts the orbit camera above the ground without touching free angles', () => {
    const pose = { alpha: -Math.PI / 2, beta: 1.45, radius: 9, target: { x: 0, y: 1, z: 0 } };
    expect(betaClearingGround(pose, () => -5)).toBeCloseTo(pose.beta);
    const lifted = betaClearingGround(pose, () => 2);
    const eyeY = pose.target.y + pose.radius * Math.cos(lifted);
    expect(eyeY).toBeCloseTo(2 + WORLD_FOLLOW_CAMERA.GROUND_CLEARANCE_M);
    expect(betaClearingGround(pose, () => 50)).toBe(WORLD_FOLLOW_CAMERA.MIN_BETA_RAD);
  });

  it('rotates the camera with the right mouse button and leaves the left one free', () => {
    const desktop = worldCameraInputMap(false);
    expect(desktop).toContainEqual({
      source: 'pointer',
      button: CAMERA_ROTATE_BUTTON.MOUSE,
      interaction: 'rotate',
    });
    expect(desktop).toContainEqual({
      source: 'pointer',
      button: CAMERA_ROTATE_BUTTON.MOUSE_ALTERNATE,
      interaction: 'rotate',
    });
    expect(desktop.some((entry) => entry.source === 'pointer' && entry.button === 0)).toBe(false);
    expect(desktop.some((entry) => entry.interaction === 'pan')).toBe(false);
    expect(worldCameraInputMap(true)).toContainEqual({
      source: 'pointer',
      button: CAMERA_ROTATE_BUTTON.TOUCH,
      interaction: 'rotate',
    });
  });

  it('turns through the shortest arc and keeps yaw when nearly stopped', () => {
    expect(shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2);
    const yaw = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 1_000, 1);
    expect(Math.abs(shortestAngleDelta(yaw, -Math.PI + 0.1))).toBeLessThan(1e-6);
    expect(yawFromPlanarVelocity({ x: 0.01, z: 0 }, 1.2)).toBeCloseTo(1.2);
    expect(yawFromPlanarVelocity({ x: 1, z: 0 }, 0)).toBeCloseTo(Math.PI / 2);
  });

  it('resolves locomotion states for sync and animation', () => {
    expect(resolveLocomotion({ grounded: true, verticalSpeed: 0, planarSpeed: 0 })).toBe('idle');
    expect(resolveLocomotion({ grounded: true, verticalSpeed: 0, planarSpeed: 1.5 })).toBe('walk');
    expect(resolveLocomotion({ grounded: true, verticalSpeed: 0, planarSpeed: 3.8 })).toBe('run');
    expect(resolveLocomotion({ grounded: false, verticalSpeed: 2, planarSpeed: 0 })).toBe('jump');
    expect(resolveLocomotion({ grounded: false, verticalSpeed: -2, planarSpeed: 0 })).toBe('fall');
  });

  it('reads keyboard codes into input', () => {
    const input = readChibiInput(new Set(['KeyW', 'ArrowLeft', 'ShiftLeft']), true);
    expect(input).toEqual({ ...IDLE_CHIBI_INPUT, forward: 1, right: -1, run: true, jump: true });
    expect(readChibiInput(new Set(['KeyW', 'KeyS']), false).forward).toBe(0);
  });

  it('estimates remote speed smoothly from travelled distance', () => {
    expect(smoothRemoteSpeed(2, 1, 0)).toBe(2);
    expect(smoothRemoteSpeed(0, 0.5, 0.5)).toBeCloseTo(1);
    const partial = smoothRemoteSpeed(0, 0.06, 0.016);
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(0.06 / 0.016);
  });

  it('loads the seeded remote character kit only once while it is pending', () => {
    const load = vi.fn<(url: string) => Promise<never>>(() => new Promise<never>(() => undefined));
    const assets = { load, scene: {} } as unknown as CharacterKitAssets;
    const view = createRemoteAvatarsView(assets);
    const remote = {
      accountId: ACCOUNT_ID,
      username: 'remota',
      position: { x: 0, y: 0, z: 0 },
      yawRad: 0,
      locomotion: 'walk',
    } as const;
    view.render([remote], false);
    const firstBatch = load.mock.calls.length;
    view.render([remote], false);
    expect(firstBatch).toBeGreaterThan(2);
    expect(load).toHaveBeenCalledTimes(firstBatch);
    expect(load).toHaveBeenCalledWith('/assets/game/models/kit/chr_kit_animations_base.glb');
    const loaded = load.mock.calls.map(([url]) => url);
    expect(loaded.some((url) => url.includes('/kit/world/'))).toBe(true);
    expect(loaded.some((url) => url.includes('/kit/studio/'))).toBe(false);
    expect(LOCAL_AVATAR_LOD).toBe('studio');
    expect(REMOTE_AVATAR_LOD).toBe('world');
    expect(seededCharacterKitLook(ACCOUNT_ID)).toEqual(seededCharacterKitLook(ACCOUNT_ID));
    view.dispose();
  });
});

describe('RemoteAvatarBuffer (interpolação)', () => {
  it('interpolates between buffered samples rendered in the past', () => {
    const buffer = new RemoteAvatarBuffer(100);
    expect(buffer.sample(0)).toBeNull();
    buffer.push(avatarState(1, 0), 1_000);
    buffer.push(avatarState(2, 2, { yawRad: Math.PI - 0.1 }), 1_100);
    buffer.push(avatarState(3, 4, { yawRad: -Math.PI + 0.1 }), 1_200);

    expect(buffer.sample(1_000)?.position.x).toBe(0);
    expect(buffer.sample(1_150)?.position.x).toBeCloseTo(1);
    const wrapped = buffer.sample(1_250);
    expect(wrapped?.position.x).toBeCloseTo(3);
    expect(Math.abs(wrapped?.yawRad ?? 0)).toBeCloseTo(Math.PI);
    expect(buffer.sample(5_000)?.position.x).toBe(4);
  });

  it('keeps a remote avatar continuous when it crosses the world seam', () => {
    const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
    const half = worldPeriod(layout).x / 2;
    const buffer = new RemoteAvatarBuffer(100, (previous, next) =>
      nearestImage(layout, previous, next),
    );
    buffer.push(avatarState(1, half - 1), 1_000);
    buffer.push(avatarState(2, -half + 1), 1_100);
    expect(buffer.sample(1_150)?.position.x).toBeCloseTo(half, 3);
  });

  it('drops replayed or out-of-order sequences', () => {
    const buffer = new RemoteAvatarBuffer(0);
    expect(buffer.push(avatarState(5, 1), 0)).toBe(true);
    expect(buffer.push(avatarState(4, 9), 10)).toBe(false);
    expect(buffer.sample(20)?.position.x).toBe(1);
  });
});

describe('WorldSyncStore', () => {
  function createStore(): WorldSyncStore {
    TestBed.configureTestingModule({
      providers: [WorldSyncStore, { provide: PLATFORM_ID, useValue: 'server' }],
    });
    return TestBed.inject(WorldSyncStore);
  }

  it('applies snapshots, peer states and departures with schema validation and mapId filter', () => {
    TestBed.configureTestingModule({
      providers: [WorldSyncStore, { provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const store = TestBed.inject(WorldSyncStore);
    vi.spyOn(
      store as unknown as { openSocket: () => Promise<void> },
      'openSocket',
    ).mockResolvedValue(undefined);
    store.connect('porto-alvor');

    store.handleSnapshot({ mapId: 'atlas', serverTimeMs: 1, avatars: [avatarState(1, 9)] }, 0);
    expect(store.remoteCount()).toBe(0);

    store.handleSnapshot(
      { mapId: 'porto-alvor', serverTimeMs: 1, avatars: [avatarState(1, 3)] },
      0,
    );
    expect(store.remoteCount()).toBe(1);
    expect(store.sampleRemoteAvatars(10_000)[0]?.position.x).toBe(3);

    store.handleSnapshot({ garbage: true });
    expect(store.remoteCount()).toBe(1);

    store.handleAvatarLeft({ accountId: ACCOUNT_ID, mapId: 'atlas' });
    expect(store.remoteCount()).toBe(1);

    store.handleAvatarLeft({ accountId: ACCOUNT_ID, mapId: 'porto-alvor' });
    expect(store.remoteCount()).toBe(0);
    expect(store.sampleRemoteAvatars(0)).toEqual([]);
  });

  it('queues server corrections once and stays idle outside the browser', () => {
    const store = createStore();
    store.handleCorrection({ seq: 1, position: { x: 1, y: 0, z: 2 } });
    expect(store.consumeCorrection()).toEqual({ x: 1, y: 0, z: 2 });
    expect(store.consumeCorrection()).toBeNull();

    store.connect('porto-alvor');
    expect(store.status()).toBe('idle');
    store.handleAvatarState(avatarState(1, 0));
    expect(store.remoteCount()).toBe(0);
  });

  it('computes real RTT from echoed clientSentMs on world:pong and ignores invalid samples', () => {
    const store = createStore();
    expect(store.readNetworkMetrics().latencyMs).toBeNull();

    store.handlePong({ clientSentMs: 100, serverTimeMs: 999_999 }, 142.4);
    expect(store.readNetworkMetrics().latencyMs).toBe(42);

    store.handlePong({ clientSentMs: 200, serverTimeMs: 1 }, 150);
    expect(store.readNetworkMetrics().latencyMs).toBe(42);

    store.handlePong({ clientSentMs: 0, serverTimeMs: 1 }, 90_000);
    expect(store.readNetworkMetrics().latencyMs).toBe(42);
  });
});

describe('WorldSandboxPageComponent', () => {
  it('mounts SandboxHudComponent over the 3D container and records hotbar activations', () => {
    TestBed.configureTestingModule({
      imports: [WorldSandboxPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: QualityStore,
          useValue: {
            tier: () => 'BALANCED',
            reducedMotion: () => false,
            profile: () => ({ webgl2Supported: false }),
          },
        },
        { provide: WORLD_SANDBOX_MOUNTER, useValue: () => Promise.reject(new Error('not used')) },
      ],
    });

    const fixture = TestBed.createComponent(WorldSandboxPageComponent);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).verify();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('cov-sandbox-hud')).not.toBeNull();
    expect(host.querySelector('.hud-vitals__name')?.textContent).toContain('Viajante Livre');

    fixture.componentInstance.onHotbarSlotActivated(2);
    fixture.detectChanges();
    expect(fixture.componentInstance.hudJournal()[0]?.title).toBe('Atalho 3');

    expect(host.querySelector('.world-sandbox__controls [aria-pressed]')).toBeNull();
    expect(host.querySelector('.world-sandbox__reset')?.textContent).toContain('Recentrar câmera');
    expect(host.querySelector('.world-sandbox__hint')?.textContent).toContain(
      '1× para, 2× recentra',
    );
  });
});
