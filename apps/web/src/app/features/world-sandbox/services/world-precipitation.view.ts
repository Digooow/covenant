import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import skyShaders from './world-sky-shaders.data.json';

/**
 * Chuva e neve do clima real (MEL-62, ceu-e-clima-real.md §5.3): quads leves que caem numa caixa
 * presa à câmera, animados só no shader (sem física nem CPU por gota). A quantidade visível
 * segue a chuva em mm/h ou a neve em cm/h; o vento real inclina e arrasta.
 */
export const PRECIPITATION = {
  SHADER: 'covenantPrecipitation',
  DROPS: { ultra: 16_000, balanced: 9_000, lite: 4_000 },
  RAIN: { BOX_M: 40, HEIGHT_M: 24, FALL_MPS: 9, LENGTH_M: 0.7, WIDTH_M: 0.02, SWAY_M: 0 },
  SNOW: { BOX_M: 30, HEIGHT_M: 18, FALL_MPS: 1.2, LENGTH_M: 0.06, WIDTH_M: 0.06, SWAY_M: 0.3 },
  RAIN_FULL_MMH: 8,
  SNOW_FULL_CMH: 2,
  MIN_AMOUNT: 0.08,
  RAIN_TINT: [0.72, 0.76, 0.82],
  SNOW_TINT: [0.96, 0.97, 1],
  RAIN_OPACITY: 0.38,
  SNOW_OPACITY: 0.85,
} as const;

type PrecipitationKind = 'RAIN' | 'SNOW';

/** Semente determinística por gota (sem `Math.random`), igual em toda execução. */
function seedAt(index: number, salt: number): number {
  const x = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43_758.5453;
  return x - Math.floor(x);
}

export function precipitationVertexData(count: number): VertexData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const seed = [seedAt(i, 1), seedAt(i, 2), seedAt(i, 3)];
    for (const [u, v] of [
      [-0.5, 0],
      [0.5, 0],
      [0.5, 1],
      [-0.5, 1],
    ] as const) {
      positions.push(...seed);
      uvs.push(u, v);
    }
    const base = i * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}

/** Quanto da caixa aparece (0 a 1) pela intensidade real. */
export function precipitationAmount(kind: PrecipitationKind, rate: number): number {
  const full = kind === 'RAIN' ? PRECIPITATION.RAIN_FULL_MMH : PRECIPITATION.SNOW_FULL_CMH;
  if (rate <= 0) return 0;
  return Math.min(1, Math.max(PRECIPITATION.MIN_AMOUNT, rate / full));
}

export interface PrecipitationFrame {
  readonly cameraPos: Vector3;
  readonly cameraRight: Vector3;
  readonly windX: number;
  readonly windZ: number;
  readonly timeSec: number;
  readonly rainMmH: number;
  readonly snowCmH: number;
  /** Luz do céu (0 a 1): a chuva escurece à noite. */
  readonly light: number;
}

interface PrecipitationLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  readonly tint: Color3;
}

function createLayer(scene: Scene, kind: PrecipitationKind, count: number): PrecipitationLayer {
  const rules = PRECIPITATION[kind];
  const material = new ShaderMaterial(
    `world-${kind.toLowerCase()}-mat`,
    scene,
    PRECIPITATION.SHADER,
    {
      attributes: ['position', 'uv'],
      uniforms: [
        'viewProjection',
        'cameraPos',
        'cameraRight',
        'box',
        'drop',
        'wind',
        'time',
        'amount',
        'tint',
        'opacity',
      ],
      defines: kind === 'SNOW' ? ['#define SNOW'] : [],
      needAlphaBlending: true,
    },
  );
  material.alphaMode = Constants.ALPHA_COMBINE;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setVector4(
    'box',
    new Vector4(rules.BOX_M, rules.HEIGHT_M, rules.FALL_MPS, rules.LENGTH_M),
  );
  material.setVector2('drop', new Vector2(rules.WIDTH_M, rules.SWAY_M));
  const mesh = new Mesh(`world-${kind.toLowerCase()}`, scene);
  precipitationVertexData(count).applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isVisible = false;
  return { mesh, material, tint: new Color3(1, 1, 1) };
}

export interface WorldPrecipitation {
  readonly rain: Mesh;
  readonly snow: Mesh;
  readonly update: (frame: PrecipitationFrame) => void;
  readonly dispose: () => void;
}

function updateLayer(
  layer: PrecipitationLayer,
  kind: PrecipitationKind,
  amount: number,
  frame: PrecipitationFrame,
  wind: Vector2,
): void {
  layer.mesh.isVisible = amount > 0;
  if (!layer.mesh.isVisible) return;
  const tint = kind === 'RAIN' ? PRECIPITATION.RAIN_TINT : PRECIPITATION.SNOW_TINT;
  const opacity = kind === 'RAIN' ? PRECIPITATION.RAIN_OPACITY : PRECIPITATION.SNOW_OPACITY;
  const scale = 0.35 + 0.65 * frame.light;
  layer.tint.set(tint[0] * scale, tint[1] * scale, tint[2] * scale);
  const material = layer.material;
  material.setFloat('amount', amount);
  material.setFloat('time', frame.timeSec);
  material.setVector3('cameraPos', frame.cameraPos);
  material.setVector3('cameraRight', frame.cameraRight);
  material.setVector2('wind', wind);
  material.setColor3('tint', layer.tint);
  material.setFloat('opacity', opacity);
}

export function createWorldPrecipitation(scene: Scene, tier: HardwareTier): WorldPrecipitation {
  Effect.ShadersStore[`${PRECIPITATION.SHADER}VertexShader`] ??= skyShaders.precipVertex.join('\n');
  Effect.ShadersStore[`${PRECIPITATION.SHADER}FragmentShader`] ??=
    skyShaders.precipFragment.join('\n');
  const count = PRECIPITATION.DROPS[tier];
  const rain = createLayer(scene, 'RAIN', count);
  const snow = createLayer(scene, 'SNOW', Math.round(count / 2));
  const wind = new Vector2();
  return {
    rain: rain.mesh,
    snow: snow.mesh,
    update: (frame) => {
      wind.set(frame.windX, frame.windZ);
      updateLayer(rain, 'RAIN', precipitationAmount('RAIN', frame.rainMmH), frame, wind);
      updateLayer(snow, 'SNOW', precipitationAmount('SNOW', frame.snowCmH), frame, wind);
    },
    dispose: () => {
      rain.mesh.dispose(false, false);
      rain.material.dispose();
      snow.mesh.dispose(false, false);
      snow.material.dispose();
    },
  };
}
