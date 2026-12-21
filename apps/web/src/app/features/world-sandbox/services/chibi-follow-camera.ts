import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { ArcRotateInteraction } from '@babylonjs/core/Cameras/arcRotateCameraMovement';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { InputMapEntry } from '@babylonjs/core/Cameras/inputMapper';
import { Pick } from '@babylonjs/core/Culling/ray.pure';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import { bindCanvasSecondaryClick } from '../../../core/engine-ports/canvas-pointer.util';
import { cameraHeadingFromAlpha, shortestAngleDelta } from './chibi-locomotion.model';
import { PLANET_CURVATURE, adaptiveCameraMinZ } from './world-curvature.model';

export const WORLD_FOLLOW_CAMERA = {
  TARGET_HEIGHT_M: 1.1,
  DEFAULT_RADIUS_M: 9,
  DEFAULT_BETA_RAD: 0.95,
  FOV_DEG: 45,
  MIN_RADIUS_M: 2,
  MAX_RADIUS_M: 30,
  MIN_BETA_RAD: 0.1,
  MAX_BETA_RAD: 1.55,
  FOLLOW_RATE_PER_SEC: 12,
  GROUND_CLEARANCE_M: 0.6,
  DRAG_SENSIBILITY: 2500,
} as const;

export const CAMERA_ROTATE_BUTTON = { MOUSE: 2, MOUSE_ALTERNATE: 1, TOUCH: 0 } as const;

export function worldCameraInputMap(coarsePointer: boolean): InputMapEntry<ArcRotateInteraction>[] {
  const zoom: InputMapEntry<ArcRotateInteraction> = { source: 'wheel', interaction: 'zoom' };
  if (coarsePointer)
    return [{ source: 'pointer', button: CAMERA_ROTATE_BUTTON.TOUCH, interaction: 'rotate' }, zoom];
  return [
    { source: 'pointer', button: CAMERA_ROTATE_BUTTON.MOUSE, interaction: 'rotate' },
    { source: 'pointer', button: CAMERA_ROTATE_BUTTON.MOUSE_ALTERNATE, interaction: 'rotate' },
    zoom,
  ];
}

export type GroundHeightSampler = (x: number, z: number) => number;

export interface OrbitPose {
  readonly alpha: number;
  readonly beta: number;
  readonly radius: number;
  readonly target: { readonly x: number; readonly y: number; readonly z: number };
}

export function betaClearingGround(pose: OrbitPose, groundHeightAt: GroundHeightSampler): number {
  const horizontal = pose.radius * Math.sin(pose.beta);
  const eyeX = pose.target.x + horizontal * Math.cos(pose.alpha);
  const eyeZ = pose.target.z + horizontal * Math.sin(pose.alpha);
  const floorY = groundHeightAt(eyeX, eyeZ) + WORLD_FOLLOW_CAMERA.GROUND_CLEARANCE_M;
  const eyeY = pose.target.y + pose.radius * Math.cos(pose.beta);
  if (eyeY >= floorY) return pose.beta;
  const cosine = Math.min(1, (floorY - pose.target.y) / pose.radius);
  return Math.max(WORLD_FOLLOW_CAMERA.MIN_BETA_RAD, Math.acos(cosine));
}

export function alphaBehindYaw(currentAlpha: number, yawRad: number): number {
  const behind = Math.atan2(-Math.cos(yawRad), -Math.sin(yawRad));
  return currentAlpha + shortestAngleDelta(currentAlpha, behind);
}

export interface ChibiFollowCamera {
  readonly camera: ArcRotateCamera;
  readonly heading: () => number;
  readonly follow: (feet: Vector3, dtSec: number) => void;
  readonly snapTo: (feet: Vector3) => void;
  readonly resetBehind: (yawRad: number) => void;
}

function configureOrbitControls(
  camera: ArcRotateCamera,
  canvas: HTMLCanvasElement,
  coarsePointer: boolean,
): void {
  camera.fov = (WORLD_FOLLOW_CAMERA.FOV_DEG * Math.PI) / 180;
  camera.minZ = PLANET_CURVATURE.MIN_CAMERA_NEAR_M;
  camera.maxZ = 200;
  camera.lowerRadiusLimit = WORLD_FOLLOW_CAMERA.MIN_RADIUS_M;
  camera.upperRadiusLimit = WORLD_FOLLOW_CAMERA.MAX_RADIUS_M;
  camera.lowerBetaLimit = WORLD_FOLLOW_CAMERA.MIN_BETA_RAD;
  camera.upperBetaLimit = WORLD_FOLLOW_CAMERA.MAX_BETA_RAD;
  camera.wheelDeltaPercentage = 0.01;
  camera.panningSensibility = 0;
  camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
  camera.movement.input.inputMap = worldCameraInputMap(coarsePointer);
  camera.attachControl(canvas, true);
}

