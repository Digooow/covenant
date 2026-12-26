import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  type CloudCover,
  type CloudLayer,
  type HardwareTier,
  type WorldCloud,
  cloudCharge,
  cloudDriftAt,
  cloudsInRegion,
  precipitationShareAt,
} from '@covenant/shared';
import type { AtmosphereLuts } from './world-atmosphere-luts.view';
import {
  ATMOSPHERE_FOG_GLSL,
  ATMOSPHERE_FOG_TOKEN,
  ATMOSPHERE_FOG_UNIFORMS,
  atmosphereGlslHeader,
} from './world-atmosphere.shaders';
import { PLANET_CURVE_GLSL_DROP, updateShaderPlanetCurve } from './world-curvature.model';
import cloudShaders from './world-clouds-shaders.data.json';
import { CLOUD_DECK_SHADER, prepareDeckLight } from './world-cloud-deck.shader';
import { puffCover } from './world-cloud-puffs.model';

/**
 * Nuvens como elementos do mundo (MEL-71, doc 38 §8): o campo determinístico do
 * `@covenant/shared` diz onde cada nuvem está; aqui cada uma vira uma caixa instanciada que o
 * shader percorre por dentro. Dá para voar por baixo, por dentro e por cima.
 */
const CLOUDS = {
  SHADER: 'covenantClouds',
  /** Refaz a lista a cada segundo; o vento de altitude anda por uniforme a cada quadro. */
  REFRESH_MS: 1_000,
  /** Refaz antes se a cobertura mudar isso. */
  COVER_STEP: 0.02,
  /** Densidade e achatamento por camada (cúmulo cheio, camada média, cirro fino). */
  LOOK: {
    low: { density: 1, flatness: 0 },
    mid: { density: 0.8, flatness: 0.55 },
    high: { density: 0.45, flatness: 1 },
  } satisfies Record<CloudLayer, { readonly density: number; readonly flatness: number }>,
} as const;

function registerCloudShaders(tier: HardwareTier): string {
  const name = `${CLOUDS.SHADER}_${tier}`;
  const quality = cloudShaders.quality[tier];
  Effect.ShadersStore[`${name}VertexShader`] ??= cloudShaders.vertex
    .join('\n')
    .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
  Effect.ShadersStore[`${name}FragmentShader`] ??= [
    `#define CLOUD_STEPS ${quality.steps}`,
    `#define CLOUD_LIGHT_STEPS ${quality.lightSteps}`,
    `#define CLOUD_OCTAVES ${quality.octaves}`,
    `#define CLOUD_FOG_REACH ${CLOUD_DECK_SHADER.FOG_REACH}`,
    cloudShaders.fragment
      .join('\n')
      .replace('__ATMO_HEADER__', atmosphereGlslHeader(tier))
      .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL),
  ].join('\n');
  return name;
}

const CLOUD_LAYER_CODE: Readonly<Record<CloudLayer, number>> = {
  low: 0,
  mid: 1,
  high: 2,
};
/** Semente, lugar, vida, camada, tamanho e espessura: o tamanho muda com a cobertura. */
const CLOUD_SIGNATURE_STRIDE = 7;
const CLOUD_SEED_SCALE = 1_000;
const CLOUD_LIFE_SCALE = 100;

function writeCloudInstanceBuffers(
  clouds: readonly WorldCloud[],
  matrices: Float32Array,
  data: Float32Array,
): void {
  for (let index = 0; index < clouds.length; index += 1) {
    const cloud = clouds[index];
    if (!cloud) continue;
    const height = cloud.topM - cloud.baseM;
    const at = index * 16;
    matrices[at] = cloud.radiusXM * 2;
    matrices[at + 5] = height;
    matrices[at + 10] = cloud.radiusZM * 2;
    matrices[at + 12] = cloud.frameX;
    matrices[at + 13] = cloud.baseM + height / 2;
    matrices[at + 14] = cloud.frameZ;
    matrices[at + 15] = 1;
    const look = CLOUDS.LOOK[cloud.layer];
    const dAt = index * 4;
    data[dAt] = cloud.seed;
    data[dAt + 1] = cloud.life * look.density;
    data[dAt + 2] = cloudCharge(cloud);
    data[dAt + 3] = look.flatness;
  }
}

