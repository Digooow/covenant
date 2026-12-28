import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { ArcRotateInteraction } from '@babylonjs/core/Cameras/arcRotateCameraMovement';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { InputMapEntry } from '@babylonjs/core/Cameras/inputMapper';
import { Pick } from '@babylonjs/core/Culling/ray.pure';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { bindCanvasSecondaryClick } from '../../../core/engine-ports/canvas-pointer.util';
import { cameraHeadingFromAlpha, shortestAngleDelta } from './chibi-locomotion.model';
import {
  CAMERA_CLEARANCE,
  type GroundHeightSampler,
  type OrbitPose,
  type OrbitZoomState,
  type TrunkReader,
  createOrbitFollowScratch,
  invalidateOrbitClearance,
  radiusClearingGround,
  radiusClearingTrunks,
  recordOrbitClearance,
  shouldRefreshOrbitClearance,
  trackUserZoom,
} from './world-camera-clearance.model';
import { PLANET_CURVATURE, adaptiveCameraMinZ } from './world-curvature.model';
import {
  OPTICAL_ZOOM,
  type OpticalZoomState,
  createOpticalZoomState,
  fovRadForZoom,
  setOpticalZoomLevel,
  stepOpticalZoom,
} from './world-optical-zoom.model';

export type { GroundHeightSampler, OrbitPose } from './world-camera-clearance.model';

export const WORLD_FOLLOW_CAMERA = {
  TARGET_HEIGHT_M: 1.55,
  DEFAULT_RADIUS_M: 7.4,
  DEFAULT_BETA_RAD: 1.42,
  FOV_DEG: 48,
  MIN_RADIUS_M: 2,
  MAX_RADIUS_M: 30,
  /** Quase de cima para baixo até quase de baixo para cima: a câmera gira solta na vertical. */
  MIN_BETA_RAD: 0.02,
  MAX_BETA_RAD: Math.PI - 0.03,
  HORIZON_BETA_RAD: Math.PI / 2,
  FOLLOW_RATE_PER_SEC: 12,
  GROUND_CLEARANCE_M: 0.6,
  DRAG_SENSIBILITY: 2500,
} as const;

/**
 * Até onde o jogador afasta a câmera em cada nível. Nas versões leves a câmera fica mais perto:
 * o que está em volta continua com qualidade alta e o alcance menor deixa de aparecer na tela.
 * O Ultra afasta até o limite cheio.
 */
export const WORLD_FOLLOW_MAX_RADIUS_BY_TIER: Readonly<Record<HardwareTier, number>> = {
  lite: 14,
  balanced: 20,
  ultra: WORLD_FOLLOW_CAMERA.MAX_RADIUS_M,
};

export function worldFollowMaxRadiusM(tier: HardwareTier): number {
  return WORLD_FOLLOW_MAX_RADIUS_BY_TIER[tier];
}

export const CAMERA_ROTATE_BUTTON = { MOUSE: 2, MOUSE_ALTERNATE: 1, TOUCH: 0 } as const;

/**
 * No mouse o giro vem de `bindMouseOrbitDrag` (botão direito ou do meio), não do Babylon: o input
 * de ponteiro dele perde o primeiro arraste com pointer lock. Por isso o mapa do desktop só tem zoom.
 */
