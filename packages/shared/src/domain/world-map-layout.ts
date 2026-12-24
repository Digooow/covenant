import {
  DEFAULT_WORLD_MAP_ID,
  type WorldMapId,
  type WorldVector3,
} from '../schemas/world-sync.schemas';
import { type PlanarPoint, hexColumnSpacing, hexRowSpacing } from './world-hex-grid';

export interface WorldMapLayout {
  readonly mapId: WorldMapId;
  readonly displayName: string;
  readonly hexRadiusM: number;
  readonly columns: number;
  readonly rows: number;
  readonly chunkHexes: number;
  readonly terrainSeed: number;
  readonly waterLevelM: number;
  readonly heightStepM: number;
  readonly plazaRadiusM: number;
  readonly spawnSpreadM: number;
}

export interface WorldPeriod {
  readonly x: number;
  readonly z: number;
}

const ATLAS_LAYOUT: WorldMapLayout = {
  mapId: DEFAULT_WORLD_MAP_ID,
  displayName: 'Terras de Porto Alvor',
  hexRadiusM: 2.5,
  columns: 46_192,
  rows: 53_328,
  chunkHexes: 16,
  terrainSeed: 7.31,
  waterLevelM: 0,
  heightStepM: 0.25,
  plazaRadiusM: 14,
  spawnSpreadM: 2.2,
};

const WORLD_MAP_LAYOUTS: ReadonlyMap<WorldMapId, WorldMapLayout> = new Map([
  [ATLAS_LAYOUT.mapId, ATLAS_LAYOUT],
]);

export function getWorldMapLayout(mapId: WorldMapId): WorldMapLayout {
  return WORLD_MAP_LAYOUTS.get(mapId) ?? ATLAS_LAYOUT;
}

const PERIOD_CACHE = new WeakMap<WorldMapLayout, WorldPeriod>();

/** Atalho para o último mapa lido: o gerador pede a volta do mapa dezenas de vezes por ponto. */
let lastPeriod: { readonly layout: WorldMapLayout; readonly period: WorldPeriod } | undefined;

export function worldPeriod(layout: WorldMapLayout): WorldPeriod {
  if (lastPeriod?.layout === layout) return lastPeriod.period;
  const cached = PERIOD_CACHE.get(layout);
  if (cached) {
    lastPeriod = { layout, period: cached };
    return cached;
  }
  const period: WorldPeriod = {
    x: layout.columns * hexColumnSpacing(layout.hexRadiusM),
    z: layout.rows * hexRowSpacing(layout.hexRadiusM),
  };
  PERIOD_CACHE.set(layout, period);
  lastPeriod = { layout, period };
  return period;
}

export function wrapCoordinate(value: number, period: number): number {
  const half = period / 2;
  return ((((value + half) % period) + period) % period) - half;
}

export function wrapPositionInto(
  layout: WorldMapLayout,
  position: WorldVector3,
  out: { x: number; y: number; z: number },
): void {
  const period = worldPeriod(layout);
  out.x = wrapCoordinate(position.x, period.x);
  out.y = position.y;
  out.z = wrapCoordinate(position.z, period.z);
}

export function wrapPosition(layout: WorldMapLayout, position: WorldVector3): WorldVector3 {
  const out = { x: 0, y: 0, z: 0 };
  wrapPositionInto(layout, position, out);
  return out;
}

export function wrappedPlanarDelta(
  layout: WorldMapLayout,
  from: PlanarPoint,
  to: PlanarPoint,
): PlanarPoint {
  const period = worldPeriod(layout);
  return {
    x: wrapCoordinate(to.x - from.x, period.x),
    z: wrapCoordinate(to.z - from.z, period.z),
  };
}

export function nearestImageInto(
  layout: WorldMapLayout,
  reference: PlanarPoint,
  position: WorldVector3,
  out: { x: number; y: number; z: number },
): void {
  const period = worldPeriod(layout);
  out.x = reference.x + wrapCoordinate(position.x - reference.x, period.x);
  out.y = position.y;
  out.z = reference.z + wrapCoordinate(position.z - reference.z, period.z);
}

export function nearestImage(
  layout: WorldMapLayout,
  reference: PlanarPoint,
  position: WorldVector3,
): WorldVector3 {
  const out = { x: 0, y: 0, z: 0 };
  nearestImageInto(layout, reference, position, out);
  return out;
}
