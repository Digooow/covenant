import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import {
  type MutableOrbitPose,
  type OrbitCameraState,
  WORLD_FOLLOW_CAMERA,
  clearOrbitFromGround,
  worldFollowMaxRadiusM,
} from './chibi-follow-camera';
import {
  CAMERA_CLEARANCE,
  type OrbitZoomState,
  TRUNK_CLEARANCE,
  type TrunkReader,
  createOrbitClearanceCache,
  invalidateOrbitClearance,
  radiusClearingGround,
  radiusClearingTrunks,
  recordOrbitClearance,
  shouldRefreshOrbitClearance,
  trackUserZoom,
} from './world-camera-clearance.model';

const LIMITS = {
  clearanceM: WORLD_FOLLOW_CAMERA.GROUND_CLEARANCE_M,
  minRadiusM: CAMERA_CLEARANCE.MIN_RADIUS_M,
} as const;
const FLAT = () => 0;
const TARGET = { x: 0, y: WORLD_FOLLOW_CAMERA.TARGET_HEIGHT_M, z: 0 };

function eyeHeight(beta: number, radius: number): number {
  return TARGET.y + radius * Math.cos(beta);
}

function orbitCamera(beta: number, radius: number): OrbitCameraState {
  return { alpha: -Math.PI / 2, beta, radius, target: new Vector3(TARGET.x, TARGET.y, TARGET.z) };
}

function freshPose(camera: OrbitCameraState): MutableOrbitPose {
  return { alpha: camera.alpha, beta: camera.beta, radius: camera.radius, target: camera.target };
}

