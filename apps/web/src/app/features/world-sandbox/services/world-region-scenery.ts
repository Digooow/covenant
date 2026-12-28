import type { Scene } from '@babylonjs/core/scene';
import {
  CUTTABLE_OBJECT_KINDS,
  FIXED_REGION,
  type RegionObject,
  type RegionObjects,
  WORLD_OBJECT_KINDS,
  WORLD_OBJECT_RULES,
  type WorldMapLayout,
  type WorldObjectChange,
  chunkOfObjectId,
  isInsideRegion,
  worldObjectStageAt,
} from '@covenant/shared';
import { readFixedRegionSwitch } from '../../../core/engine-ports/fixed-region-switch.util';
import { type ChunkKey, chunkKeyAt, chunksAround } from './world-hex-chunk.model';
import { decodeRegionCarpet, planRegionFar } from './world-region-far.model';
import { type RegionFarView, createRegionFarView } from './world-region-far.view';
import { type RegionFetch, fetchRegionChanges, fetchRegionFiles } from './world-region.client';
import { type PackedScenery, packScenery, unpackScenery } from './world-scenery-pack.model';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';

/** Pausa máxima do temporizador da volta das árvores (o navegador não aceita esperas enormes). */
const MAX_TIMER_MS = 60_000;
const FIXED_KINDS: ReadonlySet<SceneryKind> = new Set(WORLD_OBJECT_KINDS);

export interface CuttableTree {
  readonly objectId: string;
  readonly x: number;
  readonly z: number;
}

/** Quem desenha as árvores e pedras da região no lugar da vista de longe (doc 41). */
export interface RegionObjectSink {
  readonly setObjects: (objects: RegionObjects, isStanding: (objectId: string) => boolean) => void;
  readonly setStanding: (objectId: string, standing: boolean) => void;
}

/**
 * Região fixa do mundo: a lista de árvores, pedras e arbustos vem do servidor e entra no lugar da
 * que o cliente calculava, de perto (`edit`, na montagem do pedaço) e de longe (versões 3D leves).
 * O que muda (cortada, volta depois) chega do servidor e vale para os dois.
 */
export interface FixedRegion {
  /** Lista e vista de longe prontas (ou a região desligada, se o servidor não respondeu). */
  readonly ready: Promise<void>;
  readonly contains: (chunk: ChunkKey) => boolean;
  readonly edit: (chunk: ChunkKey, packed: PackedScenery) => PackedScenery;
  readonly setDrawn: (chunks: Iterable<ChunkKey>) => void;
  /** O ponto está dentro da região (para o jogador saber se está no teste). */
  readonly covers: (x: number, z: number) => boolean;
  readonly nearestTree: (x: number, z: number) => CuttableTree | null;
  readonly applyChange: (change: WorldObjectChange, serverNowMs: number) => void;
  /** Lê as mudanças de novo, para não perder o que aconteceu com a conexão caída. */
  readonly resync: () => Promise<void>;
  readonly onChunkChanged: (listener: (chunk: ChunkKey) => void) => void;
  /** Passa as árvores e pedras para outro desenhista; vale chamar antes de `ready`. */
  readonly drawWith: (sink: RegionObjectSink) => void;
  readonly dispose: () => void;
}

/** Quem monta os pedaços do mundo; sem a região, tudo vem do gerador. */
export interface FixedRegionHost {
  readonly fixedRegion?: FixedRegion | null;
}

interface GeneratedChunk {
  readonly key: ChunkKey;
  readonly packedScenery?: PackedScenery;
  readonly scenery: readonly SceneryPlacement[];
}

/** Plantas e pedras de um pedaço: as geradas, com as da lista fixa no lugar quando ele é dela. */
export function chunkSceneryOf(host: FixedRegionHost, chunk: GeneratedChunk): PackedScenery {
  const generated = chunk.packedScenery ?? packScenery(chunk.scenery);
  return host.fixedRegion?.edit(chunk.key, generated) ?? generated;
}

class FixedRegionScenery implements FixedRegion {
  ready: Promise<void> = Promise.resolve();
  private readonly abort = new AbortController();
  private readonly cuts = new Map<string, WorldObjectChange>();
  private objects: RegionObjects | null = null;
  private far: RegionFarView | null = null;
  private sink: RegionObjectSink | null = null;
  private clockOffsetMs = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private notifyChunk: (chunk: ChunkKey) => void = () => undefined;

  constructor(
    private readonly scene: Scene,
    private readonly layout: WorldMapLayout,
    private readonly fetchFn: RegionFetch,
  ) {}

  start(): this {
    this.ready = this.load();
    return this;
  }

  contains = (chunk: ChunkKey): boolean =>
    this.objects !== null && isInsideRegion(FIXED_REGION, chunk);

  edit = (chunk: ChunkKey, packed: PackedScenery): PackedScenery => {
    if (!this.objects || !this.contains(chunk)) return packed;
    const computed = unpackScenery(packed).filter((placement) => !FIXED_KINDS.has(placement.kind));
    const fixed = this.objects.inChunk(chunk).filter((object) => this.isStanding(object.id));
    return packScenery([...computed, ...fixed]);
  };

