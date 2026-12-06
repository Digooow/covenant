export interface HexIndex {
  readonly col: number;
  readonly row: number;
}

export interface PlanarPoint {
  readonly x: number;
  readonly z: number;
}

const SQRT3 = Math.sqrt(3);
const ROW_SPACING_FACTOR = 1.5;

type HexStep = readonly [number, number];

const EVEN_ROW_NEIGHBOR_STEPS: readonly HexStep[] = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
];

const ODD_ROW_NEIGHBOR_STEPS: readonly HexStep[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

export function hexColumnSpacing(radiusM: number): number {
  return SQRT3 * radiusM;
}

export function hexRowSpacing(radiusM: number): number {
  return ROW_SPACING_FACTOR * radiusM;
}

function isOddRow(row: number): boolean {
  return (row & 1) === 1;
}

export function hexCenter(radiusM: number, col: number, row: number): PlanarPoint {
  const rowShift = isOddRow(row) ? 0.5 : 0;
  return {
    x: hexColumnSpacing(radiusM) * (col + rowShift),
    z: hexRowSpacing(radiusM) * row,
  };
}

export function hexCorner(radiusM: number, center: PlanarPoint, corner: number): PlanarPoint {
  const angle = (Math.PI / 3) * corner - Math.PI / 6;
  return { x: center.x + radiusM * Math.cos(angle), z: center.z + radiusM * Math.sin(angle) };
}

export function hexAt(radiusM: number, x: number, z: number): HexIndex {
  const q = ((SQRT3 / 3) * x - z / 3) / radiusM;
  const r = ((2 / 3) * z) / radiusM;
  const s = -q - r;
  let roundedQ = Math.round(q);
  let roundedR = Math.round(r);
  const roundedS = Math.round(s);
  const deltaQ = Math.abs(roundedQ - q);
  const deltaR = Math.abs(roundedR - r);
  const deltaS = Math.abs(roundedS - s);
  if (deltaQ > deltaR && deltaQ > deltaS) {
    roundedQ = -roundedR - roundedS;
  } else if (deltaR > deltaS) {
    roundedR = -roundedQ - roundedS;
  }
  return { col: roundedQ + (roundedR - (roundedR & 1)) / 2, row: roundedR };
}

export function hexNeighbor(index: HexIndex, direction: number): HexIndex {
  const steps = isOddRow(index.row) ? ODD_ROW_NEIGHBOR_STEPS : EVEN_ROW_NEIGHBOR_STEPS;
  const [stepCol, stepRow] = steps[direction % steps.length] ?? [0, 0];
  return { col: index.col + stepCol, row: index.row + stepRow };
}

export const HEX_DIRECTION_COUNT = EVEN_ROW_NEIGHBOR_STEPS.length;

export function wrapIndex(value: number, size: number): number {
  return ((value % size) + size) % size;
}
