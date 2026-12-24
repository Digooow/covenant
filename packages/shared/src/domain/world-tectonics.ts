import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import { latticeValue, periodicValueNoise, wrapCell } from './world-periodic-noise';

/**
 * Placas tectônicas do planeta (docs/design-de-jogo/coerencia-bioma-relevo-clima.md §12 e doc 37):
 * um mosaico de Voronoi periódico, com a borda dobrada por ruído. Cada placa anda numa direção;
 * onde duas se empurram nasce uma cordilheira contínua ao longo da borda, onde se afastam nasce um
 * vale em fenda. Tamanhos em fração da volta norte–sul do planeta, então crescem com o mapa.
 */
export interface TectonicLayer {
  readonly CELL_SHARE: number;
  readonly SALT: number;
  readonly JITTER: number;
  /** Mais longe da borda que isto (fração do planeta), nada do relevo lê o choque das placas. */
  readonly REACH_SHARE: number;
}

export const TECTONICS = {
  WARP: { CELL_SHARE: 0.09, AMPLITUDE_SHARE: 0.03, SALT_X: 4_011, SALT_Z: 4_021 },
  /** Placas jovens (cordilheiras altas) e antigas (serras gastas pela erosão). */
  YOUNG: { CELL_SHARE: 0.24, SALT: 4_101, JITTER: 0.8, REACH_SHARE: 0.12 } as TectonicLayer,
  OLD: { CELL_SHARE: 0.15, SALT: 4_201, JITTER: 0.8, REACH_SHARE: 0.04 } as TectonicLayer,
  /** Largura (fração da célula) da mistura entre bordas vizinhas. */
  BLEND_SHARE: 0.04,
} as const;

/** Borda de placa mais perto do ponto. */
export interface PlateBoundary {
  /** Distância até a borda (m), 0 em cima dela. */
  readonly edgeM: number;
  /** +1 placas se chocando de frente, −1 se afastando, 0 deslizando de lado. */
  readonly convergence: number;
}

const TAU = Math.PI * 2;

function warpBy(
  layout: WorldMapLayout,
  point: PlanarPoint,
  spec: typeof TECTONICS.WARP,
  planet: number,
): PlanarPoint {
  const cell = spec.CELL_SHARE * planet;
  const amplitude = spec.AMPLITUDE_SHARE * planet;
  return {
    x: point.x + (periodicValueNoise(layout, point, cell, spec.SALT_X) - 0.5) * 2 * amplitude,
    z: point.z + (periodicValueNoise(layout, point, cell, spec.SALT_Z) - 0.5) * 2 * amplitude,
  };
}

/**
 * Ponto com a borda das placas dobrada em escala larga. Recebe o ponto já dobrado pelo relevo
 * grande (`warped`), que dá a dobra fina: bordas tortas, nunca retas.
 */
export function tectonicPoint(layout: WorldMapLayout, shaped: PlanarPoint): PlanarPoint {
  return warpBy(layout, shaped, TECTONICS.WARP, worldPeriod(layout).z);
}

/** 3 × 3 células: com o tremor de 0,8, o centro mais perto e as bordas que importam ficam nelas. */
const NEIGHBORHOOD = 3;
const SITE_COUNT = NEIGHBORHOOD * NEIGHBORHOOD;
/** Pesos abaixo de e^−8 não mudam o choque: a borda fica de fora da média. */
const BLEND_REACH = 8;

/** Mosaico de uma camada de placas: poucas dezenas de células, calculado uma vez por mapa. */
interface PlateTable {
  readonly cellsX: number;
  readonly cellsZ: number;
  readonly sizeX: number;
  readonly sizeZ: number;
  /** Centro de cada placa dentro da sua célula (0 a 1) e a direção em que anda. */
  readonly offsetX: Float64Array;
  readonly offsetZ: Float64Array;
  readonly motionX: Float64Array;
  readonly motionZ: Float64Array;
}

const PLATE_TABLES = new WeakMap<WorldMapLayout, Map<TectonicLayer, PlateTable>>();

function buildPlateTable(layout: WorldMapLayout, layer: TectonicLayer): PlateTable {
  const period = worldPeriod(layout);
  const cell = layer.CELL_SHARE * period.z;
  const cellsX = Math.max(1, Math.round(period.x / cell));
  const cellsZ = Math.max(1, Math.round(period.z / cell));
  const count = cellsX * cellsZ;
  const table = {
    cellsX,
    cellsZ,
    sizeX: period.x / cellsX,
    sizeZ: period.z / cellsZ,
    offsetX: new Float64Array(count),
    offsetZ: new Float64Array(count),
    motionX: new Float64Array(count),
    motionZ: new Float64Array(count),
  };
  const margin = (1 - layer.JITTER) / 2;
  for (let cj = 0; cj < cellsZ; cj += 1) {
    for (let ci = 0; ci < cellsX; ci += 1) {
      const index = cj * cellsX + ci;
      const angle = latticeValue(ci, cj, layer.SALT + 7) * TAU;
      table.offsetX[index] = margin + layer.JITTER * latticeValue(ci, cj, layer.SALT);
      table.offsetZ[index] = margin + layer.JITTER * latticeValue(ci, cj, layer.SALT + 1);
      table.motionX[index] = Math.cos(angle);
      table.motionZ[index] = Math.sin(angle);
    }
  }
  return table;
}

