import type { WorldSandboxSceneController } from '../../core/engine-ports/world-sandbox.port';
import { worldSceneReaders } from './world-scene-readers';

function fakeController(
  extra: Partial<WorldSandboxSceneController> = {},
): WorldSandboxSceneController {
  return {
    setReducedMotion: vi.fn(),
    setLook: vi.fn(),
    resetCamera: vi.fn(),
    setStaminaMax: vi.fn(),
    resize: vi.fn(),
    setSuspended: vi.fn(),
    localPosition: () => null,
    dispose: vi.fn(),
    ...extra,
  };
}

describe('worldSceneReaders', () => {
  it('returns null before the scene is mounted', () => {
    const readers = worldSceneReaders(() => null);
    expect(readers.locate()).toBeNull();
    expect(readers.heading()).toBeNull();
    expect(() => readers.resetCamera()).not.toThrow();
  });

  it('reads feet and heading from the mounted controller and resets its camera', () => {
    const controller = fakeController({
      localFeet: () => ({ x: 1, y: 2, z: 3 }),
      localHeading: () => ({ cameraRad: 0.5, facingRad: 1 }),
    });
    const readers = worldSceneReaders(() => controller);
    expect(readers.locate()).toEqual({ x: 1, y: 2, z: 3 });
    expect(readers.heading()).toEqual({ cameraRad: 0.5, facingRad: 1 });
    readers.resetCamera();
    expect(controller.resetCamera).toHaveBeenCalledTimes(1);
  });

  it('falls back to null when the controller has no optional readers', () => {
    const readers = worldSceneReaders(() => fakeController());
    expect(readers.locate()).toBeNull();
    expect(readers.heading()).toBeNull();
  });
});