export function createChibiFollowCamera(
  scene: Scene,
  canvas: HTMLCanvasElement,
  feet: Vector3,
  groundHeightAt: GroundHeightSampler,
  coarsePointer: boolean,
): ChibiFollowCamera {
  const target = feet.add(new Vector3(0, WORLD_FOLLOW_CAMERA.TARGET_HEIGHT_M, 0));
  const camera = new ArcRotateCamera(
    'world-follow-camera',
    -Math.PI / 2,
    WORLD_FOLLOW_CAMERA.DEFAULT_BETA_RAD,
    WORLD_FOLLOW_CAMERA.DEFAULT_RADIUS_M,
    target,
    scene,
  );
  configureOrbitControls(camera, canvas, coarsePointer);

  const desired = target.clone();
  const lerpedTarget = target.clone();
  const orbitPose = {
    alpha: camera.alpha,
    beta: camera.beta,
    radius: camera.radius,
    target: camera.target,
  };
  camera.angularSensibilityX = WORLD_FOLLOW_CAMERA.DRAG_SENSIBILITY;
  camera.angularSensibilityY = WORLD_FOLLOW_CAMERA.DRAG_SENSIBILITY;
  return {
    camera,
    heading: () => cameraHeadingFromAlpha(camera.alpha),
    follow: (nextFeet, dtSec) => {
      desired.set(nextFeet.x, nextFeet.y + WORLD_FOLLOW_CAMERA.TARGET_HEIGHT_M, nextFeet.z);
      const t = 1 - Math.exp(-WORLD_FOLLOW_CAMERA.FOLLOW_RATE_PER_SEC * Math.max(0, dtSec));
      Vector3.LerpToRef(camera.target, desired, t, lerpedTarget);
      camera.setTarget(lerpedTarget, false, false, true);
      orbitPose.alpha = camera.alpha;
      orbitPose.beta = camera.beta;
      orbitPose.radius = camera.radius;
      orbitPose.target = camera.target;
      camera.beta = betaClearingGround(orbitPose, groundHeightAt);
      const horizontal = camera.radius * Math.sin(camera.beta);
      const eyeX = camera.target.x + horizontal * Math.cos(camera.alpha);
      const eyeZ = camera.target.z + horizontal * Math.sin(camera.alpha);
      const eyeY = camera.target.y + camera.radius * Math.cos(camera.beta);
      const nextMinZ = adaptiveCameraMinZ(eyeY - groundHeightAt(eyeX, eyeZ), camera.radius);
      if (Math.abs(nextMinZ - camera.minZ) >= PLANET_CURVATURE.MIN_CAMERA_NEAR_DELTA_M) {
        camera.minZ = nextMinZ;
      }
    },
    snapTo: (nextFeet) => {
      desired.set(nextFeet.x, nextFeet.y + WORLD_FOLLOW_CAMERA.TARGET_HEIGHT_M, nextFeet.z);
      camera.target.copyFrom(desired);
      camera.getViewMatrix(true);
    },
    resetBehind: (yawRad) => {
      camera.alpha = alphaBehindYaw(camera.alpha, yawRad);
    },
  };
}

export interface SelectableWorldMetadata {
  readonly selectable?: boolean;
}

export function isSelectableWorldMesh(mesh: AbstractMesh): boolean {
  if (!mesh.isEnabled() || !mesh.isVisible || !mesh.isPickable) return false;
  let current: Node | null = mesh;
  while (current) {
    const meta = current.metadata as SelectableWorldMetadata | null | undefined;
    if (meta?.selectable === true) return true;
    current = current.parent;
  }
  return false;
}

export function hasSelectableHitAt(
  scene: Scene,
  camera: Camera,
  offsetX: number,
  offsetY: number,
): boolean {
  const pick = Pick(
    scene,
    offsetX,
    offsetY,
    (mesh) => mesh.isEnabled() && mesh.isVisible && mesh.isPickable,
    false,
    camera,
  );
  const pickedMesh = pick?.hit ? pick.pickedMesh : null;
  return pickedMesh ? isSelectableWorldMesh(pickedMesh) : false;
}

export function bindWorldRightClickReset(params: {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly camera: Camera;
  readonly onReset: () => void;
}): () => void {
  const { scene, canvas, camera, onReset } = params;
  return bindCanvasSecondaryClick({
    canvas,
    requiredClicks: 2,
    onSecondaryClick: (event) => {
      if (hasSelectableHitAt(scene, camera, event.offsetX, event.offsetY)) return;
      onReset();
    },
  });
}
