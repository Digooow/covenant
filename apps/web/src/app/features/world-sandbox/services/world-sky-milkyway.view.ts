import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Matrix, type Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import skyShaders from './world-sky-shaders.data.json';
import { starFrameMatrix } from './world-sky-stars.view';

/**
 * Brilho da Via Láctea (céu carregado de estrelas, 26/12): uma esfera no referencial das
 * estrelas que gira com o tempo sideral. O fragmento acha a latitude galáctica de cada pixel
 * (polo real J2000), pinta a faixa leitosa, o bojo dourado de Sagitário e as faixas escuras de
 * poeira (a Grande Fenda). Só aparece quando as estrelas aparecem.
 */
export const SKY_MILKY_WAY = {
  SHADER: 'covenantSkyMilkyWay',
  STRENGTH: 0.45,
  ORDER: 1,
  QUALITY: {
    ultra: { octaves: 5, segments: 48 },
    balanced: { octaves: 4, segments: 32 },
    lite: { octaves: 3, segments: 24 },
  } satisfies Record<HardwareTier, { readonly octaves: number; readonly segments: number }>,
} as const;

export interface SkyMilkyWayFrame {
  readonly frameRows: readonly number[];
  readonly cameraPos: Vector3;
  readonly visibility: number;
  /** Seno da altura do horizonte (negativo no voo alto, quando a curva do planeta desce). */
  readonly horizonY: number;
}

export interface WorldSkyMilkyWay {
  readonly mesh: Mesh;
  readonly update: (frame: SkyMilkyWayFrame) => void;
  readonly dispose: () => void;
}

function registerMilkyShader(tier: HardwareTier): string {
  const name = `${SKY_MILKY_WAY.SHADER}_${tier}`;
  const quality = SKY_MILKY_WAY.QUALITY[tier];
  Effect.ShadersStore[`${name}VertexShader`] ??= skyShaders.milkyVertex.join('\n');
  Effect.ShadersStore[`${name}FragmentShader`] ??= [
    `#define MILKY_OCTAVES ${quality.octaves}`,
    `#define MILKY_STRENGTH ${SKY_MILKY_WAY.STRENGTH}`,
    ...skyShaders.milkyFragment,
  ].join('\n');
  return name;
}

export function createWorldSkyMilkyWay(
  scene: Scene,
  tier: HardwareTier,
  radiusM: number,
): WorldSkyMilkyWay {
  const material = new ShaderMaterial('world-sky-milkyway-mat', scene, registerMilkyShader(tier), {
    attributes: ['position'],
    uniforms: ['viewProjection', 'starFrame', 'cameraPos', 'radius', 'visibility', 'horizonY'],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setFloat('radius', radiusM);
  material.freeze();
  const mesh = CreateSphere(
    'world-sky-milkyway',
    { diameter: 2, segments: SKY_MILKY_WAY.QUALITY[tier].segments },
    scene,
  );
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.alphaIndex = SKY_MILKY_WAY.ORDER;
  const frameMatrix = Matrix.Identity();
  return {
    mesh,
    update: (frame) => {
      mesh.isVisible = frame.visibility > 0.002;
      if (!mesh.isVisible) return;
      material.setMatrix('starFrame', starFrameMatrix(frame.frameRows, frameMatrix));
      material.setVector3('cameraPos', frame.cameraPos);
      material.setFloat('visibility', frame.visibility);
      material.setFloat('horizonY', frame.horizonY);
    },
    dispose: () => {
      mesh.dispose(false, false);
      material.dispose();
    },
  };
}
