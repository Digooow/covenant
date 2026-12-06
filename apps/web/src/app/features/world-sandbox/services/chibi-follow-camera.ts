import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { cameraHeadingFromAlpha } from './chibi-locomotion.model';

const TARGET_HEIGHT_M = 0.7;
const DEFAULT_RADIUS_M = 5;
const DEFAULT_BETA_RAD = 1.12;
const FOLLOW_RATE_PER_SEC = 10;

export interface ChibiFollowCamera {
  readonly camera: ArcRotateCamera;
  readonly heading: () => number;
  readonly follow: (feet: Vector3, dtSec: number) => void;
  readonly snapTo: (feet: Vector3) => void;
  readonly resetBehind: (yawRad: number) => void;
}

export function createChibiFollowCamera(
  scene: Scene,
  canvas: HTMLCanvasElement,
  feet: Vector3,
): ChibiFollowCamera {
  const target = feet.add(new Vector3(0, TARGET_HEIGHT_M, 0));
  const camera = new ArcRotateCamera(
    'world-follow-camera',
    -Math.PI / 2,
    DEFAULT_BETA_RAD,
    DEFAULT_RADIUS_M,
    target,
    scene,
  );
  camera.fov = (50 * Math.PI) / 180;
  camera.minZ = 0.1;
  camera.maxZ = 200;
  camera.lowerRadiusLimit = 2.4;
  camera.upperRadiusLimit = 10;
  camera.lowerBetaLimit = 0.35;
  camera.upperBetaLimit = 1.42;
  camera.wheelDeltaPercentage = 0.01;
  camera.panningSensibility = 0;
  camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
  camera.attachControl(canvas, true);

  const desired = target.clone();
  return {
    camera,
    heading: () => cameraHeadingFromAlpha(camera.alpha),
    follow: (nextFeet, dtSec) => {
      desired.set(nextFeet.x, nextFeet.y + TARGET_HEIGHT_M, nextFeet.z);
      const t = 1 - Math.exp(-FOLLOW_RATE_PER_SEC * Math.max(0, dtSec));
      camera.target = Vector3.Lerp(camera.target, desired, t);
    },
    snapTo: (nextFeet) => {
      desired.set(nextFeet.x, nextFeet.y + TARGET_HEIGHT_M, nextFeet.z);
      camera.target.copyFrom(desired);
      camera.getViewMatrix(true);
    },
    resetBehind: (yawRad) => {
      camera.alpha = Math.atan2(-Math.cos(yawRad), -Math.sin(yawRad));
      camera.beta = DEFAULT_BETA_RAD;
      camera.radius = DEFAULT_RADIUS_M;
    },
  };
}
