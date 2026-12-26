/**
 * O que a câmera enxerga, visto de cima: um leque a partir da posição da câmera
 * na direção em que ela olha. Serve para saber se um pedaço de chão, um tile de
 * grama ou um tile do terreno distante está na tela (com folga nas bordas).
 */
export interface WorldViewWedge {
  readonly x: number;
  readonly z: number;
  /** Olhando quase para baixo (ou sem câmera): tudo em volta conta como visível. */
  readonly allAround: boolean;
  /** Direção do centro do leque (unitária, no plano xz). */
  readonly dirX: number;
  readonly dirZ: number;
  readonly halfRad: number;
  /** Tudo a esta distância da câmera conta como visível (o chão sob ela e logo em volta). */
  readonly nearM: number;
  /** Fator de ampliação óptica aplicado à margem do cone (1 = visão normal). */
  readonly zoomFactor: number;
}

export interface WorldRect {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

export const WORLD_VIEW_WEDGE = {
  /** Folga somada à metade do campo de visão horizontal (virar um pouco a câmera não pega nada cru). */
  MARGIN_RAD: 0.35,
  NEAR_M: 16,
  /** Componente horizontal da direção abaixo disto (câmera bem inclinada para baixo): tudo em volta. */
  MIN_PLANAR_FORWARD: 0.6,
} as const;

export interface WorldViewSource {
  readonly position: { readonly x: number; readonly z: number };
  readonly forward: { readonly x: number; readonly y: number; readonly z: number };
  /** Campo de visão vertical em radianos e proporção largura/altura da tela. */
  readonly fovRad: number;
  readonly aspect: number;
  /** Fator de ampliação óptica opcional (valores > 1 estreitam a folga angular). */
  readonly zoomFactor?: number;
}

function normalizeZoomFactor(zoomFactor: number | undefined): number {
  return zoomFactor !== undefined && Number.isFinite(zoomFactor) && zoomFactor > 1 ? zoomFactor : 1;
}

export function createViewWedge(source: WorldViewSource): WorldViewWedge {
  const { position, forward } = source;
  const zoomFactor = normalizeZoomFactor(source.zoomFactor);
  const planar = Math.hypot(forward.x, forward.z);
  const halfHorizontal = Math.atan(Math.tan(source.fovRad / 2) * Math.max(source.aspect, 0.1));
  const halfRad = Math.min(Math.PI, halfHorizontal + WORLD_VIEW_WEDGE.MARGIN_RAD / zoomFactor);
  return {
    x: position.x,
    z: position.z,
    allAround: planar < WORLD_VIEW_WEDGE.MIN_PLANAR_FORWARD || halfRad >= Math.PI,
    dirX: planar > 0 ? forward.x / planar : 0,
    dirZ: planar > 0 ? forward.z / planar : 1,
    halfRad,
    nearM: WORLD_VIEW_WEDGE.NEAR_M,
    zoomFactor,
  };
}

/**
 * O retângulo entra na tela se o círculo que o envolve encosta no leque: o
 * ângulo até o centro dele cabe na metade do leque mais o meio-ângulo que o
 * círculo ocupa visto da câmera. Erra só para o lado de contar a mais (seguro),
 * sem alocar nada (roda para milhares de tiles por leitura).
 */
export function isRectInView(view: WorldViewWedge, rect: WorldRect): boolean {
  if (view.allAround) return true;
  const centerX = (rect.minX + rect.maxX) / 2 - view.x;
  const centerZ = (rect.minZ + rect.maxZ) / 2 - view.z;
  const radius = Math.hypot(rect.maxX - rect.minX, rect.maxZ - rect.minZ) / 2;
  const distance = Math.hypot(centerX, centerZ);
  if (distance <= radius + view.nearM) return true;
  const spread = view.halfRad + Math.asin(radius / distance);
  if (spread >= Math.PI) return true;
  return (centerX * view.dirX + centerZ * view.dirZ) / distance >= Math.cos(spread);
}
