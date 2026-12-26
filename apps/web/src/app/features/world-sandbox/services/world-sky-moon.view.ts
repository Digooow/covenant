import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { horizonDipRad } from './world-atmosphere-air.model';
import { atmosphereGlslHeader } from './world-atmosphere.shaders';
import skyShaders from './world-sky-shaders.data.json';
import type { SkyVec3 } from './world-sky-dome.view';

/**
 * Lua (MEL-62, refeita em 26/12): esfera iluminada pela direção real do sol, então a fase sai
 * da geometria. O disco tem 2,4° (4,5× o real) para ficar proeminente. Os mares e as crateras
 * claras (Tycho e Copérnico) ficam no lugar certo da face visível, com o norte da lua apontado
 * para o polo celeste: no hemisfério sul ela aparece "de cabeça para baixo", como no céu real.
 * O lado escuro recebe a luz cinzenta da Terra e a curva do planeta tapa a lua no voo alto.
 */
export const SKY_MOON = {
  SHADER: 'covenantSkyMoon',
  ANGULAR_DIAMETER_DEG: 2.4,
  SEGMENTS: 40,
  /** Luz da Terra no lado escuro: forte na lua crescente fina, some perto da cheia. */
  EARTHSHINE: 0.09,
  /** A lua vem primeiro entre as camadas do céu e grava profundidade: tapa as estrelas atrás. */
  ORDER: 0,
} as const;

export interface SkyMoonFrame {
  readonly moonDir: SkyVec3;
  readonly sunDir: SkyVec3;
  /** Polo norte celeste no céu local (o norte da lua aponta para ele). */
  readonly northPole: SkyVec3;
  readonly cameraPos: Vector3;
  /** Fração iluminada do disco (0 lua nova, 1 cheia). */
  readonly illumination: number;
  /** Quanto as nuvens escondem a lua (0 a 1). */
  readonly veil: number;
}

export interface WorldSkyMoon {
  readonly mesh: Mesh;
  readonly update: (frame: SkyMoonFrame) => void;
  readonly dispose: () => void;
}

/** A lua aparece enquanto o centro não desce atrás da curva do planeta vista daquela altura. */
export function moonAboveHorizon(moonY: number, cameraHeightM: number): boolean {
  return moonY > Math.sin(horizonDipRad(cameraHeightM)) - 0.02;
}

function registerMoonShader(tier: HardwareTier): string {
  const name = `${SKY_MOON.SHADER}_${tier}`;
  Effect.ShadersStore[`${name}VertexShader`] ??= skyShaders.moonVertex.join('\n');
  Effect.ShadersStore[`${name}FragmentShader`] ??= skyShaders.moonFragment
    .join('\n')
    .replace('__ATMO_HEADER__', atmosphereGlslHeader(tier));
  return name;
}

export function createWorldSkyMoon(
  scene: Scene,
  radiusM: number,
  tier: HardwareTier,
): WorldSkyMoon {
  const material = new ShaderMaterial('world-sky-moon-mat', scene, registerMoonShader(tier), {
    attributes: ['position', 'normal'],
    uniforms: [
      'world',
      'viewProjection',
      'sunDir',
      'moonDir',
      'moonNorth',
      'cameraPos',
      'cameraHeight',
      'veil',
      'earthshine',
    ],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.forceDepthWrite = true;
  material.freeze();
  const diameter = 2 * radiusM * Math.tan(((SKY_MOON.ANGULAR_DIAMETER_DEG / 2) * Math.PI) / 180);
  const mesh = CreateSphere('world-sky-moon', { diameter, segments: SKY_MOON.SEGMENTS }, scene);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.applyFog = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.alphaIndex = SKY_MOON.ORDER;
  const sun = new Vector3();
  const dir = new Vector3();
  const north = new Vector3();
  return {
    mesh,
    update: (frame) => {
      const [x, y, z] = frame.moonDir;
      const cam = frame.cameraPos;
      mesh.isVisible = moonAboveHorizon(y, cam.y) && frame.veil < 0.98;
      if (!mesh.isVisible) return;
      mesh.position.set(cam.x + x * radiusM, cam.y + y * radiusM, cam.z + z * radiusM);
      material.setVector3('sunDir', sun.set(...frame.sunDir));
      material.setVector3('moonDir', dir.set(x, y, z));
      material.setVector3('moonNorth', north.set(...frame.northPole));
      material.setVector3('cameraPos', cam);
      material.setFloat('cameraHeight', cam.y);
      material.setFloat('veil', frame.veil);
      material.setFloat('earthshine', SKY_MOON.EARTHSHINE * (1 - frame.illumination));
    },
    dispose: () => {
      mesh.dispose(false, false);
      material.dispose();
    },
  };
}