describe('World camera ground clearance', () => {
  it('lets the camera look almost straight up and almost straight down', () => {
    expect(WORLD_FOLLOW_CAMERA.MAX_BETA_RAD).toBeGreaterThan(Math.PI - 0.1);
    expect(WORLD_FOLLOW_CAMERA.MIN_BETA_RAD).toBeLessThan(0.05);
  });

  it('keeps the full distance when nothing is in the way', () => {
    const pose = { alpha: 0, beta: 1, radius: 9, target: TARGET };
    expect(radiusClearingGround(pose, FLAT, LIMITS)).toBe(9);
  });

  it('pulls the camera toward the character when it looks up from below the horizon', () => {
    const beta = 2.4;
    const pose = { alpha: 0, beta, radius: 9, target: TARGET };
    const radius = radiusClearingGround(pose, FLAT, LIMITS);
    expect(radius).toBeLessThan(1.5);
    expect(eyeHeight(beta, radius)).toBeGreaterThanOrEqual(LIMITS.clearanceM - 1e-6);
  });

  it('stops in front of a slope that rises between the character and the camera', () => {
    const ridge = (x: number) => (x > 4 ? 10 : 0);
    const pose = { alpha: 0, beta: 1.4, radius: 12, target: TARGET };
    const radius = radiusClearingGround(pose, ridge, LIMITS);
    expect(radius * Math.sin(1.4)).toBeLessThanOrEqual(4.01);
    expect(radius).toBeGreaterThan(3);
  });

  it('remembers the player zoom while the ground shortens the camera', () => {
    const state: OrbitZoomState = { desiredRadius: 9, appliedRadius: 1 };
    expect(trackUserZoom(state, 1, 2, 30)).toBe(9);
    expect(trackUserZoom(state, 1.5, 2, 30)).toBe(9.5);
    expect(trackUserZoom(state, 100, 2, 30)).toBe(30);
  });

  it('looks up close to the character and goes back out when looking down again', () => {
    const camera = orbitCamera(2.6, 9);
    const zoom: OrbitZoomState = { desiredRadius: 9, appliedRadius: 9 };
    const pose = freshPose(camera);

    clearOrbitFromGround(camera, zoom, pose, FLAT);
    expect(camera.beta).toBeCloseTo(2.6);
    expect(camera.radius).toBeLessThan(1.5);
    expect(eyeHeight(camera.beta, camera.radius)).toBeGreaterThanOrEqual(
      WORLD_FOLLOW_CAMERA.GROUND_CLEARANCE_M - 1e-6,
    );

    camera.beta = 1;
    clearOrbitFromGround(camera, zoom, pose, FLAT);
    expect(camera.radius).toBeCloseTo(9);
  });

  it('keeps the camera closer in the light tiers and leaves Ultra at the full zoom', () => {
    expect(worldFollowMaxRadiusM('lite')).toBeLessThan(worldFollowMaxRadiusM('balanced'));
    expect(worldFollowMaxRadiusM('balanced')).toBeLessThan(worldFollowMaxRadiusM('ultra'));
    expect(worldFollowMaxRadiusM('ultra')).toBe(WORLD_FOLLOW_CAMERA.MAX_RADIUS_M);

    const camera = orbitCamera(1, 30);
    const zoom: OrbitZoomState = { desiredRadius: 30, appliedRadius: 30 };
    const liteMax = worldFollowMaxRadiusM('lite');
    clearOrbitFromGround(camera, zoom, freshPose(camera), FLAT, undefined, liteMax);
    expect(camera.radius).toBeCloseTo(liteMax);
  });

  it('still rises above high ground behind it when looking from above', () => {
    const camera = orbitCamera(1.45, 9);
    const zoom: OrbitZoomState = { desiredRadius: 9, appliedRadius: 9 };
    const hillBehind = (_x: number, z: number) => Math.max(0, -z - 3) * 0.4;
    clearOrbitFromGround(camera, zoom, freshPose(camera), hillBehind);
    expect(camera.beta).toBeLessThan(1.45);
    expect(camera.radius).toBeGreaterThan(8.5);
  });

  describe('trunks between the camera and the hero', () => {
    const behind = { alpha: 0, beta: Math.PI / 2, radius: 9, target: TARGET };
    const trunkAt =
      (x: number, z: number, radiusM = 0.4, heightM = 12): TrunkReader =>
      (_x, _z, _reach, visit) =>
        visit(x, z, 0, radiusM, heightM);

    it('moves the camera in front of a trunk in the way', () => {
      const radius = radiusClearingTrunks(behind, trunkAt(5, 0), CAMERA_CLEARANCE.MIN_RADIUS_M);
      expect(radius).toBeCloseTo(5 - 0.4 - TRUNK_CLEARANCE.MARGIN_M);
    });

    it('ignores trunks beside the line, beyond the camera and the one the hero leans on', () => {
      const min = CAMERA_CLEARANCE.MIN_RADIUS_M;
      expect(radiusClearingTrunks(behind, trunkAt(5, 3), min)).toBe(9);
      expect(radiusClearingTrunks(behind, trunkAt(12, 0), min)).toBe(9);
      expect(radiusClearingTrunks(behind, trunkAt(0.3, 0), min)).toBe(9);
    });

    it('passes over a trunk when the camera is above the tree top', () => {
      const above = { ...behind, beta: 0.4, radius: 30 };
      const short = trunkAt(5, 0, 0.4, 3);
      expect(radiusClearingTrunks(above, short, CAMERA_CLEARANCE.MIN_RADIUS_M)).toBe(30);
    });

    it('lets the follow camera lean on the nearest trunk and come back when it is gone', () => {
      const camera = orbitCamera(Math.PI / 2 - 0.05, 9);
      camera.alpha = 0;
      const zoom: OrbitZoomState = { desiredRadius: 9, appliedRadius: 9 };
      const pose = freshPose(camera);
      clearOrbitFromGround(camera, zoom, pose, FLAT, trunkAt(4, 0));
      expect(camera.radius).toBeLessThan(3.5);
      clearOrbitFromGround(camera, zoom, pose, FLAT);
      expect(camera.radius).toBeCloseTo(9);
    });
  });

  describe('orbit clearance cache', () => {
    it('skips redundant ground probes when pose is unchanged and refreshes on move or invalidation', () => {
      const cache = createOrbitClearanceCache();
      const target = { x: 1, y: 2, z: 3 };
      expect(shouldRefreshOrbitClearance(cache, target, 0.5, 1, 9)).toBe(true);
      recordOrbitClearance(cache, target, 0.5, 1, 9);
      expect(shouldRefreshOrbitClearance(cache, target, 0.5, 1, 9)).toBe(false);
      expect(shouldRefreshOrbitClearance(cache, { x: 1.0005, y: 2, z: 3 }, 0.5, 1, 9)).toBe(false);
      expect(shouldRefreshOrbitClearance(cache, { x: 1.01, y: 2, z: 3 }, 0.5, 1, 9)).toBe(true);
      expect(shouldRefreshOrbitClearance(cache, target, 0.51, 1, 9)).toBe(true);
      invalidateOrbitClearance(cache);
      expect(shouldRefreshOrbitClearance(cache, target, 0.5, 1, 9)).toBe(true);
    });
  });
});
