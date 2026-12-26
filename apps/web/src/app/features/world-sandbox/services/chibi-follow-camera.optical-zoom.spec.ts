import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { WORLD_FOLLOW_CAMERA, createChibiFollowCamera } from './chibi-follow-camera';
import { fovRadForZoom } from './world-optical-zoom.model';
import { bindOpticalZoomKey } from './world-player-input';

describe('chibi follow camera optical zoom (MEL-61)', () => {
  it('smoothly updates camera.fov toward zoomed levels inside follow()', () => {
    const engine = new NullEngine({
      renderWidth: 400,
      renderHeight: 300,
      textureSize: 64,
      deterministicLockstep: false,
      lockstepMaxSteps: 1,
    });
    const scene = new Scene(engine);
    const canvas = document.createElement('canvas');
    const feet = new Vector3(0, 0, 0);
    const followCamera = createChibiFollowCamera(scene, canvas, feet, () => 0, false);
    const baseFov = (WORLD_FOLLOW_CAMERA.FOV_DEG * Math.PI) / 180;

    expect(followCamera.opticalZoomFactor()).toBe(1);
    expect(followCamera.camera.fov).toBeCloseTo(baseFov, 6);

    followCamera.setOpticalZoom(4);
    expect(followCamera.opticalZoomFactor()).toBe(4);
    expect(followCamera.camera.fov).toBeCloseTo(baseFov, 6);

    followCamera.follow(feet, 0.05);
    expect(followCamera.camera.fov).toBeLessThan(baseFov);
    expect(followCamera.camera.fov).toBeGreaterThan(fovRadForZoom(baseFov, 4));

    for (let i = 0; i < 40; i++) followCamera.follow(feet, 0.05);
    expect(followCamera.camera.fov).toBeCloseTo(fovRadForZoom(baseFov, 4), 4);

    scene.dispose();
    engine.dispose();
  });

  it('cycles optical zoom on KeyZ only when connected, unmodified, non-repeat, and outside inputs', () => {
    const canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    const input = document.createElement('input');
    document.body.appendChild(input);

    let zoom = 1;
    const cameraStub = {
      opticalZoomFactor: () => zoom,
      setOpticalZoom: (factor: number) => {
        zoom = factor;
      },
    };
    const unbind = bindOpticalZoomKey(globalThis.window, canvas, cameraStub);

    const dispatchKeyZ = (target: EventTarget, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        code: 'KeyZ',
        bubbles: true,
        cancelable: true,
        ...init,
      });
      target.dispatchEvent(event);
      return event;
    };

    dispatchKeyZ(input);
    expect(zoom).toBe(1);
    dispatchKeyZ(globalThis.window, { ctrlKey: true });
    expect(zoom).toBe(1);
    dispatchKeyZ(globalThis.window, { repeat: true });
    expect(zoom).toBe(1);

    const first = dispatchKeyZ(globalThis.window);
    expect(first.defaultPrevented).toBe(true);
    expect(zoom).toBe(2);
    dispatchKeyZ(globalThis.window);
    expect(zoom).toBe(4);
    dispatchKeyZ(globalThis.window);
    expect(zoom).toBe(1);

    unbind();
    dispatchKeyZ(globalThis.window);
    expect(zoom).toBe(1);

    canvas.remove();
    input.remove();
  });
});
