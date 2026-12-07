import type { Camera } from '@babylonjs/core/Cameras/camera';
import { CreatePickingRay } from '@babylonjs/core/Culling/ray.pure';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import { type ChibiInputState, IDLE_CHIBI_INPUT } from './chibi-locomotion.model';
import type { GroundHeightSampler } from './chibi-follow-camera';

export interface GroundPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface GroundRay {
  readonly origin: GroundPoint;
  readonly direction: GroundPoint;
}

export const CLICK_TO_MOVE = {
  MOVE_BUTTON: 0,
  DOUBLE_CLICK_WINDOW_MS: 300,
  ARRIVE_RADIUS_M: 0.2,
  SLOWDOWN_RADIUS_M: 0.8,
  MAX_PICK_DISTANCE_M: 80,
  PICK_STEP_M: 0.5,
  REFINE_ITERATIONS: 6,
  MARKER_DIAMETER_M: 0.7,
  MARKER_THICKNESS_M: 0.06,
  MARKER_LIFT_M: 0.05,
  MARKER_COLOR: 0xd4af37,
} as const;

function createDestinationMarker(scene: Scene): Mesh {
  const marker = CreateTorus(
    'click-to-move-marker',
    {
      diameter: CLICK_TO_MOVE.MARKER_DIAMETER_M,
      thickness: CLICK_TO_MOVE.MARKER_THICKNESS_M,
      tessellation: 24,
    },
    scene,
  );
  const material = new StandardMaterial('click-to-move-marker-mat', scene);
  material.disableLighting = true;
  material.emissiveColor = color3FromHexInt(CLICK_TO_MOVE.MARKER_COLOR);
  material.diffuseColor = Color3.Black();
  marker.material = material;
  marker.isPickable = false;
  marker.setEnabled(false);
  return marker;
}

function showDestinationMarker(marker: Mesh, point: GroundPoint | null): void {
  marker.setEnabled(point !== null);
  if (point) marker.position.set(point.x, point.y + CLICK_TO_MOVE.MARKER_LIFT_M, point.z);
}

const MOUSE_POINTER_TYPES = new Set(['mouse', 'pen']);

export function rayTerrainHit(
  ray: GroundRay,
  groundHeightAt: GroundHeightSampler,
): GroundPoint | null {
  const at = (distance: number): GroundPoint => ({
    x: ray.origin.x + ray.direction.x * distance,
    y: ray.origin.y + ray.direction.y * distance,
    z: ray.origin.z + ray.direction.z * distance,
  });
  const below = (point: GroundPoint) => point.y <= groundHeightAt(point.x, point.z);
  let previous = 0;
  for (
    let distance = CLICK_TO_MOVE.PICK_STEP_M;
    distance <= CLICK_TO_MOVE.MAX_PICK_DISTANCE_M;
    distance += CLICK_TO_MOVE.PICK_STEP_M
  ) {
    if (below(at(distance))) return refineHit(at, below, previous, distance, groundHeightAt);
    previous = distance;
  }
  return null;
}

function refineHit(
  at: (distance: number) => GroundPoint,
  below: (point: GroundPoint) => boolean,
  above: number,
  under: number,
  groundHeightAt: GroundHeightSampler,
): GroundPoint {
  let low = above;
  let high = under;
  for (let step = 0; step < CLICK_TO_MOVE.REFINE_ITERATIONS; step += 1) {
    const middle = (low + high) / 2;
    if (below(at(middle))) high = middle;
    else low = middle;
  }
  const hit = at(high);
  return { x: hit.x, y: groundHeightAt(hit.x, hit.z), z: hit.z };
}

export function steerTowardsDestination(
  feet: GroundPoint,
  destination: GroundPoint,
  headingRad: number,
): ChibiInputState | null {
  const dx = destination.x - feet.x;
  const dz = destination.z - feet.z;
  const distance = Math.hypot(dx, dz);
  if (distance < CLICK_TO_MOVE.ARRIVE_RADIUS_M) return null;
  const scale = Math.min(1, distance / CLICK_TO_MOVE.SLOWDOWN_RADIUS_M) / distance;
  const sin = Math.sin(headingRad);
  const cos = Math.cos(headingRad);
  return {
    ...IDLE_CHIBI_INPUT,
    forward: (dx * sin + dz * cos) * scale,
    right: (dx * cos - dz * sin) * scale,
  };
}

export function isDoubleClick(previousMs: number, nowMs: number): boolean {
  return nowMs - previousMs <= CLICK_TO_MOVE.DOUBLE_CLICK_WINDOW_MS;
}

export function createDoubleClickDetector(): (nowMs: number) => boolean {
  let lastMs = Number.NEGATIVE_INFINITY;
  return (nowMs) => {
    const doubled = isDoubleClick(lastMs, nowMs);
    lastMs = doubled ? Number.NEGATIVE_INFINITY : nowMs;
    return doubled;
  };
}

export interface ClickToMove {
  readonly steer: (feet: GroundPoint, headingRad: number) => ChibiInputState | null;
  readonly superSprint: () => boolean;
  readonly cancel: () => void;
  readonly dispose: () => void;
}

export function bindClickToMove(
  scene: Scene,
  canvas: HTMLCanvasElement,
  camera: Camera,
  groundHeightAt: GroundHeightSampler,
): ClickToMove {
  let destination: GroundPoint | null = null;
  let held = false;
  let sprinting = false;
  const doubleClicked = createDoubleClickDetector();
  const pointer = { x: 0, y: 0 };
  const marker = createDestinationMarker(scene);

  const pickGround = () => {
    const ray = CreatePickingRay(scene, pointer.x, pointer.y, null, camera);
    return rayTerrainHit(ray, groundHeightAt);
  };
  const onPointerMove = (event: PointerEvent) => {
    pointer.x = event.offsetX;
    pointer.y = event.offsetY;
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== CLICK_TO_MOVE.MOVE_BUTTON || !MOUSE_POINTER_TYPES.has(event.pointerType))
      return;
    held = true;
    sprinting = doubleClicked(event.timeStamp);
    onPointerMove(event);
    destination = pickGround() ?? destination;
  };
  const onPointerUp = (event: PointerEvent) => {
    if (event.button === CLICK_TO_MOVE.MOVE_BUTTON) held = false;
  };
  const release = () => (held = false);

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  globalThis.addEventListener('pointerup', onPointerUp);
  globalThis.addEventListener('blur', release);

  return {
    steer: (feet, headingRad) => {
      if (held) destination = pickGround() ?? destination;
      if (!destination) return null;
      const input = steerTowardsDestination(feet, destination, headingRad);
      if (!input && !held) {
        destination = null;
        sprinting = false;
      }
      showDestinationMarker(marker, destination);
      return input;
    },
    superSprint: () => sprinting,
    cancel: () => {
      destination = null;
      held = false;
      sprinting = false;
      showDestinationMarker(marker, null);
    },
    dispose: () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      globalThis.removeEventListener('pointerup', onPointerUp);
      globalThis.removeEventListener('blur', release);
      marker.material?.dispose();
      marker.dispose();
    },
  };
}

export function withClickToMove(
  direct: ChibiInputState,
  clickToMove: ClickToMove,
  feet: GroundPoint,
  headingRad: number,
): ChibiInputState {
  if (direct.forward !== 0 || direct.right !== 0) {
    clickToMove.cancel();
    return direct;
  }
  const steered = clickToMove.steer(feet, headingRad);
  if (!steered) return direct;
  return {
    ...steered,
    run: direct.run,
    jump: direct.jump,
    superSprint: direct.superSprint || clickToMove.superSprint(),
    dash: direct.dash,
  };
}
