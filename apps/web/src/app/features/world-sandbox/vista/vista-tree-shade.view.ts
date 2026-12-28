import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { FarImpostorBatch } from '../services/world-horizon-forest.model';
import { createSingleChannelTexture } from '../services/world-red-texture';
import {
  type ShadeWindow,
  type SunCast,
  TREE_SHADE,
  shadeWindowAt,
  stampTreeShade,
  sunCastOf,
} from './vista-tree-shade.model';

/** O mapa é refeito aos poucos (este tempo por quadro) e no máximo a cada `REST_MS`, sem travar o voo. */
const BUDGET_MS = 3;
const REST_MS = 1_200;
/** O sol anda isto (soma dos eixos, metros por metro de altura) antes de refazer as sombras. */
const SUN_STEP = 0.06;

export interface TreeShadeMap {
  readonly texture: RawTexture;
  /** Canto (x, z), 1 / lado em metros e 0: o que o shader do chão precisa para ler o mapa. */
  readonly window: Vector4;
  readonly put: (owner: object, batch: FarImpostorBatch | null) => void;
}

interface Drawing {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly window: ShadeWindow;
  readonly cast: SunCast;
  readonly queue: FarImpostorBatch[];
}

const sameWindow = (a: ShadeWindow, b: ShadeWindow): boolean =>
  a.minX === b.minX && a.minZ === b.minZ;

const castShift = (a: SunCast, b: SunCast): number => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);

function createTreeShadeMap(scene: Scene): TreeShadeMap {
  const { SIZE, SPAN_M } = TREE_SHADE;
  const texture = createSingleChannelTexture(
    new Uint8Array(SIZE * SIZE),
    SIZE,
    scene,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const corner = new Vector4(0, 0, 1 / SPAN_M, 0);
  const batches = new Map<object, FarImpostorBatch>();
  let spare = new Uint8Array(SIZE * SIZE);
  let shown: Drawing | null = null;
  let drawing: Drawing | null = null;
  let stale = false;
  let finishedAtMs = Number.NEGATIVE_INFINITY;

  const wanted = () => {
    const eye = scene.activeCamera?.globalPosition;
    const sun = scene.getLightByName('world-sun') as { direction?: SunVector } | null;
    if (!eye || !sun?.direction) return null;
    return { window: shadeWindowAt(eye.x, eye.z), cast: sunCastOf(sun.direction) };
  };
  const begin = (): void => {
    const next = wanted();
    if (!next || batches.size === 0) return;
    const moved = !shown || !sameWindow(shown.window, next.window);
    const turned = !shown || castShift(shown.cast, next.cast) > SUN_STEP;
    if (!moved && !turned && !stale) return;
    if (!moved && performance.now() - finishedAtMs < REST_MS) return;
    stale = false;
    spare.fill(0);
    drawing = { ...next, bytes: spare, queue: [...batches.values()] };
  };
  const step = (): void => {
    if (!drawing) begin();
    if (!drawing) return;
    const until = performance.now() + BUDGET_MS;
    for (let batch = drawing.queue.pop(); batch; batch = drawing.queue.pop()) {
      stampTreeShade(drawing.bytes, drawing.window, batch, drawing.cast);
      if (performance.now() > until && drawing.queue.length > 0) return;
    }
    texture.update(drawing.bytes);
    corner.set(drawing.window.minX, drawing.window.minZ, 1 / SPAN_M, 0);
    spare = shown?.bytes ?? new Uint8Array(SIZE * SIZE);
    shown = drawing;
    drawing = null;
    finishedAtMs = performance.now();
  };
  const observer = scene.onBeforeRenderObservable.add(step);
  scene.onDisposeObservable.addOnce(() => scene.onBeforeRenderObservable.remove(observer));
  return {
    texture,
    window: corner,
    put: (owner, batch) => {
      if (batch) batches.set(owner, batch);
      else if (!batches.delete(owner)) return;
      stale = true;
    },
  };
}

interface SunVector {
  x: number;
  y: number;
  z: number;
}

const MAPS = new WeakMap<Scene, TreeShadeMap>();

/** Um mapa por cena, dividido entre as copas (que escrevem) e o chão (que lê). */
export function treeShadeMapOf(scene: Scene): TreeShadeMap {
  const known = MAPS.get(scene);
  if (known) return known;
  const map = createTreeShadeMap(scene);
  MAPS.set(scene, map);
  return map;
}