/** Matriz e dados de cada nuvem para as instâncias (caixa de lado 1 esticada até a nuvem). */
export function cloudInstanceBuffers(clouds: readonly WorldCloud[]): {
  readonly matrices: Float32Array;
  readonly data: Float32Array;
} {
  const matrices = new Float32Array(clouds.length * 16);
  const data = new Float32Array(clouds.length * 4);
  writeCloudInstanceBuffers(clouds, matrices, data);
  return { matrices, data };
}

function sortFarthestFirstInPlace(
  clouds: WorldCloud[],
  frameX: number,
  frameZ: number,
): WorldCloud[] {
  clouds.sort((a, b) => {
    const adx = a.frameX - frameX;
    const adz = a.frameZ - frameZ;
    const bdx = b.frameX - frameX;
    const bdz = b.frameZ - frameZ;
    return bdx * bdx + bdz * bdz - (adx * adx + adz * adz);
  });
  return clouds;
}

/** Ordena da mais longe para a mais perto, para a transparência das caixas somar certo. */
export function farthestFirst(
  clouds: readonly WorldCloud[],
  frameX: number,
  frameZ: number,
): WorldCloud[] {
  return sortFarthestFirstInPlace([...clouds], frameX, frameZ);
}

interface CloudBufferPool {
  matrices: Float32Array;
  data: Float32Array;
  signature: Int32Array;
  count: number;
}

function syncSignatureAndDirty(pool: CloudBufferPool, clouds: readonly WorldCloud[]): boolean {
  const needed = clouds.length * CLOUD_SIGNATURE_STRIDE;
  let dirty = clouds.length !== pool.count;
  if (pool.signature.length < needed) {
    pool.signature = new Int32Array(Math.max(needed, pool.signature.length * 2));
    dirty = true;
  }
  const sig = pool.signature;
  for (let i = 0; i < clouds.length; i += 1) {
    const cloud = clouds[i];
    if (!cloud) continue;
    const at = i * CLOUD_SIGNATURE_STRIDE;
    const values = [
      Math.round(cloud.seed * CLOUD_SEED_SCALE),
      Math.round(cloud.frameX),
      Math.round(cloud.frameZ),
      Math.round(cloud.life * CLOUD_LIFE_SCALE),
      CLOUD_LAYER_CODE[cloud.layer],
      Math.round(cloud.radiusXM + cloud.radiusZM),
      Math.round(cloud.topM - cloud.baseM),
    ];
    for (let k = 0; k < CLOUD_SIGNATURE_STRIDE; k += 1) {
      if (sig[at + k] === values[k]) continue;
      dirty = true;
      sig[at + k] = values[k] ?? 0;
    }
  }
  pool.count = clouds.length;
  return dirty;
}

function syncCloudPool(mesh: Mesh, pool: CloudBufferPool, clouds: readonly WorldCloud[]): void {
  if (!syncSignatureAndDirty(pool, clouds)) return;
  if (clouds.length === 0) {
    mesh.thinInstanceCount = 0;
    return;
  }
  const neededMat = clouds.length * 16;
  if (pool.matrices.length < neededMat) {
    const capacity = Math.max(clouds.length, Math.ceil(pool.matrices.length / 16) * 2);
    pool.matrices = new Float32Array(capacity * 16);
    pool.data = new Float32Array(capacity * 4);
  }
  writeCloudInstanceBuffers(clouds, pool.matrices, pool.data);
  mesh.thinInstanceSetBuffer('matrix', pool.matrices, 16, false);
  mesh.thinInstanceSetBuffer('cloudData', pool.data, 4, false);
  mesh.thinInstanceCount = clouds.length;
}

export interface CloudsFrame {
  readonly eye: Vector3;
  readonly nowMs: number;
  readonly cover: CloudCover;
  /** Clarão de relâmpago (0 a 1): acende as nuvens por dentro. */
  readonly flash: number;
  /** Sombra das camadas contínuas acima (0 a 1): nuvem solta sob o céu fechado fica cinza. */
  readonly shade?: number;
  /** Chuva real (0 a 1): a base das nuvens carregadas escurece. */
  readonly rain?: number;
}

