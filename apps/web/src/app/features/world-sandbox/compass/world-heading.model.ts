import type { WorldViewHeading } from '../../../core/engine-ports/world-sandbox.port';

/** Direções em graus inteiros (0 = norte, 90 = leste), prontas para a tela. */
export interface HeadingDegrees {
  readonly camera: number;
  readonly facing: number;
}

export interface CompassLetter {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly north: boolean;
}

const FULL_TURN_DEG = 360;
const HALF_TURN_DEG = 180;
const OCTANT_DEG = 45;

/** Pontos cardeais e colaterais em pt-BR, a partir do norte, no sentido horário. */
const OCTANT_LABELS = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'] as const;
const CARDINALS: ReadonlyArray<readonly [string, number]> = [
  ['N', 0],
  ['L', 90],
  ['S', 180],
  ['O', 270],
];

export function normalizeDegrees(degrees: number): number {
  const wrapped = degrees % FULL_TURN_DEG;
  return wrapped < 0 ? wrapped + FULL_TURN_DEG : wrapped;
}

/** Radianos do motor (horário a partir de +z) em graus inteiros de 0 a 359. */
export function headingDegrees(radians: number): number {
  return normalizeDegrees(Math.round((radians * HALF_TURN_DEG) / Math.PI));
}

export function toHeadingDegrees(heading: WorldViewHeading): HeadingDegrees {
  return { camera: headingDegrees(heading.cameraRad), facing: headingDegrees(heading.facingRad) };
}

export function sameHeading(a: HeadingDegrees | null, b: HeadingDegrees | null): boolean {
  return a?.camera === b?.camera && a?.facing === b?.facing;
}

export function octantLabel(degrees: number): string {
  const index = Math.round(normalizeDegrees(degrees) / OCTANT_DEG) % OCTANT_LABELS.length;
  return OCTANT_LABELS[index] ?? OCTANT_LABELS[0];
}

/**
 * Letras N, L, S e O em volta do centro, de pé, com o topo da bússola sendo para onde
 * a câmera olha: uma direção `d` aparece a `d - câmera` graus do topo, no sentido horário.
 */
export function compassLetters(
  cameraDegrees: number,
  center: number,
  radius: number,
): readonly CompassLetter[] {
  return CARDINALS.map(([label, bearing]) => {
    const angle = ((bearing - cameraDegrees) * Math.PI) / HALF_TURN_DEG;
    return {
      label,
      x: center + radius * Math.sin(angle),
      y: center - radius * Math.cos(angle),
      north: bearing === 0,
    };
  });
}
