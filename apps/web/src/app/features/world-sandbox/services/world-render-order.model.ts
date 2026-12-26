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
  /** Primeira faixa: tudo até 8 m do olho; cada faixa seguinte dobra a distância. */
  FIRST_BAND_M: 8,
  MAX_BAND: 16,
} as const;

/** Faixa de distância: 0 até 8 m, 1 até 16 m, 2 até 32 m… (dobra a cada faixa). */
export function distanceBand(distanceM: number): number {
  if (Number.isNaN(distanceM) || distanceM <= WORLD_RENDER_ORDER.FIRST_BAND_M) return 0;
  const band = Math.ceil(Math.log2(distanceM / WORLD_RENDER_ORDER.FIRST_BAND_M));
  return Math.min(band, WORLD_RENDER_ORDER.MAX_BAND);
}

interface SortableSubMesh {
  readonly _distanceToCamera: number;
  readonly getMesh: () => {
    readonly uniqueId: number;
    readonly infiniteDistance?: boolean;
    readonly material?: { readonly uniqueId: number } | null;
  };
}

const WORLD_OCCLUDERS = new WeakSet<object>();

/**
 * Marca uma malha opaca que tapa muito do mundo (o miolo das camadas de nuvem, o véu de quando
 * se está dentro delas): ela vai antes de todos os opacos, e o teste de profundidade descarta o
 * chão escondido atrás dela sem rodar o shader.
 */
export function markWorldOccluder(mesh: object): void {
  WORLD_OCCLUDERS.add(mesh);
}

/** Céu (distância infinita) por último: os pixels já cobertos pelo mundo nem rodam o shader. */
export function worldNearFirstCompare(a: SortableSubMesh, b: SortableSubMesh): number {
  const meshA = a.getMesh();
  const meshB = b.getMesh();
  const firstA = WORLD_OCCLUDERS.has(meshA) ? 0 : 1;
  const firstB = WORLD_OCCLUDERS.has(meshB) ? 0 : 1;
  if (firstA !== firstB) return firstA - firstB;
  const skyA = meshA.infiniteDistance === true ? 1 : 0;
  const skyB = meshB.infiniteDistance === true ? 1 : 0;
  if (skyA !== skyB) return skyA - skyB;
  const bandDelta = distanceBand(a._distanceToCamera) - distanceBand(b._distanceToCamera);
  if (bandDelta !== 0) return bandDelta;
  const materialDelta = (meshA.material?.uniqueId ?? -1) - (meshB.material?.uniqueId ?? -1);
  if (materialDelta !== 0) return materialDelta;
  return a._distanceToCamera - b._distanceToCamera;
}

/** Aplica a ordem de perto para longe aos opacos e aos recortes (grama, folhas) do grupo 0. */
export function applyWorldRenderOrder(scene: Scene): void {
  scene.setRenderingOrder(0, worldNearFirstCompare, worldNearFirstCompare, null);
}
