/**
 * Câmera livre do mundo sem entrar no chão nem na montanha.
 *
 * Olhando de cima, a câmera sobe quando o relevo atrás dela é mais alto (`betaClearingGround`).
 * Olhando para cima (abaixo da linha do horizonte do personagem), ou quando uma encosta fica entre
 * o personagem e a câmera, ela se aproxima do personagem até o ponto livre mais distante. O zoom
 * que o jogador escolheu fica guardado e volta sozinho quando o caminho abre.
 */
export const CAMERA_CLEARANCE = {
  SEGMENT_SAMPLES: 16,
  REFINE_STEPS: 5,
  MIN_RADIUS_M: 0.35,
} as const;

export type GroundHeightSampler = (x: number, z: number) => number;

export interface OrbitPose {
  readonly alpha: number;
  readonly beta: number;
  readonly radius: number;
  readonly target: { readonly x: number; readonly y: number; readonly z: number };
}

export interface ClearanceLimits {
  readonly clearanceM: number;
  readonly minRadiusM: number;
}

function blockedAt(
  pose: OrbitPose,
  distanceM: number,
  groundHeightAt: GroundHeightSampler,
  clearanceM: number,
): boolean {
  const horizontal = distanceM * Math.sin(pose.beta);
  const x = pose.target.x + horizontal * Math.cos(pose.alpha);
  const z = pose.target.z + horizontal * Math.sin(pose.alpha);
  const y = pose.target.y + distanceM * Math.cos(pose.beta);
  return y < groundHeightAt(x, z) + clearanceM;
}

function refineFreeDistance(
  pose: OrbitPose,
  freeM: number,
  blockedM: number,
  groundHeightAt: GroundHeightSampler,
  clearanceM: number,
): number {
  let free = freeM;
  let blocked = blockedM;
  for (let step = 0; step < CAMERA_CLEARANCE.REFINE_STEPS; step++) {
    const middle = (free + blocked) / 2;
    if (blockedAt(pose, middle, groundHeightAt, clearanceM)) blocked = middle;
    else free = middle;
  }
  return free;
}

/** Maior distância da câmera ao personagem, até `pose.radius`, sem o raio de visão tocar o relevo. */
export function radiusClearingGround(
  pose: OrbitPose,
  groundHeightAt: GroundHeightSampler,
  limits: ClearanceLimits,
): number {
  const samples = CAMERA_CLEARANCE.SEGMENT_SAMPLES;
  let freeM = 0;
  for (let index = 1; index <= samples; index++) {
    const distanceM = (pose.radius * index) / samples;
    if (blockedAt(pose, distanceM, groundHeightAt, limits.clearanceM)) {
      const refined = refineFreeDistance(pose, freeM, distanceM, groundHeightAt, limits.clearanceM);
      return Math.max(limits.minRadiusM, refined);
    }
    freeM = distanceM;
  }
  return pose.radius;
}

export interface OrbitZoomState {
  desiredRadius: number;
  appliedRadius: number;
}

/**
 * O raio que a câmera mostra pode estar encurtado pelo relevo; o que mudou desde o último quadro
 * é o zoom do jogador (roda do mouse ou pinça), somado ao zoom guardado dentro dos limites.
 */
export function trackUserZoom(
  state: OrbitZoomState,
  currentRadius: number,
  minRadiusM: number,
  maxRadiusM: number,
): number {
  const zoomed = state.desiredRadius + (currentRadius - state.appliedRadius);
  state.desiredRadius = Math.min(maxRadiusM, Math.max(minRadiusM, zoomed));
  return state.desiredRadius;
}

export const TRUNK_CLEARANCE = {
  /** Folga entre a câmera e a casca. */
  MARGIN_M: 0.3,
  /** Maior raio de tronco esperado, para a busca não perder árvore grossa na borda. */
  WIDEST_TRUNK_M: 0.6,
  MIN_HORIZONTAL_REACH_M: 0.05,
} as const;

/** Lê os troncos em volta de um ponto (x, z, base, raio e altura de cada um). */
export type TrunkReader = (
  x: number,
  z: number,
  reachM: number,
  visit: (x: number, z: number, baseY: number, radiusM: number, heightM: number) => void,
) => void;

