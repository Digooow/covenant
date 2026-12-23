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
