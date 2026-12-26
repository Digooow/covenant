import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldMapLayout, WorldWindState } from '@covenant/shared';
import type { AtmosphereLuts } from './world-atmosphere-luts.view';
import {
  ATMOSPHERE_FOG_GLSL,
  ATMOSPHERE_FOG_TOKEN,
  ATMOSPHERE_FOG_UNIFORMS,
  atmosphereGlslHeader,
} from './world-atmosphere.shaders';
import {
  PLANET_CURVE_GLSL_DROP,
  curvatureDropAt,
  updateShaderPlanetCurve,
} from './world-curvature.model';
import { WATER_DEPTH } from './world-water-depth.model';
import { WATER_ICE } from './world-water-ice.model';
import { type WaterDepthTextures, createWaterDepthTextures } from './world-water-depth.view';
import { createUnderwaterController } from './world-water-underwater.view';
import waterShaders from './world-water-shaders.data.json';

/**
 * Água e oceanos (MEL-72, doc 38 §9.3): material próprio no lugar do padrão de cor única.
 * A malha continua a grade que segue o jogador (no máximo 120 m entre vértices, para não
 * descolar da curva); as ondas são calculadas por pixel, então ficam iguais em qualquer grade.
 */
const WATER_MIN_SIZE_M = 420;
const WATER_DEFAULT_SUBDIVISIONS = 64;
const WATER_BOUNDS_PAD_Y_M = 5;
/**
 * Distância máxima entre vértices da água. A curvatura do planeta é aplicada por vértice; entre
 * vértices a água vira uma corda reta, que fica abaixo da curva em lado²/(8·raio). Com lado de
 * ~580 m (água de 47 km com 80 divisões) a água descia ~0,7 m e o fundo do mar raso aparecia
 * por cima, em discos. Com 120 m a água fica a menos de 3 cm da curva.
 */
const WATER_MAX_CELL_M = 120;
const WATER_MAX_SUBDIVISIONS = 512;
const WATER_MIN_SECTORS = 24;
const WATER_NEAR_BAND_M = 5_000;
const WATER_RING_GROWTH_MIN = 1.12;
const WATER_RING_GROWTH_MAX = 1.32;
const WATER_RING_GROWTH_BASE = 1.38;
const WATER_RING_GROWTH_SLOPE = 0.0025;
const WATER_SHADER = 'covenantWater';
const WATER_MATERIAL_NAME = 'world-water-mat';
/** Período do relógio das ondas (s): mantém a fase pequena para o float da placa de vídeo. */
const WAVE_CLOCK_PERIOD_S = 3_600;
const CALM_WIND: WorldWindState = { dirX: 1, dirZ: 0, speedMps: 3 };
const FALLBACK_SKY = new Color3(0.6, 0.71, 0.86);

/** Divisões da água: as do aparelho, ou mais quando a água é grande, para não descolar da curva. */
export function waterSubdivisionsFor(sizeM: number, tierSubdivisions: number): number {
  const needed = Math.ceil(sizeM / WATER_MAX_CELL_M);
  return Math.min(WATER_MAX_SUBDIVISIONS, Math.max(tierSubdivisions, needed));
}

/** Raios concêntricos híbridos: passo <= 120 m até 5 km (flecha <= 3 cm) e expansão geométrica depois. */
export function waterRingRadii(outerRadiusM: number, tierSubdivisions: number): number[] {
  const maxRadius = Math.max(WATER_MAX_CELL_M, outerRadiusM);
  const nearEnd = Math.min(maxRadius, WATER_NEAR_BAND_M);
  const nearRings = Math.max(1, Math.ceil(nearEnd / WATER_MAX_CELL_M));
  const nearStep = nearEnd / nearRings;
  const radii: number[] = [];
  for (let i = 1; i <= nearRings; i += 1) {
    radii.push(nearStep * i);
  }
  const sectors = Math.max(WATER_MIN_SECTORS, Math.round(tierSubdivisions));
  const growth = Math.max(
    WATER_RING_GROWTH_MIN,
    Math.min(WATER_RING_GROWTH_MAX, WATER_RING_GROWTH_BASE - sectors * WATER_RING_GROWTH_SLOPE),
  );
  let current = nearEnd;
  let step = nearStep;
  while (current < maxRadius) {
    step *= growth;
    const next = current + step;
    if (next >= maxRadius) {
      radii.push(maxRadius);
      break;
    }
    radii.push(next);
    current = next;
  }
  return radii;
}

