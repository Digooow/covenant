import type { Material } from '@babylonjs/core/Materials/material';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldMapLayout } from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import type { ChunkCoverage } from './world-far-terrain.model';
import { type FarTerrainContext, FarTerrainRing } from './world-far-terrain.ring';
import type { FarPrefetchHeading } from './world-far-terrain.prefetch';
import { releaseRetiredFarTiles } from './world-far-terrain.release';
import {
  createFarDebugMaterial,
  currentFarDebugMode,
  type FarDebugMode,
} from './world-far-terrain.debug';
import { VISTA_ENABLED } from '../vista/vista-mode';
import { createVistaCanopies } from '../vista/vista-canopy.view';
import {
  createHorizonImpostorSystem,
  type HorizonImpostorSystem,
} from './world-horizon-forest.view';
import type { WorldViewProfile } from './world-view-profile.model';
import type { WorldGenPool } from './world-gen.pool';

const FAR_TILE_APPLIES_PER_FRAME = 1;
const FAST_FLIGHT_FAR_TILE_APPLIES = 3;

export interface WorldFarTerrain {
  readonly follow: (center: ChunkKey, allowApply?: boolean, motion?: FarPrefetchHeading) => void;
  readonly markChunkChanged: (chunk: ChunkKey) => void;
  readonly tileCount: () => number;
  readonly lastRebuildMs: () => number;
  /** Sem tile sujo, pronto para aplicar ou esperando o worker: nada a fazer até algo mudar. */
  readonly isSettled: () => boolean;
  /** Tiles ainda por montar ou trocar, com o tamanho de cada um em pedaços. */
  readonly unsettledTiles: () => readonly FarUnsettledTile[];
  /** Pedaços com a natureza de verdade já na tela: os cartazes deles somem. */
  readonly setRealCoverage: (center: ChunkKey, drawn: Iterable<ChunkKey>) => void;
  /**
   * Resumo por anel para o relatório do PerfHUD: "lado do ladrilho: com malha/na câmera/shader
   * pronto", e o primeiro erro de compilação do shader, se houver.
   */
  readonly diagnostics: () => string;
  readonly dispose: () => void;
}

export interface FarUnsettledTile {
  readonly tile: ChunkKey;
  readonly tileChunks: number;
  /** Ainda sem malha nenhuma: buraco no chão até chegar. */
  readonly hasMesh: boolean;
}

export interface WorldFarTerrainOptions {
  readonly pool?: WorldGenPool;
  readonly maxAppliesPerFrame?: number;
  /** Liga os cartazes do horizonte (o número é o limite seguro do streaming). */
  readonly impostorRevealM?: number;
  /** Cores lisas por anel para diagnóstico (padrão: lido de `?chaoLonge` na barra de endereço). */
  readonly debugMode?: FarDebugMode;
}

const FAR_ERROR_CHARS = 300;

function describeFarRings(scene: Scene, rings: readonly FarTerrainRing[]): string {
  const list = scene.getActiveMeshes();
  const active = new Set<AbstractMesh>(list.data.slice(0, list.length));
  const parts: string[] = [];
  const errors: string[] = [];
  for (const ring of rings) {
    const d = ring.diagnose(active);
    parts.push(`${ring.tileChunks}:${d.meshes}/${d.active}/${d.ready}`);
    if (d.error) errors.push(d.error);
  }
  const error = errors[0];
  return error ? `${parts.join(' ')} erro: ${error.slice(0, FAR_ERROR_CHARS)}` : parts.join(' ');
}

