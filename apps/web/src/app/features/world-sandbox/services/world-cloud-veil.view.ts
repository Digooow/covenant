import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { CloudDeck, HardwareTier } from '@covenant/shared';
import deckShaders from './world-cloud-deck-shaders.data.json';
import {
  DECK_LIGHT_UNIFORMS,
  deckShaderSource,
  deckShapeOf,
  prepareDeckLight,
} from './world-cloud-deck.shader';
import { markWorldOccluder } from './world-render-order.model';

/**
 * Véu de dentro da nuvem (pedido do responsável, 26/12): quem voa por dentro de uma camada
 * grossa não enxerga nada. Um quadro na frente da câmera, logo depois do herói, pinta a luz de
 * dentro da nuvem (mais clara perto do topo). Quando a nuvem é cheia ele é opaco e vai antes de
 * todos os opacos, então a GPU não desenha nada do mundo atrás (voo por dentro bem leve); na
 * borda da camada ou num buraco ele fica transparente.
 */
export const CLOUD_VEIL = {
  SHADER: 'covenantCloudVeil',
  /** A partir daqui o véu é opaco. */
  SOLID: 0.985,
  /** Distância do véu além do herói (m) e o mínimo à frente da câmera. */
  BEYOND_HERO_M: 3,
  MIN_DISTANCE_M: 2,
  /** Folga do tamanho do quadro sobre o campo de visão. */
  COVER_SCALE: 2.6,
} as const;

export interface CloudVeilFrame {
  readonly eye: Vector3;
  /** Camada em cuja altura a câmera está (o shader decide a névoa pixel a pixel). */
  readonly deck: CloudDeck | undefined;
}

export interface CloudVeil {
  readonly materials: readonly ShaderMaterial[];
  readonly update: (frame: CloudVeilFrame) => void;
  readonly dispose: () => void;
}

function registerVeilShader(opaque: boolean, tier: HardwareTier): string {
  const name = `${CLOUD_VEIL.SHADER}${opaque ? 'Solid' : 'Soft'}_${tier}`;
  const source = (lines: readonly string[]): string =>
    `#define DECK_VEIL_SOLID ${CLOUD_VEIL.SOLID}\n${deckShaderSource(lines, opaque, tier)}`;
  Effect.ShadersStore[`${name}VertexShader`] ??= source(deckShaders.veilVertex);
  Effect.ShadersStore[`${name}FragmentShader`] ??= source(deckShaders.veilFragment);
  return name;
}

interface VeilMeshOptions {
  readonly opaque: boolean;
  readonly tier: HardwareTier;
  readonly shape: Vector4;
  readonly band: Vector4;
  readonly noiseLut?: RawTexture;
}

function veilMesh(scene: Scene, { opaque, tier, shape, band, noiseLut }: VeilMeshOptions): Mesh {
  const material = new ShaderMaterial(
    `world-cloud-veil-${opaque ? 'solid' : 'soft'}`,
    scene,
    registerVeilShader(opaque, tier),
    {
      attributes: ['position'],
      uniforms: ['world', 'viewProjection', ...DECK_LIGHT_UNIFORMS],
      samplers: ['deckNoiseTex'],
      needAlphaBlending: !opaque,
    },
  );
  material.backFaceCulling = false;
  material.fogEnabled = false;
  material.disableDepthWrite = !opaque;
  prepareDeckLight(material);
  material.setVector4('deckShape', shape);
  material.setVector4('deckBand', band);
  if (noiseLut) material.setTexture('deckNoiseTex', noiseLut);
  material.freeze();
  const mesh = CreatePlane(`world-cloud-veil-${opaque ? 'solid' : 'soft'}`, { size: 1 }, scene);
  mesh.material = material;
  mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isVisible = false;
  if (opaque) markWorldOccluder(mesh);
  return mesh;
}

/** Distância do véu: logo além do herói (câmera em órbita) ou um pouco à frente do plano próximo. */
export function veilDistance(minZ: number, orbitRadius: number | null): number {
  const pastHero = orbitRadius === null ? 0 : orbitRadius + CLOUD_VEIL.BEYOND_HERO_M;
  return Math.max(CLOUD_VEIL.MIN_DISTANCE_M, minZ * 1.5, pastHero);
}

export function createCloudVeil(
  scene: Scene,
  tier: HardwareTier,
  noiseLut?: RawTexture,
): CloudVeil {
  const shape = new Vector4(1, 1, 1, 0);
  const band = new Vector4(0, 0, 0, 0);
  const meshes = [true, false].map((opaque) =>
    veilMesh(scene, { opaque, tier, shape, band, noiseLut }),
  );
  const materials = meshes
    .map((mesh) => mesh.material)
    .filter((material): material is ShaderMaterial => material instanceof ShaderMaterial);
  const forward = new Vector3();
  return {
    materials,
    update: ({ eye, deck }) => {
      const camera = scene.activeCamera;
      const visible = deck !== undefined && camera !== null;
      for (const mesh of meshes) mesh.isVisible = visible;
      if (!deck || !camera) return;
      deckShapeOf(deck, shape);
      band.set(deck.baseM, deck.topM, deck.darkness, 0);
      const orbit = 'radius' in camera && typeof camera.radius === 'number' ? camera.radius : null;
      const distance = veilDistance(camera.minZ, orbit);
      camera.getDirectionToRef(Vector3.Forward(), forward);
      const span = distance * Math.tan(camera.fov / 2) * CLOUD_VEIL.COVER_SCALE * 2;
      for (const mesh of meshes) {
        mesh.position.set(
          eye.x + forward.x * distance,
          eye.y + forward.y * distance,
          eye.z + forward.z * distance,
        );
        mesh.scaling.set(span, span, 1);
      }
      for (const material of materials) material.setVector3('cameraPos', eye);
    },
    dispose: () => {
      for (const mesh of meshes) mesh.dispose(false, true);
    },
  };
}
