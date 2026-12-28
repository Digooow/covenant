import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { GrassTileSink } from '../services/world-grass-field.state';
import { attachKitGeometry, disposeKitGeometry } from '../services/world-grass-kit-geometry';
import type { GrassRing, LayerName } from '../services/world-grass-rings.view';
import type { InstanceBatch, TileScatter } from '../services/world-grass-scatter.model';
import { GPU_CLUMP, clumpBlocks, packClumps } from './gpu-clump.model';
import { GpuCullPass, type GpuCullProgram } from './gpu-cull.pass';
import { type GpuDrawTotals, GpuDrawStats } from './gpu-draw-stats';
import type { GpuFrame, GpuFrameLayer } from './gpu-frame.model';
import { writeFrameParams } from './gpu-frame-params.util';
import { type GrassCatalog, type GrassSlot, buildGrassCatalog } from './gpu-grass-levels';
import { CLUMP_ATTRIBUTES } from './gpu-grass.shader';
import { GRASS_CULL_WGSL, GRASS_EMIT_WGSL } from './gpu-grass.wgsl';
import { ObjectRangeAllocator } from './gpu-object.model';
import type { GpuPage, ScaleSpan } from './gpu-page.store';
import {
  type GpuDrawHost,
  GpuSceneDraws,
  type IndirectSlot,
  type InstanceLayout,
} from './gpu-scene-draws.view';
import { GPU_CULL } from './gpu-visibility.wgsl';
import { isPageOnScreen, markWantedSlots } from './gpu-visible-slots.util';

/** Lista de tufos: começa com 2 milhões e cresce até o maior buffer que a placa aceita ler. */
const START_CLUMPS = 2 ** 21;
const GROWTH = 1.5;
/** Tufos na tela ao mesmo tempo (72 MB). */
const MAX_VISIBLE = 3_000_000;
/** O capim mais alto passa disto só com vento. */
const TALLEST_M = 4;

const GRASS_PROGRAM: GpuCullProgram = {
  name: 'grama',
  recordBytes: GPU_CLUMP.BYTES,
  choiceBytes: 4,
  instanceBytes: GPU_CLUMP.BYTES,
  room: (capacity) => Math.min(capacity, MAX_VISIBLE),
  usesBlocks: true,
  cull: GRASS_CULL_WGSL,
  emit: GRASS_EMIT_WGSL,
};

const CLUMP_LAYOUT: InstanceLayout = {
  bytes: GPU_CLUMP.BYTES,
  attributes: [
    { kind: CLUMP_ATTRIBUTES.TURN, offset: 0, size: 4, type: VertexBuffer.SHORT },
    { kind: CLUMP_ATTRIBUTES.PLACE, offset: 8, size: 3 },
    { kind: CLUMP_ATTRIBUTES.TINT, offset: 20, size: 4, type: VertexBuffer.UNSIGNED_BYTE },
  ],
};

const NO_CLUMPS: InstanceBatch = {
  transforms: new Float32Array(0),
  tints: new Float32Array(0),
  count: 0,
};

/** O que a placa levou sai do ladrilho: a CPU não guarda mais cópia de milhões de tufos. */
function withoutLayers(scatter: TileScatter, layers: readonly LayerName[]): TileScatter {
  return { ...scatter, ...Object.fromEntries(layers.map((layer) => [layer, NO_CLUMPS])) };
}

/**
 * Grama e flores desenhadas pela placa: os ladrilhos que os workers montam vão para uma lista só, e
 * a placa escolhe tufo a tufo o que aparece e com quantas lâminas.
 */
export class GpuGrassView implements GrassTileSink, GpuFrameLayer {
  private readonly pass: GpuCullPass;
  private readonly stats: GpuDrawStats;
  private readonly params = new ArrayBuffer(GPU_CULL.PARAM_FLOATS * 4);
  private readonly pages = new Map<string, GpuPage>();
  private readonly lifts = new Map<number, ScaleSpan>();
  private readonly ranges = new ObjectRangeAllocator(START_CLUMPS);
  private readonly limit: number;
  private catalog: GrassCatalog | null = null;
  private draws: GpuSceneDraws | null = null;
  private wanted = new Uint8Array(0);
  private blocks = new Uint32Array(1024);

  constructor(private readonly host: GpuDrawHost & { readonly engine: WebGPUEngine }) {
    this.pass = new GpuCullPass(host.engine, START_CLUMPS, GRASS_PROGRAM);
    this.stats = new GpuDrawStats(host.engine._device);
    const { maxStorageBufferBindingSize } = host.engine._device.limits;
    this.limit =
      Math.floor(maxStorageBufferBindingSize / GPU_CLUMP.BYTES / GPU_CLUMP.BLOCK) * GPU_CLUMP.BLOCK;
  }

  get totals(): GpuDrawTotals {
    return this.stats.totals;
  }