function plateTable(layout: WorldMapLayout, layer: TectonicLayer): PlateTable {
  let tables = PLATE_TABLES.get(layout);
  if (!tables) {
    tables = new Map();
    PLATE_TABLES.set(layout, tables);
  }
  let table = tables.get(layer);
  if (!table) {
    table = buildPlateTable(layout, layer);
    tables.set(layer, table);
  }
  return table;
}

/** Rascunho reaproveitado: posição, placa e distância dos centros perto do ponto. */
const SCRATCH = {
  x: new Float64Array(SITE_COUNT),
  z: new Float64Array(SITE_COUNT),
  plate: new Int32Array(SITE_COUNT),
  distance: new Float64Array(SITE_COUNT),
};

/** Leitura de tabela sem `undefined` (os índices já vêm dentro da tabela). */
function read(values: Float64Array | Int32Array, index: number): number {
  return values[index] ?? 0;
}

function gatherSites(point: PlanarPoint, table: PlateTable): number {
  const { cellsX, cellsZ, sizeX, sizeZ } = table;
  const baseI = Math.floor(point.x / sizeX) - 1;
  const baseJ = Math.floor(point.z / sizeZ) - 1;
  const wrappedI = wrapCell(baseI, cellsX);
  let cellJ = wrapCell(baseJ, cellsZ);
  let home = 0;
  for (let row = 0; row < NEIGHBORHOOD; row += 1) {
    const j = baseJ + row;
    const rowStart = cellJ * cellsX;
    let cellI = wrappedI;
    for (let column = 0; column < NEIGHBORHOOD; column += 1) {
      const index = row * NEIGHBORHOOD + column;
      const plate = rowStart + cellI;
      const x = (baseI + column + read(table.offsetX, plate)) * sizeX;
      const z = (j + read(table.offsetZ, plate)) * sizeZ;
      SCRATCH.x[index] = x;
      SCRATCH.z[index] = z;
      SCRATCH.plate[index] = plate;
      SCRATCH.distance[index] = (x - point.x) ** 2 + (z - point.z) ** 2;
      if (read(SCRATCH.distance, index) < read(SCRATCH.distance, home)) home = index;
      cellI = cellI + 1 < cellsX ? cellI + 1 : 0;
    }
    cellJ = cellJ + 1 < cellsZ ? cellJ + 1 : 0;
  }
  return home;
}

function edgeDistance(home: number, other: number): number {
  const dx = read(SCRATCH.x, other) - read(SCRATCH.x, home);
  const dz = read(SCRATCH.z, other) - read(SCRATCH.z, home);
  const length = Math.max(Math.sqrt(dx * dx + dz * dz), Number.EPSILON);
  return (read(SCRATCH.distance, other) - read(SCRATCH.distance, home)) / (2 * length);
}

function edgeClosing(table: PlateTable, home: number, other: number): number {
  const nx = read(SCRATCH.x, other) - read(SCRATCH.x, home);
  const nz = read(SCRATCH.z, other) - read(SCRATCH.z, home);
  const length = Math.max(Math.sqrt(nx * nx + nz * nz), Number.EPSILON);
  const a = read(SCRATCH.plate, home);
  const b = read(SCRATCH.plate, other);
  const vx = read(table.motionX, a) - read(table.motionX, b);
  const vz = read(table.motionZ, a) - read(table.motionZ, b);
  return (vx * nx + vz * nz) / length;
}

/**
 * Borda de placa mais perto de um ponto já dobrado por `tectonicPoint`. O choque das placas é
 * a média das bordas vizinhas pesada pela distância, e a distância é um mínimo suave, para não
 * mudar de repente onde a borda mais perto troca (sem degraus nem vincos no meio da placa).
 */
export function plateBoundaryAt(
  layout: WorldMapLayout,
  shaped: PlanarPoint,
  layer: TectonicLayer,
): PlateBoundary {
  const table = plateTable(layout, layer);
  const home = gatherSites(shaped, table);
  let nearest = Infinity;
  for (let other = 0; other < SITE_COUNT; other += 1) {
    if (other !== home) nearest = Math.min(nearest, edgeDistance(home, other));
  }
  const planet = worldPeriod(layout).z;
  if (nearest > layer.REACH_SHARE * planet) return { edgeM: nearest, convergence: 0 };
  const soft = TECTONICS.BLEND_SHARE * layer.CELL_SHARE * planet;
  let weightSum = 0;
  let closingSum = 0;
  for (let other = 0; other < SITE_COUNT; other += 1) {
    if (other === home) continue;
    const excess = (edgeDistance(home, other) - nearest) / soft;
    if (excess > BLEND_REACH) continue;
    const weight = Math.exp(-excess);
    weightSum += weight;
    closingSum += weight * edgeClosing(table, home, other);
  }
  const edgeM = Math.max(0, nearest - soft * Math.log(weightSum));
  return { edgeM, convergence: Math.max(-1, Math.min(1, closingSum / weightSum / 2)) };
}
