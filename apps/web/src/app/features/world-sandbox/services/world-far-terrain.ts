import type { Material } from '@babylonjs/core/Materials/material';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldMapLayout } from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import type { ChunkCoverage } from './world-far-terrain.model';
import { type FarTerrainContext, FarTerrainRing } from './world-far-terrain.ring';
import {
  createFarDebugMaterial,
  currentFarDebugMode,
  type FarDebugMode,
} from './world-far-terrain.debug';
import { createHorizonImpostorSystem } from './world-horizon-forest.view';
import type { WorldViewProfile } from './world-view-profile.model';
import type { WorldGenPool } from './world-gen.pool';

const FAR_TILE_APPLIES_PER_FRAME = 1;

export interface WorldFarTerrain {
  readonly follow: (center: ChunkKey, allowApply?: boolean) => void;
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

export function createWorldFarTerrain(
  scene: Scene,
  layout: WorldMapLayout,
  material: Material,
  profile: WorldViewProfile,
  nearCovers: ChunkCoverage,
  options: WorldFarTerrainOptions = {},
): WorldFarTerrain {
  const pool = options.pool ?? null;
  const impostors =
    options.impostorRevealM === undefined ? null : createHorizonImpostorSystem(scene);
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
  return {
    follow: (center, allowApply = true) => {
      for (const ring of rings) ring.follow(center);
      let remaining = allowApply ? maxAppliesPerFrame : 0;
      let rebuiltMs = 0;
      for (const ring of rings) {
        const res = ring.step(remaining);
        remaining = Math.max(0, remaining - res.applied);
        rebuiltMs += res.durationMs;
      }
      if (rebuiltMs > 0) lastRebuildDurationMs = rebuiltMs;
      // O que saiu de um anel some quando o anel de fora (que passa a cobrir a área) assentou.
      rings.forEach((ring, index) => {
        const outer = rings[index + 1];
        if (!outer || outer.isSettled()) ring.releaseRetired();
      });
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
