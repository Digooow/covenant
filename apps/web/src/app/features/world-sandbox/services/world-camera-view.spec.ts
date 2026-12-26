import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { WORLD_FOLLOW_CAMERA } from './chibi-follow-camera';
import { cameraZoomFactor, createCameraViewReader } from './world-camera-view';
import { fovRadForZoom } from './world-optical-zoom.model';

const BASE_FOV_RAD = (WORLD_FOLLOW_CAMERA.FOV_DEG * Math.PI) / 180;

describe('world-camera-view optical zoom wedge (MEL-61)', () => {
  it('derives zoomFactor >= 1 cleanly from camera.fov and guards invalid angles', () => {
    expect(cameraZoomFactor(BASE_FOV_RAD)).toBeCloseTo(1, 6);
    expect(cameraZoomFactor(fovRadForZoom(BASE_FOV_RAD, 2))).toBeCloseTo(2, 6);
    expect(cameraZoomFactor(fovRadForZoom(BASE_FOV_RAD, 4))).toBeCloseTo(4, 6);
    expect(cameraZoomFactor(BASE_FOV_RAD * 1.4)).toBe(1);
    expect(cameraZoomFactor(0)).toBe(1);
    expect(cameraZoomFactor(-0.5)).toBe(1);
    expect(cameraZoomFactor(Math.PI)).toBe(1);
    expect(cameraZoomFactor(Number.NaN)).toBe(1);
  });

  it('narrows the runtime view wedge as camera.fov cycles 1x -> 2x -> 4x', () => {
    const engine = new NullEngine({
      renderWidth: 1280,
      renderHeight: 720,
      textureSize: 64,
      deterministicLockstep: false,
      lockstepMaxSteps: 1,
    });
    const scene = new Scene(engine);
    const readView = createCameraViewReader(scene);

    expect(readView()).toBeNull();

    const camera = new FreeCamera('eye', new Vector3(0, 10, 0), scene);
    camera.setTarget(new Vector3(0, 10, 100));
    camera.computeWorldMatrix();
    scene.activeCamera = camera;

    camera.fov = fovRadForZoom(BASE_FOV_RAD, 1);
    const wide = readView();
    camera.fov = fovRadForZoom(BASE_FOV_RAD, 2);
    const mid = readView();
    camera.fov = fovRadForZoom(BASE_FOV_RAD, 4);
    const narrow = readView();

    expect(wide?.zoomFactor).toBeCloseTo(1, 6);
    expect(mid?.zoomFactor).toBeCloseTo(2, 6);
    expect(narrow?.zoomFactor).toBeCloseTo(4, 6);
    expect(mid!.halfRad).toBeLessThan(wide!.halfRad);
    expect(narrow!.halfRad).toBeLessThan(mid!.halfRad);

    scene.dispose();
    engine.dispose();
  });
});