function stepFarRings(
  rings: readonly FarTerrainRing[],
  budget: number,
  startIndex: number,
): { readonly durationMs: number; readonly nextIndex: number } {
  const count = rings.length;
  if (count === 0) return { durationMs: 0, nextIndex: 0 };
  if (budget <= 0) {
    for (const ring of rings) ring.step(0);
    return { durationMs: 0, nextIndex: startIndex };
  }
  let remaining = budget;
  let durationMs = 0;
  let lastAppliedIndex = -1;
  const runPass = (missingOnly: boolean): void => {
    for (let offset = 0; offset < count; offset += 1) {
      const index = (startIndex + offset) % count;
      const ring = rings[index];
      if (!ring) continue;
      const missing = !ring.isSettled() && ring.hasMissingMesh();
      if (missing !== missingOnly) continue;
      const res = ring.step(remaining);
      if (res.applied > 0) {
        lastAppliedIndex = index;
        remaining = Math.max(0, remaining - res.applied);
      }
      durationMs += res.durationMs;
    }
  };
  runPass(true);
  runPass(false);
  const nextIndex =
    lastAppliedIndex >= 0 ? (lastAppliedIndex + 1) % count : (startIndex + 1) % count;
  return { durationMs, nextIndex };
}

function createHorizonForest(scene: Scene): HorizonImpostorSystem {
  const forest = createHorizonImpostorSystem(scene);
  return VISTA_ENABLED ? createVistaCanopies(scene, forest) : forest;
}

export function createWorldFarTerrain(
  scene: Scene,
  layout: WorldMapLayout,
  material: Material,
  profile: WorldViewProfile,
  nearCovers: ChunkCoverage,
  options: WorldFarTerrainOptions = {},
): WorldFarTerrain {
  const pool = options.pool ?? null;
  const impostors = options.impostorRevealM === undefined ? null : createHorizonForest(scene);
  const context: FarTerrainContext = { scene, layout, material, pool, impostors };
  const maxAppliesPerFrame =
    options.maxAppliesPerFrame ?? (pool ? FAR_TILE_APPLIES_PER_FRAME : Number.POSITIVE_INFINITY);
  const rings: FarTerrainRing[] = [];
  const debugMode = options.debugMode ?? currentFarDebugMode();
  profile.levels.forEach((level, index) => {
    const inner = rings[index - 1];
    const ring = new FarTerrainRing(
      debugMode === 0
        ? context
        : { ...context, material: createFarDebugMaterial(scene, index, debugMode) },
      level,
      inner ? inner.covers : nearCovers,
      (chunk) => rings[index + 1]?.markChunkChanged(chunk),
      index,
    );
    rings.push(ring);
  });
  let lastRebuildDurationMs = 0;
  let nextRingIndex = 0;
  return {
    follow: (center, allowApply, motion) => {
      const canApply = allowApply ?? true;
      for (const ring of rings) ring.follow(center);
      const flightApplies = motion?.fastFlight
        ? Math.max(maxAppliesPerFrame, FAST_FLIGHT_FAR_TILE_APPLIES)
        : maxAppliesPerFrame;
      const budget = canApply ? flightApplies : 0;
      const { durationMs, nextIndex } = stepFarRings(rings, budget, nextRingIndex);
      nextRingIndex = nextIndex;
      if (durationMs > 0) lastRebuildDurationMs = durationMs;
      releaseRetiredFarTiles(rings);
      if (motion && pool?.isActive()) {
        for (const ring of rings) ring.prefetchAhead(motion);
      }
    },
    markChunkChanged: (chunk) => rings[0]?.markChunkChanged(chunk),
    tileCount: () => rings.reduce((total, ring) => total + ring.count(), 0),
    lastRebuildMs: () => lastRebuildDurationMs,
    isSettled: () => rings.every((ring) => ring.isSettled()),
    unsettledTiles: () =>
      rings.flatMap((ring) =>
        ring
          .unsettledTiles()
          .map(({ key, hasMesh }) => ({ tile: key, tileChunks: ring.tileChunks, hasMesh })),
      ),
    setRealCoverage: (center, drawn) => impostors?.setRealCoverage(center, drawn),
    diagnostics: () => describeFarRings(scene, rings),
    dispose: () => {
      for (const ring of rings) ring.dispose();
      impostors?.dispose();
    },
  };
}
