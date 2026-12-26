import { Camera } from '@babylonjs/core/Cameras/camera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { WORLD_FOLLOW_CAMERA } from './chibi-follow-camera';
import { type WorldViewWedge, createViewWedge } from './world-view-wedge.model';

const LOCAL_FORWARD = new Vector3(0, 0, 1);
const BASE_TAN_HALF_FOV = Math.tan((WORLD_FOLLOW_CAMERA.FOV_DEG * Math.PI) / 360);

/** Deriva o fator de ampliação óptica a partir de `camera.fov` (sempre >= 1). */
export function cameraZoomFactor(fovRad: number): number {
  if (!Number.isFinite(fovRad) || fovRad <= 0 || fovRad >= Math.PI) return 1;
  const tanHalf = Math.tan(fovRad / 2);
  if (!Number.isFinite(tanHalf) || tanHalf <= 0) return 1;
  return Math.max(1, BASE_TAN_HALF_FOV / tanHalf);
}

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
      zoomFactor: cameraZoomFactor(camera.fov),
    });
  };
}
