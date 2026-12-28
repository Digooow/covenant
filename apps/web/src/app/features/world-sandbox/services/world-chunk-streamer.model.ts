import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type {
  LoadedChunk,
  ReadyChunkPayload,
  StreamerContext,
  StreamerPerfCounters,
} from './world-chunk-assembly';
import type { ChunkPrefetch } from './world-chunk-prefetch';
import type { WorldChunkReadiness } from './world-chunk-readiness';
import type { WorldFarTerrain } from './world-far-terrain';
import type { WorldGenPool } from './world-gen.pool';
import type { ChunkKey } from './world-hex-chunk.model';
import type { NatureKit } from './world-nature-kit.view';
import type { WorldStreamerPerfStats } from './world-perf-probe';
import type { WorldPhysicsClient } from './world-physics.client';
import type { FixedRegion } from './world-region-scenery';
import type { SceneryBatchPool } from './world-scenery-batch.pool';
import type { ShadowRemover } from './world-scenery.view';
import type { WorldSceneryBatcher } from './world-scenery-batcher.view';
import type { WorldViewProfile } from './world-view-profile.model';
import type { WorldViewWedge } from './world-view-wedge.model';
import type { TrunkLookup } from './world-scenery-trunks.util';

export type CpuPressureLevel = 'nominal' | 'fair' | 'serious' | 'critical' | 'unavailable';

/** Contexto de movimento para adaptar prefetch, pausa de grama e orçamento durante o voo. */
export interface WorldFollowMotion {
  readonly flying?: boolean;
  readonly speedMps?: number;
  readonly altitudeAboveGroundM?: number;
  readonly focusY?: number;
  /** Altura da câmera, que passa da do herói quando o zoom se afasta. */
  readonly eyeY?: number;
}

/** Orçamentos e raios do streaming de pedaços do mundo (constantes, tipos e estado). */
export const WORLD_STREAMING = {
  VIEW_RADIUS_CHUNKS: 2,
  UNLOAD_MARGIN_CHUNKS: 1,
  ACTIVE_PHYSICS_RADIUS_CHUNKS: 1,
  BUILDS_PER_FRAME: 2,
  FAST_FLIGHT_BUILDS_PER_FRAME: 4,
  WARMUP_CHUNKS: 9,
  WARMUP_APPLIES_PER_FRAME: 2,
  FRAME_BUDGET_MS: 2.5,
  FAST_FLIGHT_FRAME_BUDGET_MS: 3.5,
  FAST_FLIGHT_SPEED_MPS: 42,
  SCENERY_FLUSHES_PER_FRAME: 2,
  UNLOADS_PER_FRAME: 2,
  FAST_FLIGHT_UNLOADS_PER_FRAME: 6,
  /** Espera antes de pedir de novo um pedaço cuja geração falhou no worker. */
  FAILED_CHUNK_RETRY_MS: 5_000,
} as const;

export interface WorldChunkStreamer {
  readonly prime: (x: number, z: number) => void;
  /** Dispara a geração dos chunks em volta do spawn nos workers antes de montar o kit de natureza. */
  readonly prewarm?: (x: number, z: number) => void;
  readonly update: (
    x: number,
    z: number,
    skipSceneryColliders?: boolean,
    motion?: WorldFollowMotion,
  ) => void;
  /** O que falta em volta do ponto (tela de carregamento); com `view`, só o que está na tela. */
  readonly readiness: (x: number, z: number, view?: WorldViewWedge) => WorldChunkReadiness;
  /** Pedaço do ponto e o anel em volta já montados. */
  readonly isAreaLoaded: (x: number, z: number) => boolean;
  readonly loadedCount: () => number;
  readonly farTileCount: () => number;
  readonly perfStats: () => WorldStreamerPerfStats;
  readonly resetPerf: () => void;
  readonly useNatureKit: (kit: NatureKit) => void;
  /** Troncos das árvores já guardadas em volta do ponto (obstáculos da câmera). */
  readonly trunksNear: TrunkLookup;
  /** Altura rápida via interpolação bilinear no `heightField` carregado (null fora dos chunks). */
  readonly sampleHeight: (x: number, z: number) => number | null;
  readonly terrainMaterial: StandardMaterial;
  readonly dispose: () => void;
}

export type SceneryBatcherFactory = (nature: () => NatureKit | null) => WorldSceneryBatcher;

export interface WorldChunkStreamerOptions {
  readonly terrainTextureSize?: number;
  readonly terrainAnisotropy?: number;
  readonly view?: WorldViewProfile;
  readonly viewRadiusChunks?: number;
  readonly pool?: WorldGenPool;
  readonly batchPool?: SceneryBatchPool;
  readonly physicsClient?: WorldPhysicsClient;
  readonly removeShadow?: ShadowRemover;
  readonly fixedRegion?: FixedRegion | null;
  /** Outro jeito de desenhar as plantas (doc 41); sem ele, os lotes de sempre. */
  readonly createBatcher?: SceneryBatcherFactory;
  readonly readCpuPressure?: () => CpuPressureLevel;
}

export interface StreamerState {
  readonly context: StreamerContext;
  readonly pool: WorldGenPool | null;
  readonly viewRadiusChunks: number;
  readonly readCpuPressure?: () => CpuPressureLevel;
  readonly batcher: WorldSceneryBatcher;
  readonly loaded: Map<string, LoadedChunk>;
  readonly pending: Map<string, () => void>;
  /** Pedaços cuja geração falhou → instante (performance.now) a partir do qual podem ser pedidos de novo. */
  readonly failedRetryAt: Map<string, number>;
  readonly readyQueue: ReadyChunkPayload[];
  readonly readyHead: { value: number };
  readonly far: WorldFarTerrain;
  readonly perf: StreamerPerfCounters;
  lastX: number;
  lastZ: number;
  headingX: number;
  headingZ: number;
  /** Pedaço do último quadro sem trabalho: parado nele e sem mudanças, o quadro é pulado. */
  idleCenter: ChunkKey | null;
  /**
   * Centro da última varredura completa dos pedaços desejados: no mesmo pedaço,
   * todos já estão carregados, pendentes ou esperando nova tentativa.
   */
  enqueuedCenter?: ChunkKey | null;
  /** Centro da última varredura da região guardada (a varredura só roda na troca de pedaço). */
  regionCenter?: ChunkKey | null;
  /** O que falta da região, na ordem em que vai para os workers (poucos de cada vez). */
  regionBacklog?: ChunkKey[];
  readonly wantedAround: (center: ChunkKey) => readonly ChunkKey[];
  /** Última cobertura enviada aos cartazes do horizonte (versão do lote e pedaço do herói). */
  readonly realCoverage: { version: number; cx: number; cz: number };
  /** Estado do último `syncOneChunkNearState` concluído (evita alocar string e varrer `loaded`). */
  nearSync?: { cx: number; cz: number; skip: boolean; loaded: number };
  /** Pedaços gerados antes da hora no voo rápido (pedidos e resultados guardados). */
  readonly prefetch: ChunkPrefetch;
}