/**
 * Distância da câmera ao personagem até o primeiro tronco no caminho. Tronco colado no personagem
 * (ele encostado na árvore) não conta, senão a câmera entraria nele.
 */
export function radiusClearingTrunks(
  pose: OrbitPose,
  readTrunks: TrunkReader,
  minRadiusM: number,
): number {
  const sinBeta = Math.sin(pose.beta);
  const reachM = pose.radius * sinBeta;
  if (reachM < TRUNK_CLEARANCE.MIN_HORIZONTAL_REACH_M) return pose.radius;
  const dirX = Math.cos(pose.alpha);
  const dirZ = Math.sin(pose.alpha);
  const cosBeta = Math.cos(pose.beta);
  const half = reachM / 2;
  let nearest = pose.radius;
  readTrunks(
    pose.target.x + dirX * half,
    pose.target.z + dirZ * half,
    half + TRUNK_CLEARANCE.WIDEST_TRUNK_M + TRUNK_CLEARANCE.MARGIN_M,
    (x, z, baseY, radiusM, heightM) => {
      const reach = radiusM + TRUNK_CLEARANCE.MARGIN_M;
      const offsetX = pose.target.x - x;
      const offsetZ = pose.target.z - z;
      const along = offsetX * dirX + offsetZ * dirZ;
      const outside = offsetX * offsetX + offsetZ * offsetZ - reach * reach;
      if (outside <= 0) return;
      const gap = along * along - outside;
      if (gap < 0) return;
      const hitM = -along - Math.sqrt(gap);
      if (hitM <= 0 || hitM >= reachM) return;
      const distanceM = hitM / sinBeta;
      const y = pose.target.y + distanceM * cosBeta;
      if (y < baseY || y > baseY + heightM) return;
      nearest = Math.min(nearest, distanceM);
    },
  );
  return Math.max(minRadiusM, nearest);
}

const CLEARANCE_EPS = 1e-3;

export interface OrbitClearanceCache {
  valid: boolean;
  tx: number;
  ty: number;
  tz: number;
  alpha: number;
  beta: number;
  radius: number;
}

export function createOrbitClearanceCache(): OrbitClearanceCache {
  return { valid: false, tx: 0, ty: 0, tz: 0, alpha: 0, beta: 0, radius: 0 };
}

export function invalidateOrbitClearance(cache: OrbitClearanceCache): void {
  cache.valid = false;
}

export function recordOrbitClearance(
  cache: OrbitClearanceCache,
  target: OrbitPose['target'],
  alpha: number,
  beta: number,
  radius: number,
): void {
  cache.valid = true;
  cache.tx = target.x;
  cache.ty = target.y;
  cache.tz = target.z;
  cache.alpha = alpha;
  cache.beta = beta;
  cache.radius = radius;
}

export function shouldRefreshOrbitClearance(
  cache: OrbitClearanceCache,
  target: OrbitPose['target'],
  alpha: number,
  beta: number,
  radius: number,
): boolean {
  if (!cache.valid) return true;
  return (
    Math.abs(target.x - cache.tx) > CLEARANCE_EPS ||
    Math.abs(target.y - cache.ty) > CLEARANCE_EPS ||
    Math.abs(target.z - cache.tz) > CLEARANCE_EPS ||
    Math.abs(alpha - cache.alpha) > CLEARANCE_EPS ||
    Math.abs(beta - cache.beta) > CLEARANCE_EPS ||
    Math.abs(radius - cache.radius) > CLEARANCE_EPS
  );
}

/** Mantém o estado mutável de zoom/pose/cache da câmera orbital sem inflar `chibi-follow-camera.ts`. */
export function createOrbitFollowScratch(
  target: OrbitPose['target'],
  alpha: number,
  beta: number,
  radius: number,
) {
  return {
    pose: { alpha, beta, radius, target },
    zoom: { desiredRadius: radius, appliedRadius: radius } as OrbitZoomState,
    clearanceCache: createOrbitClearanceCache(),
  };
}
