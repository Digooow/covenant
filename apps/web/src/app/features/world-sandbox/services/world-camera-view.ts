import { Camera } from '@babylonjs/core/Cameras/camera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldViewWedge, createViewWedge } from './world-view-wedge.model';

const LOCAL_FORWARD = new Vector3(0, 0, 1);

/** Lê da câmera ativa o leque do que está na tela (sem câmera, nada a vigiar). */
export function createCameraViewReader(scene: Scene): () => WorldViewWedge | null {
  const forward = new Vector3();
  return () => {
    const camera = scene.activeCamera;
    if (!camera) return null;
    camera.getDirectionToRef(LOCAL_FORWARD, forward);
    const horizontalFixed = camera.fovMode === Camera.FOVMODE_HORIZONTAL_FIXED;
    return createViewWedge({
      position: camera.globalPosition,
      forward,
      fovRad: camera.fov,
      aspect: horizontalFixed ? 1 : scene.getEngine().getAspectRatio(camera),
    });
  };
}
