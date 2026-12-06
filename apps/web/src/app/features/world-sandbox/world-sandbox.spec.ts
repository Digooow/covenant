import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WORLD_SYNC_LIMITS, type WorldAvatarState } from '@covenant/shared';
import { readChibiInput } from './services/chibi-keyboard-input';
import {
  CHIBI_MOVEMENT,
  IDLE_CHIBI_INPUT,
  approachPlanarVelocity,
  cameraHeadingFromAlpha,
  computeDesiredPlanarVelocity,
  dampAngle,
  resolveLocomotion,
  shortestAngleDelta,
  yawFromPlanarVelocity,
} from './services/chibi-locomotion.model';
import { computeChibiPose } from './services/chibi-pose.model';
import { DEFAULT_CHIBI_APPEARANCE } from '@covenant/shared';
import {
  CHIBI_TINTED_MATERIALS,
  chibiNodeBaseName,
  chibiTintHexByMaterial,
  chibiVariantVisibility,
  hexToRgbUnit,
} from './services/chibi-appearance.model';
import { bindChibiKeyboardInput } from './services/chibi-keyboard-input';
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
      { forward: 1, right: 1, run: true, jump: false },
      0,
    );
    expect(Math.hypot(diagonal.x, diagonal.z)).toBeCloseTo(CHIBI_MOVEMENT.RUN_SPEED_MPS);
    expect(computeDesiredPlanarVelocity(IDLE_CHIBI_INPUT, 1)).toEqual({ x: 0, z: 0 });
  });

  it('keeps chibi speeds under the authoritative server ceiling', () => {
    expect(CHIBI_MOVEMENT.RUN_SPEED_MPS).toBeLessThan(WORLD_SYNC_LIMITS.MAX_RUN_SPEED_MPS);
    expect(CHIBI_MOVEMENT.WALK_SPEED_MPS).toBeLessThan(WORLD_SYNC_LIMITS.MAX_WALK_SPEED_MPS);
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

  it('reads keyboard codes into input and softens poses with reduced motion', () => {
    const input = readChibiInput(new Set(['KeyW', 'ArrowLeft', 'ShiftLeft']), true);
    expect(input).toEqual({ forward: 1, right: -1, run: true, jump: true });
    expect(readChibiInput(new Set(['KeyW', 'KeyS']), false).forward).toBe(0);

    const full = computeChibiPose('run', 0.13, false);
    const soft = computeChibiPose('run', 0.13, true);
    expect(Math.abs(soft.limbSwingRad)).toBeLessThan(Math.abs(full.limbSwingRad));
    expect(computeChibiPose('jump', 1, false).squashY).toBeGreaterThan(1);
  });

  it('lets Space activate focused buttons without queueing a jump', () => {
    const keyboard = bindChibiKeyboardInput(globalThis.window);
    const button = document.createElement('button');
    document.body.append(button);
    const onButton = new KeyboardEvent('keydown', {
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    button.dispatchEvent(onButton);
    expect(onButton.defaultPrevented).toBe(false);
    expect(keyboard.consume().jump).toBe(false);

    globalThis.window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    expect(keyboard.consume().jump).toBe(true);
    keyboard.dispose();
    button.remove();
  });
});

describe('Chibi appearance model (kit modular)', () => {
  it('shows only the chosen face and hair variant groups', () => {
    const appearance = {
      ...DEFAULT_CHIBI_APPEARANCE,
      faceStyle: 'calm',
      hairStyle: 'braid',
    } as const;
    expect(chibiVariantVisibility('face_calm', appearance)).toBe(true);
    expect(chibiVariantVisibility('face_bright', appearance)).toBe(false);
    expect(chibiVariantVisibility('hair_braid', appearance)).toBe(true);
    expect(chibiVariantVisibility('hair_short', appearance)).toBe(false);
    expect(chibiVariantVisibility('face_calm_iris', appearance)).toBeNull();
    expect(chibiVariantVisibility('chibi_head', appearance)).toBeNull();
  });

  it('maps appearance colors onto the tintable kit materials', () => {
    const tints = chibiTintHexByMaterial({ ...DEFAULT_CHIBI_APPEARANCE, skinTone: 'porcelain' });
    expect(tints.get(CHIBI_TINTED_MATERIALS.skin)).toBe('#f1c9a5');
    expect(tints.size).toBe(Object.keys(CHIBI_TINTED_MATERIALS).length);
    expect(hexToRgbUnit('#ff0000')).toEqual([1, 0, 0]);
    expect(chibiNodeBaseName('remote-abc:chibi_arm_l')).toBe('chibi_arm_l');
    expect(chibiNodeBaseName('chibi_root')).toBe('chibi_root');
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

  it('applies snapshots, peer states and departures with schema validation', () => {
    const store = createStore();
    store.handleSnapshot(
      { mapId: 'porto-alvor', serverTimeMs: 1, avatars: [avatarState(1, 3)] },
      0,
    );
    expect(store.remoteCount()).toBe(1);
    expect(store.sampleRemoteAvatars(10_000)[0]?.position.x).toBe(3);

    store.handleSnapshot({ garbage: true });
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
});
