import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import skyShaders from './world-sky-shaders.data.json';

/** Domo do céu real (MEL-62): dispersão atmosférica, disco do sol e nuvens pela cobertura real. */
const SKY_DOME = {
  SHADER: 'covenantSkyDome',
  SEGMENTS: 40,
} as const;

export type SkyVec3 = readonly [number, number, number];

export interface SkyDomeFrame {
  readonly sunDir: SkyVec3;
  readonly moonDir: SkyVec3;
  /** Luar no céu: fração iluminada × lua acima do horizonte × noite. */
  readonly moonLight: number;
  /** Nuvens baixas, médias, altas (0 a 1) e opacidade geral. */
  readonly clouds: readonly [number, number, number, number];
  readonly cloudOffsetM: readonly [number, number];
  readonly cameraPos: Vector3;
  readonly flash: number;
  /** Cor da névoa: o horizonte e tudo abaixo dele ficam iguais ao fundo do terreno (doc 37 §4). */
  readonly haze: SkyVec3;
}

export interface WorldSkyDome {
  readonly mesh: Mesh;
  readonly update: (frame: SkyDomeFrame) => void;
}

function registerShaders(): void {
  const vertex = `${SKY_DOME.SHADER}VertexShader`;
  const fragment = `${SKY_DOME.SHADER}FragmentShader`;
  Effect.ShadersStore[vertex] ??= skyShaders.skyVertex.join('\n');
  Effect.ShadersStore[fragment] ??= skyShaders.skyFragment.join('\n');
}

export function skyQualityDefines(tier: HardwareTier): string[] {
  const quality = skyShaders.quality[tier];
  return [
    `#define SKY_STEPS ${quality.steps}`,
    `#define SKY_LIGHT_STEPS ${quality.lightSteps}`,
    `#define CLOUD_OCTAVES ${quality.octaves}`,
  ];
}

export function createWorldSkyDome(
  scene: Scene,
  diameterM: number,
  tier: HardwareTier,
): WorldSkyDome {
  registerShaders();
  const material = new ShaderMaterial('world-sky-real-mat', scene, SKY_DOME.SHADER, {
    attributes: ['position'],
    uniforms: [
      'worldViewProjection',
      'sunDir',
      'moonDir',
      'moonLight',
      'clouds',
      'cloudOffset',
      'cameraPos',
      'flash',
      'hazeColor',
    ],
    defines: skyQualityDefines(tier),
  });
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
  const moon = new Vector3();
  const clouds = new Vector4();
  const offset = new Vector2();
  const haze = new Vector3();
  return {
    mesh,
    update: (frame) => {
      material.setVector3('sunDir', sun.set(...frame.sunDir));
      material.setVector3('moonDir', moon.set(...frame.moonDir));
      material.setFloat('moonLight', frame.moonLight);
      material.setVector4('clouds', clouds.set(...frame.clouds));
      material.setVector2('cloudOffset', offset.set(...frame.cloudOffsetM));
      material.setVector3('cameraPos', frame.cameraPos);
      material.setFloat('flash', frame.flash);
      material.setVector3('hazeColor', haze.set(...frame.haze));
    },
  };
}
