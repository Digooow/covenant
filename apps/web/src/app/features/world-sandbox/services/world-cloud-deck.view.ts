import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, type Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import {
  type CloudCover,
  type CloudDeck,
  type CloudLayer,
  type HardwareTier,
  cloudDecksFor,
  cloudDriftAt,
  deckViewAt,
} from '@covenant/shared';
import { updateShaderPlanetCurve } from './world-curvature.model';
import { createPeriodicNoise2DLut } from './world-cloud-noise-lut.view';
import deckShaders from './world-cloud-deck-shaders.data.json';
import {
  DECK_LIGHT_UNIFORMS,
  deckShaderSource,
  deckShapeOf,
  prepareDeckLight,
} from './world-cloud-deck.shader';
import { markWorldOccluder } from './world-render-order.model';
import { type CloudVeil, createCloudVeil } from './world-cloud-veil.view';

/**
 * Camadas grossas de nuvem (pedido do responsável, 26/12): o céu encoberto vira um teto
 * contínuo em cada altura (baixa, média e o cirro alto), com buracos onde a cobertura real não
 * fecha. O plano é só onde o raio entra: o shader percorre a faixa por dentro e cada coluna é
 * uma lente com altura, topo em rolos, relevo ao sol e sombra (as nuvens tinham largura e
 * comprimento mas não profundidade). De baixo se vê a base cinza (escura na chuva); de cima, o
 * topo branco no lugar do chão; de dentro da faixa, num buraco, as paredes em volta.
 * A parte cheia é opaca e desenhada antes de tudo: o teste de profundidade da GPU descarta o
 * chão escondido embaixo dela sem rodar o shader (voo por cima mais leve). As bordas macias vão
 * numa segunda passada transparente. Por dentro, o véu (`world-cloud-veil.view.ts`) fecha a vista.
 */
export const CLOUD_DECK_VIEW = {
  SHADER: 'covenantCloudDeck',
  /**
   * De baixo, a base contínua só aparece com o céu quase fechado: com céu parcial quem faz o
   * desenho são as nuvens soltas (a base plana com buracos parecia recortada).
   */
  UNDERSIDE_MIN_COVERAGE: 0.8,
  SUBDIVISIONS: { ultra: 96, balanced: 72, lite: 56 },
} as const;

const LAYERS: readonly CloudLayer[] = ['low', 'mid', 'high'];

function registerDeckShader(opaque: boolean, tier: HardwareTier): string {
  const name = `${CLOUD_DECK_VIEW.SHADER}${opaque ? 'Solid' : 'Soft'}_${tier}`;
  Effect.ShadersStore[`${name}VertexShader`] ??= deckShaderSource(
    deckShaders.deckVertex,
    opaque,
    tier,
  );
  Effect.ShadersStore[`${name}FragmentShader`] ??= deckShaderSource(
    deckShaders.deckFragment,
    opaque,
    tier,
  );
  return name;
}

function deckMaterial(
  scene: Scene,
  layer: CloudLayer,
  opaque: boolean,
  tier: HardwareTier,
  noiseLut: ReturnType<typeof createPeriodicNoise2DLut>,
): ShaderMaterial {
  const material = new ShaderMaterial(
    `world-cloud-deck-${layer}-${opaque ? 'solid' : 'soft'}`,
    scene,
    registerDeckShader(opaque, tier),
    {
      attributes: ['position'],
      uniforms: ['world', 'viewProjection', 'planetCurve', ...DECK_LIGHT_UNIFORMS],
      samplers: ['deckNoiseTex'],
      needAlphaBlending: !opaque,
    },
  );
  material.backFaceCulling = false;
  material.fogEnabled = false;
  prepareDeckLight(material);
  material.setTexture('deckNoiseTex', noiseLut);
  const curve = new Vector4();
  material.onBindObservable.add(() => updateShaderPlanetCurve(scene, material, curve));
  material.freeze();
  return material;
}

interface DeckLayerMeshes {
  readonly solid: Mesh;
  readonly soft: Mesh;
  /** Segundo plano macio: com a câmera dentro da faixa, um fica no topo e outro na base. */
  readonly wall: Mesh;
  readonly shape: Vector4;
  readonly band: Vector4;
}

function createLayerMeshes(
  scene: Scene,
  layer: CloudLayer,
  radiusM: number,
  tier: HardwareTier,
  noiseLut: ReturnType<typeof createPeriodicNoise2DLut>,
): DeckLayerMeshes {
  const solid = CreateGround(
    `world-cloud-deck-${layer}`,
    { width: radiusM * 2, height: radiusM * 2, subdivisions: CLOUD_DECK_VIEW.SUBDIVISIONS[tier] },
    scene,
  );
  const soft = solid.clone(`world-cloud-deck-${layer}-soft`);
  const shape = new Vector4(1, 1, 1, 0);
  const band = new Vector4(0, 0, 0, 0);
  for (const [mesh, opaque] of [
    [solid, true],
    [soft, false],
  ] as const) {
    const material = deckMaterial(scene, layer, opaque, tier, noiseLut);
    material.setVector4('deckShape', shape);
    material.setVector4('deckBand', band);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.isVisible = false;
  }
  const wall = soft.clone(`world-cloud-deck-${layer}-wall`);
  wall.isVisible = false;
  // Após os clones compartilharem a geometria, solta a cópia CPU da malha (nunca mais é lida em CPU).
  solid.geometry?.clearCachedData();
  markWorldOccluder(solid);
  return { solid, soft, wall, shape, band };
}

