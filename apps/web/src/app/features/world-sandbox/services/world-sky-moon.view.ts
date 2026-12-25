import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import skyShaders from './world-sky-shaders.data.json';
import type { SkyVec3 } from './world-sky-dome.view';

/**
 * Lua (MEL-62): esfera iluminada pela direção real do sol, então a fase sai da geometria.
 * O disco fica 1,7× maior que o real (0,9° em vez de 0,52°) para ser legível na tela.
 */
export const SKY_MOON = {
  SHADER: 'covenantSkyMoon',
  ANGULAR_DIAMETER_DEG: 0.9,
  SEGMENTS: 32,
} as const;

export interface SkyMoonFrame {
  readonly moonDir: SkyVec3;
  readonly sunDir: SkyVec3;
  readonly cameraPos: Vector3;
  /** Quanto as nuvens escondem a lua (0 a 1). */
  readonly veil: number;
}

export interface WorldSkyMoon {
  readonly mesh: Mesh;
  readonly update: (frame: SkyMoonFrame) => void;
  readonly dispose: () => void;
}

export function createWorldSkyMoon(scene: Scene, radiusM: number): WorldSkyMoon {
  Effect.ShadersStore[`${SKY_MOON.SHADER}VertexShader`] ??= skyShaders.moonVertex.join('\n');
  Effect.ShadersStore[`${SKY_MOON.SHADER}FragmentShader`] ??= skyShaders.moonFragment.join('\n');
  const material = new ShaderMaterial('world-sky-moon-mat', scene, SKY_MOON.SHADER, {
    attributes: ['position', 'normal'],
    uniforms: ['world', 'viewProjection', 'sunDir', 'veil'],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  const diameter = 2 * radiusM * Math.tan(((SKY_MOON.ANGULAR_DIAMETER_DEG / 2) * Math.PI) / 180);
  const mesh = CreateSphere('world-sky-moon', { diameter, segments: SKY_MOON.SEGMENTS }, scene);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.applyFog = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const sun = new Vector3();
  return {
    mesh,
    update: (frame) => {
      const [x, y, z] = frame.moonDir;
      mesh.isVisible = y > -0.02 && frame.veil < 0.98;
      if (!mesh.isVisible) return;
      const cam = frame.cameraPos;
      mesh.position.set(cam.x + x * radiusM, cam.y + y * radiusM, cam.z + z * radiusM);
      mesh.lookAt(cam);
      material.setVector3('sunDir', sun.set(...frame.sunDir));
      material.setFloat('veil', frame.veil);
    },
    dispose: () => {
      mesh.dispose(false, false);
      material.dispose();
    },
  };
}
