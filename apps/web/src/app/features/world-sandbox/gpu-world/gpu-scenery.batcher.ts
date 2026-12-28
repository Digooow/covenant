import {
  type RegionChunk,
  type RegionObject,
  type RegionObjects,
  WORLD_OBJECT_KINDS,
  chunkOfObjectId,
} from '@covenant/shared';
import { type ChunkKey, chunkId } from '../services/world-hex-chunk.model';
import { NATURE_KIT_CATALOG } from '../services/world-nature-kit.catalog';
import type { NatureKit } from '../services/world-nature-kit.util';
import { lightModelOf } from '../services/world-region-far.model';
import type { RegionObjectSink } from '../services/world-region-scenery';
import type { WorldSceneryBatcher } from '../services/world-scenery-batcher.view';
import {
  type PackedScenery,
  createScratchPlacement,
  forEachPackedPlacement,
  isPackedScenery,
  packScenery,
} from '../services/world-scenery-pack.model';
import { trunksOfPacked } from '../services/world-scenery-region-index.util';
import type { SceneryKind, SceneryPlacement } from '../services/world-scenery.model';
import type { GpuObjectInput } from './gpu-object.model';
import type { GpuPageStore } from './gpu-page.store';

interface StoredChunk {
  readonly key: ChunkKey;
  readonly packed: PackedScenery;
}

/** O que o lote precisa do mundo desenhado pela placa. */
export interface GpuSceneryWorld {
  readonly pages: Pick<GpuPageStore, 'put' | 'remove' | 'setModel'>;
  readonly catalog: { readonly modelOf: (kind: SceneryKind, variant: number) => number } | null;
  readonly useNature: (kit: NatureKit) => void;
  readonly setFocus: (x: number, z: number) => void;
}

type ObjectKind = Pick<SceneryPlacement, 'kind' | 'variant'>;
const FIXED_KINDS: ReadonlySet<SceneryKind> = new Set(WORLD_OBJECT_KINDS);
const regionPage = (chunk: RegionChunk): string => `regiao:${chunk.cx}:${chunk.cz}`;

/** Árvores e pedras têm versão leve até o horizonte; arbusto de longe é o tapete que pinta. */
function staysToHorizon({ kind, variant }: ObjectKind): boolean {
  if (!FIXED_KINDS.has(kind)) return false;
  const models = NATURE_KIT_CATALOG[kind];
  const model = models[variant % models.length];
  return model !== undefined && lightModelOf(model) !== undefined;
}

/**
 * As plantas do mundo na lista da placa. Faz o papel do lote de sempre para quem monta os pedaços:
 * cada pedaço é uma página, e a região fixa fica inteira na lista o tempo todo.
 */
export class GpuSceneryStore implements RegionObjectSink {
  private readonly chunks = new Map<string, StoredChunk>();
  private region: {
    readonly objects: RegionObjects;
    readonly chunks: readonly RegionChunk[];
  } | null = null;
  private isStanding: (objectId: string) => boolean = () => true;
  private version = 0;
  private total = 0;

  constructor(private readonly world: GpuSceneryWorld) {}

  setObjects(objects: RegionObjects, isStanding: (objectId: string) => boolean): void {
    const { originCx, originCz, chunksX, chunksZ } = objects.header;
    this.region = {
      objects,
      chunks: Array.from({ length: chunksX * chunksZ }, (_, index) => ({
        cx: originCx + (index % chunksX),
        cz: originCz + Math.floor(index / chunksX),
      })),
    };
    this.isStanding = isStanding;
    this.writeAll();
  }

  setStanding(objectId: string, standing: boolean): void {
    const chunk = chunkOfObjectId(objectId);
    const { catalog, pages } = this.world;
    if (!this.region || !chunk || !catalog) return;
    const fixed = this.fixedIn(this.region.objects, chunk);
    const index = fixed.findIndex((object) => object.id === objectId);
    const object = fixed[index];
    if (!object) return;
    const model = standing ? catalog.modelOf(object.kind, object.variant) : null;
    pages.setModel(regionPage(chunk), index, model);
  }

  createBatcher(nature: () => NatureKit | null): WorldSceneryBatcher {
    const { chunks, world } = this;
    return {
      setChunk: (id, key, placements) => {
        const packed = isPackedScenery(placements) ? placements : packScenery(placements);
        this.dropChunk(id);
        chunks.set(id, { key, packed });
        this.total += packed.count;
        this.writeChunk(id, { key, packed });
      },
      setChunkNear: () => undefined,
      setFocus: (x, z) => {
        world.setFocus(x, z);
        return false;
      },
      pendingCount: () => 0,
      removeChunk: (id) => this.dropChunk(id),
      markAllDirty: () => {
        const kit = nature();
        if (!kit) return;
        world.useNature(kit);
        this.writeAll();
      },
      flush: () => 0,
      flushSync: () => 0,
      objectCount: () => this.total,
      drawnVersion: () => this.version,
      drawnChunks: () => (world.catalog ? Array.from(chunks.values(), ({ key }) => key) : []),
      isChunkDrawn: () => world.catalog !== null,
      chunkPlacements: (key) => {
        const chunk = chunks.get(chunkId(key));
        return chunk && trunksOfPacked(chunk.packed);
      },
      dispose: () => chunks.clear(),
    };
  }

  private dropChunk(id: string): void {
    const known = this.chunks.get(id);
    if (!known) return;
    this.chunks.delete(id);
    this.total -= known.packed.count;
    this.world.pages.remove(id);
    this.version += 1;
  }

  private writeAll(): void {
    if (!this.world.catalog) return;
    for (const [id, chunk] of this.chunks) this.writeChunk(id, chunk);
    if (this.region) this.writeRegion(this.region.objects, this.region.chunks);
  }

  private writeChunk(id: string, { key, packed }: StoredChunk): void {
    const { catalog, pages } = this.world;
    if (!catalog) return;
    const resident = this.region?.objects.contains(key) ?? false;
    const objects: GpuObjectInput[] = [];
    forEachPackedPlacement(packed, createScratchPlacement(), (placement) => {
      const { kind, variant, x, y, z, scale, yawRad } = placement;
      if (resident && staysToHorizon(placement)) return;
      objects.push({ x, y, z, scale, yawRad, model: catalog.modelOf(kind, variant) });
    });
    pages.put(id, objects);
    this.version += 1;
  }

  private fixedIn(objects: RegionObjects, chunk: RegionChunk): RegionObject[] {
    return objects.inChunk(chunk).filter((object) => staysToHorizon(object));
  }

  private writeRegion(objects: RegionObjects, chunks: readonly RegionChunk[]): void {
    const { catalog, pages } = this.world;
    if (!catalog) return;
    for (const chunk of chunks) {
      const fixed = this.fixedIn(objects, chunk);
      pages.put(
        regionPage(chunk),
        fixed.map(({ kind, variant, x, y, z, scale, yawRad }) => ({
          x,
          y,
          z,
          scale,
          yawRad,
          model: catalog.modelOf(kind, variant),
        })),
      );
      for (const [index, object] of fixed.entries()) {
        if (!this.isStanding(object.id)) pages.setModel(regionPage(chunk), index, null);
      }
    }
  }
}