  setDrawn = (chunks: Iterable<ChunkKey>): void => this.far?.setDrawn(chunks);

  covers = (x: number, z: number): boolean => this.contains(chunkKeyAt(this.layout, x, z));

  nearestTree = (x: number, z: number): CuttableTree | null => {
    const { objects } = this;
    if (!objects) return null;
    let best: RegionObject | null = null;
    let bestM: number = WORLD_OBJECT_RULES.CUT_REACH_M;
    for (const chunk of chunksAround(chunkKeyAt(this.layout, x, z), 1)) {
      for (const object of objects.inChunk(chunk)) {
        if (!CUTTABLE_OBJECT_KINDS.has(object.kind)) continue;
        const distance = Math.hypot(object.x - x, object.z - z);
        if (distance > bestM || !this.isStanding(object.id)) continue;
        best = object;
        bestM = distance;
      }
    }
    return best && { objectId: best.id, x: best.x, z: best.z };
  };

  applyChange = (change: WorldObjectChange, serverNowMs: number): void => {
    this.clockOffsetMs = serverNowMs - Date.now();
    this.cuts.set(change.objectId, change);
    this.refresh(change.objectId);
    this.scheduleRegrowth();
  };

  resync = async (): Promise<void> => {
    try {
      const saved = await fetchRegionChanges(FIXED_REGION, this.abort.signal, this.fetchFn);
      const serverNowMs = Date.now() + saved.clockOffsetMs;
      for (const change of saved.changes) this.applyChange(change, serverNowMs);
    } catch (error) {
      if (this.abort.signal.aborted) return;
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[FixedRegion] Mudanças não relidas agora (${reason}); a próxima volta tenta.`);
    }
  };

  onChunkChanged = (listener: (chunk: ChunkKey) => void): void => {
    this.notifyChunk = listener;
  };

  drawWith = (sink: RegionObjectSink): void => {
    this.sink = sink;
  };

  dispose = (): void => {
    this.abort.abort();
    clearTimeout(this.timer);
    this.far?.dispose();
    this.far = null;
    this.objects = null;
  };

  private isStanding(objectId: string): boolean {
    return worldObjectStageAt(this.cuts.get(objectId), this.serverNow()) === 'standing';
  }

  private serverNow(): number {
    return Date.now() + this.clockOffsetMs;
  }

  private async load(): Promise<void> {
    const { signal } = this.abort;
    try {
      const [files, saved] = await Promise.all([
        fetchRegionFiles(this.layout, FIXED_REGION, signal, this.fetchFn),
        fetchRegionChanges(FIXED_REGION, signal, this.fetchFn),
      ]);
      if (signal.aborted || this.scene.isDisposed) return;
      this.clockOffsetMs = saved.clockOffsetMs;
      for (const change of saved.changes) this.cuts.set(change.objectId, change);
      this.objects = files.objects;
      this.far = createRegionFarView(
        this.scene,
        this.layout,
        FIXED_REGION,
        planRegionFar(files.objects),
        decodeRegionCarpet(this.layout, FIXED_REGION, files.carpet),
        this.sink === null,
      );
      this.sink?.setObjects(files.objects, (objectId) => this.isStanding(objectId));
      for (const objectId of this.cuts.keys()) this.refresh(objectId);
      this.scheduleRegrowth();
      console.info(
        `[FixedRegion] ${files.objects.header.count} objetos fixos; vista de longe com ${this.far.triangles()} triângulos somando os níveis.`,
      );
    } catch (error) {
      if (signal.aborted) return;
      const reason = error instanceof Error ? error.message : 'erro';
      console.warn(
        `[FixedRegion] Região fixa desligada: o servidor não entregou a lista (${reason}).`,
      );
    }
  }

  /** Uma árvore mudou: a versão leve e o pedaço de perto acompanham. */
  private refresh(objectId: string): void {
    const standing = this.isStanding(objectId);
    this.far?.setStanding(objectId, standing);
    this.sink?.setStanding(objectId, standing);
    const chunk = chunkOfObjectId(objectId);
    if (chunk) this.notifyChunk(chunk);
  }

  /** A volta sai da data: um só temporizador, para a próxima árvore que cresce. */
  private scheduleRegrowth(): void {
    clearTimeout(this.timer);
    if (this.cuts.size === 0) return;
    const next = Math.min(...Array.from(this.cuts.values(), (change) => change.regrowAtMs));
    const wait = Math.min(MAX_TIMER_MS, Math.max(0, next - this.serverNow()));
    this.timer = setTimeout(() => {
      for (const [objectId, change] of this.cuts) {
        if (worldObjectStageAt(change, this.serverNow()) === 'cut') continue;
        this.cuts.delete(objectId);
        this.refresh(objectId);
      }
      this.scheduleRegrowth();
    }, wait);
  }
}

/** Cria a região fixa se a barra de endereço pedir; senão, nada muda no jogo. */
export function createFixedRegion(
  scene: Scene,
  layout: WorldMapLayout,
  search: string | undefined = globalThis.location?.search,
  fetchFn: RegionFetch = (url, init) => fetch(url, init),
): FixedRegion | null {
  return readFixedRegionSwitch(search)
    ? new FixedRegionScenery(scene, layout, fetchFn).start()
    : null;
}