function buildRadialWaterData(outerRadiusM: number, tierSubdivisions: number): VertexData {
  const sectors = Math.max(WATER_MIN_SECTORS, Math.round(tierSubdivisions));
  const radii = waterRingRadii(outerRadiusM, sectors);
  const ringCount = radii.length;
  const vertexCount = 1 + ringCount * sectors;
  const positions = new Float32Array(vertexCount * 3);
  const triCount = sectors * (2 * ringCount - 1);
  const indices =
    vertexCount <= 65_535 ? new Uint16Array(triCount * 3) : new Uint32Array(triCount * 3);
  const cos = new Float32Array(sectors);
  const sin = new Float32Array(sectors);
  const angleStep = (Math.PI * 2) / sectors;
  for (let s = 0; s < sectors; s += 1) {
    const angle = s * angleStep;
    cos[s] = Math.cos(angle);
    sin[s] = Math.sin(angle);
  }
  let vOff = 3;
  for (let r = 0; r < ringCount; r += 1) {
    const radius = radii[r] ?? 0;
    for (let s = 0; s < sectors; s += 1) {
      positions[vOff] = radius * (cos[s] ?? 0);
      positions[vOff + 2] = radius * (sin[s] ?? 0);
      vOff += 3;
    }
  }
  let iOff = 0;
  for (let s = 0; s < sectors; s += 1) {
    const next = (s + 1) % sectors;
    indices[iOff++] = 0;
    indices[iOff++] = 1 + next;
    indices[iOff++] = 1 + s;
  }
  for (let r = 0; r < ringCount - 1; r += 1) {
    const inner = 1 + r * sectors;
    const outer = inner + sectors;
    for (let s = 0; s < sectors; s += 1) {
      const next = (s + 1) % sectors;
      const i0 = inner + s;
      const i1 = inner + next;
      const o0 = outer + s;
      const o1 = outer + next;
      indices[iOff++] = i0;
      indices[iOff++] = o1;
      indices[iOff++] = o0;
      indices[iOff++] = i0;
      indices[iOff++] = i1;
      indices[iOff++] = o1;
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  return data;
}

/** Malha polar concêntrica sem T-junctions: reduz >95% dos triângulos frente ao grid 512×512. */
export function createRadialWaterMesh(
  scene: Scene,
  outerRadiusM: number,
  tierSubdivisions: number,
): Mesh {
  const mesh = new Mesh('world-water', scene);
  buildRadialWaterData(outerRadiusM, tierSubdivisions).applyToMesh(mesh);
  mesh.geometry?.clearCachedData();
  return mesh;
}

function registerWaterShaders(): void {
  const vs = `${WATER_SHADER}VertexShader`;
  const fs = `${WATER_SHADER}FragmentShader`;
  Effect.ShadersStore[vs] ??= waterShaders.vertex
    .join('\n')
    .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
  Effect.ShadersStore[fs] ??= waterShaders.fragment
    .join('\n')
    .replace('__ATMO_HEADER__', atmosphereGlslHeader('lite'))
    .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL)
    .replace('__DEPTH_LAND_M__', WATER_DEPTH.LAND_M.toFixed(1))
    .replace('__DEPTH_MAX_M__', WATER_DEPTH.MAX_DEPTH_M.toFixed(1))
    .replace('__DEPTH_LAND_SHARE__', WATER_DEPTH.LAND_SHARE.toFixed(3))
    .replace('__RELIEF_MAX_M__', WATER_DEPTH.RELIEF_MAX_M.toFixed(1))
    .replace('__ICE_MAX_DEPTH_M__', WATER_ICE.MAX_DEPTH_M.toFixed(1));
}

interface WaterHandle {
  readonly material: ShaderMaterial;
  readonly wind: Vector4;
  skyBound: boolean;
}

const WATER_BY_SCENE = new WeakMap<Scene, WaterHandle>();

function createWaterMaterial(scene: Scene, depth: WaterDepthTextures): WaterHandle {
  registerWaterShaders();
  const material = new ShaderMaterial(WATER_MATERIAL_NAME, scene, WATER_SHADER, {
    attributes: ['position'],
    uniforms: [
      'world',
      'viewProjection',
      'planetCurve',
      'cameraPos',
      'time',
      'wind',
      'sunDirection',
      'glintColor',
      'skyTint',
      'skyReady',
      'fallbackSky',
      'depthNearRect',
      'depthFarRect',
      'ice',
      ...ATMOSPHERE_FOG_UNIFORMS,
    ],
    samplers: ['skyViewLut', 'transmittanceLut', 'depthNear', 'depthFar', 'reliefFar'],
    needAlphaBlending: true,
  });
  material.backFaceCulling = false;
  const wind = new Vector4(CALM_WIND.dirX, CALM_WIND.dirZ, CALM_WIND.speedMps, 0);
  material.setVector4('wind', wind);
  material.setFloat('skyReady', 0);
  material.setFloat('ice', 0);
  material.setColor3('fallbackSky', FALLBACK_SKY);
  material.setColor3('skyTint', Color3.White());
  material.setColor3('glintColor', Color3.White());
  material.setVector3('sunDirection', new Vector3(-0.3, -0.8, -0.5));
  material.setTexture('depthNear', depth.near);
  material.setTexture('depthFar', depth.far);
  material.setTexture('reliefFar', depth.relief);
  material.setVector4('depthNearRect', depth.nearRect);
  material.setVector4('depthFarRect', depth.farRect);
  const curve = new Vector4();
  const camera = new Vector3();
  material.onBindObservable.add(() => {
    updateShaderPlanetCurve(scene, material, curve);
    const eye = scene.activeCamera?.globalPosition;
    if (eye) material.setVector3('cameraPos', camera.copyFrom(eye));
    material.setFloat('time', (performance.now() / 1000) % WAVE_CLOCK_PERIOD_S);
  });
  material.freeze();
  return { material, wind, skyBound: false };
}

/** Liga o reflexo da água às tabelas do céu novo (uma vez; chamar de novo não faz nada). */
export function connectWaterSky(scene: Scene, luts: AtmosphereLuts): void {
  const handle = WATER_BY_SCENE.get(scene);
  if (!handle || handle.skyBound) return;
  handle.material.setTexture('skyViewLut', luts.skyView);
  handle.material.setTexture('transmittanceLut', luts.transmittance);
  handle.material.setFloat('skyReady', 1);
  handle.skyBound = true;
}

/** Ondas pelo vento real da região (ou brisa calma sem previsão). */
export function setWaterWind(scene: Scene, wind: WorldWindState | null): void {
  const handle = WATER_BY_SCENE.get(scene);
  if (!handle) return;
  const real = wind ?? CALM_WIND;
  handle.wind.set(real.dirX, real.dirZ, real.speedMps, 0);
}

/** Gelo na água rasa (0 a 1, `waterIceShare`): chamado no ritmo do tom do céu. */
export function setWaterIce(scene: Scene, share: number): void {
  WATER_BY_SCENE.get(scene)?.material.setFloat('ice', share);
}

export interface FollowingWater {
  readonly follow: (x: number, z: number) => void;
  readonly isSubmerged?: () => boolean;
  readonly dispose: () => void;
}

export function createFollowingWater(
  scene: Scene,
  layout: WorldMapLayout,
  sizeM: number = WATER_MIN_SIZE_M,
  subdivisions: number = WATER_DEFAULT_SUBDIVISIONS,
): FollowingWater {
  const size = Math.max(WATER_MIN_SIZE_M, sizeM);
  const outerRadiusM = (size / 2) * Math.SQRT2;
  const maxDropM = curvatureDropAt(outerRadiusM);
  const water = createRadialWaterMesh(scene, outerRadiusM, subdivisions);
  water.position.y = layout.waterLevelM;
  const depth = createWaterDepthTextures(scene, layout);
  const handle = createWaterMaterial(scene, depth);
  const underwater = createUnderwaterController(scene, layout.waterLevelM);
  WATER_BY_SCENE.set(scene, handle);
  water.material = handle.material;
  water.isPickable = false;
  water.doNotSyncBoundingInfo = true;
  water.setBoundingInfo(
    new BoundingInfo(
      new Vector3(-outerRadiusM, -maxDropM - WATER_BOUNDS_PAD_Y_M, -outerRadiusM),
      new Vector3(outerRadiusM, WATER_BOUNDS_PAD_Y_M, outerRadiusM),
    ),
  );
  let lastX = Number.NaN;
  let lastZ = Number.NaN;
  return {
    follow: (x, z) => {
      if (x === lastX && z === lastZ) return;
      lastX = x;
      lastZ = z;
      water.position.x = x;
      water.position.z = z;
      depth.follow(x, z);
    },
    isSubmerged: () => underwater.isSubmerged(),
    dispose: () => {
      WATER_BY_SCENE.delete(scene);
      underwater.dispose();
      water.dispose(false, false);
      handle.material.dispose();
      depth.dispose();
    },
  };
}
