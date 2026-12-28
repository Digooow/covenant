import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { VISTA_ENABLED } from '../vista/vista-mode';
import { vistaSkyFragment } from '../vista/vista-shaders';
import type { AtmosphereLuts } from './world-atmosphere-luts.view';
import {
  ATMOSPHERE_FOG_DECLARATIONS,
  ATMOSPHERE_FOG_UNIFORMS,
  atmosphereGlslHeader,
} from './world-atmosphere.shaders';
import { NOISE_LUT_VALUE, NOISE_SAMPLER, groundNoiseOf } from './world-ground-tone';
import { skyHorizonGlslConstants } from './world-sky-horizon.model';
import skyShaders from './world-sky-shaders.data.json';

/**
 * Domo do céu real (MEL-62): a cor vem da tabela da atmosfera redonda (MEL-68), calculada da
 * altura real da câmera e disco do sol pela transmitância. Rente ao horizonte (até ~17°, `world-sky-horizon.model.ts`) o domo
 * passa para a mesma cor do ar que a névoa usa no chão distante (uniformes `atmoIn*`): sem isso a
 * tabela pintava ali uma faixa lisa oliva de dia e preta à noite, colada no chão. As nuvens são elementos do mundo
 * (MEL-71, `world-clouds.view.ts`), fora do domo.
 */
const SKY_DOME = {
  SHADER: 'covenantSkyDome',
  SEGMENTS: 40,
} as const;

export type SkyVec3 = readonly [number, number, number];

export interface SkyDomeFrame {
  readonly sunDir: SkyVec3;
  readonly cameraPos: Vector3;
}

export interface WorldSkyDome {
  readonly mesh: Mesh;
  readonly update: (frame: SkyDomeFrame) => void;
  readonly dispose: () => void;
}

function registerShaders(tier: HardwareTier): void {
  const vertex = `${SKY_DOME.SHADER}VertexShader`;
  const fragment = `${SKY_DOME.SHADER}FragmentShader`;
  Effect.ShadersStore[vertex] ??= skyShaders.skyVertex.join('\n');
  Effect.ShadersStore[fragment] ??= vistaSkyFragment(skyShaders.skyFragment)
    .join('\n')
    .replace('__ATMO_HEADER__', `${atmosphereGlslHeader(tier)}\n${ATMOSPHERE_FOG_DECLARATIONS}`)
    .replace('__SKY_HORIZON_CONSTANTS__', skyHorizonGlslConstants())
    .replace('__NOISE_VALUE_GLSL__', `uniform sampler2D ${NOISE_SAMPLER};\n${NOISE_LUT_VALUE}`);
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
    uniforms: ['worldViewProjection', 'sunDir', 'cameraPos', ...ATMOSPHERE_FOG_UNIFORMS],
    samplers: ['skyViewLut', 'transmittanceLut', ...(VISTA_ENABLED ? [NOISE_SAMPLER] : [])],
  });
  material.setTexture('skyViewLut', luts.skyView);
  material.setTexture('transmittanceLut', luts.transmittance);
  if (VISTA_ENABLED) material.setTexture(NOISE_SAMPLER, groundNoiseOf(scene));
  material.backFaceCulling = false;
  material.fogEnabled = false;
  material.freeze();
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
  mesh.doNotSyncBoundingInfo = true;
  const sun = new Vector3();
  return {
    mesh,
    update: (frame) => {
      material.setVector3('sunDir', sun.set(...frame.sunDir));
      material.setVector3('cameraPos', frame.cameraPos);
    },
    dispose: () => {
      mesh.dispose(false, false);
      material.dispose();
    },
  };
}
