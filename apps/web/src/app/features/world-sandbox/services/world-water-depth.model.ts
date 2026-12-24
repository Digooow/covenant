import { type WorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';

/**
 * Profundidade da água para o shader do mar (MEL-72, doc 38 §9.3). O fundo vem da mesma conta
 * do terreno (`sampleSurfaceHeight`), amostrada em duas grades que seguem o jogador: uma fina
 * perto (praia, espuma da costa) e uma larga até o horizonte (azul fundo do mar aberto).
 * Cada grade vira uma textura de 8 bits com escala não linear: muitos tons no primeiro metro.
 */
export interface WaterDepthGrid {
  readonly cells: number;
  readonly cellM: number;
}

export const WATER_DEPTH = {
  NEAR: { cells: 128, cellM: 12 },
  FAR: { cells: 128, cellM: 300 },
  /** Terra acima da água até isso (m) ainda é guardada, para a espuma subir na areia. */
  LAND_M: 8,
  MAX_DEPTH_M: 400,
  /** Parte da escala de 0 a 1 reservada à terra seca. */
  LAND_SHARE: 0.1,
  /** Relevo acima da água guardado na grade larga, para o reflexo das montanhas (m). */
  RELIEF_MAX_M: 3_000,
  /** Refaz a grade quando o jogador anda esta fração dela desde o último centro. */
  RECENTER_SHARE: 0.25,
} as const satisfies Record<string, WaterDepthGrid | number>;

/** Profundidade (m, negativa em terra) para 0 a 1 da textura. */
export function encodeWaterDepth(depthM: number): number {
  const { LAND_M, MAX_DEPTH_M, LAND_SHARE } = WATER_DEPTH;
  if (depthM <= 0) return LAND_SHARE * (1 + Math.max(-LAND_M, depthM) / LAND_M);
  return LAND_SHARE + (1 - LAND_SHARE) * Math.sqrt(Math.min(depthM, MAX_DEPTH_M) / MAX_DEPTH_M);
}

/** Inverso de `encodeWaterDepth` (a mesma conta do shader). */
export function decodeWaterDepth(value: number): number {
  const { LAND_M, MAX_DEPTH_M, LAND_SHARE } = WATER_DEPTH;
  if (value <= LAND_SHARE) return (value / LAND_SHARE - 1) * LAND_M;
  const t = (value - LAND_SHARE) / (1 - LAND_SHARE);
  return t * t * MAX_DEPTH_M;
}

/** Altura do chão acima da água (m) para 0 a 1 da textura do relevo; mais tons embaixo. */
export function encodeRelief(heightM: number): number {
  return Math.sqrt(Math.min(1, Math.max(0, heightM / WATER_DEPTH.RELIEF_MAX_M)));
}

/** Inverso de `encodeRelief` (a mesma conta do shader). */
export function decodeRelief(value: number): number {
  return value * value * WATER_DEPTH.RELIEF_MAX_M;
}

export function waterGridExtentM(grid: WaterDepthGrid): number {
  return grid.cells * grid.cellM;
}

/** Canto da grade centrada no ponto, preso à malha de células (o mesmo ponto dá a mesma grade). */
export function waterGridOrigin(
  grid: WaterDepthGrid,
  x: number,
  z: number,
): { readonly x: number; readonly z: number } {
  const half = waterGridExtentM(grid) / 2;
  return {
    x: Math.round((x - half) / grid.cellM) * grid.cellM,
    z: Math.round((z - half) / grid.cellM) * grid.cellM,
  };
}

/** Diz se o jogador saiu do miolo da grade atual e ela precisa ser refeita em volta dele. */
export function waterGridNeedsRecenter(
  grid: WaterDepthGrid,
  origin: { readonly x: number; readonly z: number } | null,
  x: number,
  z: number,
): boolean {
  if (!origin) return true;
  const extent = waterGridExtentM(grid);
  const half = extent / 2;
  const limit = extent * WATER_DEPTH.RECENTER_SHARE;
  return Math.abs(x - (origin.x + half)) > limit || Math.abs(z - (origin.z + half)) > limit;
}

export interface WaterDepthRequest {
  readonly originX: number;
  readonly originZ: number;
  readonly cells: number;
  readonly cellM: number;
  readonly waterLevelM: number;
}

/**
 * Amostra o fundo no centro de cada célula e devolve os bytes da textura (linha = z). Com
 * `relief`, guarda na mesma passada a altura do chão acima da água (reflexo das montanhas).
 */
export function fillWaterDepthGrid(
  layout: WorldMapLayout,
  request: WaterDepthRequest,
  relief?: Uint8Array,
): Uint8Array {
  const { originX, originZ, cells, cellM, waterLevelM } = request;
  const bytes = new Uint8Array(cells * cells);
  for (let row = 0; row < cells; row += 1) {
    const z = originZ + (row + 0.5) * cellM;
    for (let col = 0; col < cells; col += 1) {
      const height = sampleSurfaceHeight(layout, { x: originX + (col + 0.5) * cellM, z });
      const at = row * cells + col;
      bytes[at] = Math.round(encodeWaterDepth(waterLevelM - height) * 255);
      if (relief) relief[at] = Math.round(encodeRelief(height - waterLevelM) * 255);
    }
  }
  return bytes;
}
