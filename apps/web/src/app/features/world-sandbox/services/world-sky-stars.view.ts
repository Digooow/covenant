import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Matrix, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { type SkyStar, equatorialUnitVector, skyStarCatalog } from '@covenant/shared';
import skyShaders from './world-sky-shaders.data.json';

/** Estrelas reais (MEL-62): ~5.000 pontos que giram com o tempo sideral e a latitude. */
const SKY_STARS = {
  SHADER: 'covenantSkyStars',
  FAINTEST_MAG: 6.5,
  BRIGHTEST_MAG: -1.5,
  BRIGHTNESS_CURVE: 1.7,
  MIN_BRIGHTNESS: 0.05,
  POINT_SCALE: 1.6,
} as const;

type Rgb = readonly [number, number, number];

/** Cor B−V em três paradas: estrela azul, branca-amarela (sol) e vermelha. */
const STAR_COLOR_STOPS: readonly (readonly [number, Rgb])[] = [
  [-0.3, [0.66, 0.77, 1]],
  [0.6, [1, 0.96, 0.88]],
  [1.6, [1, 0.68, 0.42]],
];

export function starColor(colorIndex: number): Rgb {
  const [first, middle, last] = STAR_COLOR_STOPS;
  if (!first || !middle || !last) return [1, 1, 1];
  const [a, b] = colorIndex < middle[0] ? [first, middle] : [middle, last];
  const t = Math.min(1, Math.max(0, (colorIndex - a[0]) / (b[0] - a[0])));
  const channel = (i: 0 | 1 | 2): number => a[1][i] + (b[1][i] - a[1][i]) * t;
  return [channel(0), channel(1), channel(2)];
}

/** Brilho de exibição (0 a 1): a resposta do olho é logarítmica na magnitude. */
export function starBrightness(magnitude: number): number {
  const span = SKY_STARS.FAINTEST_MAG - SKY_STARS.BRIGHTEST_MAG;
  const linear = Math.min(1, Math.max(0, (SKY_STARS.FAINTEST_MAG - magnitude) / span));
  return Math.max(SKY_STARS.MIN_BRIGHTNESS, linear ** SKY_STARS.BRIGHTNESS_CURVE);
}

function starVertexData(stars: readonly SkyStar[]): VertexData {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  stars.forEach((star, index) => {
    positions.push(...equatorialUnitVector(star));
    colors.push(...starColor(star.colorIndex), starBrightness(star.magnitude));
    indices.push(index);
  });
  const data = new VertexData();
  data.positions = positions;
  data.colors = colors;
  data.indices = indices;
  return data;
}

/** Matriz 3×3 por linhas (equatorial → céu local) no formato do Babylon (vetor linha). */
export function starFrameMatrix(rows: readonly number[], target: Matrix): Matrix {
  const r = (i: number): number => rows[i] ?? 0;
  Matrix.FromValuesToRef(
    r(0),
    r(3),
    r(6),
    0,
    r(1),
    r(4),
    r(7),
    0,
    r(2),
    r(5),
    r(8),
    0,
    0,
    0,
    0,
    1,
    target,
  );
  return target;
}

export interface SkyStarsFrame {
  readonly frameRows: readonly number[];
  readonly cameraPos: Vector3;
  readonly visibility: number;
  readonly timeSec: number;
}

export interface WorldSkyStars {
  readonly mesh: Mesh;
  readonly update: (frame: SkyStarsFrame) => void;
  readonly dispose: () => void;
}

export function createWorldSkyStars(scene: Scene, radiusM: number): WorldSkyStars {
  const isWebGpu = scene.getEngine().isWebGPU;
  if (isWebGpu) {
    ShaderStore.ShadersStoreWGSL[`${SKY_STARS.SHADER}VertexShader`] ??=
      skyShaders.starsVertexWgsl.join('\n');
    ShaderStore.ShadersStoreWGSL[`${SKY_STARS.SHADER}FragmentShader`] ??=
      skyShaders.starsFragmentWgsl.join('\n');
  } else {
    Effect.ShadersStore[`${SKY_STARS.SHADER}VertexShader`] ??= skyShaders.starsVertex.join('\n');
    Effect.ShadersStore[`${SKY_STARS.SHADER}FragmentShader`] ??=
      skyShaders.starsFragment.join('\n');
  }
  const material = new ShaderMaterial('world-sky-stars-mat', scene, SKY_STARS.SHADER, {
    attributes: ['position', 'color'],
    uniforms: [
      'viewProjection',
      'starFrame',
      'cameraPos',
      'radius',
      'visibility',
      'pointScale',
      'time',
    ],
    needAlphaBlending: true,
    shaderLanguage: isWebGpu ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
  });
  material.fillMode = Constants.MATERIAL_PointFillMode;
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setFloat('radius', radiusM);
  material.setFloat('pointScale', SKY_STARS.POINT_SCALE);
  const mesh = new Mesh('world-sky-stars', scene);
  starVertexData(skyStarCatalog()).applyToMesh(mesh);
  mesh.geometry?.clearCachedData();
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const frameMatrix = Matrix.Identity();
  return {
    mesh,
    update: (frame) => {
      mesh.isVisible = frame.visibility > 0.002;
      if (!mesh.isVisible) return;
      material.setMatrix('starFrame', starFrameMatrix(frame.frameRows, frameMatrix));
      material.setVector3('cameraPos', frame.cameraPos);
      material.setFloat('visibility', frame.visibility);
      material.setFloat('time', frame.timeSec);
    },
    dispose: () => {
      mesh.dispose(false, false);
      material.dispose();
    },
  };
}
