import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import type { AtmosphereLuts } from './world-atmosphere-luts.view';
import { atmosphereGlslHeader } from './world-atmosphere.shaders';
import skyShaders from './world-sky-shaders.data.json';

/**
 * Domo do céu real (MEL-62): a cor vem da tabela da atmosfera redonda (MEL-68), calculada da
 * altura real da câmera; disco do sol pela transmitância e nuvens pela cobertura real.
 */
const SKY_DOME = {
  SHADER: 'covenantSkyDome',
  SEGMENTS: 40,
} as const;

export type SkyVec3 = readonly [number, number, number];

export interface SkyDomeFrame {
  readonly sunDir: SkyVec3;
  /** Luar no céu: fração iluminada × lua acima do horizonte × noite. */
  readonly moonLight: number;
  /** Nuvens baixas, médias, altas (0 a 1) e opacidade geral. */
  readonly clouds: readonly [number, number, number, number];
  readonly cloudOffsetM: readonly [number, number];
  readonly cameraPos: Vector3;
  readonly flash: number;
}

export interface WorldSkyDome {
  readonly mesh: Mesh;
  readonly update: (frame: SkyDomeFrame) => void;
}

function registerShaders(tier: HardwareTier): void {
  const vertex = `${SKY_DOME.SHADER}VertexShader`;
  const fragment = `${SKY_DOME.SHADER}FragmentShader`;
  Effect.ShadersStore[vertex] ??= skyShaders.skyVertex.join('\n');
  Effect.ShadersStore[fragment] ??= skyShaders.skyFragment
    .join('\n')
    .replace('__ATMO_HEADER__', atmosphereGlslHeader(tier));
}

export function skyQualityDefines(tier: HardwareTier): string[] {
  return [`#define CLOUD_OCTAVES ${skyShaders.quality[tier].octaves}`];
}

export function createWorldSkyDome(
  scene: Scene,
  diameterM: number,
  tier: HardwareTier,
  luts: AtmosphereLuts,
): WorldSkyDome {
  registerShaders(tier);
  const material = new ShaderMaterial('world-sky-real-mat', scene, SKY_DOME.SHADER, {
    attributes: ['position'],
    uniforms: [
      'worldViewProjection',
      'sunDir',
      'moonLight',
      'clouds',
      'cloudOffset',
      'cameraPos',
      'flash',
    ],
    samplers: ['skyViewLut', 'transmittanceLut'],
    defines: skyQualityDefines(tier),
  });
  material.setTexture('skyViewLut', luts.skyView);
  material.setTexture('transmittanceLut', luts.transmittance);
  material.backFaceCulling = false;
  material.fogEnabled = false;
  const mesh = CreateSphere(
    'world-sky-real',
    { diameter: diameterM, segments: SKY_DOME.SEGMENTS, sideOrientation: Mesh.BACKSIDE },
    scene,
  );
  mesh.material = material;
  mesh.infiniteDistance = true;
  mesh.isPickable = false;
  mesh.applyFog = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const sun = new Vector3();
  const clouds = new Vector4();
  const offset = new Vector2();
  return {
    mesh,
    update: (frame) => {
      material.setVector3('sunDir', sun.set(...frame.sunDir));
      material.setFloat('moonLight', frame.moonLight);
      material.setVector4('clouds', clouds.set(...frame.clouds));
      material.setVector2('cloudOffset', offset.set(...frame.cloudOffsetM));
      material.setVector3('cameraPos', frame.cameraPos);
      material.setFloat('flash', frame.flash);
    },
  };
}
