import type { Scene } from '@babylonjs/core/scene';

/**
 * Ordem de desenho do mundo (só motor: a imagem final é a mesma, porque opacos e recortes
 * escrevem e testam profundidade). O Babylon desenha os opacos agrupados por material, em
 * qualquer distância; com serras e 17 km de terreno, a GPU pintava o chão escondido atrás do
 * morro e só depois o morro na frente. Desenhando de perto para longe, o teste de profundidade
 * da GPU descarta esses pixels antes do shader. Dentro de cada faixa de distância os materiais
 * seguem juntos, para não trocar de shader a cada malha na CPU.
 */
export const WORLD_RENDER_ORDER = {
  /** Quatro faixas grosseiras (perto -> longe) para preservar early-Z e agrupar materiais no WebGPU. */
  BAND_NEAR_M: 24,
  BAND_MID_M: 96,
  BAND_FAR_M: 320,
} as const;

/** Faixa de distância sem Math.log2: 0 (<=24 m), 1 (<=96 m), 2 (<=320 m), 3 (>320 m). */
export function distanceBand(distanceM: number): number {
  if (Number.isNaN(distanceM) || distanceM <= WORLD_RENDER_ORDER.BAND_NEAR_M) return 0;
  if (distanceM <= WORLD_RENDER_ORDER.BAND_MID_M) return 1;
  if (distanceM <= WORLD_RENDER_ORDER.BAND_FAR_M) return 2;
  return 3;
}

interface SortableSubMesh {
  readonly _distanceToCamera: number;
  readonly getMesh: () => {
    readonly uniqueId: number;
    readonly infiniteDistance?: boolean;
    readonly material?: { readonly uniqueId: number } | null;
  };
}

const FIXED_BANDS = new WeakMap<object, number>();

/** Malha que junta objetos do mundo inteiro (doc 41): a faixa dela vem da versão, não da distância. */
export function setWorldRenderBand(mesh: object, band: number): void {
  FIXED_BANDS.set(mesh, band);
}

function bandOf(mesh: object, distanceM: number): number {
  return FIXED_BANDS.get(mesh) ?? distanceBand(distanceM);
}

const WORLD_OCCLUDERS = new WeakSet<object>();
let occluderCount = 0;

/**
 * Marca uma malha opaca que tapa muito do mundo (o miolo das camadas de nuvem, o véu de quando
 * se está dentro delas): ela vai antes de todos os opacos, e o teste de profundidade descarta o
 * chão escondido atrás dela sem rodar o shader.
 */
export function markWorldOccluder(mesh: object): void {
  if (WORLD_OCCLUDERS.has(mesh)) return;
  WORLD_OCCLUDERS.add(mesh);
  occluderCount += 1;
}

/** Céu (distância infinita) por último: os pixels já cobertos pelo mundo nem rodam o shader. */
export function worldNearFirstCompare(a: SortableSubMesh, b: SortableSubMesh): number {
  const meshA = a.getMesh();
  const meshB = b.getMesh();
  if (occluderCount > 0) {
    const firstA = WORLD_OCCLUDERS.has(meshA) ? 0 : 1;
    const firstB = WORLD_OCCLUDERS.has(meshB) ? 0 : 1;
    if (firstA !== firstB) return firstA - firstB;
  }
  const skyA = meshA.infiniteDistance === true ? 1 : 0;
  const skyB = meshB.infiniteDistance === true ? 1 : 0;
  if (skyA !== skyB) return skyA - skyB;
  const bandDelta = bandOf(meshA, a._distanceToCamera) - bandOf(meshB, b._distanceToCamera);
  if (bandDelta !== 0) return bandDelta;
  const materialDelta = (meshA.material?.uniqueId ?? -1) - (meshB.material?.uniqueId ?? -1);
  if (materialDelta !== 0) return materialDelta;
  return a._distanceToCamera - b._distanceToCamera;
}

/** Aplica a ordem de perto para longe aos opacos e aos recortes (grama, folhas) do grupo 0. */
export function applyWorldRenderOrder(scene: Scene): void {
  scene.setRenderingOrder(0, worldNearFirstCompare, worldNearFirstCompare, null);
}