  /** Anéis da grama prontos: monta as malhas de cada tipo e versão. */
  useRings(rings: readonly GrassRing[]): void {
    this.releaseCatalog();
    const catalog = buildGrassCatalog(this.host.scene, rings);
    const slots = catalog.slots.map((slot) => this.drawSlot(slot));
    this.catalog = catalog;
    this.pass.setTables({
      models: catalog.models,
      slotCount: slots.length,
      draws: catalog.slots.map(({ kit }, slot) => ({
        slot,
        indexCount: kit.data.indices?.length ?? 0,
        firstIndex: 0,
      })),
    });
    this.wanted = new Uint8Array(slots.length);
    const { args, instances } = this.pass;
    this.draws = args && new GpuSceneDraws(this.host, slots, args, instances, CLUMP_LAYOUT);
  }

  take(key: string, ring: GrassRing, scatter: TileScatter): TileScatter {
    this.remove(key);
    const { catalog } = this;
    if (!catalog) return scatter;
    const layers = catalog.layersOf(ring);
    const packed = packClumps(
      layers.map((layer) => ({
        batch: scatter[layer],
        flower: layer === 'flowers',
        kindOf: (species) => catalog.kindOf(ring, layer, species),
      })),
    );
    if (packed.count === 0) return scatter;
    const start = this.takeRange(clumpBlocks(packed.count) * GPU_CLUMP.BLOCK);
    if (start === null) return scatter;
    this.pass.writeObjects(start, packed.words);
    const [centerX, centerY, centerZ] = packed.center;
    const { count, radius, lifts } = packed;
    const models = [...lifts.keys()];
    this.pages.set(key, { start, count, centerX, centerY, centerZ, radius, models });
    for (const [kind, span] of lifts) this.widenLift(kind, span);
    return withoutLayers(scatter, layers);
  }

  remove(key: string): void {
    const page = this.pages.get(key);
    if (!page) return;
    this.pages.delete(key);
    this.ranges.release({
      start: page.start,
      count: clumpBlocks(page.count) * GPU_CLUMP.BLOCK,
    });
  }

  encode(encoder: GPUCommandEncoder, frame: GpuFrame): () => void {
    const { catalog, draws } = this;
    const { args } = this.pass;
    if (!catalog || !draws || !args) return () => undefined;
    const { view } = frame;
    markWantedSlots(this.wanted, catalog.models, this.pages.values(), this.lifts, view, TALLEST_M);
    draws.bindPasses(frame.cameraPassId);
    draws.show(this.wanted);
    const blocks = this.visibleBlocks(frame);
    writeFrameParams(this.params, {
      ...frame,
      objects: blocks.length * GPU_CLUMP.BLOCK,
      slots: catalog.slots.length,
      draws: catalog.slots.length,
      room: this.pass.room,
    });
    this.pass.run(encoder, this.params, { records: this.ranges.used, blocks }, frame.pyramid);
    return this.stats.copy(encoder, args);
  }

  dispose(): void {
    this.releaseCatalog();
    this.stats.dispose();
    this.pass.dispose();
    this.pages.clear();
  }

  /** Blocos dos ladrilhos na tela: a placa nem olha os outros. */
  private visibleBlocks({ view }: GpuFrame): Uint32Array<ArrayBuffer> {
    let used = 0;
    for (const page of this.pages.values()) {
      if (!isPageOnScreen(page, view, TALLEST_M)) continue;
      const first = page.start / GPU_CLUMP.BLOCK;
      const count = clumpBlocks(page.count);
      if (used + count > this.blocks.length) this.growBlocks(used + count);
      for (let block = 0; block < count; block += 1) this.blocks[used + block] = first + block;
      used += count;
    }
    return this.blocks.subarray(0, used);
  }

  private growBlocks(needed: number): void {
    const next = new Uint32Array(Math.max(needed, this.blocks.length * 2));
    next.set(this.blocks);
    this.blocks = next;
  }

  /** Sem espaço nem para crescer, o ladrilho fica no lote de sempre. */
  private takeRange(count: number): number | null {
    const free = this.ranges.take(count);
    if (free) return free.start;
    const { capacity } = this.ranges;
    const wanted = Math.min(this.limit, Math.ceil(capacity * GROWTH));
    const next = Math.floor(wanted / GPU_CLUMP.BLOCK) * GPU_CLUMP.BLOCK;
    if (next < capacity + count) return null;
    this.pass.grow(next);
    this.ranges.grow(next);
    this.draws?.useInstances(this.pass.instances);
    return this.ranges.take(count)?.start ?? null;
  }

  private widenLift(kind: number, span: ScaleSpan): void {
    const known = this.lifts.get(kind);
    if (!known) {
      this.lifts.set(kind, { ...span });
      return;
    }
    known.minScale = Math.min(known.minScale, span.minScale);
    known.maxScale = Math.max(known.maxScale, span.maxScale);
  }

  private drawSlot({ kit, band }: GrassSlot): IndirectSlot {
    return {
      parts: 1,
      shadowOnly: false,
      band,
      create: (index) => {
        const mesh = new Mesh(`world-grass-gpu-${index}`, this.host.scene);
        attachKitGeometry(mesh, this.host.scene, kit);
        mesh.material = kit.material;
        return mesh;
      },
    };
  }

  private releaseCatalog(): void {
    this.draws?.dispose();
    this.draws = null;
    const kits = this.catalog?.slots.map(({ kit }) => kit) ?? [];
    disposeKitGeometry(kits);
    for (const { material } of kits) material.dispose();
    this.catalog = null;
  }
}