export interface WorldClouds {
  readonly mesh: Mesh;
  readonly update: (frame: CloudsFrame) => void;
  /** Quanto da chuva real cai onde a câmera está: só embaixo de nuvem que chove (0 a 1). */
  readonly precipitationShare: (eye: Vector3, nowMs: number) => number;
  readonly dispose: () => void;
}

function coverChanged(a: CloudCover | null, b: CloudCover): boolean {
  if (!a) return true;
  const step = CLOUDS.COVER_STEP;
  return (
    Math.abs(a.low - b.low) > step ||
    Math.abs(a.mid - b.mid) > step ||
    Math.abs(a.high - b.high) > step
  );
}

function createCloudMaterial(
  scene: Scene,
  tier: HardwareTier,
  luts: AtmosphereLuts,
): ShaderMaterial {
  const name = registerCloudShaders(tier);
  const material = new ShaderMaterial('world-clouds-mat', scene, name, {
    attributes: ['position', 'cloudData'],
    uniforms: [
      'world',
      'viewProjection',
      'planetCurve',
      'cloudDrift',
      'cameraPos',
      'sunDirection',
      'skyTint',
      'keyLight',
      'flash',
      'deckShade',
      'rainShade',
      'skyReady',
      ...ATMOSPHERE_FOG_UNIFORMS,
    ],
    samplers: ['transmittanceLut'],
    needAlphaBlending: true,
  });
  material.cullBackFaces = false;
  material.setTexture('transmittanceLut', luts.transmittance);
  material.setFloat('skyReady', 1);
  prepareDeckLight(material);
  return material;
}

function createCloudBufferPool(): CloudBufferPool {
  return {
    matrices: new Float32Array(16),
    data: new Float32Array(4),
    signature: new Int32Array(CLOUD_SIGNATURE_STRIDE),
    count: 0,
  };
}

export function createWorldClouds(
  scene: Scene,
  tier: HardwareTier,
  luts: AtmosphereLuts,
): WorldClouds {
  const mesh = CreateBox('world-clouds', { size: 1 }, scene);
  const material = createCloudMaterial(scene, tier, luts);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  const pool = createCloudBufferPool();
  mesh.thinInstanceSetBuffer('matrix', pool.matrices, 16, false);
  mesh.thinInstanceSetBuffer('cloudData', pool.data, 4, false);
  mesh.thinInstanceCount = 0;
  const drift = new Vector2();
  const curve = new Vector4();
  const camera = new Vector3();
  material.onBindObservable.add(() => {
    updateShaderPlanetCurve(scene, material, curve);
    const eye = scene.activeCamera?.globalPosition;
    if (eye) material.setVector3('cameraPos', camera.copyFrom(eye));
  });
  let lastRefreshMs = Number.NEGATIVE_INFINITY;
  let hasCover = false;
  const lastCover = { low: 0, mid: 0, high: 0 };
  let current: readonly WorldCloud[] = [];
  return {
    mesh,
    precipitationShare: (eye, nowMs) => {
      const offset = cloudDriftAt(nowMs);
      return precipitationShareAt(current, eye.x - offset.x, eye.z - offset.z, eye.y);
    },
    update: ({ eye, nowMs, cover, flash, shade = 0, rain = 0 }) => {
      const offset = cloudDriftAt(nowMs);
      material.setVector2('cloudDrift', drift.set(offset.x, offset.z));
      material.setFloat('flash', flash).setFloat('deckShade', shade).setFloat('rainShade', rain);
      if (
        nowMs - lastRefreshMs < CLOUDS.REFRESH_MS &&
        !coverChanged(hasCover ? lastCover : null, cover)
      ) {
        return;
      }
      lastRefreshMs = nowMs;
      hasCover = true;
      lastCover.low = cover.low;
      lastCover.mid = cover.mid;
      lastCover.high = cover.high;
      const clouds = sortFarthestFirstInPlace(
        cloudsInRegion({ centerX: eye.x, centerZ: eye.z, timeMs: nowMs, cover: puffCover(cover) }),
        eye.x - offset.x,
        eye.z - offset.z,
      );
      current = clouds;
      syncCloudPool(mesh, pool, clouds);
    },
    dispose: () => {
      mesh.dispose(false, true);
      material.dispose();
    },
  };
}
