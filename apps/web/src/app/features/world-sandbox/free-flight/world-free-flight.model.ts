import {
  WORLD_BIOMES,
  type HexIndex,
  type WorldBiome,
  type WorldMapLayout,
  type WorldPlanarPoint,
  type WorldVector3,
  describeAtlasTerrain,
  hexAt,
  hexCenter,
  wrapCoordinate,
  worldPeriod,
} from '@covenant/shared';
import type { FreeFlightState } from '../../../core/engine-ports/world-sandbox.port';

/** MEL-34: voo livre do criador. Só ADMIN ou `dev:web`; nunca chega ao PLAYER. */
export const FREE_FLIGHT = {
  BASE_SPEED_MPS: 14,
  MIN_SPEED_MULTIPLIER: 1,
  MAX_SPEED_MULTIPLIER: 64,
  SPEED_STEP_FACTOR: 2,
  /** Passo da busca de bioma, em metros: menor que as células de bioma (~300 m). */
  BIOME_SEARCH_STEP_M: 96,
} as const;

export interface FreeFlightAxis {
  readonly forward: number;
  readonly right: number;
}

export const GROUNDED_FREE_FLIGHT: FreeFlightState = {
  active: false,
  noclip: false,
  speedMultiplier: FREE_FLIGHT.MIN_SPEED_MULTIPLIER,
  vertical: 0,
};

export function stepSpeedMultiplier(current: number, direction: 1 | -1): number {
  const next =
    direction > 0
      ? current * FREE_FLIGHT.SPEED_STEP_FACTOR
      : current / FREE_FLIGHT.SPEED_STEP_FACTOR;
  return Math.min(
    FREE_FLIGHT.MAX_SPEED_MULTIPLIER,
    Math.max(FREE_FLIGHT.MIN_SPEED_MULTIPLIER, next),
  );
}

/** Velocidade 3D do voo, relativa à câmera, como a caminhada (`cameraRelative`). */
export function freeFlightVelocity(
  axis: FreeFlightAxis,
  vertical: number,
  headingRad: number,
  speedMultiplier: number,
): WorldVector3 {
  const speed = FREE_FLIGHT.BASE_SPEED_MPS * speedMultiplier;
  const magnitude = Math.hypot(axis.forward, axis.right, vertical);
  if (magnitude < 1e-3) return { x: 0, y: 0, z: 0 };
  const scale = (speed * Math.min(1, magnitude)) / magnitude;
  const sin = Math.sin(headingRad);
  const cos = Math.cos(headingRad);
  return {
    x: (axis.forward * sin + axis.right * cos) * scale,
    y: vertical * scale,
    z: (axis.forward * cos - axis.right * sin) * scale,
  };
}

/** Converte a coluna e a linha do hexágono no ponto central, já no período do mapa. */
export function hexTeleportTarget(
  layout: WorldMapLayout,
  col: number,
  row: number,
): WorldPlanarPoint {
  const wrappedCol = wrapCoordinate(Math.round(col), layout.columns);
  const wrappedRow = wrapCoordinate(Math.round(row), layout.rows);
  return hexCenter(layout.hexRadiusM, wrappedCol, wrappedRow);
}

export function hexIndexOf(layout: WorldMapLayout, point: WorldPlanarPoint): HexIndex {
  return hexAt(layout.hexRadiusM, point.x, point.z);
}

export function isWorldBiome(value: string): value is WorldBiome {
  return (WORLD_BIOMES as readonly string[]).includes(value);
}

function biomeAt(layout: WorldMapLayout, point: WorldPlanarPoint): WorldBiome | null {
  const terrain = describeAtlasTerrain(layout, point);
  return terrain.kind === 'land' ? terrain.biome : null;
}

function ringPoints(origin: WorldPlanarPoint, ring: number, stepM: number): WorldPlanarPoint[] {
  if (ring === 0) return [origin];
  const points: WorldPlanarPoint[] = [];
  for (let offset = -ring; offset < ring; offset += 1) {
    points.push(
      { x: origin.x + offset * stepM, z: origin.z - ring * stepM },
      { x: origin.x + ring * stepM, z: origin.z + offset * stepM },
      { x: origin.x - offset * stepM, z: origin.z + ring * stepM },
      { x: origin.x - ring * stepM, z: origin.z - offset * stepM },
    );
  }
  return points;
}

/**
 * Procura, em anéis quadrados a partir de `origin`, o ponto mais próximo cujo bioma
 * dominante é `biome`. O mapa se repete, então meia volta cobre o mundo todo.
 */
export function findNearestBiome(
  layout: WorldMapLayout,
  origin: WorldPlanarPoint,
  biome: WorldBiome,
  stepM: number = FREE_FLIGHT.BIOME_SEARCH_STEP_M,
): WorldPlanarPoint | null {
  const period = worldPeriod(layout);
  const maxRing = Math.ceil(Math.max(period.x, period.z) / 2 / stepM);
  for (let ring = 0; ring <= maxRing; ring += 1) {
    const match = ringPoints(origin, ring, stepM).find((point) => biomeAt(layout, point) === biome);
    if (match) return match;
  }
  return null;
}
