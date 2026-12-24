import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  type CloudCover,
  type CloudLayer,
  type HardwareTier,
  type WorldCloud,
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
    cloudShaders.fragment
      .join('\n')
      .replace('__ATMO_HEADER__', atmosphereGlslHeader(tier))
      .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL),
  ].join('\n');
  return name;
}

/** Matriz e dados de cada nuvem para as instâncias (caixa de lado 1 esticada até a nuvem). */
export function cloudInstanceBuffers(clouds: readonly WorldCloud[]): {
  readonly matrices: Float32Array;
  readonly data: Float32Array;
} {
  const matrices = new Float32Array(clouds.length * 16);
  const data = new Float32Array(clouds.length * 4);
  clouds.forEach((cloud, index) => {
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
    data.set([cloud.seed, cloud.life * look.density, 0, look.flatness], index * 4);
  });
  return { matrices, data };
}

/** Ordena da mais longe para a mais perto, para a transparência das caixas somar certo. */
export function farthestFirst(
  clouds: readonly WorldCloud[],
  frameX: number,
  frameZ: number,
): WorldCloud[] {
  const distance = (cloud: WorldCloud): number =>
    (cloud.frameX - frameX) ** 2 + (cloud.frameZ - frameZ) ** 2;
  return [...clouds].sort((a, b) => distance(b) - distance(a));
}

export interface CloudsFrame {
  readonly eye: Vector3;
  readonly nowMs: number;
  readonly cover: CloudCover;
  /** Clarão de relâmpago (0 a 1): acende as nuvens por dentro. */
  readonly flash: number;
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
      'flash',
      'skyReady',
      ...ATMOSPHERE_FOG_UNIFORMS,
    ],
    samplers: ['transmittanceLut'],
    needAlphaBlending: true,
  });
  material.cullBackFaces = false;
  material.setTexture('transmittanceLut', luts.transmittance);
  material.setFloat('skyReady', 1);
  material.setColor3('skyTint', Color3.White());
  material.setVector3('sunDirection', new Vector3(-0.3, -0.8, -0.5));
  material.setFloat('flash', 0);
  return material;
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
  mesh.thinInstanceSetBuffer('matrix', new Float32Array(16), 16, false);
  mesh.thinInstanceSetBuffer('cloudData', new Float32Array(4), 4, false);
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
  let lastCover: CloudCover | null = null;
  let current: readonly WorldCloud[] = [];
  return {
    mesh,
    precipitationShare: (eye, nowMs) => {
      const offset = cloudDriftAt(nowMs);
      return precipitationShareAt(current, eye.x - offset.x, eye.z - offset.z, eye.y);
    },
    update: ({ eye, nowMs, cover, flash }) => {
      const offset = cloudDriftAt(nowMs);
      material.setVector2('cloudDrift', drift.set(offset.x, offset.z));
      material.setFloat('flash', flash);
      if (nowMs - lastRefreshMs < CLOUDS.REFRESH_MS && !coverChanged(lastCover, cover)) return;
      lastRefreshMs = nowMs;
      lastCover = cover;
      const clouds = farthestFirst(
        cloudsInRegion({ centerX: eye.x, centerZ: eye.z, timeMs: nowMs, cover }),
        eye.x - offset.x,
        eye.z - offset.z,
      );
      current = clouds;
      const buffers = cloudInstanceBuffers(clouds);
      mesh.thinInstanceSetBuffer('matrix', buffers.matrices, 16, false);
      mesh.thinInstanceSetBuffer('cloudData', buffers.data, 4, false);
      mesh.thinInstanceCount = clouds.length;
    },
    dispose: () => {
      mesh.dispose(false, true);
      material.dispose();
    },
  };
}