export function worldCameraInputMap(coarsePointer: boolean): InputMapEntry<ArcRotateInteraction>[] {
  const zoom: InputMapEntry<ArcRotateInteraction> = { source: 'wheel', interaction: 'zoom' };
  if (coarsePointer)
    return [{ source: 'pointer', button: CAMERA_ROTATE_BUTTON.TOUCH, interaction: 'rotate' }, zoom];
  return [zoom];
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

const GROUND_CLEARANCE_LIMITS = {
  clearanceM: WORLD_FOLLOW_CAMERA.GROUND_CLEARANCE_M,
  minRadiusM: CAMERA_CLEARANCE.MIN_RADIUS_M,
} as const;

export interface OrbitCameraState {
  alpha: number;
  beta: number;
  radius: number;
  readonly target: OrbitPose['target'];
}

export interface MutableOrbitPose {
  alpha: number;
  beta: number;
  radius: number;
  target: OrbitPose['target'];
}

/**
 * Acima da linha do personagem a câmera sobe com o relevo; olhando para cima, ou com uma encosta
 * no caminho, ela se aproxima do personagem. O zoom do jogador fica em `zoom.desiredRadius`.
 */
export function clearOrbitFromGround(
  camera: OrbitCameraState,
  zoom: OrbitZoomState,
  pose: MutableOrbitPose,
  groundHeightAt: GroundHeightSampler,
  readTrunks?: TrunkReader,
  maxRadiusM: number = WORLD_FOLLOW_CAMERA.MAX_RADIUS_M,
): void {
  pose.alpha = camera.alpha;
  pose.target = camera.target;
  pose.radius = trackUserZoom(zoom, camera.radius, WORLD_FOLLOW_CAMERA.MIN_RADIUS_M, maxRadiusM);
  pose.beta = camera.beta;
  if (pose.beta <= WORLD_FOLLOW_CAMERA.HORIZON_BETA_RAD) {
    pose.beta = betaClearingGround(pose, groundHeightAt);
    camera.beta = pose.beta;
  }
  const groundRadius = radiusClearingGround(pose, groundHeightAt, GROUND_CLEARANCE_LIMITS);
  const radius = readTrunks
    ? Math.min(groundRadius, radiusClearingTrunks(pose, readTrunks, CAMERA_CLEARANCE.MIN_RADIUS_M))
    : groundRadius;
  camera.radius = radius;
  zoom.appliedRadius = radius;
}

export interface ChibiFollowCamera {
  readonly camera: ArcRotateCamera;
  readonly heading: () => number;
  readonly follow: (feet: Vector3, dtSec: number) => void;
  readonly snapTo: (feet: Vector3) => void;
  readonly resetBehind: (yawRad: number) => void;
  /** Troncos das árvores em volta: a câmera encosta neles em vez de atravessar. */
  readonly useTrunks: (readTrunks: TrunkReader) => void;
  /** Define o nível de ampliação óptica alvo (`1×`, `2×`, `4×`). */
  readonly setOpticalZoom: (factor: number) => void;
  /** Nível de ampliação óptica alvo atual. */
  readonly opticalZoomFactor: () => number;
}

const BASE_FOV_RAD = (WORLD_FOLLOW_CAMERA.FOV_DEG * Math.PI) / 180;

function syncCameraOpticalZoom(
  camera: ArcRotateCamera,
  opticalZoom: OpticalZoomState,
  dtSec: number,
): void {
  const factor = stepOpticalZoom(opticalZoom, dtSec);
  const nextFov = fovRadForZoom(BASE_FOV_RAD, factor);
  const delta = Math.abs(nextFov - camera.fov);
  const settled = factor === opticalZoom.targetFactor && delta > 0;
  if (delta > OPTICAL_ZOOM.EPSILON || settled) {
    camera.fov = nextFov;
  }
}

function syncCameraMinZ(camera: ArcRotateCamera, groundHeightAt: GroundHeightSampler): void {
  const horizontal = camera.radius * Math.sin(camera.beta);
  const eyeX = camera.target.x + horizontal * Math.cos(camera.alpha);
  const eyeZ = camera.target.z + horizontal * Math.sin(camera.alpha);
  const eyeY = camera.target.y + camera.radius * Math.cos(camera.beta);
  const nextMinZ = adaptiveCameraMinZ(eyeY - groundHeightAt(eyeX, eyeZ), camera.radius);
  if (Math.abs(nextMinZ - camera.minZ) >= PLANET_CURVATURE.MIN_CAMERA_NEAR_DELTA_M) {
    camera.minZ = nextMinZ;
  }
}

function configureOrbitControls(
  camera: ArcRotateCamera,
  canvas: HTMLCanvasElement,
  coarsePointer: boolean,
  maxRadiusM: number,
): void {
  camera.fov = BASE_FOV_RAD;
  camera.minZ = adaptiveCameraMinZ(0, WORLD_FOLLOW_CAMERA.DEFAULT_RADIUS_M);
  camera.maxZ = 200;
  camera.lowerRadiusLimit = CAMERA_CLEARANCE.MIN_RADIUS_M;
  camera.upperRadiusLimit = maxRadiusM;
  camera.lowerBetaLimit = WORLD_FOLLOW_CAMERA.MIN_BETA_RAD;
  camera.upperBetaLimit = WORLD_FOLLOW_CAMERA.MAX_BETA_RAD;
  camera.wheelDeltaPercentage = 0.01;
  camera.panningSensibility = 0;
  camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
  camera.movement.input.inputMap = worldCameraInputMap(coarsePointer);
  camera.attachControl(canvas, true);
}

function refreshOrbitIfDirty(
  camera: ArcRotateCamera,
  scratch: ReturnType<typeof createOrbitFollowScratch>,
  groundHeightAt: GroundHeightSampler,
  readTrunks: TrunkReader | undefined,
  maxRadiusM: number,
): void {
  const { clearanceCache, zoom, pose } = scratch;
  if (
    !shouldRefreshOrbitClearance(
      clearanceCache,
      camera.target,
      camera.alpha,
      camera.beta,
      camera.radius,
    )
  ) {
    return;
  }
  clearOrbitFromGround(camera, zoom, pose, groundHeightAt, readTrunks, maxRadiusM);
  syncCameraMinZ(camera, groundHeightAt);
  recordOrbitClearance(clearanceCache, camera.target, camera.alpha, camera.beta, camera.radius);
}

export function createChibiFollowCamera(
  scene: Scene,
  canvas: HTMLCanvasElement,
  feet: Vector3,
  groundHeightAt: GroundHeightSampler,
  coarsePointer: boolean,
  tier: HardwareTier = 'ultra',
): ChibiFollowCamera {
  const maxRadiusM = worldFollowMaxRadiusM(tier);
  const target = feet.add(new Vector3(0, WORLD_FOLLOW_CAMERA.TARGET_HEIGHT_M, 0));
  const camera = new ArcRotateCamera(
    'world-follow-camera',
    -Math.PI / 2,
    WORLD_FOLLOW_CAMERA.DEFAULT_BETA_RAD,
    WORLD_FOLLOW_CAMERA.DEFAULT_RADIUS_M,
    target,
    scene,
  );
  configureOrbitControls(camera, canvas, coarsePointer, maxRadiusM);
  const desired = target.clone();
  const lerpedTarget = target.clone();
  const scratch = createOrbitFollowScratch(camera.target, camera.alpha, camera.beta, camera.radius);
  const opticalZoom = createOpticalZoomState();
  let readTrunks: TrunkReader | undefined;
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
      refreshOrbitIfDirty(camera, scratch, groundHeightAt, readTrunks, maxRadiusM);
      syncCameraOpticalZoom(camera, opticalZoom, dtSec);
    },
    snapTo: (nextFeet) => {
      desired.set(nextFeet.x, nextFeet.y + WORLD_FOLLOW_CAMERA.TARGET_HEIGHT_M, nextFeet.z);
      camera.target.copyFrom(desired);
      camera.getViewMatrix(true);
      invalidateOrbitClearance(scratch.clearanceCache);
    },
    resetBehind: (yawRad) => {
      camera.alpha = alphaBehindYaw(camera.alpha, yawRad);
      invalidateOrbitClearance(scratch.clearanceCache);
    },
    useTrunks: (reader) => {
      readTrunks = reader;
      invalidateOrbitClearance(scratch.clearanceCache);
    },
    setOpticalZoom: (factor) => {
      setOpticalZoomLevel(opticalZoom, factor);
    },
    opticalZoomFactor: () => opticalZoom.targetFactor,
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
