import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Matrix, Vector2, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import {
  type HardwareTier,
  type SkyStar,
  equatorialUnitVector,
  milkyWayStars,
  skyStarCatalog,
} from '@covenant/shared';
import skyShaders from './world-sky-shaders.data.json';

/**
 * Estrelas reais (MEL-62): as ~5.000 do catálogo mais milhares de estrelas fracas da Via Láctea
 * (`milkyWayStars`, 26/12), todas girando com o tempo sideral e a latitude.
 */
export const SKY_STARS = {
  SHADER: 'covenantSkyStars',
  FAINTEST_MAG: 9.5,
  BRIGHTEST_MAG: -1.5,
  BRIGHTNESS_CURVE: 1.25,
  MIN_BRIGHTNESS: 0.05,
  POINT_SCALE: 2.1,
  ORDER: 2,
  /** Estrelas fracas extras por perfil (o Lite também vê a Via Láctea, com menos pontos). */
  MILKY_WAY_COUNT: { ultra: 45_000, balanced: 26_000, lite: 12_000 },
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

/** Cantos do quadradinho de cada estrela (0 a 1, viram o brilho redondo no fragmento). */
const STAR_CORNERS = [0, 0, 1, 0, 1, 1, 0, 1] as const;

/**
 * Cada estrela é um quadradinho do tamanho em pixels do antigo ponto, montado no vertex shader.
 * O WebGPU só desenha pontos de 1 pixel, e o ponto maior invalidava o quadro inteiro (tela preta
 * na Arc B580, 2026-12-26); no WebGL2 o céu fica igual.
 */
export function starVertexData(stars: readonly SkyStar[]): VertexData {
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  stars.forEach((star, index) => {
    const unit = equatorialUnitVector(star);
    const color = [...starColor(star.colorIndex), starBrightness(star.magnitude)];
    for (let corner = 0; corner < 4; corner += 1) {
      positions.push(...unit);
      colors.push(...color);
    }
    uvs.push(...STAR_CORNERS);
    const base = index * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const data = new VertexData();
  data.positions = positions;
  data.colors = colors;
  data.uvs = uvs;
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
  /** Seno da altura do horizonte (negativo no voo alto, quando a curva do planeta desce). */
  readonly horizonY: number;
}

export interface WorldSkyStars {
  readonly mesh: Mesh;
  readonly update: (frame: SkyStarsFrame) => void;
  readonly dispose: () => void;
}

/** Catálogo real mais as estrelas fracas da Via Láctea do perfil. */
export function skyStarsFor(tier: HardwareTier): readonly SkyStar[] {
  return [...skyStarCatalog(), ...milkyWayStars(SKY_STARS.MILKY_WAY_COUNT[tier])];
}

function registerStarShaders(isWebGpu: boolean): void {
  const store = isWebGpu ? ShaderStore.ShadersStoreWGSL : Effect.ShadersStore;
  store[`${SKY_STARS.SHADER}VertexShader`] ??= (
    isWebGpu ? skyShaders.starsVertexWgsl : skyShaders.starsVertex
  ).join('\n');
  store[`${SKY_STARS.SHADER}FragmentShader`] ??= (
    isWebGpu ? skyShaders.starsFragmentWgsl : skyShaders.starsFragment
  ).join('\n');
}

export function createWorldSkyStars(
  scene: Scene,
  radiusM: number,
  tier: HardwareTier,
): WorldSkyStars {
  const engine = scene.getEngine();
  const isWebGpu = engine.isWebGPU;
  registerStarShaders(isWebGpu);
  const material = new ShaderMaterial('world-sky-stars-mat', scene, SKY_STARS.SHADER, {
    attributes: ['position', 'color', 'uv'],
    uniforms: [
      'viewProjection',
      'starFrame',
      'cameraPos',
      'radius',
      'visibility',
      'pointScale',
      'time',
      'screenSize',
      'horizonY',
    ],
    needAlphaBlending: true,
    shaderLanguage: isWebGpu ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setFloat('radius', radiusM);
  material.setFloat('pointScale', SKY_STARS.POINT_SCALE);
  material.freeze();
  const mesh = new Mesh('world-sky-stars', scene);
  starVertexData(skyStarsFor(tier)).applyToMesh(mesh);
  mesh.geometry?.clearCachedData();
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.alphaIndex = SKY_STARS.ORDER;
  const frameMatrix = Matrix.Identity();
  const screen = new Vector2(1, 1);
  return {
    mesh,
    update: (frame) => {
      mesh.isVisible = frame.visibility > 0.002;
      if (!mesh.isVisible) return;
      material.setMatrix('starFrame', starFrameMatrix(frame.frameRows, frameMatrix));
      material.setVector3('cameraPos', frame.cameraPos);
      material.setFloat('visibility', frame.visibility);
      material.setFloat('time', frame.timeSec);
      material.setFloat('horizonY', frame.horizonY);
      screen.set(engine.getRenderWidth(), engine.getRenderHeight());
      material.setVector2('screenSize', screen);
    },
    dispose: () => {
      mesh.dispose(false, false);
      material.dispose();
    },
  };
}