export interface CloudDecksFrame {
  readonly eye: Vector3;
  readonly nowMs: number;
  readonly cover: CloudCover;
  /** Chuva e tempestade (0 a 1): escurece a base. */
  readonly storm: number;
  readonly flash: number;
}

export interface WorldCloudDecks {
  readonly update: (frame: CloudDecksFrame) => void;
  /** Quanto as camadas acima da câmera tapam o céu (0 a 1), para o sol, a lua e as estrelas. */
  readonly coverAbove: () => number;
  /** Quanto as camadas que chovem (baixa e média) tapam o céu acima da câmera (0 a 1). */
  readonly rainAbove: () => number;
  /** Quanto a câmera está mergulhada numa camada (0 a 1). */
  readonly inside: () => number;
  readonly dispose: () => void;
}

/**
 * Lado da camada que a câmera vê: base (de baixo), topo (de cima) ou a faixa (a câmera está
 * na altura da camada; dentro da nuvem o véu fecha a vista, num buraco se veem as paredes).
 */
export function deckSide(
  deck: CloudDeck | undefined,
  eyeY: number,
): 'base' | 'top' | 'band' | null {
  if (!deck) return null;
  if (eyeY > deck.baseM && eyeY < deck.topM) return 'band';
  if (eyeY >= deck.topM) return 'top';
  return deck.coverage >= CLOUD_DECK_VIEW.UNDERSIDE_MIN_COVERAGE ? 'base' : null;
}

function placeLayer(meshes: DeckLayerMeshes, deck: CloudDeck | undefined, eye: Vector3): void {
  const side = deckSide(deck, eye.y);
  meshes.soft.isVisible = side !== null;
  meshes.wall.isVisible = side === 'band';
  meshes.solid.isVisible = (side === 'top' || side === 'base') && (deck?.opacity ?? 0) >= 1;
  if (!deck || side === null) return;
  const y = side === 'top' ? deck.topM : deck.baseM;
  meshes.solid.position.set(eye.x, y, eye.z);
  meshes.soft.position.set(eye.x, y, eye.z);
  meshes.wall.position.set(eye.x, deck.topM, eye.z);
  deckShapeOf(deck, meshes.shape);
  meshes.band.set(deck.baseM, deck.topM, deck.darkness, side === 'top' ? 1 : 0);
}

function coverOver(decks: readonly CloudDeck[], eyeY: number): number {
  let open = 1;
  for (const deck of decks) if (deck.baseM > eyeY) open *= 1 - deck.coverage * deck.opacity;
  return 1 - open;
}

/**
 * No céu fechado a camada contínua toma o lugar das nuvens soltas (`puffCover`): a chuva sai
 * dela. O cirro alto não chove, e acima da base da camada não chove em volta de quem voa.
 */
export function deckRainAbove(decks: readonly CloudDeck[], eyeY: number): number {
  return coverOver(
    decks.filter((deck) => deck.layer !== 'high'),
    eyeY,
  );
}

export function createWorldCloudDecks(
  scene: Scene,
  tier: HardwareTier,
  radiusM: number,
): WorldCloudDecks {
  const deckNoiseLut = createPeriodicNoise2DLut(scene);
  const layers = new Map(
    LAYERS.map((layer) => [layer, createLayerMeshes(scene, layer, radiusM, tier, deckNoiseLut)]),
  );
  const veil: CloudVeil = createCloudVeil(scene, tier, deckNoiseLut);
  const drift = new Vector2();
  const deckMaterials: readonly ShaderMaterial[] = [
    ...[...layers.values()].flatMap((m) => [m.solid.material, m.soft.material]),
    ...veil.materials,
  ].filter((material): material is ShaderMaterial => material instanceof ShaderMaterial);
  let decks: CloudDeck[] = [];
  let above = 0;
  let rain = 0;
  let inside = 0;
  return {
    update: ({ eye, nowMs, cover, storm, flash }) => {
      decks = cloudDecksFor(cover, storm);
      const offset = cloudDriftAt(nowMs);
      drift.set(offset.x, offset.z);
      for (const material of deckMaterials) {
        material.setVector2('cloudDrift', drift);
        material.setFloat('flash', flash);
        material.setVector3('cameraPos', eye);
      }
      for (const [layer, meshes] of layers) {
        placeLayer(
          meshes,
          decks.find((deck) => deck.layer === layer),
          eye,
        );
      }
      above = coverOver(decks, eye.y);
      rain = deckRainAbove(decks, eye.y);
      inside = deckViewAt(decks, eye.x - offset.x, eye.z - offset.z, eye.y).inside;
      const deck = decks.find((item) => eye.y > item.baseM && eye.y < item.topM);
      veil.update({ eye, deck });
    },
    coverAbove: () => above,
    rainAbove: () => rain,
    inside: () => inside,
    dispose: () => {
      for (const meshes of layers.values()) {
        meshes.wall.dispose();
        meshes.soft.dispose(false, true);
        meshes.solid.dispose(false, true);
      }
      veil.dispose();
      deckNoiseLut.dispose();
    },
  };
}
